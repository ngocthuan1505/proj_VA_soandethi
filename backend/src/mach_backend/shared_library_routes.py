"""Chuẩn bị thư viện SGK cố định và duyệt bởi quản trị viên; không nhận file riêng."""

import asyncio

from fastapi import Depends, HTTPException

from mach_backend.local_ocr_jobs import LocalOcrJobs, register_local_ocr
from mach_backend.textbook_index import _book_summary_from_row

_JOBS = {}
_TASKS = {}


def library_jobs(library):
    key = str(library.directory.resolve())
    if key not in _JOBS:
        _JOBS[key] = LocalOcrJobs(library.store, library.directory, library.project)
    return _JOBS[key]


async def prepare_library(library, book_ids=None, *, ocr=False, batch_size=20):
    jobs = library_jobs(library)
    ids = [b["id"] for b in library.books() if b.get("id")] if book_ids is None else book_ids
    progress = {"state": "running", "totalBooks": len(ids), "completedBooks": 0, "books": []}
    await asyncio.to_thread(library.store.put, "textbook-preparation", progress)
    for book_id in ids:
        task = asyncio.current_task()
        if task is not None and task.cancelling():
            break
        item = {"bookId": book_id}
        try:
            summary = await asyncio.to_thread(library.ensure, book_id)
            item.update(totalPages=summary["totalPages"], readyPages=summary["textPages"])
            if ocr and summary["ocrPageNumbers"]:
                numbers = summary["ocrPageNumbers"]
                result = await jobs.start(
                    {
                        "bookId": book_id,
                        "batchSize": batch_size,
                        "pageRange": ",".join(map(str, numbers[:batch_size])),
                    }
                )
                job_id = result["id"]
                item["jobId"] = job_id
                progress["currentBookId"] = book_id
                progress["currentJobId"] = job_id
                await asyncio.to_thread(library.store.put, "textbook-preparation", progress)
                attempted = set()
                while True:
                    state = jobs.status(job_id)
                    if state["status"] == "cancelled":
                        break
                    if state["status"] not in {"queued", "processing"}:
                        pending = [
                            n
                            for n in numbers
                            if n not in attempted and n not in state["readyPages"]
                        ]
                        if not pending:
                            break
                        jobs.configure_batch(
                            job_id,
                            {
                                "batchSize": batch_size,
                                "pageRange": ",".join(map(str, pending[:batch_size])),
                            },
                        )
                        with jobs.store.connect() as db:
                            db.execute(
                                "UPDATE local_ocr_jobs SET status='queued',cancelled=0,error='' "
                                "WHERE id=?",
                                (job_id,),
                            )
                    jobs.launch(job_id)
                    task = jobs.tasks.get(job_id)
                    if task:
                        await task
                    state = jobs.status(job_id)
                    if state["status"] in {"queued", "processing"}:
                        await asyncio.sleep(0.5)
                        continue
                    attempted.update(state["batchPages"])
                item.update(
                    readPages=state["pagesReady"],
                    needsReview=state["needsTeacherReview"],
                    status=(
                        "partial"
                        if any(n not in state["readyPages"] for n in numbers)
                        and state["status"] != "cancelled"
                        else state["status"]
                    ),
                )
            else:
                item.update(
                    readPages=summary["textPages"],
                    needsReview=bool(summary["ocrPageNumbers"]),
                    status="ready" if not summary["ocrPageNumbers"] else "needs_ocr",
                )
        except Exception as error:
            item.update(
                status="failed",
                error=str(error.detail)
                if isinstance(error, HTTPException)
                else "Chưa chuẩn bị được sách. Kiểm tra tệp gốc.",
            )
        progress["books"].append(item)
        progress["completedBooks"] += 1
        await asyncio.to_thread(library.store.put, "textbook-preparation", progress)
    progress.pop("currentBookId", None)
    progress.pop("currentJobId", None)
    progress["state"] = (
        "done" if progress["completedBooks"] == progress["totalBooks"] else "interrupted"
    )
    await asyncio.to_thread(library.store.put, "textbook-preparation", progress)
    return progress


def install_shared_library(app, library, is_admin):
    jobs = library_jobs(library)
    register_local_ocr(
        app,
        library.store,
        library.directory,
        library.project,
        prefix="/api/textbook-library/ocr",
        guard=is_admin,
        books_only=True,
        jobs=jobs,
    )

    async def admin():
        if not is_admin():
            raise HTTPException(403, "Chỉ quản trị viên được chuẩn bị SGK dùng chung.")

    @app.get("/api/textbook-library")
    def library_status():
        with library.store.connect() as db:
            import sqlite3

            db.row_factory = sqlite3.Row
            indexed = {
                r["book_id"]: _book_summary_from_row(r, cached=True)
                for r in db.execute("SELECT * FROM textbook_books")
            }
        return {
            "books": [
                {
                    "bookId": b["id"],
                    "title": b.get("title", "SGK"),
                    "prepared": b["id"] in indexed,
                    **indexed.get(b["id"], {}),
                }
                for b in library.books()
                if b.get("id")
            ],
            "preparation": library.store.get("textbook-preparation")["value"],
        }

    @app.post("/api/textbook-library/prepare", dependencies=[Depends(admin)])
    async def prepare(body: dict):
        key = str(library.directory.resolve())
        task = _TASKS.get(key)
        if task and not task.done():
            raise HTTPException(
                409, "Thư viện đang được chuẩn bị. Kiểm tra tiến độ trước khi chạy lại."
            )
        ids = body.get("bookIds")
        if ids is not None and (
            not isinstance(ids, list) or len(ids) > 500 or any(not isinstance(x, str) for x in ids)
        ):
            raise HTTPException(400, "Danh sách sách chưa hợp lệ.")
        size = body.get("batchSize", 20)
        if type(size) is not int or not 1 <= size <= 100:
            raise HTTPException(400, "Chọn từ 1 đến 100 trang mỗi đợt.")
        _TASKS[key] = asyncio.create_task(
            prepare_library(library, ids, ocr=body.get("ocr") is True, batch_size=size)
        )
        return {"status": "queued"}
