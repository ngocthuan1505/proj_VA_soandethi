"""Kiểm thử xuất Word/HTML, bảo vệ AI patch và không rò ảnh lời giải với RichImage trong richDoc."""

from __future__ import annotations

import base64
import io
from pathlib import Path
from uuid import uuid4

import pytest
from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from fastapi.testclient import TestClient
from PIL import Image

from mach_backend.ai_contract import AIError, BlockTarget
from mach_backend.exam_shuffle import shuffle_exam_variants
from mach_backend.local_workspace import create_app
from mach_backend.rich_patch import project, update_rich


def _make_valid_png_b64() -> str:
    buf = io.BytesIO()
    Image.new("RGB", (120, 80), (15, 76, 129)).save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode("ascii")


TINY_PNG_B64 = _make_valid_png_b64()
TINY_PNG_URL = f"data:image/png;base64,{TINY_PNG_B64}"


def _exam_with_rich_images() -> dict:
    stem_doc = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "attrs": {"id": "p1"},
                "content": [{"type": "text", "text": "Đoạn 1 trước hình."}],
            },
            {
                "type": "image",
                "attrs": {
                    "id": "img-stem",
                    "src": TINY_PNG_URL,
                    "alt": "Hình 1. Biểu đồ mẫu",
                    "width": 320,
                    "align": "right",
                },
            },
            {
                "type": "paragraph",
                "attrs": {"id": "p2"},
                "content": [{"type": "text", "text": "Đoạn 2 sau hình."}],
            },
        ],
    }
    opt_a_doc = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "attrs": {"id": "oa1"},
                "content": [{"type": "text", "text": "Phương án có hình"}],
            },
            {
                "type": "image",
                "attrs": {
                    "id": "img-opt-a",
                    "src": TINY_PNG_URL,
                    "alt": "Đồ thị A",
                    "width": 200,
                    "align": "left",
                },
            },
        ],
    }
    expl_doc = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "attrs": {"id": "e1"},
                "content": [{"type": "text", "text": "Lời giải bí mật GV"}],
            },
            {
                "type": "image",
                "attrs": {
                    "id": "img-secret",
                    "src": TINY_PNG_URL,
                    "alt": "HINH_BI_MAT_LOI_GIAI",
                    "width": 260,
                    "align": "center",
                },
            },
        ],
    }
    return {
        "id": "exam-rich-img-py",
        "title": "Đề thử hình ảnh trong richDoc",
        "subject": "Vật lí",
        "grade": "11",
        "minutes": 45,
        "workflowStatus": "approved",
        "revision": 1,
        "questions": [
            {
                "id": "q1",
                "v": 1,
                "type": "mcq",
                "level": 0,
                "stem": project(stem_doc, []),
                "richDoc": stem_doc,
                "options": [project(opt_a_doc, []), "Phương án B", "Phương án C", "Phương án D"],
                "optionDocs": [opt_a_doc, None, None, None],
                "answer": 0,
                "answerKnown": True,
                "explanation": project(expl_doc, []),
                "explanationDoc": expl_doc,
            }
        ],
    }


def test_rich_patch_preserves_block_image_when_editing_adjacent_paragraph() -> None:
    exam = _exam_with_rich_images()
    doc = exam["questions"][0]["richDoc"]
    plain = project(doc, [])
    assert plain == "Đoạn 1 trước hình.\n\nĐoạn 2 sau hình."

    # Sửa chữ ở đoạn 1 phải giữ nguyên vẹn khối ảnh nằm giữa
    target = BlockTarget(
        questionId=uuid4(),
        questionVersion=1,
        blockId=uuid4(),
        field="explanation",
        text=plain,
        selection=(0, len("Đoạn 1 trước hình.")),
    )
    updated = update_rich(doc, target, "Đoạn 1 đã sửa.\n\nĐoạn 2 sau hình.")
    assert isinstance(updated, dict)
    children = updated["content"]
    assert children[1]["type"] == "image"
    assert children[1]["attrs"]["width"] == 320
    assert children[1]["attrs"]["align"] == "right"

    # Cố thay thế vắt ngang qua khối ảnh phải bị chặn để không mất ảnh
    span_across = BlockTarget(
        questionId=uuid4(),
        questionVersion=1,
        blockId=uuid4(),
        field="explanation",
        text=plain,
        selection=(0, len(plain)),
    )
    with pytest.raises(AIError):
        update_rich(doc, span_across, "Ghi đè hết văn bản")


def test_word_html_export_and_shuffle_preserve_rich_image_attrs_with_zero_student_leak(
    tmp_path: Path,
) -> None:
    app = create_app(tmp_path)
    client = TestClient(app)
    headers = {"Origin": "http://testserver"}
    exam = _exam_with_rich_images()

    # 1. Xuất Word (.docx) giữ đúng ảnh, kích thước và căn phải
    res_docx = client.post(
        "/api/save-export",
        json={"type": "exam", "exam": exam, "format": "docx", "teacher": True, "allowDraft": True},
        headers=headers,
    )
    assert res_docx.status_code == 200
    dl_docx = client.get(res_docx.json()["url"])
    assert dl_docx.status_code == 200
    parsed = Document(io.BytesIO(dl_docx.content))
    assert len(parsed.inline_shapes) >= 3  # stem + option A + explanation
    stem_caption_p = next(p for p in parsed.paragraphs if "Hình 1. Biểu đồ mẫu" in p.text)
    assert stem_caption_p.alignment == WD_ALIGN_PARAGRAPH.RIGHT

    # 2. Xuất HTML bản học sinh: có hình đề bài & phương án, TUYỆT ĐỐI không rò hình trong lời giải
    res_html_student = client.post(
        "/api/save-export",
        json={"type": "exam", "exam": exam, "format": "html", "teacher": False, "allowDraft": True},
        headers=headers,
    )
    assert res_html_student.status_code == 200
    student_html = client.get(res_html_student.json()["url"]).text
    assert "Hình 1. Biểu đồ mẫu" in student_html
    assert "text-align:right" in student_html
    assert "width:320px" in student_html
    assert "Đồ thị A" in student_html
    assert "HINH_BI_MAT_LOI_GIAI" not in student_html

    # 3. Trộn đề Python phải kéo optionDocs chứa ảnh đi cùng đúng đáp án
    shuf = shuffle_exam_variants(exam, {"codes": ["101", "102", "103"], "seed": "py-rich-img"})
    for v in shuf["variants"]:
        q = v["exam"]["questions"][0]
        ans_idx = q["answer"]
        assert q["optionDocs"][ans_idx]["content"][1]["attrs"]["id"] == "img-opt-a"
        assert base64.b64decode(TINY_PNG_B64)[:4] == b"\x89PNG"
