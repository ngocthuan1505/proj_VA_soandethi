"""Kiểm thử Vòng 4: DeepSeek 1-model Flash, auth/models, FixedTaskRouter & QA Batch 4.2."""

from __future__ import annotations

import asyncio
import base64
import io
import json
import zipfile
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import httpx
import pytest
from fastapi.testclient import TestClient

from mach_backend import (
    auto_create,
    local_workspace,
    poc_scoped_patch,
    workspace_agent,
    workspace_check,
)
from mach_backend.ai_contract import AIError
from mach_backend.ai_router import (
    get_shared_circuit_breaker,
    reset_shared_circuit_breaker,
)
from mach_backend.deepseek_model import (
    FLASH_ONLY_MODEL,
    deepseek_routes,
)
from mach_backend.exam_planning import reverse_matrix
from mach_backend.local_workspace import create_app
from mach_backend.matrix_import import read_matrix
from mach_backend.poc_connections import _probe_deepseek_health
from mach_backend.poc_matrix import RunLog
from mach_backend.poc_policy import ExtendedCallBudget

ORIGIN = {"Origin": "http://testserver"}
FAKE_DS_KEY = "sk-test-gateway-round4-9999"
FAKE_GEM_KEY = "AIzaTestRound4FallbackKey00001"
GATEWAY_URL = "https://gateway.example.test/v1"


def _parse_sse_events(body: str) -> list[tuple[str, dict[str, Any]]]:
    events: list[tuple[str, dict[str, Any]]] = []
    for block in body.split("\n\n"):
        if not block.strip():
            continue
        ev_name = "message"
        data_raw = ""
        for line in block.splitlines():
            if line.startswith("event:"):
                ev_name = line[6:].strip()
            elif line.startswith("data:"):
                data_raw += line[5:].strip()
        if data_raw:
            try:
                events.append((ev_name, json.loads(data_raw)))
            except ValueError:
                events.append((ev_name, {"raw": data_raw}))
    return events


def _seed_exam(client: TestClient) -> tuple[str, str, dict[str, Any]]:
    exam_id = str(uuid4())
    q_id = str(uuid4())
    source = {
        "id": "src-toan-10",
        "name": "SGK Toán 10 — Hàm số",
        "version": 1,
        "kind": "teacher_upload",
        "origin": "teacher_upload",
        "pages": [
            {
                "number": 1,
                "title": "Hàm số bậc hai",
                "text": (
                    "Hàm số y = x^2 - 2x + 3 có đỉnh I(1; 2) và đồng biến trên (1; +oo). "
                    "Giá trị nhỏ nhất trên R bằng 2 tại x = 1."
                ),
            }
        ],
    }
    question = {
        "id": q_id,
        "v": 1,
        "type": "mcq",
        "topic": "Hàm số bậc hai",
        "level": 0,
        "points": 1.0,
        "stem": "Tìm giá trị nhỏ nhất của hàm số y = x^2 - 2x + 3 trên R.",
        "options": ["2", "1", "3", "0"],
        "answer": 0,
        "answerKnown": True,
        "explanation": "y = (x - 1)^2 + 2 >= 2 với mọi x thuộc R.",
        "generatorFamily": "gemini",
        "generatorProvider": "gemini",
        "generatorModel": "gemini-4-hydrogen",
        "blockIds": {
            "stem": f"{q_id}:stem",
            "options": f"{q_id}:options",
            "answer": f"{q_id}:answer",
            "explanation": f"{q_id}:explanation",
            "solutionSteps": [
                "Xác định dữ kiện và yêu cầu trong đề bài mẫu.",
                "Đối chiếu dữ kiện, tính toán và kết luận.",
            ],
        },
    }
    exam = {
        "id": exam_id,
        "revision": 1,
        "title": "Đề Toán 10",
        "subject": "Toán",
        "grade": "10",
        "minutes": 45,
        "docs": [source],
        "assistantSources": [source["id"]],
        "questions": [question],
    }
    client.put(
        "/api/kv",
        headers={"If-Match": "0"},
        json={"key": "state", "value": {"exams": [exam], "prefs": [], "current": exam_id}},
    ).raise_for_status()
    return exam_id, q_id, exam


