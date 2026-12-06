"""Kiểm thử Wave 2: cách ly đa người dùng, slot AI/Discover và khóa lạc quan If-Match."""

from __future__ import annotations

import asyncio
import json
import time
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from pathlib import Path
from threading import Barrier
from typing import Any
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

from mach_backend import local_workspace, notebook_discovery_pipeline
from mach_backend.team_workspace import COOKIE, create_team_app

PASSWORD = "mat-khau-wave2-team-isolation"
ORIGIN = {"Origin": "http://testserver"}


@pytest.fixture(autouse=True)
def isolated_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """Ép dùng MACH_SECRETS_FILE rỗng trong thư mục tạm (%TEMP%) và không có AI gateway key."""
    secrets_file = tmp_path / "empty-secrets.json"
    secrets_file.write_text("{}", encoding="utf-8")
    monkeypatch.setenv("MACH_SECRETS_FILE", str(secrets_file))
    monkeypatch.setenv("AI_GATEWAY_API_KEY", "")
    monkeypatch.delenv("LANGSEARCH_API_KEY", raising=False)
    monkeypatch.setenv("MACH_TEAM_ADMIN_PASSWORD", PASSWORD)
    return secrets_file


def _write_pdf(path: Path, pages_text: list[str]) -> None:
    writer = PdfWriter()
    font = writer._add_object(
        DictionaryObject(
            {
                NameObject("/Type"): NameObject("/Font"),
                NameObject("/Subtype"): NameObject("/Type1"),
                NameObject("/BaseFont"): NameObject("/Helvetica"),
            }
        )
    )
    for text in pages_text:
        page = writer.add_blank_page(width=200, height=200)
        page[NameObject("/Resources")] = DictionaryObject(
            {NameObject("/Font"): DictionaryObject({NameObject("/F1"): font})}
        )
        stream = DecodedStreamObject()
        stream.set_data(f"BT /F1 12 Tf 10 100 Td ({text}) Tj ET".encode())
        page[NameObject("/Contents")] = writer._add_object(stream)
    writer.write(path)


def _create_textbook_library(root: Path, *, book_id: str, title: str, page_text: str) -> Path:
    assets = root / "assets"
    books = assets / "textbooks"
    books.mkdir(parents=True, exist_ok=True)
    _write_pdf(books / f"{book_id}.pdf", [page_text, f"{page_text} - trang hai"])
    catalog = {
        "books": [
            {
                "id": book_id,
                "title": title,
                "fileUrl": f"/assets/textbooks/{book_id}.pdf",
            }
        ]
    }
    (assets / "textbook-catalog.json").write_text(
        json.dumps(catalog, ensure_ascii=False), encoding="utf-8"
    )
    return root


def _make_exam(
    title: str,
    *,
    exam_id: str | None = None,
    question_id: str | None = None,
    stem: str = "Tính giá trị biểu thức $2 + 3$.",
    docs: list[dict[str, Any]] | None = None,
    assistant_sources: list[str] | None = None,
) -> dict[str, Any]:
    qid = question_id or str(uuid4())
    return {
        "id": exam_id or str(uuid4()),
        "revision": 1,
        "title": title,
        "subject": "Toán",
        "grade": "11",
        "minutes": 45,
        "docs": docs or [],
        "assistantSources": assistant_sources or [],
        "questions": [
            {
                "id": qid,
                "v": 1,
                "type": "mcq",
                "level": 0,
                "points": 0.5,
                "stem": stem,
                "options": ["5", "6", "7", "8"],
                "answer": 0,
                "answerKnown": True,
                "explanation": "Tổng của 2 và 3 bằng 5.",
            }
        ],
    }


def _seed_team_accounts(
    tmp_path: Path, *, agent_call: Any = None
) -> tuple[Any, dict[str, Any], dict[str, Any]]:
    app = create_team_app(tmp_path / "team", agent_call=agent_call, clock=lambda: 20_000)
    accounts = app.state.accounts
    admin = accounts.administrator()
    assert admin is not None
    member = accounts.create(
        "gv_member@example.test",
        PASSWORD,
        "Giáo viên B",
        accounts.invite(email="gv_member@example.test"),
    )
    return app, admin, member


def _login_sync(app: Any, email: str) -> TestClient:
    client = TestClient(app, headers=ORIGIN)
    res = client.post("/api/account/login", json={"email": email, "password": PASSWORD})
    assert res.status_code == 200, res.text
    return client


