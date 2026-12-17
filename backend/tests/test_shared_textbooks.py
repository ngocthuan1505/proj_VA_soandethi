import asyncio
import base64
import json

from pypdf import PdfWriter

from mach_backend.local_ocr_jobs import LocalOcrJobs
from mach_backend.shared_textbooks import SharedTextbooks
from mach_backend.workspace_store import WorkspaceStore


def make_library(tmp_path):
    project = tmp_path / "project"
    books = project / "assets" / "textbooks"
    books.mkdir(parents=True)
    writer = PdfWriter()
    for _ in range(4):
        writer.add_blank_page(width=200, height=200)
    writer.write(books / "book.pdf")
    (project / "assets" / "textbook-catalog.json").write_text(
        json.dumps(
            {
                "books": [
                    {"id": "book", "title": "SGK fixture", "fileUrl": "/assets/textbooks/book.pdf"}
                ]
            }
        ),
        encoding="utf-8",
    )
    return project, SharedTextbooks(project, tmp_path / "shared")


def test_private_document_batches_persist_and_confirm_only_selected(tmp_path, monkeypatch):
    store = WorkspaceStore(tmp_path / "user")
    writer = PdfWriter()
    for _ in range(5):
        writer.add_blank_page(width=200, height=200)
    pdf = tmp_path / "private.pdf"
    writer.write(pdf)
    store.put(
        "file:private", "data:application/pdf;base64," + base64.b64encode(pdf.read_bytes()).decode()
    )
    called = []

    async def fake(source, numbers, workdir):
        called.append(numbers)
        for number in numbers:
            yield {
                "number": number,
                "text": f"Nội dung riêng trang {number}, đã đọc local.",
                "needsOCR": False,
                "needsReview": True,
            }

    monkeypatch.setattr("mach_backend.local_ocr_jobs.marker_pages", fake)

    async def check():
        jobs = LocalOcrJobs(store, tmp_path / "user", tmp_path)
        job = await jobs.start({"fileId": "private", "name": "private.pdf", "batchSize": 2})
        job_id = job["id"]
        await jobs.tasks[job_id]
        status = jobs.status(job_id)
        assert (
            status["percentRead"] == 40
            and status["status"] == "paused"
            and status["batchPages"] == [1, 2]
        )
        jobs.launch(job_id)  # GET cũ không được tự chạy tiếp khi lượt đã paused.
        assert job_id not in jobs.tasks
        assert jobs.status(job_id)["pagesReady"] == 2
        jobs.review(job_id, 1, "Nội dung đã đối chiếu trang 1.")
        result = jobs.confirm(job_id, [1])
        assert result["selectedPages"] == [1] and result["totalPages"] == 5
        assert [p["number"] for p in result["pages"]] == [1]
        # Khởi tạo lại manager mô phỏng khởi động lại backend, giữ cả kết quả và bản duyệt.
        resumed = LocalOcrJobs(store, tmp_path / "user", tmp_path)

        def no_reparse(*args):
            raise AssertionError("Không phân tích lại cả PDF khi đọc đợt kế tiếp")

        monkeypatch.setattr("mach_backend.local_ocr_jobs.read_pdf_pages", no_reparse)

        async def batch(body):
            resumed.configure_batch(job_id, body)
            with store.connect() as db:
                db.execute(
                    "UPDATE local_ocr_jobs SET status='queued',cancelled=0 WHERE id=?", (job_id,)
                )
            resumed.launch(job_id)
            await resumed.tasks[job_id]

        await batch({"pageRange": "4-5", "batchSize": 1})
        assert resumed.status(job_id)["percentRead"] == 60
        await batch({"pageRange": "4-5", "batchSize": 1})
        assert resumed.status(job_id)["percentRead"] == 80
        await batch({"batchSize": 2})
        assert resumed.status(job_id)["percentRead"] == 100
        assert called == [[1, 2], [4], [5], [3]]
        assert resumed.page(job_id, 1)["text"] == "Nội dung đã đối chiếu trang 1."

    asyncio.run(check())


