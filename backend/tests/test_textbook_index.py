"""Kiểm thử lập chỉ mục 100% trang SGK PDF, công thức toán, FTS5 và hậu kiểm citation."""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path

from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

from mach_backend.textbook_index import (
    TextbookIndexRequest,
    TextbookSearchRequest,
    index_textbook_full,
    search_textbook_chunks,
    update_textbook_pages_from_ocr,
    verify_textbook_citation,
)


def _escape_pdf_text(text: str) -> str:
    return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _make_pdf(path: Path, page_texts: list[str]) -> None:
    writer = PdfWriter()
    for text in page_texts:
        page = writer.add_blank_page(width=595, height=842)
        if text:
            font = DictionaryObject(
                {
                    NameObject("/Type"): NameObject("/Font"),
                    NameObject("/Subtype"): NameObject("/Type1"),
                    NameObject("/BaseFont"): NameObject("/Helvetica"),
                }
            )
            page[NameObject("/Resources")] = DictionaryObject(
                {
                    NameObject("/Font"): DictionaryObject(
                        {NameObject("/F1"): writer._add_object(font)}
                    )
                }
            )
            lines = [ln for ln in text.split("\n") if ln.strip()]
            ops = ["BT", "/F1 12 Tf", "40 780 Td", "16 TL"]
            for idx, ln in enumerate(lines):
                safe = _escape_pdf_text(ln.encode("ascii", "ignore").decode("ascii"))
                ops.append(f"({safe}) Tj" if idx == 0 else f"T* ({safe}) Tj")
            ops.append("ET")
            stream = DecodedStreamObject()
            stream.set_data("\n".join(ops).encode("latin-1"))
            page[NameObject("/Contents")] = writer._add_object(stream)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("wb") as fh:
        writer.write(fh)


def _make_catalog(root: Path, book_id: str, filename: str, total_pages: int) -> None:
    assets = root / "assets"
    assets.mkdir(parents=True, exist_ok=True)
    catalog = {
        "books": [
            {
                "id": book_id,
                "title": "Toan 12 Tap 1",
                "fileUrl": f"/assets/textbooks/{filename}",
                "pageCount": total_pages,
            }
        ]
    }
    (assets / "textbook-catalog.json").write_text(
        json.dumps(catalog, ensure_ascii=False), encoding="utf-8"
    )


def test_index_full_book_125_pages_formulas_fts5_and_ocr(tmp_path: Path) -> None:
    pages: list[str] = []
    # Page 1: front matter / copyright
    pages.append("ISBN 978-604-0-00001\nCopyright All rights reserved\nTong chu bien")
    # Pages 2..125 (125 pages total > old 100-page cap)
    for num in range(2, 126):
        if num == 5:
            pages.append(
                "CHUONG 1. UNG DUNG DAO HAM\n"
                "Bai 1. Tinh don dieu cua ham so\n"
                "Cho ham so f(x) = x^3 - 3x + 2. Ta co f'(x) = 3x^2 - 3."
            )
        elif num == 60:
            pages.append("")  # Scanned/image-only page -> needs OCR
        elif num == 118:
            pages.append(
                "CHUONG 4. NGUYEN HAM VA TICH PHAN\n"
                "Bai 2. Tich phan xac dinh\n"
                "Cong thuc Newton-Leibniz: $I = \\int_a^b f(x) dx = F(b) - F(a)$ voi f(x) lien tuc."
            )
        else:
            pages.append(
                f"Noi dung trang {num}: Ly thuyet va bai tap luyen tap cho hoc sinh lop 12 "
                f"voi ham so y = 2x + {num}."
            )

    pdf_path = tmp_path / "assets/textbooks/toan12.pdf"
    _make_pdf(pdf_path, pages)
    _make_catalog(tmp_path, "toan-12-t1", "toan12.pdf", len(pages))

    db = sqlite3.connect(":memory:")
    db.row_factory = sqlite3.Row

    # 1. Index 100% of 125 pages
    res = index_textbook_full(tmp_path, db, TextbookIndexRequest(bookId="toan-12-t1", consent=True))
    assert res["fullBookIndexed"] is True
    assert res["cached"] is False
    assert res["totalPages"] == 125
    assert 60 in res["ocrPageNumbers"]
    assert res["chunkCount"] >= 120
    assert res["formulaChunkCount"] >= 2
    assert len(res["chapters"]) >= 2

    # 2. Second call hits SHA-256 cache immediately
    cached = index_textbook_full(
        tmp_path, db, TextbookIndexRequest(bookId="toan-12-t1", consent=True)
    )
    assert cached["cached"] is True
    assert cached["totalPages"] == 125

    # 3. FTS5 search retrieves exact chunk on page 118 (beyond page 100!) with formula & citation
    found = search_textbook_chunks(
        db,
        TextbookSearchRequest(bookId="toan-12-t1", query="Newton Leibniz tich phan", limit=5),
    )
    assert found["chunks"]
    top = found["chunks"][0]
    assert top["page"] == 118
    assert "\\int_a^b" in top["text"]
    assert top["formulaCount"] >= 1
    assert "Trang 118" in top["location"]
    assert top["chunkId"].startswith("tb:toan-12-t1:p118:")

    # 4. Citation verification confirms real quote and rejects wrong page/fabricated quote
    assert verify_textbook_citation(db, "toan-12-t1", 118, "Cong thuc Newton-Leibniz") is True
    assert verify_textbook_citation(db, "toan-12-t1", 5, "Cong thuc Newton-Leibniz") is False
    assert verify_textbook_citation(db, "toan-12-t1", 118, "Doan trich khong ton tai") is False

    # 5. OCR update upgrades scanned page 60 with LaTeX formula and makes it immediately searchable
    updated = update_textbook_pages_from_ocr(
        db,
        "toan-12-t1",
        [
            {
                "number": 60,
                "text": "Bai 3. Tiem can ngang: $\\lim_{x \\to +\\infty} \\frac{2x-1}{x+3} = 2$.",
            }
        ],
    )
    assert 60 not in updated["ocrPageNumbers"]
    assert updated["ocrUpdatedPages"] == [60]
    ocr_found = search_textbook_chunks(
        db,
        TextbookSearchRequest(bookId="toan-12-t1", query="tiem can ngang", limit=5),
    )
    assert any(ch["page"] == 60 and "\\frac{2x-1}{x+3}" in ch["text"] for ch in ocr_found["chunks"])


