"""Thư viện SGK chung từ danh mục tin cậy; không nhận tài liệu riêng của người dùng."""

import json
import os
import sqlite3
from pathlib import Path

from fastapi import HTTPException

from mach_backend.textbook_index import (
    MAX_FULL_BOOK_BYTES,
    TextbookIndexRequest,
    _book_summary_from_row,
    ensure_textbook_index_schema,
    index_textbook_full,
    normalize_page_text,
)
from mach_backend.textbook_library import page_numbers, resolve_textbook_entry
from mach_backend.workspace_store import WorkspaceStore


class SharedTextbooks:
    def __init__(self, project, directory=None):
        self.project = Path(project).resolve()
        self.directory = Path(
            directory
            or os.environ.get("MACH_TEXTBOOK_LIBRARY_DIR")
            or self.project / ".data" / "textbook-library"
        ).resolve()
        self.store = WorkspaceStore(self.directory, owner="textbook-library")
        with self.store.connect() as db:
            ensure_textbook_index_schema(db)
            db.execute(
                "CREATE TABLE IF NOT EXISTS textbook_asset_versions (book_id TEXT PRIMARY "
                "KEY,size INTEGER NOT NULL,mtime_ns INTEGER NOT NULL)"
            )

    def books(self):
        raw = json.loads(
            (self.project / "assets/textbook-catalog.json").read_text(encoding="utf-8-sig")
        )
        return raw if isinstance(raw, list) else raw.get("books", [])

    def ensure(self, book_id, force=False):
        _, _, source = resolve_textbook_entry(self.project, book_id, max_bytes=MAX_FULL_BOOK_BYTES)
        stat = source.stat()
        with self.store.connect() as db:
            db.row_factory = sqlite3.Row
            version = db.execute(
                "SELECT * FROM textbook_asset_versions WHERE book_id=?", (book_id,)
            ).fetchone()
            row = db.execute("SELECT * FROM textbook_books WHERE book_id=?", (book_id,)).fetchone()
            if (
                not force
                and row
                and version
                and version["size"] == stat.st_size
                and version["mtime_ns"] == stat.st_mtime_ns
            ):
                summary = _book_summary_from_row(row, cached=True)
            else:
                summary = index_textbook_full(
                    self.project,
                    db,
                    TextbookIndexRequest(bookId=book_id, consent=True, forceReindex=True),
                )
                db.execute(
                    "INSERT INTO textbook_asset_versions VALUES(?,?,?) ON "
                    "CONFLICT(book_id) DO UPDATE SET size=excluded.size,mtime_ns=excluded.mtime_ns",
                    (book_id, stat.st_size, stat.st_mtime_ns),
                )
            return summary | {"sharedLibrary": True, "libraryReady": not summary["ocrPageNumbers"]}

    def hydrate(self, target, book_id, force=False):
        summary = self.ensure(book_id, force=force)
        target.row_factory = sqlite3.Row
        ensure_textbook_index_schema(target)
        target.execute(
            "CREATE TABLE IF NOT EXISTS textbook_library_receipts (book_id TEXT PRIMARY "
            "KEY,version REAL NOT NULL)"
        )
        with self.store.connect() as source:
            source.row_factory = sqlite3.Row
            book = source.execute(
                "SELECT * FROM textbook_books WHERE book_id=?", (book_id,)
            ).fetchone()
            if not book:
                raise HTTPException(404, f"Không tìm thấy dữ liệu sách '{book_id}' trong thư viện.")
            receipt = target.execute(
                "SELECT version FROM textbook_library_receipts WHERE book_id=?", (book_id,)
            ).fetchone()
            existing = target.execute(
                "SELECT * FROM textbook_books WHERE book_id=?", (book_id,)
            ).fetchone()
            # Giữ riêng bản SGK mà giáo viên đã tự OCR/đối chiếu ở workspace của họ.
            has_jobs = target.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name='local_ocr_jobs'"
            ).fetchone()
            private = (
                has_jobs
                and target.execute(
                    "SELECT 1 FROM local_ocr_jobs j JOIN local_ocr_pages p ON "
                    "p.job_id=j.id WHERE j.book_id=? AND j.sha=? AND p.reviewed=1 LIMIT 1",
                    (book_id, book["file_sha256"]),
                ).fetchone()
            )
            # Bản OCR từ pipeline cũ chưa có local_ocr_jobs/biên nhận thư viện:
            # giữ riêng thay vì chép cache chung đè lên nội dung giáo viên đã xử lý.
            if existing and not receipt and existing["file_sha256"] == book["file_sha256"]:
                private = (
                    private
                    or target.execute(
                        "SELECT 1 FROM textbook_pages WHERE book_id=? AND ocr_done=1 LIMIT 1",
                        (book_id,),
                    ).fetchone()
                )
            if existing and private and not force:
                old = _book_summary_from_row(existing, cached=True)
                return old | {"sharedLibrary": False, "privateBookOverride": True}
            if existing and receipt and receipt[0] == book["indexed_at"]:
                return summary
            for table in [
                "textbook_chunks_fts",
                "textbook_chunks",
                "textbook_pages",
                "textbook_books",
            ]:
                target.execute(f"DELETE FROM {table} WHERE book_id=?", (book_id,))
            for table in [
                "textbook_books",
                "textbook_pages",
                "textbook_chunks",
                "textbook_chunks_fts",
            ]:
                rows = source.execute(
                    f"SELECT * FROM {table} WHERE book_id=?", (book_id,)
                ).fetchall()
                if not rows:
                    continue
                columns = list(rows[0].keys())
                marks = ",".join("?" for _ in columns)
                target.executemany(
                    f"INSERT INTO {table} ({','.join(columns)}) VALUES({marks})",
                    [tuple(row) for row in rows],
                )
            target.execute(
                "INSERT INTO textbook_library_receipts VALUES(?,?) ON CONFLICT(book_id) DO "
                "UPDATE SET version=excluded.version",
                (book_id, book["indexed_at"]),
            )
        return summary

    def read_pages(self, target, book_id, selection):
        summary = self.hydrate(target, book_id)
        numbers = page_numbers(str(selection), summary["totalPages"])
        marks = ",".join("?" for _ in numbers)
        rows = target.execute(
            f"SELECT * FROM textbook_pages WHERE book_id=? AND page_number IN ({marks}) "
            "ORDER BY page_number",
            [book_id, *numbers],
        ).fetchall()
        pages = [
            {
                "number": r["page_number"],
                "text": r["text"],
                "chapter": r["chapter"],
                "lesson": r["lesson"],
                "needsOCR": bool(r["needs_ocr"]),
                "needsReview": bool(r["needs_ocr"] or summary.get("privateBookOverride")),
                "method": "backend_textbook_library",
            }
            for r in rows
        ]
        with self.store.connect() as source:
            source.row_factory = sqlite3.Row
            ready = {
                r[0]
                for r in source.execute(
                    "SELECT page_number FROM textbook_pages WHERE book_id=? AND needs_ocr=0",
                    (book_id,),
                )
            }
            raw_pages = {}
            if source.execute(
                "SELECT 1 FROM sqlite_master WHERE name='local_ocr_pages'"
            ).fetchone():
                rows = source.execute(
                    "SELECT p.number,p.payload,p.reviewed FROM local_ocr_pages p "
                    "JOIN local_ocr_jobs j "
                    "ON p.job_id=j.id JOIN textbook_books b ON b.book_id=j.book_id "
                    "WHERE j.book_id=? AND j.sha=b.file_sha256 "
                    "AND coalesce(json_extract(p.payload,'$.needsOCR'),0)=0 ORDER BY j.rowid",
                    (book_id,),
                )
                for row in rows:
                    ready.add(row["number"])
                    if row["number"] in numbers:
                        raw_pages[row["number"]] = json.loads(row["payload"]) | {
                            "reviewed": bool(row["reviewed"])
                        }
        for i, page in enumerate(pages):
            raw = raw_pages.get(page["number"])
            if (
                raw
                and raw.get("reviewed")
                and normalize_page_text(raw.get("text", "")) == page["text"]
            ):
                # Chỉ dùng bố cục đã đối chiếu nếu nội dung vẫn khớp bản mặc định.
                pages[i] = page | {
                    "text": raw["text"],
                    "blocks": raw.get("blocks", []),
                    "reviewedBy": raw.get("reviewedBy", ""),
                    "sourceCorrections": raw.get("sourceCorrections", []),
                }
            if page["needsOCR"] and page["number"] in raw_pages:
                pages[i] = raw_pages[page["number"]] | {
                    "needsReview": True,
                    "teacherReviewed": False,
                }
        return summary | {
            "selectedPages": numbers,
            "pages": pages,
            "readPages": len(ready),
            "readComplete": len(ready) == summary["totalPages"],
        }

    def select_chapters(self, target, book_id, titles):
        if (
            not isinstance(titles, list)
            or not titles
            or len(titles) > 100
            or any(not isinstance(t, str) for t in titles)
        ):
            raise HTTPException(400, "Chọn chương có trong mục lục sách.")
        summary = self.hydrate(target, book_id)
        chapters = {c["title"]: c for c in summary["chapters"]}
        if any(t not in chapters for t in titles):
            raise HTTPException(
                409, "Mục lục sách đã thay đổi hoặc chưa được chuẩn bị. Chọn lại sách."
            )
        numbers = set()
        for title in titles:
            chapter = chapters[title]
            numbers.update(range(chapter["pageStart"], chapter["pageEnd"] + 1))
        private_reviewed = set()
        if (
            summary.get("privateBookOverride")
            and target.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name='local_ocr_pages'"
            ).fetchone()
        ):
            private_reviewed = {
                r[0]
                for r in target.execute(
                    "SELECT p.number FROM local_ocr_pages p JOIN local_ocr_jobs j ON "
                    "p.job_id=j.id WHERE j.book_id=? AND j.sha=(SELECT file_sha256 "
                    "FROM textbook_books WHERE book_id=?) AND p.reviewed=1",
                    (book_id, book_id),
                )
            }
        pages = []
        for row in target.execute(
            "SELECT * FROM textbook_pages WHERE book_id=? ORDER BY page_number", (book_id,)
        ):
            if row["page_number"] not in numbers:
                continue
            pending = bool(
                summary.get("privateBookOverride")
                and row["ocr_done"]
                and row["page_number"] not in private_reviewed
            )
            pages.append(
                {
                    "number": row["page_number"],
                    "text": row["text"],
                    "chapter": row["chapter"],
                    "lesson": row["lesson"],
                    "needsOCR": bool(row["needs_ocr"]),
                    "needsReview": pending,
                    "method": "backend_textbook_library",
                }
            )
        return {
            **summary,
            "selectedChapters": list(dict.fromkeys(titles)),
            "selectedPages": sorted(numbers),
            "pages": pages,
        }
