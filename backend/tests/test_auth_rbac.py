"""Kiểm thử toàn diện Auth Argon2id, auto-rehash scrypt, RBAC (USER/DEV/ADMIN),
luồng DEV xin quyền chờ ADMIN duyệt, Audit Log, CSRF và Rate Limiting.
"""

from __future__ import annotations

import secrets
from uuid import uuid4

from fastapi.testclient import TestClient

from mach_backend.auth_rbac import AuthRBACStore, scrypt_hash
from mach_backend.local_workspace import create_app
from mach_backend.team_workspace import create_team_app

ORIGIN = {"Origin": "http://testserver"}
PW_STRONG = "MatKhauBaoMat#2026"
PW_STRONG_2 = "MatKhauMoiHon#2027"


def _csrf_headers(client: TestClient, token: str = "") -> dict[str, str]:
    csrf = token or client.cookies.get("soande_csrf", "")
    return {**ORIGIN, "X-CSRF-Token": csrf}


def _register(client: TestClient, email: str, name: str, password: str = PW_STRONG):
    res = client.post(
        "/api/account/register",
        headers=ORIGIN,
        json={"email": email, "name": name, "password": password},
    )
    return res


def _login(client: TestClient, email: str, password: str = PW_STRONG):
    return client.post(
        "/api/account/login",
        headers=ORIGIN,
        json={"email": email, "password": password},
    )


def test_unauthenticated_blocked_401_on_all_personal_rbac_and_admin_apis(tmp_path):
    app = create_app(tmp_path)
    with TestClient(app, headers=ORIGIN) as client:
        # Chế độ dùng thử vẫn mở GET /api/account với user=None
        acc = client.get("/api/account")
        assert acc.status_code == 200
        assert acc.json()["user"] is None
        assert acc.json()["authEnabled"] is True

        for method, path, payload in [
            ("GET", "/api/account/profile", None),
            ("PATCH", "/api/account/profile", {"name": "Hacker"}),
            (
                "POST",
                "/api/account/password",
                {"currentPassword": PW_STRONG, "newPassword": PW_STRONG_2},
            ),
            ("POST", "/api/access-requests", {"reason": "Muốn xem dữ liệu tài khoản"}),
            ("GET", "/api/access-requests/mine", None),
            ("GET", "/api/directory/users", None),
            ("GET", "/api/admin/users", None),
            ("PATCH", "/api/admin/users/abc/role", {"role": "ADMIN"}),
            ("GET", "/api/admin/access-requests", None),
            ("POST", "/api/admin/access-requests/abc/approve", {"durationHours": 24, "note": ""}),
            ("POST", "/api/admin/access-requests/abc/reject", {"note": ""}),
            ("POST", "/api/admin/access-requests/abc/revoke", {"note": ""}),
            ("GET", "/api/admin/audit-logs", None),
        ]:
            resp = client.request(method, path, json=payload)
            assert resp.status_code == 401, (
                f"Expected 401 for {method} {path}, got {resp.status_code}"
            )


def test_argon2id_hash_and_legacy_scrypt_auto_rehash_on_login(tmp_path):
    app = create_app(tmp_path)
    store: AuthRBACStore = app.state.auth_store

    # Chèn trực tiếp một tài khoản kế thừa dùng scrypt (password_hash rỗng)
    legacy_id = uuid4().hex
    legacy_email = "legacy.teacher@example.test"
    salt = secrets.token_bytes(16)
    scrypt_digest = scrypt_hash(PW_STRONG, salt)
    with store.connect() as db:
        db.execute(
            """
            INSERT INTO users(
                id, email, name, salt, password, role,
                password_hash, password_algo, rbac_role
            ) VALUES(?,?,?,?,?,'member','','scrypt','USER')
            """,
            (legacy_id, legacy_email, "Giáo viên cũ", salt, scrypt_digest),
        )

    with TestClient(app, headers=ORIGIN) as client:
        res = _login(client, legacy_email, PW_STRONG)
        assert res.status_code == 200
        body = res.json()
        assert body["user"]["id"] == legacy_id
        assert "password" not in body["user"]
        assert "password_hash" not in body["user"]
        assert "salt" not in body["user"]

        # Xác minh cookie HttpOnly + SameSite=strict
        set_cookies = res.headers.get_list("set-cookie")
        session_cookie = next(c for c in set_cookies if c.startswith("soande_session="))
        assert "HttpOnly" in session_cookie
        assert "SameSite=strict" in session_cookie

    # Kiểm tra DB đã auto-rehash lên Argon2id và xóa scrypt blob cũ
    with store.connect() as db:
        row = db.execute("SELECT * FROM users WHERE id=?", (legacy_id,)).fetchone()
        assert row["password_algo"] == "argon2id"
        assert row["password_hash"].startswith("$argon2id$")
        assert PW_STRONG not in row["password_hash"]
        assert bytes(row["password"]) == b""
        audit = db.execute(
            "SELECT * FROM audit_logs WHERE action='PASSWORD_AUTO_REHASHED' AND target_id=?",
            (legacy_id,),
        ).fetchone()
        assert audit is not None

    # Đăng nhập lại bằng Argon2id mới vẫn thành công
    with TestClient(app, headers=ORIGIN) as client:
        assert _login(client, legacy_email, PW_STRONG).status_code == 200