def test_textbook_index_with_workspace_store_default_tuple_connection(tmp_path: Path) -> None:
    """Regression test: WorkspaceStore.connect() uses default tuple row_factory (None)."""
    from mach_backend.textbook_index import normalize_page_text
    from mach_backend.workspace_store import WorkspaceStore

    pages = [
        "CHUONG 1. HAM SO LUONG GIAC\nBai 1. Gia tri luong giac sin(x)^2 + cos(x)^2 = 1.",
        "",  # Scanned page
    ]
    _make_pdf(tmp_path / "assets/textbooks/toan11.pdf", pages)
    _make_catalog(tmp_path, "sgk-toan-11-tap-1-kntt", "toan11.pdf", len(pages))

    store = WorkspaceStore(tmp_path / "workspace.db")

    # 1. Fresh connection (row_factory is None) -> uncached index + immediate search
    with store.connect() as db:
        assert db.row_factory is None
        first = index_textbook_full(
            tmp_path, db, TextbookIndexRequest(bookId="sgk-toan-11-tap-1-kntt", consent=True)
        )
        sample = search_textbook_chunks(
            db,
            TextbookSearchRequest(
                bookId="sgk-toan-11-tap-1-kntt",
                query="",
                limit=24,
                excludeFrontMatter=True,
            ),
        )
    assert first["cached"] is False
    assert first["totalPages"] == 2
    assert first["ocrPageNumbers"] == [2]
    assert len(sample["chunks"]) >= 1

    # 2. Second fresh connection (row_factory is None) -> cached lookup
    with store.connect() as db:
        assert db.row_factory is None
        second = index_textbook_full(
            tmp_path, db, TextbookIndexRequest(bookId="sgk-toan-11-tap-1-kntt", consent=True)
        )
    assert second["cached"] is True
    assert second["bookId"] == "sgk-toan-11-tap-1-kntt"

    # 3. Third fresh connection -> search + OCR update + citation verify
    with store.connect() as db:
        assert db.row_factory is None
        found = search_textbook_chunks(
            db, TextbookSearchRequest(bookId="sgk-toan-11-tap-1-kntt", query="luong giac", limit=5)
        )
        assert found["chunks"]
        updated = update_textbook_pages_from_ocr(
            db, "sgk-toan-11-tap-1-kntt", [{"number": 2, "text": "Cong thuc cong: $\\sin(a+b)$."}]
        )
        assert updated["ocrPageNumbers"] == []
        assert verify_textbook_citation(db, "sgk-toan-11-tap-1-kntt", 2, "Cong thuc cong") is True

    # 4. Surrogate math characters from PDF fonts must not raise UnicodeEncodeError
    assert normalize_page_text("Ham so \ud835f(x) = x^2") == "Ham so f(x) = x^2"
