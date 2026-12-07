"""Tạo bìa SGK từ trang PDF đầu, chạy một lần khi bổ sung sách.

Cần pypdfium2 và Pillow trong môi trường chạy công cụ; web chỉ phục vụ JPEG.
Không đọc lại PDF khi người dùng mở thư viện.
"""

import argparse
import json
from pathlib import Path

import pypdfium2 as pdfium


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--project", type=Path, default=Path(__file__).resolve().parents[1]
    )
    args = parser.parse_args()
    root = args.project.resolve()
    catalog_path = root / "assets/textbook-catalog.json"
    catalog = json.loads(catalog_path.read_text(encoding="utf-8-sig"))
    books = catalog if isinstance(catalog, list) else catalog["books"]
    count = 0
    for book in books:
        if not str(book.get("sourceCollection", "")).startswith("sgk-"):
            continue
        pdf_path = (root / book["fileUrl"].lstrip("/")).resolve()
        if not pdf_path.is_relative_to(root / "assets/textbooks"):
            raise ValueError("PDF phải nằm trong assets/textbooks")
        cover = pdf_path.parent / "covers" / (pdf_path.stem + ".jpg")
        cover.parent.mkdir(parents=True, exist_ok=True)
        with pdfium.PdfDocument(pdf_path) as doc:
            page = doc[0]
            try:
                width, height = page.get_size()
                bitmap = page.render(scale=min(420 / width, 640 / height))
                try:
                    bitmap.to_pil().convert("RGB").save(
                        cover, "JPEG", quality=85, optimize=True
                    )
                finally:
                    bitmap.close()
            finally:
                page.close()
            book["pageCount"] = len(doc)
        book["coverUrl"] = "/" + cover.relative_to(root).as_posix()
        count += 1
    catalog_path.write_text(
        json.dumps(catalog, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(f"Đã tạo {count} bìa SGK.")


if __name__ == "__main__":
    main()
