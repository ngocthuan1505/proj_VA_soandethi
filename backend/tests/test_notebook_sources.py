"""Nguồn link notebook: fixture mạng, không truy cập dịch vụ thật."""

import asyncio
import base64
import io
import zipfile

import httpx
import pytest
from fastapi import HTTPException

from mach_backend import notebook_sources
from mach_backend.local_documents import extract_text


def data_url(data: bytes) -> str:
    return "data:application/octet-stream;base64," + base64.b64encode(data).decode("ascii")


def xlsx_fixture() -> bytes:
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w") as archive:
        archive.writestr(
            "xl/workbook.xml",
            '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            '<sheets><sheet name="Bai 1" sheetId="1" r:id="rId1"/></sheets></workbook>',
        )
        archive.writestr(
            "xl/_rels/workbook.xml.rels",
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
        )
        archive.writestr(
            "xl/sharedStrings.xml",
            '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            "<si><t>Chủ đề</t></si><si><t>Hàm số</t></si></sst>",
        )
        archive.writestr(
            "xl/worksheets/sheet1.xml",
            '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            '<sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s">'
            '<v>1</v></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>Bài 1</t>'
            '</is></c><c r="B2"><v>42</v></c></row></sheetData></worksheet>',
        )
    return output.getvalue()


def test_excel_workbook_extracts_readable_sheet_pages():
    extracted = extract_text("nguon.xlsx", data_url(xlsx_fixture()))
    assert extracted["method"] == "python_local_text"
    assert extracted["pages"] == [
        {"number": 1, "title": "Bai 1", "text": "Chủ đề\tHàm số\nBài 1\t42"}
    ]


def test_google_doc_public_export_is_read_as_source(monkeypatch):
    requests = []

    async def fetch(url, **_kwargs):
        requests.append(str(url))
        return httpx.URL(str(url)), "text/plain; charset=utf-8", "Nội dung bài học".encode()

    monkeypatch.setattr(notebook_sources, "_fetch", fetch)
    result = asyncio.run(
        notebook_sources.read_notebook_source(
            "https://docs.google.com/document/d/abcdefgh12345678/edit", True
        )
    )
    assert requests[0].endswith("/export?format=txt")
    assert result["sourceType"] == "google_doc"
    assert result["pages"][0]["text"] == "Nội dung bài học"


def test_private_google_document_returns_permission_guidance(monkeypatch):
    async def fetch(url, **_kwargs):
        return httpx.URL(str(url)), "text/html", b"Sign in"

    monkeypatch.setattr(notebook_sources, "_fetch", fetch)
    with pytest.raises(HTTPException, match="Bất kỳ ai") as error:
        asyncio.run(
            notebook_sources.read_notebook_source(
                "https://docs.google.com/document/d/abcdefgh12345678/edit", True
            )
        )
    assert error.value.status_code == 403


def test_youtube_public_captions_are_imported_as_transcript(monkeypatch):
    calls = []
    page = (
        '<meta name="title" content="Bài học thử">'
        'ytInitialPlayerResponse = {"captions":{"playerCaptionsTracklistRenderer":'
        '{"captionTracks":[{"languageCode":"vi","baseUrl":"https://www.youtube.com/api/timedtext?v=abcdefghijk"}]}}};'
    ).encode()

    async def fetch(url, **_kwargs):
        calls.append(str(url))
        if "timedtext" in str(url):
            captions = "<transcript><text>Xin chào</text><text>lớp học</text></transcript>"
            return httpx.URL(str(url)), "text/xml", captions.encode()
        return httpx.URL(str(url)), "text/html", page

    monkeypatch.setattr(notebook_sources, "_fetch", fetch)
    result = asyncio.run(
        notebook_sources.read_notebook_source("https://youtu.be/abcdefghijk", True)
    )
    assert result["sourceType"] == "youtube"
    assert result["title"] == "Bài học thử"
    assert result["pages"][0]["text"] == "Xin chào\nlớp học"
    assert len(calls) == 2


def test_youtube_without_public_captions_is_explained(monkeypatch):
    async def fetch(url, **_kwargs):
        return httpx.URL(str(url)), "text/html", b"<html>no captions</html>"

    monkeypatch.setattr(notebook_sources, "_fetch", fetch)
    with pytest.raises(HTTPException, match="không có phụ đề") as error:
        asyncio.run(notebook_sources.read_notebook_source("https://youtu.be/abcdefghijk", True))
    assert error.value.status_code == 422