def test_admin_seeding_env_and_production_blocks_first_user_auto_admin(tmp_path, monkeypatch):
    # 1. Ở chế độ production không có env admin: user đầu tiên BẮT BUỘC là USER
    monkeypatch.setenv("MACH_ENV", "production")
    monkeypatch.delenv("MACH_ADMIN_EMAIL", raising=False)
    monkeypatch.delenv("MACH_ADMIN_PASSWORD", raising=False)
    prod_app = create_app(tmp_path / "prod")
    with TestClient(prod_app, headers=ORIGIN) as client:
        r1 = _register(client, "first.prod@example.test", "Người đầu tiên")
        assert r1.status_code == 201
        assert r1.json()["user"]["rbacRole"] == "USER"
        assert client.get("/api/admin/users").status_code == 403

        # Không cho phép truyền role giả từ client (Pydantic extra=forbid -> 422)
        spoof = client.post(
            "/api/account/register",
            headers=ORIGIN,
            json={
                "email": "spoof@example.test",
                "name": "Spoof",
                "password": PW_STRONG,
                "role": "ADMIN",
            },
        )
        assert spoof.status_code == 422

    # 2. Seed ADMIN từ .env luôn hoạt động kể cả trong production
    monkeypatch.setenv("MACH_ADMIN_EMAIL", "root.admin@example.test")
    monkeypatch.setenv("MACH_ADMIN_PASSWORD", PW_STRONG)
    monkeypatch.setenv("MACH_ADMIN_NAME", "Quản trị gốc")
    seeded_app = create_app(tmp_path / "seeded")
    with TestClient(seeded_app, headers=ORIGIN) as client:
        login_res = _login(client, "root.admin@example.test", PW_STRONG)
        assert login_res.status_code == 200
        assert login_res.json()["user"]["rbacRole"] == "ADMIN"
        assert client.get("/api/admin/users").status_code == 200


