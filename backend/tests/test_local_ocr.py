import asyncio
import base64
from pathlib import Path

import pytest
from fastapi import HTTPException

from mach_backend.local_ocr_jobs import LocalOcrJobs
from mach_backend.marker_engine import MarkerError, marker_page, worker_environment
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
        assert page["blocks"] == [] and page["teacherReviewed"]
        confirmed = jobs.confirm(job_id)
        assert confirmed["needsReview"] is False and confirmed["sentToAI"] is False
        assert confirmed["pages"][0]["text"] == page["text"]
        again = await jobs.start({"fileId": "fixture", "name": "fixture.png"})
        assert again["id"] == job_id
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
