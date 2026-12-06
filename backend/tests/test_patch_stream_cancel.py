"""Ngắt người theo dõi SSE không để tác vụ chờ rác và không hủy job nền hợp lệ."""

import asyncio
from types import SimpleNamespace
from uuid import uuid4

import pytest

from mach_backend.patch_jobs import PatchJobRunner


def test_disconnect_cleans_wait_tasks_and_keeps_background_job():
    async def run():
        background = asyncio.create_task(asyncio.Event().wait())
        record = SimpleNamespace(
            state=SimpleNamespace(sequence=1, model_dump_json=lambda: "{}"),
            progress_history=[],
            subscribers=set(),
            finished=asyncio.Event(),
            task=background,
        )
        runner = SimpleNamespace(_owned=lambda *args: record)
        stream = PatchJobRunner.stream_events(runner, "owner", uuid4(), uuid4())
        assert (await anext(stream)).event == "patch"
        before = asyncio.all_tasks()
        consumer = asyncio.create_task(anext(stream))
        children = set()
        try:
            for _ in range(20):
                await asyncio.sleep(0)
                children = asyncio.all_tasks() - before - {consumer}
                if len(children) == 2:
                    break
            assert len(children) == 2
            consumer.cancel()
            with pytest.raises(asyncio.CancelledError):
                await consumer
            assert all(task.done() for task in children), "Còn tác vụ chờ SSE sau khi ngắt kết nối"
            assert not record.subscribers
            assert not background.done(), "Ngắt theo dõi không được hủy job vẫn có thể khôi phục"
        finally:
            for task in children | {consumer, background}:
                task.cancel()
            await asyncio.gather(*children, consumer, background, return_exceptions=True)
            await stream.aclose()

    asyncio.run(run())
