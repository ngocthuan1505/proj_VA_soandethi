"""Kiểm thử vòng lặp QA Vòng 1: chống lặp nhãn phương án ở Word (.docx), HTML và PDF."""

from __future__ import annotations

import io
import zipfile
from copy import deepcopy
from pathlib import Path
from typing import Any
from xml.etree import ElementTree as ET

from pypdf import PdfReader

from mach_backend.latex_export import export_exam_latex
from mach_backend.local_documents import chrome_path, exam_html, export_file
from mach_backend.math_word import M
from mach_backend.rich_patch import project
from mach_backend.word_export import export_docx

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def _build_round1_option_label_exam() -> dict[str, Any]:
    tf_opt_docs: list[dict[str, Any] | None] = [
        {
            "type": "doc",
            "content": [
                {
                    "type": "paragraph",
                    "content": [
                        {"type": "text", "text": "a) Đạo hàm của hàm số là "},
                        {
                            "type": "mathInline",
                            "attrs": {"latex": "f'(x) = 3x^2 - 6x", "display": False},
                        },
                        {"type": "text", "text": "."},
                    ],
                }
            ],
        },
        {
            "type": "doc",
            "content": [
                {
                    "type": "paragraph",
                    "content": [
                        {"type": "text", "text": "b)"},
                        {
                            "type": "text",
                            "text": "  Hàm số đạt cực đại tại ",
                            "marks": [{"type": "bold"}],
                        },
                        {"type": "mathInline", "attrs": {"latex": "x = 0", "display": False}},
                        {"type": "text", "text": "."},
                    ],
                }
            ],
        },
        None,
        {
            "type": "doc",
            "content": [
                {
                    "type": "paragraph",
                    "content": [
                        {"type": "text", "text": "d: "},
                        {"type": "mathInline", "attrs": {"latex": "f'(1) = -3", "display": False}},
                    ],
                }
            ],
        },
    ]
    tf_options = [
        project(tf_opt_docs[0], []),
        project(tf_opt_docs[1], []),
        "c. Hàm số đồng biến trên khoảng $(0; 2)$.",
        project(tf_opt_docs[3], []),
    ]
    return {
        "id": "exam-qa-round1-labels",
        "revision": 1,
        "title": "Đề kiểm tra Toán 12 — Kiểm định nhãn phương án",
        "subject": "Toán",
        "grade": "12",
        "minutes": 45,
        "questions": [
            {
                "id": "q-tf-prefixed",
                "v": 1,
                "type": "truefalse",
                "points": 1.0,
                "stem": "Cho hàm số $f(x) = x^3 - 3x^2 + 2$. Xét các mệnh đề:",
                "options": tf_options,
                "optionDocs": tf_opt_docs,
                "truthValues": [True, True, False, True],
                "answerKnown": True,
                "explanation": "BI_MAT_TF_EXPL: Kiểm tra đạo hàm và cực trị.",
            },
            {
                "id": "q-tf-plain",
                "v": 1,
                "type": "truefalse",
                "points": 1.0,
                "stem": "Xét các mệnh đề không mang tiền tố:",
                "options": [
                    "Mệnh đề thứ nhất không tiền tố.",
                    "Mệnh đề thứ hai.",
                    "Mệnh đề thứ ba.",
                    "Mệnh đề thứ tư.",
                ],
                "truthValues": [True, False, True, False],
                "answerKnown": True,
            },
            {
                "id": "q-mcq-prefixed",
                "v": 1,
                "type": "mcq",
                "points": 0.25,
                "stem": "Chọn nhận định đúng cho phương án có tiền tố dài:",
                "options": [
                    "A. Phương án một khá dài để kiểm tra danh sách một cột",
                    "B) Phương án hai khá dài để kiểm tra danh sách một cột",
                    "C. Phương án ba khá dài để kiểm tra danh sách một cột",
                    "D. Phương án bốn khá dài để kiểm tra danh sách một cột",
                ],
                "answer": 0,
                "answerKnown": True,
            },
            {
                "id": "q-mcq-grid-prefixed",
                "v": 1,
                "type": "mcq",
                "points": 0.25,
                "stem": "Giá trị nhỏ nhất của $x^2 + 10$ trên $\\mathbb{R}$ là:",
                "options": ["A. 10", "B. 20", "C. 30", "D. 40"],
                "answer": 0,
                "answerKnown": True,
            },
            {
                "id": "q-mcq-expressions",
                "v": 1,
                "type": "mcq",
                "points": 0.25,
                "stem": "Biểu thức nào KHÔNG bị cắt nhầm chữ cái đầu?",
                "options": ["A + B", "$A + B$", "A: 10 cm", "A.B"],
                "answer": 0,
                "answerKnown": True,
            },
        ],
    }


