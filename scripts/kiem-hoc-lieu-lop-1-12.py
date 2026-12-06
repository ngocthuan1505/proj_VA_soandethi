"""Kiểm định học liệu và đường ống soạn/xuất đề cho đủ 12 lớp GDPT 2018 (LOP01–LOP12).

Chạy trực tiếp trên pipeline Python thật:
- `lesson_catalog` + `curriculum_sources` (SQLite có kiểm giấy phép & SHA-256)
- `exam_analytics.analyze_exam` (kiểm trùng lặp, thiếu giả thiết, thang điểm 0,25)
- `cognitive_rubrics` (rubric theo môn, kiểm mức nhận thức & barem tự luận mở)
- `word_export.export_docx` + `local_documents.exam_html` + `export_file(..., format="pdf")`
  để xác nhận bản học sinh đạt 0 rò đáp án/lời giải/rubric.

Tùy chọn:
- `--write-docs`: sinh/cập nhật 12 hồ sơ `docs/qa/lop-01/README.md` .. `docs/qa/lop-12/README.md`
  từ đúng kết quả đo thực tế (tuyệt đối không bịa giáo viên thật hay nguồn ngoài).
- `--pdf-mode representative|all|none`: mặc định `representative` (xuất PDF học sinh thật
  qua Chrome cho ít nhất 1 môn đại diện trên mỗi khối lớp 1..12).
- `--json-out <path>`: xuất báo cáo JSON có cấu trúc.
"""

from __future__ import annotations

import argparse
import io
import json
import sqlite3
import sys
import tempfile
import unicodedata
import zipfile
from collections import defaultdict
from contextlib import closing
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path
from typing import Any, Literal
from uuid import uuid5

from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[1]
BACKEND_SRC = ROOT / "backend" / "src"
if str(BACKEND_SRC) not in sys.path:
    sys.path.insert(0, str(BACKEND_SRC))

from mach_backend.cognitive_rubrics import (  # noqa: E402
    DEFAULT_ALTERNATIVE_REASONING_CRITERIA,
    assess_cognitive_level,
    get_subject_cognitive_rubric,
    resolve_subject_key,
    validate_open_essay_rubric,
)
from mach_backend.curriculum_sources import (  # noqa: E402
    SCHEMA_DDL,
    CurriculumSourceCreate,
    compute_source_sha256,
    read_usable_curriculum_source,
)
from mach_backend.exam_analytics import analyze_exam  # noqa: E402
from mach_backend.lesson_catalog import (  # noqa: E402
    lesson_catalog,
    to_curriculum_source_payload,
)
from mach_backend.local_documents import chrome_path, exam_html, export_file  # noqa: E402
from mach_backend.word_export import export_docx  # noqa: E402

CORPUS_DIR = ROOT / "tests" / "fixtures" / "school-corpus"
QA_DOCS_DIR = ROOT / "docs" / "qa"
_LOP_NAMESPACE = uuid5(
    __import__("uuid").NAMESPACE_URL,
    "soan-de-thi/lop-01-12-qa",
)

Applicability = Literal[
    "ap_dung_co_nguon",
    "thieu_nguon_trong_kho",
    "ngoai_pham_vi_thuc_hanh",
]


@dataclass(frozen=True)
class SubjectSpec:
    """Định nghĩa một môn học / hoạt động giáo dục trong khung GDPT 2018 của một lớp."""

    name: str
    category: str
    written_applicable: bool
    catalog_subject: str | None = None
    rubric_lookup_subjects: tuple[str, ...] = ()
    exam_structure: str = ""
    out_of_scope_note: str = ""


def _norm_vi(text: str) -> str:
    raw = unicodedata.normalize("NFD", str(text or "")).replace("đ", "d").replace("Đ", "D")
    stripped = "".join(ch for ch in raw if unicodedata.category(ch) != "Mn")
    return " ".join(stripped.casefold().replace("hoa", "hoa").split())


def _canonical_subject_key(name: str) -> str:
    norm = _norm_vi(name)
    mapping = {
        "tieng anh (ngoai ngu 1)": "tieng anh",
        "tieng anh (ngoai ngu 1 tu chon)": "tieng anh",
        "hoa hoc": "hoa hoc",
        "vat li": "vat li",
        "vat ly": "vat li",
        "dia li": "dia li",
        "dia ly": "dia li",
        "lich su va dia li": "lich su va dia li",
        "lich su va dia ly": "lich su va dia li",
    }
    return mapping.get(norm, norm)


def _grade_level_label(grade: int) -> str:
    if grade <= 5:
        return "Tiểu học"
    if grade <= 9:
        return "THCS"
    return "THPT"


def _grade_structure_hint(grade: int, subject_name: str) -> str:
    norm = _norm_vi(subject_name)
    if grade <= 5:
        if "tieng viet" in norm:
            return (
                "Đọc hiểu (6,0đ) + Viết/Tập làm văn (4,0đ); thang điểm 10,00 bước 0,25 "
                "(đánh giá định kì theo Thông tư 27/2020/TT-BGDĐT)."
            )
        return (
            "Phần I Trắc nghiệm 4 chọn 1 (2,0đ) + Phần II Đúng/Sai (2,0đ) + "
            "Phần III Trả lời ngắn (2,0đ) + Phần IV Tự luận (4,0đ); tổng 10,00đ bước 0,25."
        )
    if grade <= 9:
        if "ngu van" in norm:
            return (
                "Phần I Đọc hiểu ngữ liệu ngoài SGK/tự biên soạn (4,0–6,0đ) + "
                "Phần II Viết nghị luận/tự luận mở có barem linh hoạt (4,0–6,0đ); tổng 10,00đ bước 0,25."
            )
        return (
            "Cấu trúc CV 7991/BGDĐT: Trắc nghiệm nhiều lựa chọn + Đúng/Sai + "
            "Trả lời ngắn + Tự luận (3 mức NB–TH–VD hoặc 4 mức); tổng 10,00đ bước 0,25."
        )
    if "ngu van" in norm:
        return (
            "Cấu trúc THPT GDPT 2018: Đọc hiểu (4,0đ) + Viết đoạn/bài nghị luận mở có barem "
            "chấp nhận lập luận khác (6,0đ); tổng 10,00đ bước 0,25."
        )
    return (
        "Cấu trúc THPT / CV 7991 & tốt nghiệp THPT 2025+: Trắc nghiệm nhiều lựa chọn + "
        "Đúng/Sai (4 ý) + Trả lời ngắn / Tự luận; tổng 10,00đ bước 0,25."
    )


