import asyncio
import base64
import json
import sqlite3
from pathlib import Path

import pytest
from fastapi import HTTPException
from pypdf import PdfWriter

from mach_backend.local_ocr_jobs import LocalOcrJobs
from mach_backend.marker_engine import MarkerError, marker_page, worker_environment
from mach_backend.textbook_index import TextbookSearchRequest, search_textbook_chunks
from mach_backend.workspace_store import WorkspaceStore


def test_marker_blocks_keep_math_table_and_no_duplicate_html():
    root = {
        "children": [
            {
                "block_type": "Page",
                "bbox": [0, 0, 600, 800],
                "children": [
                    {
                        "block_type": "Text",
                        "html": "<p>Tiếng Việt <math>x^2</math><script>bad()</script></p>",
                        "bbox": [1, 2, 3, 4],
                        "children": [{"html": "DUPLICATE"}],
                    },
                    {"block_type": "Table", "html": "<table><tr><td>A</td><td>B</td></tr></table>"},
                    {"block_type": "Equation", "html": '<math display="block">\\frac{1}{2}</math>'},
                ],
            }
        ]
    }
    page = marker_page(root, 8)
    assert page["number"] == 8 and page["needsReview"]
    assert "$x^2$" in page["text"] and "$$\\frac{1}{2}$$" in page["text"]
    assert "A\tB" in page["text"] and "DUPLICATE" not in page["text"]
    assert "bad()" not in page["text"]
    assert page["blocks"][0]["bbox"] == [1, 2, 3, 4]
    with pytest.raises(MarkerError):
        marker_page({"children": []}, 1)


def test_marker_environment_never_inherits_provider_keys(monkeypatch):
    for key in [
        "GEMINI_API_KEY",
        "OPENAI_API_KEY",
        "MACH_SECRETS_FILE",
        "HTTPS_PROXY",
        "GOOGLE_APPLICATION_CREDENTIALS",
    ]:
        monkeypatch.setenv(key, "secret")
    env = worker_environment()
    assert not any(
        key in env
        for key in [
            "GEMINI_API_KEY",
            "OPENAI_API_KEY",
            "MACH_SECRETS_FILE",
            "HTTPS_PROXY",
            "GOOGLE_APPLICATION_CREDENTIALS",
        ]
    )


def setup_jobs(tmp_path):
    store = WorkspaceStore(tmp_path)
    data = (Path(__file__).parents[2] / "tests/fixtures/ocr-de-toan-mau.png").read_bytes()
    store.put("file:fixture", "data:image/png;base64," + base64.b64encode(data).decode())
    return LocalOcrJobs(store, tmp_path, Path(__file__).parents[2]), store


def test_ocr_draft_review_then_confirm_and_cache(tmp_path, monkeypatch):
    async def fake(source, numbers, workdir):
        assert numbers == [1]
        yield {
            "number": 1,
            "text": "Câu 1. $2+3=5$",
            "needsOCR": False,
            "needsReview": True,
            "blocks": [{"text": "old"}],
        }

    monkeypatch.setattr("mach_backend.local_ocr_jobs.marker_pages", fake)

    async def check():
        jobs, store = setup_jobs(tmp_path)
        result = await jobs.start({"fileId": "fixture", "name": "fixture.png"})
        job_id = result["id"]
        await jobs.tasks[job_id]
        assert jobs.status(job_id)["status"] == "done"
        with pytest.raises(HTTPException) as blocked:
            jobs.confirm(job_id)
        assert blocked.value.status_code == 409
        assert store.get("state")["value"] is None
        page = jobs.review(job_id, 1, "Câu 1. $2+3=5$. Đã đối chiếu.")
        assert page["blocks"] == [] and page["teacherReviewed"] and page["reviewed"]
        confirmed = jobs.confirm(job_id)
        assert confirmed["needsReview"] is False and confirmed["sentToAI"] is False
        assert jobs.status(job_id)["needsTeacherReview"] is False
        assert confirmed["pages"][0]["text"] == page["text"]
        again = await jobs.start({"fileId": "fixture", "name": "fixture.png"})
        assert again["id"] == job_id
        # Mở lại cache vẫn được phép dù bốn lượt khác đang chiếm hàng chờ.
        with store.connect() as db:
            for i in range(4):
                db.execute(
                    "INSERT INTO local_ocr_jobs(id,sha,name,suffix,status) VALUES(?,?,?,?,?)",
                    (str(__import__("uuid").uuid4()), str(i), "queued fixture", ".png", "queued"),
                )
        cached = await jobs.start({"fileId": "fixture", "name": "fixture.png"})
        assert cached["id"] == job_id
        other = LocalOcrJobs(WorkspaceStore(tmp_path / "other"), tmp_path / "other", tmp_path)
        with pytest.raises(HTTPException) as absent:
            other.status(job_id)
        assert absent.value.status_code == 404

    asyncio.run(check())


