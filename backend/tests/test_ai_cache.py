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


def test_concurrent_same_input_calls_model_once_and_copies_results():
    async def run():
        calls = []
        owner = SimpleNamespace(connection_stamp="config")

        async def model(purpose, body):
            calls.append(body)
            await asyncio.sleep(0.01)
            return {"content": '{"answer":1}', "usage": {"tokens": 100}}

        results = await asyncio.gather(
            *[
                FixedTaskRouter({"deepseek_chat": model}, cache_owner=owner)("M06_BLIND_SOLVE", {})
                for _ in range(8)
            ]
        )
        assert len(calls) == 1
        assert sum(bool(row.get("cacheHit")) for row in results) == 7
        assert sum("usage" in row for row in results) == 1
        results[0]["content"] = "changed"
        assert results[1]["content"] == '{"answer":1}'
        assert not owner._response_cache.inflight

    asyncio.run(run())


def test_fresh_chat_and_different_owners_do_not_coalesce():
    async def run():
        calls = []

        async def model(purpose, body):
            calls.append(1)
            await asyncio.sleep(0)
            return {"content": "{}"}

        first = SimpleNamespace(connection_stamp="config")
        second = SimpleNamespace(connection_stamp="config")
        a = FixedTaskRouter({"deepseek_chat": model}, cache_owner=first)
        b = FixedTaskRouter({"deepseek_chat": model}, cache_owner=second)
        await asyncio.gather(a("M04_GEN_STANDARD", {}), b("M04_GEN_STANDARD", {}))
        await asyncio.gather(*[a("M04_GEN_STANDARD", {"forceFresh": True}) for _ in range(3)])
        await asyncio.gather(*[a("M11_FLEXIBLE_CHAT", {}) for _ in range(3)])
        assert len(calls) == 8

    asyncio.run(run())


def test_cancel_waiter_and_short_deadline_leave_original_call_running():
    async def run():
        started, release = asyncio.Event(), asyncio.Event()
        calls = []
        owner = SimpleNamespace(connection_stamp="config")

        async def model(purpose, body):
            calls.append(1)
            started.set()
            await release.wait()
            return {"content": "{}"}

        router = FixedTaskRouter({"deepseek_chat": model}, cache_owner=owner)
        leader = asyncio.create_task(router("M04_GEN_STANDARD", {}))
        await started.wait()
        cancelled = asyncio.create_task(router("M04_GEN_STANDARD", {}))
        await asyncio.sleep(0)
        cancelled.cancel()
        import pytest

        with pytest.raises(asyncio.CancelledError):
            await cancelled
        with pytest.raises(AIError) as error:
            await router("M04_GEN_STANDARD", {}, remaining_time=lambda: 0.01)
        assert error.value.code == "timeout"
        assert not leader.done()
        release.set()
        await leader
        assert len(calls) == 1
        assert not owner._response_cache.inflight

    asyncio.run(run())


def test_concurrent_error_is_shared_but_later_request_can_retry():
    async def run():
        calls = []
        owner = SimpleNamespace(connection_stamp="config")

        async def model(purpose, body):
            calls.append(1)
            await asyncio.sleep(0.01)
            raise AIError("invalid_input", "fixture")

        router = FixedTaskRouter({"deepseek_chat": model}, cache_owner=owner)
        outcomes = await asyncio.gather(
            *[router("M04_GEN_STANDARD", {}) for _ in range(5)], return_exceptions=True
        )
        assert all(isinstance(row, AIError) for row in outcomes)
        assert len(calls) == 1
        assert not owner._response_cache.inflight
        import pytest

        with pytest.raises(AIError):
            await router("M04_GEN_STANDARD", {})
        assert len(calls) == 2

    asyncio.run(run())