def test_full_rbac_dev_access_request_approval_expiry_revoke_and_audit_log(tmp_path, monkeypatch):
    monkeypatch.setenv("MACH_ENV", "development")
    monkeypatch.delenv("MACH_ADMIN_EMAIL", raising=False)
    monkeypatch.delenv("MACH_ADMIN_PASSWORD", raising=False)

    now = [1_700_000_000]
    app = create_app(tmp_path)
    app.state.auth_store.clock = lambda: now[0]

    with (
        TestClient(app, headers=ORIGIN) as admin_c,
        TestClient(app, headers=ORIGIN) as dev_c,
        TestClient(app, headers=ORIGIN) as user_c,
    ):
        # User 1 ở dev mode tự thành ADMIN; User 2 & 3 mặc định là USER
        r_admin = _register(admin_c, "admin@example.test", "Quản trị viên")
        assert r_admin.status_code == 201
        assert r_admin.json()["user"]["rbacRole"] == "ADMIN"

        r_dev = _register(dev_c, "dev@example.test", "Kỹ sư phát triển")
        assert r_dev.status_code == 201
        assert r_dev.json()["user"]["rbacRole"] == "USER"
        dev_id = r_dev.json()["user"]["id"]

        r_user = _register(user_c, "teacher@example.test", "Giáo viên A")
        assert r_user.status_code == 201
        assert r_user.json()["user"]["rbacRole"] == "USER"

        # USER chỉ sửa được hồ sơ cá nhân (yêu cầu CSRF)
        assert (
            user_c.patch(
                "/api/account/profile", headers=ORIGIN, json={"school": "THPT A"}
            ).status_code
            == 403
        )
        upd = user_c.patch(
            "/api/account/profile",
            headers=_csrf_headers(user_c),
            json={"school": "THPT Nguyễn Huệ", "subject": "Toán"},
        )
        assert upd.status_code == 200
        assert upd.json()["user"]["school"] == "THPT Nguyễn Huệ"
        assert user_c.get("/api/admin/users").status_code == 403
        assert user_c.get("/api/directory/users").status_code == 403
        assert (
            user_c.post(
                "/api/access-requests",
                headers=_csrf_headers(user_c),
                json={"reason": "Giáo viên thường thử xin quyền DEV"},
            ).status_code
            == 403
        )

        # ADMIN nâng cấp user 2 lên vai trò DEV
        promote = admin_c.patch(
            f"/api/admin/users/{dev_id}/role",
            headers=_csrf_headers(admin_c),
            json={"role": "DEV"},
        )
        assert promote.status_code == 200
        assert promote.json()["user"]["rbacRole"] == "DEV"

        # ADMIN không được tự hạ quyền khi là ADMIN cuối cùng
        admin_id = r_admin.json()["user"]["id"]
        demote_last = admin_c.patch(
            f"/api/admin/users/{admin_id}/role",
            headers=_csrf_headers(admin_c),
            json={"role": "USER"},
        )
        assert demote_last.status_code == 409

        # DEV mặc định KHÔNG được xem danh sách tài khoản và KHÔNG vào được /api/admin/*
        assert dev_c.get("/api/directory/users").status_code == 403
        assert dev_c.get("/api/admin/users").status_code == 403

        # DEV gửi yêu cầu truy cập kèm lý do
        req_res = dev_c.post(
            "/api/access-requests",
            headers=_csrf_headers(dev_c),
            json={"reason": "Cần rà soát lỗi phân quyền vai trò trên môi trường kiểm thử."},
        )
        assert req_res.status_code == 201
        req_id = req_res.json()["request"]["id"]
        assert req_res.json()["request"]["status"] == "PENDING"

        # Trong lúc PENDING vẫn bị chặn 403
        assert dev_c.get("/api/directory/users").status_code == 403

        # ADMIN duyệt yêu cầu trong 2 giờ
        approve_res = admin_c.post(
            f"/api/admin/access-requests/{req_id}/approve",
            headers=_csrf_headers(admin_c),
            json={"durationHours": 2, "note": "Duyệt để kiểm tra sự cố"},
        )
        assert approve_res.status_code == 200
        assert approve_res.json()["request"]["status"] == "APPROVED"

        # DEV nay xem được danh sách tài khoản (chỉ đọc, ẩn mọi trường nhạy cảm)
        dir_res = dev_c.get("/api/directory/users")
        assert dir_res.status_code == 200
        dir_body = dir_res.json()
        assert dir_body["readOnly"] is True
        assert len(dir_body["users"]) == 3
        for item in dir_body["users"]:
            assert "password" not in item
            assert "password_hash" not in item
            assert "salt" not in item
            assert "csrfToken" not in item
        # DEV vẫn bị chặn ghi/sửa quyền
        assert (
            dev_c.patch(
                f"/api/admin/users/{dev_id}/role",
                headers=_csrf_headers(dev_c),
                json={"role": "ADMIN"},
            ).status_code
            == 403
        )

        # ADMIN thu hồi quyền ngay lập tức -> DEV bị chặn 403 ngay
        revoke_res = admin_c.post(
            f"/api/admin/access-requests/{req_id}/revoke",
            headers=_csrf_headers(admin_c),
            json={"note": "Đã xong việc rà lỗi"},
        )
        assert revoke_res.status_code == 200
        assert revoke_res.json()["request"]["status"] == "REVOKED"
        assert dev_c.get("/api/directory/users").status_code == 403

        # Kiểm tra cơ chế tự hết hạn (TTL): DEV xin lần 2, ADMIN duyệt 1 giờ, tua đồng hồ +2 giờ
        req2 = dev_c.post(
            "/api/access-requests",
            headers=_csrf_headers(dev_c),
            json={"reason": "Kiểm tra bổ sung dữ liệu sau bản vá mới."},
        )
        req2_id = req2.json()["request"]["id"]
        assert (
            admin_c.post(
                f"/api/admin/access-requests/{req2_id}/approve",
                headers=_csrf_headers(admin_c),
                json={"durationHours": 1, "note": "Cấp 1 giờ"},
            ).status_code
            == 200
        )
        assert dev_c.get("/api/directory/users").status_code == 200
        now[0] += 3601
        assert dev_c.get("/api/directory/users").status_code == 403

        # Kiểm tra Audit Log ghi đủ hành động của ADMIN và DEV
        audit_res = admin_c.get("/api/admin/audit-logs")
        assert audit_res.status_code == 200
        actions = [log["action"] for log in audit_res.json()["logs"]]
        for expected in (
            "FIRST_USER_ADMIN_BOOTSTRAPPED",
            "ADMIN_CHANGE_ROLE",
            "DEV_REQUEST_ACCESS",
            "ADMIN_APPROVE_ACCESS",
            "DEV_VIEW_USERS",
            "ADMIN_REVOKE_ACCESS",
        ):
            assert expected in actions, f"Missing audit action {expected} in {actions}"


