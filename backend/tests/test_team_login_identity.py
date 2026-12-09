"""Phân loại định danh đăng nhập bằng dữ liệu tự viết, không tài khoản thật."""

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from mach_backend.team_accounts import TeamAccounts
from mach_backend.team_workspace import create_team_app

PASSWORD = "mat-khau-chi-dung-test"


@pytest.fixture
def app(tmp_path, monkeypatch):
    monkeypatch.setenv("MACH_TEAM_ADMIN_PASSWORD", PASSWORD)
    return create_team_app(tmp_path)


@pytest.mark.parametrize(
    ("value", "status", "message"),
    [
        ("dev_", 401, "Tên tài khoản hoặc mật khẩu chưa đúng."),
        ("missing@example.test", 401, "Email hoặc mật khẩu chưa đúng."),
        ("dev_test", 401, "Tên tài khoản hoặc mật khẩu chưa đúng."),
        ("name@domain", 400, "Nhập email hợp lệ."),
        ("bad name", 400, "Tên tài khoản cần từ 3 đến 100 ký tự"),
        ("xy", 400, "Tên tài khoản cần từ 3 đến 100 ký tự"),
        ("x' OR 1=1", 400, "Tên tài khoản cần từ 3 đến 100 ký tự"),
    ],
)
def test_login_classifies_identity_and_reports_correct_error(app, value, status, message):
    with TestClient(app, headers={"Origin": "http://testserver"}) as client:
        response = client.post(
            "/api/account/login", json={"email": value, "password": "mat-khau-khong-dung"}
        )
        assert response.status_code == status
        assert message in response.json()["error"]
        assert client.get("/api/account").status_code == 401


def test_login_matches_stored_username_or_email_without_prefix_aliases(app):
    accounts = app.state.accounts
    member = accounts.create(
        "member@example.test", PASSWORD, "Thành viên", accounts.invite(email="member@example.test")
    )
    with TestClient(app, headers={"Origin": "http://testserver"}) as client:
        for value, role in [(" DEV_TEST ", "admin"), (" MEMBER@EXAMPLE.TEST ", "member")]:
            response = client.post(
                "/api/account/login", json={"email": value, "password": PASSWORD}
            )
            assert response.status_code == 200
            assert response.json()["user"]["role"] == role
            client.post("/api/account/logout")
        assert (
            client.post(
                "/api/account/login", json={"email": "member", "password": PASSWORD}
            ).status_code
            == 401
        )
        with accounts.connect() as db:
            db.execute("UPDATE users SET email='staff.one' WHERE id=?", (member["id"],))
        response = client.post(
            "/api/account/login", json={"email": " STAFF.ONE ", "password": PASSWORD}
        )
        assert response.status_code == 200
        assert response.json()["user"]["id"] == member["id"]


def test_registration_still_requires_invited_email(tmp_path):
    accounts = TeamAccounts(tmp_path)
    for value in ("dev_test", "staff.one"):
        with pytest.raises(HTTPException) as error:
            accounts.create(value, PASSWORD, "Tài khoản thử", accounts.invite())
        assert error.value.status_code == 400
        assert error.value.detail == "Nhập email hợp lệ."
