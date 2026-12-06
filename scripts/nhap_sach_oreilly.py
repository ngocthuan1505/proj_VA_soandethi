"""Đưa bộ sách được cung cấp vào danh mục local, không sửa tệp nguồn hay gọi API."""

from __future__ import annotations

import argparse
import hashlib
import json
import logging
import re
import shutil
import subprocess
from collections import Counter
from pathlib import Path

from pypdf import PdfReader

GROUPS = {
    "3D-DataScience": ("Khoa học dữ liệu 3D", "Chuyên sâu"),
    "AI": ("Trí tuệ nhân tạo ứng dụng", "Trung cấp"),
    "Explainable-AI": ("Trí tuệ nhân tạo ứng dụng", "Chuyên sâu"),
    "Machine-Learning": ("Machine Learning và thị giác máy tính", "Trung cấp"),
    "Deep-Learning": ("Deep Learning", "Chuyên sâu"),
    "LLMs": ("Ngôn ngữ tự nhiên và LLM", "Trung cấp"),
    "NLP": ("Ngôn ngữ tự nhiên và LLM", "Chuyên sâu"),
    "MLOps": ("MLOps", "Chuyên sâu"),
    "Reinforcement-Learning": ("Học tăng cường", "Chuyên sâu"),
    "System-Architecture": ("Kiến trúc hệ thống và API", "Chuyên sâu"),
    "DevRel": ("Giao tiếp kỹ thuật", "Trung cấp"),
    "IoT": ("IoT và AI biên", "Trung cấp"),
}
# Tác giả/năm đã đối chiếu phần tên sách và bản quyền, không dùng CreationDate.
VERIFIED = {
    "3D Data Science with Python": (["Florent Poux"], "2025", ""),
    "AI Engineering": (["Chip Huyen"], "2025", ""),
    "Deep Learning for the Life Sciences": (
        ["Bharath Ramsundar", "Peter Eastman", "Patrick Walters", "Vijay Pande"],
        "2019",
        "",
    ),
    "Generative Deep Learning": (["David Foster"], "2023", "Second Edition"),
    "Communication Patterns": (["Jacqui Read"], "2024", ""),
    "Explainable AI for Practitioners": (
        ["Michael Munn", "David Pitman"],
        "2022",
        "Early Release",
    ),
    "Hands-On Large Language Models": (
        ["Jay Alammar", "Maarten Grootendorst"],
        "2024",
        "",
    ),
    "Building Machine Learning Powered Applications": (
        ["Emmanuel Ameisen"],
        "2020",
        "",
    ),
    "Low-Code AI": (["Gwendolyn Stripling", "Michael Abel"], "2023", ""),
    "Practical Machine Learning for Computer Vision": (
        ["Valliappa Lakshmanan", "Martin Görner", "Ryan Gillard"],
        "2021",
        "",
    ),
    "Practical MLOps": (["Noah Gift", "Alfredo Deza"], "2021", ""),
    "Natural Language Processing with Transformers, Revised Edition": (
        ["Lewis Tunstall", "Leandro von Werra", "Thomas Wolf"],
        "2022",
        "Revised Edition",
    ),
    "Reinforcement Learning": (["Phil Winder"], "2021", ""),
    "Mastering API Architecture": (
        ["James Gough", "Daniel Bryant", "Matthew Auburn"],
        "2023",
        "",
    ),
    "AI at the Edge": (["Daniel Situnayake", "Jenny Plunkett"], "2023", ""),
    "Programming the Internet of Things": (["Andy King"], "2021", ""),
}


