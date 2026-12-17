"""Kênh lỗi không bị gọi lặp vô ích khi đang soạn các lô ma trận."""

import asyncio

import pytest

from mach_backend.ai_contract import AIError
from mach_backend.ai_router import M04_GEN_STANDARD, CircuitBreaker, FixedTaskRouter


def test_unsupported_model_stays_excluded_until_configuration_reset(monkeypatch):
    now = [100.0]
    monkeypatch.setattr("mach_backend.ai_router.time.monotonic", lambda: now[0])
    cb = CircuitBreaker()
    calls = []

    async def broken(*_):
        calls.append("broken")
        raise AIError("unsupported_model", "Fixture model missing")

    async def healthy(*_):
        calls.append("healthy")
        return {"content": "{}"}

    async def run():
        router = FixedTaskRouter({"agy": broken, "deepseek_chat": healthy}, circuit_breaker=cb)
        for _ in range(3):
            result = await router(M04_GEN_STANDARD, {})
            assert result["providerFamily"] == "deepseek_chat"
            now[0] += 1000
        assert calls == ["broken", "healthy", "healthy", "healthy"]
        assert cb.snapshot()["agy"]["requiresConfigChange"]

    asyncio.run(run())


def test_unavailable_channel_is_skipped_immediately(monkeypatch):
    now = [100.0]
    monkeypatch.setattr("mach_backend.ai_router.time.monotonic", lambda: now[0])
    cb = CircuitBreaker()
    cb.record_failure("agy", reason="provider_unavailable")
    assert cb.is_open("agy")
    now[0] += 61
    assert cb.acquire("agy")


def test_failed_probes_back_off_and_success_restores_initial_delay(monkeypatch):
    now = [100.0]
    monkeypatch.setattr("mach_backend.ai_router.time.monotonic", lambda: now[0])
    cb = CircuitBreaker()
    for delay in (60, 120, 240, 480, 900, 900):
        cb.record_failure("agy", reason="provider_timeout")
        assert cb.snapshot()["agy"]["cooldownRemainingSeconds"] == delay
        now[0] += delay - 1
        assert not cb.acquire("agy")
        now[0] += 2
        assert cb.acquire("agy")
    cb.record_success("agy")
    cb.record_failure("agy", reason="provider_timeout")
    assert cb.snapshot()["agy"]["cooldownRemainingSeconds"] == 60


@pytest.mark.parametrize(
    "error_code",
    [
        "unsupported_model",
        "provider_auth",
        "provider_timeout",
        "provider_unavailable",
        "rate_limited",
    ],
)
def test_failed_model_skips_aliases_but_keeps_other_models(error_code):
    calls = []

    async def broken(*_):
        calls.append("broken")
        raise AIError(error_code, "Fixture unavailable model")

    async def alias(*_):
        calls.append("alias")
        raise AssertionError("Same failed model must not be called under another tier")

    async def healthy(*_):
        calls.append("healthy")
        return {"content": "{}"}

    async def run():
        cb = CircuitBreaker()
        router = FixedTaskRouter(
            {"agy_orchestrator": broken, "agy_fast": alias, "deepseek_chat": healthy},
            circuit_breaker=cb,
            provider_models={
                "agy_orchestrator": "missing-model",
                "agy_fast": "missing-model",
                "deepseek_chat": "other-model",
            },
        )
        result = await router(
            M04_GEN_STANDARD, {}, provider_order=("agy_orchestrator", "agy_fast", "deepseek_chat")
        )
        assert result["providerFamily"] == "deepseek_chat"
        assert calls == ["broken", "healthy"]
        assert cb.is_open("agy_fast")
        # Saving a corrected configuration creates a fresh breaker.
        assert not CircuitBreaker().is_open("agy_fast")

    asyncio.run(run())
