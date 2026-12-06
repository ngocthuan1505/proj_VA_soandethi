import asyncio
import json

import pytest

from mach_backend.agy_chat_stream import partial_chat_message, stream_agy_chat


@pytest.mark.parametrize(
    "raw,expected",
    [
        ('{"message":"Xin chào', "Xin chào"),
        ('{"message":"A\\nB\\', "A\nB"),
        ('{"message":"A\\u011', "A"),
        ('{"message":"A\\u0111', "Ađ"),
        ('{"private":{"message":"Không phát"},"message":"Đúng', "Đúng"),
        ('{"private":"Không phát', ""),
        ('```json\n{"message":"Công thức $x^2$"}', "Công thức $x^2$"),
        ('{"message":"\\ud83d', ""),
        ('{"message":"\\ud83d\\ude00', "😀"),
        ('{"message":"{\\"message\\":', ""),
    ],
)
def test_partial_public_message(raw, expected):
    assert partial_chat_message(raw) == expected


def test_deltas_arrive_before_provider_finishes_and_preserve_actions():
    async def scenario():
        release = asyncio.Event()
        result = {"content": json.dumps({"message": "Xin chào", "suggestedActions": []})}

        async def call(purpose, body, *, stream, on_delta):
            assert purpose == "chat" and stream is True
            await on_delta('{"private":"Không phát","message":"Xin')
            await release.wait()
            await on_delta(' chào","suggestedActions":[]}')
            return result

        iterator = stream_agy_chat(call, {}, lambda text: text)
        first = await asyncio.wait_for(anext(iterator), timeout=1)
        assert first == {"type": "delta", "text": "Xin"}
        release.set()
        remaining = [event async for event in iterator]
        assert remaining[0] == {"type": "delta", "text": " chào"}
        assert remaining[-1]["response"] == result

    asyncio.run(scenario())


def test_cancelling_stream_stops_provider_task():
    async def scenario():
        cancelled = asyncio.Event()

        async def call(*args, on_delta, **kwargs):
            try:
                await on_delta('{"message":"Đang trả lời')
                await asyncio.Event().wait()
            finally:
                cancelled.set()

        iterator = stream_agy_chat(call, {}, lambda text: text)
        assert (await anext(iterator))["type"] == "delta"
        await iterator.aclose()
        assert cancelled.is_set()

    asyncio.run(scenario())


def test_provider_error_is_propagated_for_fallback():
    async def scenario():
        async def call(*args, **kwargs):
            raise ValueError("provider failed")

        with pytest.raises(ValueError, match="provider failed"):
            _ = [event async for event in stream_agy_chat(call, {}, str)]

    asyncio.run(scenario())


def test_agy_http_stream_emits_public_message_and_retains_final_metadata(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient

    from mach_backend import local_workspace

    calls = []

    class FakeAgy:
        def __init__(self, *args, **kwargs):
            pass

        async def __call__(self, purpose, body, *, stream=False, on_delta=None):
            calls.append(stream)
            assert stream and on_delta is not None
            await on_delta('{"message":"Xin')
            await asyncio.sleep(0)
            await on_delta(' chào","followUps":[],"suggestedActions":[]}')
            return {
                "content": json.dumps(
                    {"message": "Xin chào", "suggestedActions": [], "followUps": []}
                ),
                "model": "fixture-agy",
            }

    monkeypatch.setattr(local_workspace, "AgyCliModel", FakeAgy)
    app = local_workspace.create_app(tmp_path)
    app.state.provider.provider_name = "agy"
    monkeypatch.setattr(type(app.state.provider), "agy_available", True)
    app.state.provider.fixed_router_enabled = True
    with TestClient(app, headers={"Origin": "http://testserver"}) as client:
        response = client.post("/api/assistant/chat/stream", json={"text": "Chào", "consent": True})
    assert response.status_code == 200
    events = [
        json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data: ")
    ]
    assert "".join(event.get("text", "") for event in events if "text" in event) == "Xin chào"
    final = next(event for event in events if event.get("message") == "Xin chào")
    assert final["modelUsed"] == "fixture-agy"
    assert calls == [True]
