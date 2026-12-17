"""Chuẩn bị SGK một lần trước khi phục vụ người dùng; chỉ dùng tài liệu trong danh mục."""

import argparse
import asyncio
import json
from pathlib import Path

from mach_backend.shared_library_routes import prepare_library
from mach_backend.shared_textbooks import SharedTextbooks


def main():
    parser = argparse.ArgumentParser(description="Chuẩn bị thư viện SGK lưu ở backend.")
    parser.add_argument("--project", type=Path, default=Path(__file__).resolve().parents[3])
    parser.add_argument("--directory", type=Path)
    parser.add_argument("--book-id", action="append")
    parser.add_argument(
        "--ocr", action="store_true", help="Đọc scan local; kết quả vẫn chờ quản trị viên duyệt."
    )
    parser.add_argument("--batch-size", type=int, default=20)
    args = parser.parse_args()
    if not 1 <= args.batch_size <= 100:
        parser.error("batch-size từ 1 đến 100")
    result = asyncio.run(
        prepare_library(
            SharedTextbooks(args.project, args.directory),
            args.book_id,
            ocr=args.ocr,
            batch_size=args.batch_size,
        )
    )
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
