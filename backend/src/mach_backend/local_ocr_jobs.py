"""Đọc tài liệu local theo trang, lưu tiến độ và bản chờ giáo viên xác nhận."""

import asyncio
import base64
import hashlib
import json
import os
import shutil
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from uuid import UUID, uuid4
from weakref import WeakKeyDictionary

from fastapi import Depends, HTTPException
from pypdf import PdfReader, apply_configuration

from mach_backend.local_documents import parse_page_range
from mach_backend.marker_engine import MarkerError, marker_pages
from mach_backend.matrix_import import decode_file
from mach_backend.textbook_index import (
    MAX_FULL_BOOK_BYTES,
    TextbookIndexRequest,
    index_textbook_full,
    page_needs_ocr,
    update_textbook_pages_from_ocr,
)
from mach_backend.textbook_library import resolve_textbook_entry

_SLOTS = WeakKeyDictionary()
_TERMINAL = {"done", "cancelled", "failed", "confirmed", "paused"}


@contextmanager
def worker_lock(directory):
    """Khóa OS tự nhả khi process chết; CLI và web không chạy trùng cùng một lượt."""
    with (directory / "worker.lock").open("a+b") as handle:
        if handle.tell() == 0:
            handle.write(b"0")
            handle.flush()
        handle.seek(0)
        if os.name == "nt":
            import msvcrt

            def acquire():
                msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)

            def release():
                msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
        else:
            import fcntl

            def acquire():
                fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)

            def release():
                fcntl.flock(handle.fileno(), fcntl.LOCK_UN)

        try:
            acquire()
        except OSError:
            yield False
            return
        try:
            yield True
        finally:
            handle.seek(0)
            release()


def read_pdf_pages(source):
    pages = []
    chars = 0
    with (
        source.open("rb") as stream,
        apply_configuration(
            maximum_declared_stream_length=16_000_000,
            zlib_maximum_output_length=16_000_000,
            image_maximum_buffer_size=16_000_000,
            stream_decoding_work_maximum_length=32_000_000,
        ),
    ):
        reader = PdfReader(stream, strict=False, xref_stream_maximum_entries=200000)
        if reader.is_encrypted and reader.decrypt("") == 0:
            raise MarkerError("PDF có mật khẩu. Hãy lưu bản không khóa trước khi đọc.")
        if not 1 <= len(reader.pages) <= 2000:
            raise MarkerError("Tài liệu cần có từ 1 đến 2.000 trang.")
        for number, page in enumerate(reader.pages, 1):
            try:
                text = page.extract_text() or ""
            except Exception:
                text = ""
            chars += len(text)
            if chars > 20_000_000 or len(text) > 100_000:
                raise MarkerError("Tài liệu có quá nhiều chữ. Hãy chia nhỏ trước khi đọc.")
            pages.append({"number": number, "text": text, "needsOCR": page_needs_ocr(text)})
    return pages


async def classify_pdf(source):
    task = asyncio.create_task(asyncio.to_thread(read_pdf_pages, source))
    try:
        return await asyncio.shield(task)
    except asyncio.CancelledError:
        # Luồng trích chữ không thể bị ngắt cưỡng bức; giữ slot tới khi nó dừng.
        await asyncio.gather(task, return_exceptions=True)
        raise


