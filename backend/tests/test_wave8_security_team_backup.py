"""Kiểm thử Wave 8: khóa enabledProviders, chặn chunked, cô lập nhóm, route kiểm & sao lưu."""

from __future__ import annotations

import asyncio
import base64
import io
import json
from collections.abc import AsyncIterator
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from uuid import UUID, uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from mach_backend import (
    ai_readiness,
    auto_create,
    local_workspace,
    poc_connections,
    workspace_agent,
    workspace_backup,
)
from mach_backend.ai_contract import AIError
from mach_backend.ai_router import (
    M06_BLIND_SOLVE,
    FixedTaskRouter,
    get_shared_circuit_breaker,
    reset_shared_circuit_breaker,
)
from mach_backend.local_workspace import create_app
from mach_backend.notebook_chat import ensure_chat_turns_schema, list_chat_turns
from mach_backend.poc_connections import apply_config, provider_family_enabled
from mach_backend.poc_matrix import RunLog
from mach_backend.poc_policy import ExtendedCallBudget
from mach_backend.studio_artifacts import ensure_studio_schema
from mach_backend.team_workspace import create_team_app
from mach_backend.workspace_agent import AgentGeneration
from mach_backend.workspace_backup import (
    MAX_AUDIO_FILE,
    MAX_FILE,
    check_file,
    export_workspace_backup,
    restore,
)

ORIGIN = {"Origin": "http://testserver"}
PASSWORD = "mat-khau-wave8-security-test"


