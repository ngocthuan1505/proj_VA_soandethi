import asyncio

import pytest

from mach_backend.ai_contract import AIError
from mach_backend.ai_router import FixedTaskRouter, call_time_limit


@pytest.mark.parametrize("seconds", [120, 300, 1200, 3600])
def test_generation_leaves_time_for_checks_in_every_mode(seconds):
    allotted = call_time_limit("M04_GEN_STANDARD", seconds, has_fallback=True)
    assert 0 < allotted < seconds
    assert allotted <= 120
    assert seconds - allotted >= min(60, seconds * 0.25)


def test_budget_depends_on_work_and_not_number_of_backups():
    assert call_time_limit("M05_GEN_HARD", 300, has_fallback=True) == 180
    assert call_time_limit("M08_DUPLICATE_SCOPE_CHECK", 300, has_fallback=True) == 60
    assert call_time_limit("M06_BLIND_SOLVE", 8, has_fallback=False) == 8
    with pytest.raises(AIError) as error:
        call_time_limit("M04_GEN_STANDARD", 0, has_fallback=False)
    assert error.value.code == "timeout"


def test_auth_failure_falls_back_and_recomputes_remaining_budget():
    calls, events = [], []

    class Log:
        def emit(self, event, **fields):
            events.append((event, fields))

    async def first(*_):
        calls.append("first")
        raise AIError("provider_auth", "Khóa thử không hợp lệ.", http_status=401)

    async def second(*_):
        calls.append("second")
        return {"content": "{}"}

    remaining = iter([120.0, 90.0])
    router = FixedTaskRouter({"first": first, "second": second}, Log())
    result = asyncio.run(
        router(
            "agent", {}, provider_order=("first", "second"), remaining_time=lambda: next(remaining)
        )
    )
    assert calls == ["first", "second"]
    assert result["providerFamily"] == "second"
    budgets = [
        fields["timeoutSeconds"] for event, fields in events if event == "router_attempt_budget"
    ]
    assert budgets == [90.0, 67.5]


def test_slow_provider_is_cancelled_before_fallback():
    cancelled = []

    async def slow(*_):
        try:
            await asyncio.Event().wait()
        finally:
            cancelled.append(True)

    async def backup(*_):
        assert cancelled == [True]
        return {"content": "{}"}

    remaining = iter([0.01, 0.1])
    result = asyncio.run(
        FixedTaskRouter({"slow": slow, "backup": backup})(
            "agent",
            {},
            provider_order=("slow", "backup"),
            remaining_time=lambda: next(remaining),
        )
    )
    assert result["providerFamily"] == "backup"
