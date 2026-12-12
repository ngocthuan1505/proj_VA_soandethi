"""Hàng đợi xuất có giới hạn; hủy tại ranh giới pha, không bỏ luồng đang chạy."""

import asyncio
import time
from collections import OrderedDict
from uuid import UUID, uuid4

from fastapi import HTTPException
from fastapi.responses import JSONResponse


class ExportCancelled(Exception):
    pass


class ExportQueue:
    def __init__(self, slot, *, limit=8, retained=64):
        self.slot = slot
        self.limit = limit
        self.retained = retained
        self.jobs = OrderedDict()

    def status(self, job_id):
        job = self.jobs.get(job_id)
        if job is None:
            raise HTTPException(404, "Không có lượt xuất này.")
        return {k: v for k, v in job.items() if k not in {"cancel", "started"}} | {
            "elapsedSeconds": job.get("elapsedSeconds", round(time.monotonic() - job["started"], 1))
        }

    def cancel(self, job_id):
        job = self.jobs.get(job_id)
        if job is None:
            raise HTTPException(404, "Không có lượt xuất này.")
        if job["state"] in {"queued", "running", "cancelling"}:
            job["cancel"].set()
            job["state"] = "cancelling"
        return self.status(job_id)

    async def run(self, requested_id, work):
        try:
            job_id = str(UUID(requested_id)) if requested_id else str(uuid4())
        except ValueError as exc:
            raise HTTPException(400, "Mã lượt xuất không hợp lệ.") from exc
        if job_id in self.jobs:
            raise HTTPException(409, "Lượt xuất này đã được gửi. Không gửi trùng.")
        active = {"queued", "running", "cancelling"}
        if sum(j["state"] in active for j in self.jobs.values()) >= self.limit:
            raise HTTPException(429, "Hàng đợi xuất đang đầy. Chờ một lượt hoàn tất.")
        for key in list(self.jobs):
            if len(self.jobs) < self.retained:
                break
            if self.jobs[key]["state"] not in active:
                del self.jobs[key]
        cancel_event = asyncio.Event()
        started = time.monotonic()
        job = {
            "id": job_id,
            "state": "queued",
            "phase": "Chờ lượt xuất",
            "started": started,
            "cancel": cancel_event,
        }
        self.jobs[job_id] = job

        def checkpoint(phase):
            if cancel_event.is_set():
                raise ExportCancelled
            job["phase"] = phase

        async def execute():
            # Chờ semaphore và hủy cạnh tranh; luôn trả slot nếu cả hai cùng hoàn tất.
            acquire = asyncio.create_task(self.slot.acquire())
            cancel = asyncio.create_task(cancel_event.wait())
            acquired = False
            try:
                await asyncio.wait({acquire, cancel}, return_when=asyncio.FIRST_COMPLETED)
                if acquire.done():
                    acquired = acquire.result()
                else:
                    acquire.cancel()
                    await asyncio.gather(acquire, return_exceptions=True)
                    acquired = (
                        not acquire.cancelled() and acquire.exception() is None and acquire.result()
                    )
                checkpoint("Kiểm tra trước khi xuất")
                job["state"] = "running"
                result = await work(checkpoint)
                job["state"] = (
                    "blocked"
                    if isinstance(result, JSONResponse) and result.status_code >= 400
                    else "complete"
                )
                return result
            except ExportCancelled:
                job["state"] = "cancelled"
                job["phase"] = "Đã hủy xuất"
                raise HTTPException(
                    409, {"code": "export_cancelled", "message": "Đã hủy xuất tệp."}
                ) from None
            except Exception:
                job["state"] = "failed"
                job["phase"] = "Chưa xuất được tệp"
                raise
            finally:
                cancel.cancel()
                await asyncio.gather(cancel, return_exceptions=True)
                if acquired:
                    self.slot.release()
                job["elapsedSeconds"] = round(time.monotonic() - started, 1)

        task = asyncio.create_task(execute())
        try:
            return await asyncio.shield(task)
        except asyncio.CancelledError:
            job["cancel"].set()
            # Không nhả slot trước khi asyncio.to_thread thực sự kết thúc.
            await asyncio.gather(task, return_exceptions=True)
            raise