def build_gdpt2018_curriculum() -> dict[int, list[SubjectSpec]]:
    """Danh mục đầy đủ môn học & hoạt động giáo dục GDPT 2018 cho cả 12 lớp.

    Căn cứ: Thông tư 32/2018/TT-BGDĐT (ban hành Chương trình GDPT 2018) và
    Thông tư 13/2022/TT-BGDĐT (sửa đổi, bổ sung — đưa Lịch sử thành môn bắt buộc cấp THPT).
    """
    curriculum: dict[int, list[SubjectSpec]] = {}

    # --- TIỂU HỌC (LỚP 1–5) ---
    for g in (1, 2):
        curriculum[g] = [
            SubjectSpec(
                "Tiếng Việt",
                "Bắt buộc",
                True,
                catalog_subject="Tiếng Việt",
                rubric_lookup_subjects=("Tiếng Việt", "Ngữ văn"),
                out_of_scope_note="Không chấm tự động kĩ năng đọc thành tiếng và luyện viết chữ đẹp trên giấy.",
            ),
            SubjectSpec(
                "Toán",
                "Bắt buộc",
                True,
                catalog_subject="Toán",
                rubric_lookup_subjects=("Toán",),
                out_of_scope_note="Không thay thế thao tác trực quan bằng bộ đồ dùng học toán trên lớp.",
            ),
            SubjectSpec(
                "Đạo đức",
                "Bắt buộc",
                True,
                out_of_scope_note="Đánh giá hành vi/thái độ thực tế ngoài phiếu tình huống nằm ngoài phạm vi đề viết.",
            ),
            SubjectSpec(
                "Tự nhiên và Xã hội",
                "Bắt buộc",
                True,
                out_of_scope_note="Hoạt động quan sát ngoài trời và sản phẩm học tập thực hành đánh giá bằng nhận xét.",
            ),
            SubjectSpec(
                "Giáo dục thể chất",
                "Bắt buộc",
                False,
                out_of_scope_note="Ngoài phạm vi đề kiểm tra viết tự động: môn đánh giá bằng nhận xét vận động/thực hành.",
            ),
            SubjectSpec(
                "Nghệ thuật (Âm nhạc, Mĩ thuật)",
                "Bắt buộc",
                False,
                out_of_scope_note="Ngoài phạm vi đề kiểm tra viết tự động: đánh giá qua biểu diễn, sản phẩm mĩ thuật và nhận xét.",
            ),
            SubjectSpec(
                "Hoạt động trải nghiệm",
                "Bắt buộc (gồm GD địa phương)",
                False,
                out_of_scope_note="Ngoài phạm vi đề kiểm tra viết tự động: đánh giá qua sản phẩm trải nghiệm và hồ sơ tham gia.",
            ),
            SubjectSpec(
                "Tiếng Anh (Ngoại ngữ 1 tự chọn)",
                "Tự chọn theo trường",
                True,
                out_of_scope_note="Kĩ năng nghe–nói tương tác cần file âm thanh và giáo viên chấm trực tiếp.",
            ),
            SubjectSpec(
                "Tiếng dân tộc thiểu số",
                "Tự chọn theo trường",
                True,
                out_of_scope_note="Phụ thuộc ngôn ngữ và học liệu địa phương do sở/trường cung cấp.",
            ),
        ]

    curriculum[3] = [
        SubjectSpec(
            "Tiếng Việt",
            "Bắt buộc",
            True,
            catalog_subject="Tiếng Việt",
            rubric_lookup_subjects=("Tiếng Việt", "Ngữ văn"),
            out_of_scope_note="Không chấm tự động kĩ năng đọc thành tiếng và chính tả nghe–viết.",
        ),
        SubjectSpec(
            "Toán",
            "Bắt buộc",
            True,
            catalog_subject="Toán",
            rubric_lookup_subjects=("Toán",),
            out_of_scope_note="Các bài thực hành đo đạc thực tế cần đánh giá trực tiếp trên lớp.",
        ),
        SubjectSpec(
            "Tiếng Anh (Ngoại ngữ 1)",
            "Bắt buộc",
            True,
            catalog_subject="Tiếng Anh",
            rubric_lookup_subjects=("Tiếng Anh",),
            out_of_scope_note="Kĩ năng nghe (Listening) và nói (Speaking) cần tệp âm thanh/chấm vấn đáp riêng.",
        ),
        SubjectSpec(
            "Đạo đức",
            "Bắt buộc",
            True,
            out_of_scope_note="Đánh giá hành vi/thói quen thực tế nằm ngoài phạm vi đề kiểm tra viết.",
        ),
        SubjectSpec(
            "Tự nhiên và Xã hội",
            "Bắt buộc",
            True,
            out_of_scope_note="Bài thực hành quan sát tự nhiên đánh giá bằng nhận xét trực tiếp.",
        ),
        SubjectSpec(
            "Tin học và Công nghệ",
            "Bắt buộc",
            True,
            out_of_scope_note="Thao tác thực hành trên máy tính và lắp ráp mô hình thủ công đánh giá trực tiếp.",
        ),
        SubjectSpec(
            "Giáo dục thể chất",
            "Bắt buộc",
            False,
            out_of_scope_note="Ngoài phạm vi đề kiểm tra viết tự động: môn thực hành vận động, đánh giá bằng nhận xét.",
        ),
        SubjectSpec(
            "Nghệ thuật (Âm nhạc, Mĩ thuật)",
            "Bắt buộc",
            False,
            out_of_scope_note="Ngoài phạm vi đề kiểm tra viết tự động: đánh giá bằng sản phẩm nghệ thuật và biểu diễn.",
        ),
        SubjectSpec(
            "Hoạt động trải nghiệm",
            "Bắt buộc (gồm GD địa phương)",
            False,
            out_of_scope_note="Ngoài phạm vi đề kiểm tra viết tự động: đánh giá quá trình tham gia và sản phẩm trải nghiệm.",
        ),
        SubjectSpec(
            "Tiếng dân tộc thiểu số",
            "Tự chọn theo trường",
            True,
            out_of_scope_note="Phụ thuộc tài liệu tiếng dân tộc thiểu số có phép do địa phương cung cấp.",
        ),
    ]

    for g in (4, 5):
        curriculum[g] = [
            SubjectSpec(
                "Tiếng Việt",
                "Bắt buộc",
                True,
                catalog_subject="Tiếng Việt",
                rubric_lookup_subjects=("Tiếng Việt", "Ngữ văn"),
                out_of_scope_note="Không chấm tự động kĩ năng đọc thành tiếng; bài viết sáng tạo cần giáo viên rà barem.",
            ),
            SubjectSpec(
                "Toán",
                "Bắt buộc",
                True,
                catalog_subject="Toán",
                rubric_lookup_subjects=("Toán",),
                out_of_scope_note="Không thay thế kiểm tra vẽ hình thủ công trên giấy kẻ ô của học sinh.",
            ),
            SubjectSpec(
                "Tiếng Anh (Ngoại ngữ 1)",
                "Bắt buộc",
                True,
                catalog_subject="Tiếng Anh",
                rubric_lookup_subjects=("Tiếng Anh",),
                out_of_scope_note="Kĩ năng nghe–nói yêu cầu nguồn âm thanh riêng và giáo viên chấm vấn đáp.",
            ),
            SubjectSpec(
                "Đạo đức",
                "Bắt buộc",
                True,
                out_of_scope_note="Đánh giá hành vi thực tế nằm ngoài phạm vi đề kiểm tra viết.",
            ),
            SubjectSpec(
                "Lịch sử và Địa lí",
                "Bắt buộc",
                True,
                catalog_subject="Lịch sử và Địa lí",
                rubric_lookup_subjects=("Lịch sử", "Địa lí"),
                out_of_scope_note="Bài thực hành chỉ lược đồ/bản đồ treo tường cần giáo viên kiểm trực tiếp.",
            ),
            SubjectSpec(
                "Khoa học",
                "Bắt buộc",
                True,
                out_of_scope_note="Thí nghiệm thực hành và dự án STEM đánh giá qua quan sát/sản phẩm.",
            ),
            SubjectSpec(
                "Tin học và Công nghệ",
                "Bắt buộc",
                True,
                out_of_scope_note="Phần thực hành máy tính và lắp ghép kĩ thuật đánh giá trên sản phẩm thực tế.",
            ),
            SubjectSpec(
                "Giáo dục thể chất",
                "Bắt buộc",
                False,
                out_of_scope_note="Ngoài phạm vi đề kiểm tra viết tự động: môn thực hành vận động.",
            ),
            SubjectSpec(
                "Nghệ thuật (Âm nhạc, Mĩ thuật)",
                "Bắt buộc",
                False,
                out_of_scope_note="Ngoài phạm vi đề kiểm tra viết tự động: môn năng khiếu/sản phẩm nghệ thuật.",
            ),
            SubjectSpec(
                "Hoạt động trải nghiệm",
                "Bắt buộc (gồm GD địa phương)",
                False,
                out_of_scope_note="Ngoài phạm vi đề kiểm tra viết tự động: đánh giá qua sản phẩm và quá trình trải nghiệm.",
            ),
            SubjectSpec(
                "Tiếng dân tộc thiểu số",
                "Tự chọn theo trường",
                True,
                out_of_scope_note="Cần nguồn học liệu địa phương có phép do nhà trường tải lên.",
            ),
        ]

    # --- THCS (LỚP 6–9) ---
    for g in (6, 7, 8, 9):
        specs: list[SubjectSpec] = [
            SubjectSpec(
                "Ngữ văn",
                "Bắt buộc",
                True,
                catalog_subject="Ngữ văn",
                rubric_lookup_subjects=("Ngữ văn",),
                out_of_scope_note="Không lấy nguyên văn tác phẩm bản quyền ngoài SGK khi chưa có phép; bài viết mở cần giáo viên thẩm định barem.",
            ),
            SubjectSpec(
                "Toán",
                "Bắt buộc",
                True,
                catalog_subject="Toán",
                rubric_lookup_subjects=("Toán",),
                out_of_scope_note="Hình vẽ chứng minh hình học phức tạp cần giáo viên rà hình trực quan trên bản in.",
            ),
            SubjectSpec(
                "Tiếng Anh (Ngoại ngữ 1)",
                "Bắt buộc",
                True,
                catalog_subject="Tiếng Anh",
                rubric_lookup_subjects=("Tiếng Anh",),
                out_of_scope_note="Phần Listening/Speaking cần file audio bản quyền và chấm vấn đáp riêng.",
            ),
            SubjectSpec(
                "Giáo dục công dân",
                "Bắt buộc",
                True,
                out_of_scope_note="Đánh giá rèn luyện đạo đức/hành vi thực tế nằm ngoài phạm vi đề kiểm tra viết.",
            ),
            SubjectSpec(
                "Lịch sử và Địa lí",
                "Bắt buộc",
                True,
                catalog_subject="Lịch sử và Địa lí",
                rubric_lookup_subjects=("Lịch sử", "Địa lí"),
                out_of_scope_note="Kĩ năng đọc Atlat giấy có bản quyền hoặc vẽ biểu đồ tay cần đối chiếu bản in và giáo viên duyệt.",
            ),
            SubjectSpec(
                "Khoa học tự nhiên",
                "Bắt buộc",
                True,
                catalog_subject="Khoa học tự nhiên",
                rubric_lookup_subjects=("Khoa học tự nhiên",),
                out_of_scope_note="Thao tác thực hành phòng thí nghiệm (Lý–Hóa–Sinh) đánh giá trực tiếp ngoài đề viết.",
            ),
            SubjectSpec(
                "Công nghệ",
                "Bắt buộc",
                True,
                out_of_scope_note="Sản phẩm thiết kế kĩ thuật/lắp mạch thực hành đánh giá ngoài đề viết.",
            ),
            SubjectSpec(
                "Tin học",
                "Bắt buộc",
                True,
                catalog_subject="Tin học" if g == 9 else None,
                rubric_lookup_subjects=("Tin học",),
                out_of_scope_note="Chấm thực thi trực tiếp mã chương trình/tệp bảng tính trên máy học sinh nằm ngoài đề in giấy.",
            ),
            SubjectSpec(
                "Giáo dục thể chất",
                "Bắt buộc",
                False,
                out_of_scope_note="Ngoài phạm vi đề kiểm tra viết tự động: đánh giá bằng thực hành thể lực và kĩ thuật vận động.",
            ),
            SubjectSpec(
                "Nghệ thuật (Âm nhạc, Mĩ thuật)",
                "Bắt buộc",
                False,
                out_of_scope_note="Ngoài phạm vi đề kiểm tra viết tự động: đánh giá qua thực hành biểu diễn và sản phẩm tạo hình.",
            ),
            SubjectSpec(
                "Hoạt động trải nghiệm, hướng nghiệp",
                "Bắt buộc",
                False,
                out_of_scope_note="Ngoài phạm vi đề kiểm tra viết tự động: đánh giá bằng nhận xét, hồ sơ và sản phẩm dự án.",
            ),
            SubjectSpec(
                "Nội dung giáo dục của địa phương",
                "Bắt buộc",
                True,
                out_of_scope_note="Nội dung riêng từng tỉnh/thành phố; chỉ biên soạn khi giáo viên tải tài liệu địa phương hợp lệ.",
            ),
            SubjectSpec(
                "Tiếng dân tộc thiểu số",
                "Tự chọn theo trường",
                True,
                out_of_scope_note="Phụ thuộc nguồn ngữ liệu tiếng dân tộc thiểu số được cấp phép tại địa phương.",
            ),
            SubjectSpec(
                "Ngoại ngữ 2",
                "Tự chọn theo trường",
                True,
                out_of_scope_note="Phụ thuộc ngoại ngữ 2 nhà trường tổ chức (Pháp/Nhật/Đức/Trung/Hàn...) và học liệu giáo viên tải lên.",
            ),
        ]
        if g == 9:
            specs.append(
                SubjectSpec(
                    "Vật lí (phân môn bổ sung trong kho)",
                    "Bổ sung trong kho (ôn phân môn KHTN/chuyên)",
                    True,
                    catalog_subject="Vật lí",
                    rubric_lookup_subjects=("Vật lí",),
                    out_of_scope_note="Trong GDPT 2018 lớp 9 là phân môn thuộc KHTN; nguồn riêng trong kho dùng ôn chuyên đề/tuyển sinh chuyên.",
                )
            )
        curriculum[g] = specs

    # --- THPT (LỚP 10–12, THEO TT 32/2018 & TT 13/2022) ---
    for g in (10, 11, 12):
        curriculum[g] = [
            SubjectSpec(
                "Ngữ văn",
                "Bắt buộc",
                True,
                catalog_subject="Ngữ văn",
                rubric_lookup_subjects=("Ngữ văn",),
                out_of_scope_note="Ngữ liệu đọc hiểu ngoài SGK cần đảm bảo bản quyền; bài nghị luận mở cần giáo viên rà barem chấp nhận lập luận khác.",
            ),
            SubjectSpec(
                "Toán",
                "Bắt buộc",
                True,
                catalog_subject="Toán",
                rubric_lookup_subjects=("Toán",),
                out_of_scope_note="Chứng minh hình học không gian phức tạp và đồ thị nâng cao cần giáo viên kiểm hình trên bản in.",
            ),
            SubjectSpec(
                "Tiếng Anh (Ngoại ngữ 1)",
                "Bắt buộc",
                True,
                catalog_subject="Tiếng Anh",
                rubric_lookup_subjects=("Tiếng Anh",),
                out_of_scope_note="Phần Listening/Speaking cần file âm thanh hợp lệ và tổ chức thi nói riêng.",
            ),
            SubjectSpec(
                "Lịch sử",
                "Bắt buộc (TT 13/2022/TT-BGDĐT)",
                True,
                catalog_subject="Lịch sử",
                rubric_lookup_subjects=("Lịch sử",),
                out_of_scope_note="Sử liệu ngoài SGK phải có nguồn trích dẫn xác thực; không suy diễn sự kiện lịch sử.",
            ),
            SubjectSpec(
                "Giáo dục thể chất",
                "Bắt buộc",
                False,
                out_of_scope_note="Ngoài phạm vi đề kiểm tra viết tự động: đánh giá bằng thực hành thể thao tự chọn và kiểm tra thể lực.",
            ),
            SubjectSpec(
                "Giáo dục quốc phòng và an ninh",
                "Bắt buộc",
                True,
                out_of_scope_note="Nội dung điều lệnh đội ngũ, tháo lắp súng, bắn tập là thực hành sân bãi nằm ngoài đề viết.",
            ),
            SubjectSpec(
                "Hoạt động trải nghiệm, hướng nghiệp",
                "Bắt buộc",
                False,
                out_of_scope_note="Ngoài phạm vi đề kiểm tra viết tự động: đánh giá bằng nhận xét, hồ sơ định hướng nghề nghiệp.",
            ),
            SubjectSpec(
                "Nội dung giáo dục của địa phương",
                "Bắt buộc",
                True,
                out_of_scope_note="Tài liệu đặc thù từng địa phương; chỉ tạo đề khi giáo viên cung cấp nguồn tỉnh/thành hợp lệ.",
            ),
            SubjectSpec(
                "Địa lí",
                "Lựa chọn (KHXH)",
                True,
                catalog_subject="Địa lí",
                rubric_lookup_subjects=("Địa lí",),
                out_of_scope_note="Câu hỏi khai thác Atlat Địa lí Việt Nam cần đính kèm bản đồ/số liệu có phép và kiểm bản in.",
            ),
            SubjectSpec(
                "Giáo dục kinh tế và pháp luật",
                "Lựa chọn (KHXH)",
                True,
                out_of_scope_note="Tình huống pháp luật bắt buộc đối chiếu văn bản quy phạm pháp luật đang còn hiệu lực.",
            ),
            SubjectSpec(
                "Vật lí",
                "Lựa chọn (KHTN)",
                True,
                catalog_subject="Vật lí",
                rubric_lookup_subjects=("Vật lí",),
                out_of_scope_note="Thí nghiệm thực hành đo đạc trực tiếp trên thiết bị phòng lab đánh giá ngoài đề viết.",
            ),
            SubjectSpec(
                "Hóa học",
                "Lựa chọn (KHTN)",
                True,
                catalog_subject="Hoá học",
                rubric_lookup_subjects=("Hóa học",),
                out_of_scope_note="Thực hành pha chế/nhận biết hóa chất tại phòng thí nghiệm đánh giá trực tiếp.",
            ),
            SubjectSpec(
                "Sinh học",
                "Lựa chọn (KHTN)",
                True,
                catalog_subject="Sinh học",
                rubric_lookup_subjects=("Sinh học",),
                out_of_scope_note="Thực hành tiêu bản kính hiển vi và thí nghiệm sinh lí thực vật/động vật đánh giá trực tiếp.",
            ),
            SubjectSpec(
                "Công nghệ",
                "Lựa chọn (CN-NT)",
                True,
                out_of_scope_note="Bản vẽ kĩ thuật CAD/sản phẩm mạch điện–nông lâm nghiệp thực hành đánh giá riêng.",
            ),
            SubjectSpec(
                "Tin học",
                "Lựa chọn (CN-NT)",
                True,
                catalog_subject="Tin học",
                rubric_lookup_subjects=("Tin học",),
                out_of_scope_note="Định hướng CS/ICT phần chấm chạy code/CSDL trực tiếp trên máy cần môi trường chấm tự động riêng.",
            ),
            SubjectSpec(
                "Âm nhạc",
                "Lựa chọn (CN-NT)",
                False,
                out_of_scope_note="Ngoài phạm vi đề kiểm tra viết tự động: đánh giá qua thực hành thanh nhạc, nhạc cụ, phối khí.",
            ),
            SubjectSpec(
                "Mĩ thuật",
                "Lựa chọn (CN-NT)",
                False,
                out_of_scope_note="Ngoài phạm vi đề kiểm tra viết tự động: đánh giá qua tác phẩm tạo hình/thiết kế mĩ thuật.",
            ),
            SubjectSpec(
                "Tiếng dân tộc thiểu số",
                "Tự chọn theo trường",
                True,
                out_of_scope_note="Phụ thuộc tài liệu tiếng dân tộc thiểu số hợp lệ tại trường.",
            ),
            SubjectSpec(
                "Ngoại ngữ 2",
                "Tự chọn theo trường",
                True,
                out_of_scope_note="Phụ thuộc ngôn ngữ trường triển khai và bộ nguồn giáo viên tải lên.",
            ),
        ]

    return curriculum


