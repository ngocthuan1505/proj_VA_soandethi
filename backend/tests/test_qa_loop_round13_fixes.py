"""Kiểm thử hồi quy QA Vòng 13: xuất Word/HTML chịu được attrs=None/null trong richDoc."""

import io
import zipfile
from pathlib import Path

import pytest
from docx import Document
from docx.shared import Pt
from fastapi.testclient import TestClient

from mach_backend.ai_contract import AIError
from mach_backend.local_workspace import create_app
from mach_backend.rich_patch import project
from mach_backend.word_export import WordWriter, _apply_run_marks

ORIGIN = {"Origin": "http://testserver"}


def _exam_with_null_mark_attrs() -> dict:
    doc = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "content": [
                    {
                        "type": "text",
                        "text": "Đoạn chữ 16pt có null color ",
                        "marks": [
                            {
                                "type": "textStyle",
                                "attrs": {"color": None, "fontFamily": None, "fontSize": "16pt"},
                            },
                            {"type": "highlight", "attrs": {"color": None}},
                        ],
                    },
                    {
                        "type": "text",
                        "text": "và attrs rỗng ",
                        "marks": [
                            {"type": "textStyle", "attrs": None},
                            {"type": "highlight", "attrs": None},
                        ],
                    },
                    {
                        "type": "text",
                        "text": "xem tài liệu",
                        "marks": [
                            {
                                "type": "textStyle",
                                "attrs": {
                                    "color": "#1d4ed8",
                                    "fontFamily": "Arial",
                                    "fontSize": "14pt",
                                },
                            },
                            {
                                "type": "link",
                                "attrs": {"href": "https://example.test/tailieu"},
                            },
                        ],
                    },
                ],
            }
        ],
    }
    return {
        "title": "Đề kiểm tra Vòng 13 — attrs null",
        "subject": "Toán học",
        "grade": "10",
        "questions": [
            {
                "id": "q-r13-null-attrs",
                "v": 1,
                "type": "mcq",
                "topic": "Hàm số",
                "level": 0,
                "points": 1.0,
                "stem": project(doc, []),
                "richDoc": doc,
                "options": ["1", "2", "3", "4"],
                "answer": 0,
                "explanation": "Đáp án đúng là A.",
            }
        ],
    }


def test_word_writer_and_apply_run_marks_handle_null_attrs_and_block_bad_links():
    doc_obj = Document()
    paragraph = doc_obj.add_paragraph()
    run = paragraph.add_run("Thử null attrs")
    _apply_run_marks(
        paragraph,
        run,
        [
            {"type": "textStyle", "attrs": {"color": None, "fontFamily": None, "fontSize": "16pt"}},
            {"type": "highlight", "attrs": {"color": None}},
            {"type": "textStyle", "attrs": None},
            {"type": "link", "attrs": {"href": "https://example.test/ok"}},
        ],
        bold=False,
    )
    assert run.font.size == Pt(16)

    for bad_href in (None, "", "javascript:alert(1)", "ftp://example.test/file"):
        p_bad = doc_obj.add_paragraph()
        r_bad = p_bad.add_run("bad")
        with pytest.raises(AIError) as exc_info:
            _apply_run_marks(
                p_bad,
                r_bad,
                [{"type": "link", "attrs": None if bad_href is None else {"href": bad_href}}],
                bold=False,
            )
        assert exc_info.value.code == "invalid_link"

    p_null_href = doc_obj.add_paragraph()
    with pytest.raises(AIError) as exc_null:
        _apply_run_marks(
            p_null_href,
            p_null_href.add_run("null href"),
            [{"type": "link", "attrs": {"href": None}}],
            bold=False,
        )
    assert exc_null.value.code == "invalid_link"

    docx_bytes = WordWriter(_exam_with_null_mark_attrs(), False, None).write()
    with zipfile.ZipFile(io.BytesIO(docx_bytes)) as archive:
        doc_xml = archive.read("word/document.xml").decode("utf-8")
    assert 'w:val="32"' in doc_xml
    assert "Arial" in doc_xml


def test_save_export_docx_and_html_succeed_with_legacy_null_mark_attrs(tmp_path: Path):
    exam = _exam_with_null_mark_attrs()
    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        docx_res = client.post(
            "/api/save-export",
            json={"type": "exam", "exam": exam, "format": "docx", "teacher": False},
        )
        assert docx_res.status_code == 200, docx_res.text
        docx_payload = docx_res.json()
        docx_dl = client.get(docx_payload["url"])
        assert docx_dl.status_code == 200
        with zipfile.ZipFile(io.BytesIO(docx_dl.content)) as archive:
            doc_xml = archive.read("word/document.xml").decode("utf-8")
        assert 'w:val="32"' in doc_xml
        assert "Đoạn chữ 16pt có null color" in doc_xml

        html_res = client.post(
            "/api/save-export",
            json={"type": "exam", "exam": exam, "format": "html", "teacher": False},
        )
        assert html_res.status_code == 200, html_res.text
        html_text = client.get(html_res.json()["url"]).raise_for_status().text
        assert "font-size:16pt" in html_text
        assert '<a href="https://example.test/tailieu">' in html_text

        bad_doc = {
            "type": "doc",
            "content": [
                {
                    "type": "paragraph",
                    "content": [
                        {
                            "type": "text",
                            "text": "Liên kết xấu",
                            "marks": [{"type": "link", "attrs": {"href": "javascript:alert(1)"}}],
                        }
                    ],
                }
            ],
        }
        bad_exam = {
            **exam,
            "questions": [
                {
                    **exam["questions"][0],
                    "stem": project(bad_doc, []),
                    "richDoc": bad_doc,
                }
            ],
        }
        bad_res = client.post(
            "/api/save-export",
            json={"type": "exam", "exam": bad_exam, "format": "docx", "teacher": False},
        )
        assert bad_res.status_code >= 400
        assert bad_res.json().get("code") == "invalid_link"