def test_parse_deepseek_config_preserves_masked_url_and_forces_flash_reasoner(tmp_path: Path):
    app = create_app(tmp_path)
    with TestClient(app, headers=ORIGIN) as client:
        first = client.post(
            "/api/config",
            json={
                "saveLocally": False,
                "routes": {"generate": "deepseek", "check": "deepseek"},
                "deepseek": {
                    "url": GATEWAY_URL,
                    "key": FAKE_DS_KEY,
                    "model": "deepseek-v4-pro",
                    "reasonerModel": "deepseek-v4-pro",
                    "crossModel": "qwen3.8-max",
                },
            },
        )
        assert first.status_code == 200, first.text
        assert app.state.provider.deepseek_url == GATEWAY_URL

        # Truyền URL placeholder và đổi sang 1-model Flash với reasonerModel rỗng
        second = client.post(
            "/api/config",
            json={
                "deepseek": {
                    "url": "[cổng riêng đã cấu hình]",
                    "model": FLASH_ONLY_MODEL,
                    "reasonerModel": "",
                    "crossModel": "",
                    "backupModels": [],
                }
            },
        )
        assert second.status_code == 200, second.text
        assert app.state.provider.deepseek_url == GATEWAY_URL
        assert app.state.provider.deepseek_model == FLASH_ONLY_MODEL
        assert app.state.provider.deepseek_reasoner_model == FLASH_ONLY_MODEL
        assert app.state.provider.deepseek_cross_model == ""
        assert app.state.provider.deepseek_backup_models == ()
        assert deepseek_routes(app.state.provider) == {"deepseek_chat": FLASH_ONLY_MODEL}
        assert FAKE_DS_KEY not in second.text

        # Bỏ hẳn trường reasonerModel khi đổi sang deepseek-v4.1-flash
        third = client.post(
            "/api/config",
            json={
                "deepseek": {
                    "url": "[cổng riêng đã cấu hình]",
                    "model": FLASH_ONLY_MODEL,
                }
            },
        )
        assert third.status_code == 200, third.text
        assert app.state.provider.deepseek_reasoner_model == FLASH_ONLY_MODEL


def test_probe_deepseek_health_auth_401_redacts_secret_and_guides_model():
    def respond(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            401,
            json={
                "error": {
                    "message": f"Invalid key {FAKE_DS_KEY} for model deepseek-v4-pro on gateway"
                }
            },
        )

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            return await _probe_deepseek_health(
                {
                    "dsKey": FAKE_DS_KEY,
                    "dsUrl": GATEWAY_URL,
                    "dsModel": "deepseek-v4-pro",
                    "dsSpentSession": 0.0,
                    "dsSpentTotal": 0.0,
                },
                client,
                [FAKE_DS_KEY],
                payload={"testChat": True, "model": "deepseek-v4-pro"},
            )

    res = asyncio.run(run())
    assert res["ok"] is False
    assert res["status"] == "auth_error"
    assert res["httpStatus"] == 401
    assert "deepseek-v4-pro" in res["message"]
    assert "Invalid key" in res["message"]
    assert FAKE_DS_KEY not in json.dumps(res)


@pytest.mark.parametrize("status_code", [400, 403, 404])
def test_probe_deepseek_health_testchat_non_flash_suggests_clearing_cross_model(status_code: int):
    def respond(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            status_code,
            text=f"Upstream rejected {FAKE_DS_KEY} model=qwen3.8-max",
        )

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            return await _probe_deepseek_health(
                {
                    "dsKey": FAKE_DS_KEY,
                    "dsUrl": GATEWAY_URL,
                    "dsModel": FLASH_ONLY_MODEL,
                    "dsSpentSession": 0.0,
                    "dsSpentTotal": 0.0,
                },
                client,
                [FAKE_DS_KEY],
                payload={"testChat": True, "model": "qwen3.8-max"},
            )

    res = asyncio.run(run())
    assert res["ok"] is False
    assert res["httpStatus"] == status_code
    assert "crossModel" in res["message"]
    assert FLASH_ONLY_MODEL in res["message"]
    assert FAKE_DS_KEY not in json.dumps(res)