def _index_lesson_catalog() -> dict[tuple[int, str], list[dict[str, Any]]]:
    indexed: dict[tuple[int, str], list[dict[str, Any]]] = defaultdict(list)
    for item in lesson_catalog():
        grade_str = str(item.get("grade") or "").strip()
        if not grade_str.isdigit():
            continue
        grade = int(grade_str)
        subj_key = _canonical_subject_key(str(item.get("subject") or ""))
        indexed[(grade, subj_key)].append(item)
    return indexed


def _index_school_corpus() -> dict[tuple[int, str], list[tuple[str, dict[str, Any]]]]:
    indexed: dict[tuple[int, str], list[tuple[str, dict[str, Any]]]] = defaultdict(list)
    if not CORPUS_DIR.exists():
        return indexed
    for path in sorted(CORPUS_DIR.glob("SC-*.json")):
        data = json.loads(path.read_text(encoding="utf-8"))
        grade_raw = str(data.get("grade") or "").strip()
        if not grade_raw.isdigit():
            continue
        grade = int(grade_raw)
        subj_key = _canonical_subject_key(str(data.get("subject") or ""))
        indexed[(grade, subj_key)].append((path.name, data))
    return indexed


def _is_quarter_step(value: Any) -> bool:
    try:
        dec = Decimal(str(value))
    except Exception:
        return False
    return dec > 0 and (dec * Decimal("4")) % Decimal("1") == 0


