"""Chế độ nhóm tại máy: phiên đăng nhập và kho Python riêng theo tài khoản."""

import asyncio
import os
import re
import sqlite3
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from pydantic import BaseModel, ConfigDict, Field

from mach_backend.ai_contract import AIError
from mach_backend.auth_rbac import AuthRBACStore, is_production_env
from mach_backend.auth_routes import CSRF_COOKIE, install_auth_rbac_routes
from mach_backend.exam_rooms import install_exam_rooms, is_public_room_path, retired_room_response
from mach_backend.local_credentials import LocalConnectionStore
from mach_backend.local_workspace import (
    EXPLICIT_MEDIA_TYPES,
    ROOT,
    create_app,
    enforce_request_size_limit,
    workspace_request_size_limit,
)
from mach_backend.poc_connections import apply_config
from mach_backend.team_accounts import SESSION_SECONDS, TeamAccounts, digest, identity
from mach_backend.web_sources import DEFAULT_SEARCH
from mach_backend.workspace_shares import install_shares
from mach_backend.workspace_store import WorkspaceStore

COOKIE = "soande_team_session"


class SignIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: str = Field(min_length=1, max_length=254)
    password: str = Field(min_length=10, max_length=200)


class Register(SignIn):
    password: str = Field(min_length=10, max_length=200)
    name: str = Field(min_length=1, max_length=100)
    inviteCode: str = Field(min_length=20, max_length=100)


class Invitation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: str = Field(min_length=3, max_length=254)


