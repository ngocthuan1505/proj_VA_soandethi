"""Đọc khoảng trang sách local trong danh mục, không gọi mạng hoặc AI."""

from __future__ import annotations

import json
import re
from pathlib import Path
from urllib.parse import unquote, urlsplit

from fastapi import HTTPException
from pydantic import BaseModel, Field, StrictBool
from pypdf import PdfReader, apply_configuration
from pypdf.errors import PyPdfError


class TextbookSourceRequest(BaseModel):
    bookId: str = Field(min_length=1, max_length=160)
    pages: str = Field(min_length=1, max_length=200)
    consent: StrictBool = False


def page_numbers(spec: str, total: int) -> list[int]:
    selected: set[int] = set()
    for part in spec.split(","):
        match = re.fullmatch(r"\s*(\d+)(?:\s*-\s*(\d+))?\s*", part)
        if not match:
            raise HTTPException(400, "Nhập trang dạng 1-20 hoặc 5, 8-12.")
        start, end = int(match[1]), int(match[2] or match[1])
        if not 1 <= start <= end <= total:
            raise HTTPException(400, f"Trang cần nằm trong khoảng 1-{total}.")
        if end - start >= 100:
            raise HTTPException(400, "Chọn tối đa 100 trang mỗi lần thêm nguồn.")
        selected.update(range(start, end + 1))
        if len(selected) > 100:
            raise HTTPException(400, "Chọn tối đa 100 trang mỗi lần thêm nguồn.")
    return sorted(selected)


def read_textbook_source(project: Path, request: TextbookSourceRequest) -> dict:
    if not request.consent:
        raise HTTPException(400, "Xác nhận thêm sách vào nguồn trước khi đọc.")
    try:
        catalog_path = project / "assets/textbook-catalog.json"
        if catalog_path.stat().st_size > 2_000_000:
            raise ValueError("catalog size")
        catalog = json.loads(catalog_path.read_text(encoding="utf-8"))
        books = catalog.get("books", []) if isinstance(catalog, dict) else []
        book = next(
            (book for book in books if isinstance(book, dict) and book.get("id") == request.bookId),
            None,
        )
    except (OSError, ValueError, TypeError):
        raise HTTPException(503, "Chưa đọc được danh mục sách local.") from None
    if book is None:
        raise HTTPException(404, "Sách không có trong danh mục.")
    raw = str(book.get("fileUrl") or "")
    url = urlsplit(raw)
    decoded = unquote(raw)
    if (
        url.scheme
        or url.netloc
        or url.query
        or url.fragment
        or "\\" in decoded
        or not decoded.startswith("/assets/textbooks/")
    ):
        raise HTTPException(400, "Đường dẫn sách chưa hợp lệ.")
    if any(part in {".", ".."} for part in decoded.split("/")):
        raise HTTPException(400, "Đường dẫn sách chưa hợp lệ.")
    base = (project / "assets/textbooks").resolve()
    path = (project / decoded.lstrip("/")).resolve()
    if not path.is_relative_to(base) or path.suffix.lower() != ".pdf":
        raise HTTPException(400, "Chỉ đọc PDF trong thư viện sách local.")
    if not path.is_file():
        raise HTTPException(404, "Chưa tìm thấy tệp sách trên máy chủ.")
    if path.stat().st_size > 50 * 1024 * 1024:
        raise HTTPException(413, "Sách vượt 50 MB; hãy tách tệp trước khi thêm.")
    try:
        with (
            path.open("rb") as stream,
            apply_configuration(
                maximum_declared_stream_length=8_000_000,
                zlib_maximum_output_length=8_000_000,
                array_based_stream_maximum_output_length=8_000_000,
                lzw_maximum_output_length=8_000_000,
                run_length_maximum_output_length=8_000_000,
            ),
        ):
            reader = PdfReader(stream, strict=True, xref_stream_maximum_entries=100000)
            if reader.is_encrypted:
                raise HTTPException(422, "PDF có mật khẩu, chưa đọc được sách.")
            total = len(reader.pages)
            if not 1 <= total <= 3000:
                raise HTTPException(422, "Sách cần có từ 1 đến 3000 trang.")
            numbers = page_numbers(request.pages, total)
            pages, size = [], 0
            for number in numbers:
                page = reader.pages[number - 1]
                contents = page.get_contents()
                if contents is not None and len(contents.get_data()) > 8_000_000:
                    raise HTTPException(422, "Trang quá phức tạp. Hãy chọn ít trang hơn.")
                text = page.extract_text() or ""
                size += len(text)
                if size > 200_000:
                    raise HTTPException(422, "Nội dung vượt 200.000 ký tự. Hãy chọn ít trang hơn.")
                pages.append({"number": number, "text": text, "needsOCR": not bool(text.strip())})
    except HTTPException:
        raise
    except (PyPdfError, ValueError, OSError, RecursionError):
        raise HTTPException(422, "Không đọc được PDF này. Hãy thử khoảng trang khác.") from None
    if not any(page["text"].strip() for page in pages):
        raise HTTPException(422, "Các trang này chưa có lớp chữ. Hãy chọn trang khác hoặc OCR.")
    return {
        "title": str(book.get("title") or "Sách giáo khoa"),
        "bookId": request.bookId,
        "fileUrl": raw,
        "sourceType": "textbook",
        "contentType": "application/pdf",
        "totalPages": total,
        "selectedPages": numbers,
        "pages": pages,
    }