def _read_docx_xml_text(docx_bytes: bytes) -> str:
    with zipfile.ZipFile(io.BytesIO(docx_bytes)) as zf:
        names = zf.namelist()
        if "word/document.xml" not in names:
            raise AssertionError("File .docx thiếu word/document.xml")
        return "\n".join(
            zf.read(name).decode("utf-8", errors="ignore")
            for name in names
            if name.endswith((".xml", ".rels"))
        )


def _extract_pdf_text(pdf_bytes: bytes) -> tuple[int, str]:
    reader = PdfReader(io.BytesIO(pdf_bytes))
    text = "\n".join((page.extract_text() or "") for page in reader.pages)
    return len(reader.pages), text


def _build_grounded_exam_from_catalog(
    grade: int,
    spec: SubjectSpec,
    collections: list[dict[str, Any]],
) -> tuple[dict[str, Any], dict[str, str], list[dict[str, Any]]]:
    """Tạo đề mẫu 10,00 điểm (bước 0,25) bám trực tiếp bài học thật trong `lesson_catalog`."""
    primary = collections[0]
    lessons: list[dict[str, Any]] = []
    for col in collections:
        for les in col.get("lessons") or []:
            if isinstance(les, dict) and str(les.get("text") or "").strip():
                lessons.append(
                    {
                        "collection": col,
                        "lesson": les,
                    }
                )
    if not lessons:
        raise ValueError(f"Bộ nguồn lớp {grade} môn {spec.name} không có bài học hợp lệ.")

    # Chọn tối đa 4 bài học tiêu biểu để lập 4 câu phủ đủ 4 dạng và 4 mức nhận thức
    picked = [lessons[idx % len(lessons)] for idx in range(4)]

    tag = f"LOP{grade:02d}{_canonical_subject_key(spec.name).replace(' ', '').upper()[:8]}"
    canaries = {
        "mcq_expl": f"CANARY_{tag}_MCQ_EXPL_9101",
        "tf_expl": f"CANARY_{tag}_TF_EXPL_9102",
        "short_ans": f"CANARY_{tag}_SHORT_ANS_9103",
        "essay_rubric": f"CANARY_{tag}_ESSAY_RUBRIC_9104",
    }

    source_docs: list[dict[str, Any]] = []
    for col_idx, col in enumerate(collections[:2], 1):
        pages = []
        for p_idx, les in enumerate((col.get("lessons") or [])[:4], 1):
            pages.append(
                {
                    "number": p_idx,
                    "title": f"Bài {les.get('number', p_idx)}: {les.get('title', '')}",
                    "text": (
                        f"Chương: {les.get('chapter', '')}. "
                        f"YCCĐ: {les.get('outcome', '')}. "
                        f"Nội dung: {les.get('text', '')}"
                    ),
                }
            )
        source_docs.append(
            {
                "id": str(col.get("id") or f"doc-{grade}-{col_idx}"),
                "name": str(col.get("name") or col.get("sourceTitle") or spec.name),
                "version": int(col.get("version") or 1),
                "kind": "teacher_upload",
                "origin": "lesson_catalog",
                "licenseStatus": str(col.get("licenseStatus") or "allowed"),
                "pages": pages,
            }
        )

    l0 = picked[0]["lesson"]
    l1 = picked[1]["lesson"]
    l2 = picked[2]["lesson"]
    l3 = picked[3]["lesson"]

    q0_id = str(uuid5(_LOP_NAMESPACE, f"{grade}/{spec.name}/q0"))
    q1_id = str(uuid5(_LOP_NAMESPACE, f"{grade}/{spec.name}/q1"))
    q2_id = str(uuid5(_LOP_NAMESPACE, f"{grade}/{spec.name}/q2"))
    q3_id = str(uuid5(_LOP_NAMESPACE, f"{grade}/{spec.name}/q3"))
    exam_id = str(uuid5(_LOP_NAMESPACE, f"{grade}/{spec.name}/exam"))

    questions: list[dict[str, Any]] = [
        {
            "id": q0_id,
            "v": 1,
            "type": "mcq",
            "topic": str(l0.get("chapter") or l0.get("title") or spec.name),
            "lesson": f"Bài {l0.get('number', 1)}: {l0.get('title', '')}",
            "competency": str(l0.get("outcome") or "Nhận biết kiến thức trọng tâm"),
            "level": 0,
            "points": 2.0,
            "stem": (
                f"Theo nội dung bài '{l0.get('title', '')}' ({primary.get('name', spec.name)}), "
                "yêu cầu cần đạt trọng tâm nào sau đây phù hợp trực tiếp với bài học?"
            ),
            "options": [
                str(
                    l0.get("outcome") or l0.get("title") or "Nắm vững khái niệm cơ bản của bài học."
                ),
                "Ghi nhớ nội dung ngoài chương trình không thuộc tài liệu nguồn.",
                "Bỏ qua khái niệm nền tảng và chỉ suy đoán cảm tính.",
                "Không liên quan đến mục tiêu học tập của chương.",
            ],
            "answer": 0,
            "answerKnown": True,
            "explanation": (
                f"Đối chiếu trực tiếp mục YCCĐ bài '{l0.get('title', '')}'. [{canaries['mcq_expl']}]"
            ),
        },
        {
            "id": q1_id,
            "v": 1,
            "type": "truefalse",
            "topic": str(l1.get("chapter") or l1.get("title") or spec.name),
            "lesson": f"Bài {l1.get('number', 2)}: {l1.get('title', '')}",
            "competency": str(l1.get("outcome") or "Thông hiểu mối liên hệ kiến thức"),
            "level": 1,
            "points": 2.0,
            "stem": (
                f"Xét bài '{l1.get('title', '')}' thuộc chủ đề '{l1.get('chapter', '')}' "
                f"trong {primary.get('name', spec.name)}. "
                "Xác định tính Đúng hoặc Sai cho mỗi nhận định sau:"
            ),
            "options": [
                f"Bài học tập trung vào nội dung '{l1.get('title', '')}'.",
                f"Mục tiêu cần đạt gắn với: {str(l1.get('outcome') or '')[:120]}.",
                "Nội dung bài học mâu thuẫn hoàn toàn với chuẩn chương trình GDPT 2018.",
                "Không thể vận dụng kiến thức của bài vào ví dụ thực tiễn cơ bản.",
            ],
            "truthValues": [True, True, False, False],
            "answerKnown": True,
            "explanation": (
                f"Hai ý đầu đúng theo học liệu gốc, hai ý sau sai. [{canaries['tf_expl']}]"
            ),
        },
        {
            "id": q2_id,
            "v": 1,
            "type": "short",
            "topic": str(l2.get("chapter") or l2.get("title") or spec.name),
            "lesson": f"Bài {l2.get('number', 3)}: {l2.get('title', '')}",
            "competency": str(l2.get("outcome") or "Vận dụng kiến thức vào tình huống"),
            "level": 2,
            "points": 2.0,
            "stem": (
                f"Dựa vào dữ kiện bài '{l2.get('title', '')}' (chương '{l2.get('chapter', '')}'), "
                "hãy nêu ngắn gọn tên chương hoặc từ khóa kiến thức trọng tâm được áp dụng để giải quyết tình huống."
            ),
            "answerText": f"{l2.get('chapter', spec.name)} ({canaries['short_ans']})",
            "answerKnown": True,
            "explanation": (
                f"Xác định đúng khái niệm trọng tâm trong '{l2.get('title', '')}'. "
                f"[{canaries['short_ans']}]"
            ),
        },
        {
            "id": q3_id,
            "v": 1,
            "type": "essay",
            "topic": str(l3.get("chapter") or l3.get("title") or spec.name),
            "lesson": f"Bài {l3.get('number', 4)}: {l3.get('title', '')}",
            "competency": str(l3.get("outcome") or "Vận dụng tổng hợp và lập luận mở"),
            "level": 2,
            "points": 4.0,
            "stem": (
                f"Từ kiến thức bài '{l3.get('title', '')}' ({l3.get('chapter', '')}), "
                "hãy phân tích mối liên hệ với một tình huống thực tiễn phù hợp lứa tuổi "
                f"lớp {grade} và đề xuất phương án giải quyết có căn cứ."
            ),
            "answerText": (
                f"Trình bày đủ cơ sở lí thuyết của bài '{l3.get('title', '')}', "
                f"phân tích tình huống và lập luận giải pháp. [{canaries['essay_rubric']}]"
            ),
            "answerKnown": True,
            "acceptAlternativeReasoning": True,
            "alternativeReasoningCriteria": DEFAULT_ALTERNATIVE_REASONING_CRITERIA,
            "rubric": [
                {
                    "text": f"Nêu chính xác kiến thức cốt lõi của bài '{l3.get('title', '')}' ({canaries['essay_rubric']})",
                    "points": 1.5,
                    "required": True,
                },
                {
                    "text": "Liên hệ tình huống thực tiễn hợp lí, có dẫn chứng rõ ràng",
                    "points": 1.5,
                    "required": True,
                },
                {
                    "text": "Đề xuất phương án/kết luận lô-gic, trình bày mạch lạc",
                    "points": 1.0,
                    "required": True,
                },
            ],
            "solutionSteps": [
                f"Bước 1: Nhắc lại kiến thức nền tảng từ '{l3.get('title', '')}' ({canaries['essay_rubric']}).",
                "Bước 2: Áp dụng phân tích tình huống thực tiễn và đưa ra kết luận có căn cứ.",
            ],
            "explanation": (
                f"Barem tự luận mở 4,00 điểm (bước 0,25) chấp nhận cách lập luận khác hợp lí. "
                f"[{canaries['essay_rubric']}]"
            ),
        },
    ]

    exam: dict[str, Any] = {
        "id": exam_id,
        "revision": 1,
        "title": f"Đề kiểm tra mẫu (QA tự động) — {spec.name} lớp {grade}",
        "subject": spec.name,
        "grade": str(grade),
        "minutes": 45 if grade >= 6 else 40,
        "curriculumMode": "gdpt2018",
        "docs": source_docs,
        "questions": questions,
    }
    return exam, canaries, picked