def test_shared_sgk_keeps_unread_chapter_pages_and_is_reused(tmp_path, monkeypatch):
    project, library = make_library(tmp_path)
    original = __import__(
        "mach_backend.shared_textbooks", fromlist=["index_textbook_full"]
    ).index_textbook_full
    calls = []

    def counted(*args):
        calls.append(1)
        return original(*args)

    monkeypatch.setattr("mach_backend.shared_textbooks.index_textbook_full", counted)
    library.ensure("book")
    text = {
        1: "CHƯƠNG 1. SỐ HỌC\nNội dung phép cộng số tự nhiên để kiểm thử câu hỏi.",
        2: "Nội dung riêng của chương một: $2+3=5$, đã được quản trị viên đối chiếu.",
        3: "CHƯƠNG 2. HÌNH HỌC\nNội dung hình tam giác và góc để kiểm thử chương hai.",
        4: "Nội dung riêng chương hai, trang cuối sách vẫn cần đối chiếu.",
    }

    async def fake(source, numbers, workdir):
        for n in numbers:
            yield {"number": n, "text": text[n], "needsOCR": False, "needsReview": True}

    monkeypatch.setattr("mach_backend.local_ocr_jobs.marker_pages", fake)

    async def publish():
        jobs = LocalOcrJobs(library.store, library.directory, project)
        job = await jobs.start({"bookId": "book"})
        job_id = job["id"]
        await jobs.tasks[job_id]
        reader = WorkspaceStore(tmp_path / "reader-before-review")
        with reader.connect() as db:
            cached = library.read_pages(db, "book", "2")
        assert cached["readComplete"] and cached["readPages"] == 4
        assert not cached["libraryReady"]
        assert cached["pages"][0]["text"] == text[2]
        assert cached["pages"][0]["needsReview"] is True
        for number in [1, 3]:
            jobs.review(job_id, number, text[number])
        jobs.confirm(job_id, [1, 3])
        user = WorkspaceStore(tmp_path / "user")
        user.put("file:secret", "PRIVATE_DOCUMENT_NOT_SHARED")
        with user.connect() as db:
            result = library.hydrate(db, "book")
            first = result["chapters"][0]
            assert first["pageStart"] == 1 and first["pageEnd"] == 2
            selected = library.select_chapters(db, "book", [first["title"]])
            assert [p["number"] for p in selected["pages"]] == [1, 2]
            assert selected["pages"][1]["needsOCR"] is True
        jobs.review(job_id, 2, text[2])
        jobs.confirm(job_id, [2])
        for path in ["user", "other"]:
            target = WorkspaceStore(tmp_path / path)
            with target.connect() as db:
                result = library.hydrate(db, "book")
                first = result["chapters"][0]
                selected = library.select_chapters(db, "book", [first["title"]])
                assert all(not p["needsOCR"] and not p["needsReview"] for p in selected["pages"])
                assert [p["number"] for p in selected["pages"]] == [1, 2]
                assert all("chương hai" not in p["text"] for p in selected["pages"])
                second = library.select_chapters(db, "book", [result["chapters"][1]["title"]])
                assert second["pages"][1]["needsOCR"] is True
        assert library.store.get("file:secret")["value"] is None
        assert len(calls) == 1

    asyncio.run(publish())


def test_shared_library_permissions_and_trusted_catalog_only(tmp_path):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from mach_backend.shared_library_routes import install_shared_library

    _, library = make_library(tmp_path)
    role = {"admin": False}
    app = FastAPI()
    install_shared_library(app, library, lambda: role["admin"])
    with TestClient(app) as client:
        assert client.get("/api/textbook-library").status_code == 200
        for method, route, body in [
            ("POST", "/api/textbook-library/prepare", {}),
            ("POST", "/api/textbook-library/ocr", {"bookId": "book"}),
            ("GET", "/api/textbook-library/ocr/private-job", None),
            ("PUT", "/api/textbook-library/ocr/private-job/pages/1", {"text": "private"}),
        ]:
            assert client.request(method, route, json=body).status_code == 403
        role["admin"] = True
        response = client.post("/api/textbook-library/ocr", json={"fileId": "private"})
        assert response.status_code == 400
        assert (
            client.post("/api/textbook-library/prepare", json={"batchSize": 0}).status_code == 400
        )


