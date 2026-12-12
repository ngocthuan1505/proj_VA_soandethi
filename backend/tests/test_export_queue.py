import asyncio
from uuid import uuid4

import pytest
from fastapi import HTTPException

from mach_backend.export_queue import ExportQueue


def test_queue_cancels_waiter_and_rejects_duplicate():
    async def check():
        slot = asyncio.Semaphore(0)
        queue = ExportQueue(slot, limit=1)
        job_id = str(uuid4())
        called = False

        async def work(checkpoint):
            nonlocal called
            called = True

        task = asyncio.create_task(queue.run(job_id, work))
        await asyncio.sleep(0)
        assert queue.status(job_id)["state"] == "queued"
        with pytest.raises(HTTPException) as duplicate:
            await queue.run(job_id, work)
        assert duplicate.value.status_code == 409
        with pytest.raises(HTTPException) as full:
            await queue.run(str(uuid4()), work)
        assert full.value.status_code == 429
        queue.cancel(job_id)
        with pytest.raises(HTTPException):
            await task
        assert not called
        assert queue.status(job_id)["state"] == "cancelled"
        assert slot._value == 0

    asyncio.run(check())


def test_running_cancel_keeps_slot_until_worker_stops():
    async def check():
        slot = asyncio.Semaphore(1)
        queue = ExportQueue(slot)
        entered = asyncio.Event()
        release = asyncio.Event()
        committed = []
        job_id = str(uuid4())

        async def work(checkpoint):
            checkpoint("Dựng PDF")
            entered.set()
            await release.wait()
            checkpoint("Ghi lịch sử")
            committed.append(True)

        task = asyncio.create_task(queue.run(job_id, work))
        await entered.wait()
        assert queue.status(job_id)["phase"] == "Dựng PDF"
        queue.cancel(job_id)
        assert slot.locked()
        release.set()
        with pytest.raises(HTTPException):
            await task
        assert not committed
        assert not slot.locked()
        assert queue.status(job_id)["state"] == "cancelled"

    asyncio.run(check())


def test_queue_retains_bounded_finished_jobs_and_isolates_instances():
    async def check():
        queue = ExportQueue(asyncio.Semaphore(1), retained=2)
        other = ExportQueue(asyncio.Semaphore(1))

        async def work(checkpoint):
            checkpoint("Dựng tệp")
            return {"filename": "fixture.pdf"}

        for _ in range(5):
            job_id = str(uuid4())
            assert await queue.run(job_id, work) == {"filename": "fixture.pdf"}
        assert len(queue.jobs) == 2
        status = queue.status(job_id)
        assert status["state"] == "complete"
        assert "cancel" not in status and "started" not in status
        with pytest.raises(HTTPException) as missing:
            other.status(job_id)
        assert missing.value.status_code == 404

    asyncio.run(check())
