"""Ngắt người theo dõi SSE không để tác vụ chờ rác và không hủy job nền hợp lệ."""

import asyncio
from types import SimpleNamespace
from uuid import uuid4

import pytest

from mach_backend.patch_jobs import (
    MAX_PROGRESS_HISTORY,
    MAX_SUBSCRIBER_PROGRESS,
    PatchJobRunner,
    PatchJobStatus,
    _Run,
)


def test_slow_subscriber_has_bounded_progress_and_receives_terminal_partial_result():
    import json

    async def run():
        job = SimpleNamespace(jobId=uuid4(), examId=uuid4(), baseRevision=1)
        record = _Run(job, PatchJobStatus(jobId=job.jobId, examId=job.examId, baseRevision=1), None)
        runner = SimpleNamespace(_owned=lambda *args: record)
        stream = PatchJobRunner.stream_events(runner, "owner", job.examId, job.jobId)
        assert (await anext(stream)).event == "patch"
        for i in range(10000):
            PatchJobRunner._record_progress(runner, record, {"type": "thinking", "index": i})
        assert len(record.progress_history) == MAX_PROGRESS_HISTORY
        queue = next(iter(record.subscribers))
        assert queue.qsize() == MAX_SUBSCRIBER_PROGRESS
        partial = [{"stem": "Câu đã kiểm tra", "ordinal": 1}]
        PatchJobRunner._finish(
            record,
            "early_stopped",
            partial_questions=partial,
            passed_count=1,
            total_slots=2,
        )
        frames = [frame async for frame in stream]
        terminal = json.loads(frames[-1].data_json)
        assert frames[-1].event == "patch"
        assert terminal["status"] == "early_stopped"
        assert terminal["partialQuestions"] == partial
        assert terminal["passedCount"] == 1
        assert not record.subscribers
        replay = PatchJobRunner.stream_events(runner, "owner", job.examId, job.jobId)
        replay_frames = [frame async for frame in replay]
        assert len(replay_frames) <= MAX_PROGRESS_HISTORY + 1
        assert json.loads(replay_frames[-1].data_json) == terminal

    asyncio.run(run())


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