def test_legacy_private_ocr_is_not_overwritten_by_shared_library(tmp_path):
    from mach_backend.textbook_index import (
        TextbookIndexRequest,
        index_textbook_full,
        update_textbook_pages_from_ocr,
    )

    project, library = make_library(tmp_path)
    user = WorkspaceStore(tmp_path / "legacy-user")
    with user.connect() as db:
        index_textbook_full(project, db, TextbookIndexRequest(bookId="book", consent=True))
        update_textbook_pages_from_ocr(
            db,
            "book",
            [
                {
                    "number": 1,
                    "text": "CHƯƠNG 1. NỘI DUNG RIÊNG\nBản OCR cũ của giáo viên cần giữ.",
                },
                {"number": 2, "text": "Nội dung riêng chưa có biên nhận của pipeline mới."},
            ],
        )
        result = library.hydrate(db, "book")
        assert result["privateBookOverride"] is True
        selected = library.select_chapters(db, "book", [result["chapters"][0]["title"]])
        assert "Nội dung riêng" in selected["pages"][1]["text"]
        assert selected["pages"][1]["needsReview"] is True
    with library.store.connect() as db:
        assert db.execute("SELECT text FROM textbook_pages WHERE page_number=2").fetchone()[0] == ""


def test_library_preparation_continues_after_unreadable_batch_without_publishing(
    tmp_path, monkeypatch
):
    from mach_backend.shared_library_routes import prepare_library

    _, library = make_library(tmp_path)
    batches = []

    async def fake(source, numbers, workdir):
        batches.append(numbers)
        for number in numbers:
            yield {
                "number": number,
                "text": "" if number == 1 else f"Nội dung trang {number}.",
                "needsOCR": number == 1,
                "needsReview": True,
            }

    monkeypatch.setattr("mach_backend.local_ocr_jobs.marker_pages", fake)
    result = asyncio.run(prepare_library(library, ["book"], ocr=True, batch_size=2))
    assert batches == [[1, 2], [3, 4]]
    assert result["books"][0]["status"] == "partial"
    assert result["books"][0]["readPages"] == 3
    assert result["books"][0]["needsReview"] is True
    with library.store.connect() as db:
        assert db.execute("SELECT sum(length(text)) FROM textbook_pages").fetchone()[0] == 0


def test_two_managers_cannot_run_the_same_book_job(tmp_path, monkeypatch):
    project, library = make_library(tmp_path)
    calls = []

    async def check():
        entered, release = asyncio.Event(), asyncio.Event()

        async def fake(source, numbers, workdir):
            calls.append(numbers)
            entered.set()
            await release.wait()
            yield {"number": 1, "text": "Nội dung thử khóa worker", "needsOCR": False}

        monkeypatch.setattr("mach_backend.local_ocr_jobs.marker_pages", fake)
        first = LocalOcrJobs(library.store, library.directory, project)
        second = LocalOcrJobs(library.store, library.directory, project)
        job = await first.start({"bookId": "book", "batchSize": 1})
        await entered.wait()
        second.launch(job["id"])
        await second.tasks[job["id"]]
        assert len(calls) == 1 and second.busy(job["id"])
        second.cancel(job["id"])
        assert second.busy(job["id"])
        release.set()
        await first.tasks[job["id"]]
        assert not second.busy(job["id"])

    asyncio.run(check())


def test_relative_library_paths_are_resolved_before_worker(tmp_path, monkeypatch):
    from pathlib import Path

    make_library(tmp_path)
    monkeypatch.chdir(tmp_path)
    library = SharedTextbooks(Path("project"), Path("relative-cache"))

    async def fake(source, numbers, workdir):
        assert source.is_absolute() and source.is_file()
        assert workdir.is_absolute()
        yield {"number": 1, "text": "Văn bản đã đọc từ tệp đúng đường dẫn.", "needsOCR": False}

    monkeypatch.setattr("mach_backend.local_ocr_jobs.marker_pages", fake)

    async def check():
        jobs = LocalOcrJobs(library.store, library.directory, library.project)
        job = await jobs.start({"bookId": "book", "batchSize": 1})
        await jobs.tasks[job["id"]]
        assert jobs.status(job["id"])["pagesReady"] == 1

    asyncio.run(check())