def test_probe_deepseek_health_get_models_rejects_disallowed_model():
    def respond(request: httpx.Request) -> httpx.Response:
        assert request.method == "GET" and request.url.path.endswith("/models")
        return httpx.Response(200, json={"data": [{"id": FLASH_ONLY_MODEL}]})

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            return await _probe_deepseek_health(
                {
                    "dsKey": FAKE_DS_KEY,
                    "dsUrl": GATEWAY_URL,
                    "dsModel": "deepseek-v4-pro",
                    "dsSpentSession": 0.0,
                    "dsSpentTotal": 0.0,
                },
                client,
                [FAKE_DS_KEY],
                payload={"model": "deepseek-v4-pro"},
            )

    res = asyncio.run(run())
    assert res["ok"] is False
    assert res["reachable"] is True
    assert res["status"] == "model_not_allowed"
    assert res["availableModels"] == [FLASH_ONLY_MODEL]
    assert "deepseek-v4-pro" in res["message"]


@pytest.mark.parametrize("failure_kind", ["401", "timeout"])
def test_chat_and_stream_deepseek_fixed_router_fallback_and_cb_60s(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, failure_kind: str
):
    reset_shared_circuit_breaker()
    seen_ds_models: list[str] = []
    seen_gem_calls: list[str] = []

    class FakeDeepSeek:
        def __init__(self, _client, _key, _log, *, model, **_kwargs):
            self.model = model

        async def __call__(self, *_args):
            seen_ds_models.append(self.model)
            if failure_kind == "401":
                raise AIError("provider_auth", f"HTTP 401 {FAKE_DS_KEY}", http_status=401)
            raise AIError("provider_timeout", "ConnectTimeout tới cổng riêng.")

        async def stream_chat(self, *_args, **_kwargs):
            await self()
            yield {}

    class FakeGemini:
        def __init__(self, _client, _key, _log, *, model, **_kwargs):
            self.model = model

        async def __call__(self, *_args):
            seen_gem_calls.append(self.model)
            return {
                "content": json.dumps({"message": "Fallback chat từ Gemini thành công."}),
                "model": self.model,
            }

        async def stream_chat(self, *_args, **_kwargs):
            seen_gem_calls.append(self.model)
            yield {"type": "delta", "text": "Fallback stream từ Gemini."}
            yield {"type": "done", "text": "Fallback stream từ Gemini.", "model": self.model}

    monkeypatch.setattr(local_workspace, "DeepSeekModel", FakeDeepSeek)
    monkeypatch.setattr(local_workspace, "GeminiModel", FakeGemini)

    try:
        app = create_app(tmp_path)
        with TestClient(app, headers=ORIGIN) as client:
            client.post(
                "/api/config",
                json={
                    "saveLocally": False,
                    "routes": {"generate": "deepseek", "check": "deepseek"},
                    "deepseek": {
                        "url": GATEWAY_URL,
                        "key": FAKE_DS_KEY,
                        "model": FLASH_ONLY_MODEL,
                        "reasonerModel": "",
                        "crossModel": "",
                        "backupModels": [],
                    },
                    "gemini": {
                        "key": FAKE_GEM_KEY,
                        "freeTierConfirmed": True,
                        "model": "gemini-4-hydrogen",
                    },
                    "fixedRouter": {"enabled": True},
                },
            ).raise_for_status()

            # 1) Stream tries deepseek-v4.1-flash first -> opens CB 60s -> falls back to Gemini
            r_stream = client.post(
                "/api/assistant/chat/stream",
                json={"text": "Giải thích hàm số bậc hai", "consent": True},
            )
            assert r_stream.status_code == 200, r_stream.text
            assert seen_ds_models == [FLASH_ONLY_MODEL]
            events = _parse_sse_events(r_stream.text)
            done = [data for ev, data in events if ev == "done"][-1]
            assert done["providerUsed"] == "gemini_flash"
            assert done["fallbackFrom"] == "deepseek_chat"
            assert FAKE_DS_KEY not in r_stream.text

            cb = get_shared_circuit_breaker()
            assert cb.is_open("deepseek_chat") is True
            snap = cb.snapshot()
            assert snap["deepseek_chat"]["cooldownRemainingSeconds"] <= 60

            # 2) Next turn on /api/assistant/chat skips open CB deepseek_chat -> Gemini directly
            r_chat = client.post(
                "/api/assistant/chat",
                json={"text": "Hỏi tiếp sau cooldown", "consent": True},
            )
            assert r_chat.status_code == 200, r_chat.text
            assert r_chat.json()["providerUsed"] == "gemini_flash"
            assert seen_ds_models == [FLASH_ONLY_MODEL]

            # 3) Reset CB -> /api/assistant/chat tries deepseek-v4.1-flash first & falls back
            reset_shared_circuit_breaker()
            r_chat2 = client.post(
                "/api/assistant/chat",
                json={"text": "Thử lại sau reset CB", "consent": True},
            )
            assert r_chat2.status_code == 200, r_chat2.text
            body2 = r_chat2.json()
            assert body2["providerUsed"] == "gemini_flash"
            assert body2["fallbackFrom"] == "deepseek_chat"
            assert seen_ds_models == [FLASH_ONLY_MODEL, FLASH_ONLY_MODEL]
            assert FAKE_DS_KEY not in r_chat2.text
    finally:
        reset_shared_circuit_breaker()