def test_word_and_html_pdf_do_not_duplicate_truefalse_or_mcq_option_labels(
    tmp_path: Path, monkeypatch
) -> None:
    chrome = chrome_path()
    if not chrome:
        monkeypatch.setattr(
            "mach_backend.word_export.render_assets",
            lambda math, figures, _chrome: {
                "math": {
                    expr: '<math xmlns="http://www.w3.org/1998/Math/MathML"><mi>x</mi></math>'
                    for expr in math
                },
                "figures": [],
            },
        )
        monkeypatch.setattr(
            "mach_backend.local_documents.render_assets",
            lambda math, figures, _chrome: {
                "math": {
                    expr: '<math xmlns="http://www.w3.org/1998/Math/MathML"><mi>x</mi></math>'
                    for expr in math
                },
                "figures": [],
            },
        )

    exam = _build_round1_option_label_exam()
    before = deepcopy(exam)

    # 1. Word (.docx) cả bản Học sinh và bản Giáo viên
    student_docx = export_docx(exam, False, chrome)
    teacher_docx = export_docx(exam, True, chrome)
    assert exam == before

    for raw_docx, is_teacher in ((student_docx, False), (teacher_docx, True)):
        with zipfile.ZipFile(io.BytesIO(raw_docx)) as zf:
            assert zf.testzip() is None
            root = ET.fromstring(zf.read("word/document.xml"))
        doc_text = "".join(root.itertext())
        for duplicated in (
            "a) a)",
            "a)  a)",
            "b) b)",
            "b)  b)",
            "b)   b)",
            "c) c.",
            "d) d:",
            "A. A.",
            "B. B)",
            "C. C.",
            "D. D.",
        ):
            assert duplicated not in doc_text, f"Word lặp nhãn: {duplicated}"

        assert "a) Đạo hàm của hàm số là" in doc_text
        assert "b) Hàm số đạt cực đại tại" in doc_text
        assert "c) Hàm số đồng biến trên khoảng" in doc_text
        assert "d) " in doc_text
        assert "a) Mệnh đề thứ nhất không tiền tố." in doc_text
        assert "A. Phương án một khá dài" in doc_text
        assert "B. Phương án hai khá dài" in doc_text
        assert "A. 10" in doc_text and "B. 20" in doc_text
        assert "A. A + B" in doc_text
        assert "C. A: 10 cm" in doc_text
        assert "D. A.B" in doc_text
        assert root.find(f".//{M}oMath") is not None
        assert any(
            "Hàm số đạt cực đại tại" in "".join(r.itertext())
            and r.find(f"./{W}rPr/{W}b") is not None
            for r in root.findall(f".//{W}r")
        )
        if not is_teacher:
            assert "BI_MAT_TF_EXPL" not in doc_text
        else:
            assert "BI_MAT_TF_EXPL" in doc_text

    # Kiểm thêm nhánh bảng 4 cột MCQ (`_write_mcq_grid`) với `mcqLayout="auto"`
    auto_grid_exam = deepcopy(exam)
    auto_grid_exam["layout"] = {"mcqLayout": "auto"}
    grid_docx = export_docx(auto_grid_exam, False, chrome)
    with zipfile.ZipFile(io.BytesIO(grid_docx)) as zf:
        grid_root = ET.fromstring(zf.read("word/document.xml"))
    grid_tbl_text = " ".join("".join(tbl.itertext()) for tbl in grid_root.findall(f".//{W}tbl"))
    assert "A. A." not in grid_tbl_text
    assert "A. 10" in grid_tbl_text and "D. 40" in grid_tbl_text

    # 2. HTML đầu ra
    student_html = exam_html(exam, False, "http://127.0.0.1")
    assert exam == before
    assert '<ol type="a">' in student_html
    for bad_html in (
        "<li>a) ",
        "<li>b) ",
        "<li>c. ",
        "<li>d: ",
        "<li>A. ",
        "<li>B) ",
        "<li><p>a) ",
        "<li><p>b) ",
        "<li><p>c. ",
        "<li><p>d: ",
        "<li><p>A. ",
        "<li><p>B) ",
    ):
        assert bad_html not in student_html
    assert "<li><p>Đạo hàm của hàm số là" in student_html
    assert "<strong>Hàm số đạt cực đại tại " in student_html
    assert "<li><p>Mệnh đề thứ nhất không tiền tố.</p></li>" in student_html
    assert "<li><p>A + B</p></li>" in student_html
    assert "<li><p>A: 10 cm</p></li>" in student_html
    assert "<li><p>A.B</p></li>" in student_html
    assert "BI_MAT_TF_EXPL" not in student_html

    # 3. PDF thật qua Chrome (nếu môi trường có Chrome/Edge)
    if chrome:
        stu_res = export_file(
            {"type": "exam", "exam": exam, "format": "pdf", "teacher": False},
            tmp_path / "pdf-stu",
            "http://127.0.0.1",
        )
        tea_res = export_file(
            {"type": "exam", "exam": exam, "format": "pdf", "teacher": True},
            tmp_path / "pdf-tea",
            "http://127.0.0.1",
        )
        assert exam == before
        stu_pdf_text = "\n".join(
            p.extract_text() or ""
            for p in PdfReader(str(tmp_path / "pdf-stu" / stu_res["filename"])).pages
        )
        tea_pdf_text = "\n".join(
            p.extract_text() or ""
            for p in PdfReader(str(tmp_path / "pdf-tea" / tea_res["filename"])).pages
        )
        for pdf_text, is_teacher in ((stu_pdf_text, False), (tea_pdf_text, True)):
            normalized = " ".join(pdf_text.split())
            for duplicated in (
                "a) a)",
                "a. a)",
                "b) b)",
                "b. b)",
                "c) c.",
                "c. c.",
                "d) d:",
                "d. d:",
                "a) a)",
                "b) b)",
                "c) c.",
                "d) d:",
                "A. A.",
                "B. B)",
            ):
                assert duplicated not in normalized, f"PDF lặp nhãn: {duplicated}"
            assert "a) Đạo hàm của hàm số là" in normalized
            assert "b) Hàm số đạt cực đại tại" in normalized
            assert "c) Hàm số đồng biến trên khoảng" in normalized
            assert "a) Mệnh đề thứ nhất không tiền tố." in normalized
            assert "A. Phương án một khá dài" in normalized
            assert "A. A + B" in normalized
            assert "C. A: 10 cm" in normalized
            assert "D. A.B" in normalized
            if not is_teacher:
                assert "BI_MAT_TF_EXPL" not in normalized
            else:
                assert "BI_MAT_TF_EXPL" in normalized


