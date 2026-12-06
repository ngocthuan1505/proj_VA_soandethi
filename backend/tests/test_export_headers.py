"""Regression checks for long exam headings across export formats."""

from copy import deepcopy
from io import BytesIO

import pytest
from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Pt

from mach_backend.latex_export import export_exam_latex
from mach_backend.local_documents import exam_html
from mach_backend.word_export import export_docx

TITLE = "Đề kiểm tra Tin học 12 — 2 hướng KHMT & Ứng dụng (có câu A–E)"


@pytest.fixture
def exam():
    return {
        "title": TITLE,
        "school": "TRƯỜNG THPT · WORKSHOP 2026",
        "subject": "Tin học",
        "grade": 12,
        "minutes": 50,
        "layout": {"fontSize": 15},
        "questions": [],
    }


def test_html_header_keeps_full_title_and_compact_centered_metadata(exam):
    before = deepcopy(exam)
    output = exam_html(exam, True, "http://localhost")
    assert '<h1 class="exam-title">' in output
    assert "text-wrap:balance" in output
    assert '<p class="exam-time">Thời gian làm bài: 50 phút</p>' in output
    assert 'class="exam-recipient exam-teacher"' in output
    assert ".exam-teacher{text-align:center;font-weight:700}" in output
    assert exam == before


def test_explicit_header_config_controls_html_columns_and_school(exam):
    output = exam_html(
        exam,
        True,
        "http://localhost",
        header_config={
            "officialHeader": True,
            "school": "Trường kiểm thử",
            "department": "Sở kiểm thử",
        },
    )
    assert 'class="exam-header exam-header-official"' in output
    assert "TRƯỜNG KIỂM THỬ" in output
    assert "WORKSHOP" not in output
    output = exam_html(exam, False, "http://localhost", header_config={"officialHeader": False})
    assert "WORKSHOP" not in output
    assert 'class="exam-recipient exam-teacher"' not in output


def test_word_header_is_bold_centered_and_kept_with_metadata(exam, monkeypatch):
    monkeypatch.setattr(
        "mach_backend.word_export.render_assets", lambda *args: {"math": {}, "figures": []}
    )
    doc = Document(BytesIO(export_docx(exam, True, None)))
    title = next(p for p in doc.paragraphs if p.text == TITLE)
    assert title.alignment == WD_ALIGN_PARAGRAPH.CENTER
    assert title.runs[0].bold
    assert title.runs[0].font.size == Pt(16)
    assert title.paragraph_format.keep_with_next
    assert title.paragraph_format.keep_together
    assert title.paragraph_format.left_indent > 0
    assert title.paragraph_format.left_indent == title.paragraph_format.right_indent
    role = next(p for p in doc.paragraphs if "BẢN GIÁO VIÊN" in p.text)
    assert role.alignment == WD_ALIGN_PARAGRAPH.CENTER
    assert role.runs[0].font.size == Pt(12)


def test_latex_official_header_columns_have_independent_line_breaks(exam):
    output = export_exam_latex(exam, teacher=True, header_config={"officialHeader": True})
    assert output.count("\\begin{minipage}") == 2
    assert "\\begin{tabular}" not in output
    assert "\\fontsize{16}{19.2}" in output
    assert r"KHMT \&" in output


def test_official_header_with_empty_school_does_not_inject_default_school_name(monkeypatch):
    monkeypatch.setattr(
        "mach_backend.word_export.render_assets", lambda *args: {"math": {}, "figures": []}
    )
    minimal = {"title": "Đề tối giản", "school": "", "subject": "", "grade": "", "questions": []}
    hc = {"officialHeader": True, "variantCode": "205", "school": ""}
    doc = Document(BytesIO(export_docx(minimal, False, None, header_config=hc)))
    docx_text = "\n".join(p.text for p in doc.paragraphs)
    for table in doc.tables:
        for row in table.rows:
            for cell in row.cells:
                docx_text += "\n" + cell.text
    html_out = exam_html(minimal, False, "http://localhost", header_config=hc)
    tex_out = export_exam_latex(minimal, teacher=False, header_config=hc)
    for out in (docx_text, html_out, tex_out):
        assert "TRƯỜNG HỌC" not in out
        assert "Mã đề 205" in out
