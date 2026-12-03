"""Kiểm thử QA04: tải đồng thời 2 phiên giáo viên, start_lock không treo, SSE, xung đột & HTTPS."""

from __future__ import annotations

import asyncio
import json
import time
from pathlib import Path
from typing import Any
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient

from mach_backend.local_workspace import create_app
from mach_backend.team_workspace import COOKIE, create_team_app

PASSWORD = "mat-khau-chi-dung-test-qa04"
SOURCE_TEXT = (
    "Vận tốc trung bình bằng quãng đường chia thời gian đi hết quãng đường đó, "
    "đơn vị chuẩn là m/s hoặc km/h."
)


def _make_exam(title: str, *, exam_id: str | None = None, revision: int = 1) -> dict[str, Any]:
    return {
        "id": exam_id or str(uuid4()),
        "revision": revision,
        "title": title,
        "subject": "Vật lí",
        "grade": "8",
        "minutes": 45,
        "matrixConfirmed": True,
        "matrix": [{"topic": "Vận tốc", "targets": [1, 0, 0]}],
        "questions": [
            {
                "id": str(uuid4()),
                "v": 1,
                "type": "mcq",
                "points": 1.0,
                "topic": "Vận tốc",
                "level": "Nhận biết",
                "stem": "Một xe đi 60 km trong 2 giờ. Vận tốc của xe là:",
                "options": ["20 km/h", "30 km/h", "40 km/h", "50 km/h"],
                "answer": 1,
                "answerKnown": True,
                "explanation": "$v = 60 / 2 = 30\\text{ km/h}$.",
            }
        ],
    }


def _seed_team_two_teachers(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    *,
    agent_call: Any = None,
) -> tuple[Any, dict[str, Any], dict[str, Any]]:
    monkeypatch.setenv("MACH_TEAM_ADMIN_PASSWORD", PASSWORD)
    app = create_team_app(tmp_path, agent_call=agent_call, clock=lambda: 10_000)
    accounts = app.state.accounts
    admin = accounts.administrator()
    assert admin is not None
    member = accounts.create(
        "gv_b@example.test",
        PASSWORD,
        "Giáo viên B",
        accounts.invite(email="gv_b@example.test"),
    )
    return app, admin, member


async def _async_login(
    client: httpx.AsyncClient, email: str, *, origin: str = "http://testserver"
) -> None:
    res = await client.post(
        "/api/account/login",
        json={"email": email, "password": PASSWORD},
        headers={"Origin": origin},
    )
    assert res.status_code == 200, res.text


