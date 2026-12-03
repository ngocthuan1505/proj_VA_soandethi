"""Kiểm cache bằng model giả; không gửi tài liệu hoặc token ra dịch vụ."""

import asyncio
from types import SimpleNamespace

from mach_backend.ai_cache import AIResponseCache
from mach_backend.ai_contract import AIError
from mach_backend.ai_router import FixedTaskRouter


def test_cache_expiry_limits_and_copy():
    now = [0]
    cache = AIResponseCache(ttl=10, max_entries=1, clock=lambda: now[0])
    value = {"content": '{"answer":1}'}
    cache.put("one", value)
    cache.get("one")["content"] = "changed"
    assert cache.get("one") == value
    cache.put("two", value)
    assert cache.get("one") is None
    now[0] = 11
    assert cache.get("two") is None
    cache.put("bad", {"content": "invalid json"})
    assert cache.get("bad") is None
    cache.put("error", {"content": "{}", "error": "failure"})
    assert cache.get("error") is None
    tiny = AIResponseCache(max_bytes=1)
    tiny.put("large", value)
    assert tiny.size == 0


def test_router_reuses_only_same_owner_configuration_and_input():
    async def run():
        calls = []

        async def model(purpose, body):
            calls.append(body)
            return {"content": '{"answer":1}', "model": "fixture"}

        first = SimpleNamespace(connection_stamp="config1")
        second = SimpleNamespace(connection_stamp="config1")

        def router(owner):
            return FixedTaskRouter({"deepseek_chat": model}, cache_owner=owner)

        body = {"messages": [{"role": "user", "content": "Câu hỏi và nguồn A"}]}
        assert not (await router(first)("M04_GEN_STANDARD", body)).get("cacheHit")
        assert (await router(first)("M04_GEN_STANDARD", body))["cacheHit"]
        assert len(calls) == 1
        await router(second)("M04_GEN_STANDARD", body)
        await router(first)("M04_GEN_STANDARD", {**body, "source": "Nguồn B"})
        first.connection_stamp = "config2"
        await router(first)("M04_GEN_STANDARD", body)
        await router(first)("M04_GEN_STANDARD", {**body, "forceFresh": True})
        assert len(calls) == 5
        assert "forceFresh" not in calls[-1]
        # Trò chuyện luôn chạy mới.
        await router(first)("M11_FLEXIBLE_CHAT", body)
        await router(first)("M11_FLEXIBLE_CHAT", body)
        assert len(calls) == 7

    asyncio.run(run())


def test_failed_provider_not_cached():
    async def run():
        calls = []

        async def model(purpose, body):
            calls.append(1)
            raise AIError("invalid_input", "fixture")

        owner = SimpleNamespace(connection_stamp="config")
        for _ in range(2):
            try:
                await FixedTaskRouter({"deepseek_chat": model}, cache_owner=owner)(
                    "M04_GEN_STANDARD", {}
                )
            except AIError:
                pass
        assert len(calls) == 2

    asyncio.run(run())
