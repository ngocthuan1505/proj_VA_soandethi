"""Kiểm thử hồi quy QA Vòng 9: tiền tố Bài cho tự luận HTML/PDF và không ngắt dòng Mã đề OMR."""

import io
import re
import zipfile
from pathlib import Path

from mach_backend.local_documents import chrome_path, exam_html, export_file
from mach_backend.omr_sheet import (
    OmrSheetRequest,
    export_omr_sheet,
    render_omr_sheet_html,
)
from mach_backend.word_export import export_docx


def _mixed_essay_exam() -> dict:
    return {
        "title": "Đề kiểm tra kết hợp tự luận và trắc nghiệm",
        "subject": "Toán học",
        "grade": "9",
        "questions": [
            {
                "id": "q-essay-1",
                "v": 1,
                "type": "essay",
                "topic": "Phương trình",
                "level": 2,
                "points": 1.75,
                "stem": "Giải phương trình x^2 - 5x + 6 = 0.",
                "options": [],
                "answer": None,
                "explanation": "LOI_GIAI_ESSAY_BI_MAT_R9",
                "rubric": [{"text": "Tìm đúng nghiệm x = 2 và x = 3.", "points": 1.75}],
            },
            {
                "id": "q-mcq-2",
                "v": 1,
                "type": "mcq",
                "topic": "Hàm số",
                "level": 1,
                "points": 0.25,
                "stem": "Giá trị của 2 + 3 là bao nhiêu?",
                "options": ["4", "5", "6", "7"],
                "answer": 1,
                "explanation": "LOI_GIAI_MCQ_BI_MAT_R9",
            },
        ],
    }


def _pure_essay_exam() -> dict:
    return {
        "title": "Toán 9 · Tự luận",
        "subject": "Toán học",
        "grade": "9",
        "questions": [
            {
                "id": "e1",
                "v": 1,
                "type": "essay",
                "points": 1.75,
                "stem": "Chứng minh bất đẳng thức.",
                "options": [],
                "answer": None,
                "explanation": "BI_MAT_PURE_ESSAY_1",
            },
            {
                "id": "e2",
                "v": 1,
                "type": "essay",
                "points": 2.25,
                "stem": "Tính diện tích tam giác.",
                "options": [],
                "answer": None,
                "explanation": "BI_MAT_PURE_ESSAY_2",
            },
        ],
    }


def test_exam_html_uses_bai_prefix_for_essay_and_cau_for_mcq_parity(tmp_path: Path):
    exam = _mixed_essay_exam()
    html_out = exam_html(exam, False, "http://testserver")

    assert "<b>Bài 1 (1,75 điểm).</b> " in html_out
    assert "<b>Câu 1" not in html_out
    assert "<b>Câu 2 (0,25 điểm).</b> " in html_out
    assert "LOI_GIAI_ESSAY_BI_MAT_R9" not in html_out
    assert "LOI_GIAI_MCQ_BI_MAT_R9" not in html_out

    pure_html = exam_html(_pure_essay_exam(), False, "http://testserver")
    assert "<b>Bài 1 (1,75 điểm).</b> " in pure_html
    assert "<b>Bài 2 (2,25 điểm).</b> " in pure_html
    assert "<b>Câu " not in pure_html

    # Đối chiếu đồng nhất với bản xuất Word (.docx)
    docx_bytes = export_docx(exam, False, None)
    with zipfile.ZipFile(io.BytesIO(docx_bytes)) as zf:
        doc_xml = zf.read("word/document.xml").decode("utf-8")
    assert "Bài 1 (1,75 điểm)." in doc_xml
    assert "Câu 2 (0,25 điểm)." in doc_xml
    assert "LOI_GIAI_ESSAY_BI_MAT_R9" not in doc_xml

    if chrome_path() is not None:
        from pypdf import PdfReader

        exported = export_file(
            {"type": "exam", "format": "pdf", "teacher": False, "exam": exam},
            tmp_path,
            "http://testserver",
            _rendered_assets={"figures": [], "math": {}},
        )
        pdf_path = tmp_path / exported["filename"]
        assert pdf_path.is_file()
        pdf_text = "\n".join(page.extract_text() or "" for page in PdfReader(str(pdf_path)).pages)
        assert "Bài 1 (1,75 điểm)." in pdf_text
        assert "Câu 2 (0,25 điểm)." in pdf_text
        assert "LOI_GIAI_ESSAY_BI_MAT_R9" not in pdf_text
        assert "LOI_GIAI_MCQ_BI_MAT_R9" not in pdf_text


def test_omr_sheet_wraps_ma_de_with_nowrap_and_keeps_zero_student_fill(tmp_path: Path):
    long_title = "Đề minh họa BGD 2025 — Toán 12 (4 phần chuẩn) · Mã đề 102"
    exam = {
        "title": long_title,
        "subject": "Toán học",
        "grade": "12",
        "questions": [
            {
                "id": "m1",
                "type": "mcq",
                "stem": "Câu 1",
                "options": ["A", "B", "C", "D"],
                "answer": 2,
                "explanation": "OMR_SECRET_MCQ",
            },
            {
                "id": "tf1",
                "type": "truefalse",
                "stem": "Câu 2",
                "options": ["a", "b", "c", "d"],
                "truthValues": [True, False, True, False],
                "explanation": "OMR_SECRET_TF",
            },
            {
                "id": "sh1",
                "type": "short",
                "stem": "Câu 3",
                "options": [],
                "answerText": "-1,5",
                "explanation": "OMR_SECRET_SHORT",
            },
        ],
    }

    omr_html, counts = render_omr_sheet_html(exam, teacher=False, variant_code="102")
    assert counts["total"] == 3
    assert re.search(r"\.omr-nowrap\s*\{[^}]*white-space:\s*nowrap", omr_html) is not None
    assert f"<title>Phiếu trả lời trắc nghiệm · {long_title}</title>" in omr_html
    expected_title_html = (
        "<strong>Đề minh họa BGD 2025 — Toán 12 (4 phần chuẩn) · "
        '<span class="omr-nowrap">Mã đề 102</span></strong>'
    )
    assert expected_title_html in omr_html
    assert omr_html.count('<span class="omr-nowrap">Mã đề 102</span>') == 2
    assert 'data-filled="true"' not in omr_html
    for secret in ("-1,5", "OMR_SECRET_MCQ", "OMR_SECRET_TF", "OMR_SECRET_SHORT"):
        assert secret not in omr_html

    plain_exam = {
        **exam,
        "title": "Đề Toán <script>alert(1)</script>",
    }
    tea_html, _ = render_omr_sheet_html(plain_exam, teacher=True, variant_code="205")
    assert "<strong>Đề Toán &lt;script&gt;alert(1)&lt;/script&gt;</strong>" in tea_html
    assert tea_html.count('<span class="omr-nowrap">Mã đề 205</span>') == 1
    assert 'data-filled="true"' in tea_html

    if chrome_path() is not None:
        from pypdf import PdfReader

        res = export_omr_sheet(
            OmrSheetRequest(exam=exam, teacher=False, variantCode="102", format="pdf"),
            tmp_path,
        )
        pdf_path = tmp_path / res["name"]
        assert pdf_path.is_file()
        assert 'data-filled="true"' not in res["html"]
        pdf_text = "\n".join(page.extract_text() or "" for page in PdfReader(str(pdf_path)).pages)
        assert any("Mã đề 102" in line for line in pdf_text.splitlines())
        assert "OMR_SECRET_SHORT" not in pdf_text
        assert "-1,5" not in pdf_text