def test_rate_limiting_safe_errors_and_bad_origin_blocked(tmp_path, monkeypatch):
    monkeypatch.setenv("MACH_ENV", "development")
    app = create_app(tmp_path)
    with TestClient(app, headers=ORIGIN) as client:
        assert _register(client, "victim@example.test", "Người dùng").status_code == 201
        # Trùng email trả thông báo an toàn không lộ email đã tồn tại
        dup = _register(client, "victim@example.test", "Người khác")
        assert dup.status_code == 409
        assert "đã tồn tại" not in dup.json()["error"].lower()

        # Đăng nhập sai mật khẩu hay email không tồn tại trả cùng 1 thông báo an toàn
        bad_pw = _login(client, "victim@example.test", "SaiMatKhau#12345")
        bad_email = _login(client, "nobody@example.test", "SaiMatKhau#12345")
        assert bad_pw.status_code == 401 and bad_email.status_code == 401
        assert bad_pw.json()["error"] == bad_email.json()["error"]

        # Chặn Origin lạ (chống CSRF cross-origin)
        bad_origin = client.post(
            "/api/account/login",
            headers={"Origin": "https://evil.attacker.example"},
            json={"email": "victim@example.test", "password": PW_STRONG},
        )
        assert bad_origin.status_code == 403

        # Rate-limit đăng nhập sau 10 lần sai
        for _ in range(9):
            _login(client, "victim@example.test", "SaiMatKhau#12345")
        limited = _login(client, "victim@example.test", "SaiMatKhau#12345")
        assert limited.status_code == 429

        # Rate-limit đăng ký từ cùng IP sau 5 lần
        for i in range(4):
            _register(client, f"spam{i}@example.test", f"Spam {i}")
        reg_limited = _register(client, "spam-over@example.test", "Spam Over")
        assert reg_limited.status_code == 429


def test_team_mode_4185_shares_rbac_profile_and_audit_log(tmp_path, monkeypatch):
    monkeypatch.setenv("MACH_TEAM_ADMIN_PASSWORD", PW_STRONG)
    team_app = create_team_app(tmp_path)
    with TestClient(team_app, headers=ORIGIN) as client:
        login = _login(client, "dev_test", PW_STRONG)
        assert login.status_code == 200
        assert login.json()["user"]["rbacRole"] == "ADMIN"
        assert client.get("/api/account/profile").status_code == 200
        assert client.get("/api/admin/users").status_code == 200
        assert client.get("/api/admin/audit-logs").status_code == 200