async def _login_async(client: httpx.AsyncClient, email: str) -> None:
    res = await client.post("/api/account/login", json={"email": email, "password": PASSWORD})
    assert res.status_code == 200, res.text


# ---------------------------------------------------------------------------
# Nhóm 1: 409 job_limit trên /api/assistant/solution và /api/notebook/discover
# ---------------------------------------------------------------------------


def test_solution_and_discover_return_409_job_limit_while_reads_stay_200(tmp_path: Path) -> None:
    """Khi workspace khác đang ai_busy(), solution/discover trả 409 job_limit; đọc vẫn 200."""
    app, admin, member = _seed_team_accounts(tmp_path)
    exam_b = _make_exam("Đề của GV B")
    exam_a = _make_exam("Đề của GV A")

    with (
        _login_sync(app, admin["email"]) as client_a,
        _login_sync(app, member["email"]) as client_b,
    ):
        assert (
            client_a.put(
                "/api/kv",
                headers={"If-Match": "0"},
                json={"key": "state", "value": {"exams": [exam_a], "prefs": []}},
            ).status_code
            == 200
        )
        assert (
            client_b.put(
                "/api/kv",
                headers={"If-Match": "0"},
                json={"key": "state", "value": {"exams": [exam_b], "prefs": []}},
            ).status_code
            == 200
        )
        fp_a = client_a.get("/api/config").json()["fingerprint"]
        fp_b = client_b.get("/api/config").json()["fingerprint"]

        # Workspace A đang bận AI -> workspace B bị chặn 409 job_limit trên cả 2 endpoint mới
        app.state.workspaces[admin["id"]].state.ai_busy = lambda: True

        sol_body_b = {
            "examId": exam_b["id"],
            "baseRevision": 1,
            "questionId": exam_b["questions"][0]["id"],
            "questionVersion": 1,
            "consent": True,
        }
        blocked_sol = client_b.post(
            "/api/assistant/solution",
            headers={"X-PoC-Config": fp_b},
            json=sol_body_b,
        )
        assert blocked_sol.status_code == 409, blocked_sol.text
        assert blocked_sol.json()["code"] == "job_limit"
        assert blocked_sol.json()["message"] == blocked_sol.json()["error"]

        blocked_disc = client_b.post(
            "/api/notebook/discover",
            json={"query": "SGK Toán 11 PDF", "consent": True},
        )
        assert blocked_disc.status_code == 409, blocked_disc.text
        assert blocked_disc.json()["code"] == "job_limit"
        assert blocked_disc.json()["message"] == blocked_disc.json()["error"]

        # Các route đọc của B vẫn phải hoạt động bình thường (200)
        status_b = client_b.get("/api/status")
        assert status_b.status_code == 200
        assert status_b.json()["teamMode"] is True
        kv_b = client_b.get("/api/kv?key=state")
        assert kv_b.status_code == 200
        assert kv_b.json()["value"]["exams"][0]["id"] == exam_b["id"]

        # Chiều ngược lại: B bận AI -> A gọi solution/discover cũng nhận 409 job_limit, đọc vẫn 200
        app.state.workspaces[admin["id"]].state.ai_busy = lambda: False
        app.state.workspaces[member["id"]].state.ai_busy = lambda: True

        sol_body_a = {
            "examId": exam_a["id"],
            "baseRevision": 1,
            "questionId": exam_a["questions"][0]["id"],
            "questionVersion": 1,
            "consent": True,
        }
        assert (
            client_a.post(
                "/api/assistant/solution",
                headers={"X-PoC-Config": fp_a},
                json=sol_body_a,
            ).json()["code"]
            == "job_limit"
        )
        assert (
            client_a.post(
                "/api/notebook/discover",
                json={"query": "SGK Toán 11 PDF", "consent": True},
            ).json()["code"]
            == "job_limit"
        )
        assert client_a.get("/api/status").status_code == 200
        assert client_a.get("/api/kv?key=state").status_code == 200