def test_cancel_keeps_completed_pages_and_restart_requires_review(tmp_path, monkeypatch):
    entered = None

    async def fake(source, numbers, workdir):
        entered.set()
        await asyncio.Event().wait()
        yield {}

    monkeypatch.setattr("mach_backend.local_ocr_jobs.marker_pages", fake)

    async def check():
        nonlocal entered
        entered = asyncio.Event()
        jobs, _ = setup_jobs(tmp_path)
        result = await jobs.start({"fileId": "fixture", "name": "fixture.png"})
        job_id = result["id"]
        await entered.wait()
        task = jobs.tasks[job_id]
        jobs.cancel(job_id)
        await task
        assert jobs.status(job_id)["status"] == "cancelled"
        with pytest.raises(HTTPException):
            jobs.confirm(job_id)

    asyncio.run(check())


def test_full_book_over_100_pages_requires_review_and_updates_index(tmp_path, monkeypatch):
    project = tmp_path / "project"
    assets = project / "assets"
    books = assets / "textbooks"
    books.mkdir(parents=True)
    writer = PdfWriter()
    for _ in range(101):
        writer.add_blank_page(width=200, height=200)
    writer.write(books / "book.pdf")
    (assets / "textbook-catalog.json").write_text(
        json.dumps(
            {
                "books": [
                    {"id": "book", "title": "SGK kiểm thử", "fileUrl": "/assets/textbooks/book.pdf"}
                ]
            }
        ),
        encoding="utf-8",
    )
    text = "Nội dung chương kiểm thử: phép cộng các số tự nhiên, $2+3=5$, giữ đúng số trang gốc."

    async def fake(source, numbers, workdir):
        assert numbers == list(range(1, 102))
        for number in numbers:
            yield {
                "number": number,
                "text": text,
                "needsOCR": False,
                "needsReview": True,
                "method": "marker_local",
            }

    monkeypatch.setattr("mach_backend.local_ocr_jobs.marker_pages", fake)

    async def check():
        store = WorkspaceStore(tmp_path / "data")
        jobs = LocalOcrJobs(store, tmp_path / "data", project)
        result = await jobs.start({"bookId": "book"})
        job_id = result["id"]
        await jobs.tasks[job_id]
        with monkeypatch.context() as cached:

            def no_copy(*args, **kwargs):
                pytest.fail("Cached textbook must not be copied again")

            cached.setattr("mach_backend.local_ocr_jobs.shutil.copyfile", no_copy)
            assert (await jobs.start({"bookId": "book"}))["id"] == job_id

        assert jobs.status(job_id)["totalPages"] == 101
        with pytest.raises(HTTPException):
            jobs.confirm(job_id)
        for number in range(1, 102):
            jobs.review(job_id, number, text)
        confirmed = await asyncio.to_thread(jobs.confirm, job_id)
        assert len(confirmed["pages"]) == 101 and confirmed["fullBookIndexed"] is True
        with store.connect() as db:
            db.row_factory = sqlite3.Row
            found = search_textbook_chunks(
                db,
                TextbookSearchRequest(bookId="book", query="phép cộng", excludeFrontMatter=False),
            )
        assert found["chunks"]

    asyncio.run(check())


def test_manual_review_can_finish_failed_page(tmp_path, monkeypatch):
    async def fake(source, numbers, workdir):
        yield {
            "number": 1,
            "text": "",
            "needsOCR": True,
            "needsReview": True,
            "method": "marker_local",
        }

    monkeypatch.setattr("mach_backend.local_ocr_jobs.marker_pages", fake)

    async def check():
        jobs, _ = setup_jobs(tmp_path)
        result = await jobs.start({"fileId": "fixture", "name": "Đã đổi tên"})
        job_id = result["id"]
        await jobs.tasks[job_id]
        assert jobs.status(job_id)["status"] == "failed"
        jobs.review(job_id, 1, "Nội dung đã gõ đối chiếu từ trang gốc.")
        assert jobs.status(job_id)["status"] == "done"
        assert jobs.confirm(job_id)["pages"][0]["text"] == "Nội dung đã gõ đối chiếu từ trang gốc."

    asyncio.run(check())


def test_html_sup_sub_are_not_lost():
    page = marker_page(
        {
            "children": [
                {
                    "block_type": "Page",
                    "children": [
                        {"block_type": "Text", "html": "<p>x<sup>2</sup> và H<sub>2</sub>O</p>"}
                    ],
                }
            ]
        },
        1,
    )
    assert "x^{2}" in page["text"] and "H_{2}O" in page["text"]


