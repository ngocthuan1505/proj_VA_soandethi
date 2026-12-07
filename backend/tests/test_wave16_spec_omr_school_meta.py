"""Kiểm thử Wave 16: Đồng bộ metadata trường/tổ/kỳ thi/năm học sang Đặc tả, Barem & OMR 2025."""

from __future__ import annotations

import io
from copy import deepcopy

from docx import Document

from mach_backend.exam_spec_export import (
    export_answer_key_rubric_docx,
    export_answer_key_rubric_html,
    export_matrix_specification_docx,
    export_matrix_specification_html,
)
from mach_backend.omr_sheet import render_omr_sheet_html
from mach_backend.share_snapshot import snapshot


def _sample_exam() -> dict:
    return {
        "title": "Kiểm tra cuối học kỳ I",
        "department": "SỞ GD&ĐT TP. HỒ CHÍ MINH",
        "school": "TRƯỜNG THPT LÊ HỒNG PHONG",
        "teacherTeam": "TỔ TOÁN - TIN",
        "examPeriod": "KIỂM TRA CUỐI HỌC KỲ I",
        "academicYear": "2025 - 2026",
        "subject": "Toán",
        "grade": "12",
        "minutes": 90,
        "matrix": [
            {"topic": "Hàm số", "type": "mcq", "points": 0.25, "targets": [1, 0, 0, 0]},
            {"topic": "Nguyên hàm", "type": "truefalse", "points": 1.0, "targets": [0, 1, 0, 0]},
        ],
        "questions": [
            {
                "id": "q1",
                "v": 1,
                "type": "mcq",
                "topic": "Hàm số",
                "level": 0,
                "points": 0.25,
                "stem": "Hàm số $y = x^3$ đồng biến trên khoảng nào?",
                "options": ["R", "(0; 1)", "(-1; 0)", "Không xác định"],
                "answer": 0,
                "explanation": "Đạo hàm $3x^2 \\ge 0$ trên toàn trục số.",
            },
            {
                "id": "q2",
                "v": 1,
                "type": "truefalse",
                "topic": "Nguyên hàm",
                "level": 1,
                "points": 1.0,
                "stem": "Xét các khẳng định về nguyên hàm:",
                "options": ["(x^2)' = 2x", "(sin x)' = -cos x", "(e^x)' = e^x", "(ln x)' = x"],
                "truthValues": [True, False, True, False],
                "explanation": "Đạo hàm cơ bản.",
            },
        ],
    }


def test_exam_spec_and_rubric_sync_institutional_metadata() -> None:
    exam = _sample_exam()
    rubric_html = export_answer_key_rubric_html(exam, teacher=True)
    spec_html = export_matrix_specification_html(exam, orientation="landscape")
    for out in (rubric_html, spec_html):
        assert "SỞ GD&amp;ĐT TP. HỒ CHÍ MINH" in out
        assert "TRƯỜNG THPT LÊ HỒNG PHONG" in out
        assert "TỔ TOÁN - TIN" in out
        assert "KIỂM TRA CUỐI HỌC KỲ I" in out
        assert "Năm học 2025 - 2026" in out

    rubric_docx = Document(io.BytesIO(export_answer_key_rubric_docx(exam, teacher=True)))
    spec_docx = Document(io.BytesIO(export_matrix_specification_docx(exam)))
    for doc in (rubric_docx, spec_docx):
        joined = "\n".join(p.text for p in doc.paragraphs)
        assert "SỞ GD&ĐT TP. HỒ CHÍ MINH · TRƯỜNG THPT LÊ HỒNG PHONG · TỔ TOÁN - TIN" in joined
        assert "KIỂM TRA CUỐI HỌC KỲ I" in joined
        assert "Năm học 2025 - 2026" in joined


def test_omr_sheet_renders_institutional_header_without_student_leaks() -> None:
    exam = _sample_exam()
    student_omr, _ = render_omr_sheet_html(exam, teacher=False, variant_code="104")
    assert "SỞ GD&amp;ĐT TP. HỒ CHÍ MINH · TRƯỜNG THPT LÊ HỒNG PHONG · TỔ TOÁN - TIN" in student_omr
    assert "KIỂM TRA CUỐI HỌC KỲ I" in student_omr
    assert "Năm học 2025 - 2026" in student_omr
    assert "Mã đề 104" in student_omr
    assert "Đạo hàm cơ bản" not in student_omr

    # Khi chưa khai báo department/team/period/year vẫn tương thích sạch
    minimal = deepcopy(exam)
    for k in ("department", "teacherTeam", "examPeriod", "academicYear"):
        minimal.pop(k, None)
    minimal["school"] = ""
    plain_html = export_matrix_specification_html(minimal)
    assert '<div class="school">' not in plain_html
    plain_omr, _ = render_omr_sheet_html(minimal, teacher=False, variant_code="101")
    assert '<p class="omr-org">' not in plain_omr


def test_share_snapshot_preserves_institutional_meta_and_preset_layout() -> None:
    exam = deepcopy(_sample_exam())
    exam.update(
        {
            "id": "exam-w17-snap",
            "revision": 3,
            "variantCode": "104",
            "examCode": "GK1-12A1",
            "classLabel": "12A1",
            "layout": {
                "font": "times",
                "fontSize": 12,
                "lineHeight": 1.18,
                "mcqColumns": 2,
                "mcqLayout": "auto",
                "officialHeader": True,
                "showAdminHeaderOnWeb": True,
                "showPageNumbers": True,
                "solutionMode": "below",
                "examPreset": "bgd_thpt_2025",
                "showScoreBox": True,
                "writeOnPaper": False,
                "partGrouping": "auto",
                "partNumbering": "global",
                "teacherCleanRubric": True,
                "showSignatureBlock": True,
            },
        }
    )
    snap = snapshot(exam, answers=False)
    for key in (
        "department",
        "school",
        "teacherTeam",
        "examPeriod",
        "academicYear",
        "variantCode",
        "examCode",
        "classLabel",
    ):
        assert snap[key] == exam[key]
    for key, val in exam["layout"].items():
        assert snap["layout"][key] == val
