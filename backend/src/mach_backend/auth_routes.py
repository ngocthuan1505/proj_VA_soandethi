"""Các endpoint FastAPI cho Đăng nhập/Đăng ký, Hồ sơ cá nhân, phân quyền RBAC (USER/DEV/ADMIN),
luồng DEV gửi yêu cầu truy cập chờ ADMIN duyệt và Audit Log.
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from mach_backend.auth_rbac import (
    SESSION_SECONDS,
    AuthRBACStore,
    is_production_env,
)

DEFAULT_SESSION_COOKIE = "soande_session"
CSRF_COOKIE = "soande_csrf"


class LoginPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: str = Field(min_length=1, max_length=254)
    password: str = Field(min_length=10, max_length=200)


class RegisterPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=10, max_length=200)
    name: str = Field(min_length=1, max_length=100)


class ProfileUpdatePayload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = Field(default=None, min_length=1, max_length=100)
    school: str | None = Field(default=None, max_length=120)
    subject: str | None = Field(default=None, max_length=80)
    bio: str | None = Field(default=None, max_length=300)


class PasswordChangePayload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    currentPassword: str = Field(min_length=10, max_length=200)
    newPassword: str = Field(min_length=10, max_length=200)


class AccessRequestCreatePayload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    reason: str = Field(min_length=10, max_length=500)


class AccessRequestReviewPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    durationHours: int = Field(default=24, ge=1, le=168)
    note: str = Field(default="", max_length=300)


class RoleUpdatePayload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    role: str = Field(min_length=3, max_length=10)


class UserStatusUpdatePayload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    isActive: bool
    reason: str = Field(default="", max_length=300)


def _client_ip(request: Request) -> str:
    return request.client.host if request.client and request.client.host else "unknown"


def _is_secure_cookie(request: Request) -> bool:
    if os.environ.get("MACH_HTTPS") == "1" or os.environ.get("MACH_TEAM_HTTPS") == "1":
        return True
    if request.url.scheme == "https":
        return True
    return request.headers.get("x-forwarded-proto", "").strip().lower() == "https"


def _check_origin(request: Request) -> None:
    origin = request.headers.get("origin")
    if origin is None:
        return
    base_origin = str(request.base_url).rstrip("/").lower()
    allowed = {base_origin}
    if base_origin.startswith("http://"):
        allowed.add("https://" + base_origin[len("http://") :])
    if origin.strip().lower() not in allowed:
        raise HTTPException(403, "Nguồn yêu cầu (Origin) không hợp lệ.")


def set_auth_cookies(
    response: JSONResponse,
    *,
    session_cookie_name: str,
    session_token: str,
    csrf_token: str,
    secure: bool,
) -> JSONResponse:
    response.set_cookie(
        session_cookie_name,
        session_token,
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


def clear_auth_cookies(
    response: JSONResponse,
    *,
    session_cookie_name: str,
    secure: bool,
) -> JSONResponse:
    response.delete_cookie(
        session_cookie_name, httponly=True, samesite="strict", secure=secure, path="/"
    )
    response.delete_cookie(CSRF_COOKIE, httponly=False, samesite="strict", secure=secure, path="/")
    return response


def install_auth_rbac_routes(
    app: FastAPI,
    store: AuthRBACStore,
    *,
    session_cookie_name: str = DEFAULT_SESSION_COOKIE,
    install_login_routes: bool = True,
    root_dir: Path | None = None,
) -> None:
    """Gắn bộ route Auth / Hồ sơ / RBAC / Access Request / Audit Log lên ứng dụng FastAPI."""

    def resolve_session(request: Request) -> tuple[dict[str, Any] | None, str]:
        token = request.cookies.get(session_cookie_name)
        return store.session_user(token)

    def require_user(request: Request) -> tuple[dict[str, Any], str]:
        current, csrf_hash = resolve_session(request)
        if not current:
            raise HTTPException(401, "Vui lòng đăng nhập để tiếp tục.")
        return current, csrf_hash

    def require_csrf(request: Request, csrf_hash: str) -> None:
        _check_origin(request)
        provided = request.headers.get("x-csrf-token")
        if not store.verify_csrf(csrf_hash, provided):
            raise HTTPException(403, "Thiếu hoặc sai mã bảo vệ CSRF. Tải lại trang rồi thử lại.")

    def require_role(request: Request, allowed_roles: set[str]) -> tuple[dict[str, Any], str]:
        current, csrf_hash = require_user(request)
        if current["rbacRole"] not in allowed_roles:
            raise HTTPException(403, "Bạn không có quyền thực hiện thao tác này.")
        return current, csrf_hash

    if install_login_routes:
        if root_dir is not None:

            @app.get("/login")
            def login_page():
                return FileResponse(root_dir / "assets/team-login.html")

        @app.get("/api/account/bootstrap-status")
        def bootstrap_status():
            with store.connect() as db:
                has_users = db.execute("SELECT 1 FROM users LIMIT 1").fetchone() is not None
            return {
                "openRegistration": True,
                "teamMode": False,
                "hasUsers": has_users,
                "needsAdminSetup": (not has_users) and (not is_production_env()),
                "productionMode": is_production_env(),
            }

        @app.post("/api/account/register")
        def register_account(body: RegisterPayload, request: Request):
            _check_origin(request)
            user, session_token, csrf_token = store.register(
                body.email, body.password, body.name, _client_ip(request)
            )
            response = JSONResponse({"user": user, "csrfToken": csrf_token}, status_code=201)
            return set_auth_cookies(
                response,
                session_cookie_name=session_cookie_name,
                session_token=session_token,
                csrf_token=csrf_token,
                secure=_is_secure_cookie(request),
            )

        @app.post("/api/account/login")
        def login_account(body: LoginPayload, request: Request):
            _check_origin(request)
            user, session_token, csrf_token = store.login(
                body.email, body.password, _client_ip(request), allow_username=True
            )
            response = JSONResponse({"user": user, "csrfToken": csrf_token})
            return set_auth_cookies(
                response,
                session_cookie_name=session_cookie_name,
                session_token=session_token,
                csrf_token=csrf_token,
                secure=_is_secure_cookie(request),
            )

        @app.post("/api/account/logout")
        def logout_account(request: Request):
            _check_origin(request)
            current, csrf_hash = resolve_session(request)
            if current and csrf_hash:
                provided = request.headers.get("x-csrf-token")
                if provided is not None and not store.verify_csrf(csrf_hash, provided):
                    raise HTTPException(403, "Mã bảo vệ CSRF không hợp lệ.")
            store.logout(request.cookies.get(session_cookie_name))
            response = JSONResponse({"ok": True})
            return clear_auth_cookies(
                response,
                session_cookie_name=session_cookie_name,
                secure=_is_secure_cookie(request),
            )

    # ---------- Hồ sơ cá nhân (bắt buộc đăng nhập) ----------

    @app.get("/api/account/profile")
    def get_my_profile(request: Request):
        current, _ = require_user(request)
        session_token = request.cookies.get(session_cookie_name)
        cookie_csrf = request.cookies.get(CSRF_COOKIE) or ""
        csrf_token = store.ensure_session_csrf(session_token, cookie_csrf)
        response = JSONResponse({"user": store.get_profile(current["id"]), "csrfToken": csrf_token})
        if csrf_token and csrf_token != cookie_csrf:
            response.set_cookie(
                CSRF_COOKIE,
                csrf_token,
                httponly=False,
                samesite="strict",
                secure=_is_secure_cookie(request),
                max_age=SESSION_SECONDS,
                path="/",
            )
        return response

    @app.patch("/api/account/profile")
    def update_my_profile(body: ProfileUpdatePayload, request: Request):
        current, csrf_hash = require_user(request)
        require_csrf(request, csrf_hash)
        updated = store.update_profile(
            current["id"],
            name=body.name,
            school=body.school,
            subject=body.subject,
            bio=body.bio,
        )
        return {"user": updated}

    @app.post("/api/account/password")
    def change_my_password(body: PasswordChangePayload, request: Request):
        current, csrf_hash = require_user(request)
        require_csrf(request, csrf_hash)
        store.change_password(
            current["id"],
            body.currentPassword,
            body.newPassword,
            current_session_token=request.cookies.get(session_cookie_name),
            ip_address=_client_ip(request),
        )
        return {"ok": True}

    # ---------- Luồng DEV gửi yêu cầu & xem danh sách tài khoản (Read-only + Audit) ----------

    @app.post("/api/access-requests")
    def create_dev_access_request(body: AccessRequestCreatePayload, request: Request):
        current, csrf_hash = require_role(request, {"DEV"})
        require_csrf(request, csrf_hash)
        created = store.create_access_request(current, body.reason, _client_ip(request))
        return JSONResponse({"request": created}, status_code=201)

    @app.get("/api/access-requests/mine")
    def list_dev_access_requests(request: Request):
        current, _ = require_role(request, {"DEV"})
        return store.list_my_access_requests(current)

    @app.get("/api/directory/users")
    def directory_users(request: Request):
        current, _ = require_role(request, {"DEV", "ADMIN"})
        return store.read_users_directory_for_dev(current, _client_ip(request))

    # ---------- Khu vực quản trị ADMIN (Người dùng, Duyệt DEV, Audit Log) ----------

    @app.get("/api/admin/users")
    def admin_list_users(
        request: Request,
        q: str = "",
        role: str = "",
        status: str = "",
        page: int = 1,
        pageSize: int = 10,
    ):
        current, _ = require_role(request, {"ADMIN"})
        return store.list_users_for_admin_paginated(
            current, q=q, role=role, status=status, page=page, page_size=pageSize
        )

    @app.get("/api/admin/users/{user_id}")
    def admin_get_user_detail(user_id: str, request: Request):
        current, _ = require_role(request, {"ADMIN"})
        return store.get_user_detail_for_admin(current, user_id)

    @app.patch("/api/admin/users/{user_id}/role")
    def admin_update_user_role(user_id: str, body: RoleUpdatePayload, request: Request):
        current, csrf_hash = require_role(request, {"ADMIN"})
        require_csrf(request, csrf_hash)
        updated = store.update_user_role(current, user_id, body.role, _client_ip(request))
        return {"user": updated}

    @app.patch("/api/admin/users/{user_id}/status")
    def admin_update_user_status(user_id: str, body: UserStatusUpdatePayload, request: Request):
        current, csrf_hash = require_role(request, {"ADMIN"})
        require_csrf(request, csrf_hash)
        updated = store.set_user_status(
            current,
            user_id,
            is_active=body.isActive,
            reason=body.reason,
            ip_address=_client_ip(request),
        )
        return {"user": updated}

    @app.post("/api/admin/users/{user_id}/revoke-sessions")
    def admin_revoke_user_sessions(user_id: str, request: Request):
        current, csrf_hash = require_role(request, {"ADMIN"})
        require_csrf(request, csrf_hash)
        return store.revoke_user_sessions(current, user_id, ip_address=_client_ip(request))

    @app.post("/api/admin/users/{user_id}/reset-password")
    def admin_reset_user_password(user_id: str, request: Request):
        current, csrf_hash = require_role(request, {"ADMIN"})
        require_csrf(request, csrf_hash)
        return store.reset_user_password_by_admin(current, user_id, ip_address=_client_ip(request))

    @app.get("/api/admin/access-requests")
    def admin_list_access_requests(request: Request, status: str | None = None):
        current, _ = require_role(request, {"ADMIN"})
        return {"requests": store.list_all_access_requests(current, status_filter=status)}

    @app.post("/api/admin/access-requests/{request_id}/approve")
    def admin_approve_access_request(
        request_id: str, body: AccessRequestReviewPayload, request: Request
    ):
        current, csrf_hash = require_role(request, {"ADMIN"})
        require_csrf(request, csrf_hash)
        updated = store.review_access_request(
            current,
            request_id,
            "approve",
            duration_hours=body.durationHours,
            note=body.note,
            ip_address=_client_ip(request),
        )
        return {"request": updated}

    @app.post("/api/admin/access-requests/{request_id}/reject")
    def admin_reject_access_request(
        request_id: str, body: AccessRequestReviewPayload, request: Request
    ):
        current, csrf_hash = require_role(request, {"ADMIN"})
        require_csrf(request, csrf_hash)
        updated = store.review_access_request(
            current,
            request_id,
            "reject",
            duration_hours=None,
            note=body.note,
            ip_address=_client_ip(request),
        )
        return {"request": updated}

    @app.post("/api/admin/access-requests/{request_id}/revoke")
    def admin_revoke_access_request(
        request_id: str, body: AccessRequestReviewPayload, request: Request
    ):
        current, csrf_hash = require_role(request, {"ADMIN"})
        require_csrf(request, csrf_hash)
        updated = store.review_access_request(
            current,
            request_id,
            "revoke",
            duration_hours=None,
            note=body.note,
            ip_address=_client_ip(request),
        )
        return {"request": updated}

    @app.get("/api/admin/audit-logs")
    def admin_list_audit_logs(request: Request, action: str | None = None, limit: int = 100):
        current, _ = require_role(request, {"ADMIN"})
        return {"logs": store.list_audit_logs(current, action_filter=action, limit=limit)}