def test_reader_uses_stored_pages_without_starting_ocr(tmp_path, monkeypatch):
    from mach_backend.textbook_index import update_textbook_pages_from_ocr

    project, library = make_library(tmp_path)
    library.ensure("book")
    with library.store.connect() as db:
        db.row_factory = __import__("sqlite3").Row
        update_textbook_pages_from_ocr(
            db,
            "book",
            [
                {
                    "number": n,
                    "text": "Trang nguồn đã chuẩn bị với công thức $x^2$, đủ nội dung kiểm thử.",
                    "reviewed": True,
                }
                for n in range(1, 5)
            ],
        )

    def no_ocr(*args, **kwargs):
        raise AssertionError("Không được OCR lại SGK khi mở nguồn")

    monkeypatch.setattr(LocalOcrJobs, "start", no_ocr)
    user = WorkspaceStore(tmp_path / "user")
    with user.connect() as db:
        result = library.read_pages(db, "book", "3-4")
    assert result["libraryReady"] is True
    assert [p["number"] for p in result["pages"]] == [3, 4]
    assert all("$x^2$" in p["text"] for p in result["pages"])
    assert all(not p["needsOCR"] and not p["needsReview"] for p in result["pages"])


def test_verified_layout_requires_matching_text_and_reviewed_column(tmp_path):
    import sqlite3
    from uuid import uuid4

    from mach_backend.textbook_index import update_textbook_pages_from_ocr

    project, library = make_library(tmp_path)
    library.ensure("book")
    LocalOcrJobs(library.store, library.directory, project)
    text = "Nội dung đã đối chiếu với bản gốc, công thức $x^2=1$, giữ bố cục."
    job_id = str(uuid4())
    with library.store.connect() as db:
        db.row_factory = sqlite3.Row
        sha = db.execute("SELECT file_sha256 FROM textbook_books WHERE book_id='book'").fetchone()[
            0
        ]
        db.execute(
            "INSERT INTO local_ocr_jobs(id,sha,name,suffix,status,book_id) VALUES(?,?,?,?,?,?)",
            (job_id, sha, "SGK", ".pdf", "done", "book"),
        )
        payload = {
            "number": 1,
            "text": text,
            "blocks": [{"type": "Text", "text": text}],
            "sourceCorrections": [{"original": "x+1", "corrected": "y+1"}],
            "reviewed": True,
            "needsOCR": False,
        }
        db.execute(
            "INSERT INTO local_ocr_pages(job_id,number,payload,reviewed) VALUES(?,?,?,?)",
            (job_id, 1, json.dumps(payload), 0),
        )
        update_textbook_pages_from_ocr(db, "book", [payload])
    user = WorkspaceStore(tmp_path / "reader")
    with user.connect() as db:
        assert "blocks" not in library.read_pages(db, "book", 1)["pages"][0]
    with library.store.connect() as db:
        db.execute("UPDATE local_ocr_pages SET reviewed=1 WHERE job_id=?", (job_id,))
    with user.connect() as db:
        assert library.read_pages(db, "book", 1)["pages"][0]["blocks"] == payload["blocks"]
        assert (
            library.read_pages(db, "book", 1)["pages"][0]["sourceCorrections"]
            == payload["sourceCorrections"]
        )
    with library.store.connect() as db:
        payload["text"] = "OCR cũ không còn khớp bản đã xác minh"
        db.execute(
            "UPDATE local_ocr_pages SET payload=? WHERE job_id=?", (json.dumps(payload), job_id)
        )
    with user.connect() as db:
        assert "blocks" not in library.read_pages(db, "book", 1)["pages"][0]


def test_hydrate_forwards_force_and_raises_404_when_book_missing(tmp_path, monkeypatch):
    import pytest
    from fastapi import HTTPException

    _, library = make_library(tmp_path)
    seen = []
    orig_ensure = library.ensure

    def spy_ensure(book_id, force=False):
        seen.append((book_id, force))
        return orig_ensure(book_id, force=force)

    monkeypatch.setattr(library, "ensure", spy_ensure)
    user = WorkspaceStore(tmp_path / "reader-force")
    with user.connect() as db:
        library.hydrate(db, "book", force=True)
    assert seen == [("book", True)]

    monkeypatch.setattr(library, "ensure", lambda book_id, force=False: {})
    with user.connect() as db:
        with pytest.raises(HTTPException) as exc:
            library.hydrate(db, "missing")
        assert exc.value.status_code == 404