def create_team_app(directory: Path, *, agent_call=None, clock=None):
    app = FastAPI(title="Soạn đề thi · Chế độ nhóm tại máy")
    accounts = TeamAccounts(directory, **({"clock": clock} if clock else {}))
    accounts.provision_developer(os.environ.get("MACH_TEAM_ADMIN_PASSWORD") or None)
    rbac_store = AuthRBACStore(
        directory,
        **({"clock": clock} if clock else {}),
        legacy_team_role=True,
        seed_env_admin=True,
    )
    app.state.accounts = accounts
    app.state.auth_store = rbac_store
    if os.environ.get("MACH_TEAM_BOOTSTRAP_ADMIN") == "1":
        with accounts.connect() as db:
            empty = db.execute("SELECT 1 FROM users LIMIT 1").fetchone() is None
        if empty:
            invite_file = directory / "bootstrap-invite.txt"
            token = invite_file.read_text(encoding="utf-8").strip() if invite_file.is_file() else ""
            with accounts.connect() as db:
                valid = (
                    db.execute(
                        "SELECT 1 FROM invites WHERE token=? AND role='admin' "
                        "AND used=0 AND expires>?",
                        (digest(token), int(accounts.clock())),
                    ).fetchone()
                    if token
                    else None
                )
            if not valid:
                token = accounts.invite(bootstrap=True)
                invite_file.write_text(token, encoding="utf-8")
                if os.name == "nt":
                    from mach_backend.local_credentials import restrict_to_current_user

                    restrict_to_current_user(invite_file)
                else:
                    invite_file.chmod(0o600)
            print(
                "Chưa có tài khoản quản trị. Mã mời quản trị được lưu riêng tại: "
                + str(invite_file)
            )
    app.state.workspaces = workspaces = {}
    active_requests: dict[str, int] = {}
    workspace_roles: dict[str, tuple[str, str]] = {}
    active_ai_slots = 0
    max_workspaces = max(2, int(os.environ.get("MACH_TEAM_MAX_WORKSPACES", "32")))
    start_lock = asyncio.Lock()

    def _job_limit_response(
        message: str = "Chờ tác vụ AI đang chạy hoàn tất.",
    ) -> JSONResponse:
        return JSONResponse(
            {"error": message, "code": "job_limit", "message": message},
            409,
        )

    def account_info(current):
        return {
            "user": current,
            "workspace": "team:" + current["id"],
            "localPoC": True,
            "teamMode": True,
            "authEnabled": True,
            "openRegistration": False,
            "sharedSnapshots": True,
            "localOnly": True,
            "online": True,
            "admin": current["role"] == "admin" or current.get("rbacRole") == "ADMIN",
            "rbacRole": current.get("rbacRole", "ADMIN" if current["role"] == "admin" else "USER"),
            "credits": {"balance": 1000},
        }

    def workspace(current, *, preserve=None):
        user_id = current["id"]
        role_sig = (
            str(current.get("role") or ""),
            str(current.get("rbacRole") or ""),
        )
        if user_id in workspaces and workspace_roles.get(user_id) != role_sig:
            del workspaces[user_id]
            workspace_roles.pop(user_id, None)
        if user_id not in workspaces:
            if len(workspaces) >= max_workspaces:
                admin = accounts.administrator()
                admin_id = admin["id"] if admin else None
                victim = next(
                    (
                        key
                        for key, item in workspaces.items()
                        if key not in {admin_id, preserve}
                        and not active_requests.get(key)
                        and not item.state.ai_busy()
                    ),
                    None,
                )
                if victim is None:
                    raise HTTPException(503, "Máy chủ đang bận. Hãy thử lại sau ít phút.")
                del workspaces[victim]
                workspace_roles.pop(victim, None)
            workspaces[user_id] = create_app(
                directory / "users" / user_id,
                agent_call=agent_call,
                account_info=account_info(current),
            )
            workspace_roles[user_id] = role_sig
        return workspaces[user_id]

    def user(request):
        if not hasattr(request.state, "team_user"):
            request.state.team_user = accounts.user(request.cookies.get(COOKIE))
        return request.state.team_user

    def administrator(request):
        current = user(request)
        if not current:
            raise HTTPException(401, "Đăng nhập trước khi tiếp tục.")
        if current["role"] != "admin":
            raise HTTPException(403, "Chỉ quản trị viên được đổi cấu hình hoặc mời thành viên.")
        return current

    def _team_lan_rooms_enabled() -> bool:
        if os.environ.get("MACH_ALLOW_LAN_ROOMS") == "1":
            return True
        try:
            with accounts.connect() as db:
                row = db.execute(
                    "SELECT 1 FROM exam_rooms "
                    "WHERE allow_lan = 1 AND status IN ('open', 'closed') LIMIT 1"
                ).fetchone()
                return row is not None
        except sqlite3.OperationalError:
            return False

    @app.middleware("http")
    async def boundary(request, call_next):
        removed = retired_room_response(request.url.path)
        if removed is not None:
            return removed
        host, origin = request.headers.get("host", "").split(":")[0], request.headers.get("origin")
        allowed = {
            item.strip().lower()
            for item in os.environ.get("MACH_TEAM_ALLOWED_HOSTS", "").split(",")
            if item.strip() and item.strip() != "*"
        }
        if host.lower() not in {"127.0.0.1", "localhost", "testserver", *allowed}:
            if not (is_public_room_path(request.url.path) and _team_lan_rooms_enabled()):
                return JSONResponse({"error": "Chế độ nhóm này chỉ dùng tại máy."}, 403)
        base_origin = str(request.base_url).rstrip("/")
        allowed_origins = {base_origin.lower()}
        if os.environ.get("MACH_TEAM_HTTPS") == "1" and base_origin.lower().startswith("http://"):
            allowed_origins.add("https://" + base_origin[len("http://") :].lower())
        if request.method not in {"GET", "HEAD", "OPTIONS"} and (
            not isinstance(origin, str) or origin.lower() not in allowed_origins
        ):
            return JSONResponse({"error": "Nguồn yêu cầu không hợp lệ."}, 403)
        limit = (
            8192
            if request.url.path.startswith("/api/account/")
            else workspace_request_size_limit(request)
        )
        size_error = await enforce_request_size_limit(request, limit)
        if size_error is not None:
            return size_error
        expected = request.headers.get("X-Workspace-Context")
        if expected is not None and request.url.path.startswith("/api/"):
            current = user(request)
            if current is None:
                return JSONResponse({"error": "Phiên hết hạn. Đăng nhập lại."}, 401)
            if expected != "team:" + current["id"]:
                return JSONResponse(
                    {
                        "error": "Tài khoản đã đổi ở tab khác. Tải lại trang để mở đúng kho.",
                        "code": "workspace_context_changed",
                    },
                    409,
                )
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response

    @app.exception_handler(HTTPException)
    async def error(_request, exc):
        return JSONResponse({"error": exc.detail}, exc.status_code)

    @app.exception_handler(RequestValidationError)
    async def invalid_input(_request, _exc):
        return JSONResponse(
            {"error": "Kiểm tra các trường bắt buộc. Mật khẩu cần từ 10 đến 200 ký tự."}, 422
        )

    @app.get("/login")
    def login_page():
        return FileResponse(ROOT / "assets/team-login.html")

    @app.get("/api/account/bootstrap-status")
    def bootstrap_status():
        with accounts.connect() as db:
            has_users = db.execute("SELECT 1 FROM users LIMIT 1").fetchone() is not None
            invitation = (
                db.execute(
                    "SELECT 1 FROM invites WHERE role='admin' AND used=0 AND expires>? LIMIT 1",
                    (int(accounts.clock()),),
                ).fetchone()
                is not None
            )
        return {
            "needsAdminSetup": not has_users,
            "adminInviteAvailable": invitation,
            "openRegistration": False,
            "teamMode": True,
            "productionMode": is_production_env(),
        }

    @app.get("/api/team/health")
    def health():
        return {
            "ok": True,
            "teamMode": True,
            "localOnly": True,
            "instance": digest(str(directory.resolve()).casefold())[:16],
        }

    @app.get("/api/account")
    def account(request: Request):
        current = user(request)
        if not current:
            raise HTTPException(401, "Đăng nhập trước khi mở kho đề.")
        info = account_info(current)
        cookie_csrf = request.cookies.get(CSRF_COOKIE) or ""
        csrf_token = rbac_store.ensure_session_csrf(request.cookies.get(COOKIE), cookie_csrf)
        info["csrfToken"] = csrf_token
        if csrf_token and csrf_token != cookie_csrf:
            response = JSONResponse(info)
            response.set_cookie(
                CSRF_COOKIE,
                csrf_token,
                httponly=False,
                samesite="strict",
                secure=os.environ.get("MACH_TEAM_HTTPS", "0") == "1",
                max_age=SESSION_SECONDS,
                path="/",
            )
            return response
        return info

    def signed_in(result):
        current, token, csrf_token = result
        secure = os.environ.get("MACH_TEAM_HTTPS", "0") == "1"
        response = JSONResponse({"user": current, "csrfToken": csrf_token})
        response.set_cookie(
            COOKIE,
            token,
            httponly=True,
            samesite="strict",
            secure=secure,
            max_age=SESSION_SECONDS,
            path="/",
        )
        response.set_cookie(
            CSRF_COOKIE,
            csrf_token,
            httponly=False,
            samesite="strict",
            secure=secure,
            max_age=SESSION_SECONDS,
            path="/",
        )
        return response

    @app.post("/api/account/login")
    def login(body: SignIn, request: Request):
        return signed_in(
            accounts.login(
                body.email,
                body.password,
                request.client.host if request.client else "unknown",
                with_session=True,
                with_csrf=True,
            )
        )

    @app.post("/api/account/register")
    def register(body: Register):
        return signed_in(
            accounts.create(
                body.email,
                body.password,
                body.name,
                body.inviteCode,
                with_session=True,
                with_csrf=True,
            )
        )

    @app.post("/api/account/logout")
    def logout(request: Request):
        accounts.logout(request.cookies.get(COOKIE))
        secure = os.environ.get("MACH_TEAM_HTTPS", "0") == "1"
        response = JSONResponse({"ok": True})
        response.delete_cookie(COOKIE, httponly=True, samesite="strict", secure=secure, path="/")
        response.delete_cookie(
            CSRF_COOKIE, httponly=False, samesite="strict", secure=secure, path="/"
        )
        return response

    install_auth_rbac_routes(
        app,
        rbac_store,
        session_cookie_name=COOKIE,
        install_login_routes=False,
    )

    @app.post("/api/account/invitations")
    def invitation(body: Invitation, request: Request):
        administrator(request)
        email = identity(body.email, "validation-only")
        token = accounts.invite(email=email)
        return {"inviteCode": token, "email": email, "expiresIn": 86400}

    def share_owner(request):
        current = user(request)
        if current is None:
            raise HTTPException(401, "Đăng nhập trước khi chia sẻ.")
        return current["id"]

    def share_exam(request, exam_id):
        current = user(request)
        if current is None:
            raise HTTPException(401, "Đăng nhập trước khi chia sẻ.")
        return None, workspace(current).state.store.read_single_exam(exam_id)

    def _team_read_file_bytes(req_owner: str, fid: str):
        clean_fid = str(fid or "").strip()
        if not clean_fid or re.fullmatch(r"[\w-]+", clean_fid) is None:
            return None
        ws = workspaces.get(req_owner)
        try:
            if ws is not None:
                return ws.state.store.get("file:" + clean_fid)["value"]
            return WorkspaceStore(directory / "users" / req_owner, owner=req_owner).get(
                "file:" + clean_fid
            )["value"]
        except (HTTPException, AIError, KeyError, OSError):
            return None

    install_shares(
        app,
        accounts.connect,
        share_owner,
        share_exam,
        read_file=lambda request, fid: _team_read_file_bytes(share_owner(request), fid),
        clock=accounts.clock,
        team_enabled=True,
    )
    install_exam_rooms(
        app,
        accounts.connect,
        share_owner,
        share_exam,
        read_file_bytes=_team_read_file_bytes,
        clock=accounts.clock,
    )

    class Dispatch:
        async def __call__(self, scope, receive, send):
            request = Request(scope, receive)
            current = user(request)
            path = request.url.path
            if current is None:
                if path.startswith("/api/"):
                    await JSONResponse({"error": "Phiên hết hạn. Đăng nhập lại."}, 401)(
                        scope, receive, send
                    )
                    return
                if path in {"", "/"}:
                    copy = request.query_params.get("copy", "")
                    if len(copy) == 43 and all(c.isalnum() or c in "_-" for c in copy):
                        target = "/login?copy=" + copy
                    else:
                        target = "/login"
                    await RedirectResponse(target)(scope, receive, send)
                    return
                rel_raw = path.lstrip("/")
                candidate: Path | None = None
                relative: Path | None = None
                if rel_raw and not any(ord(ch) < 32 or ch in '\\:<>"|?*' for ch in rel_raw):
                    parts = [part for part in rel_raw.split("/") if part and part != "."]
                    if parts and not any(
                        part == ".." or part.endswith((".", " ")) for part in parts
                    ):
                        try:
                            root_base = ROOT.resolve()
                            cur = ROOT
                            has_link = False
                            for part in parts:
                                cur = cur / part
                                if cur.is_symlink() or cur.is_junction():
                                    has_link = True
                                    break
                            if not has_link:
                                resolved = cur.resolve()
                                if resolved.is_relative_to(root_base) and resolved.is_file():
                                    candidate = resolved
                                    relative = resolved.relative_to(root_base)
                        except (OSError, ValueError):
                            candidate = None
                            relative = None
                allowed = (
                    relative is not None
                    and candidate is not None
                    and len(relative.parts) >= 1
                    and (
                        (len(relative.parts) == 1 and candidate.suffix in {".js", ".css"})
                        or (
                            relative.parts[0] == "assets"
                            and candidate.suffix
                            in {
                                ".js",
                                ".mjs",
                                ".css",
                                ".svg",
                                ".woff",
                                ".woff2",
                                ".ttf",
                                ".png",
                                ".json",
                            }
                        )
                        or relative.as_posix() == "assets/exam-room.html"
                    )
                )
                response = (
                    FileResponse(candidate, media_type=EXPLICIT_MEDIA_TYPES.get(candidate.suffix))
                    if allowed and candidate is not None
                    else JSONResponse({"error": "Không tìm thấy."}, 404)
                )
                await response(scope, receive, send)
                return
            child = workspace(current)
            if (
                current["role"] != "admin"
                and "/proposals/" in path
                and path.rsplit("/", 1)[-1] in {"audit", "review-pack"}
            ):
                await JSONResponse({"error": "Chỉ quản trị viên được tải log kỹ thuật."}, 403)(
                    scope, receive, send
                )
                return
            if (
                (
                    path in {"/api/config", "/api/test-provider"}
                    or path.startswith("/api/providers/")
                )
                and request.method != "GET"
                and current["role"] != "admin"
            ):
                await JSONResponse(
                    {"error": "Chỉ quản trị viên được đổi hoặc thử kết nối AI."}, 403
                )(scope, receive, send)
                return
            changing = path == "/api/config" and request.method == "POST"
            starting = request.method == "POST" and (
                path.endswith("/proposals")
                or path.endswith("/proposals/generate")
                or path.endswith("/matrix/approve")
                or path.endswith("/agent/auto-create")
                or path.endswith("/check")
                or (path.startswith("/api/exams/") and path.endswith("/studio"))
                or path
                in {
                    "/api/assistant/chat",
                    "/api/assistant/chat/stream",
                    "/api/assistant/patch",
                    "/api/assistant/solution",
                    "/api/notebook/discover",
                    "/api/ai/matrix",
                    "/api/ai/exam-plan",
                    "/api/ocr",
                    "/api/extract",
                }
            )

            async def run():
                if current["role"] != "admin":
                    admin = accounts.administrator()
                    master = (
                        workspace(admin, preserve=current["id"]).state.provider if admin else None
                    )
                    provider = child.state.provider
                    if (
                        master
                        and master.shared_connection_stamp != provider.shared_connection_stamp
                        and not child.state.ai_busy()
                    ):
                        master_ext = getattr(master, "extended_policy", None)
                        routes_payload: dict[str, Any] = {"generate": master.provider_name}
                        if master.review_provider_name:
                            routes_payload["check"] = master.review_provider_name
                        apply_config(
                            provider,
                            {
                                "routes": routes_payload,
                                "enabledProviders": getattr(master, "enabled_ai_providers", None),
                                "gemini": {
                                    "key": master.gemini_key,
                                    "backupKey": master.gemini_backup_key,
                                    "extraKeys": list(getattr(master, "gemini_extra_keys", ())),
                                    "clearExtraKeys": not bool(
                                        getattr(master, "gemini_extra_keys", ())
                                    ),
                                    "clearKey": not bool(master.gemini_key),
                                    "clearBackupKey": not bool(master.gemini_backup_key),
                                    "freeTierConfirmed": master.gemini_free_tier,
                                    "model": master.gemini_model,
                                    "autoFallback": master.gemini_auto_fallback,
                                    "checkModel": master.review_gemini_model,
                                },
                                "deepseek": {
                                    "url": getattr(
                                        master, "deepseek_url", "https://api.deepseek.com/v1"
                                    ),
                                    "key": getattr(master, "deepseek_key", ""),
                                    "clearKey": not bool(getattr(master, "deepseek_key", "")),
                                    "model": getattr(master, "deepseek_model", "deepseek-chat"),
                                    "reasonerModel": getattr(
                                        master, "deepseek_reasoner_model", "deepseek-reasoner"
                                    ),
                                    "crossModel": getattr(master, "deepseek_cross_model", ""),
                                    "backupModels": list(
                                        getattr(master, "deepseek_backup_models", ())
                                    ),
                                    "sessionLimitUsd": float(
                                        getattr(master, "deepseek_session_limit_usd", 0.5)
                                    ),
                                    "totalLimitUsd": float(
                                        getattr(master, "deepseek_total_limit_usd", 5.0)
                                    ),
                                },
                                "fixedRouter": {
                                    "enabled": bool(getattr(master, "fixed_router_enabled", True)),
                                    "timePreset": (
                                        master_ext.timePreset if master_ext else "standard"
                                    ),
                                    "timeoutSeconds": (
                                        master_ext.timeoutSeconds if master_ext else 300
                                    ),
                                    "maxModelCalls": (
                                        master_ext.maxModelCalls if master_ext else 30
                                    ),
                                    "maxRepairRounds": (
                                        master_ext.maxRepairRounds if master_ext else 3
                                    ),
                                    "agyCustomPath": getattr(master, "agy_custom_path", ""),
                                    "agyModel": getattr(master, "agy_model", ""),
                                    "agyFastModel": getattr(master, "agy_fast_model", ""),
                                    "agyEffort": getattr(master, "agy_effort", "medium"),
                                    "autoPilot": bool(getattr(master, "auto_pilot", True)),
                                    "workspaceAiConsent": bool(
                                        getattr(provider, "workspace_ai_consent", False)
                                    ),
                                },
                                "ollama": {
                                    "model": master.model,
                                    "checkModel": master.review_model,
                                },
                                "runBudget": master.run_policy.model_dump(),
                                "saveLocally": False,
                            },
                            LocalConnectionStore(directory / "users" / current["id"]),
                            persist=False,
                            reset_breaker=False,
                        )
                        if not master.review_provider_name:
                            provider.review_provider_name = ""
                    if master:
                        provider.search_config = getattr(master, "search_config", DEFAULT_SEARCH)

                active_requests[current["id"]] = active_requests.get(current["id"], 0) + 1
                try:
                    await child(scope, receive, send)
                finally:
                    active_requests[current["id"]] -= 1
                    if not active_requests[current["id"]]:
                        del active_requests[current["id"]]

            nonlocal active_ai_slots
            acquired_slot = False
            if changing or starting:
                rejected = False
                async with start_lock:
                    if active_ai_slots > 0 or any(
                        item.state.ai_busy() for item in workspaces.values()
                    ):
                        rejected = True
                    else:
                        active_ai_slots += 1
                        acquired_slot = True
                if rejected:
                    await _job_limit_response()(scope, receive, send)
                    return
            try:
                await run()
            finally:
                if acquired_slot:
                    active_ai_slots = max(0, active_ai_slots - 1)

    app.mount("/", Dispatch())
    return app


app = create_team_app(Path(os.environ.get("MACH_TEAM_DATA_DIR", ROOT / ".data/team-workspace")))