def test_legacy_admin_session_without_csrf_auto_heals_on_account_and_profile(tmp_path):
    """Phiên Admin cũ tạo trước khi có CSRF (csrf_token_hash rỗng, không có cookie soande_csrf)
    phải tự được cấp bù mã CSRF khi tải /api/account hoặc /api/account/profile để lưu hồ sơ.
    """
    app = create_app(tmp_path)
    with TestClient(app, headers=ORIGIN) as client:
        reg = _register(client, "admin_legacy@truonghoc.edu.vn", PW_STRONG, "Quản trị viên")
        assert reg.status_code == 201

        # Giả lập phiên cũ trước migration: xóa csrf_token_hash trong DB và xóa cookie soande_csrf
        with app.state.auth_store.connect() as db:
            db.execute("UPDATE sessions SET csrf_token_hash = ''")
        client.cookies.delete("soande_csrf")

        # Tải /api/account tự cấp bù mã CSRF hợp lệ và gắn lại cookie soande_csrf
        acc = client.get("/api/account")
        assert acc.status_code == 200
        healed_csrf = acc.json()["csrfToken"]
        assert healed_csrf
        assert client.cookies.get("soande_csrf") == healed_csrf

        # Lưu hồ sơ với mã CSRF vừa cấp bù phải thành công 200
        upd = client.patch(
            "/api/account/profile",
            json={"name": "Quản trị viên", "school": "THPT Chuyên", "subject": "Toán học"},
            headers={"X-CSRF-Token": healed_csrf},
        )
        assert upd.status_code == 200, upd.text
        assert upd.json()["user"]["school"] == "THPT Chuyên"

        # Giả lập mất/lệch cookie do chuyển cổng 4182 <-> 4185:
        # GET /api/account/profile cũng tự đồng bộ lại mã CSRF
        client.cookies.delete("soande_csrf")
        prof = client.get("/api/account/profile", cookies={"soande_csrf": "stale-from-other-port"})
        assert prof.status_code == 200
        fresh_csrf = prof.json()["csrfToken"]
        assert fresh_csrf and fresh_csrf != "stale-from-other-port"
        assert prof.cookies.get("soande_csrf") == fresh_csrf

        upd2 = client.patch(
            "/api/account/profile",
            json={"bio": "Tổ trưởng chuyên môn"},
            headers={"X-CSRF-Token": fresh_csrf},
        )
        assert upd2.status_code == 200, upd2.text
        assert upd2.json()["user"]["bio"] == "Tổ trưởng chuyên môn"


def test_wave3_validation_422_strips_password_and_dev_denial_audited(tmp_path, monkeypatch):
    """422 trên 4182 không trả mật khẩu thô; duyệt DEV phải có hạn; DEV bị chặn được ghi log."""
    monkeypatch.setenv("MACH_ENV", "development")
    app = create_app(tmp_path)
    with TestClient(app, headers=ORIGIN) as client:
        secret_short = "Secr3t!"
        bad_reg = client.post(
            "/api/account/register",
            json={"email": "test422@example.test", "password": secret_short, "name": "GV"},
        )
        assert bad_reg.status_code == 422
        assert secret_short not in bad_reg.text

        # Đăng ký ADMIN + DEV
        adm = _register(client, "adm3@example.test", "Admin")
        assert adm.status_code == 201
        adm_csrf = adm.json()["csrfToken"]
        adm_cookie = dict(client.cookies)

        client.cookies.clear()
        dev = _register(client, "dev3@example.test", "Dev")
        assert dev.status_code == 201
        dev_id = dev.json()["user"]["id"]
        dev_csrf = dev.json()["csrfToken"]
        dev_cookie = dict(client.cookies)

        # ADMIN nâng dev3 -> DEV
        client.cookies.clear()
        client.cookies.update(adm_cookie)
        up = client.patch(
            f"/api/admin/users/{dev_id}/role",
            json={"role": "DEV"},
            headers={"X-CSRF-Token": adm_csrf},
        )
        assert up.status_code == 200

        # DEV cố đọc directory khi chưa được duyệt -> 403 + ghi DEV_VIEW_USERS_DENIED
        client.cookies.clear()
        client.cookies.update(dev_cookie)
        denied = client.get("/api/directory/users")
        assert denied.status_code == 403

        # DEV gửi yêu cầu, ADMIN thử duyệt với durationHours=None -> bị chặn 422
        req = client.post(
            "/api/access-requests",
            json={"reason": "Kiểm tra sự cố đăng nhập của giáo viên."},
            headers={"X-CSRF-Token": dev_csrf},
        )
        assert req.status_code == 201
        req_id = req.json()["request"]["id"]

        client.cookies.clear()
        client.cookies.update(adm_cookie)
        bad_approve = client.post(
            f"/api/admin/access-requests/{req_id}/approve",
            json={"durationHours": None, "note": "Thử không giới hạn"},
            headers={"X-CSRF-Token": adm_csrf},
        )
        assert bad_approve.status_code == 422

        logs = client.get("/api/admin/audit-logs").json()["logs"]
        assert any(item["action"] == "DEV_VIEW_USERS_DENIED" for item in logs)


