"""Hồi quy phản hồi API lỗi, cache lời giải và thời gian tạm nghỉ; chỉ dùng fixture."""

import asyncio
import json
from copy import deepcopy
from types import SimpleNamespace
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient

from mach_backend.ai_contract import AIError
from mach_backend.ai_router import M10_SCOPED_PATCH, CircuitBreaker, FixedTaskRouter
from mach_backend.gemini_model import GeminiModel
from mach_backend.local_workspace import create_app
from mach_backend.poc_matrix import RunLog


@pytest.mark.parametrize(
    "raw",
    [
        b'{"choices":null}',
        b"[]",
        b"not-json",
        b'{"choices":[null]}',
        b'{"choices":[{"finish_reason":"tool_calls","message":{"role":"assistant",'
        b'"tool_calls":[{"id":"call-1","function":null}]}}]}',
    ],
)
def test_malformed_http_success_uses_backup(tmp_path, raw):
    async def run():
        calls = []

        async def backup(_purpose, _body):
            calls.append("backup")
            return {"content": '{"ok":true}'}

        async with httpx.AsyncClient(
            transport=httpx.MockTransport(lambda _request: httpx.Response(200, content=raw))
        ) as client:
            model = GeminiModel(
                client,
                "fake-key",
                RunLog(tmp_path / "logs"),
                model="gemini-2.5-flash",
                auto_fallback=False,
            )
            router = FixedTaskRouter({"gemini_flash": model, "agy": backup})
            result = await router(
                M10_SCOPED_PATCH, {"messages": []}, provider_order=("gemini_flash", "agy")
            )
        assert result["providerFamily"] == "agy"
        assert result["attemptedProviders"] == ["gemini_flash", "agy"]
        assert calls == ["backup"]

    asyncio.run(run())


@pytest.mark.parametrize(
    "bad",
    [
        {"explanation": "Tổng là 5.", "solutionSteps": ["Lặp.", "Lặp."]},
        {"explanation": "Tổng là 5.", "solutionSteps": ["Công thức $x=1", "Kết luận."]},
        {"explanation": "Thiếu các bước."},
    ],
)
def test_solution_retry_replaces_invalid_result_then_reuses_valid_cache(tmp_path, monkeypatch, bad):
    app = create_app(tmp_path)
    question = {
        "id": str(uuid4()),
        "v": 1,
        "type": "mcq",
        "stem": "Tính $2+3$.",
        "options": ["5", "6", "7", "8"],
        "answer": 0,
    }
    exam = {"id": str(uuid4()), "revision": 1, "questions": [question]}
    state = {"current": exam["id"], "exams": [exam]}
    app.state.store.put("state", deepcopy(state))
    calls = []

    async def model(_purpose, _payload):
        calls.append(1)
        content = (
            bad
            if len(calls) == 1
            else {
                "explanation": "Tổng bằng 5.",
                "solutionSteps": ["Cộng hai số $2+3$.", "Được 5, chọn A."],
            }
        )
        return {"content": json.dumps(content)}

    router = FixedTaskRouter({"agy": model}, cache_owner=app.state.provider)
    monkeypatch.setattr(
        "mach_backend.solution_generation._build_default_patch_router",
        lambda *_args, **_kwargs: router,
    )
    with TestClient(app, headers={"Origin": "http://testserver"}) as client:
        client.headers["X-PoC-Config"] = client.get("/api/config").json()["fingerprint"]
        body = {
            "examId": exam["id"],
            "baseRevision": 1,
            "questionId": question["id"],
            "questionVersion": 1,
            "consent": True,
        }
        assert client.post("/api/assistant/solution", json=body).status_code != 200
        second = client.post("/api/assistant/solution", json=body)
        third = client.post("/api/assistant/solution", json=body)
        assert second.status_code == third.status_code == 200
        assert len(calls) == 2
        assert second.json()["proposal"] == third.json()["proposal"]
        assert app.state.store.get("state")["value"] == state


def test_invalid_legacy_cache_is_discarded_and_backup_is_validated():
    async def run():
        calls = []

        async def first(_purpose, _body):
            calls.append("first")
            return {"content": '{"ok":false}'}

        async def backup(_purpose, _body):
            calls.append("backup")
            return {"content": '{"ok":true}'}

        router = FixedTaskRouter(
            {"agy": first, "gemini_flash": backup},
            cache_owner=SimpleNamespace(connection_stamp="fixture"),
        )
        kwargs = {"provider_order": ("agy", "gemini_flash")}
        await router(M10_SCOPED_PATCH, {}, **kwargs)

        def validate(result):
            if not json.loads(result["content"])["ok"]:
                raise AIError("invalid_result", "Fixture không hợp lệ.")

        reply = await router(M10_SCOPED_PATCH, {}, validate_result=validate, **kwargs)
        assert calls == ["first", "first", "backup"]
        assert reply["providerFamily"] == "gemini_flash"
        assert (await router(M10_SCOPED_PATCH, {}, validate_result=validate, **kwargs))["cacheHit"]

    asyncio.run(run())


def test_all_channels_in_cooldown_are_not_retried(monkeypatch):
    now = [100.0]
    monkeypatch.setattr("mach_backend.ai_router.time.monotonic", lambda: now[0])

    async def run():
        count = 0

        async def model(_p, _b):
            nonlocal count
            count += 1
            raise AIError("provider_timeout", "Fixture timeout.")

        cb = CircuitBreaker()
        router = FixedTaskRouter({"agy": model}, circuit_breaker=cb)
        for _ in range(2):
            with pytest.raises(AIError):
                await router(M10_SCOPED_PATCH, {})
        assert count == 1
        now[0] += 61
        with pytest.raises(AIError):
            await router(M10_SCOPED_PATCH, {})
        assert count == 2

    asyncio.run(run())


def test_only_one_recovery_probe_and_cancellation_releases_it(monkeypatch):
    now = [100.0]
    monkeypatch.setattr("mach_backend.ai_router.time.monotonic", lambda: now[0])

    async def run():
        cb = CircuitBreaker()
        cb.record_failure("agy", reason="provider_timeout")
        now[0] += 61
        # Reading admin status must preserve the pending probe state.
        cb.snapshot()
        started, release = asyncio.Event(), asyncio.Event()
        calls = []

        async def model(_p, _b):
            calls.append(1)
            started.set()
            await release.wait()
            return {"content": "{}"}

        router = FixedTaskRouter({"agy": model}, circuit_breaker=cb)
        task = asyncio.create_task(router(M10_SCOPED_PATCH, {}))
        await started.wait()
        with pytest.raises(AIError):
            await router(M10_SCOPED_PATCH, {})
        assert len(calls) == 1
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
        release.set()
        assert (await router(M10_SCOPED_PATCH, {}))["providerFamily"] == "agy"
        assert not cb.is_open("agy")

    asyncio.run(run())


def test_auth_failure_waits_for_connection_reset(monkeypatch):
    now = [100.0]
    monkeypatch.setattr("mach_backend.ai_router.time.monotonic", lambda: now[0])
    cb = CircuitBreaker()
    cb.record_failure("agy", reason="provider_auth")
    now[0] += 10000
    assert cb.is_open("agy")
    assert not cb.acquire("agy")
    assert cb.snapshot()["agy"]["requiresConfigChange"]