def test_qa04_https_origin_behind_reverse_proxy_team_and_local(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    """Kiểm MACH_TEAM_HTTPS=1 cho phép Origin https://<host> sau reverse proxy."""
    monkeypatch.setenv("MACH_TEAM_ADMIN_PASSWORD", PASSWORD)
    monkeypatch.setenv("MACH_TEAM_ALLOWED_HOSTS", "lop.truong.edu.vn")
    monkeypatch.setenv("MACH_TEAM_HTTPS", "1")

    team_app = create_team_app(tmp_path / "team")
    https_origin = {"Origin": "https://lop.truong.edu.vn"}

    # Sau reverse proxy (--no-proxy-headers), Uvicorn nhận http:// nhưng trình duyệt gửi https://
    with TestClient(
        team_app,
        base_url="http://lop.truong.edu.vn",
        headers=https_origin,
    ) as client:
        login_res = client.post(
            "/api/account/login",
            json={"email": "dev_test", "password": PASSWORD},
        )
        assert login_res.status_code == 200, login_res.text
        set_cookie = login_res.headers.get("set-cookie", "")
        assert "Secure" in set_cookie

        # TestClient với base_url http:// không tự gửi lại cookie Secure -> gắn cookie vào client
        token = login_res.cookies.get(COOKIE)
        assert token
        client.cookies.set(COOKIE, token)
        kv_res = client.put(
            "/api/kv",
            headers={**https_origin, "If-Match": "0"},
            json={"key": "state", "value": {"exams": [], "prefs": []}},
        )
        assert kv_res.status_code == 200, kv_res.text

        # Origin lạ hoặc sai cổng hoặc thiếu Origin vẫn bị chặn 403
        for bad_headers in (
            {"Origin": "https://evil.test"},
            {"Origin": "https://lop.truong.edu.vn:8443"},
            {"Origin": "https://lop.truong.edu.vn/"},
        ):
            bad = client.post(
                "/api/account/login",
                json={"email": "dev_test", "password": PASSWORD},
                headers=bad_headers,
            )
            assert bad.status_code == 403

    # Host chưa khai báo trong MACH_TEAM_ALLOWED_HOSTS bị từ chối 403
    with TestClient(
        team_app,
        base_url="http://untrusted.test",
        headers={"Origin": "https://untrusted.test"},
    ) as untrusted:
        assert untrusted.get("/api/team/health").status_code == 403

    # Kiểm trực tiếp local_workspace.create_app khi bật MACH_TEAM_HTTPS=1
    local_app = create_app(tmp_path / "local")
    with TestClient(
        local_app,
        base_url="http://localhost",
        headers={"Origin": "https://localhost"},
    ) as local_client:
        ok = local_client.put(
            "/api/kv",
            headers={"Origin": "https://localhost", "If-Match": "0"},
            json={"key": "state", "value": {"exams": [], "prefs": []}},
        )
        assert ok.status_code == 200, ok.text
        evil = local_client.put(
            "/api/kv",
            headers={"Origin": "https://evil.test", "If-Match": "1"},
            json={"key": "state", "value": {"exams": [], "prefs": []}},
        )
        assert evil.status_code == 403

    # Khi tắt MACH_TEAM_HTTPS=0, Origin https:// lên backend http:// phải bị từ chối 403
    monkeypatch.setenv("MACH_TEAM_HTTPS", "0")
    with TestClient(
        team_app,
        base_url="http://lop.truong.edu.vn",
        headers=https_origin,
    ) as no_https_client:
        denied = no_https_client.post(
            "/api/account/login",
            json={"email": "dev_test", "password": PASSWORD},
        )
        assert denied.status_code == 403


def test_qa04_start_lock_returns_instant_409_job_limit_without_blocking(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    """Kiểm start_lock chỉ giữ bộ đếm slot: phiên 2 nhận 409 job_limit tức thì, không bị treo."""

    async def scenario() -> None:
        started = asyncio.Event()
        release = asyncio.Event()

        async def slow_chat(purpose: str, _body: dict[str, Any]) -> dict[str, Any]:
            started.set()
            await release.wait()
            return {"content": json.dumps({"message": f"Hoàn tất {purpose}"})}

        app, admin, member = _seed_team_two_teachers(tmp_path, monkeypatch, agent_call=slow_chat)
        exam_a = _make_exam("Đề GV A")
        exam_b = _make_exam("Đề GV B")

        async with (
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app),
                base_url="http://testserver",
                headers={"Origin": "http://testserver"},
            ) as client_a,
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app),
                base_url="http://testserver",
                headers={"Origin": "http://testserver"},
            ) as client_b,
        ):
            await _async_login(client_a, admin["email"])
            await _async_login(client_b, member["email"])

            await client_a.put(
                "/api/kv",
                headers={"If-Match": "0"},
                json={"key": "state", "value": {"exams": [exam_a], "prefs": []}},
            )
            await client_b.put(
                "/api/kv",
                headers={"If-Match": "0"},
                json={"key": "state", "value": {"exams": [exam_b], "prefs": []}},
            )

            # Phiên A bắt đầu gọi AI đang chạy dở trong child(...)
            task_a = asyncio.create_task(
                client_a.post(
                    "/api/assistant/chat",
                    json={"text": "Tóm tắt đề", "exam": exam_a, "consent": True},
                )
            )
            await asyncio.wait_for(started.wait(), timeout=2.0)

            # Phiên B gọi các tuyến AI (gồm /proposals, /matrix/approve, /proposals/generate, /chat)
            # phải nhận 409 job_limit TỨC THÌ thay vì treo chờ task_a!
            t0 = time.monotonic()
            for path, body in (
                ("/api/assistant/chat", {"text": "Hỏi đồng thời", "exam": exam_b, "consent": True}),
                (f"/api/exams/{exam_b['id']}/proposals", {}),
                (
                    f"/api/exams/{exam_b['id']}/matrix/approve",
                    {"baseRevision": 1, "sourceText": SOURCE_TEXT, "sourceName": "Nguồn B"},
                ),
                (f"/api/exams/{exam_b['id']}/proposals/generate", {}),
            ):
                blocked = await asyncio.wait_for(client_b.post(path, json=body), timeout=1.0)
                assert blocked.status_code == 409, f"{path}: {blocked.status_code} {blocked.text}"
                data = blocked.json()
                assert data["code"] == "job_limit"
                assert data["error"] and data["message"] == data["error"]
            elapsed = time.monotonic() - t0
            assert elapsed < 1.0, (
                f"Phiên B bị chậm bất thường khi nhận 409 job_limit: {elapsed:.2f}s"
            )

            # Các thao tác không gọi AI của phiên B vẫn hoạt động bình thường song song
            kv_b = await asyncio.wait_for(client_b.get("/api/kv?key=state"), timeout=1.0)
            assert kv_b.status_code == 200
            assert kv_b.json()["value"]["exams"][0]["title"] == "Đề GV B"

            # Nhả phiên A -> slot được giải phóng -> phiên B gọi AI tiếp theo thành công
            release.set()
            res_a = await asyncio.wait_for(task_a, timeout=2.0)
            assert res_a.status_code == 200, res_a.text

            approve_b = await client_b.post(
                f"/api/exams/{exam_b['id']}/matrix/approve",
                json={"baseRevision": 1, "sourceText": SOURCE_TEXT, "sourceName": "Nguồn B"},
            )
            assert approve_b.status_code == 200, approve_b.text

    asyncio.run(scenario())