@pytest.fixture(autouse=True)
def isolated_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Cô lập biến môi trường secrets và circuit breaker cho từng ca kiểm thử."""
    secrets = tmp_path / "empty-secrets.json"
    secrets.write_text("{}", encoding="utf-8")
    monkeypatch.setenv("MACH_SECRETS_FILE", str(secrets))
    monkeypatch.setenv("AI_GATEWAY_API_KEY", "")
    monkeypatch.delenv("LANGSEARCH_API_KEY", raising=False)
    monkeypatch.delenv("MACH_VISION_MODEL", raising=False)
    reset_shared_circuit_breaker()
    yield
    reset_shared_circuit_breaker()


def _parse_sse(raw: str) -> list[tuple[str, dict[str, Any]]]:
    events: list[tuple[str, dict[str, Any]]] = []
    for block in raw.strip().split("\n\n"):
        if not block.strip():
            continue
        ev_name = "message"
        data_lines: list[str] = []
        for line in block.splitlines():
            if line.startswith("event:"):
                ev_name = line.split(":", 1)[1].strip()
            elif line.startswith("data:"):
                data_lines.append(line.split(":", 1)[1].strip())
        if data_lines:
            events.append((ev_name, json.loads("\n".join(data_lines))))
    return events


def _png_data_url(color: str = "white") -> str:
    buf = io.BytesIO()
    Image.new("RGB", (2, 2), color).save(buf, "PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def _wav_bytes(total_bytes: int) -> bytes:
    header = bytes.fromhex(
        "52494646"  # RIFF
        "00000000"  # size placeholder
        "57415645"  # WAVE
        "666d7420"  # fmt
        "1000000001000100401f0000401f000001000800"
        "64617461"  # data
        "00000000"
    )
    payload_len = max(0, total_bytes - len(header))
    return header + (b"\x80" * payload_len)


def _minimal_exam(
    exam_id: str | None = None, *, title: str = "Đề kiểm thử Wave 8"
) -> dict[str, Any]:
    eid = exam_id or str(uuid4())
    return {
        "id": eid,
        "revision": 1,
        "title": title,
        "subject": "Toán",
        "grade": "11",
        "minutes": 45,
        "docs": [],
        "questions": [
            {
                "id": str(uuid4()),
                "v": 1,
                "type": "mcq",
                "level": 0,
                "points": 1.0,
                "stem": "Tính $1 + 1$.",
                "options": ["1", "2", "3", "4"],
                "answer": 1,
                "answerKnown": True,
                "explanation": "Tổng 1 + 1 = 2.",
            }
        ],
        "matrix": [{"topic": "Số học", "targets": [1, 0, 0, 0]}],
        "history": [],
        "undo": [],
        "redo": [],
        "chat": [],
        "data": [],
        "quote": {"text": "", "versions": []},
    }


def _login_sync(app: Any, email: str) -> TestClient:
    client = TestClient(app, headers=ORIGIN)
    res = client.post("/api/account/login", json={"email": email, "password": PASSWORD})
    assert res.status_code == 200, res.text
    return client


# ---------------------------------------------------------------------------
# 1. Khóa chặt enabledProviders toàn tuyến & không ghi dòng mồ côi chat turn
# ---------------------------------------------------------------------------


def test_provider_family_enabled_maps_variants_and_respects_none() -> None:
    unfiltered = SimpleNamespace(enabled_ai_providers=None)
    for fam in (
        "agy",
        "agy_fast",
        "agy_orchestrator",
        "deepseek",
        "deepseek_chat",
        "deepseek_reasoner",
        "gateway_cross",
        "gemini",
        "gemini_flash",
        "ollama",
        "ollama_vision",
        "local",
    ):
        assert provider_family_enabled(unfiltered, fam) is True

    agy_only = SimpleNamespace(enabled_ai_providers=["agy"])
    assert provider_family_enabled(agy_only, "agy") is True
    assert provider_family_enabled(agy_only, "agy_fast") is True
    assert provider_family_enabled(agy_only, "agy_orchestrator") is True
    for disabled in ("deepseek_chat", "gateway_cross", "gemini_flash", "ollama", "local"):
        assert provider_family_enabled(agy_only, disabled) is False

    ollama_only = SimpleNamespace(enabled_ai_providers=["ollama"])
    assert provider_family_enabled(ollama_only, "ollama") is True
    assert provider_family_enabled(ollama_only, "ollama_vision") is True
    assert provider_family_enabled(ollama_only, "local") is True
    assert provider_family_enabled(ollama_only, "gemini") is False


def test_chat_stream_and_document_model_enforce_enabled_providers(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake_agy = tmp_path / "agy.exe"
    fake_agy.write_bytes(b"MZ")
    monkeypatch.setattr(poc_connections, "detect_agy_cli", lambda _p="": str(fake_agy))
    monkeypatch.setattr(workspace_agent, "detect_agy_cli", lambda _p="": str(fake_agy))

    class ForbiddenAgy:
        def __init__(self, *_a: Any, **_kw: Any) -> None:
            raise AssertionError("AGY đã tắt trong enabledProviders nhưng vẫn bị gọi!")

    class ForbiddenDeepSeek:
        def __init__(self, *_a: Any, **_kw: Any) -> None:
            raise AssertionError("DeepSeek đã tắt trong enabledProviders nhưng vẫn bị gọi!")

    class ForbiddenOllama:
        def __init__(self, *_a: Any, **_kw: Any) -> None:
            raise AssertionError("Ollama đã tắt trong enabledProviders nhưng vẫn bị gọi!")

        async def vision_ocr(self, *_a: Any, **_kw: Any) -> dict[str, Any]:
            raise AssertionError("Ollama Vision đã tắt trong enabledProviders nhưng vẫn bị gọi!")

    gem_calls: list[str] = []

    class FakeGemini:
        def __init__(self, _client: Any, _key: str, _log: Any, **kwargs: Any) -> None:
            self.model = kwargs.get("model", "gemini")

        async def __call__(self, purpose: str, _body: dict[str, Any]) -> dict[str, Any]:
            gem_calls.append(purpose)
            if purpose == "chat":
                return {
                    "content": json.dumps({"message": "Chỉ Gemini trả lời."}, ensure_ascii=False),
                    "model": self.model,
                    "provider": "gemini",
                }
            if purpose == "exam_planning":
                return {
                    "content": json.dumps(
                        {
                            "slots": [
                                {"topic": "Hàm số", "type": "mcq", "level": i % 2} for i in range(4)
                            ],
                            "notes": "OK",
                            "minutes": 45,
                        }
                    ),
                    "model": self.model,
                    "provider": "gemini",
                }
            return {
                "content": json.dumps(
                    {
                        "pages": [
                            {
                                "number": 1,
                                "text": "Nội dung ảnh đọc qua Gemini",
                                "uncertain": False,
                            }
                        ],
                        "notes": "OK",
                    },
                    ensure_ascii=False,
                ),
                "model": self.model,
                "provider": "gemini",
            }

        async def stream_chat(self, *_a: Any, **_kw: Any) -> AsyncIterator[dict[str, Any]]:
            gem_calls.append("stream_chat")
            yield {"type": "delta", "text": "Chỉ Gemini stream."}
            yield {"type": "done", "model": self.model}

    monkeypatch.setattr(local_workspace, "AgyCliModel", ForbiddenAgy)
    monkeypatch.setattr(local_workspace, "DeepSeekModel", ForbiddenDeepSeek)
    monkeypatch.setattr(local_workspace, "LocalModel", ForbiddenOllama)
    monkeypatch.setattr(local_workspace, "GeminiModel", FakeGemini)

    app = create_app(tmp_path / "ws")
    with TestClient(app, headers=ORIGIN) as client:
        # Cài sẵn key cho tất cả các kênh rồi thu hẹp enabledProviders còn ["gemini"]
        client.post(
            "/api/config",
            json={
                "saveLocally": False,
                "enabledProviders": ["agy", "deepseek", "gemini", "ollama"],
                "routes": {"generate": "gemini", "check": "gemini"},
                "gemini": {"key": "AIza-fake-wave8-gem", "freeTierConfirmed": True},
                "deepseek": {"key": "sk-fake-wave8-ds"},
                "fixedRouter": {"enabled": True, "agyCustomPath": str(fake_agy)},
            },
        ).raise_for_status()
        client.post(
            "/api/config",
            json={
                "saveLocally": False,
                "enabledProviders": ["gemini"],
                "routes": {"generate": "gemini", "check": "gemini"},
            },
        ).raise_for_status()

        # 1) chat_stream chỉ chạy gemini_flash, không gọi AGY/DeepSeek/Ollama
        with client.stream(
            "POST",
            "/api/assistant/chat/stream",
            json={"text": "Xin chào", "consent": True},
        ) as resp:
            assert resp.status_code == 200
            evs = _parse_sse(resp.read().decode("utf-8"))
        done = next(payload for ev, payload in evs if ev == "done")
        assert done["providerUsed"] == "gemini_flash"

        # 2) document_model không có document cũng qua FixedTaskRouter chỉ bật Gemini
        plan_res = client.post(
            "/api/ai/exam-plan",
            json={
                "request": "Lập 1 câu",
                "subject": "Toán",
                "grade": 11,
                "term": "giữa kỳ",
                "consent": True,
            },
        )
        assert plan_res.status_code == 200, plan_res.text

        # 3) document_model có ảnh + truyền cache_owner=provider vào FixedTaskRouter
        client.put(
            "/api/kv",
            headers={"If-Match": "0"},
            json={"key": "file:img1", "value": _png_data_url()},
        ).raise_for_status()
        captured_owners: list[Any] = []
        orig_router = local_workspace.FixedTaskRouter

        class SpyRouter(orig_router):  # type: ignore[misc]
            def __init__(self, *args: Any, **kwargs: Any) -> None:
                captured_owners.append(kwargs.get("cache_owner"))
                super().__init__(*args, **kwargs)

        monkeypatch.setattr(local_workspace, "FixedTaskRouter", SpyRouter)
        monkeypatch.setenv("MACH_VISION_MODEL", "qwen3-vl:4b")
        ocr_res = client.post(
            "/api/ocr",
            json={"fileId": "img1", "name": "anh.png", "page": 1, "consent": True},
        )
        assert ocr_res.status_code == 200, ocr_res.text
        assert captured_owners[-1] is app.state.provider
        assert gem_calls


def test_agent_generation_use_fixed_router_respects_enabled_and_blocks_remote_ollama(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    real_async_client = httpx.AsyncClient

    def mock_ollama_tags(request: httpx.Request) -> httpx.Response:
        if str(request.url) == "http://127.0.0.1:11434/api/tags":
            return httpx.Response(
                200,
                json={"models": [{"name": "qwen3:8b", "remote_host": "https://remote.example"}]},
            )
        return httpx.Response(404)

    monkeypatch.setattr(
        workspace_agent.httpx,
        "AsyncClient",
        lambda **kw: real_async_client(
            **{k: v for k, v in kw.items() if k != "transport"},
            transport=httpx.MockTransport(mock_ollama_tags),
        ),
    )

    app = create_app(tmp_path / "ws")
    store = app.state.store
    exam = _minimal_exam()
    store.put("state", {"current": exam["id"], "exams": [exam], "prefs": []})

    provider = app.state.provider
    provider.provider_name = "ollama"
    provider.review_provider_name = ""
    provider.model = "qwen3:8b"
    provider.review_model = "qwen3:8b"
    provider.fixed_router_enabled = True
    # Có sẵn key DeepSeek/Gemini trong RAM nhưng enabledProviders chỉ bật ["ollama"]
    provider.deepseek_key = "sk-disabled-but-in-ram"
    provider.gemini_key = "AIza-disabled-but-in-ram"
    provider.gemini_free_tier = True
    provider.enabled_ai_providers = ["ollama"]

    from mach_backend.ai_questions import ExamSlot, GenerateJob

    job = GenerateJob(
        jobId=uuid4(),
        examId=UUID(exam["id"]),
        ownerId="local",
        baseRevision=1,
        subject="Toán",
        grade="11",
        instructions="Sinh 4 câu",
        slots=tuple(ExamSlot(topic="Số học", level=0, type="mcq", points=2.5) for _ in range(4)),
    )
    with pytest.raises(AIError) as exc_info:
        asyncio.run(provider(job))
    assert exc_info.value.code == "provider_unavailable"
    assert "từ xa" in str(exc_info.value)


def test_ai_readiness_skips_disabled_channels(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(ai_readiness, "_is_ollama_tcp_reachable", lambda: True)
    provider = AgentGeneration(store=None, model="qwen3:4b", directory=Path("."), job_status=None)
    provider.agy_custom_path = ""
    monkeypatch.setattr(workspace_agent, "detect_agy_cli", lambda _p="": "/usr/local/bin/agy")
    provider.deepseek_key = "sk-in-memory"
    provider.gemini_key = ""
    provider.gemini_free_tier = False
    provider.fixed_router_enabled = True
    provider.enabled_ai_providers = ["gemini"]

    readiness = ai_readiness.compute_ai_readiness(provider)
    assert readiness["aiMode"]["ready"] is False
    assert readiness["aiMode"]["activeChannel"] == "none"

    provider.enabled_ai_providers = ["deepseek"]
    readiness_ds = ai_readiness.compute_ai_readiness(provider)
    assert readiness_ds["aiMode"]["ready"] is True
    assert readiness_ds["aiMode"]["activeChannel"] == "deepseek"

    provider.fixed_router_enabled = False
    provider.provider_name = "agy"
    readiness_non_fixed = ai_readiness.compute_ai_readiness(provider)
    assert readiness_non_fixed["aiMode"]["ready"] is False
    assert readiness_non_fixed["aiMode"]["activeChannel"] == "none"


def test_chat_orphan_exam_id_does_not_write_notebook_chat_turns(tmp_path: Path) -> None:
    async def mock_agent(_purpose: str, _body: dict[str, Any]) -> dict[str, Any]:
        return {
            "content": json.dumps(
                {"message": "Không tìm thấy bằng chứng ngoài đề."}, ensure_ascii=False
            )
        }

    app = create_app(tmp_path / "ws", agent_call=mock_agent)
    orphan_exam_id = str(uuid4())
    with TestClient(app, headers=ORIGIN) as client:
        res = client.post(
            "/api/assistant/chat",
            json={
                "examId": orphan_exam_id,
                "turnId": "turn-orphan-1",
                "text": "Hỏi trên đề không tồn tại",
                "consent": True,
                "sourceSendConsent": True,
                "selectedSources": [
                    {
                        "id": "src-inline",
                        "name": "Nguồn gửi kèm",
                        "version": 1,
                        "text": "Nội dung nguồn.",
                    }
                ],
            },
        )
        assert res.status_code == 200, res.text
        with client.stream(
            "POST",
            "/api/assistant/chat/stream",
            json={
                "examId": orphan_exam_id,
                "turnId": "turn-orphan-2",
                "text": "Hỏi stream trên đề không tồn tại",
                "consent": True,
                "sourceSendConsent": True,
                "selectedSources": [
                    {
                        "id": "src-inline",
                        "name": "Nguồn gửi kèm",
                        "version": 1,
                        "text": "Nội dung nguồn.",
                    }
                ],
            },
        ) as stream_res:
            assert stream_res.status_code == 200
            _ = stream_res.read()

    with app.state.store.connect() as db:
        assert list_chat_turns(db, owner_id="local", exam_id=orphan_exam_id) == []
        table_row = db.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='notebook_chat_turns'"
        ).fetchone()
        row_count = (
            db.execute("SELECT COUNT(*) FROM notebook_chat_turns").fetchone()[0]
            if table_row is not None
            else 0
        )
        assert row_count == 0


# ---------------------------------------------------------------------------
# 2. Chặn vượt trần kích thước qua Transfer-Encoding: chunked & tương thích SSE
# ---------------------------------------------------------------------------


def test_chunked_request_size_limit_blocks_overflow_early_and_preserves_sse_disconnect(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def run() -> None:
        # 1) Chặn chunked > 8KB trên /api/account/ của team_workspace (kể cả thiếu Content-Length)
        monkeypatch.setenv("MACH_TEAM_ADMIN_PASSWORD", PASSWORD)
        team_app = create_team_app(tmp_path / "team")
        aborted_early = False

        async def oversized_account_chunks() -> AsyncIterator[bytes]:
            yield b'{"email":"a@b.test","password":"'
            yield b"x" * 9000
            raise AssertionError("Không được đọc thêm chunk sau khi đã vượt trần 8192B")

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=team_app),
            base_url="http://testserver",
            headers=ORIGIN,
        ) as t_client:
            resp_acc = await t_client.post("/api/account/login", content=oversized_account_chunks())
            assert resp_acc.status_code == 413
            assert resp_acc.json() == {"error": "Yêu cầu quá lớn."}
            aborted_early = True
        assert aborted_early is True

        # 2) Chặn chunked > 30MB trên local_workspace và team_workspace
        local_app = create_app(tmp_path / "local")

        async def oversized_31mb_chunks() -> AsyncIterator[bytes]:
            chunk = b"a" * (1024 * 1024)
            for _ in range(31):
                yield chunk
            raise AssertionError("Middleware phải dừng ngay khi vượt 30 MB")

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=local_app),
            base_url="http://testserver",
            headers=ORIGIN,
        ) as l_client:
            resp_local = await l_client.post("/api/kv", content=oversized_31mb_chunks())
            assert resp_local.status_code == 413
            assert resp_local.json() == {"error": "Yêu cầu quá lớn."}

            # Content-Length giả mạo (không phải số) -> 413 ngay
            bad_len = await l_client.post(
                "/api/kv",
                content=b"{}",
                headers={"Content-Length": "abc", "Content-Type": "application/json"},
            )
            assert bad_len.status_code == 413

            # Chunked hợp lệ nhiều mảnh đọc đủ body cho route
            valid_bytes = json.dumps({"text": "Chào chunked", "consent": True}).encode("utf-8")

            async def small_chunks() -> AsyncIterator[bytes]:
                yield valid_bytes[:10]
                yield valid_bytes[10:]

            local_app_sse = create_app(
                tmp_path / "local-sse",
                agent_call=lambda _p, _b: asyncio.sleep(
                    0, result={"content": json.dumps({"message": "OK chunked"})}
                ),
            )
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=local_app_sse),
                base_url="http://testserver",
                headers=ORIGIN,
            ) as sse_client:
                res_sse = await sse_client.post(
                    "/api/assistant/chat/stream",
                    content=small_chunks(),
                    headers={"Content-Type": "application/json"},
                )
                assert res_sse.status_code == 200
                evs = _parse_sse(res_sse.text)
                assert next(p for e, p in evs if e == "done")["message"] == "OK chunked"

        # 3) Tương thích team_workspace + backup MAX_BACKUP + ClientDisconnect
        admin = team_app.state.accounts.administrator()
        assert admin is not None
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=team_app),
            base_url="http://testserver",
            headers=ORIGIN,
        ) as auth_client:
            await auth_client.post(
                "/api/account/login", json={"email": admin["email"], "password": PASSWORD}
            )
            monkeypatch.setattr(workspace_backup, "MAX_BACKUP", 120)

            async def over_backup_limit() -> AsyncIterator[bytes]:
                yield b'{"format":"tro-ly-soan-de","version":1,'
                yield b'"padding":"' + b"z" * 200 + b'"}'

            res_bkp = await auth_client.post(
                "/api/workspace/restore/preview",
                content=over_backup_limit(),
                headers={"Content-Type": "application/json"},
            )
            assert res_bkp.status_code == 413

        # 4) ClientDisconnect giữa lúc đọc request.stream() được bắt gọn gàng (499)
        sent_messages: list[dict[str, Any]] = []
        queue: list[dict[str, Any]] = [
            {"type": "http.request", "body": b'{"partial":', "more_body": True},
            {"type": "http.disconnect"},
        ]

        async def fake_receive() -> dict[str, Any]:
            return queue.pop(0) if queue else {"type": "http.disconnect"}

        async def fake_send(msg: dict[str, Any]) -> None:
            sent_messages.append(msg)

        scope = {
            "type": "http",
            "asgi": {"version": "3.0", "spec_version": "2.4"},
            "http_version": "1.1",
            "method": "POST",
            "scheme": "http",
            "path": "/api/kv",
            "raw_path": b"/api/kv",
            "query_string": b"",
            "headers": [
                (b"host", b"testserver"),
                (b"origin", b"http://testserver"),
            ],
            "server": ("testserver", 80),
        }
        await local_app(scope, fake_receive, fake_send)
        start_msg = next(m for m in sent_messages if m["type"] == "http.response.start")
        assert start_msg["status"] == 499

    asyncio.run(run())


# ---------------------------------------------------------------------------
# 3. Cô lập workspaceAiConsent, khớp shared_connection_stamp & giữ CircuitBreaker
# ---------------------------------------------------------------------------


def test_shared_connection_stamp_isolates_consent_and_preserves_circuit_breaker(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    provider = AgentGeneration(
        store=None, model="qwen3:4b", directory=tmp_path / "ag", job_status=None
    )
    stamp_before = provider.connection_stamp
    shared_before = provider.shared_connection_stamp

    provider.workspace_ai_consent = True
    assert provider.connection_stamp != stamp_before
    assert provider.shared_connection_stamp == shared_before

    monkeypatch.setenv("MACH_TEAM_ADMIN_PASSWORD", PASSWORD)
    app = create_team_app(tmp_path / "team")
    accounts = app.state.accounts
    admin = accounts.administrator()
    assert admin is not None
    member = accounts.create(
        "member-w8@example.test",
        PASSWORD,
        "Thành viên W8",
        accounts.invite(email="member-w8@example.test"),
    )

    with (
        _login_sync(app, admin["email"]) as client_admin,
        _login_sync(app, member["email"]) as client_member,
    ):
        # Admin cấu hình Gemini (không gửi check -> review rỗng) + bật consent riêng của admin
        cfg = client_admin.post(
            "/api/config",
            json={
                "saveLocally": False,
                "routes": {"generate": "gemini"},
                "gemini": {"key": "AIza-team-w8-key", "freeTierConfirmed": True},
                "fixedRouter": {"workspaceAiConsent": True},
            },
        )
        assert cfg.status_code == 200, cfg.text
        assert cfg.json()["fixedRouter"]["workspaceAiConsent"] is True

        # Mở sẵn circuit breaker trước khi member đồng bộ cấu hình từ master
        cb = get_shared_circuit_breaker()
        cb.record_failure("gemini_flash", reason="rate_limited")
        assert get_shared_circuit_breaker().is_open("gemini_flash") is True

        member_cfg = client_member.get("/api/config")
        assert member_cfg.status_code == 200
        # Consent riêng của member KHÔNG bị admin ghi đè thành True
        assert member_cfg.json()["fixedRouter"]["workspaceAiConsent"] is False
        assert member_cfg.json()["routes"]["generate"] == "gemini"
        # CircuitBreaker KHÔNG bị reset khi đồng bộ sang child
        assert get_shared_circuit_breaker() is cb
        assert get_shared_circuit_breaker().is_open("gemini_flash") is True

        master_prov = app.state.workspaces[admin["id"]].state.provider
        child_prov = app.state.workspaces[member["id"]].state.provider
        assert master_prov.reviewer_config == child_prov.reviewer_config
        assert master_prov.shared_connection_stamp == child_prov.shared_connection_stamp

        # Khi member tự bật workspace_ai_consent, lượt sau không gọi apply_config và giữ consent
        child_prov.workspace_ai_consent = True
        assert master_prov.shared_connection_stamp == child_prov.shared_connection_stamp
        member_cfg_2 = client_member.get("/api/config")
        assert member_cfg_2.status_code == 200
        assert member_cfg_2.json()["fixedRouter"]["workspaceAiConsent"] is True
        assert get_shared_circuit_breaker().is_open("gemini_flash") is True

        # Admin chủ động gọi POST /api/config -> reset_breaker=True mặc định vẫn reset breaker
        client_admin.post(
            "/api/config",
            json={"saveLocally": False, "fixedRouter": {"autoPilot": False}},
        ).raise_for_status()
        assert get_shared_circuit_breaker().is_open("gemini_flash") is False


# ---------------------------------------------------------------------------
# 4. Gỡ kẹt review_provider_name cũ & giữ kiểm chéo khác họ khi generate="agy"
# ---------------------------------------------------------------------------


def test_apply_config_clears_stale_review_provider_and_keeps_agy_cross_family_check(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake_agy = tmp_path / "agy.exe"
    fake_agy.write_bytes(b"MZ")
    monkeypatch.setattr(poc_connections, "detect_agy_cli", lambda _p="": str(fake_agy))
    monkeypatch.setattr(workspace_agent, "detect_agy_cli", lambda _p="": str(fake_agy))

    app = create_app(tmp_path / "ws")
    with TestClient(app, headers=ORIGIN) as client:
        # 1) Cài generate="gemini", check="deepseek"
        r1 = client.post(
            "/api/config",
            json={
                "saveLocally": False,
                "enabledProviders": ["agy", "gemini", "deepseek", "ollama"],
                "routes": {"generate": "gemini", "check": "deepseek"},
                "gemini": {"key": "AIza-fake-w8", "freeTierConfirmed": True},
                "deepseek": {"key": "sk-fake-w8"},
                "fixedRouter": {"enabled": True, "agyCustomPath": str(fake_agy)},
            },
        )
        assert r1.status_code == 200, r1.text
        assert app.state.provider.review_provider_name == "deepseek"

        # 2) Đổi generate sang "agy" KHÔNG gửi "check" -> gỡ review_provider_name cũ
        r2 = client.post(
            "/api/config",
            json={"saveLocally": False, "routes": {"generate": "agy"}},
        )
        assert r2.status_code == 200, r2.text
        assert app.state.provider.review_provider_name == ""
        assert r2.json()["routes"] == {"generate": "agy", "patch": "agy", "check": "agy"}

        # 3) Đặt generate="agy", check="deepseek" rồi gửi check="" -> xóa check cũ
        client.post(
            "/api/config",
            json={"saveLocally": False, "routes": {"generate": "agy", "check": "deepseek"}},
        ).raise_for_status()
        assert app.state.provider.review_provider_name == "deepseek"
        r3 = client.post(
            "/api/config",
            json={"saveLocally": False, "routes": {"generate": "agy", "check": ""}},
        )
        assert r3.status_code == 200, r3.text
        assert app.state.provider.review_provider_name == ""

        # 4) review_provider_name cũ ngoài enabledProviders khi thiếu routes.check -> không kẹt 400
        client.post(
            "/api/config",
            json={"saveLocally": False, "routes": {"generate": "gemini", "check": "deepseek"}},
        ).raise_for_status()
        r4 = client.post(
            "/api/config",
            json={"saveLocally": False, "enabledProviders": ["gemini", "ollama"]},
        )
        assert r4.status_code == 200, r4.text
        assert app.state.provider.review_provider_name == ""
        assert r4.json()["routes"]["check"] == "gemini"

        # 5) Khi generate="agy", check="deepseek": giữ kiểm chéo khác họ trên cả 3 router
        r5 = client.post(
            "/api/config",
            json={
                "saveLocally": False,
                "enabledProviders": ["agy", "deepseek", "gemini", "ollama"],
                "routes": {"generate": "agy", "check": "deepseek"},
            },
        )
        assert r5.status_code == 200, r5.text
        prov = app.state.provider
        assert prov.provider_name == "agy"
        assert prov.reviewer_config["provider"] == "deepseek"

        async def inspect_routers() -> None:
            async with httpx.AsyncClient() as client_http:
                auto_r, has_live = auto_create._build_auto_router(
                    client_http,
                    RunLog(tmp_path / "auto-log"),
                    prov,
                    budget=ExtendedCallBudget(8, 120),
                )
                assert has_live and auto_r is not None
                assert "deepseek_chat" in auto_r.providers
                assert "agy_orchestrator" in auto_r.providers
                assert "deepseek_chat" in auto_r.candidate_chain(
                    M06_BLIND_SOLVE, generator_family="agy"
                )

                # Kiểm tra tương tự ở local_workspace._build_fixed_router_call (qua FixedTaskRouter)
                assert isinstance(
                    FixedTaskRouter(auto_r.providers, cache_owner=prov).candidate_chain(
                        M06_BLIND_SOLVE, generator_family="agy"
                    ),
                    list,
                )

        asyncio.run(inspect_routers())

        # Khi kiểm bằng workspace_agent.AgentGeneration.__call__ -> vẫn mở fixed router có deepseek
        captured_providers: list[set[str]] = []
        orig_agent_router = workspace_agent.FixedTaskRouter

        class CaptureAgentRouter(orig_agent_router):  # type: ignore[misc]
            def __init__(self, providers: dict[str, Any], *args: Any, **kwargs: Any) -> None:
                captured_providers.append(set(providers.keys()))
                super().__init__(providers, *args, **kwargs)

            async def __call__(self, *_a: Any, **_kw: Any) -> dict[str, Any]:
                raise AIError("cancelled", "Dừng sớm sau khi xác nhận router")

        monkeypatch.setattr(workspace_agent, "FixedTaskRouter", CaptureAgentRouter)
        from mach_backend.ai_questions import ExamSlot, GenerateJob, GenerationPlan

        exam = _minimal_exam()
        app.state.store.put("state", {"current": exam["id"], "exams": [exam], "prefs": []})
        plan = GenerateJob(
            jobId=uuid4(),
            examId=UUID(exam["id"]),
            ownerId="local",
            baseRevision=1,
            subject="Toán",
            grade="11",
            instructions="Tạo 4 câu",
            slots=tuple(
                ExamSlot(topic="Số học", level=0, type="mcq", points=2.5) for _ in range(4)
            ),
        )
        app.state.store.put(
            "matrix:" + exam["id"],
            plan.model_dump(include=set(GenerationPlan.model_fields), mode="json"),
        )
        with pytest.raises(AIError, match="Dừng sớm"):
            asyncio.run(prov(plan))
        assert captured_providers
        assert "agy_orchestrator" in captured_providers[-1]
        assert "deepseek_chat" in captured_providers[-1]

        # Kiểm tra local_workspace._build_fixed_router_call giữ deepseek khi check="deepseek"
        async def inspect_local_fixed_router() -> None:
            called_families: list[str] = []

            class SpyDs:
                def __init__(self, *_a: Any, **kwargs: Any) -> None:
                    self.model = kwargs.get("model", "ds")

                async def __call__(self, *_a: Any, **_kw: Any) -> dict[str, Any]:
                    called_families.append("deepseek")
                    return {
                        "content": json.dumps(
                            {
                                "slots": [
                                    {"topic": "Số học", "type": "mcq", "level": i % 2}
                                    for i in range(4)
                                ],
                                "notes": "OK",
                                "minutes": 45,
                            }
                        )
                    }

            class FailingAgy:
                def __init__(self, *_a: Any, **_kw: Any) -> None:
                    pass

                async def __call__(self, *_a: Any, **_kw: Any) -> dict[str, Any]:
                    raise AIError("provider_unavailable", "AGY bận")

            monkeypatch.setattr(local_workspace, "DeepSeekModel", SpyDs)
            monkeypatch.setattr(local_workspace, "AgyCliModel", FailingAgy)
            # generate="agy", check="deepseek", enabled=["agy","deepseek"] -> agy_only=False
            with TestClient(app, headers=ORIGIN) as c2:
                c2.post(
                    "/api/config",
                    json={
                        "saveLocally": False,
                        "enabledProviders": ["agy", "deepseek"],
                        "routes": {"generate": "agy", "check": "deepseek"},
                        "deepseek": {"key": "sk-fake-w8"},
                        "fixedRouter": {"enabled": True, "agyCustomPath": str(fake_agy)},
                    },
                ).raise_for_status()
                plan_res = c2.post(
                    "/api/ai/exam-plan",
                    json={
                        "request": "Lập 1 câu",
                        "subject": "Toán",
                        "grade": 11,
                        "term": "giữa kỳ",
                        "consent": True,
                    },
                )
                assert plan_res.status_code == 200
                assert "deepseek" in called_families

        asyncio.run(inspect_local_fixed_router())

    # Kiểm tra helper apply_config giữ tham số reset_breaker
    dummy_prov = AgentGeneration(
        store=None, model="qwen3:4b", directory=tmp_path / "dp", job_status=None
    )
    cb = get_shared_circuit_breaker()
    cb.record_failure("ollama", reason="rate_limited")
    apply_config(
        dummy_prov,
        {"saveLocally": False, "fixedRouter": {"autoPilot": False}},
        SimpleNamespace(path=tmp_path / "conn.bin"),
        persist=False,
        reset_breaker=False,
    )
    assert cb.is_open("ollama") is True


# ---------------------------------------------------------------------------
# 5. Toàn vẹn sao lưu / phục hồi workspace_backup.py
# ---------------------------------------------------------------------------


def test_check_file_allows_20mb_audio_and_keeps_15mb_for_other_files() -> None:
    audio_16mb = _wav_bytes(16 * 1024 * 1024)
    audio_url = "data:audio/wav;base64," + base64.b64encode(audio_16mb).decode("ascii")
    assert check_file("aud-16", audio_url, {"audio/wav"}) == audio_url

    generic_audio_url = "data:application/octet-stream;base64," + base64.b64encode(
        audio_16mb
    ).decode("ascii")
    assert check_file("aud-gen", generic_audio_url, {"audio/wav"}) == audio_url

    over_20mb_audio = _wav_bytes(MAX_AUDIO_FILE + 64)
    over_audio_url = "data:audio/wav;base64," + base64.b64encode(over_20mb_audio).decode("ascii")
    with pytest.raises(AIError) as err_audio:
        check_file("aud-21", over_audio_url, {"audio/wav"})
    assert err_audio.value.code == "invalid_backup"

    over_15mb_text = b"a" * (MAX_FILE + 64)
    over_text_url = "data:text/plain;base64," + base64.b64encode(over_15mb_text).decode("ascii")
    with pytest.raises(AIError) as err_text:
        check_file("txt-16", over_text_url, {"text/plain"})
    assert err_text.value.code == "invalid_backup"


def test_full_restore_deletes_stale_files_and_export_filters_orphans(tmp_path: Path) -> None:
    app = create_app(tmp_path / "ws")
    store = app.state.store
    live_exam = _minimal_exam(title="Đề hiện hành")
    trashed_exam = _minimal_exam(title="Đề trong thùng rác")
    orphan_exam_id = str(uuid4())

    with TestClient(app, headers=ORIGIN) as client:
        client.put(
            "/api/kv",
            headers={"If-Match": "0"},
            json={
                "key": "state",
                "value": {
                    "current": live_exam["id"],
                    "exams": [live_exam],
                    "trash": [{**trashed_exam, "deletedAt": 1700000000000}],
                    "prefs": [],
                },
            },
        ).raise_for_status()
        client.put(
            "/api/kv",
            headers={"If-Match": "0"},
            json={"key": "file:stale-old-file", "value": _png_data_url("black")},
        ).raise_for_status()

        # Tạo bản ghi studio & chat turn hợp lệ (live + trash) và bản ghi mồ côi
        with store.connect() as db:
            ensure_studio_schema(db)
            ensure_chat_turns_schema(db)
            db.execute(
                """
                INSERT INTO studio_artifacts (
                    id, owner_id, exam_id, kind, title, payload_json, sources_json,
                    created_at, updated_at
                ) VALUES (?, 'local', ?, 'study_guide', 'Hợp lệ', ?, '[]', 10.0, 10.0)
                """,
                (
                    str(uuid4()),
                    live_exam["id"],
                    json.dumps({"content": "Nội dung", "sections": []}),
                ),
            )
            db.execute(
                """
                INSERT INTO studio_artifacts (
                    id, owner_id, exam_id, kind, title, payload_json, sources_json,
                    created_at, updated_at
                ) VALUES (?, 'local', ?, 'study_guide', 'Thùng rác', ?, '[]', 11.0, 11.0)
                """,
                (
                    str(uuid4()),
                    trashed_exam["id"],
                    json.dumps({"content": "Nội dung rác", "sections": []}),
                ),
            )
            db.execute(
                """
                INSERT INTO studio_artifacts (
                    id, owner_id, exam_id, kind, title, payload_json, sources_json,
                    created_at, updated_at
                ) VALUES (?, 'local', ?, 'study_guide', 'Mồ côi', ?, '[]', 12.0, 12.0)
                """,
                (
                    str(uuid4()),
                    orphan_exam_id,
                    json.dumps({"content": "Mồ côi", "sections": []}),
                ),
            )
            db.execute(
                """
                INSERT INTO notebook_chat_turns (
                    turn_id, owner_id, exam_id, user_text, assistant_message,
                    selected_sources_json, citations_json, missing_evidence, created_at
                ) VALUES (?, 'local', ?, 'Hỏi hợp lệ', 'Đáp', '[]', '[]', 0, 20.0)
                """,
                ("turn-live", live_exam["id"]),
            )
            db.execute(
                """
                INSERT INTO notebook_chat_turns (
                    turn_id, owner_id, exam_id, user_text, assistant_message,
                    selected_sources_json, citations_json, missing_evidence, created_at
                ) VALUES (?, 'local', ?, 'Hỏi mồ côi', 'Đáp', '[]', '[]', 0, 21.0)
                """,
                ("turn-orphan", orphan_exam_id),
            )

        exported = export_workspace_backup(store)
        assert {a["exam_id"] for a in exported["studioArtifacts"]} == {
            live_exam["id"],
            trashed_exam["id"],
        }
        assert [t["exam_id"] for t in exported["notebookChatTurns"]] == [live_exam["id"]]

        # Phục hồi toàn phần với bộ files mới (không chứa stale-old-file) -> xóa sạch file:* cũ
        new_exam = _minimal_exam(title="Đề phục hồi mới")
        new_exam["undo"] = [{"label": "Ảnh mới", "state": {"fileId": "fresh-file"}}]
        full_backup = {
            "format": "tro-ly-soan-de",
            "version": 1,
            "state": {"current": new_exam["id"], "exams": [new_exam], "prefs": []},
            "files": {"fresh-file": _png_data_url("white")},
        }
        rev = client.get("/api/kv?key=state").json()["revision"]
        restore(store, full_backup, rev)
        assert store.get("file:stale-old-file")["value"] is None
        assert store.get("file:fresh-file")["value"] == _png_data_url("white")


def test_batch_preview_computes_file_remap_matching_restore(tmp_path: Path) -> None:
    app = create_app(tmp_path / "dst")
    existing_exam = _minimal_exam(title="Đề sẵn có")
    incoming_exam = _minimal_exam(title="Đề nhập lô")
    incoming_exam["docs"] = [
        {"id": "doc-1", "name": "scan.png", "fileId": "shared-file", "pages": []}
    ]
    art_id = str(uuid4())
    qb_id = str(uuid4())
    qb_entry = {
        "id": qb_id,
        "subject": "Toán",
        "grade": "11",
        "topic": "Số học",
        "qtype": "mcq",
        "level": 0,
        "points": 1.0,
        "tags": ["wave8"],
        "question": {
            "id": str(uuid4()),
            "type": "mcq",
            "level": 0,
            "stem": "Câu hỏi có ảnh đính kèm",
            "options": ["1", "2", "3", "4"],
            "answer": 0,
            "figure": {"fileId": "shared-file", "name": "scan.png"},
        },
        "created_at": 100,
        "updated_at": 100,
    }

    with TestClient(app, headers=ORIGIN) as client:
        # Kho đích đã có file:shared-file màu đen và bản ghi questionBank + studio trùng ID
        client.put(
            "/api/kv",
            headers={"If-Match": "0"},
            json={
                "key": "state",
                "value": {"current": existing_exam["id"], "exams": [existing_exam], "prefs": []},
            },
        ).raise_for_status()
        client.put(
            "/api/kv",
            headers={"If-Match": "0"},
            json={"key": "file:shared-file", "value": _png_data_url("black")},
        ).raise_for_status()

        from mach_backend.question_bank import validate_and_restore_question_bank

        with app.state.store.connect() as db:
            ensure_studio_schema(db)
            validate_and_restore_question_bank(db, "local", [qb_entry], dry_run=False)
            db.execute(
                """
                INSERT INTO studio_artifacts (
                    id, owner_id, exam_id, kind, title, payload_json, sources_json,
                    created_at, updated_at
                ) VALUES (?, 'local', ?, 'study_guide', 'Trùng ID', ?, ?, 100.0, 100.0)
                """,
                (
                    art_id,
                    existing_exam["id"],
                    json.dumps({"content": "Nội dung giống nhau", "sections": []}),
                    json.dumps([{"sourceId": "s1", "fileId": "shared-file"}]),
                ),
            )

        # Bản sao lô có file:shared-file màu trắng (khác kho đích -> kích hoạt file_remap).
        # questionBank trùng qb_id với cùng fileId='shared-file' ban đầu:
        # preview phải tính file_remap trước dry_run=True để đồng nhất kết quả 409 với restore.
        batch_qb_conflict = {
            "format": "tro-ly-soan-de-batch",
            "version": 1,
            "exams": [incoming_exam],
            "files": {"shared-file": _png_data_url("white")},
            "questionBank": [qb_entry],
        }
        prev_qb = client.post("/api/workspace/restore/preview", json=batch_qb_conflict)
        assert prev_qb.status_code == 409
        assert prev_qb.json()["code"] == "invalid_backup"

        rev = client.get("/api/kv?key=state").json()["revision"]
        res_qb = client.post(
            "/api/workspace/restore",
            json=batch_qb_conflict,
            headers={"If-Match": str(rev)},
        )
        assert res_qb.status_code == 409
        assert res_qb.json()["code"] == "invalid_backup"

        batch_conflict = {
            "format": "tro-ly-soan-de-batch",
            "version": 1,
            "exams": [incoming_exam],
            "files": {"shared-file": _png_data_url("white")},
            "studioArtifacts": [
                {
                    "id": art_id,
                    "exam_id": incoming_exam["id"],
                    "kind": "study_guide",
                    "title": "Trùng ID",
                    "payload": {"content": "Nội dung giống nhau", "sections": []},
                    "sources": [{"sourceId": "s1", "fileId": "shared-file"}],
                    "created_at": 100.0,
                    "updated_at": 100.0,
                }
            ],
        }
        prev_conflict = client.post("/api/workspace/restore/preview", json=batch_conflict)
        assert prev_conflict.status_code == 409
        assert prev_conflict.json()["code"] == "invalid_backup"

        rev = client.get("/api/kv?key=state").json()["revision"]
        res_conflict = client.post(
            "/api/workspace/restore",
            json=batch_conflict,
            headers={"If-Match": str(rev)},
        )
        assert res_conflict.status_code == 409
        assert res_conflict.json()["code"] == "invalid_backup"

        # Còn khi không đụng artifact ID (ID mới), preview 200 và restore 200 kèm fileRemap
        batch_ok = {
            **batch_conflict,
            "questionBank": [{**qb_entry, "id": str(uuid4())}],
            "studioArtifacts": [{**batch_conflict["studioArtifacts"][0], "id": str(uuid4())}],
        }
        prev_ok = client.post("/api/workspace/restore/preview", json=batch_ok)
        assert prev_ok.status_code == 200, prev_ok.text
        assert prev_ok.json()["studioArtifacts"] == 1
        res_ok = client.post(
            "/api/workspace/restore",
            json=batch_ok,
            headers={"If-Match": str(prev_ok.json()["revision"])},
        )
        assert res_ok.status_code == 200, res_ok.text
        remapped = res_ok.json()["fileRemap"]["shared-file"]
        assert remapped != "shared-file"
        assert app.state.store.get("file:" + remapped)["value"] == _png_data_url("white")
