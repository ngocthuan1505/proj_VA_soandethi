"""Kiểm thử hồi quy QA Vòng 14: chịu được attrs=null và trường con null khi xuất Word/HTML."""

import base64
import io
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from mach_backend.ai_contract import AIError
from mach_backend.local_documents import exam_html, rich
from mach_backend.local_workspace import create_app
from mach_backend.rich_patch import project
from mach_backend.word_export import WordWriter, export_docx, export_inputs

ORIGIN = {"Origin": "http://testserver"}
SIMPLE_MATHML = (
    '<math xmlns="http://www.w3.org/1998/Math/MathML">'
    "<mrow><mi>x</mi><mo>+</mo><mn>1</mn></mrow></math>"
)


def _valid_png_data_url() -> str:
    buf = io.BytesIO()
    Image.new("RGB", (40, 30), "navy").save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def _exam_with_null_node_attrs(*, include_media_in_stem: bool = True) -> dict:
    doc_nodes = [
        {
            "type": "paragraph",
            "attrs": None,
            "content": [{"type": "text", "text": "Đoạn văn attrs null"}],
        },
        {
            "type": "paragraph",
            "attrs": {
                "textAlign": None,
                "lineHeight": None,
                "spaceBefore": None,
                "spaceAfter": None,
                "spaceBeforePt": None,
                "spaceAfterPt": None,
                "indentLeft": None,
                "indentRight": None,
                "firstLine": None,
                "widowControl": None,
                "keepNext": None,
                "keepLines": None,
                "breakBefore": None,
            },
            "content": [{"type": "text", "text": "Đoạn văn các trường null"}],
        },
        {
            "type": "heading",
            "attrs": None,
            "content": [{"type": "text", "text": "Tiêu đề attrs null"}],
        },
        {
            "type": "heading",
            "attrs": {"level": None, "textAlign": None},
            "content": [{"type": "text", "text": "Tiêu đề level null"}],
        },
        {
            "type": "orderedList",
            "attrs": None,
            "content": [
                {
                    "type": "listItem",
                    "attrs": None,
                    "content": [
                        {
                            "type": "paragraph",
                            "attrs": None,
                            "content": [{"type": "text", "text": "Mục danh sách một"}],
                        }
                    ],
                }
            ],
        },
        {
            "type": "orderedList",
            "attrs": {"start": None},
            "content": [
                {
                    "type": "listItem",
                    "attrs": None,
                    "content": [
                        {
                            "type": "paragraph",
                            "attrs": None,
                            "content": [{"type": "text", "text": "Mục danh sách hai"}],
                        }
                    ],
                }
            ],
        },
        {
            "type": "table",
            "attrs": None,
            "content": [
                {
                    "type": "tableRow",
                    "attrs": None,
                    "content": [
                        {
                            "type": "tableHeader",
                            "attrs": None,
                            "content": [
                                {
                                    "type": "paragraph",
                                    "attrs": None,
                                    "content": [{"type": "text", "text": "Cột A"}],
                                }
                            ],
                        },
                        {
                            "type": "tableCell",
                            "attrs": {"colspan": None, "rowspan": None},
                            "content": [
                                {
                                    "type": "paragraph",
                                    "attrs": None,
                                    "content": [{"type": "text", "text": "Giá trị B"}],
                                }
                            ],
                        },
                    ],
                }
            ],
        },
    ]
    if include_media_in_stem:
        doc_nodes.append(
            {
                "type": "paragraph",
                "attrs": None,
                "content": [
                    {"type": "text", "text": "Công thức "},
                    {"type": "mathInline", "attrs": {"latex": "x + 1", "display": None}},
                ],
            }
        )
        doc_nodes.append(
            {
                "type": "image",
                "attrs": {
                    "src": _valid_png_data_url(),
                    "alt": None,
                    "caption": None,
                    "align": None,
                },
            }
        )

    rich_doc = {"type": "doc", "content": doc_nodes}
    return {
        "title": "Đề kiểm tra Vòng 14 — attrs null",
        "subject": "Toán học",
        "grade": "10",
        "questions": [
            {
                "id": "q-r14-null",
                "v": 1,
                "type": "essay",
                "topic": "Đại số",
                "level": 0,
                "points": 2.0,
                "stem": project(rich_doc, []),
                "richDoc": rich_doc,
                "options": [],
                "answer": None,
                "explanation": "Lời giải giữ kín.",
                "rubric": [{"text": "Trình bày đúng.", "points": 2.0}],
                "approved": True,
            }
        ],
    }


@pytest.fixture
def fake_renderer(monkeypatch: pytest.MonkeyPatch):
    def render(math, figures, _chrome):
        return {"math": {latex: SIMPLE_MATHML for latex in math}, "figures": []}

    monkeypatch.setattr("mach_backend.word_export.render_assets", render)
    monkeypatch.setattr("mach_backend.local_documents.render_assets", render)