def test_qa04_two_teachers_generate_cancel_and_sse_last_event_id(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    """Kiểm 2 phiên GV tạo đề, chặn slot 409, hủy job và kết nối lại SSE bằng Last-Event-ID."""

    async def scenario() -> None:
        gen_started = asyncio.Event()

        async def slow_generate(_purpose: str, _body: dict[str, Any]) -> dict[str, Any]:
            gen_started.set()
            await asyncio.sleep(30)
            return {}

        app, admin, member = _seed_team_two_teachers(
            tmp_path, monkeypatch, agent_call=slow_generate
        )
        exam_a = _make_exam("Đề sinh AI A")
        exam_b = _make_exam("Đề sinh AI B")

        async with (
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app),
                base_url="http://testserver",
                headers={"Origin": "http://testserver"},
            ) as client_a,
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app),
                base_url="http://testserver",
                headers={"Origin": "http://testserver"},
            ) as client_b,
        ):
            await _async_login(client_a, admin["email"])
            await _async_login(client_b, member["email"])

            await client_a.put(
                "/api/kv",
                headers={"If-Match": "0"},
                json={"key": "state", "value": {"exams": [exam_a], "prefs": []}},
            )
            await client_b.put(
                "/api/kv",
                headers={"If-Match": "0"},
                json={"key": "state", "value": {"exams": [exam_b], "prefs": []}},
            )

            approve_a = (
                await client_a.post(
                    f"/api/exams/{exam_a['id']}/matrix/approve",
                    json={"baseRevision": 1, "sourceText": SOURCE_TEXT, "sourceName": "Nguồn A"},
                )
            ).json()
            approve_b = (
                await client_b.post(
                    f"/api/exams/{exam_b['id']}/matrix/approve",
                    json={"baseRevision": 1, "sourceText": SOURCE_TEXT, "sourceName": "Nguồn B"},
                )
            ).json()

            cfg_a = (await client_a.get("/api/config")).json()
            cfg_b = (await client_b.get("/api/config")).json()

            gen_payload_a = {
                **{k: v for k, v in approve_a.items() if k not in {"sourceMode", "sourceNotice"}},
                "requestId": str(uuid4()),
                "consent": True,
                "requireEvidence": True,
            }
            gen_payload_b = {
                **{k: v for k, v in approve_b.items() if k not in {"sourceMode", "sourceNotice"}},
                "requestId": str(uuid4()),
                "consent": True,
                "requireEvidence": True,
            }

            # 1) GV A khởi chạy tác vụ sinh đề (202 Accepted)
            sub_a = await client_a.post(
                f"/api/exams/{exam_a['id']}/proposals/generate",
                json=gen_payload_a,
                headers={"X-PoC-Config": cfg_a["fingerprint"]},
            )
            assert sub_a.status_code == 202, sub_a.text
            job_a = sub_a.json()["jobId"]
            await asyncio.wait_for(gen_started.wait(), timeout=2.0)

            # 2) GV B khởi chạy đồng thời -> bị chặn ngay 409 job_limit
            sub_b_blocked = await asyncio.wait_for(
                client_b.post(
                    f"/api/exams/{exam_b['id']}/proposals/generate",
                    json=gen_payload_b,
                    headers={"X-PoC-Config": cfg_b["fingerprint"]},
                ),
                timeout=1.0,
            )
            assert sub_b_blocked.status_code == 409
            assert sub_b_blocked.json()["code"] == "job_limit"

            # 3) GV A hủy tác vụ đang chạy
            cancelled = await client_a.post(
                f"/api/exams/{exam_a['id']}/proposals/{job_a}/cancel",
                json={},
            )
            assert cancelled.status_code == 200, cancelled.text
            assert cancelled.json()["status"] == "cancelled"

            # 4) Kết nối SSE và kiểm tra nối lại bằng Last-Event-ID (0 -> 1 -> 2)
            full_sse = await client_a.get(f"/api/exams/{exam_a['id']}/proposals/{job_a}/events")
            assert full_sse.status_code == 200
            assert "id: 2\n" in full_sse.text
            assert "event: patch\n" in full_sse.text

            resumed_from_1 = await client_a.get(
                f"/api/exams/{exam_a['id']}/proposals/{job_a}/events",
                headers={"Last-Event-ID": "1"},
            )
            assert resumed_from_1.status_code == 200
            assert "id: 2\n" in resumed_from_1.text
            assert "event: patch\n" in resumed_from_1.text
            last_data = json.loads(resumed_from_1.text.rsplit("data: ", 1)[1].strip())
            assert last_data["status"] == "cancelled"
            assert last_data["sequence"] == 2

            resumed_from_2 = await client_a.get(
                f"/api/exams/{exam_a['id']}/proposals/{job_a}/events",
                headers={"Last-Event-ID": "2"},
            )
            assert resumed_from_2.status_code == 200
            assert resumed_from_2.text.strip() == ""

            # 5) Sau khi GV A hủy xong, GV B khởi chạy tác vụ tạo đề được chấp nhận (202)
            gen_started.clear()
            sub_b_ok = await client_b.post(
                f"/api/exams/{exam_b['id']}/proposals/generate",
                json=gen_payload_b,
                headers={"X-PoC-Config": cfg_b["fingerprint"]},
            )
            assert sub_b_ok.status_code == 202, sub_b_ok.text
            job_b = sub_b_ok.json()["jobId"]
            await asyncio.wait_for(gen_started.wait(), timeout=2.0)
            await client_b.post(f"/api/exams/{exam_b['id']}/proposals/{job_b}/cancel", json={})

    asyncio.run(scenario())