def test_solution_and_discover_use_start_lock_and_prevent_config_race(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """solution và discover giữ active_ai_slots qua start_lock, chặn đua POST /api/config."""

    async def scenario() -> None:
        sol_started = asyncio.Event()
        sol_release = asyncio.Event()
        disc_started = asyncio.Event()
        disc_release = asyncio.Event()

        async def controlled_agent(purpose: str, _payload: dict[str, Any]) -> dict[str, Any]:
            assert purpose == "solution_steps"
            sol_started.set()
            await sol_release.wait()
            return {
                "content": json.dumps(
                    {
                        "explanation": "Cộng 2 và 3 thu được kết quả bằng 5.",
                        "solutionSteps": [
                            "Bước 1: Xác định hai số hạng 2 và 3.",
                            "Bước 2: Tính 2 + 3 = 5, chọn phương án A.",
                        ],
                    },
                    ensure_ascii=False,
                ),
                "providerFamily": "fixture",
            }

        async def controlled_search(query: str) -> list[dict[str, Any]]:
            disc_started.set()
            await disc_release.wait()
            return [
                {
                    "title": f"SGK Toán 11 ({query})",
                    "url": "https://example.test/toan11.pdf",
                    "snippet": "Sách giáo khoa Toán 11 PDF",
                }
            ]

        monkeypatch.setattr(notebook_discovery_pipeline, "search_langsearch", controlled_search)
        app, admin, member = _seed_team_accounts(tmp_path, agent_call=controlled_agent)
        exam_a = _make_exam("Đề Admin A")
        exam_b = _make_exam("Đề Thành viên B")

        async with (
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app),
                base_url="http://testserver",
                headers=ORIGIN,
            ) as client_a,
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app),
                base_url="http://testserver",
                headers=ORIGIN,
            ) as client_b,
        ):
            await _login_async(client_a, admin["email"])
            await _login_async(client_b, member["email"])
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
            fp_a = (await client_a.get("/api/config")).json()["fingerprint"]
            fp_b = (await client_b.get("/api/config")).json()["fingerprint"]

            # 1) B chạy /api/assistant/solution -> giữ active_ai_slots, chặn discover & /api/config
            sol_task = asyncio.create_task(
                client_b.post(
                    "/api/assistant/solution",
                    headers={"X-PoC-Config": fp_b},
                    json={
                        "examId": exam_b["id"],
                        "baseRevision": 1,
                        "questionId": exam_b["questions"][0]["id"],
                        "questionVersion": 1,
                        "consent": True,
                    },
                )
            )
            await asyncio.wait_for(sol_started.wait(), timeout=2.0)

            t0 = time.monotonic()
            blocked_cfg = await asyncio.wait_for(
                client_a.post(
                    "/api/config",
                    json={"fixedRouter": {"autoPilot": False}, "saveLocally": False},
                ),
                timeout=1.0,
            )
            assert blocked_cfg.status_code == 409
            assert blocked_cfg.json()["code"] == "job_limit"

            blocked_disc = await asyncio.wait_for(
                client_a.post(
                    "/api/notebook/discover",
                    json={"query": "SGK Toán 11 PDF", "consent": True},
                ),
                timeout=1.0,
            )
            assert blocked_disc.status_code == 409
            assert blocked_disc.json()["code"] == "job_limit"
            assert time.monotonic() - t0 < 1.0

            assert (await client_a.get("/api/status")).status_code == 200
            assert (await client_a.get("/api/kv?key=state")).status_code == 200

            sol_release.set()
            sol_res = await asyncio.wait_for(sol_task, timeout=2.0)
            assert sol_res.status_code == 200, sol_res.text
            assert sol_res.json()["status"] == "complete"

            # 2) A chạy /api/notebook/discover -> giữ active_ai_slots, chặn solution & /api/config
            disc_task = asyncio.create_task(
                client_a.post(
                    "/api/notebook/discover",
                    json={"query": "SGK Toán 11 PDF", "consent": True},
                )
            )
            await asyncio.wait_for(disc_started.wait(), timeout=2.0)

            blocked_cfg_2 = await asyncio.wait_for(
                client_a.post(
                    "/api/config",
                    json={"fixedRouter": {"autoPilot": False}, "saveLocally": False},
                ),
                timeout=1.0,
            )
            assert blocked_cfg_2.status_code == 409
            assert blocked_cfg_2.json()["code"] == "job_limit"

            blocked_sol_2 = await asyncio.wait_for(
                client_b.post(
                    "/api/assistant/solution",
                    headers={"X-PoC-Config": fp_b},
                    json={
                        "examId": exam_b["id"],
                        "baseRevision": 1,
                        "questionId": exam_b["questions"][0]["id"],
                        "questionVersion": 1,
                        "consent": True,
                    },
                ),
                timeout=1.0,
            )
            assert blocked_sol_2.status_code == 409
            assert blocked_sol_2.json()["code"] == "job_limit"
            assert (await client_b.get("/api/status")).status_code == 200
            assert (await client_b.get("/api/kv?key=state")).status_code == 200

            disc_release.set()
            disc_res = await asyncio.wait_for(disc_task, timeout=2.0)
            assert disc_res.status_code == 200, disc_res.text
            assert disc_res.json()["status"] == "complete"

            # 3) Sau khi discover xong, admin đổi /api/config; stamp cũ bị 409 config_changed
            cfg_ok = await client_a.post(
                "/api/config",
                json={"fixedRouter": {"autoPilot": False}, "saveLocally": False},
            )
            assert cfg_ok.status_code == 200, cfg_ok.text
            new_fp_a = cfg_ok.json()["fingerprint"]
            assert new_fp_a != fp_a

            stale_sol = await client_b.post(
                "/api/assistant/solution",
                headers={"X-PoC-Config": fp_b},
                json={
                    "examId": exam_b["id"],
                    "baseRevision": 1,
                    "questionId": exam_b["questions"][0]["id"],
                    "questionVersion": 1,
                    "consent": True,
                },
            )
            assert stale_sol.status_code == 409
            assert stale_sol.json()["code"] == "config_changed"

            fresh_fp_b = (await client_b.get("/api/config")).json()["fingerprint"]
            assert fresh_fp_b == new_fp_a
            fresh_sol = await client_b.post(
                "/api/assistant/solution",
                headers={"X-PoC-Config": fresh_fp_b},
                json={
                    "examId": exam_b["id"],
                    "baseRevision": 1,
                    "questionId": exam_b["questions"][0]["id"],
                    "questionVersion": 1,
                    "consent": True,
                },
            )
            assert fresh_sol.status_code == 200, fresh_sol.text

    asyncio.run(scenario())