def test_notebook_source_api_requires_consent_and_returns_selected_source_pages(
    tmp_path, monkeypatch
):
    from fastapi.testclient import TestClient

    from mach_backend import local_workspace

    async def read_source(url, consent):
        assert url == "https://example.com/lesson"
        assert consent is True
        return {
            "title": "Bài học fixture",
            "url": url,
            "sourceType": "web",
            "pages": [{"number": 1, "text": "Nội dung nguồn"}],
        }

    with TestClient(
        local_workspace.create_app(tmp_path), headers={"Origin": "http://testserver"}
    ) as client:
        blocked = client.post("/api/notebook/source", json={"url": "https://example.com/lesson"})
        assert blocked.status_code == 400
        monkeypatch.setattr(local_workspace, "read_notebook_source", read_source)
        response = client.post(
            "/api/notebook/source",
            json={"url": "https://example.com/lesson", "consent": True},
        )
    assert response.status_code == 200
    assert response.json()["pages"][0]["text"] == "Nội dung nguồn"


@pytest.mark.parametrize(
    "url,media_type",
    [
        ("https://example.com/book.pdf", "application/pdf"),
        ("https://example.com/download", "application/pdf"),
        ("https://drive.google.com/file/d/abcdefgh12345678/view", "application/pdf"),
        (
            "https://example.com/book.docx",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        ),
    ],
)
def test_document_extraction_leaves_event_loop_free(monkeypatch, url, media_type):
    import threading

    started, release = threading.Event(), threading.Event()

    async def fetch(target, **kwargs):
        return httpx.URL(str(target)), media_type, b"%PDF-fixture"

    def slow_pages(*args, **kwargs):
        started.set()
        assert release.wait(3), "Extraction blocked the event loop"
        return [{"number": 1, "text": "Nội dung"}]

    def slow_extract(*args, **kwargs):
        return {"pages": slow_pages()}

    monkeypatch.setattr(notebook_sources, "_fetch", fetch)
    monkeypatch.setattr(notebook_sources, "pdf_pages", slow_pages)
    monkeypatch.setattr(notebook_sources, "extract_text", slow_extract)

    async def scenario():
        task = asyncio.create_task(notebook_sources.read_notebook_source(url, True))
        try:
            for _ in range(200):
                if started.is_set():
                    break
                await asyncio.sleep(0.005)
            assert started.is_set()
            assert not task.done()
        finally:
            release.set()
            await task
        assert (await task)["pages"][0]["text"] == "Nội dung"

    asyncio.run(scenario())


@pytest.mark.parametrize(
    "media_type,body",
    [
        ("application/pdf", b"fixture"),
        ("application/octet-stream", b"%PDF-fixture"),
    ],
)
@pytest.mark.parametrize("pages", [[], [{"number": 1, "text": "  \n"}]])
def test_pdf_without_extension_requires_readable_text(monkeypatch, media_type, body, pages):
    async def fetch(url, **kwargs):
        return httpx.URL(str(url)), media_type, body

    monkeypatch.setattr(notebook_sources, "_fetch", fetch)
    monkeypatch.setattr(notebook_sources, "pdf_pages", lambda *args, **kwargs: pages)
    with pytest.raises(HTTPException, match="OCR") as error:
        asyncio.run(notebook_sources.read_notebook_source("https://example.com/download", True))
    assert error.value.status_code == 422


@pytest.mark.parametrize("url", ["https://example.com/download", "https://example.com/lesson.md"])
def test_markdown_source_preserves_text_and_uses_normal_consent(monkeypatch, url):
    content = "# Bài học\n\n**Định nghĩa** và $x^2$."

    async def fetch(target, **kwargs):
        return httpx.URL(str(target)), "text/markdown; charset=utf-8", content.encode()

    monkeypatch.setattr(notebook_sources, "_fetch", fetch)
    result = asyncio.run(notebook_sources.read_notebook_source(url, True))
    assert result["pages"][0]["text"] == content
    with pytest.raises(HTTPException) as error:
        asyncio.run(notebook_sources.read_notebook_source(url, False))
    assert error.value.status_code == 400