def test_flash_only_1_model_strict_and_fallback_across_studio_check_patch_and_auto_create(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    reset_shared_circuit_breaker()
    ds_models_seen: list[str] = []

    class StrictFailingDeepSeek:
        def __init__(self, _client, _key, _log, *, model, **_kwargs):
            ds_models_seen.append(model)
            self.model = model

        async def __call__(self, *_args):
            raise AIError("provider_auth", f"Gateway 401 with {FAKE_DS_KEY}", http_status=401)

    class FallbackGemini:
        def __init__(self, _client, _key, _log, *, model, **_kwargs):
            self.model = model

        async def __call__(self, purpose: str, body: dict[str, Any]):
            if purpose == "studio_artifact":
                return {
                    "content": json.dumps(
                        {
                            "content": "# Đề cương Fallback Gemini",
                            "sections": [{"heading": "Hàm số", "bullets": ["y >= 2 tại x = 1"]}],
                        },
                        ensure_ascii=False,
                    ),
                    "model": self.model,
                }
            if purpose == "question_check":
                data = json.loads(body["messages"][1]["content"])
                return {
                    "content": json.dumps(
                        {
                            "jobId": data["jobId"],
                            "examId": data["examId"],
                            "baseRevision": data["baseRevision"],
                            "questionId": data["question"]["questionId"],
                            "questionVersion": data["question"]["questionVersion"],
                            "answer": 0,
                            "explanation": "y = (x-1)^2 + 2 >= 2 nên chọn A.",
                            "uncertain": False,
                            "evidence": [],
                            "optionVerdicts": ["correct", "incorrect", "incorrect", "incorrect"],
                        },
                        ensure_ascii=False,
                    ),
                    "model": self.model,
                }
            if purpose in {"scoped_patch", "M10_SCOPED_PATCH"}:
                q_block = json.loads(body["messages"][1]["content"])["questions"][0]["blockIds"]
                return {
                    "content": json.dumps(
                        {
                            "edits": [
                                {
                                    "op": "replace",
                                    "blockId": q_block["stem"],
                                    "content": "Tìm giá trị nhỏ nhất của y = (x - 1)^2 + 2 trên R.",
                                },
                                {
                                    "op": "replace",
                                    "blockId": q_block["options"],
                                    "content": ["2", "1", "3", "0"],
                                },
                                {"op": "replace", "blockId": q_block["answer"], "content": 0},
                                {
                                    "op": "replace",
                                    "blockId": q_block["explanation"],
                                    "content": "Vì (x-1)^2 >= 0 nên min y = 2.",
                                },
                            ],
                            "message": "Đã chỉnh diễn đạt từ Gemini fallback.",
                        },
                        ensure_ascii=False,
                    ),
                    "model": self.model,
                }
            if purpose in {"scoped_patch_blind", "M06_BLIND_SOLVE"}:
                return {
                    "content": json.dumps(
                        {
                            "reviews": [
                                {
                                    "ordinal": 0,
                                    "answer": 0,
                                    "uncertain": False,
                                    "optionVerdicts": [
                                        "correct",
                                        "incorrect",
                                        "incorrect",
                                        "incorrect",
                                    ],
                                }
                            ]
                        },
                        ensure_ascii=False,
                    ),
                    "model": self.model,
                }
            if purpose in {"scoped_patch_explanation", "M07_DISTRACTOR_CHECK"}:
                return {
                    "content": json.dumps({"reviews": [{"ordinal": 0, "agrees": True}]}),
                    "model": self.model,
                }
            return {
                "content": json.dumps({"ok": True}),
                "model": self.model,
            }

    for mod in (
        local_workspace,
        workspace_check,
        poc_scoped_patch,
        auto_create,
        workspace_agent,
    ):
        if hasattr(mod, "DeepSeekModel"):
            monkeypatch.setattr(mod, "DeepSeekModel", StrictFailingDeepSeek)
        if hasattr(mod, "GeminiModel"):
            monkeypatch.setattr(mod, "GeminiModel", FallbackGemini)

    try:
        app = create_app(tmp_path)
        with TestClient(app, headers=ORIGIN) as client:
            client.post(
                "/api/config",
                json={
                    "saveLocally": False,
                    "routes": {"generate": "deepseek", "check": "deepseek"},
                    "deepseek": {
                        "url": GATEWAY_URL,
                        "key": FAKE_DS_KEY,
                        "model": FLASH_ONLY_MODEL,
                        "reasonerModel": "",
                        "crossModel": "",
                        "backupModels": [],
                    },
                    "gemini": {
                        "key": FAKE_GEM_KEY,
                        "freeTierConfirmed": True,
                        "model": "gemini-4-hydrogen",
                    },
                    "fixedRouter": {"enabled": True},
                },
            ).raise_for_status()
            exam_id, q_id, exam = _seed_exam(client)
            fp = client.get("/api/config").json()["fingerprint"]
            headers = {**ORIGIN, "X-PoC-Config": fp}

            # A. Studio useAi=True falls back when DeepSeek 401 & opens CB 60s
            reset_shared_circuit_breaker()
            r_studio = client.post(
                f"/api/exams/{exam_id}/studio",
                headers=headers,
                json={
                    "kind": "study_guide",
                    "selectedSources": [{"id": "src-toan-10"}],
                    "sourceSendConsent": True,
                    "useAi": True,
                },
            )
            assert r_studio.status_code == 201, r_studio.text
            assert get_shared_circuit_breaker().is_open("deepseek_chat") is True
            assert FAKE_DS_KEY not in r_studio.text

            # B. Independent Check routes.check=="deepseek" keeps fallback when router enabled
            reset_shared_circuit_breaker()
            r_check = client.post(
                f"/api/exams/{exam_id}/questions/{q_id}/check",
                headers=headers,
                json={"baseRevision": 1, "questionVersion": 1, "consent": True, "sources": []},
            )
            assert r_check.status_code == 200, r_check.text
            ic = r_check.json()["independentCheck"]
            assert ic["modelFamily"] in {"gemini", "ollama"}
            assert get_shared_circuit_breaker().is_open("deepseek_chat") is True
            assert FAKE_DS_KEY not in r_check.text

            # C. Scoped Patch routes.generate=="deepseek" falls back via FixedTaskRouter
            reset_shared_circuit_breaker()
            r_patch = client.post(
                "/api/assistant/patch",
                headers=headers,
                json={
                    "exam": {"id": exam_id, "revision": 1},
                    "consent": True,
                    "request": "Diễn đạt lại rõ hơn.",
                    "scopes": [
                        {
                            "id": q_id,
                            "version": 1,
                            "field": "stem",
                            "blockId": exam["questions"][0]["blockIds"]["stem"],
                            "wholeField": True,
                        }
                    ],
                },
            )
            assert r_patch.status_code == 200, r_patch.text
            assert get_shared_circuit_breaker().is_open("deepseek_chat") is True
            assert FAKE_DS_KEY not in r_patch.text

            # D. Auto-create router only registers deepseek_chat -> flash & falls back
            reset_shared_circuit_breaker()

            async def check_auto():
                async with httpx.AsyncClient() as http_c:
                    router, has_live = auto_create._build_auto_router(
                        http_c,
                        RunLog(tmp_path / "auto-r"),
                        app.state.provider,
                        budget=ExtendedCallBudget(8, 120),
                    )
                    assert has_live and router is not None
                    assert "deepseek_reasoner" not in router.providers
                    assert "gateway_cross" not in router.providers
                    res = await router("generate_standard", {"messages": []})
                    assert res["providerFamily"] == "gemini_flash"
                    assert router.circuit_breaker.is_open("deepseek_chat") is True

            asyncio.run(check_auto())

        # E. Tuyệt đối chỉ gửi deepseek-v4.1-flash, KHÔNG gửi v4-pro/chat/reasoner/qwen3.8-max
        assert ds_models_seen
        assert set(ds_models_seen) == {FLASH_ONLY_MODEL}
    finally:
        reset_shared_circuit_breaker()


def test_chat_stream_deepseek_fallback_to_agy_and_ollama(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    reset_shared_circuit_breaker()
    fake_agy = tmp_path / "agy.exe"
    fake_agy.write_bytes(b"MZ")
    state = {"fail_agy": False}
    seen: list[str] = []

    class FailingDeepSeek:
        def __init__(self, _client, _key, _log, *, model, **_kwargs):
            self.model = model

        async def __call__(self, *_args):
            seen.append(f"deepseek:{self.model}")
            raise AIError("provider_timeout", "ConnectTimeout tới gateway.")

        async def stream_chat(self, *_args, **_kwargs):
            await self()
            yield {}

    class StubAgy:
        def __init__(self, _log, *, custom_path="", **_kwargs):
            assert custom_path == str(fake_agy)

        async def __call__(self, *_args):
            seen.append("agy")
            if state["fail_agy"]:
                raise AIError("provider_unavailable", "AGY bận.")
            return {"content": json.dumps({"message": "Fallback từ AGY CLI."}), "model": "agy-cli"}

    class StubOllama:
        def __init__(self, _client, model, _log, **_kwargs):
            self.model = model

        async def __call__(self, *_args):
            seen.append(f"ollama:{self.model}")
            return {
                "content": json.dumps({"message": "Fallback từ Ollama cục bộ."}),
                "model": self.model,
            }

    monkeypatch.setattr(local_workspace, "DeepSeekModel", FailingDeepSeek)
    monkeypatch.setattr(local_workspace, "AgyCliModel", StubAgy)
    monkeypatch.setattr(local_workspace, "LocalModel", StubOllama)

    try:
        app = create_app(tmp_path)
        with TestClient(app, headers=ORIGIN) as client:
            client.post(
                "/api/config",
                json={
                    "saveLocally": False,
                    "routes": {"generate": "deepseek", "check": "deepseek"},
                    "deepseek": {
                        "url": GATEWAY_URL,
                        "key": FAKE_DS_KEY,
                        "model": FLASH_ONLY_MODEL,
                    },
                    "ollama": {"model": "qwen3:8b"},
                    "fixedRouter": {"enabled": True, "agyCustomPath": str(fake_agy)},
                },
            ).raise_for_status()

            # 1) DeepSeek timeout -> fallback AGY
            r_agy = client.post(
                "/api/assistant/chat/stream",
                json={"text": "Hỏi với AGY dự phòng", "consent": True},
            )
            assert r_agy.status_code == 200, r_agy.text
            done1 = [d for ev, d in _parse_sse_events(r_agy.text) if ev == "done"][-1]
            assert done1["providerUsed"] == "agy"
            assert done1["fallbackFrom"] == "deepseek_chat"
            assert seen == [f"deepseek:{FLASH_ONLY_MODEL}", "agy"]

            # 2) AGY lỗi + DeepSeek đang CB 60s -> fallback Ollama ngay lập tức
            seen.clear()
            state["fail_agy"] = True
            r_ollama = client.post(
                "/api/assistant/chat/stream",
                json={"text": "Hỏi với Ollama dự phòng", "consent": True},
            )
            assert r_ollama.status_code == 200, r_ollama.text
            done2 = [d for ev, d in _parse_sse_events(r_ollama.text) if ev == "done"][-1]
            assert done2["providerUsed"] == "ollama"
            assert seen == ["agy", "ollama:qwen3:8b"]
    finally:
        reset_shared_circuit_breaker()


def test_workspace_agent_deepseek_flash_fallback_opens_cb_60s(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    from mach_backend.matrix_agent import ExamSlot, GenerateJob

    reset_shared_circuit_breaker()
    ds_models_seen: list[str] = []

    class FailingDeepSeek:
        def __init__(self, _client, _key, _log, *, model, **_kwargs):
            ds_models_seen.append(model)
            self.model = model

        async def __call__(self, *_args):
            raise AIError("provider_auth", f"HTTP 401 {FAKE_DS_KEY}", http_status=401)

    class FallbackGemini:
        def __init__(self, _client, _key, _log, *, model, **_kwargs):
            self.model = model

        async def __call__(self, purpose: str, body: dict[str, Any]):
            if purpose == "agent":
                if len(body["messages"]) == 2:
                    return {
                        "model": self.model,
                        "tool_calls": [
                            {
                                "function": {
                                    "name": "check_exam",
                                    "arguments": {
                                        "questions": [
                                            {
                                                "stem": "Tìm hệ số góc của y = 2x + 1.",
                                                "options": ["2", "1", "-2", "0"],
                                                "answer": 0,
                                                "explanation": "Hệ số góc a = 2.",
                                                "solutionSteps": [
                                                    "Xác định dữ kiện và yêu cầu trong đề bài mẫu.",
                                                    "Đối chiếu dữ kiện, tính toán và kết luận.",
                                                ],
                                                "evidenceIds": [],
                                            }
                                        ]
                                    },
                                }
                            }
                        ],
                    }
                return {
                    "model": self.model,
                    "tool_calls": [{"function": {"name": "finish_exam", "arguments": {}}}],
                }
            if purpose == "explanation_check":
                return {
                    "model": self.model,
                    "content": json.dumps(
                        {"reviews": [{"ordinal": 0, "consistent": True, "reason": "Khớp."}]}
                    ),
                }
            return {
                "model": self.model,
                "content": json.dumps(
                    {
                        "reviews": [
                            {
                                "ordinal": 0,
                                "answer": 0,
                                "observedLevel": "Nhận biết",
                                "supported": True,
                                "topicMatches": True,
                                "uncertain": False,
                                "optionVerdicts": [
                                    "correct",
                                    "incorrect",
                                    "incorrect",
                                    "incorrect",
                                ],
                                "duplicateWith": [],
                                "duplicateUncertain": False,
                                "reason": "Hệ số góc là 2.",
                                "solution": "y = 2x + 1 có a = 2.",
                            }
                        ]
                    },
                    ensure_ascii=False,
                ),
            }

    monkeypatch.setattr(workspace_agent, "DeepSeekModel", FailingDeepSeek)
    monkeypatch.setattr(workspace_agent, "GeminiModel", FallbackGemini)

    try:
        app = create_app(tmp_path)
        with TestClient(app, headers=ORIGIN) as client:
            client.post(
                "/api/config",
                json={
                    "saveLocally": False,
                    "routes": {"generate": "deepseek", "check": "deepseek"},
                    "deepseek": {
                        "url": GATEWAY_URL,
                        "key": FAKE_DS_KEY,
                        "model": FLASH_ONLY_MODEL,
                        "reasonerModel": "",
                        "crossModel": "",
                        "backupModels": [],
                    },
                    "gemini": {
                        "key": FAKE_GEM_KEY,
                        "freeTierConfirmed": True,
                        "model": "gemini-4-hydrogen",
                    },
                    "fixedRouter": {"enabled": True},
                },
            ).raise_for_status()
            exam_id, _, _ = _seed_exam(client)
            job = GenerateJob(
                jobId=uuid4(),
                ownerId="local",
                examId=UUID(exam_id),
                baseRevision=1,
                subject="Toán",
                grade="10",
                slots=(ExamSlot(type="mcq", topic="Hàm số", level=0, points=10.0),),
                sources=(),
                requireEvidence=False,
            )
            plan_payload = {
                "subject": job.subject,
                "grade": job.grade,
                "slots": [s.model_dump(mode="json") for s in job.slots],
            }
            app.state.store.put(f"matrix:{exam_id}", plan_payload)
            app.state.store.put(f"matrix-source:{exam_id}", [])
            app.state.store.put(f"matrix-source-name:{exam_id}", "")
            raw_res = asyncio.run(app.state.provider(job))
            res = json.loads(raw_res) if isinstance(raw_res, str) else raw_res
            assert len(res["questions"]) == 1, res
            assert ds_models_seen == [FLASH_ONLY_MODEL]
            assert get_shared_circuit_breaker().is_open("deepseek_chat") is True
    finally:
        reset_shared_circuit_breaker()


def _make_minimal_docx(inner_body_xml: str) -> bytes:
    doc_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        f"<w:body>{inner_body_xml}</w:body></w:document>"
    ).encode()
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("word/document.xml", doc_xml)
    return buf.getvalue()


def test_reverse_matrix_warning_uses_vietnamese_comma_decimal():
    exam = {
        "questions": [
            {"id": "q1", "type": "mcq", "topic": "Hàm số", "level": 0, "points": 1.0},
            {"id": "q2", "type": "mcq", "topic": "Đạo hàm", "level": 1, "points": 1.0},
        ]
    }
    res = reverse_matrix(exam)
    warnings_text = "\n".join(res["warnings"])
    assert "Tổng điểm hiện tại là 2,00/10,00 điểm (cần kiểm tra lại)." in warnings_text
    assert "2.00/" not in warnings_text


def test_read_matrix_rejects_plain_docx_and_txt_prose_without_ai(tmp_path: Path):
    ai_calls = 0

    async def forbidden_ai(*_args, **_kwargs):
        nonlocal ai_calls
        ai_calls += 1
        raise AssertionError("Không được gọi AI đối với văn bản thường không có bảng ma trận")

    def data_url(mime: str, raw: bytes) -> str:
        return f"data:{mime};base64,{base64.b64encode(raw).decode('ascii')}"

    plain_docx = _make_minimal_docx(
        "<w:p><w:r><w:t>Thông báo họp hội đồng chuyên môn lúc 14h ngày 05/12.</w:t></w:r></w:p>"
        "<w:p><w:r><w:t>Đề nghị quý thầy cô có mặt đầy đủ.</w:t></w:r></w:p>"
    )
    plain_txt = (
        "Thông báo họp chiều thứ 5, tại phòng hội đồng.\nMời giáo viên bộ môn mang theo giáo án."
    ).encode()

    docx_mime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    for name, mime, raw in (
        ("thong-bao-hop.docx", docx_mime, plain_docx),
        ("thong-bao-hop.txt", "text/plain", plain_txt),
    ):
        for consent in (False, True):
            with pytest.raises(AIError) as exc:
                asyncio.run(
                    read_matrix(
                        {"name": name, "data": data_url(mime, raw), "consent": consent},
                        forbidden_ai,
                    )
                )
            assert exc.value.code == "invalid_matrix"
            assert exc.value.http_status == 400
            assert "Không tìm thấy bảng ma trận trong tệp này" in str(exc.value)

    # Qua HTTP /api/ai/matrix trả đúng HTTP 400 (không 409, không gọi AI)
    app = create_app(tmp_path)
    with TestClient(app, headers=ORIGIN) as client:
        r_http = client.post(
            "/api/ai/matrix",
            json={"name": "thong-bao-hop.docx", "data": data_url(docx_mime, plain_docx)},
        )
        assert r_http.status_code == 400, r_http.text
        assert r_http.json()["code"] == "invalid_matrix"

    # DOCX có chứa <w:tbl> nhưng parser cục bộ chưa đọc hết vẫn giữ matrix_ai_consent
    complex_tbl_docx = _make_minimal_docx(
        "<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Mục lục không rõ</w:t></w:r></w:p></w:tc></w:tr></w:tbl>"
    )
    with pytest.raises(AIError) as tbl_exc:
        asyncio.run(
            read_matrix(
                {
                    "name": "bang-la.docx",
                    "data": data_url(docx_mime, complex_tbl_docx),
                    "consent": False,
                },
                forbidden_ai,
            )
        )
    assert tbl_exc.value.code == "matrix_ai_consent"

    # Văn bản DOCX không <w:tbl> nhưng có từ khóa ma trận/đặc tả giữ nguyên luồng cũ (consent)
    keyword_docx = _make_minimal_docx(
        "<w:p><w:r><w:t>Ma trận đề kiểm tra giữa kỳ môn Toán.</w:t></w:r></w:p>"
    )
    with pytest.raises(AIError) as kw_exc:
        asyncio.run(
            read_matrix(
                {"name": "ghi-chu-ma-tran.docx", "data": data_url(docx_mime, keyword_docx)},
                forbidden_ai,
            )
        )
    assert kw_exc.value.code == "matrix_ai_consent"
    assert ai_calls == 0
