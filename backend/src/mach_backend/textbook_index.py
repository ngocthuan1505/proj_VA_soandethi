"""Lập chỉ mục toàn bộ SGK PDF (100% số trang + công thức) vào SQLite FTS5 và truy xuất citation."""

from __future__ import annotations

import hashlib
import json
import re
import sqlite3
import time
import unicodedata
from pathlib import Path
from typing import Any

from fastapi import HTTPException
from pydantic import BaseModel, Field, StrictBool
from pypdf import PdfReader, apply_configuration
from pypdf.errors import LimitReachedError, PyPdfError

from mach_backend.textbook_library import resolve_textbook_entry

MAX_FULL_BOOK_PAGES = 3000
MAX_FULL_BOOK_BYTES = 120 * 1024 * 1024  # 120 MB cho SGK dày nhiều hình/công thức
_TARGET_CHUNK_CHARS = 720
_MIN_CHUNK_CHARS = 120

_CHAPTER_RE = re.compile(
    r"(?im)^\s*(?:CHƯƠNG|CHUONG|CHỦ\s*ĐỀ|CHU\s*DE|PHẦN|PHAN)\s+"
    r"(?:[IVXLCDM]+|\d+)\b[^\n]{0,140}"
)
_LESSON_RE = re.compile(r"(?im)^\s*(?:BÀI|BAI|§)\s*\d+[A-Za-z]?(?:\s*[\.:–—-]\s*|\s+)[^\n]{0,160}")
_FRONT_MATTER_RE = re.compile(
    r"(?i)\b(?:nhà xuất bản|chịu trách nhiệm xuất bản|biên tập|thiết kế sách|"
    r"mục lục|bản quyền|isbn|all rights reserved|copyright|tổng chủ biên)\b"
)
_FORMULA_RE = re.compile(
    r"(?:\$\$[\s\S]+?\$\$|\$[^$\n]{1,240}\$|\\(?:frac|sqrt|lim|int|sum|vec|overline|left|right)\b|"
    r"[≤≥≠≈∞∈∉⊂⊃∪∩∫∑√πΔαβγλθφω⇒⇔→±×÷²³⁴⁵⁶⁷⁸⁹⁰₀₁₂₃₄₅₆₇₈₉]|"
    r"\b[a-zA-Z]\s*\(\s*[a-zA-Z0-9,\s+-]+\s*\)\s*=|"
    r"(?:sin|cos|tan|cot|log|ln)\s*[a-zA-Z0-9(])"
)
_CID_GARBLED_RE = re.compile(r"\(cid:\d+\)|\ufffd")

_PDF_MATH_REPLACEMENTS = (
    ("\u2212", "-"),  # minus sign -> clean hyphen when inside expressions
    ("\u00a0", " "),
    ("\u200b", ""),
    ("\ufeff", ""),
)