def file_hash(path: Path) -> str:
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def ingest(source: Path, project: Path) -> list[dict]:
    source, project = source.resolve(), project.resolve()
    if not source.is_dir():
        raise ValueError("Không tìm thấy thư mục sách nguồn.")
    pdfs = sorted(source.rglob("*.pdf"))
    if not pdfs:
        raise ValueError("Thư mục chưa có PDF.")
    renderer = shutil.which("pdftoppm")
    if not renderer:
        raise ValueError("Cần pdftoppm để tạo bìa từ PDF.")
    target = project / "assets/textbooks/oreilly"
    covers = target / "covers"
    covers.mkdir(parents=True, exist_ok=True)
    entries = []
    logging.getLogger("pypdf").setLevel(logging.ERROR)
    for path in pdfs:
        reader = PdfReader(path)
        title = str((reader.metadata or {}).get("/Title") or path.stem).strip()
        known = VERIFIED.get(title)
        if known:
            authors, year, edition = known
        else:
            authors = [
                s.strip()
                for s in str((reader.metadata or {}).get("/Author") or "").split(";")
                if s.strip()
            ]
            front = " ".join((page.extract_text() or "") for page in reader.pages[:8])
            match = re.search(r"Copyright.{0,15}((?:19|20)\d{2})", front)
            year, edition = (match.group(1) if match else ""), ""
        group = next(
            (
                part
                for part in reversed(path.relative_to(source).parts[:-1])
                if part in GROUPS
            ),
            "",
        )
        category, level = GROUPS.get(group, ("Công nghệ thông tin", "Chưa phân loại"))
        if title in {"Low-Code AI", "Programming the Internet of Things"}:
            level = "Nhập môn"
        digest = file_hash(path)
        book_id = "oreilly-" + digest[:16]
        destination = target / (book_id + ".pdf")
        if not destination.exists() or file_hash(destination) != digest:
            shutil.copy2(path, destination)
        cover = covers / (book_id + ".jpg")
        if not cover.exists():
            subprocess.run(
                [
                    renderer,
                    "-f",
                    "1",
                    "-singlefile",
                    "-scale-to",
                    "600",
                    "-jpeg",
                    "-jpegopt",
                    "quality=85",
                    str(path),
                    str(cover.with_suffix("")),
                ],
                check=True,
                capture_output=True,
            )
        entries.append(
            {
                "id": book_id,
                "title": title,
                "authors": authors,
                "year": year,
                "edition": edition,
                "publisher": "O’Reilly Media",
                "category": category,
                "level": level,
                "country": "Hoa Kỳ",
                "language": "Tiếng Anh",
                "description": f"Tài liệu về {category.lower()}."
                + (f" Bản {edition}." if edition else ""),
                "fileUrl": f"/assets/textbooks/oreilly/{book_id}.pdf",
                "coverUrl": f"/assets/textbooks/oreilly/covers/{book_id}.jpg",
                "pageCount": len(reader.pages),
                "fileBytes": path.stat().st_size,
                "sha256": digest,
                "sourceCollection": "oreilly_books_collection",
                "sourceRelativePath": path.relative_to(source).as_posix(),
            }
        )
        print(f"Đã nhập: {title} ({len(reader.pages)} trang)", flush=True)
    catalog = project / "assets/textbook-catalog.json"
    current = (
        json.loads(catalog.read_text(encoding="utf-8"))
        if catalog.exists()
        else {"version": 1, "books": []}
    )
    others = [
        book
        for book in current.get("books", [])
        if book.get("sourceCollection") != "oreilly_books_collection"
    ]
    current["books"] = others + sorted(
        entries, key=lambda book: (book["category"], book["title"])
    )
    catalog.write_text(
        json.dumps(current, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
        newline="\n",
    )
    report = [
        "# Phân loại bộ sách O’Reilly",
        "",
        f"Đã nhập {len(entries)} PDF vào thư viện local, giữ nguyên tệp gốc.",
        "",
        "| Chủ đề | Số sách |",
        "|---|---:|",
    ]
    report += [
        f"| {category} | {count} |"
        for category, count in sorted(
            Counter(book["category"] for book in entries).items()
        )
    ]
    report += [
        "",
        "| Sách | Tác giả | Năm bản quyền | Trang | Mức độ tham khảo |",
        "|---|---|---:|---:|---|",
    ]
    report += [
        f"| {book['title']} | {', '.join(book['authors'])} | {book['year']} | "
        f"{book['pageCount']} | {book['level']} |"
        for book in sorted(entries, key=lambda book: book["category"])
    ]
    report += [
        "",
        (
            "Năm lấy từ phần bản quyền đã đối chiếu; mức độ là nhãn phân loại tham khảo. "
            "Explainable AI for Practitioners là bản Early Release (74 trang), không ghi "
            "nhận là bản hoàn chỉnh."
        ),
        "",
        (
            "PDF và bìa nằm trong assets/textbooks/oreilly/ và được bỏ qua bởi Git. Danh "
            "mục giữ metadata và SHA-256 để đối chiếu; không cần API AI để lập danh mục."
        ),
        "",
    ]
    (project / "docs/PHAN_LOAI_SACH_OREILLY.md").write_text(
        "\n".join(report), encoding="utf-8", newline="\n"
    )
    return entries


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", required=True, type=Path)
    parser.add_argument(
        "--project", type=Path, default=Path(__file__).resolve().parents[1]
    )
    args = parser.parse_args()
    books = ingest(args.source, args.project)
    print(
        f"Hoàn tất {len(books)} sách, {len({book['category'] for book in books})} nhóm."
    )
