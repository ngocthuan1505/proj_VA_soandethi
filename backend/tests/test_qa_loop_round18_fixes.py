"""Kiểm thử hồi quy QA Vòng 18: favicon và trang HTML thân thiện khi /s/{token} lỗi 404/401."""

from __future__ import annotations

from pathlib import Path
from uuid import uuid4

from fastapi.testclient import TestClient

from mach_backend import workspace_shares
from mach_backend.local_workspace import create_app
from mach_backend.team_workspace import create_team_app

ORIGIN = {"Origin": "http://testserver"}
BROWSER_ACCEPT = {"Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"}
PASSWORD = "mat-khau-chi-dung-test"


def _seed_exam(client: TestClient) -> dict:
    exam = {
        "id": str(uuid4()),
        "revision": 2,
        "title": "Đề chia sẻ Vòng 18",
        "subject": "Toán",
        "grade": "10",
        "minutes": 45,
        "questions": [
            {
                "id": str(uuid4()),
                "type": "mcq",
                "stem": "Giá trị của 1 + 1 là?",
                "options": ["1", "2", "3", "4"],
                "answer": 1,
                "answerKnown": True,
                "points": 1.0,
            }
        ],
    }
    client.put(
        "/api/kv",
        json={"key": "state", "value": {"exams": [exam], "prefs": [], "current": exam["id"]}},
    ).raise_for_status()
    return exam


def test_shared_page_includes_favicon_and_renders_friendly_404_html_for_browser(
    tmp_path: Path, monkeypatch
):
    def export_stub(body, directory, base):
        (directory / "view.html").write_text(
            "<!doctype html><html><head><title>Đề</title></head><body>Đề chia sẻ</body></html>",
            encoding="utf-8",
        )
        return {"filename": "view.html"}

    monkeypatch.setattr(workspace_shares, "export_file", export_stub)

    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        exam = _seed_exam(client)
        res = client.post(
            "/api/share",
            json={"examId": exam["id"], "baseRevision": exam["revision"], "allowCopy": True},
        )
        assert res.status_code == 200, res.text
        token = res.json()["token"]

        ok_page = client.get(f"/s/{token}", headers=BROWSER_ACCEPT)
        assert ok_page.status_code == 200
        icon_tag = '<link rel="icon" href="/assets/exam-icon.svg" type="image/svg+xml">'
        css_tag = '<link rel="stylesheet" href="/assets/shared-view.css">'
        assert icon_tag in ok_page.text
        assert css_tag in ok_page.text
        assert ok_page.text.index(icon_tag) < ok_page.text.index("<body>")
        assert ok_page.text.index(css_tag) < ok_page.text.index("<body>")

        # Trình duyệt mở token sai hoặc đã thu hồi -> 404 HTML thân thiện + headers bảo mật
        not_found_html = client.get("/s/khong-ton-tai", headers=BROWSER_ACCEPT)
        assert not_found_html.status_code == 404
        assert "text/html" in not_found_html.headers["content-type"]
        assert icon_tag in not_found_html.text
        assert css_tag in not_found_html.text
        assert not_found_html.text.index(icon_tag) < not_found_html.text.index("<body>")
        assert "Liên kết không tồn tại hoặc đã thu hồi." in not_found_html.text
        assert '<a href="/">Quay về Soạn đề thi</a>' in not_found_html.text
        assert not_found_html.headers["cache-control"] == "no-store"
        assert not_found_html.headers["referrer-policy"] == "no-referrer"
        assert not_found_html.headers["x-robots-tag"] == "noindex, nofollow"
        assert not_found_html.headers["x-content-type-options"] == "nosniff"

        # API client (không gửi Accept: text/html hoặc ưu tiên JSON) vẫn giữ JSON detail
        not_found_api = client.get("/s/khong-ton-tai")
        assert not_found_api.status_code == 404
        assert "application/json" in not_found_api.headers["content-type"]
        assert not_found_api.json()["detail"] == "Liên kết không tồn tại hoặc đã thu hồi."

        prefer_json = client.get(
            "/s/khong-ton-tai",
            headers={"Accept": "application/json, text/html;q=0.5"},
        )
        assert prefer_json.status_code == 404
        assert "application/json" in prefer_json.headers["content-type"]


def test_team_only_shared_page_renders_friendly_401_html_and_preserves_json_api(
    tmp_path: Path, monkeypatch
):
    def export_stub(body, directory, base):
        (directory / "view.html").write_text("<body>Đề nhóm</body>", encoding="utf-8")
        return {"filename": "view.html"}

    monkeypatch.setattr(workspace_shares, "export_file", export_stub)
    monkeypatch.setenv("MACH_TEAM_ADMIN_PASSWORD", PASSWORD)

    app = create_team_app(tmp_path)
    with TestClient(app, headers=ORIGIN) as author:
        author.post("/api/account/login", json={"email": "dev_test", "password": PASSWORD})
        exam = _seed_exam(author)
        res = author.post(
            "/api/share",
            json={
                "examId": exam["id"],
                "baseRevision": exam["revision"],
                "team": True,
                "allowCopy": False,
                "answers": False,
            },
        )
        assert res.status_code == 200, res.text
        token = res.json()["token"]

    with TestClient(app, headers=ORIGIN) as guest:
        unauth_html = guest.get(f"/s/{token}", headers=BROWSER_ACCEPT)
        assert unauth_html.status_code == 401
        assert "text/html" in unauth_html.headers["content-type"]
        assert (
            '<link rel="icon" href="/assets/exam-icon.svg" type="image/svg+xml">'
            in unauth_html.text
        )
        assert '<link rel="stylesheet" href="/assets/shared-view.css">' in unauth_html.text
        assert '<a href="/">Quay về Soạn đề thi</a>' in unauth_html.text
        assert unauth_html.headers["cache-control"] == "no-store"

        unauth_api = guest.get(f"/s/{token}")
        assert unauth_api.status_code == 401
        assert "application/json" in unauth_api.headers["content-type"]


def test_real_exam_html_shared_page_places_favicon_in_head_before_body(tmp_path: Path):
    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        exam = _seed_exam(client)
        res = client.post(
            "/api/share",
            json={"examId": exam["id"], "baseRevision": exam["revision"], "allowCopy": True},
        )
        assert res.status_code == 200, res.text
        token = res.json()["token"]

        page = client.get(f"/s/{token}", headers=BROWSER_ACCEPT)
        assert page.status_code == 200
        icon_tag = '<link rel="icon" href="/assets/exam-icon.svg" type="image/svg+xml">'
        assert icon_tag in page.text
        assert page.text.index(icon_tag) < page.text.index("<body>")
        assert page.text.index("<body>") < page.text.index('<nav class="shared-bar"')