def test_cancelled_leader_releases_slot_for_waiting_request():
    async def run():
        started = asyncio.Event()
        owner = SimpleNamespace(connection_stamp="config")
        calls = []

        async def model(purpose, body):
            calls.append(1)
            started.set()
            if len(calls) == 1:
                await asyncio.Event().wait()
            return {"content": "{}"}

        router = FixedTaskRouter({"deepseek_chat": model}, cache_owner=owner)
        leader = asyncio.create_task(router("M04_GEN_STANDARD", {}))
        await started.wait()
        follower = asyncio.create_task(router("M04_GEN_STANDARD", {}))
        await asyncio.sleep(0)
        leader.cancel()
        import pytest

        with pytest.raises(asyncio.CancelledError):
            await leader
        assert (await follower)["content"] == "{}"
        assert len(calls) == 2
        assert not owner._response_cache.inflight

    asyncio.run(run())


def test_leader_deadline_does_not_poison_follower_budget():
    async def run():
        started = asyncio.Event()
        owner = SimpleNamespace(connection_stamp="config")
        calls = []

        async def model(purpose, body):
            calls.append(1)
            started.set()
            if len(calls) == 1:
                await asyncio.Event().wait()
            return {"content": "{}"}

        router = FixedTaskRouter({"deepseek_chat": model}, cache_owner=owner)
        leader = asyncio.create_task(router("M06_BLIND_SOLVE", {}, remaining_time=lambda: 0.01))
        await started.wait()
        follower = asyncio.create_task(router("M06_BLIND_SOLVE", {}, remaining_time=lambda: 1))
        outcomes = await asyncio.gather(leader, follower, return_exceptions=True)
        assert isinstance(outcomes[0], AIError) and outcomes[0].code == "provider_timeout"
        assert outcomes[1]["content"] == "{}"
        assert len(calls) == 2 and not owner._response_cache.inflight

    asyncio.run(run())


def test_disabled_cache_does_not_serialize_requests():
    async def run():
        owner = SimpleNamespace(connection_stamp="config")
        active, maximum = 0, 0

        async def model(purpose, body):
            nonlocal active, maximum
            active += 1
            maximum = max(maximum, active)
            await asyncio.sleep(0.01)
            active -= 1
            return {"content": "{}"}

        router = FixedTaskRouter({"deepseek_chat": model}, cache_owner=owner)
        router.response_cache.max_entries = 0
        await asyncio.gather(*[router("M06_BLIND_SOLVE", {}) for _ in range(3)])
        assert maximum == 3 and not owner._response_cache.inflight

    asyncio.run(run())


def test_clear_cache_starts_a_fresh_request_without_cancelling_existing_work():
    async def run():
        first_started, second_started, release = asyncio.Event(), asyncio.Event(), asyncio.Event()
        calls = []
        owner = SimpleNamespace(connection_stamp="config")

        async def model(purpose, body):
            calls.append(1)
            (first_started if len(calls) == 1 else second_started).set()
            await release.wait()
            return {"content": "{}"}

        router = FixedTaskRouter({"deepseek_chat": model}, cache_owner=owner)
        first = asyncio.create_task(router("M06_BLIND_SOLVE", {}))
        await first_started.wait()
        router.response_cache.clear()
        second = asyncio.create_task(router("M06_BLIND_SOLVE", {}))
        try:
            await asyncio.wait_for(second_started.wait(), 1)
            assert not first.done() and len(calls) == 2
        finally:
            release.set()
            await asyncio.gather(first, second)
        assert not owner._response_cache.inflight

    asyncio.run(run())


def test_time_and_fast_chat_policies_do_not_share_inflight_result():
    async def run():
        calls = []
        owner = SimpleNamespace(connection_stamp="config")

        async def model(purpose, body):
            calls.append(1)
            await asyncio.sleep(0.01)
            return {"content": "{}"}

        router = FixedTaskRouter({"deepseek_chat": model}, cache_owner=owner)
        await asyncio.gather(
            router("M04_GEN_STANDARD", {}, time_preset="fast"),
            router("M04_GEN_STANDARD", {}, time_preset="deep"),
            router("M04_GEN_STANDARD", {}, time_preset="deep", fast_chat=True),
        )
        assert len(calls) == 3
        assert (await router("M04_GEN_STANDARD", {}, time_preset="deep"))["cacheHit"]

    asyncio.run(run())