def test_strip_option_label_prefix_preserves_rich_doc_marks_math_and_immutability() -> None:
    from mach_backend.ai_contract import strip_option_label_prefix

    # 1. truefalse: tước a)..d) / A)..D: trên cả chuỗi và bản sao richDoc
    rich_doc = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "content": [
                    {"type": "text", "text": "a)", "marks": [{"type": "bold"}]},
                    {"type": "text", "text": "  Nội dung ", "marks": [{"type": "italic"}]},
                    {"type": "mathInline", "attrs": {"latex": r"\sqrt{x+1}", "display": False}},
                ],
            }
        ],
    }
    before_doc = deepcopy(rich_doc)
    clean_text, clean_doc = strip_option_label_prefix(
        "a)  Nội dung $\\sqrt{x+1}$", rich_doc, q_type="truefalse"
    )
    assert rich_doc == before_doc
    assert clean_text == "Nội dung $\\sqrt{x+1}$"
    assert project(clean_doc, []) == clean_text
    assert clean_doc["content"][0]["content"][0]["marks"] == [{"type": "italic"}]
    assert clean_doc["content"][0]["content"][1]["type"] == "mathInline"

    # Trường hợp node text đầu chỉ chứa "d: " trước mathInline -> bỏ node rỗng, giữ mathInline
    math_only_doc = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "content": [
                    {"type": "text", "text": "D: "},
                    {"type": "mathInline", "attrs": {"latex": "x^2 = 4", "display": False}},
                ],
            }
        ],
    }
    clean_m_text, clean_m_doc = strip_option_label_prefix(
        "D: $x^2 = 4$", math_only_doc, q_type="truefalse"
    )
    assert clean_m_text == "$x^2 = 4$"
    assert project(clean_m_doc, []) == "$x^2 = 4$"
    assert clean_m_doc["content"][0]["content"][0]["type"] == "mathInline"

    # 2. mcq: tước ^[A-F][\).]\s+, không cắt nhầm biểu thức và chữ thường
    for raw_opt, expected in (
        ("A. Đáp án 1", "Đáp án 1"),
        ("F) Đáp án 6", "Đáp án 6"),
        ("A + B", "A + B"),
        ("$A + B$", "$A + B$"),
        ("$A. x$", "$A. x$"),
        ("A: tỉ lệ", "A: tỉ lệ"),
        ("A.B", "A.B"),
        ("a) thường không cắt ở mcq", "a) thường không cắt ở mcq"),
    ):
        got_text, _ = strip_option_label_prefix(raw_opt, q_type="mcq")
        assert got_text == expected

    # 3. Nếu richDoc bị lệch (stale) so với chuỗi -> không cắt bừa vào nội dung richDoc
    stale_doc = {
        "type": "doc",
        "content": [
            {"type": "paragraph", "content": [{"type": "text", "text": "Nội dung hoàn toàn khác"}]}
        ],
    }
    stale_text, untouched_doc = strip_option_label_prefix(
        "a) Nội dung gốc", stale_doc, q_type="truefalse"
    )
    assert stale_text == "Nội dung gốc"
    assert untouched_doc == stale_doc