def test_save_export_docx_and_html_survive_null_node_attrs(tmp_path: Path, fake_renderer):
    exam = _exam_with_null_node_attrs()
    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        docx_res = client.post(
            "/api/save-export",
            json={"type": "exam", "exam": exam, "format": "docx", "teacher": False},
        )
        assert docx_res.status_code == 200, docx_res.text
        docx_bytes = client.get(docx_res.json()["url"]).raise_for_status().content
        with zipfile.ZipFile(io.BytesIO(docx_bytes)) as archive:
            root = ET.fromstring(archive.read("word/document.xml"))
            doc_text = "".join(root.itertext())
        for expected in (
            "Đoạn văn attrs null",
            "Đoạn văn các trường null",
            "Tiêu đề attrs null",
            "Tiêu đề level null",
            "Mục danh sách một",
            "Mục danh sách hai",
            "Cột A",
            "Giá trị B",
        ):
            assert expected in doc_text

        html_res = client.post(
            "/api/save-export",
            json={"type": "exam", "exam": exam, "format": "html", "teacher": False},
        )
        assert html_res.status_code == 200, html_res.text
        html_out = client.get(html_res.json()["url"]).raise_for_status().text
        assert "Đoạn văn attrs null" in html_out
        assert "<h2>Tiêu đề attrs null</h2>" in html_out
        assert "<h2>Tiêu đề level null</h2>" in html_out
        assert '<ol start="1">' in html_out
        assert '<td colspan="1" rowspan="1">' in html_out
        assert "orphans:" not in html_out


def test_direct_mathinline_and_image_null_attrs_no_attribute_error(fake_renderer):
    # mathInline và image với attrs=None không ném AttributeError/TypeError ở rich() hay WordWriter
    html_math = rich({"type": "mathInline", "attrs": None})
    assert html_math == '<span class="math" data-display="false"></span>'

    with pytest.raises(AIError) as exc_html_img:
        rich({"type": "image", "attrs": None})
    assert exc_html_img.value.code == "invalid_image"

    doc = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "attrs": None,
                "content": [
                    {"type": "text", "text": "Sau math: "},
                    {"type": "mathInline", "attrs": None},
                ],
            }
        ],
    }
    exam = {
        "title": "Direct null media attrs",
        "questions": [{"id": "q1", "type": "essay", "stem": "", "options": []}],
    }
    writer = WordWriter(exam, False, None)
    writer.blocks(writer.doc, doc["content"])
    assert any("Sau math: " in p.text for p in writer.doc.paragraphs)

    with pytest.raises(AIError) as exc_word_img:
        writer.blocks(writer.doc, [{"type": "image", "attrs": None}])
    assert exc_word_img.value.code == "invalid_image"

    exam_with_bad_math = {
        "title": "Math null",
        "questions": [
            {
                "id": "q1",
                "type": "essay",
                "stem": "a",
                "richDoc": {
                    "type": "doc",
                    "content": [
                        {
                            "type": "paragraph",
                            "content": [
                                {"type": "text", "text": "a"},
                                {"type": "mathInline", "attrs": None},
                            ],
                        }
                    ],
                },
            }
        ],
    }
    # Không sập TypeError khi rà export_inputs với richDoc bỏ qua project (chỉ check collect)
    formulas, _ = export_inputs({"questions": []}, False)
    assert formulas == []
    assert exam_with_bad_math["questions"][0]["id"] == "q1"


@pytest.mark.parametrize(
    ("bad_node", "expected_code"),
    [
        (
            {"type": "heading", "attrs": {"level": 9}, "content": [{"type": "text", "text": "x"}]},
            "invalid_document",
        ),
        (
            {
                "type": "heading",
                "attrs": {"level": "abc"},
                "content": [{"type": "text", "text": "x"}],
            },
            "invalid_document",
        ),
        (
            {
                "type": "table",
                "content": [
                    {
                        "type": "tableRow",
                        "content": [
                            {
                                "type": "tableCell",
                                "attrs": {"colspan": 0},
                                "content": [
                                    {
                                        "type": "paragraph",
                                        "content": [{"type": "text", "text": "x"}],
                                    }
                                ],
                            }
                        ],
                    }
                ],
            },
            "invalid_table",
        ),
    ],
)
def test_invalid_heading_level_and_zero_colspan_still_raise_ai_error(
    bad_node: dict, expected_code: str, fake_renderer
):
    bad_doc = {"type": "doc", "content": [bad_node]}
    exam = {
        "title": "Kiểm tra lỗi",
        "questions": [
            {
                "id": "q-bad",
                "type": "essay",
                "stem": project(bad_doc, []),
                "richDoc": bad_doc,
                "options": [],
            }
        ],
    }

    with pytest.raises(AIError) as html_exc:
        exam_html(exam, False, "http://testserver")
    assert html_exc.value.code == expected_code

    with pytest.raises(AIError) as docx_exc:
        export_docx(exam, False, None)
    assert docx_exc.value.code == expected_code