def test_admin_governance_self_protection_search_lock_revoke_reset(tmp_path, monkeypatch):
    """Kiểm thử quản trị thực tế: chống tự hủy ADMIN, cảnh báo sai MK, lọc/phân trang, khóa/mở,
    thu hồi phiên và cấp mật khẩu tạm 1 lần."""
    monkeypatch.setenv("MACH_ENV", "development")
    monkeypatch.delenv("MACH_ADMIN_EMAIL", raising=False)
    monkeypatch.delenv("MACH_ADMIN_PASSWORD", raising=False)
    app = create_app(tmp_path)

    with (
        TestClient(app, headers=ORIGIN) as admin_c,
        TestClient(app, headers=ORIGIN) as admin2_c,
        TestClient(app, headers=ORIGIN) as teacher_c,
        TestClient(app, headers=ORIGIN) as probe_c,
    ):
        r_admin = _register(admin_c, "admin-gov@example.test", "Quản trị Chính")
        assert r_admin.status_code == 201
        admin_id = r_admin.json()["user"]["id"]

        r_admin2 = _register(admin2_c, "admin-sub@example.test", "Quản trị Phụ")
        assert r_admin2.status_code == 201
        admin2_id = r_admin2.json()["user"]["id"]

        r_teacher = _register(teacher_c, "gv-toan@example.test", "Cô Lan Toán")
        assert r_teacher.status_code == 201
        teacher_id = r_teacher.json()["user"]["id"]

        # Nâng admin2 lên ADMIN để xác minh self-protection vẫn chặn ngay cả khi có 2 ADMIN
        assert (
            admin_c.patch(
                f"/api/admin/users/{admin2_id}/role",
                headers=_csrf_headers(admin_c),
                json={"role": "ADMIN"},
            ).status_code
            == 200
        )

        # 1) Chống tự hủy trên chính tài khoản ADMIN đang đăng nhập (kể cả khi có 2 ADMIN)
        assert (
            admin_c.patch(
                f"/api/admin/users/{admin_id}/role",
                headers=_csrf_headers(admin_c),
                json={"role": "USER"},
            ).status_code
            == 409
        )
        assert (
            admin_c.patch(
                f"/api/admin/users/{admin_id}/status",
                headers=_csrf_headers(admin_c),
                json={"isActive": False, "reason": "Thử tự khóa chính mình"},
            ).status_code
            == 409
        )
        assert (
            admin_c.post(
                f"/api/admin/users/{admin_id}/revoke-sessions",
                headers=_csrf_headers(admin_c),
            ).status_code
            == 409
        )
        assert (
            admin_c.post(
                f"/api/admin/users/{admin_id}/reset-password",
                headers=_csrf_headers(admin_c),
            ).status_code
            == 409
        )

        # 2) Giả lập 3 lần nhập sai mật khẩu vào tài khoản giáo viên -> lên cảnh báo riskLevel
        for _ in range(3):
            bad = probe_c.post(
                "/api/account/login",
                json={"email": "gv-toan@example.test", "password": "SaiMatKhau#999999"},
            )
            assert bad.status_code == 401

        # Tìm kiếm, lọc status=warning và phân trang
        warn_page = admin_c.get("/api/admin/users?status=warning&page=1&pageSize=2")
        assert warn_page.status_code == 200
        warn_body = warn_page.json()
        assert warn_body["summary"]["total"] == 3
        assert warn_body["summary"]["atRisk"] == 1
        assert len(warn_body["users"]) == 1
        assert warn_body["users"][0]["email"] == "gv-toan@example.test"
        assert warn_body["users"][0]["failedLoginCount"] == 3
        assert warn_body["users"][0]["riskLevel"] == "warning"

        # Phân trang pageSize=2 trên 3 tài khoản -> totalPages=2
        p1 = admin_c.get("/api/admin/users?page=1&pageSize=2").json()
        p2 = admin_c.get("/api/admin/users?page=2&pageSize=2").json()
        assert p1["pagination"]["totalPages"] == 2
        assert len(p1["users"]) == 2
        assert len(p2["users"]) == 1

        # Xem chi tiết user kèm recentLogs (có LOGIN_FAILED_ALERT)
        detail = admin_c.get(f"/api/admin/users/{teacher_id}")
        assert detail.status_code == 200
        d_json = detail.json()
        assert d_json["user"]["failedLoginCount"] == 3
        assert any(lg["action"] == "LOGIN_FAILED_ALERT" for lg in d_json["recentLogs"])

        # USER thường không vào được các endpoint quản trị mới
        assert teacher_c.get(f"/api/admin/users/{teacher_id}").status_code == 403
        assert (
            teacher_c.patch(
                f"/api/admin/users/{admin2_id}/status",
                headers=_csrf_headers(teacher_c),
                json={"isActive": False, "reason": "Thử lạm quyền"},
            ).status_code
            == 403
        )

        # 3) Khóa tài khoản bắt buộc có lý do >= 5 ký tự
        no_reason = admin_c.patch(
            f"/api/admin/users/{teacher_id}/status",
            headers=_csrf_headers(admin_c),
            json={"isActive": False, "reason": "ngắn"},
        )
        assert no_reason.status_code == 400

        lock_res = admin_c.patch(
            f"/api/admin/users/{teacher_id}/status",
            headers=_csrf_headers(admin_c),
            json={"isActive": False, "reason": "Phát hiện đăng nhập sai liên tiếp nghi lộ MK"},
        )
        assert lock_res.status_code == 200
        assert lock_res.json()["user"]["isActive"] is False
        # Phiên đang mở của giáo viên bị vô hiệu hóa ngay lập tức
        assert teacher_c.get("/api/account/profile").status_code == 401
        # Đăng nhập lại bằng mật khẩu đúng cũng bị chặn 403 khi đang khóa
        blocked_login = probe_c.post(
            "/api/account/login",
            json={"email": "gv-toan@example.test", "password": PW_STRONG},
        )
        assert blocked_login.status_code == 403

        # 4) Mở khóa -> reset failedLoginCount về 0 và cho đăng nhập lại
        unlock_res = admin_c.patch(
            f"/api/admin/users/{teacher_id}/status",
            headers=_csrf_headers(admin_c),
            json={"isActive": True, "reason": "Đã xác minh với giáo viên"},
        )
        assert unlock_res.status_code == 200
        assert unlock_res.json()["user"]["isActive"] is True
        assert unlock_res.json()["user"]["failedLoginCount"] == 0

        relogin = teacher_c.post(
            "/api/account/login",
            json={"email": "gv-toan@example.test", "password": PW_STRONG},
        )
        assert relogin.status_code == 200
        assert teacher_c.get("/api/account/profile").status_code == 200

        # 5) Thu hồi mọi phiên đang mở của giáo viên (không khóa tài khoản)
        rev = admin_c.post(
            f"/api/admin/users/{teacher_id}/revoke-sessions",
            headers=_csrf_headers(admin_c),
        )
        assert rev.status_code == 200
        assert rev.json()["revokedSessions"] >= 1
        assert teacher_c.get("/api/account/profile").status_code == 401

        # 6) Cấp mật khẩu tạm 1 lần -> đăng nhập được bằng mật khẩu tạm, không lộ vào audit log
        reset = admin_c.post(
            f"/api/admin/users/{teacher_id}/reset-password",
            headers=_csrf_headers(admin_c),
        )
        assert reset.status_code == 200
        temp_pw = reset.json()["temporaryPassword"]
        assert len(temp_pw) >= 12
        assert (
            teacher_c.post(
                "/api/account/login",
                json={"email": "gv-toan@example.test", "password": temp_pw},
            ).status_code
            == 200
        )
        all_logs = admin_c.get("/api/admin/audit-logs").json()["logs"]
        actions = {lg["action"] for lg in all_logs}
        assert {
            "ADMIN_DISABLE_USER",
            "ADMIN_ENABLE_USER",
            "ADMIN_REVOKE_SESSIONS",
            "ADMIN_RESET_PASSWORD",
        } <= actions
        assert temp_pw not in str(all_logs)