def test_worker_continues_after_one_bad_page(monkeypatch, capsys):
    import sys
    from types import ModuleType, SimpleNamespace

    from mach_backend import marker_worker

    modules = [
        "marker",
        "marker.config",
        "marker.config.parser",
        "marker.converters",
        "marker.converters.pdf",
        "marker.models",
    ]
    for name in modules:
        monkeypatch.setitem(sys.modules, name, ModuleType(name))

    class Parser:
        def __init__(self, config):
            self.config = config

        def generate_config_dict(self):
            return self.config

        def get_processors(self):
            return []

        def get_renderer(self):
            return object()

    class Converter:
        def __init__(self, **kwargs):
            self.config = kwargs["config"]

        def __call__(self, source):
            if self.config["page_range"] == "0":
                raise ValueError("bad page")
            return SimpleNamespace(
                model_dump=lambda: {"children": [{"block_type": "Page", "html": "Trang hai"}]}
            )

    sys.modules["marker.config.parser"].ConfigParser = Parser
    sys.modules["marker.converters.pdf"].PdfConverter = Converter
    sys.modules["marker.models"].create_model_dict = lambda **kw: {}
    released = []
    sys.modules["marker.models"].shutdown_models = lambda models: released.append(True)
    monkeypatch.setattr(marker_worker, "version", lambda package: "2.2.1")
    monkeypatch.setattr(sys, "argv", ["worker", "fixture.pdf", "[1,2]"])
    marker_worker.main()
    events = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    assert [e["page"] for e in events] == [1, 2]
    assert events[0]["result"]["children"] == [] and events[1]["result"]["children"]
    assert released == [True]


def test_raw_result_keeps_review_gate_and_unread_page_placeholders(tmp_path, monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from mach_backend.local_ocr_jobs import register_local_ocr

    store = WorkspaceStore(tmp_path)
    pdf = tmp_path / "source.pdf"
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    writer.add_blank_page(width=200, height=200)
    writer.write(pdf)
    store.put(
        "file:raw", "data:application/pdf;base64," + base64.b64encode(pdf.read_bytes()).decode()
    )
    jobs = LocalOcrJobs(store, tmp_path, tmp_path)

    async def fake(source, numbers, workdir):
        yield {
            "number": 1,
            "text": "Nội dung tự đọc vẫn chờ giáo viên đối chiếu.",
            "needsOCR": False,
            "needsReview": True,
        }

    monkeypatch.setattr("mach_backend.local_ocr_jobs.marker_pages", fake)

    async def read():
        state = await jobs.start({"fileId": "raw", "name": "raw.pdf", "batchSize": 1})
        await jobs.tasks[state["id"]]
        return state["id"]

    job_id = asyncio.run(read())
    app = FastAPI()
    register_local_ocr(app, store, tmp_path, tmp_path, jobs=jobs)
    with TestClient(app) as client:
        response = client.get(f"/api/local-ocr/{job_id}/result")
        assert response.status_code == 200
        result = response.json()
        assert len(result["pages"]) == 2 and result["needsReview"] is True
        assert result["pages"][0]["needsReview"] is True
        assert result["pages"][1]["needsOCR"] is True
        assert client.post(f"/api/local-ocr/{job_id}/confirm", json={}).status_code == 409
    other = FastAPI()
    register_local_ocr(other, WorkspaceStore(tmp_path / "other"), tmp_path / "other", tmp_path)
    with TestClient(other) as client:
        assert client.get(f"/api/local-ocr/{job_id}/result").status_code == 404


@pytest.mark.parametrize(
    "raw", [{"children": [None]}, {"children": [{"block_type": "Page", "children": [None]}]}]
)
def test_marker_rejects_malformed_tree(raw):
    with pytest.raises(MarkerError):
        marker_page(raw, 1)


def test_invalid_batch_does_not_create_job_or_copy(tmp_path):
    async def check():
        jobs, store = setup_jobs(tmp_path)
        for body in ({"batchSize": -1}, {"pageRange": "invalid"}):
            with pytest.raises(HTTPException):
                await jobs.start({"fileId": "fixture", "name": "fixture.png", **body})
        with store.connect() as db:
            assert db.execute("SELECT count(*) FROM local_ocr_jobs").fetchone()[0] == 0
        assert not jobs.root.exists()

    asyncio.run(check())


def test_marker_preserves_explicit_equations_and_normalizes_vietnamese():
    result = marker_page(
        {
            "children": [
                {
                    "block_type": "Page",
                    "children": [
                        {"block_type": "Text", "html": "<p>Gia\u0309i <math>$x^2$</math></p>"},
                        {"block_type": "Equation", "html": "<p>45^{\\circ} + m360^{\\circ}</p>"},
                    ],
                }
            ]
        },
        1,
    )
    assert "Giải $x^2$" in result["text"]
    assert "$$x^2$$" not in result["text"]
    assert "$$45^{\\circ} + m360^{\\circ}$$" in result["text"]
    assert result["needsReview"] is True