def test_latex_export_does_not_duplicate_truefalse_or_mcq_option_labels() -> None:
    exam = _build_round1_option_label_exam()
    before = deepcopy(exam)

    stu_tex = export_exam_latex(exam, teacher=False)
    tea_tex = export_exam_latex(exam, teacher=True)
    assert exam == before

    for tex, is_teacher in ((stu_tex, False), (tea_tex, True)):
        assert r"\begin{enumerate}[label=\textbf{\alph*)},leftmargin=*,nosep]" in tex
        assert r"\begin{enumerate}[label=\textbf{\Alph*.},leftmargin=*,nosep]" in tex
        for bad_item in (
            r"\item a) ",
            r"\item b) ",
            r"\item c. ",
            r"\item d: ",
            r"\item A. ",
            r"\item B) ",
            r"\item C. ",
            r"\item D. ",
        ):
            assert bad_item not in tex, f"LaTeX lặp nhãn: {bad_item}"

        assert r"\item Đạo hàm của hàm số là $f'(x) = 3x^2 - 6x$." in tex
        assert r"\item \textbf{Hàm số đạt cực đại tại }$x = 0$." in tex
        assert r"\item Hàm số đồng biến trên khoảng $(0; 2)$." in tex
        assert r"\item $f'(1) = -3$" in tex
        assert r"\item Mệnh đề thứ nhất không tiền tố." in tex
        assert r"\item Phương án một khá dài để kiểm tra danh sách một cột" in tex
        assert r"\item Phương án hai khá dài để kiểm tra danh sách một cột" in tex
        assert r"\item A + B" in tex
        assert r"\item $A + B$" in tex
        assert r"\item A: 10 cm" in tex
        assert r"\item A.B" in tex
        if not is_teacher:
            assert "BI_MAT_TF_EXPL" not in tex and r"BI\_MAT\_TF\_EXPL" not in tex
        else:
            assert r"BI\_MAT\_TF\_EXPL" in tex