# ---------------------------------------------------------------------------
# Nhóm 2: Bảo vệ X-Workspace-Context & cách ly dữ liệu giữa tài khoản A và B
# ---------------------------------------------------------------------------


def test_stale_workspace_context_returns_409_across_notebook_studio_and_solution(
    tmp_path: Path,
) -> None:
    """Tab cũ gửi X-Workspace-Context của tài khoản khác bị chặn 409 workspace_context_changed."""
    app, admin, member = _seed_team_accounts(tmp_path)
    exam_id = str(uuid4())
    artifact_id = str(uuid4())

    with (
        _login_sync(app, admin["email"]),
        _login_sync(app, member["email"]) as client_b,
        TestClient(app, headers=ORIGIN) as guest,
    ):
        stale_headers = {"X-Workspace-Context": f"team:{admin['id']}"}
        endpoints: list[tuple[str, str, dict[str, Any] | None]] = [
            ("POST", "/api/notebook/source", {"url": "https://example.test/a", "consent": True}),
            ("POST", "/api/notebook/textbook", {"bookId": "book-a", "pages": "1", "consent": True}),
            ("POST", "/api/notebook/discover", {"query": "SGK Toán 11", "consent": True}),
            ("GET", f"/api/exams/{exam_id}/studio", None),
            (
                "POST",
                f"/api/exams/{exam_id}/studio",
                {"kind": "study_guide", "selectedSources": [], "useAi": False},
            ),
            ("DELETE", f"/api/exams/{exam_id}/studio/{artifact_id}", None),
            (
                "POST",
                "/api/assistant/solution",
                {
                    "examId": exam_id,
                    "baseRevision": 1,
                    "questionId": str(uuid4()),
                    "questionVersion": 1,
                    "consent": True,
                },
            ),
        ]

        for method, path, payload in endpoints:
            res = client_b.request(method, path, headers=stale_headers, json=payload)
            assert res.status_code == 409, f"{method} {path}: {res.status_code} {res.text}"
            assert res.json()["code"] == "workspace_context_changed"

            guest_stale = guest.request(method, path, headers=stale_headers, json=payload)
            assert guest_stale.status_code == 401
            guest_plain = guest.request(method, path, json=payload)
            assert guest_plain.status_code == 401