_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS textbook_books (
    book_id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    file_url TEXT NOT NULL,
    file_sha256 TEXT NOT NULL,
    total_pages INTEGER NOT NULL,
    text_pages INTEGER NOT NULL,
    ocr_pages_json TEXT NOT NULL,
    chunk_count INTEGER NOT NULL,
    formula_chunk_count INTEGER NOT NULL,
    chapters_json TEXT NOT NULL,
    indexed_at REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS textbook_pages (
    book_id TEXT NOT NULL,
    page_number INTEGER NOT NULL,
    text TEXT NOT NULL,
    needs_ocr INTEGER NOT NULL DEFAULT 0,
    ocr_done INTEGER NOT NULL DEFAULT 0,
    formula_count INTEGER NOT NULL DEFAULT 0,
    chapter TEXT NOT NULL DEFAULT '',
    lesson TEXT NOT NULL DEFAULT '',
    is_front_matter INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (book_id, page_number)
);

CREATE TABLE IF NOT EXISTS textbook_chunks (
    chunk_id TEXT PRIMARY KEY,
    book_id TEXT NOT NULL,
    page_start INTEGER NOT NULL,
    page_end INTEGER NOT NULL,
    chapter TEXT NOT NULL DEFAULT '',
    lesson TEXT NOT NULL DEFAULT '',
    text TEXT NOT NULL,
    folded_text TEXT NOT NULL,
    formula_count INTEGER NOT NULL DEFAULT 0,
    is_front_matter INTEGER NOT NULL DEFAULT 0,
    ord INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_textbook_chunks_book_page
    ON textbook_chunks (book_id, page_start, ord);

CREATE VIRTUAL TABLE IF NOT EXISTS textbook_chunks_fts USING fts5(
    chunk_id UNINDEXED,
    book_id UNINDEXED,
    chapter,
    lesson,
    text,
    folded_text,
    tokenize='unicode61'
);
"""


class TextbookIndexRequest(BaseModel):
    bookId: str = Field(min_length=1, max_length=160)
    consent: StrictBool = False
    forceReindex: StrictBool = False


class TextbookSearchRequest(BaseModel):
    bookId: str = Field(min_length=1, max_length=160)
    query: str = Field(default="", max_length=500)
    chapter: str = Field(default="", max_length=200)
    chapters: list[str] = Field(default_factory=list, max_length=100)
    pageStart: int | None = Field(default=None, ge=1, le=MAX_FULL_BOOK_PAGES)
    pageEnd: int | None = Field(default=None, ge=1, le=MAX_FULL_BOOK_PAGES)
    limit: int = Field(default=12, ge=1, le=60)
    excludeFrontMatter: StrictBool = True


class TextbookOcrPagesRequest(BaseModel):
    bookId: str = Field(min_length=1, max_length=160)
    pageNumbers: list[int] = Field(min_length=1, max_length=15)
    consent: StrictBool = False


def ensure_textbook_index_schema(db: sqlite3.Connection) -> None:
    db.row_factory = sqlite3.Row
    db.executescript(_SCHEMA_SQL)


def fold_vi(text: str) -> str:
    """Chuẩn hóa tiếng Việt không dấu để tìm kiếm FTS5 chính xác cả có dấu lẫn không dấu."""
    raw = str(text or "").replace("đ", "d").replace("Đ", "D")
    decomposed = unicodedata.normalize("NFD", raw)
    stripped = "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")
    return re.sub(r"\s+", " ", stripped).strip().lower()


def normalize_page_text(raw: str) -> str:
    """Làm sạch văn bản trích từ PDF mà vẫn giữ nguyên cấu trúc dòng và ký hiệu công thức."""
    text = str(raw or "").encode("utf-8", "ignore").decode("utf-8")
    for src, dst in _PDF_MATH_REPLACEMENTS:
        text = text.replace(src, dst)
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    lines = [re.sub(r"[ \t]+", " ", line).strip() for line in text.split("\n")]
    cleaned: list[str] = []
    blank_run = 0
    for line in lines:
        if not line:
            blank_run += 1
            if blank_run <= 1 and cleaned:
                cleaned.append("")
        else:
            blank_run = 0
            cleaned.append(line)
    return "\n".join(cleaned).strip()


def count_formulas(text: str) -> int:
    return len(_FORMULA_RE.findall(text or ""))


def page_needs_ocr(text: str) -> bool:
    stripped = (text or "").strip()
    if len(stripped) < 35:
        return True
    garbled = len(_CID_GARBLED_RE.findall(stripped))
    if garbled >= 3 and garbled / max(1, len(stripped)) > 0.03:
        return True
    return False


def _detect_headings(text: str, prev_chapter: str, prev_lesson: str) -> tuple[str, str]:
    chapter = prev_chapter
    lesson = prev_lesson
    m_ch = _CHAPTER_RE.search(text or "")
    if m_ch:
        chapter = re.sub(r"\s+", " ", m_ch.group(0)).strip()
    m_ls = _LESSON_RE.search(text or "")
    if m_ls:
        lesson = re.sub(r"\s+", " ", m_ls.group(0)).strip()
    return chapter, lesson


def _is_front_matter_page(page_num: int, text: str) -> bool:
    if page_num > 12:
        return False
    hits = len(_FRONT_MATTER_RE.findall(text or ""))
    if hits >= 2:
        return True
    if page_num <= 4 and hits >= 1 and len((text or "").strip()) < 900:
        return True
    return False


def _split_page_into_chunks(
    book_id: str,
    page_num: int,
    text: str,
    chapter: str,
    lesson: str,
    is_front_matter: bool,
) -> list[dict[str, Any]]:
    """Tách 1 trang thành các đoạn kiến thức gọn (bảo toàn công thức & câu)."""
    cleaned = (text or "").strip()
    if not cleaned:
        return []
    paragraphs = [p.strip() for p in re.split(r"\n{2,}", cleaned) if p.strip()]
    if not paragraphs:
        paragraphs = [cleaned]

    chunks: list[dict[str, Any]] = []
    buf: list[str] = []
    buf_len = 0

    def flush() -> None:
        nonlocal buf, buf_len
        if not buf:
            return
        body = "\n\n".join(buf).strip()
        if not body:
            buf, buf_len = [], 0
            return
        idx = len(chunks) + 1
        chunks.append(
            {
                "chunk_id": f"tb:{book_id}:p{page_num}:c{idx}",
                "book_id": book_id,
                "page_start": page_num,
                "page_end": page_num,
                "chapter": chapter,
                "lesson": lesson,
                "text": body,
                "folded_text": fold_vi(f"{chapter} {lesson} {body}"),
                "formula_count": count_formulas(body),
                "is_front_matter": 1 if is_front_matter else 0,
                "ord": idx,
            }
        )
        buf, buf_len = [], 0

    for para in paragraphs:
        if len(para) > _TARGET_CHUNK_CHARS * 1.6:
            flush()
            # Tách đoạn rất dài theo câu nhưng tránh cắt giữa công thức $...$
            sentences = re.split(r"(?<=[.!?])\s+(?=[A-ZĐÀ-Ỹ0-9$])", para)
            for sent in sentences:
                sent = sent.strip()
                if not sent:
                    continue
                if buf and buf_len + len(sent) > _TARGET_CHUNK_CHARS:
                    flush()
                buf.append(sent)
                buf_len += len(sent) + 1
            flush()
            continue
        if buf and buf_len + len(para) > _TARGET_CHUNK_CHARS and buf_len >= _MIN_CHUNK_CHARS:
            flush()
        buf.append(para)
        buf_len += len(para) + 2
    flush()
    return chunks


def _file_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for block in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def _summarize_chapters(
    pages: list[dict[str, Any]], chunks: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    by_ch: dict[str, dict[str, Any]] = {}
    order: list[str] = []
    chunk_counts: dict[str, int] = {}
    for ch in chunks:
        key = ch["chapter"] or "Nội dung chính"
        chunk_counts[key] = chunk_counts.get(key, 0) + 1
    for p in pages:
        if p["is_front_matter"]:
            continue
        key = p["chapter"] or "Nội dung chính"
        if key not in by_ch:
            by_ch[key] = {
                "title": key,
                "pageStart": p["page_number"],
                "pageEnd": p["page_number"],
                "chunkCount": chunk_counts.get(key, 0),
            }
            order.append(key)
        else:
            by_ch[key]["pageEnd"] = max(by_ch[key]["pageEnd"], p["page_number"])
    return [by_ch[k] for k in order]


def _book_summary_from_row(row: sqlite3.Row, *, cached: bool) -> dict[str, Any]:
    ocr_pages = json.loads(row["ocr_pages_json"] or "[]")
    chapters = json.loads(row["chapters_json"] or "[]")
    return {
        "bookId": row["book_id"],
        "title": row["title"],
        "fileUrl": row["file_url"],
        "sourceType": "textbook",
        "contentType": "application/pdf",
        "fullBookIndexed": True,
        "cached": cached,
        "totalPages": int(row["total_pages"]),
        "textPages": int(row["text_pages"]),
        "ocrPagesCount": len(ocr_pages),
        "ocrPageNumbers": ocr_pages,
        "chunkCount": int(row["chunk_count"]),
        "formulaChunkCount": int(row["formula_chunk_count"]),
        "chapters": chapters,
        "indexedAt": float(row["indexed_at"]),
    }


def index_textbook_full(
    project: Path,
    db: sqlite3.Connection,
    request: TextbookIndexRequest,
) -> dict[str, Any]:
    """Đọc 100% số trang PDF SGK, tách chunk/công thức và lập chỉ mục SQLite FTS5."""
    if not request.consent:
        raise HTTPException(400, "Xác nhận thêm sách vào nguồn trước khi lập chỉ mục.")

    ensure_textbook_index_schema(db)
    book, raw_url, path = resolve_textbook_entry(
        project, request.bookId, max_bytes=MAX_FULL_BOOK_BYTES
    )
    title = str(book.get("title") or "Sách giáo khoa")
    sha = _file_sha256(path)

    if not request.forceReindex:
        existing = db.execute(
            "SELECT * FROM textbook_books WHERE book_id = ? AND file_sha256 = ?",
            (request.bookId, sha),
        ).fetchone()
        if existing is not None:
            return _book_summary_from_row(existing, cached=True)

    pages_records: list[dict[str, Any]] = []
    chunks_records: list[dict[str, Any]] = []
    cur_chapter = ""
    cur_lesson = ""

    try:
        with (
            path.open("rb") as stream,
            apply_configuration(
                maximum_declared_stream_length=16_000_000,
                zlib_maximum_output_length=16_000_000,
                array_based_stream_maximum_output_length=16_000_000,
                lzw_maximum_output_length=16_000_000,
                run_length_maximum_output_length=16_000_000,
                brotli_maximum_output_length=16_000_000,
                jbig2_maximum_output_length=16_000_000,
                image_maximum_buffer_size=16_000_000,
                stream_decoding_work_maximum_length=32_000_000,
            ),
        ):
            reader = PdfReader(stream, strict=False, xref_stream_maximum_entries=200000)
            if reader.is_encrypted and reader.decrypt("") == 0:
                raise HTTPException(422, "PDF có mật khẩu, chưa đọc được sách.")
            total = len(reader.pages)
            if not 1 <= total <= MAX_FULL_BOOK_PAGES:
                raise HTTPException(422, f"Sách cần có từ 1 đến {MAX_FULL_BOOK_PAGES} trang.")

            for page_num in range(1, total + 1):
                page_obj = reader.pages[page_num - 1]
                try:
                    raw_text = page_obj.extract_text() or ""
                except (PyPdfError, LimitReachedError, ValueError, RecursionError):
                    raw_text = ""
                text = normalize_page_text(raw_text)
                needs_ocr = page_needs_ocr(text)
                cur_chapter, cur_lesson = _detect_headings(text, cur_chapter, cur_lesson)
                front = _is_front_matter_page(page_num, text)
                f_count = count_formulas(text)
                pages_records.append(
                    {
                        "book_id": request.bookId,
                        "page_number": page_num,
                        "text": text,
                        "needs_ocr": 1 if needs_ocr else 0,
                        "ocr_done": 0,
                        "formula_count": f_count,
                        "chapter": cur_chapter,
                        "lesson": cur_lesson,
                        "is_front_matter": 1 if front else 0,
                    }
                )
                if text:
                    chunks_records.extend(
                        _split_page_into_chunks(
                            request.bookId, page_num, text, cur_chapter, cur_lesson, front
                        )
                    )
    except HTTPException:
        raise
    except (PyPdfError, LimitReachedError, ValueError, OSError, RecursionError):
        raise HTTPException(422, "Không đọc được tệp PDF sách giáo khoa này.") from None

    ocr_pages = [p["page_number"] for p in pages_records if p["needs_ocr"]]
    text_pages = sum(1 for p in pages_records if not p["needs_ocr"])
    formula_chunks = sum(1 for c in chunks_records if c["formula_count"] > 0)
    chapters = _summarize_chapters(pages_records, chunks_records)
    now = time.time()

    with db:
        db.execute("DELETE FROM textbook_pages WHERE book_id = ?", (request.bookId,))
        db.execute("DELETE FROM textbook_chunks WHERE book_id = ?", (request.bookId,))
        db.execute("DELETE FROM textbook_chunks_fts WHERE book_id = ?", (request.bookId,))
        db.executemany(
            """
            INSERT INTO textbook_pages (
                book_id, page_number, text, needs_ocr, ocr_done,
                formula_count, chapter, lesson, is_front_matter
            )
            VALUES (
                :book_id, :page_number, :text, :needs_ocr, :ocr_done,
                :formula_count, :chapter, :lesson, :is_front_matter
            )
            """,
            pages_records,
        )
        db.executemany(
            """
            INSERT INTO textbook_chunks (
                chunk_id, book_id, page_start, page_end, chapter, lesson,
                text, folded_text, formula_count, is_front_matter, ord
            )
            VALUES (
                :chunk_id, :book_id, :page_start, :page_end, :chapter, :lesson,
                :text, :folded_text, :formula_count, :is_front_matter, :ord
            )
            """,
            chunks_records,
        )
        db.executemany(
            """
            INSERT INTO textbook_chunks_fts (chunk_id, book_id, chapter, lesson, text, folded_text)
            VALUES (:chunk_id, :book_id, :chapter, :lesson, :text, :folded_text)
            """,
            chunks_records,
        )
        db.execute(
            """
            INSERT OR REPLACE INTO textbook_books
            (book_id, title, file_url, file_sha256, total_pages, text_pages, ocr_pages_json,
             chunk_count, formula_chunk_count, chapters_json, indexed_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                request.bookId,
                title,
                raw_url,
                sha,
                len(pages_records),
                text_pages,
                json.dumps(ocr_pages, ensure_ascii=False),
                len(chunks_records),
                formula_chunks,
                json.dumps(chapters, ensure_ascii=False),
                now,
            ),
        )

    row = db.execute("SELECT * FROM textbook_books WHERE book_id = ?", (request.bookId,)).fetchone()
    return _book_summary_from_row(row, cached=False)


def update_textbook_pages_from_ocr(
    db: sqlite3.Connection,
    book_id: str,
    ocr_pages: list[dict[str, Any]],
) -> dict[str, Any]:
    """Cập nhật nội dung trang đã OCR (kèm công thức LaTeX) vào bảng trang & FTS5."""
    ensure_textbook_index_schema(db)
    book_row = db.execute("SELECT * FROM textbook_books WHERE book_id = ?", (book_id,)).fetchone()
    if book_row is None:
        raise HTTPException(404, "Sách chưa được lập chỉ mục. Hãy đọc toàn bộ sách trước.")

    updated_nums: list[int] = []
    with db:
        for item in ocr_pages:
            num = int(item.get("number") or 0)
            if num < 1:
                continue
            text = normalize_page_text(str(item.get("text") or ""))
            if not text:
                continue
            existing_page = db.execute(
                "SELECT chapter, lesson, is_front_matter "
                "FROM textbook_pages WHERE book_id = ? AND page_number = ?",
                (book_id, num),
            ).fetchone()
            chapter = existing_page["chapter"] if existing_page else ""
            lesson = existing_page["lesson"] if existing_page else ""
            front = bool(existing_page["is_front_matter"]) if existing_page else False
            chapter, lesson = _detect_headings(text, chapter, lesson)
            f_count = count_formulas(text)
            db.execute(
                """
                UPDATE textbook_pages
                SET text = ?, needs_ocr = 0, ocr_done = 1,
                    formula_count = ?, chapter = ?, lesson = ?
                WHERE book_id = ? AND page_number = ?
                """,
                (text, f_count, chapter, lesson, book_id, num),
            )
            old_ids = [
                r["chunk_id"]
                for r in db.execute(
                    "SELECT chunk_id FROM textbook_chunks WHERE book_id = ? AND page_start = ?",
                    (book_id, num),
                ).fetchall()
            ]
            for cid in old_ids:
                db.execute("DELETE FROM textbook_chunks_fts WHERE chunk_id = ?", (cid,))
            db.execute(
                "DELETE FROM textbook_chunks WHERE book_id = ? AND page_start = ?",
                (book_id, num),
            )
            new_chunks = _split_page_into_chunks(book_id, num, text, chapter, lesson, front)
            db.executemany(
                """
                INSERT INTO textbook_chunks (
                    chunk_id, book_id, page_start, page_end, chapter, lesson,
                    text, folded_text, formula_count, is_front_matter, ord
                )
                VALUES (
                    :chunk_id, :book_id, :page_start, :page_end, :chapter, :lesson,
                    :text, :folded_text, :formula_count, :is_front_matter, :ord
                )
                """,
                new_chunks,
            )
            db.executemany(
                """
                INSERT INTO textbook_chunks_fts (
                    chunk_id, book_id, chapter, lesson, text, folded_text
                )
                VALUES (:chunk_id, :book_id, :chapter, :lesson, :text, :folded_text)
                """,
                new_chunks,
            )
            updated_nums.append(num)

        # Kéo dài phạm vi chương qua cả trang chưa đọc, tránh coi chương mới đọc một phần là đủ.
        chapter_context = ""
        lesson_context = ""
        for row in db.execute(
            "SELECT page_number,text,chapter,lesson FROM textbook_pages WHERE book_id=? "
            "ORDER BY page_number",
            (book_id,),
        ).fetchall():
            next_chapter, next_lesson = _detect_headings(
                row["text"], chapter_context, lesson_context
            )
            if next_chapter != chapter_context and not _LESSON_RE.search(row["text"] or ""):
                next_lesson = ""
            chapter_context, lesson_context = next_chapter, next_lesson
            if row["chapter"] == chapter_context and row["lesson"] == lesson_context:
                continue
            db.execute(
                "UPDATE textbook_pages SET chapter=?,lesson=? WHERE book_id=? AND page_number=?",
                (chapter_context, lesson_context, book_id, row["page_number"]),
            )
            db.execute(
                "UPDATE textbook_chunks SET chapter=?,lesson=? WHERE book_id=? AND page_start=?",
                (chapter_context, lesson_context, book_id, row["page_number"]),
            )
            db.execute(
                "UPDATE textbook_chunks_fts SET chapter=?,lesson=? WHERE book_id=? AND "
                "chunk_id IN (SELECT chunk_id FROM textbook_chunks WHERE book_id=? AND "
                "page_start=?)",
                (chapter_context, lesson_context, book_id, book_id, row["page_number"]),
            )

        all_pages = [
            dict(r)
            for r in db.execute(
                "SELECT * FROM textbook_pages WHERE book_id = ? ORDER BY page_number",
                (book_id,),
            ).fetchall()
        ]
        all_chunks = [
            dict(r)
            for r in db.execute(
                "SELECT * FROM textbook_chunks WHERE book_id = ? ORDER BY page_start, ord",
                (book_id,),
            ).fetchall()
        ]
        ocr_remaining = [p["page_number"] for p in all_pages if p["needs_ocr"]]
        text_pages = sum(1 for p in all_pages if not p["needs_ocr"])
        formula_chunks = sum(1 for c in all_chunks if c["formula_count"] > 0)
        chapters = _summarize_chapters(all_pages, all_chunks)
        db.execute(
            """
            UPDATE textbook_books
            SET text_pages = ?, ocr_pages_json = ?, chunk_count = ?,
                formula_chunk_count = ?, chapters_json = ?, indexed_at = ?
            WHERE book_id = ?
            """,
            (
                text_pages,
                json.dumps(ocr_remaining, ensure_ascii=False),
                len(all_chunks),
                formula_chunks,
                json.dumps(chapters, ensure_ascii=False),
                time.time(),
                book_id,
            ),
        )

    fresh = db.execute("SELECT * FROM textbook_books WHERE book_id = ?", (book_id,)).fetchone()
    summary = _book_summary_from_row(fresh, cached=False)
    summary["ocrUpdatedPages"] = sorted(set(updated_nums))
    return summary


def _fts_query_tokens(query: str) -> str:
    folded = fold_vi(query)
    tokens = [
        tok
        for tok in re.findall(r"[a-z0-9]{2,}", folded)
        if tok
        not in {
            "cac",
            "cua",
            "cho",
            "voi",
            "trong",
            "theo",
            "hay",
            "mot",
            "cau",
            "hoi",
            "bai",
            "thi",
        }
    ]
    if not tokens:
        return ""
    unique = list(dict.fromkeys(tokens))[:14]
    return " OR ".join(f'"{tok}"*' for tok in unique)


def _format_chunk_citation(row: sqlite3.Row, book_row: sqlite3.Row) -> dict[str, Any]:
    text = str(row["text"] or "")
    quote = text[:260].strip()
    if len(text) > 260:
        quote = re.sub(r"\s+\S*$", "", quote).strip()
    parts = [f"Trang {row['page_start']}"]
    if row["chapter"]:
        parts.append(str(row["chapter"]))
    if row["lesson"]:
        parts.append(str(row["lesson"]))
    return {
        "chunkId": row["chunk_id"],
        "bookId": row["book_id"],
        "title": book_row["title"],
        "fileUrl": book_row["file_url"],
        "page": int(row["page_start"]),
        "pageEnd": int(row["page_end"]),
        "chapter": row["chapter"] or "",
        "lesson": row["lesson"] or "",
        "location": " · ".join(parts),
        "text": text,
        "quote": quote,
        "formulaCount": int(row["formula_count"] or 0),
    }


def search_textbook_chunks(
    db: sqlite3.Connection,
    request: TextbookSearchRequest,
) -> dict[str, Any]:
    """Truy xuất các chunk liên quan nhất từ toàn bộ SGK để làm citation & sinh câu hỏi."""
    ensure_textbook_index_schema(db)
    book_row = db.execute(
        "SELECT * FROM textbook_books WHERE book_id = ?", (request.bookId,)
    ).fetchone()
    if book_row is None:
        raise HTTPException(404, "Sách chưa được lập chỉ mục. Hãy đọc toàn bộ sách trước.")

    where = ["c.book_id = ?"]
    params: list[Any] = [request.bookId]
    if request.chapters:
        where.append("c.chapter IN (" + ",".join("?" for _ in request.chapters) + ")")
        params.extend(request.chapters)
    if request.excludeFrontMatter:
        where.append("c.is_front_matter = 0")
    if request.chapter.strip():
        where.append("LOWER(c.chapter) LIKE ?")
        params.append(f"%{request.chapter.strip().lower()}%")
    if request.pageStart is not None:
        where.append("c.page_start >= ?")
        params.append(request.pageStart)
    if request.pageEnd is not None:
        where.append("c.page_end <= ?")
        params.append(request.pageEnd)

    fts_expr = _fts_query_tokens(request.query)
    rows: list[sqlite3.Row] = []
    if fts_expr:
        sql = f"""
            SELECT c.*
            FROM textbook_chunks_fts f
            JOIN textbook_chunks c ON c.chunk_id = f.chunk_id
            WHERE textbook_chunks_fts MATCH ? AND {" AND ".join(where)}
            ORDER BY bm25(textbook_chunks_fts) ASC, c.page_start ASC, c.ord ASC
            LIMIT ?
        """
        rows = db.execute(sql, [fts_expr, *params, request.limit]).fetchall()

    # Fallback: nếu FTS không khớp (hoặc query rỗng), lấy đều các chunk nội dung chính theo trang
    if not rows:
        sql = f"""
            SELECT c.*
            FROM textbook_chunks c
            WHERE {" AND ".join(where)}
            ORDER BY c.page_start ASC, c.ord ASC
            LIMIT ?
        """
        rows = db.execute(sql, [*params, request.limit]).fetchall()

    chunks = [_format_chunk_citation(r, book_row) for r in rows]
    return {
        "bookId": book_row["book_id"],
        "title": book_row["title"],
        "fileUrl": book_row["file_url"],
        "totalPages": int(book_row["total_pages"]),
        "chunkCount": int(book_row["chunk_count"]),
        "chunks": chunks,
    }


def verify_textbook_citation(
    db: sqlite3.Connection,
    book_id: str,
    page: int,
    quote: str,
) -> bool:
    """Xác minh đoạn trích (quote) tồn tại nguyên văn trên đúng trang SGK đã lập chỉ mục."""
    ensure_textbook_index_schema(db)
    norm_quote = re.sub(r"\s+", " ", str(quote or "")).strip()
    if len(norm_quote) < 6:
        return False
    row = db.execute(
        "SELECT text FROM textbook_pages WHERE book_id = ? AND page_number = ?",
        (book_id, int(page)),
    ).fetchone()
    if row is None:
        return False
    page_text = re.sub(r"\s+", " ", str(row["text"] or "")).strip()
    return norm_quote in page_text or fold_vi(norm_quote) in fold_vi(page_text)
