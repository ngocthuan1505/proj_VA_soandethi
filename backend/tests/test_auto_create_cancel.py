"""Dừng luồng tự động phải dừng cả các lô AI con, không để gọi nền sau khi rời trang."""

import asyncio
from uuid import uuid4

import anyio
import pytest
from fastapi import FastAPI

from mach_backend.auto_create import AutoCreateRequest, register_auto_create_routes


@pytest.mark.parametrize("stop_method", ["close", "cancel", "scope"])
def test_stopping_auto_create_stream_cancels_all_batches(tmp_path, stop_method):
    async def run():
        started, cancelled = set(), set()
        active = set()

        async def model(purpose, body):
            task = asyncio.current_task()
            active.add(task)
            started.add(task)
            try:
                await asyncio.Event().wait()
            except asyncio.CancelledError:
                cancelled.add(task)
                raise
            finally:
                active.discard(task)

        lock = asyncio.Lock()
        app = FastAPI()
        register_auto_create_routes(app, agent_call=model, chat_lock=lock, directory=tmp_path)
        route = next(r for r in app.routes if r.path.endswith("/agent/auto-create"))
        response = await route.endpoint(
            str(uuid4()),
            AutoCreateRequest(prompt="Soạn 40 câu trắc nghiệm Toán lớp 11", consentGiven=True),
        )
        stream = response.body_iterator
        try:
            async with asyncio.timeout(3):
                while True:
                    frame = await anext(stream)
                    if "event: batch_started" in frame:
                        break
            assert started and lock.locked()
            if stop_method == "close":
                await stream.aclose()
            elif stop_method == "scope":
                with anyio.CancelScope() as scope:
                    scope.cancel()
                    async for _ in stream:
                        pass
            else:

                async def consume():
                    async for _ in stream:
                        pass

                consumer = asyncio.create_task(consume())
                await asyncio.sleep(0)
                consumer.cancel()
                with pytest.raises(asyncio.CancelledError):
                    await consumer
            assert not active, "Các lô gọi AI vẫn tiếp tục sau khi người dùng dừng"
            assert cancelled == started
            assert not lock.locked()
        finally:
            for task in tuple(active):
                task.cancel()
            if active:
                await asyncio.gather(*tuple(active), return_exceptions=True)
            await stream.aclose()

    asyncio.run(run())