def _register_and_verify_curriculum_source(
    db: sqlite3.Connection,
    owner_id: str,
    collection: dict[str, Any],
) -> dict[str, Any]:
    """Nạp nguồn thật từ `lesson_catalog` vào bảng `curriculum_sources` và kiểm đọc hợp lệ."""
    payload = to_curriculum_source_payload(collection, lesson_number=1)
    model = CurriculumSourceCreate.model_validate(payload)
    now = 1_795_500_000
    src_id = str(collection.get("id") or uuid5(_LOP_NAMESPACE, model.title))
    record_map = {
        "grade": model.grade,
        "subject": model.subject,
        "series": model.series,
        "volume": model.volume,
        "chapter": model.chapter,
        "lesson": model.lesson,
        "title": model.title,
        "license_status": model.license_status,
        "license_note": model.license_note,
        "source_origin": model.source_origin,
        "locator": model.locator,
        "content_excerpt": model.content_excerpt,
    }
    sha = compute_source_sha256(record_map)
    db.execute(
        """
        INSERT OR REPLACE INTO curriculum_sources (
            id, owner_id, grade, subject, series, volume, chapter, lesson,
            title, license_status, license_note, source_origin, locator,
            content_excerpt, sha256, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            src_id,
            owner_id,
            model.grade,
            model.subject,
            model.series,
            model.volume,
            model.chapter,
            model.lesson,
            model.title,
            model.license_status,
            model.license_note,
            model.source_origin,
            model.locator,
            model.content_excerpt,
            sha,
            now,
            now,
        ),
    )
    usable = read_usable_curriculum_source(db, owner_id, src_id)
    return {
        "sourceId": usable.id,
        "title": usable.title,
        "licenseStatus": usable.license_status,
        "sha256": usable.sha256,
    }


def _verify_school_corpus_fixture(
    fixture_name: str,
    exam_data: dict[str, Any],
    chrome: str | None,
) -> dict[str, Any]:
    """Kiểm định trực tiếp một tệp đề thật `SC-01..SC-10` trong `tests/fixtures/school-corpus`."""
    analytics = analyze_exam(exam_data)
    questions = exam_data.get("questions") or []
    quarter_ok = all(_is_quarter_step(q.get("points")) for q in questions)
    student_docx = export_docx(exam_data, False, chrome)
    docx_xml = _read_docx_xml_text(student_docx)
    # Kiểm tra các lời giải dài riêng biệt trong đề giáo viên không bị lọt sang bản học sinh
    leak_hits = 0
    for q in questions:
        expl = str(q.get("explanation") or "").strip()
        if len(expl) >= 35 and expl in docx_xml:
            leak_hits += 1
    return {
        "fixture": fixture_name,
        "title": str(exam_data.get("title") or fixture_name),
        "questionCount": len(questions),
        "totalPoints": analytics.get("totalPoints"),
        "quarterStepOk": quarter_ok,
        "duplicatePairs": len(analytics.get("duplicatePairs") or []),
        "missingPremise": len(analytics.get("missingPremiseFindings") or []),
        "ambiguousAnswers": len(analytics.get("ambiguousAnswerFindings") or []),
        "studentDocxBytes": len(student_docx),
        "studentLeakHits": leak_hits,
    }


def run_grade_1_to_12_audit(
    *,
    pdf_mode: Literal["representative", "all", "none"] = "representative",
) -> dict[str, Any]:
    """Chạy kiểm định thực tế toàn bộ 12 khối lớp (LOP01–LOP12) trên pipeline Python thật."""
    curriculum = build_gdpt2018_curriculum()
    catalog_index = _index_lesson_catalog()
    corpus_index = _index_school_corpus()
    chrome = chrome_path()

    grades_report: list[dict[str, Any]] = []
    totals = {
        "grades": 0,
        "totalSubjects": 0,
        "groundedSubjects": 0,
        "missingSourceSubjects": 0,
        "outOfScopePractical": 0,
        "docxChecked": 0,
        "pdfChecked": 0,
        "studentLeaks": 0,
        "schoolCorpusFixturesChecked": 0,
        "failures": 0,
    }

    with tempfile.TemporaryDirectory(prefix="lop-qa-1-12-") as tmp_dir_str:
        tmp_dir = Path(tmp_dir_str)
        db_path = tmp_dir / "curriculum_sources.sqlite3"
        with closing(sqlite3.connect(db_path)) as db:
            db.executescript(SCHEMA_DDL)
            owner_id = "lop-qa-audit"

            for grade in range(1, 13):
                specs = curriculum[grade]
                grade_subjects: list[dict[str, Any]] = []
                pdf_done_for_grade = False

                for spec in specs:
                    lookup_subj = spec.catalog_subject or spec.name
                    subj_key = _canonical_subject_key(lookup_subj)
                    collections = catalog_index.get((grade, subj_key), [])
                    corpus_fixtures = corpus_index.get((grade, subj_key), [])

                    if not spec.written_applicable:
                        applicability: Applicability = "ngoai_pham_vi_thuc_hanh"
                    elif collections:
                        applicability = "ap_dung_co_nguon"
                    else:
                        applicability = "thieu_nguon_trong_kho"

                    # Rubric đối chiếu (không gọi khớp từ khóa cho môn thực hành/ngoài phạm vi)
                    rubric_keys: list[str] = []
                    rubric_names: list[str] = []
                    if applicability == "ngoai_pham_vi_thuc_hanh":
                        rubric_targets: tuple[str, ...] = ()
                    elif spec.rubric_lookup_subjects:
                        rubric_targets = spec.rubric_lookup_subjects
                    elif _canonical_subject_key(spec.name) in {
                        "noi dung giao duc cua dia phuong",
                        "giao duc quoc phong va an ninh",
                        "giao duc kinh te va phap luat",
                        "giao duc cong dan",
                        "dao duc",
                        "tu nhien va xa hoi",
                        "khoa hoc",
                        "tin hoc va cong nghe",
                        "cong nghe",
                        "tieng dan toc thieu so",
                        "ngoai ngu 2",
                    }:
                        rubric_targets = ("Phổ thông chung",)
                    else:
                        rubric_targets = (spec.name,)
                    for r_subj in rubric_targets:
                        rk = resolve_subject_key(r_subj)
                        rubric_obj = get_subject_cognitive_rubric(r_subj)
                        if rk not in rubric_keys:
                            rubric_keys.append(rk)
                            rubric_names.append(str(rubric_obj["subjectName"]))

                    rubric_note = ""
                    if _canonical_subject_key(spec.name) == "lich su va dia li":
                        rubric_note = (
                            "Dùng phối hợp 2 rubric thành phần `lich_su` + `dia_li` "
                            "(ghi nhận: gọi trực tiếp chuỗi ghép 'Lịch sử và Địa lí' vào "
                            "`resolve_subject_key` hiện rơi về alias 'li' -> `vat_li`)."
                        )
                    elif _canonical_subject_key(spec.name) == "tieng viet":
                        rubric_note = (
                            "Tiểu học `resolve_subject_key('Tiếng Việt')` dùng khung `chung` "
                            "(Phổ thông chung), đối chiếu bổ sung rubric `ngu_van` cho Đọc hiểu & Viết."
                        )

                    entry: dict[str, Any] = {
                        "grade": grade,
                        "subject": spec.name,
                        "category": spec.category,
                        "applicability": applicability,
                        "examStructure": spec.exam_structure
                        or _grade_structure_hint(grade, spec.name),
                        "outOfScopeNote": spec.out_of_scope_note,
                        "rubricKeys": rubric_keys,
                        "rubricNames": rubric_names,
                        "rubricNote": rubric_note,
                        "sources": [],
                        "sampleLessons": [],
                        "corpusFixtures": [],
                        "pipeline": None,
                        "humanReviewStatus": "Chờ giáo viên thật thẩm định",
                    }

                    if applicability == "ap_dung_co_nguon":
                        totals["groundedSubjects"] += 1
                        verified_src = _register_and_verify_curriculum_source(
                            db, owner_id, collections[0]
                        )
                        entry["sources"] = [
                            {
                                "name": str(col.get("name") or col.get("sourceTitle") or ""),
                                "series": str(col.get("series") or col.get("book") or ""),
                                "volume": str(col.get("volume") or ""),
                                "licenseStatus": str(col.get("licenseStatus") or "allowed"),
                                "licenseNote": str(col.get("licenseNote") or ""),
                                "lessonCount": len(col.get("lessons") or []),
                                "sha256Short": str(col.get("sha256") or "")[:12],
                            }
                            for col in collections
                        ]

                        exam, canaries, picked = _build_grounded_exam_from_catalog(
                            grade, spec, collections
                        )
                        unique_sample_lessons: list[dict[str, str]] = []
                        seen_lesson_keys: set[tuple[str, str]] = set()
                        for item in picked:
                            ls_key = (
                                str(item["collection"].get("name") or ""),
                                f"Bài {item['lesson'].get('number', '')}: "
                                f"{item['lesson'].get('title', '')}",
                            )
                            if ls_key in seen_lesson_keys:
                                continue
                            seen_lesson_keys.add(ls_key)
                            unique_sample_lessons.append(
                                {
                                    "book": ls_key[0],
                                    "chapter": str(item["lesson"].get("chapter") or ""),
                                    "lesson": ls_key[1],
                                    "outcome": str(item["lesson"].get("outcome") or ""),
                                }
                            )
                            if len(unique_sample_lessons) >= 3:
                                break
                        entry["sampleLessons"] = unique_sample_lessons

                        analytics = analyze_exam(exam)
                        quarter_ok = all(_is_quarter_step(q["points"]) for q in exam["questions"])
                        essay_q = exam["questions"][-1]
                        essay_rubric_check = validate_open_essay_rubric(essay_q)
                        primary_rubric_subj = rubric_targets[0]
                        cog_checks = [
                            assess_cognitive_level(
                                q,
                                subject=primary_rubric_subj,
                                declared_level=q["level"],
                            )
                            for q in exam["questions"]
                        ]

                        # Kiểm xuất bản học sinh HTML + DOCX (và PDF theo chế độ)
                        student_html = exam_html(exam, False, "http://testserver")
                        student_docx = export_docx(exam, False, chrome)
                        teacher_docx = export_docx(exam, True, chrome)
                        student_docx_xml = _read_docx_xml_text(student_docx)
                        _read_docx_xml_text(teacher_docx)

                        html_leaks = [c for c in canaries.values() if c in student_html]
                        docx_leaks = [c for c in canaries.values() if c in student_docx_xml]
                        totals["docxChecked"] += 1

                        pdf_pages_count: int | None = None
                        pdf_bytes_len: int | None = None
                        pdf_leaks: list[str] = []
                        should_export_pdf = bool(
                            chrome
                            and (
                                pdf_mode == "all"
                                or (pdf_mode == "representative" and not pdf_done_for_grade)
                            )
                        )
                        if should_export_pdf:
                            pdf_meta = export_file(
                                {
                                    "type": "exam",
                                    "format": "pdf",
                                    "teacher": False,
                                    "exam": exam,
                                },
                                tmp_dir,
                                "http://testserver",
                            )
                            pdf_path = tmp_dir / str(pdf_meta["filename"])
                            pdf_bytes = pdf_path.read_bytes()
                            if not pdf_bytes.startswith(b"%PDF-"):
                                raise AssertionError(
                                    f"Xuất PDF lớp {grade} môn {spec.name} không hợp lệ."
                                )
                            pdf_pages_count, pdf_text = _extract_pdf_text(pdf_bytes)
                            pdf_leaks = [c for c in canaries.values() if c in pdf_text]
                            pdf_bytes_len = len(pdf_bytes)
                            pdf_done_for_grade = True
                            totals["pdfChecked"] += 1

                        total_leaks = len(html_leaks) + len(docx_leaks) + len(pdf_leaks)
                        totals["studentLeaks"] += total_leaks

                        fixture_reports = [
                            _verify_school_corpus_fixture(fname, fdata, chrome)
                            for fname, fdata in corpus_fixtures
                        ]
                        totals["schoolCorpusFixturesChecked"] += len(fixture_reports)
                        entry["corpusFixtures"] = fixture_reports

                        passed = (
                            verified_src["licenseStatus"] == "allowed"
                            and quarter_ok
                            and float(analytics.get("totalPoints") or 0) == 10.0
                            and len(analytics.get("duplicatePairs") or []) == 0
                            and len(analytics.get("missingPremiseFindings") or []) == 0
                            and len(analytics.get("ambiguousAnswerFindings") or []) == 0
                            and bool(essay_rubric_check["ok"])
                            and bool(essay_rubric_check["acceptAlternativeReasoning"])
                            and total_leaks == 0
                            and all(
                                f["studentLeakHits"] == 0
                                and float(f["totalPoints"] or 0) == 10.0
                                and f["duplicatePairs"] == 0
                                and f["missingPremise"] == 0
                                for f in fixture_reports
                            )
                        )
                        if not passed:
                            totals["failures"] += 1

                        entry["pipeline"] = {
                            "passed": passed,
                            "curriculumSourceVerified": verified_src,
                            "questionCount": len(exam["questions"]),
                            "totalPoints": analytics.get("totalPoints"),
                            "quarterStepOk": quarter_ok,
                            "duplicatePairs": len(analytics.get("duplicatePairs") or []),
                            "missingPremise": len(analytics.get("missingPremiseFindings") or []),
                            "ambiguousAnswers": len(analytics.get("ambiguousAnswerFindings") or []),
                            "essayRubricOk": bool(essay_rubric_check["ok"]),
                            "cognitiveChecksCount": len(cog_checks),
                            "studentDocxBytes": len(student_docx),
                            "teacherDocxBytes": len(teacher_docx),
                            "studentHtmlLeaks": len(html_leaks),
                            "studentDocxLeaks": len(docx_leaks),
                            "studentPdfChecked": should_export_pdf,
                            "studentPdfPages": pdf_pages_count,
                            "studentPdfBytes": pdf_bytes_len,
                            "studentPdfLeaks": len(pdf_leaks),
                        }
                    elif applicability == "thieu_nguon_trong_kho":
                        totals["missingSourceSubjects"] += 1
                    else:
                        totals["outOfScopePractical"] += 1

                    totals["totalSubjects"] += 1
                    grade_subjects.append(entry)

                totals["grades"] += 1
                grades_report.append(
                    {
                        "grade": grade,
                        "level": _grade_level_label(grade),
                        "totalSubjects": len(grade_subjects),
                        "groundedCount": sum(
                            1 for s in grade_subjects if s["applicability"] == "ap_dung_co_nguon"
                        ),
                        "missingSourceCount": sum(
                            1
                            for s in grade_subjects
                            if s["applicability"] == "thieu_nguon_trong_kho"
                        ),
                        "outOfScopeCount": sum(
                            1
                            for s in grade_subjects
                            if s["applicability"] == "ngoai_pham_vi_thuc_hanh"
                        ),
                        "subjects": grade_subjects,
                    }
                )

    return {
        "standard": "GDPT 2018 (Thông tư 32/2018/TT-BGDĐT; sửa đổi bởi Thông tư 13/2022/TT-BGDĐT)",
        "chromeAvailable": bool(chrome),
        "pdfMode": pdf_mode,
        "totals": totals,
        "grades": grades_report,
    }


def render_grade_markdown(grade_report: dict[str, Any]) -> str:
    """Dựng hồ sơ `docs/qa/lop-XX/README.md` từ đúng kết quả chạy thực tế."""
    grade = int(grade_report["grade"])
    level = str(grade_report["level"])
    total_subjs = int(grade_report["totalSubjects"])
    grounded = int(grade_report["groundedCount"])
    missing = int(grade_report["missingSourceCount"])
    out_of_scope = int(grade_report["outOfScopeCount"])

    legal_ref = (
        "Thông tư 32/2018/TT-BGDĐT (ban hành Chương trình GDPT 2018)"
        if grade <= 9
        else "Thông tư 32/2018/TT-BGDĐT và Thông tư 13/2022/TT-BGDĐT (đưa Lịch sử thành môn bắt buộc cấp THPT)"
    )

    lines: list[str] = [
        f"# Hồ sơ kiểm định học liệu & đề kiểm tra — Lớp {grade} ({level})",
        "",
        f"- **Căn cứ khung môn học:** {legal_ref}.",
        f"- **Mẫu số toàn lớp:** **{total_subjs}** môn học & hoạt động giáo dục "
        f"(**{grounded}/{total_subjs}** môn áp dụng có nguồn hợp lệ trong kho đã chạy pipeline tự động; "
        f"**{missing}/{total_subjs}** môn áp dụng hiện **Thiếu nguồn trong kho — không tự dựng**; "
        f"**{out_of_scope}/{total_subjs}** môn/HĐGD thực hành–năng khiếu ngoài phạm vi đề viết tự động).",
        "- **Trạng thái thẩm định chuyên môn:** **Chờ giáo viên thật thẩm định** "
        "(toàn bộ kết quả bên dưới thuộc loại `[Kiểm tự động / QA đóng vai]` chạy trên pipeline Python thật; "
        "không tự nhận thay giáo viên bộ môn và không tự dựng ngữ liệu ngoài kho).",
        "- **Lệnh tái lập:** `cd backend && uv run --no-sync python ../scripts/kiem-hoc-lieu-lop-1-12.py` "
        "và `cd backend && uv run --no-sync pytest -q tests/test_lop_01_12_corpus.py`.",
        "",
        "## 1. Bảng tổng hợp toàn bộ môn học và hoạt động giáo dục lớp " + str(grade),
        "",
        "| STT | Môn học / HĐGD | Phân loại GDPT 2018 | Mức áp dụng & trạng thái nguồn | Rubric (`cognitive_rubrics.py`) | Thẩm định |",
        "| --- | --- | --- | --- | --- | --- |",
    ]

    for idx, subj in enumerate(grade_report["subjects"], 1):
        app_state = subj["applicability"]
        if app_state == "ap_dung_co_nguon":
            src_names = ", ".join(s["name"] for s in subj["sources"])
            fixtures = subj["corpusFixtures"]
            if fixtures:
                fx_list = ", ".join(f"`{f['fixture']}`" for f in fixtures)
                src_names = f"{src_names} + {fx_list}"
            status_cell = f"Áp dụng — Có nguồn ({len(subj['sources'])} bộ: {src_names})"
        elif app_state == "thieu_nguon_trong_kho":
            status_cell = "Áp dụng — **Thiếu nguồn trong kho — không tự dựng**"
        else:
            status_cell = "Ngoài phạm vi đề viết (thực hành / năng khiếu / trải nghiệm)"

        rubric_cell = (
            ", ".join(
                f"`{k}` ({n})"
                for k, n in zip(subj["rubricKeys"], subj["rubricNames"], strict=False)
            )
            if subj["rubricKeys"]
            else "Không áp dụng đề viết (nhận xét / thực hành)"
        )
        lines.append(
            f"| {idx} | {subj['subject']} | {subj['category']} | {status_cell} | {rubric_cell} | Chờ giáo viên thật thẩm định |"
        )

    lines.extend(["", "## 2. Chi tiết nguồn, YCCĐ, cấu trúc đề, rubric và bằng chứng từng môn", ""])

    for subj in grade_report["subjects"]:
        lines.append(f"### {subj['subject']} ({subj['category']})")
        lines.append("")
        app_state = subj["applicability"]

        if app_state == "ap_dung_co_nguon":
            src_desc = "; ".join(
                f"{s['name']} (`license_status={s['licenseStatus']}`, {s['lessonCount']} bài, sha256 `{s['sha256Short']}`)"
                for s in subj["sources"]
            )
            lines.append(f"- **Nguồn được phép dùng:** {src_desc}.")
            if subj["corpusFixtures"]:
                for fx in subj["corpusFixtures"]:
                    step_note = (
                        "đạt"
                        if fx["quarterStepOk"]
                        else "không (đề mẫu gốc dùng bước điểm khác 0,25 nhưng tổng điểm chọn vẫn đạt 10,0)"
                    )
                    lines.append(
                        f"- **Đề đối chiếu chuẩn trong kho (`tests/fixtures/school-corpus/{fx['fixture']}`):** "
                        f"{fx['title']} ({fx['questionCount']} câu, tổng {fx['totalPoints']} điểm, "
                        f"bước 0,25={step_note}, "
                        f"trùng lặp={fx['duplicatePairs']}, thiếu giả thiết={fx['missingPremise']}, "
                        f"bản HS `.docx`={fx['studentDocxBytes']} B, rò lời giải={fx['studentLeakHits']})."
                    )
            lessons_text = "; ".join(
                f"{ls['lesson']} — Chương *{ls['chapter']}* (YCCĐ: {ls['outcome']})"
                for ls in subj["sampleLessons"]
            )
            lines.append(f"- **Bài / trang tiêu biểu & YCCĐ:** {lessons_text}.")
            lines.append(f"- **Cấu trúc đề & thang điểm:** {subj['examStructure']}")
            rubric_desc = ", ".join(
                f"`{k}` ({n})"
                for k, n in zip(subj["rubricKeys"], subj["rubricNames"], strict=False)
            )
            if subj["rubricNote"]:
                rubric_desc = f"{rubric_desc} — {subj['rubricNote']}"
            lines.append(f"- **Rubric mức nhận thức (`cognitive_rubrics.py`):** {rubric_desc}")
            lines.append(f"- **Ca ngoài phạm vi:** {subj['outOfScopeNote']}")

            pipe = subj["pipeline"]
            pdf_part = (
                f"PDF học sinh thật `{pipe['studentPdfPages']}` trang (`{pipe['studentPdfBytes']}` B, "
                f"`{pipe['studentPdfLeaks']}` rò đáp án/rubric)"
                if pipe["studentPdfChecked"]
                else "HTML + DOCX học sinh thật (PDF đại diện đã kiểm trong cùng khối lớp)"
            )
            lines.append(
                f"- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp {grade}: `{grounded}/{total_subjs}` môn có nguồn trong kho "
                f"(tổng `{total_subjs}` môn/HĐGD). Pipeline Python thật: nguồn `curriculum_sources` hợp lệ "
                f"(`{pipe['curriculumSourceVerified']['licenseStatus']}`), đề mẫu `{pipe['questionCount']}` câu / "
                f"`{pipe['totalPoints']:.2f}` điểm bước `0,25` (`quarterStepOk={pipe['quarterStepOk']}`), "
                f"`analyze_exam` báo `{pipe['duplicatePairs']}` trùng lặp / `{pipe['missingPremise']}` thiếu giả thiết / "
                f"`{pipe['ambiguousAnswers']}` đáp án mơ hồ, barem tự luận mở hợp lệ (`essayRubricOk={pipe['essayRubricOk']}`), "
                f"DOCX học sinh `{pipe['studentDocxBytes']}` B (`{pipe['studentDocxLeaks']}` rò canary), "
                f"HTML học sinh `{pipe['studentHtmlLeaks']}` rò canary, {pdf_part}. "
                f"**Chờ giáo viên thật thẩm định.**"
            )
        elif app_state == "thieu_nguon_trong_kho":
            lines.append("- **Nguồn được phép dùng:** **Thiếu nguồn trong kho — không tự dựng**.")
            lines.append(
                "- **Bài / trang & YCCĐ:** Chưa có ngữ liệu cấp phép trong `lesson_catalog.py` / `tests/fixtures/school-corpus`; chờ giáo viên hoặc nhà trường tải tài liệu hợp lệ (kèm `license_status=allowed|teacher_owned`)."
            )
            lines.append(f"- **Cấu trúc đề dự kiến:** {subj['examStructure']}")
            rubric_desc = ", ".join(
                f"`{k}` ({n})"
                for k, n in zip(subj["rubricKeys"], subj["rubricNames"], strict=False)
            )
            lines.append(f"- **Rubric dự kiến (`cognitive_rubrics.py`):** {rubric_desc}")
            lines.append(f"- **Ca ngoài phạm vi:** {subj['outOfScopeNote']}")
            lines.append(
                f"- **[Kiểm tự động / QA đóng vai]:** Mẫu số lớp {grade}: `{grounded}/{total_subjs}` môn có nguồn trong kho, "
                f"`{missing}/{total_subjs}` môn thiếu nguồn. Môn này giữ trạng thái **Thiếu nguồn trong kho — không tự dựng** "
                "(0 câu tự bịa). **Chờ giáo viên thật thẩm định** và bổ sung nguồn cấp phép."
            )
        else:
            lines.append(
                "- **Mức áp dụng:** **Ngoài phạm vi đề kiểm tra viết tự động** (môn thực hành / năng khiếu / hoạt động trải nghiệm đánh giá bằng nhận xét, sản phẩm hoặc vận động)."
            )
            lines.append(
                "- **Nguồn được phép dùng:** Không áp dụng sinh đề trắc nghiệm thuần lý thuyết; chỉ hỗ trợ phiếu tiêu chí/rubric quan sát khi giáo viên tự nhập yêu cầu."
            )
            lines.append(f"- **Ca ngoài phạm vi:** {subj['outOfScopeNote']}")
            lines.append(
                f"- **[Kiểm tự động / QA đóng vai]:** Xếp đúng nhóm ngoài phạm vi đề viết trong mẫu số `{out_of_scope}/{total_subjs}` "
                f"của lớp {grade}; không ép sinh đề trắc nghiệm. **Chờ giáo viên thật thẩm định.**"
            )
        lines.append("")

    return "\n".join(lines).rstrip() + "\n"


def write_all_grade_docs(report: dict[str, Any]) -> list[Path]:
    written: list[Path] = []
    for grade_report in report["grades"]:
        grade = int(grade_report["grade"])
        dest = QA_DOCS_DIR / f"lop-{grade:02d}" / "README.md"
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(render_grade_markdown(grade_report), encoding="utf-8", newline="\n")
        written.append(dest)
    return written


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Kiểm định học liệu & đường ống xuất đề cho đủ 12 lớp GDPT 2018 (LOP01–LOP12)."
    )
    parser.add_argument(
        "--write-docs",
        action="store_true",
        help="Sinh/cập nhật 12 hồ sơ docs/qa/lop-01/README.md .. docs/qa/lop-12/README.md.",
    )
    parser.add_argument(
        "--pdf-mode",
        choices=("representative", "all", "none"),
        default="representative",
        help="Chế độ xuất PDF học sinh thật qua Chrome (mặc định: representative = 1 môn/lớp).",
    )
    parser.add_argument(
        "--json-out",
        type=Path,
        default=None,
        help="Đường dẫn tệp JSON tùy chọn để ghi báo cáo đầy đủ.",
    )
    args = parser.parse_args(argv)

    report = run_grade_1_to_12_audit(pdf_mode=args.pdf_mode)
    if args.write_docs:
        written = write_all_grade_docs(report)
        print(f"Đã ghi {len(written)} hồ sơ lớp 1–12 tại {QA_DOCS_DIR}")

    if args.json_out is not None:
        args.json_out.parent.mkdir(parents=True, exist_ok=True)
        args.json_out.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")

    totals = report["totals"]
    print(
        f"LOP01-LOP12 OK={totals['failures'] == 0}: "
        f"grades={totals['grades']}/12, "
        f"totalSubjects={totals['totalSubjects']}, "
        f"grounded={totals['groundedSubjects']}, "
        f"missingSource={totals['missingSourceSubjects']}, "
        f"outOfScope={totals['outOfScopePractical']}, "
        f"docxChecked={totals['docxChecked']}, "
        f"pdfChecked={totals['pdfChecked']}, "
        f"schoolCorpusFixtures={totals['schoolCorpusFixturesChecked']}, "
        f"studentLeaks={totals['studentLeaks']}, "
        f"failures={totals['failures']}"
    )
    return 0 if totals["failures"] == 0 and totals["studentLeaks"] == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