class LocalOcrJobs:
    def __init__(self, store, directory, project):
        self.store, self.root, self.project = store, Path(directory) / "local-ocr", project
        self.tasks = {}
        self.start_lock = asyncio.Lock()
        with store.connect() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS local_ocr_jobs (
                    id TEXT PRIMARY KEY, sha TEXT NOT NULL, name TEXT NOT NULL,
                    suffix TEXT NOT NULL, status TEXT NOT NULL, total INTEGER NOT NULL DEFAULT 0,
                    error TEXT NOT NULL DEFAULT '', cancelled INTEGER NOT NULL DEFAULT 0);
                CREATE TABLE IF NOT EXISTS local_ocr_pages (
                    job_id TEXT NOT NULL, number INTEGER NOT NULL, payload TEXT NOT NULL,
                    reviewed INTEGER NOT NULL DEFAULT 0,
                    PRIMARY KEY(job_id, number));
            """)
            columns = {r[1] for r in db.execute("PRAGMA table_info(local_ocr_jobs)")}
            if "book_id" not in columns:
                db.execute("ALTER TABLE local_ocr_jobs ADD COLUMN book_id TEXT NOT NULL DEFAULT ''")

            for column, decl in [
                ("batch_size", "INTEGER NOT NULL DEFAULT 0"),
                ("range_spec", "TEXT NOT NULL DEFAULT ''"),
                ("batch_pages", "TEXT NOT NULL DEFAULT '[]'"),
            ]:
                if column not in columns:
                    db.execute(f"ALTER TABLE local_ocr_jobs ADD COLUMN {column} {decl}")

    def configure_batch(self, job_id, body):
        size = body.get("batchSize", 0)
        spec = body.get("pageRange", "")
        if type(size) is not int or not 0 <= size <= 100:
            raise HTTPException(400, "Chọn từ 1 đến 100 trang mỗi đợt, hoặc 0 để đọc tất cả.")
        if not isinstance(spec, str) or len(spec) > 2000:
            raise HTTPException(400, "Khoảng trang chưa hợp lệ.")
        if spec:
            parse_page_range(spec, max_page=self._job(job_id)["total"] or 2000)
        with self.store.connect() as db:
            db.execute(
                "UPDATE local_ocr_jobs SET batch_size=?,range_spec=? WHERE id=?",
                (size, spec, job_id),
            )

    def _path(self, job_id):
        try:
            job_id = str(UUID(job_id))
        except ValueError as exc:
            raise HTTPException(404, "Không có lượt đọc này.") from exc
        return self.root / job_id

    def _job(self, job_id):
        self._path(job_id)
        with self.store.connect() as db:
            db.row_factory = sqlite3.Row
            row = db.execute("SELECT * FROM local_ocr_jobs WHERE id=?", (job_id,)).fetchone()
        if row is None:
            raise HTTPException(404, "Không có lượt đọc này.")
        return dict(row)

    def status(self, job_id):
        row = self._job(job_id)
        with self.store.connect() as db:
            ready, reviewed = db.execute(
                "SELECT coalesce(sum(coalesce(json_extract(payload,'$.needsOCR'),0)=0),0),"
                "coalesce(sum(reviewed),0) FROM local_ocr_pages WHERE job_id=?",
                (job_id,),
            ).fetchone()
        batch = json.loads(row["batch_pages"])
        with self.store.connect() as db:
            ready_rows = db.execute(
                "SELECT number,reviewed FROM local_ocr_pages WHERE job_id=? AND "
                "coalesce(json_extract(payload,'$.needsOCR'),0)=0",
                (job_id,),
            ).fetchall()
        ready_numbers = {r[0] for r in ready_rows}
        reviewed_numbers = sorted(r[0] for r in ready_rows if r[1])
        return {
            "id": job_id,
            "name": row["name"],
            "status": row["status"],
            "totalPages": row["total"],
            "pagesReady": ready,
            "pagesReviewed": reviewed,
            "error": row["error"],
            "percentRead": round(100 * ready / row["total"], 1) if row["total"] else 0,
            "batchPages": batch,
            "batchReady": sum(n in ready_numbers for n in batch),
            "reviewedPages": reviewed_numbers,
            "readyPages": sorted(ready_numbers),
            "batchSize": row["batch_size"],
            "pageRange": row["range_spec"],
            "hasMore": ready < row["total"],
            "needsTeacherReview": not (
                row["total"] > 0 and ready == row["total"] and reviewed == row["total"]
            ),
        }

    def _state(self, job_id, state, error=""):
        with self.store.connect() as db:
            db.execute(
                "UPDATE local_ocr_jobs SET status=?,error=? WHERE id=?", (state, error, job_id)
            )

    def cancelled(self, job_id):
        return bool(self._job(job_id)["cancelled"])

    def cancel(self, job_id):
        if self._job(job_id)["status"] not in _TERMINAL:
            with self.store.connect() as db:
                db.execute(
                    "UPDATE local_ocr_jobs SET cancelled=1,status='cancelled' WHERE id=?", (job_id,)
                )
            task = self.tasks.get(job_id)
            if task:
                task.cancel()
        return self.status(job_id)

    def page(self, job_id, number):
        self._job(job_id)
        with self.store.connect() as db:
            row = db.execute(
                "SELECT payload,reviewed FROM local_ocr_pages WHERE job_id=? AND number=?",
                (job_id, number),
            ).fetchone()
        if row is None:
            raise HTTPException(404, "Trang này chưa đọc xong. Chờ thêm hoặc thử lại.")
        return json.loads(row[0]) | {"reviewed": bool(row[1])}

    def result(self, job_id):
        status = self.status(job_id)
        with self.store.connect() as db:
            rows = db.execute(
                "SELECT number,payload,reviewed FROM local_ocr_pages WHERE job_id=?", (job_id,)
            ).fetchall()
        found = {
            r[0]: json.loads(r[1]) | {"needsReview": not bool(r[2]), "teacherReviewed": bool(r[2])}
            for r in rows
        }
        pages = [
            found.get(n, {"number": n, "text": "", "needsOCR": True, "needsReview": True})
            for n in range(1, status["totalPages"] + 1)
        ]
        return {
            "pages": pages,
            "totalPages": status["totalPages"],
            "method": "marker_local",
            "needsReview": not pages
            or any(p.get("needsReview") or p.get("needsOCR") for p in pages),
        }

    def review(self, job_id, number, text):
        page = self.page(job_id, number)
        if not isinstance(text, str) or not text.strip() or len(text) > 100_000:
            raise HTTPException(400, "Nhập nội dung trang, tối đa 100.000 ký tự.")
        page.update(
            text=text.strip(),
            needsReview=False,
            needsOCR=False,
            teacherReviewed=True,
            reviewed=True,
        )
        # Vùng chữ engine đã tạo không còn chắc khớp sau khi người dùng sửa.
        if page["text"] != self.page(job_id, number)["text"]:
            page["blocks"] = []
        with self.store.connect() as db:
            db.execute(
                "UPDATE local_ocr_pages SET payload=?,reviewed=1 WHERE job_id=? AND number=?",
                (json.dumps(page, ensure_ascii=False), job_id, number),
            )
        status = self.status(job_id)
        if status["status"] == "failed" and status["totalPages"] == status["pagesReady"]:
            self._state(job_id, "done")
        return page

    def confirm(self, job_id, numbers=None):
        status = self.status(job_id)
        if self.busy(job_id) or status["status"] in {"queued", "processing"}:
            raise HTTPException(409, "Chờ đợt đọc dừng trước khi thêm các trang đã duyệt.")
        if numbers is None:
            if not status["totalPages"] or status["pagesReviewed"] != status["totalPages"]:
                raise HTTPException(
                    409, "Đối chiếu toàn bộ hoặc chọn các trang đã xác nhận để thêm nguồn."
                )
            numbers = list(range(1, status["totalPages"] + 1))
        if (
            not isinstance(numbers, list)
            or not numbers
            or len(numbers) > 2000
            or any(type(n) is not int or not 1 <= n <= status["totalPages"] for n in numbers)
        ):
            raise HTTPException(400, "Chọn các trang đã đối chiếu để thêm nguồn.")
        pages = [self.page(job_id, n) for n in sorted(set(numbers))]
        if any(not p.get("reviewed") or p.get("needsOCR") for p in pages):
            raise HTTPException(409, "Xác nhận nội dung từng trang được chọn trước khi thêm nguồn.")
        summary = {}
        book_id = self._job(job_id)["book_id"]
        if book_id:
            with self.store.connect() as db:
                db.row_factory = sqlite3.Row
                index_textbook_full(
                    self.project, db, TextbookIndexRequest(bookId=book_id, consent=True)
                )
                indexed_sha = db.execute(
                    "SELECT file_sha256 FROM textbook_books WHERE book_id=?", (book_id,)
                ).fetchone()[0]
                if indexed_sha != self._job(job_id)["sha"]:
                    raise HTTPException(
                        409, "Bản SGK gốc đã đổi. Đọc lại đúng phiên bản trước khi thêm nguồn."
                    )
                summary = update_textbook_pages_from_ocr(db, book_id, pages)
        self._state(job_id, "confirmed" if len(pages) == status["totalPages"] else "paused")
        return {
            **summary,
            "pages": pages,
            "totalPages": status["totalPages"],
            "selectedPages": [p["number"] for p in pages],
            "method": "marker_local",
            "needsReview": False,
            "sentToAI": False,
        }

    async def start(self, body):
        async with self.start_lock:
            return await self._start(body)

    async def _start(self, body):
        job_id = str(uuid4())
        directory = self._path(job_id)
        if body.get("bookId"):
            book, _, source = await asyncio.to_thread(
                resolve_textbook_entry, self.project, body["bookId"], MAX_FULL_BOOK_BYTES
            )
            name = book.get("title") or source.name
            suffix = ".pdf"

            def prepare():
                directory.mkdir(parents=True, exist_ok=True)
                dest = directory / "source.pdf"
                shutil.copyfile(source, dest)
                with dest.open("rb") as stream:
                    sha = hashlib.file_digest(stream, "sha256").hexdigest()
                return sha
        else:
            file_id = body.get("fileId")
            if not isinstance(file_id, str) or not file_id or len(file_id) > 100:
                raise HTTPException(400, "Chọn tệp đã tải lên để đọc.")
            name = body.get("name")
            if not isinstance(name, str) or not name.strip():
                raise HTTPException(400, "Nhập tên tài liệu để đọc.")
            data_url = (await asyncio.to_thread(self.store.get, "file:" + file_id))["value"]
            suffix = Path(name).suffix.lower()
            allowed = {".pdf", ".png", ".jpg", ".jpeg", ".webp"}
            if suffix not in allowed and isinstance(data_url, str):
                suffix = {
                    "data:application/pdf": ".pdf",
                    "data:image/png": ".png",
                    "data:image/jpeg": ".jpg",
                    "data:image/webp": ".webp",
                }.get(data_url.split(";", 1)[0], "")
            _, _, document = await asyncio.to_thread(decode_file, "source" + suffix, data_url)
            if document is None:
                raise HTTPException(400, "Chọn PDF hoặc ảnh để đọc.")
            raw = base64.b64decode(document["data"], validate=True)
            if suffix not in {".pdf", ".png", ".jpg", ".jpeg", ".webp"}:
                raise HTTPException(400, "Đọc local hỗ trợ PDF và ảnh PNG/JPEG/WebP.")

            def prepare():
                directory.mkdir(parents=True, exist_ok=True)
                (directory / ("source" + suffix)).write_bytes(raw)
                return hashlib.sha256(raw).hexdigest()

        sha = await asyncio.to_thread(prepare)
        with self.store.connect() as db:
            existing = db.execute(
                "SELECT id FROM local_ocr_jobs WHERE sha=? AND suffix=? AND book_id=? "
                "ORDER BY rowid DESC LIMIT 1",
                (sha, suffix, body.get("bookId") or ""),
            ).fetchone()
        if existing:
            # Chỉ xóa bản sao vừa tạo, trong thư mục UUID đã kiểm soát.
            duplicate = directory / ("source" + suffix)
            if duplicate.resolve().is_relative_to(self.root.resolve()):
                duplicate.unlink()
                directory.rmdir()
            return self.status(existing[0])
        with self.store.connect() as db:
            active = db.execute(
                "SELECT count(*) FROM local_ocr_jobs WHERE status IN ('queued','processing')"
            ).fetchone()[0]
        if active >= 4:
            duplicate = directory / ("source" + suffix)
            if duplicate.resolve().is_relative_to(self.root.resolve()):
                duplicate.unlink()
                directory.rmdir()
            raise HTTPException(429, "Đã có nhiều tài liệu chờ đọc. Chờ hoặc hủy một lượt.")
        with self.store.connect() as db:
            db.execute(
                "INSERT INTO local_ocr_jobs(id,sha,name,suffix,status,book_id) VALUES(?,?,?,?,?,?)",
                (job_id, sha, str(name), suffix, "queued", body.get("bookId") or ""),
            )
        self.configure_batch(job_id, body)
        self.launch(job_id)
        return self.status(job_id)

    def launch(self, job_id):
        # GET tiến độ có thể vừa đọc trạng thái cũ trước khi worker chuyển sang paused.
        # Chỉ phục hồi lượt còn chạy; không tự khởi động đợt tiếp theo.
        if job_id in self.tasks or self._job(job_id)["status"] not in {"queued", "processing"}:
            return
        task = asyncio.create_task(self.run(job_id))
        self.tasks[job_id] = task
        task.add_done_callback(lambda _: self.tasks.pop(job_id, None))

    def busy(self, job_id):
        if job_id in self.tasks:
            return True
        if not self._path(job_id).is_dir():
            return False
        with worker_lock(self._path(job_id)) as acquired:
            return not acquired

    async def run(self, job_id):
        try:
            with worker_lock(self._path(job_id)) as acquired:
                if acquired and self._job(job_id)["status"] in {"queued", "processing"}:
                    await self._run_owned(job_id)
        except OSError:
            self._state(job_id, "failed", "Không mở được dữ liệu lượt đọc. Kiểm tra kho trên máy.")

    async def _run_owned(self, job_id):
        loop = asyncio.get_running_loop()
        slot = _SLOTS.setdefault(loop, asyncio.Semaphore(1))
        try:
            async with slot:
                if self.cancelled(job_id):
                    return
                self._state(job_id, "processing")
                job = self._job(job_id)
                directory = self._path(job_id)
                source = directory / ("source" + job["suffix"])
                plan = directory / "page-plan.json"
                if plan.is_file():
                    pages = json.loads(await asyncio.to_thread(plan.read_text, encoding="utf-8"))
                else:
                    if job["suffix"] == ".pdf":
                        pages = await classify_pdf(source)
                    else:
                        pages = [{"number": 1, "text": "", "needsOCR": True}]
                    temporary = directory / "page-plan.tmp"
                    await asyncio.to_thread(
                        temporary.write_text,
                        json.dumps(pages, ensure_ascii=False),
                        encoding="utf-8",
                    )
                    temporary.replace(plan)
                if not 1 <= len(pages) <= 2000:
                    raise MarkerError("Tài liệu cần có từ 1 đến 2.000 trang.")
                with self.store.connect() as db:
                    db.execute("UPDATE local_ocr_jobs SET total=? WHERE id=?", (len(pages), job_id))
                with self.store.connect() as db:
                    cached = {
                        r[0]
                        for r in db.execute(
                            "SELECT number FROM local_ocr_pages WHERE job_id=? AND "
                            "coalesce(json_extract(payload,'$.needsOCR'),0)=0",
                            (job_id,),
                        )
                    }
                if job["range_spec"]:
                    targets = [
                        n
                        for n in parse_page_range(job["range_spec"], max_page=len(pages))
                        if n not in cached
                    ]
                else:
                    targets = [p["number"] for p in pages if p["number"] not in cached]
                if job["batch_size"]:
                    targets = targets[: job["batch_size"]]
                with self.store.connect() as db:
                    db.execute(
                        "UPDATE local_ocr_jobs SET batch_pages=? WHERE id=?",
                        (json.dumps(targets), job_id),
                    )
                missing = []
                for page in pages:
                    if page["number"] not in targets:
                        continue
                    if self.cancelled(job_id):
                        return
                    try:
                        previous = self.page(job_id, page["number"])
                        if not previous.get("needsOCR"):
                            continue
                    except HTTPException:
                        pass
                    if not page.get("needsOCR") and str(page.get("text", "")).strip():
                        self.save_page(
                            job_id, page | {"needsReview": True, "method": "pypdf_local_text"}
                        )
                    else:
                        missing.append(page["number"])
                if missing:
                    async for page in marker_pages(source, missing, directory):
                        if self.cancelled(job_id):
                            return
                        self.save_page(job_id, page)
                summary = self.status(job_id)
                if summary["batchReady"] < len(targets):
                    self._state(
                        job_id,
                        "failed",
                        "Có trang chưa đọc rõ. Đối chiếu để nhập lại hoặc chọn thử đọc tiếp.",
                    )
                else:
                    self._state(job_id, "done" if not summary["hasMore"] else "paused")
        except asyncio.CancelledError:
            self._state(job_id, "cancelled")
        except (TimeoutError, MarkerError, OSError) as exc:
            message = (
                str(exc)
                if isinstance(exc, MarkerError)
                else "Chưa đọc xong tài liệu trên máy. Kiểm tra bộ đọc local rồi thử lại."
            )
            self._state(job_id, "failed", message)
        except Exception:
            self._state(
                job_id,
                "failed",
                "Tài liệu chưa đọc được. Các trang đã xong vẫn được giữ; "
                "thử lại hoặc nhập đối chiếu.",
            )

    def save_page(self, job_id, page):
        with self.store.connect() as db:
            db.execute(
                "INSERT INTO local_ocr_pages(job_id,number,payload) VALUES(?,?,?) "
                "ON CONFLICT(job_id,number) DO UPDATE SET payload=excluded.payload "
                "WHERE local_ocr_pages.reviewed=0",
                (job_id, page["number"], json.dumps(page, ensure_ascii=False)),
            )


def register_local_ocr(
    app,
    store,
    directory,
    project,
    *,
    prefix="/api/local-ocr",
    guard=None,
    books_only=False,
    jobs=None,
):
    jobs = jobs or LocalOcrJobs(store, directory, project)

    async def authorized():
        if guard is not None and not guard():
            raise HTTPException(403, "Chỉ quản trị viên được chuẩn bị và duyệt thư viện SGK.")

    dependencies = [Depends(authorized)] if guard else []

    @app.post(f"{prefix}", dependencies=dependencies)
    async def start_local_ocr(body: dict):
        if books_only and not body.get("bookId"):
            raise HTTPException(400, "Thư viện chung chỉ nhận SGK trong danh mục.")
        return await jobs.start(body)

    @app.get(f"{prefix}/{{job_id}}", dependencies=dependencies)
    async def local_ocr_status(job_id: str):
        status = await asyncio.to_thread(jobs.status, job_id)
        if status["status"] in {"queued", "processing"}:
            jobs.launch(job_id)
        return status

    @app.delete(f"{prefix}/{{job_id}}", dependencies=dependencies)
    async def cancel_local_ocr(job_id: str):
        return jobs.cancel(job_id)

    @app.post(f"{prefix}/{{job_id}}/retry", dependencies=dependencies)
    async def retry_local_ocr(job_id: str, body: dict | None = None):
        if jobs._job(job_id)["status"] not in {
            "failed",
            "cancelled",
            "paused",
            "confirmed",
            "done",
        }:
            raise HTTPException(409, "Lượt đọc chưa dừng. Chờ hoàn tất hoặc hủy trước.")
        if jobs.busy(job_id):
            raise HTTPException(409, "Đang dừng bộ đọc. Chờ một lúc rồi thử lại.")
        jobs.configure_batch(job_id, body or {})
        with store.connect() as db:
            db.execute(
                "UPDATE local_ocr_jobs SET cancelled=0,status='queued',error='' WHERE id=?",
                (job_id,),
            )
        jobs.launch(job_id)
        return jobs.status(job_id)

    @app.get(f"{prefix}/{{job_id}}/result", dependencies=dependencies)
    def local_ocr_result(job_id: str):
        return jobs.result(job_id)

    @app.get(f"{prefix}/{{job_id}}/pages/{{number}}", dependencies=dependencies)
    def local_ocr_page(job_id: str, number: int):
        return jobs.page(job_id, number)

    @app.put(f"{prefix}/{{job_id}}/pages/{{number}}", dependencies=dependencies)
    def review_local_ocr_page(job_id: str, number: int, body: dict):
        return jobs.review(job_id, number, body.get("text"))

    @app.post(f"{prefix}/{{job_id}}/confirm", dependencies=dependencies)
    def confirm_local_ocr(job_id: str, body: dict | None = None):
        return jobs.confirm(job_id, (body or {}).get("pageNumbers"))

    return jobs