def test_strict_data_isolation_between_accounts_on_notebook_studio_and_solution(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Cách ly nghiêm ngặt A vs B qua notebook/source, textbook, studio và assistant/solution."""
    library_root = _create_textbook_library(
        tmp_path / "app-root",
        book_id="toan-11-a",
        title="SGK Toán 11 Riêng",
        page_text="SGK_RIENG_CUA_A: Ham so luong giac tuan hoan chu ky 2pi.",
    )
    monkeypatch.setattr(local_workspace, "ROOT", library_root)

    captured_solution_prompts: list[str] = []

    async def recording_agent(purpose: str, payload: dict[str, Any]) -> dict[str, Any]:
        assert purpose == "solution_steps"
        serialized = json.dumps(payload, ensure_ascii=False)
        captured_solution_prompts.append(serialized)
        marker = "GIẢI_CHO_B" if "BÍ_MẬT_B" in serialized else "GIẢI_CHO_A"
        return {
            "content": json.dumps(
                {
                    "explanation": f"Kết quả {marker} dựa trên đúng nguồn của tài khoản hiện tại.",
                    "solutionSteps": [
                        f"Bước 1 ({marker}): Đọc dữ kiện câu hỏi.",
                        f"Bước 2 ({marker}): Đối chiếu với nguồn đã chọn.",
                    ],
                },
                ensure_ascii=False,
            ),
            "providerFamily": "fixture",
        }

    app, admin, member = _seed_team_accounts(tmp_path, agent_call=recording_agent)
    shared_exam_id = str(uuid4())
    shared_question_id = str(uuid4())

    with (
        _login_sync(app, admin["email"]) as client_a,
        _login_sync(app, member["email"]) as client_b,
    ):
        own_a = {"X-Workspace-Context": f"team:{admin['id']}"}
        own_b = {"X-Workspace-Context": f"team:{member['id']}"}

        # Kiểm tra /api/notebook/source thật chặn SSRF loopback trước khi stub fixture nguồn web
        ssrf_res = client_a.post(
            "/api/notebook/source",
            headers=own_a,
            json={"url": "http://127.0.0.1/api/kv?key=state", "consent": True},
        )
        assert ssrf_res.status_code == 400

        async def fake_read_notebook_source(url: str, consent: bool) -> dict[str, Any]:
            assert consent is True
            if "nguon-a" in url:
                return {
                    "title": "Bài giảng riêng A",
                    "url": url,
                    "sourceType": "web",
                    "pages": [
                        {
                            "number": 1,
                            "title": "Mục A",
                            "text": (
                                "BI_MAT_WEB_A: Định lý riêng chỉ thuộc kho tài khoản A "
                                "dùng để sinh học liệu và lời giải."
                            ),
                        }
                    ],
                }
            return {
                "title": "Bài giảng riêng B",
                "url": url,
                "sourceType": "web",
                "pages": [
                    {
                        "number": 1,
                        "title": "Mục B",
                        "text": (
                            "BÍ_MẬT_B: Dữ liệu học liệu độc lập chỉ thuộc kho tài khoản B "
                            "để kiểm tra cách ly đa người dùng."
                        ),
                    }
                ],
            }

        monkeypatch.setattr(local_workspace, "read_notebook_source", fake_read_notebook_source)

        # 1) Tài khoản A đọc notebook/source, notebook/textbook và lưu vào kho A
        web_a = client_a.post(
            "/api/notebook/source",
            headers=own_a,
            json={"url": "https://example.test/nguon-a", "consent": True},
        )
        assert web_a.status_code == 200, web_a.text
        tb_a = client_a.post(
            "/api/notebook/textbook",
            headers=own_a,
            json={"bookId": "toan-11-a", "pages": "1", "consent": True},
        )
        assert tb_a.status_code == 200, tb_a.text
        assert "SGK_RIENG_CUA_A" in tb_a.json()["pages"][0]["text"]

        doc_web_a = {
            "id": "doc-web-a",
            "name": web_a.json()["title"],
            "version": 1,
            "owner": "teacher",
            "pages": web_a.json()["pages"],
        }
        doc_tb_a = {
            "id": "doc-tb-a",
            "name": tb_a.json()["title"],
            "version": 1,
            "owner": "teacher",
            "pages": tb_a.json()["pages"],
        }
        exam_a = _make_exam(
            "Đề riêng của A",
            exam_id=shared_exam_id,
            question_id=shared_question_id,
            stem="BÍ_MẬT_A: Giải phương trình sin(x) = 0.",
            docs=[doc_web_a, doc_tb_a],
            assistant_sources=["doc-web-a", "doc-tb-a"],
        )
        client_a.put(
            "/api/kv",
            headers={**own_a, "If-Match": "0"},
            json={
                "key": "state",
                "value": {"exams": [exam_a], "prefs": [], "current": shared_exam_id},
            },
        ).raise_for_status()

        studio_a = client_a.post(
            f"/api/exams/{shared_exam_id}/studio",
            headers=own_a,
            json={
                "kind": "study_guide",
                "sourceIds": ["doc-web-a", "doc-tb-a"],
                "useAi": False,
            },
        )
        assert studio_a.status_code == 201, studio_a.text
        artifact_a = studio_a.json()
        assert "BI_MAT_WEB_A" in artifact_a["content"]
        assert "SGK_RIENG_CUA_A" in artifact_a["content"]

        list_a = client_a.get(f"/api/exams/{shared_exam_id}/studio", headers=own_a)
        assert list_a.status_code == 200
        assert [item["id"] for item in list_a.json()["artifacts"]] == [artifact_a["id"]]

        fp_a = client_a.get("/api/config", headers=own_a).json()["fingerprint"]
        sol_a = client_a.post(
            "/api/assistant/solution",
            headers={**own_a, "X-PoC-Config": fp_a},
            json={
                "examId": shared_exam_id,
                "baseRevision": 1,
                "questionId": shared_question_id,
                "questionVersion": 1,
                "consent": True,
            },
        )
        assert sol_a.status_code == 200, sol_a.text
        assert "GIẢI_CHO_A" in sol_a.json()["proposal"]["questions"][0]["explanation"]
        assert "BI_MAT_WEB_A" in captured_solution_prompts[-1]

        # 2) Tài khoản B chưa có đề -> mọi truy cập sang examId/artifactId của A đều bị từ chối 404
        assert client_b.get("/api/kv?key=state", headers=own_b).json()["value"] is None
        assert client_b.get(f"/api/exams/{shared_exam_id}/studio", headers=own_b).status_code == 404
        assert (
            client_b.post(
                f"/api/exams/{shared_exam_id}/studio",
                headers=own_b,
                json={"kind": "study_guide", "selectedSources": [], "useAi": False},
            ).status_code
            == 404
        )
        assert (
            client_b.delete(
                f"/api/exams/{shared_exam_id}/studio/{artifact_a['id']}", headers=own_b
            ).status_code
            == 404
        )
        fp_b = client_b.get("/api/config", headers=own_b).json()["fingerprint"]
        sol_b_cross = client_b.post(
            "/api/assistant/solution",
            headers={**own_b, "X-PoC-Config": fp_b},
            json={
                "examId": shared_exam_id,
                "baseRevision": 1,
                "questionId": shared_question_id,
                "questionVersion": 1,
                "consent": True,
            },
        )
        assert sol_b_cross.status_code == 404
        assert sol_b_cross.json()["code"] == "exam_not_found"

        # 3) Dù B tạo đề trong kho B trùng examId và questionId của A, dữ liệu vẫn tách biệt
        web_b = client_b.post(
            "/api/notebook/source",
            headers=own_b,
            json={"url": "https://example.test/nguon-b", "consent": True},
        )
        assert web_b.status_code == 200, web_b.text
        doc_web_b = {
            "id": "doc-web-b",
            "name": web_b.json()["title"],
            "version": 1,
            "owner": "teacher",
            "pages": web_b.json()["pages"],
        }
        exam_b = _make_exam(
            "Đề riêng của B",
            exam_id=shared_exam_id,
            question_id=shared_question_id,
            stem="BÍ_MẬT_B: Tính đạo hàm của $x^2 + 1$.",
            docs=[doc_web_b],
            assistant_sources=["doc-web-b"],
        )
        client_b.put(
            "/api/kv",
            headers={**own_b, "If-Match": "0"},
            json={
                "key": "state",
                "value": {"exams": [exam_b], "prefs": [], "current": shared_exam_id},
            },
        ).raise_for_status()

        # B không nhìn thấy artifact_a và không thể xóa artifact_a dù trùng examId
        assert (
            client_b.get(f"/api/exams/{shared_exam_id}/studio", headers=own_b).json()["artifacts"]
            == []
        )
        del_cross = client_b.delete(
            f"/api/exams/{shared_exam_id}/studio/{artifact_a['id']}", headers=own_b
        )
        assert del_cross.status_code == 404
        assert del_cross.json()["code"] == "artifact_not_found"

        studio_b = client_b.post(
            f"/api/exams/{shared_exam_id}/studio",
            headers=own_b,
            json={"kind": "study_guide", "sourceIds": ["doc-web-b"], "useAi": False},
        )
        assert studio_b.status_code == 201, studio_b.text
        artifact_b = studio_b.json()
        assert "BÍ_MẬT_B" in artifact_b["content"]
        assert "BI_MAT_WEB_A" not in artifact_b["content"]
        assert "SGK_RIENG_CUA_A" not in artifact_b["content"]
        assert [
            item["id"]
            for item in client_a.get(f"/api/exams/{shared_exam_id}/studio", headers=own_a).json()[
                "artifacts"
            ]
        ] == [artifact_a["id"]]

        # Giải câu của B chỉ đọc nguồn và câu của B, tuyệt đối không rò dữ liệu hay cache của A
        sol_b = client_b.post(
            "/api/assistant/solution",
            headers={**own_b, "X-PoC-Config": fp_b},
            json={
                "examId": shared_exam_id,
                "baseRevision": 1,
                "questionId": shared_question_id,
                "questionVersion": 1,
                "consent": True,
            },
        )
        assert sol_b.status_code == 200, sol_b.text
        assert "GIẢI_CHO_B" in sol_b.json()["proposal"]["questions"][0]["explanation"]
        assert "BÍ_MẬT_B" in captured_solution_prompts[-1]
        assert "BI_MAT_WEB_A" not in captured_solution_prompts[-1]
        assert "SGK_RIENG_CUA_A" not in captured_solution_prompts[-1]
        assert "BÍ_MẬT_A" not in captured_solution_prompts[-1]

        # A xóa artifact_a không ảnh hưởng artifact_b
        assert (
            client_a.delete(
                f"/api/exams/{shared_exam_id}/studio/{artifact_a['id']}", headers=own_a
            ).status_code
            == 200
        )
        assert [
            item["id"]
            for item in client_b.get(f"/api/exams/{shared_exam_id}/studio", headers=own_b).json()[
                "artifacts"
            ]
        ] == [artifact_b["id"]]


# ---------------------------------------------------------------------------
# Nhóm 3: Khóa lạc quan PUT /api/kv với If-Match đồng thời (2 phiên cùng 1 thành viên)
# ---------------------------------------------------------------------------


def test_concurrent_if_match_put_kv_two_sessions_same_member_is_monotonic(tmp_path: Path) -> None:
    """2 phiên cùng 1 thành viên ghi đồng thời PUT /api/kv: rev tăng đơn điệu, If-Match cũ 409."""
    app, _admin, member = _seed_team_accounts(tmp_path)
    base_exam = _make_exam("Đề khởi tạo")
    own = {"X-Workspace-Context": f"team:{member['id']}"}

    with (
        _login_sync(app, member["email"]) as session_1,
        _login_sync(app, member["email"]) as session_2,
    ):
        assert session_1.cookies.get(COOKIE) != session_2.cookies.get(COOKIE)
        assert session_1.get("/api/account").json()["user"]["id"] == member["id"]
        assert session_2.get("/api/account").json()["user"]["id"] == member["id"]

        # Khởi tạo từ rev 0 -> 1 -> 2
        res_1 = session_1.put(
            "/api/kv",
            headers={**own, "If-Match": "0"},
            json={"key": "state", "value": {"exams": [base_exam], "prefs": []}},
        )
        assert res_1.status_code == 200 and res_1.json()["revision"] == 1

        exam_v2 = deepcopy(base_exam)
        exam_v2["title"] = "Đề mốc rev 2"
        res_2 = session_2.put(
            "/api/kv",
            headers={**own, "If-Match": "1"},
            json={"key": "state", "value": {"exams": [exam_v2], "prefs": []}},
        )
        assert res_2.status_code == 200 and res_2.json()["revision"] == 2

        observed_revisions = [1, 2]
        for round_idx in range(4):
            expected_rev = 2 + round_idx
            snap_1 = session_1.get("/api/kv?key=state", headers=own).json()
            snap_2 = session_2.get("/api/kv?key=state", headers=own).json()
            assert snap_1["revision"] == snap_2["revision"] == expected_rev

            state_1 = deepcopy(snap_1["value"])
            state_1["exams"][0]["title"] = f"Phiên 1 thắng vòng {round_idx}"
            state_2 = deepcopy(snap_2["value"])
            state_2["exams"][0]["title"] = f"Phiên 2 thắng vòng {round_idx}"

            barrier = Barrier(2)

            def attempt_put(
                client: TestClient, payload: dict[str, Any], rev: int, gate: Barrier = barrier
            ) -> tuple[int, dict[str, Any]]:
                gate.wait(timeout=5)
                resp = client.put(
                    "/api/kv",
                    headers={**own, "If-Match": str(rev)},
                    json={"key": "state", "value": payload},
                )
                return resp.status_code, resp.json()

            with ThreadPoolExecutor(max_workers=2) as pool:
                fut_1 = pool.submit(attempt_put, session_1, state_1, expected_rev)
                fut_2 = pool.submit(attempt_put, session_2, state_2, expected_rev)
                r1_status, r1_body = fut_1.result(timeout=10)
                r2_status, r2_body = fut_2.result(timeout=10)

            assert sorted((r1_status, r2_status)) == [200, 409]
            if r1_status == 200:
                winner_rev = r1_body["revision"]
                winner_title = state_1["exams"][0]["title"]
                loser_client, loser_body = session_2, r2_body
            else:
                winner_rev = r2_body["revision"]
                winner_title = state_2["exams"][0]["title"]
                loser_client, loser_body = session_1, r1_body

            assert winner_rev == expected_rev + 1
            assert loser_body["code"] == "stale_snapshot"
            observed_revisions.append(winner_rev)

            # Kiểm tra dữ liệu server giữ đúng bản thắng và mọi If-Match cũ đều bị 409 không ghi đè
            latest = session_1.get("/api/kv?key=state", headers=own).json()
            assert latest["revision"] == expected_rev + 1
            assert latest["value"]["exams"][0]["title"] == winner_title

            for stale_rev in (0, expected_rev):
                stale_state = deepcopy(latest["value"])
                stale_state["exams"][0]["title"] = f"Ghi đè lậu rev={stale_rev}"
                rejected = loser_client.put(
                    "/api/kv",
                    headers={**own, "If-Match": str(stale_rev)},
                    json={"key": "state", "value": stale_state},
                )
                assert rejected.status_code == 409
                assert rejected.json()["code"] == "stale_snapshot"

            after_stale = session_2.get("/api/kv?key=state", headers=own).json()
            assert after_stale["revision"] == expected_rev + 1
            assert after_stale["value"]["exams"][0]["title"] == winner_title

        assert observed_revisions == [1, 2, 3, 4, 5, 6]

        # Kiểm tra khóa lạc quan If-Match đồng thời trên khóa tệp (file:...) của cùng thành viên
        barrier_file = Barrier(2)

        def put_file(client: TestClient, label: str) -> tuple[int, dict[str, Any]]:
            barrier_file.wait(timeout=5)
            resp = client.put(
                "/api/kv",
                headers={**own, "If-Match": "0"},
                json={"key": "file:shared_note", "value": label},
            )
            return resp.status_code, resp.json()

        with ThreadPoolExecutor(max_workers=2) as pool:
            f1 = pool.submit(put_file, session_1, "data:text/plain;base64,MQ==")
            f2 = pool.submit(put_file, session_2, "data:text/plain;base64,Mg==")
            s1, b1 = f1.result(timeout=10)
            s2, b2 = f2.result(timeout=10)

        assert sorted((s1, s2)) == [200, 409]
        expected_file = (
            "data:text/plain;base64,MQ==" if s1 == 200 else "data:text/plain;base64,Mg=="
        )
        assert b1.get("revision") == 1 or b2.get("revision") == 1
        snap_file = session_1.get("/api/kv?key=file:shared_note", headers=own).json()
        assert snap_file == {"value": expected_file, "revision": 1}