def test_qa04_stale_snapshot_409_export_downloads_and_workspace_isolation(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    """Kiểm 409 stale_snapshot, tải bản xuất, Moodle XML và cách ly kho tuyệt đối giữa 2 GV."""
    app, admin, member = _seed_team_two_teachers(tmp_path, monkeypatch)
    exam_a = _make_exam("Đề riêng tư GV A")
    exam_b = _make_exam("Đề riêng tư GV B")
    origin = {"Origin": "http://testserver"}

    with TestClient(app, headers=origin) as client_a, TestClient(app, headers=origin) as client_b:
        assert (
            client_a.post(
                "/api/account/login", json={"email": admin["email"], "password": PASSWORD}
            ).status_code
            == 200
        )
        assert (
            client_b.post(
                "/api/account/login", json={"email": member["email"], "password": PASSWORD}
            ).status_code
            == 200
        )

        # 1) Lưu đồng thời / xung đột phiên bản If-Match -> 409
        save1 = client_a.put(
            "/api/kv",
            headers={"If-Match": "0"},
            json={"key": "state", "value": {"exams": [exam_a], "prefs": []}},
        )
        assert save1.status_code == 200 and save1.json()["revision"] == 1
        stale_kv = client_a.put(
            "/api/kv",
            headers={"If-Match": "0"},
            json={"key": "state", "value": {"exams": [exam_a], "prefs": []}},
        )
        assert stale_kv.status_code == 409

        # 2) Xung đột stale_snapshot trên duyệt ma trận khi baseRevision cũ
        exam_a_v2 = {**exam_a, "revision": 2}
        client_a.put(
            "/api/kv",
            headers={"If-Match": "1"},
            json={"key": "state", "value": {"exams": [exam_a_v2], "prefs": []}},
        ).raise_for_status()
        stale_approve = client_a.post(
            f"/api/exams/{exam_a['id']}/matrix/approve",
            json={"baseRevision": 1, "sourceText": SOURCE_TEXT, "sourceName": "Nguồn A"},
        )
        assert stale_approve.status_code == 409
        assert stale_approve.json()["code"] == "stale_snapshot"

        # 3) Cách ly kho và tệp xuất giữa GV A và GV B
        client_b.put(
            "/api/kv",
            headers={"If-Match": "0"},
            json={"key": "state", "value": {"exams": [exam_b], "prefs": []}},
        ).raise_for_status()

        export_a = client_a.post(
            "/api/save-export",
            json={"type": "exam", "format": "html", "exam": exam_a_v2, "allowDraft": True},
        )
        assert export_a.status_code == 200, export_a.text
        export_url = export_a.json()["url"]
        assert "Đề riêng tư GV A" in client_a.get(export_url).text
        assert client_b.get(export_url).status_code == 404

        # Moodle XML theo examId cũng cách ly theo từng tài khoản
        moodle_a = client_a.post(
            "/api/export/moodle",
            json={"examId": exam_a["id"], "teacher": True, "format": "json"},
        )
        assert moodle_a.status_code == 200 and moodle_a.json()["questionCount"] == 1
        moodle_b_cross = client_b.post(
            "/api/export/moodle",
            json={"examId": exam_a["id"], "teacher": True, "format": "json"},
        )
        assert moodle_b_cross.status_code == 404
        assert moodle_b_cross.json()["code"] == "exam_not_found"

        # Kho GV B chỉ thấy đề của chính mình
        state_b = client_b.get("/api/kv?key=state").json()["value"]
        assert [e["id"] for e in state_b["exams"]] == [exam_b["id"]]
