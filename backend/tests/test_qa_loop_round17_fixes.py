"""Kiểm thử QA Vòng 17: Moodle XML giữ bảng richDoc/passage/feedback và bảng Markdown pipe."""

from __future__ import annotations

import base64
import io
import xml.etree.ElementTree as ET
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from mach_backend.ai_contract import AIError
from mach_backend.local_workspace import create_app
from mach_backend.moodle_export import export_exam_moodle_xml

ORIGIN = {"Origin": "http://testserver"}


def _png_data_url() -> str:
    buf = io.BytesIO()
    Image.new("RGB", (24, 24), "teal").save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def _p(*children: dict) -> dict:
    return {"type": "paragraph", "content": list(children)}


def _t(text: str, marks: list[dict] | None = None) -> dict:
    node: dict = {"type": "text", "text": text}
    if marks:
        node["marks"] = marks
    return node


def _m(latex: str, *, display: bool = False) -> dict:
    return {"type": "mathInline", "attrs": {"latex": latex, "display": display}}


def test_moodle_export_preserves_richdoc_tables_mathjax_marks_passage_feedback_and_rubric(
    tmp_path: Path,
):
    img_url = _png_data_url()
    essay_rich_doc = {
        "type": "doc",
        "content": [
            _p(
                _t("Lập bảng giá trị "),
                _t("quan trọng", [{"type": "bold"}, {"type": "underline"}]),
                _t(" cho H"),
                _t("2", [{"type": "subscript"}]),
                _t("O và x"),
                _t("2", [{"type": "superscript"}]),
                _t(" với "),
                _m(r"y = \frac{x+1}{2}"),
                _t(":"),
            ),
            {
                "type": "table",
                "content": [
                    {
                        "type": "tableRow",
                        "content": [
                            {"type": "tableHeader", "content": [_p(_t("x"))]},
                            {
                                "type": "tableHeader",
                                "content": [_p(_t("Giá trị "), _m(r"y = \frac{x+1}{2}"))],
                            },
                        ],
                    },
                    {
                        "type": "tableRow",
                        "content": [
                            {"type": "tableCell", "content": [_p(_t("1"))]},
                            {"type": "tableCell", "content": [_p(_t("1", [{"type": "italic"}]))]},
                        ],
                    },
                    {
                        "type": "tableRow",
                        "content": [
                            {
                                "type": "tableCell",
                                "attrs": {"colspan": 2},
                                "content": [_p(_t("Tổng kết bảng"))],
                            }
                        ],
                    },
                ],
            },
        ],
    }

    explanation_doc = {
        "type": "doc",
        "content": [
            _p(_t("Các bước kiểm tra:")),
            {
                "type": "bulletList",
                "content": [
                    {"type": "listItem", "content": [_p(_t("Thay x = 1 vào công thức"))]},
                ],
            },
            {
                "type": "table",
                "content": [
                    {
                        "type": "tableRow",
                        "content": [
                            {"type": "tableHeader", "content": [_p(_t("Bước"))]},
                            {"type": "tableHeader", "content": [_p(_t("Kết quả"))]},
                        ],
                    },
                    {
                        "type": "tableRow",
                        "content": [
                            {"type": "tableCell", "content": [_p(_t("1"))]},
                            {"type": "tableCell", "content": [_p(_t("y = 1"))]},
                        ],
                    },
                ],
            },
        ],
    }

    passage_doc = {
        "type": "doc",
        "content": [
            _p(_t("Bảng số liệu ngữ liệu:")),
            {
                "type": "table",
                "content": [
                    {
                        "type": "tableRow",
                        "content": [
                            {"type": "tableHeader", "content": [_p(_t("Năm"))]},
                            {"type": "tableHeader", "content": [_p(_t("Sản lượng"))]},
                        ],
                    },
                    {
                        "type": "tableRow",
                        "content": [
                            {"type": "tableCell", "content": [_p(_t("2025"))]},
                            {"type": "tableCell", "content": [_p(_t("120"))]},
                        ],
                    },
                ],
            },
        ],
    }

    mcq_stem_doc = {
        "type": "doc",
        "content": [
            {"type": "heading", "attrs": {"level": 3}, "content": [_t("Phân tích bảng")]},
            {"type": "blockquote", "content": [_p(_t("Trích dẫn dữ kiện"))]},
            {
                "type": "orderedList",
                "attrs": {"start": 2},
                "content": [
                    {
                        "type": "listItem",
                        "content": [
                            _p(_t("Dòng A"), {"type": "hardBreak"}, _t("Dòng B")),
                        ],
                    }
                ],
            },
            {
                "type": "table",
                "content": [
                    {
                        "type": "tableRow",
                        "content": [
                            {"type": "tableHeader", "content": [_p(_t("Cột 1"))]},
                            {"type": "tableHeader", "content": [_p(_t("Cột 2"))]},
                        ],
                    },
                    {
                        "type": "tableRow",
                        "content": [
                            {"type": "tableCell", "content": [_p(_t("A"))]},
                            {"type": "tableCell", "content": [_p(_t("B"))]},
                        ],
                    },
                ],
            },
            {"type": "image", "attrs": {"src": img_url, "alt": "Hình minh họa"}},
        ],
    }

    rubric_doc = {
        "type": "doc",
        "content": [
            {
                "type": "bulletList",
                "content": [
                    {"type": "listItem", "content": [_p(_t("Tính đúng giá trị y = 1"))]},
                ],
            }
        ],
    }

    exam = {
        "title": "Đề kiểm tra Vòng 17 — Bảng Moodle",
        "subject": "Toán",
        "grade": "10",
        "passages": [
            {
                "id": "p-tbl",
                "title": "Ngữ liệu có bảng",
                "text": "Bảng số liệu ngữ liệu:\nNăm | Sản lượng\n2025 | 120",
                "richDoc": passage_doc,
            }
        ],
        "questions": [
            {
                "id": "q-essay-tbl",
                "type": "essay",
                "points": 2.0,
                "stem": (
                    "Lập bảng giá trị quan trọng cho H2O và x2 với $y = \\frac{x+1}{2}$:\n"
                    "x | y = (x+1)/2\n1 | 1"
                ),
                "richDoc": essay_rich_doc,
                "explanation": "Các bước kiểm tra: thay x = 1 vào công thức",
                "explanationDoc": explanation_doc,
                "rubric": [
                    {"text": "Tính đúng giá trị y = 1", "richDoc": rubric_doc, "points": 2.0}
                ],
            },
            {
                "id": "q-mcq-tbl",
                "type": "mcq",
                "points": 1.0,
                "passageId": "p-tbl",
                "stem": "Phân tích bảng câu hỏi trắc nghiệm",
                "stemDoc": mcq_stem_doc,
                "options": ["120", "100", "80", "60"],
                "answer": 0,
                "answerKnown": True,
                "explanation": "Đáp án đúng là 120.",
            },
        ],
    }

    xml_text = export_exam_moodle_xml(exam, teacher=True, audience="teacher")
    root = ET.fromstring(xml_text)
    questions = root.findall("question")
    assert [q.attrib["type"] for q in questions] == ["category", "essay", "multichoice"]

    essay_q = questions[1]
    essay_name = essay_q.findtext("name/text") or ""
    assert "<table" not in essay_name
    assert "Lập bảng giá trị" in essay_name

    essay_html = essay_q.findtext("questiontext/text") or ""
    assert '<table border="1" cellpadding="4" cellspacing="0">' in essay_html
    assert "<th>x</th>" in essay_html
    assert '<td colspan="2">Tổng kết bảng</td>' in essay_html
    assert "<u><strong>quan trọng</strong></u>" in essay_html
    assert "H<sub>2</sub>O" in essay_html and "x<sup>2</sup>" in essay_html
    assert "<em>1</em>" in essay_html
    assert r"\(y = \frac{x+1}{2}\)" in essay_html
    assert "katex" not in essay_html

    essay_fb = essay_q.findtext("generalfeedback/text") or ""
    assert "<ul><li>Thay x = 1 vào công thức</li></ul>" in essay_fb
    assert '<table border="1" cellpadding="4" cellspacing="0">' in essay_fb

    grader_html = essay_q.findtext("graderinfo/text") or ""
    assert "<ul><li>Tính đúng giá trị y = 1</li></ul>" in grader_html

    mcq_q = questions[2]
    mcq_html = mcq_q.findtext("questiontext/text") or ""
    assert mcq_html.count('<table border="1" cellpadding="4" cellspacing="0">') == 2
    assert "<blockquote><p><strong>Ngữ liệu có bảng</strong></p>" in mcq_html
    assert "<h3>Phân tích bảng</h3>" in mcq_html
    assert '<ol start="2"><li>Dòng A<br/>Dòng B</li></ol>' in mcq_html
    assert f'<img src="{img_url}" alt="Hình minh họa"/>' in mcq_html

    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        denied = client.post(
            "/api/export/moodle",
            json={"exam": exam, "teacher": False, "audience": "student"},
        )
        assert denied.status_code == 403
        assert denied.json()["code"] == "teacher_only"


