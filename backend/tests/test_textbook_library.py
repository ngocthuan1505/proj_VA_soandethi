"""Đọc sách local theo trang; fixture PDF thật, không gọi AI/mạng."""

import json
from pathlib import Path

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

from mach_backend import local_workspace
from mach_backend.textbook_library import TextbookSourceRequest, page_numbers, read_textbook_source


def write_pdf(path: Path, texts: list[str], password: str = "") -> None:
    writer = PdfWriter()
    font = writer._add_object(
        DictionaryObject(
            {
                NameObject("/Type"): NameObject("/Font"),
                NameObject("/Subtype"): NameObject("/Type1"),
                NameObject("/BaseFont"): NameObject("/Helvetica"),
            }
        )
    )
    for text in texts:
        page = writer.add_blank_page(width=200, height=200)
        page[NameObject("/Resources")] = DictionaryObject(
            {NameObject("/Font"): DictionaryObject({NameObject("/F1"): font})}
        )
        stream = DecodedStreamObject()
        stream.set_data(f"BT /F1 12 Tf 10 100 Td ({text}) Tj ET".encode())
        page[NameObject("/Contents")] = writer._add_object(stream)
    if password:
        writer.encrypt(password)
    writer.write(path)


@pytest.fixture
def library(tmp_path):
    assets = tmp_path / "assets"
    books = assets / "textbooks"
    books.mkdir(parents=True)
    write_pdf(books / "book.pdf", ["Page one", "Page two", "Page three"])
    catalog = {
        "books": [{"id": "book", "title": "Fixture book", "fileUrl": "/assets/textbooks/book.pdf"}]
    }
    (assets / "textbook-catalog.json").write_text(json.dumps(catalog), encoding="utf-8")
    return tmp_path


def test_only_selected_pages_keep_original_numbers(library):
    result = read_textbook_source(
        library, TextbookSourceRequest(bookId="book", pages="3, 2-3", consent=True)
    )
    assert result["totalPages"] == 3
    assert result["selectedPages"] == [2, 3]
    assert [page["number"] for page in result["pages"]] == [2, 3]
    assert "Page two" in result["pages"][0]["text"]
    assert "Page one" not in str(result["pages"])
    assert result["fileUrl"] == "/assets/textbooks/book.pdf"


@pytest.mark.parametrize(
    "spec,total", [("0", 3), ("4", 3), ("2-1", 3), ("1-101", 101), ("abc", 3), ("1,", 3)]
)
def test_invalid_or_excessive_ranges(spec, total):
    with pytest.raises(HTTPException) as error:
        page_numbers(spec, total)
    assert error.value.status_code == 400


@pytest.mark.parametrize(
    "url",
    [
        "https://example.test/book.pdf",
        "/assets/textbooks/../outside.pdf",
        "/assets/textbooks/%2e%2e/outside.pdf",
        "/assets/textbooks/%5c..%5coutside.pdf",
    ],
)
def test_catalog_cannot_point_outside_library(library, url):
    (library / "assets/textbook-catalog.json").write_text(
        json.dumps({"books": [{"id": "book", "fileUrl": url}]}), encoding="utf-8"
    )
    with pytest.raises(HTTPException) as error:
        read_textbook_source(library, TextbookSourceRequest(bookId="book", pages="1", consent=True))
    assert error.value.status_code == 400


def test_requires_explicit_selection_and_known_book(library):
    with pytest.raises(HTTPException) as error:
        read_textbook_source(library, TextbookSourceRequest(bookId="book", pages="1"))
    assert error.value.status_code == 400
    with pytest.raises(HTTPException) as error:
        read_textbook_source(
            library, TextbookSourceRequest(bookId="missing", pages="1", consent=True)
        )
    assert error.value.status_code == 404


@pytest.mark.parametrize("kind", ["encrypted", "empty", "too-long", "large-file"])
def test_pdf_limits_are_enforced(library, kind):
    path = library / "assets/textbooks/book.pdf"
    if kind == "encrypted":
        write_pdf(path, ["Secret"], "secret")
    elif kind == "empty":
        write_pdf(path, [""])
    elif kind == "too-long":
        write_pdf(path, ["x" * 200001])
    else:
        with path.open("wb") as stream:
            stream.truncate(50 * 1024 * 1024 + 1)
    with pytest.raises(HTTPException) as error:
        read_textbook_source(library, TextbookSourceRequest(bookId="book", pages="1", consent=True))
    assert error.value.status_code in {413, 422}


def test_local_workspace_exposes_reader(library, monkeypatch, tmp_path):
    monkeypatch.setattr(local_workspace, "ROOT", library)
    app = local_workspace.create_app(tmp_path / "workspace")
    with TestClient(app, base_url="http://127.0.0.1") as client:
        response = client.post(
            "/api/notebook/textbook",
            headers={"Origin": "http://127.0.0.1"},
            json={"bookId": "book", "pages": "2-3", "consent": True},
        )
    assert response.status_code == 200, response.text
    assert response.json()["selectedPages"] == [2, 3]


def test_library_serves_pdf_ranges_and_cover_only_inside_books(library, monkeypatch, tmp_path):
    monkeypatch.setattr(local_workspace, "ROOT", library)
    (library / "assets/textbooks/cover.jpg").write_bytes(b"cover")
    (library / "assets/outside.pdf").write_bytes(b"private")
    app = local_workspace.create_app(tmp_path / "workspace")
    with TestClient(app, base_url="http://127.0.0.1") as client:
        response = client.get("/assets/textbooks/book.pdf", headers={"Range": "bytes=0-4"})
        assert response.status_code == 206
        assert response.content == b"%PDF-"
        assert client.get("/assets/textbooks/cover.jpg").status_code == 200
        assert client.get("/assets/outside.pdf").status_code == 404