def test_moodle_export_renders_markdown_pipe_table_and_blocks_unsafe_image_uri():
    exam = {
        "title": "Đề Markdown pipe và bảo mật",
        "questions": [
            {
                "id": "q-short-pipe",
                "type": "short",
                "points": 1.0,
                "stem": "Cho bảng giá trị:\n| x | f(x) |\n|---|---|\n| 1 | 2 |",
                "answerText": "2",
                "answerKnown": True,
            },
            {
                "id": "q-single-pipe",
                "type": "truefalse",
                "points": 1.0,
                "stem": "Tính $|x| = 5$ khi $x < 0$ với điều kiện A | B:",
                "options": ["Đúng 1", "Sai 2", "Đúng 3", "Sai 4"],
                "truthValues": [True, False, True, False],
                "answerKnown": True,
            },
        ],
    }

    xml_text = export_exam_moodle_xml(exam, teacher=True, audience="teacher")
    root = ET.fromstring(xml_text)
    short_html = root.findall("question")[1].findtext("questiontext/text") or ""
    tf_html = root.findall("question")[2].findtext("questiontext/text") or ""

    assert '<table border="1" cellpadding="4" cellspacing="0">' in short_html
    assert "<th>x</th><th>f(x)</th>" in short_html
    assert "<td>1</td><td>2</td>" in short_html

    assert "<table" not in tf_html
    assert r"\(|x| = 5\)" in tf_html
    assert "A | B" in tf_html

    for bad_uri in (
        "https://evil.test/pixel.png",
        "javascript:alert(1)",
        "data:image/svg+xml;base64,PHN2Zy8+",
    ):
        bad_exam = {
            "title": "Ảnh không an toàn",
            "questions": [
                {
                    "id": "q-bad-img",
                    "type": "essay",
                    "stem": "Xem ảnh",
                    "richDoc": {
                        "type": "doc",
                        "content": [{"type": "image", "attrs": {"src": bad_uri}}],
                    },
                }
            ],
        }
        with pytest.raises(AIError) as exc_info:
            export_exam_moodle_xml(bad_exam, teacher=True, audience="teacher")
        assert exc_info.value.code == "invalid_image"
