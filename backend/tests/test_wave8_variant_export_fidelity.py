"""Kiểm thử Wave 8: độ trung thực trộn mã đề, ảnh nội dòng, 2 nhánh NFD và OMML."""

from __future__ import annotations

import base64
import io
import unicodedata
import zipfile
from copy import deepcopy
from pathlib import Path
from xml.etree import ElementTree as ET

import pytest
from PIL import Image

from mach_backend.ai_contract import AIError
from mach_backend.exam_spec_export import (
    build_matrix_and_specification,
    export_student_exam_html,
    latex_to_mathml,
    validate_and_normalize_answer_key,
)
from mach_backend.latex_export import export_exam_latex
from mach_backend.local_documents import (
    _update_range_in_rich_doc,
    exam_html,
    exam_variant,
    uppercase_outside_math,
)
from mach_backend.math_word import M, omml
from mach_backend.tnmaker_export import export_tnmaker_pack
from mach_backend.word_export import (
    export_docx,
    export_inputs,
    field_inputs,
    resolve_question_passage,
)

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
WP = "{http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing}"


def _png_data_uri(width: int = 120, height: int = 80, color: str = "teal") -> str:
    buf = io.BytesIO()
    Image.new("RGB", (width, height), color).save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def _fake_math_assets(formulas: list[str], figures: list[dict], _chrome: object) -> dict:
    math_map: dict[str, str] = {}
    for formula in formulas:
        if formula not in math_map:
            math_map[formula] = latex_to_mathml(formula)
    rendered_figures = [{**fig, "png": fig.get("png") or _png_data_uri(80, 60)} for fig in figures]
    return {"math": math_map, "figures": rendered_figures}


# ---------------------------------------------------------------------------
# 1. Bảo toàn passageRichDoc / ảnh / passageAudio / tiêu đề nhóm khi trộn mã đề
# ---------------------------------------------------------------------------


def test_update_range_in_rich_doc_updates_text_preserves_code_mark_and_images() -> None:
    img_uri = _png_data_uri(40, 30)
    doc = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "content": [
                    {"type": "text", "text": "Đọc đoạn văn và trả lời các câu 1–2: "},
                    {
                        "type": "text",
                        "text": "câu 1–2",
                        "marks": [{"type": "code"}],
                    },
                    {"type": "text", "text": " (xem hình: "},
                    {"type": "image", "attrs": {"src": img_uri, "alt": "Hình ngữ liệu"}},
                    {"type": "text", "text": ")"},
                ],
            }
        ],
    }
    snapshot = deepcopy(doc)
    updated = _update_range_in_rich_doc(doc, 4, 5)
    assert doc == snapshot  # không sửa in-place
    para = updated["content"][0]["content"]
    assert para[0]["text"] == "Đọc đoạn văn và trả lời các câu 4–5: "
    assert para[1]["text"] == "câu 1–2"
    assert para[3] == {"type": "image", "attrs": {"src": img_uri, "alt": "Hình ngữ liệu"}}


def test_exam_variant_multi_block_updates_passage_rich_doc_and_resolves_nfd_nfc(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr("mach_backend.word_export.render_assets", _fake_math_assets)
    img_uri = _png_data_uri(60, 40)
    p1_text_nfc = "Từ câu 1 đến câu 2: nội dung ngữ liệu Một."
    p1_text_nfd = unicodedata.normalize("NFD", p1_text_nfc)
    p1_doc = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "content": [
                    {"type": "text", "text": p1_text_nfc, "marks": [{"type": "bold"}]},
                    {"type": "image", "attrs": {"src": img_uri, "alt": "Ảnh P1"}},
                ],
            }
        ],
    }
    p2_doc = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "content": [{"type": "text", "text": "Từ câu 3 đến câu 4: nội dung ngữ liệu Hai."}],
            }
        ],
    }
    exam = {
        "title": "Đề đọc hiểu",
        "passages": [
            {"id": "p1", "title": "Ngữ liệu 1", "text": p1_text_nfd, "richDoc": deepcopy(p1_doc)},
            {
                "id": "p2",
                "title": "Ngữ liệu 2",
                "text": "Từ câu 3 đến câu 4: nội dung ngữ liệu Hai.",
                "richDoc": deepcopy(p2_doc),
            },
        ],
        "questions": [
            {
                "id": "q1",
                "type": "mcq",
                "passageId": "p1",
                "passageText": p1_text_nfd,
                "passageRichDoc": deepcopy(p1_doc),
                "stem": "Câu hỏi P1.1",
                "options": ["A", "B", "C", "D"],
                "answer": 0,
            },
            {
                "id": "q2",
                "type": "mcq",
                "passageId": "p1",
                "stem": "Câu hỏi P1.2",
                "options": ["A", "B", "C", "D"],
                "answer": 1,
            },
            {
                "id": "q3",
                "type": "mcq",
                "passageId": "p2",
                "passageText": "Từ câu 3 đến câu 4: nội dung ngữ liệu Hai.",
                "passageRichDoc": deepcopy(p2_doc),
                "stem": "Câu hỏi P2.1",
                "options": ["A", "B", "C", "D"],
                "answer": 2,
            },
            {
                "id": "q4",
                "type": "mcq",
                "passageId": "p2",
                "stem": "Câu hỏi P2.2",
                "options": ["A", "B", "C", "D"],
                "answer": 3,
            },
        ],
    }
    variant = exam_variant(
        exam, {"questionIds": ["q1", "q2", "q3", "q4"], "offset": 1, "shuffleOptions": False}
    )
    # p2 lên vị trí 1..2, p1 xuống vị trí 3..4
    q_p1_moved = variant["questions"][2]
    assert "Từ câu 3 đến câu 4:" in q_p1_moved["passageText"]
    assert "Từ câu 3 đến câu 4:" in q_p1_moved["passageRichDoc"]["content"][0]["content"][0]["text"]
    p1_catalog_entry = next(p for p in variant["passages"] if p["id"] == "p1")
    assert "Từ câu 3 đến câu 4:" in p1_catalog_entry["richDoc"]["content"][0]["content"][0]["text"]

    # So sánh NFC trong resolve_question_passage không làm rớt passageRichDoc khi p_text là NFD
    nfd_only_text = unicodedata.normalize("NFD", "Ngữ liệu tiếng Việt chuẩn NFC/NFD")
    nfc_only_doc = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "content": [{"type": "text", "text": "Ngữ liệu tiếng Việt chuẩn NFC/NFD"}],
            }
        ],
    }
    resolved_nfd = resolve_question_passage(
        {"passageId": "p-nfd", "passageText": nfd_only_text, "passageRichDoc": nfc_only_doc},
        {"p-nfd": {"id": "p-nfd", "text": nfd_only_text, "richDoc": nfc_only_doc}},
        set(),
    )
    assert resolved_nfd is not None
    assert resolved_nfd["richDoc"] is not None

    resolved = resolve_question_passage(q_p1_moved, {"p1": p1_catalog_entry}, set())
    assert resolved is not None
    assert resolved["richDoc"] is not None
    assert resolved["richDoc"]["content"][0]["content"][1]["type"] == "image"

    # Xuất Word và HTML thực tế không lỗi stale_document và giữ đủ ảnh ngữ liệu
    docx_bytes = export_docx(variant, False, None)
    with zipfile.ZipFile(io.BytesIO(docx_bytes)) as zf:
        media_files = [name for name in zf.namelist() if name.startswith("word/media/")]
        assert len(media_files) >= 1
    html_out = exam_html(variant, False, "http://localhost")
    assert "Từ câu 3 đến câu 4:" in html_out
    assert 'alt="Ảnh P1"' in html_out


def test_exam_variant_intra_block_preserves_rich_doc_audio_and_group_headers() -> None:
    p_doc = {
        "type": "doc",
        "content": [
            {"type": "paragraph", "content": [{"type": "text", "text": "Từ câu 1–2: nghe"}]}
        ],
    }
    p_audio = [{"fileId": "aud-1", "title": "File nghe 1"}]
    exam = {
        "title": "Đề nghe",
        "questions": [
            {
                "id": "q1",
                "type": "mcq",
                "passageId": "p-listen",
                "passageTitle": "Bài nghe 1",
                "passageLead": "Nghe đoạn sau (câu 1–2)",
                "passageText": "Từ câu 1–2: nghe",
                "groupTitle": "Nhóm A",
                "groupLead": "Dẫn nhóm",
                "lead": "Dẫn phụ",
                "passageRichDoc": deepcopy(p_doc),
                "passageAudio": deepcopy(p_audio),
                "stem": "Nội dung hỏi thứ nhất",
                "options": ["A", "B", "C", "D"],
                "answer": 0,
            },
            {
                "id": "q2",
                "type": "mcq",
                "passageId": "p-listen",
                "stem": "Nội dung hỏi thứ hai",
                "options": ["A", "B", "C", "D"],
                "answer": 1,
            },
        ],
    }
    variant = exam_variant(
        exam, {"questionIds": ["q1", "q2"], "offset": 1, "shuffleOptions": False}
    )
    head_q, moved_q = variant["questions"][0], variant["questions"][1]
    assert head_q["id"] == "q2"
    assert moved_q["id"] == "q1"
    for field in (
        "passageTitle",
        "passageLead",
        "passageText",
        "groupTitle",
        "groupLead",
        "lead",
        "passageRichDoc",
        "passageAudio",
    ):
        assert head_q[field]
        assert field not in moved_q


# ---------------------------------------------------------------------------
# 2. Xuất ảnh nội dòng TipTap {"type": "image"} sang DOCX & LaTeX
# ---------------------------------------------------------------------------


def test_inline_tiptap_image_exports_to_docx_and_latex(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("mach_backend.word_export.render_assets", _fake_math_assets)
    body_img = _png_data_uri(960, 480, "navy")
    cell_img = _png_data_uri(960, 480, "crimson")
    stem_doc = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "content": [
                    {"type": "text", "text": "Quan sát hình "},
                    {"type": "image", "attrs": {"src": body_img, "alt": "Hình nội dòng thân câu"}},
                    {"type": "text", "text": " và tính $x^2$."},
                ],
            },
            {
                "type": "table",
                "content": [
                    {
                        "type": "tableRow",
                        "content": [
                            {
                                "type": "tableCell",
                                "content": [
                                    {
                                        "type": "paragraph",
                                        "content": [
                                            {"type": "text", "text": "Ô ảnh: "},
                                            {
                                                "type": "image",
                                                "attrs": {
                                                    "src": cell_img,
                                                    "caption": "Hình trong ô bảng",
                                                },
                                            },
                                        ],
                                    }
                                ],
                            }
                        ],
                    }
                ],
            },
        ],
    }
    exam = {
        "title": "Đề có ảnh nội dòng",
        "questions": [
            {
                "id": "q-img",
                "type": "mcq",
                "stem": "Quan sát hình  và tính $x^2$.\nÔ ảnh: ",
                "richDoc": stem_doc,
                "options": ["1", "2", "3", "4"],
                "answer": 0,
            }
        ],
    }
    docx_bytes = export_docx(exam, False, None)
    with zipfile.ZipFile(io.BytesIO(docx_bytes)) as zf:
        media_files = [name for name in zf.namelist() if name.startswith("word/media/")]
        assert len(media_files) == 2
        doc_xml = zf.read("word/document.xml")
    root = ET.fromstring(doc_xml)
    doc_prs = root.findall(f".//{WP}docPr")
    descrs = [el.attrib.get("descr") for el in doc_prs]
    assert "Hình nội dòng thân câu" in descrs
    assert "Hình trong ô bảng" in descrs
    # Ảnh thân câu co giãn <= 6.85 inch (6263640 EMU), ảnh ô bảng <= 2.4 inch
    extents = [int(el.attrib["cx"]) for el in root.findall(f".//{WP}inline/{WP}extent")]
    assert len(extents) == 2
    assert max(extents) <= int(6.85 * 914400) + 1000
    assert min(extents) <= int(2.4 * 914400) + 1000
    assert min(extents) < max(extents)

    tex = export_exam_latex(exam, teacher=False)
    assert tex.count(r"\special{pdf:content") >= 2
    assert r"\textit{Hình trong ô bảng}" in tex
    assert r"\textit{Hình nội dòng thân câu}" in tex


def test_exam_variant_dict_passages_updates_rich_doc_and_inline_image_in_passage_option(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr("mach_backend.word_export.render_assets", _fake_math_assets)
    p_img = _png_data_uri(100, 60, "purple")
    opt_img = _png_data_uri(80, 50, "olive")
    p1_doc = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "content": [
                    {"type": "text", "text": "Từ câu 1–2: ngữ liệu "},
                    {"type": "image", "attrs": {"src": p_img, "alt": "Hình ngữ liệu"}},
                ],
            }
        ],
    }
    exam = {
        "title": "Đề passages dict",
        "passages": {
            "p1": {
                "id": "p1",
                "text": "Từ câu 1–2: ngữ liệu ",
                "richDoc": deepcopy(p1_doc),
            },
            "p2": "Từ câu 3–4: đoạn hai.",
        },
        "questions": [
            {
                "id": "q1",
                "type": "mcq",
                "passageId": "p1",
                "stem": "Câu P1.1",
                "options": ["Chọn A", "Chọn B", "Chọn C", "Chọn D"],
                "optionDocs": [
                    {
                        "type": "doc",
                        "content": [
                            {
                                "type": "paragraph",
                                "content": [
                                    {"type": "text", "text": "Chọn A"},
                                    {"type": "image", "attrs": {"src": opt_img, "alt": "Ảnh PA"}},
                                ],
                            }
                        ],
                    }
                ],
                "answer": 0,
            },
            {
                "id": "q2",
                "type": "mcq",
                "passageId": "p1",
                "stem": "Câu P1.2",
                "options": ["A", "B", "C", "D"],
                "answer": 1,
            },
            {
                "id": "q3",
                "type": "mcq",
                "passageId": "p2",
                "stem": "Câu P2.1",
                "options": ["A", "B", "C", "D"],
                "answer": 0,
            },
            {
                "id": "q4",
                "type": "mcq",
                "passageId": "p2",
                "stem": "Câu P2.2",
                "options": ["A", "B", "C", "D"],
                "answer": 1,
            },
        ],
    }
    variant = exam_variant(
        exam, {"questionIds": ["q1", "q2", "q3", "q4"], "offset": 1, "shuffleOptions": False}
    )
    assert "Từ câu 1–2: đoạn hai." == variant["passages"]["p2"]
    assert (
        "Từ câu 3–4: ngữ liệu "
        == variant["passages"]["p1"]["richDoc"]["content"][0]["content"][0]["text"]
    )
    docx_bytes = export_docx(variant, False, None)
    with zipfile.ZipFile(io.BytesIO(docx_bytes)) as zf:
        assert len([n for n in zf.namelist() if n.startswith("word/media/")]) == 2
    tex = export_exam_latex(variant, teacher=False)
    assert tex.count(r"\special{pdf:content") >= 2
    assert r"\textit{Hình ngữ liệu}" in tex
    assert r"\textit{Ảnh PA}" in tex


def test_variant_code_alone_triggers_uppercase_without_breaking_math() -> None:
    exam = {
        "title": r"Đề kiểm tra $\frac{1}{2}$",
        "questions": [],
    }
    html_out = exam_html(
        exam,
        False,
        "http://localhost",
        header_config={"variantCode": "205"},
    )
    assert "ĐỀ KIỂM TRA " in html_out
    assert r"\frac{1}{2}" in html_out
    assert r"\FRAC" not in html_out
    assert "Mã đề 205" in html_out


# ---------------------------------------------------------------------------
# 3. Đề 2 nhánh choiceGroup suy từ matrix & chuỗi tiếng Việt NFD
# ---------------------------------------------------------------------------


def _two_track_nfd_exam() -> dict:
    topic_a_nfd = unicodedata.normalize("NFD", "Chủ đề Riêng A")
    topic_b_nfd = unicodedata.normalize("NFD", "Chủ đề Riêng B")
    track_a_nfd = unicodedata.normalize("NFD", "Định hướng Tự nhiên")
    track_b_nfd = unicodedata.normalize("NFD", "Định hướng Xã hội")
    return {
        "title": "Đề 2 nhánh NFD",
        "matrix": [
            {
                "topic": "Chủ đề Chung",
                "type": "mcq",
                "targets": [3, 0, 0, 0],
            },
            {
                "topic": topic_a_nfd,
                "choiceGroup": track_a_nfd,
                "type": "mcq",
                "targets": [2, 0, 0, 0],
            },
            {
                "topic": topic_b_nfd,
                "choiceGroup": track_b_nfd,
                "type": "truefalse",
                "targets": [0, 1, 0, 0],
            },
        ],
        "questions": [
            {
                "id": "qc1",
                "type": "multiple_choice",
                "topic": "Chủ đề Chung",
                "level": unicodedata.normalize("NFD", "Nhận biết"),
                "stem": "Câu chung 1",
                "points": 1.25,
                "options": ["A", "B", "C", "D"],
                "answer": 0,
            },
            {
                "id": "qc2",
                "type": "mcq",
                "topic": "Chủ đề Chung",
                "level": 0,
                "stem": "Câu chung 2",
                "points": 1.25,
                "options": ["A", "B", "C", "D"],
                "answer": 1,
            },
            {
                "id": "qa1",
                "type": "mcq",
                "topic": "Chủ đề Riêng A",
                "level": 0,
                "stem": "Câu nhánh A1",
                "points": 2.5,
                "options": ["A", "B", "C", "D"],
                "answer": 1,
            },
            {
                "id": "qa2",
                "type": "mcq",
                "topic": topic_a_nfd,
                "level": 0,
                "stem": "Câu nhánh A2",
                "points": 2.5,
                "options": ["A", "B", "C", "D"],
                "answer": 2,
            },
            {
                "id": "qb1",
                "type": "true_false",
                "topic": "Chủ đề Riêng B",
                "level": unicodedata.normalize("NFD", "Thông hiểu"),
                "stem": "Câu nhánh B",
                "points": 5.0,
                "options": ["Ý 1", "Ý 2", "Ý 3", "Ý 4"],
                "truthValues": [
                    unicodedata.normalize("NFD", "Đúng"),
                    unicodedata.normalize("NFD", "Sai"),
                    "Đ",
                    "s",
                ],
            },
            {
                "id": "qc3",
                "type": "mcq",
                "topic": unicodedata.normalize("NFD", "Chủ đề Chung"),
                "level": 0,
                "stem": "Câu chung 3",
                "points": 2.5,
                "options": ["A", "B", "C", "D"],
                "answer": 2,
            },
        ],
    }


def test_two_track_matrix_and_nfd_across_latex_spec_and_tnmaker(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("mach_backend.word_export.render_assets", _fake_math_assets)
    exam = _two_track_nfd_exam()

    # LaTeX, Word, HTML: không KeyError (HTTP 500), suy track từ matrix và xuất PHẦN CHUNG (tiếp)
    tex = export_exam_latex(exam, teacher=False)
    assert r"\subsection*{PHẦN CHUNG (5 điểm)}" in tex
    assert r"\subsection*{Hướng 1: Định hướng Tự nhiên (5 điểm)}" in tex
    assert r"\subsection*{Hướng 2: Định hướng Xã hội (5 điểm)}" in tex
    assert r"\subsection*{PHẦN CHUNG (tiếp)}" in tex

    docx_bytes = export_docx(exam, False, None)
    with zipfile.ZipFile(io.BytesIO(docx_bytes)) as zf:
        doc_text = "".join(ET.fromstring(zf.read("word/document.xml")).itertext())
    assert "PHẦN CHUNG (5 điểm)" in doc_text
    assert "PHẦN CHUNG (tiếp)" in doc_text

    html_out = exam_html(exam, False, "http://localhost")
    assert "PHẦN CHUNG (5 điểm)" in html_out
    assert "PHẦN CHUNG (tiếp)" in html_out

    # exam_spec_export: NFC cho type/level/truthValues/topic và tổng hiệu lực 10.0 điểm
    ans_key = validate_and_normalize_answer_key(exam, teacher=True)
    assert ans_key["total_points"] == 10.0
    assert ans_key["effective_questions"] == 5
    assert ans_key["objective_answers"][4]["answer_label"] == "1. Đúng · 2. Sai · 3. Đúng · 4. Sai"

    spec = build_matrix_and_specification(exam)
    assert spec["total_points"] == 10.0
    assert spec["total_questions"] == 5
    # Ba câu Chủ đề Chung (2 NFC, 1 NFD) phải gộp làm 1 hàng
    common_rows = [r for r in spec["rows"] if r["topic"] == "Chủ đề Chung"]
    assert len(common_rows) == 1
    assert common_rows[0]["total_questions"] == 3

    student_html = export_student_exam_html(exam)
    assert "10,00 điểm" in student_html
    assert "15,00 điểm" not in student_html

    # tnmaker_export: truyền matrix vào _plan_variant_units & variant_section_unit_counts
    # Hai câu thuộc cùng Chủ đề Chung hoặc cùng nhánh A có thể trộn qua questionIds và sections
    pack_ok = export_tnmaker_pack(
        {"exam": exam, "questionIds": ["qc1", "qc2"], "shuffleOptions": False},
        tmp_path / "ok_ids",
    )
    assert pack_ok["codes"] == ["101", "102"]
    pack_sec = export_tnmaker_pack(
        {
            "exam": exam,
            "sections": [
                {"questionIds": ["qc1", "qc2"], "shuffleOptions": False},
                {"questionIds": ["qa1", "qa2"], "shuffleOptions": False},
            ],
        },
        tmp_path / "ok_sec",
    )
    assert pack_sec["codes"] == ["101", "102"]

    # Câu chung qc2 và câu nhánh qa1 (liền kề, suy từ matrix) không được trộn lẫn
    with pytest.raises(AIError) as err_ids:
        export_tnmaker_pack({"exam": exam, "questionIds": ["qc2", "qa1"]}, tmp_path / "bad_ids")
    assert err_ids.value.code == "invalid_variant"
    with pytest.raises(AIError) as err_sec:
        export_tnmaker_pack(
            {"exam": exam, "sections": [{"questionIds": ["qc2", "qa1"]}]}, tmp_path / "bad_sec"
        )
    assert err_sec.value.code == "invalid_variant"


def test_exam_spec_export_normalizes_nfd_vietnamese_types_levels_and_topics() -> None:
    def nfd(s: str) -> str:
        return unicodedata.normalize("NFD", s)

    exam = {
        "title": "Đề đặc tả NFD",
        "questions": [
            {
                "id": "q1",
                "type": nfd("Trắc nghiệm"),
                "level": nfd("Nhận biết"),
                "topic": nfd("Hàm số"),
                "lesson": nfd("Bài 1"),
                "stem": "Câu 1",
                "points": 2.5,
                "options": ["A", "B", "C", "D"],
                "answer": "B",
            },
            {
                "id": "q2",
                "type": nfd("Đúng / Sai"),
                "level": nfd("Thông hiểu"),
                "topic": "Hàm số",
                "lesson": "Bài 1",
                "choiceGroup": nfd("Hướng Tự nhiên"),
                "stem": "Câu 2",
                "points": 2.5,
                "options": ["Ý 1", "Ý 2", "Ý 3", "Ý 4"],
                "truthValues": [nfd("Đúng"), nfd("Sai"), "Đ", "S"],
            },
            {
                "id": "q3",
                "type": nfd("Trả lời ngắn"),
                "level": nfd("Vận dụng"),
                "topic": nfd("Hình học"),
                "choiceGroup": "Hướng Tự nhiên",
                "stem": "Câu 3",
                "points": 2.5,
                "answerText": "42",
            },
            {
                "id": "q4",
                "type": nfd("Tự luận"),
                "level": nfd("Vận dụng cao"),
                "topic": "Hình học",
                "choiceGroup": nfd("Hướng Tự nhiên"),
                "stem": "Câu 4",
                "points": 2.5,
                "rubric": [{"text": "Lập luận đúng", "points": 2.5}],
            },
            {
                "id": "q5",
                "type": nfd("Trắc nghiệm"),
                "level": nfd("Vận dụng"),
                "topic": "Văn học",
                "choiceGroup": nfd("Hướng Xã hội"),
                "stem": "Câu 5",
                "points": 5.0,
                "options": ["A", "B", "C", "D"],
                "answer": 0,
            },
        ],
    }
    ans_key = validate_and_normalize_answer_key(exam, teacher=True)
    assert ans_key["total_points"] == 10.0
    assert ans_key["effective_questions"] == 4
    assert ans_key["objective_answers"][1]["answer_label"] == "1. Đúng · 2. Sai · 3. Đúng · 4. Sai"

    spec = build_matrix_and_specification(exam)
    assert spec["total_points"] == 10.0
    assert spec["total_questions"] == 4
    # q1 (NFD) và q2 (NFC) khác choiceGroup nên tách hàng; q1/q2 gộp đúng bài/chủ đề
    fn_rows = [r for r in spec["rows"] if r["topic"] == "Hàm số" and r["lesson"] == "Bài 1"]
    assert len(fn_rows) == 2
    # Nhánh Hướng Tự nhiên có q2 (NFD) và q3 (NFC) và q4 (NFD) đều chuẩn hóa NFC
    track_tn_rows = [r for r in spec["rows"] if r["choice_group"] == "Hướng Tự nhiên"]
    assert len(track_tn_rows) == 2
    assert sum(r["total_questions"] for r in track_tn_rows) == 3

    student_html = export_student_exam_html(exam)
    assert "10,00 điểm" in student_html


# ---------------------------------------------------------------------------
# 4. Thu thập toán ở evidence[*].quote và exam["data"][*]["label"]
# ---------------------------------------------------------------------------


def test_math_collected_in_data_labels_and_evidence_quotes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr("mach_backend.word_export.render_assets", _fake_math_assets)
    exam = {
        "title": "Đề liên kết bảng 1",
        "data": [{"label": "Biến $x_1 + y_1$", "value": 15}],
        "questions": [
            {
                "id": "q1",
                "type": "mcq",
                "dataLinked": True,
                "stem": "Dựa vào bảng 1, chọn giá trị đúng.",
                "options": ["10", "15", "20", "25"],
                "answer": 1,
                "explanation": "Đọc hàng 1.",
                "evidence": [{"quote": "Theo tài liệu, $a^2 + b^2 = c^2$."}],
            }
        ],
    }

    student_texts = [str(t or "") for t, _, _ in field_inputs(exam, False)]
    assert "Biến $x_1 + y_1$" in student_texts
    assert not any("a^2 + b^2 = c^2" in t for t in student_texts)

    teacher_formulas, _ = export_inputs(exam, True)
    assert "x_1 + y_1" in teacher_formulas
    assert "a^2 + b^2 = c^2" in teacher_formulas

    docx_bytes = export_docx(exam, True, None)
    with zipfile.ZipFile(io.BytesIO(docx_bytes)) as zf:
        doc_xml = zf.read("word/document.xml").decode("utf-8")
    assert "oMath" in doc_xml

    html_out = exam_html(
        exam,
        False,
        "http://localhost",
        figures=[{"svg": "<svg xmlns='http://www.w3.org/2000/svg'/>"}],
    )
    assert '<td>Biến <span class="math">x_1 + y_1</span></td>' in html_out


# ---------------------------------------------------------------------------
# 5. In hoa tiêu đề hành chính không làm hỏng lệnh LaTeX
# ---------------------------------------------------------------------------


def test_uppercase_outside_math_preserves_latex_commands_in_headers(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr("mach_backend.word_export.render_assets", _fake_math_assets)
    raw = r"Đề kiểm tra $\frac{1}{2}$ và \(\alpha + \beta\) và \[\sqrt{x}\]"
    upper = uppercase_outside_math(raw)
    assert upper.startswith("ĐỀ KIỂM TRA ")
    assert r"$\frac{1}{2}$" in upper
    assert r"\(\alpha + \beta\)" in upper
    assert r"\[\sqrt{x}\]" in upper
    assert r"\FRAC" not in upper and r"\ALPHA" not in upper and r"\SQRT" not in upper

    exam = {
        "title": r"Đề ôn tập $\frac{1}{2}$ và \(\sqrt{x}\)",
        "department": r"Sở gd $\alpha$",
        "school": r"Trường thpt $\beta$",
        "questions": [],
    }
    html_out = exam_html(
        exam,
        False,
        "http://localhost",
        header_config={"officialHeader": True, "variantCode": "101"},
    )
    assert "ĐỀ ÔN TẬP " in html_out
    assert r"\frac{1}{2}" in html_out
    assert r"\sqrt{x}" in html_out
    assert r"\alpha" in html_out and r"\beta" in html_out
    assert r"\FRAC" not in html_out and r"\SQRT" not in html_out and r"\ALPHA" not in html_out

    tex_out = export_exam_latex(
        exam,
        teacher=False,
        header_config={"officialHeader": True, "variantCode": "101"},
    )
    assert "ĐỀ ÔN TẬP " in tex_out
    assert r"\frac{1}{2}" in tex_out
    assert r"\sqrt{x}" in tex_out
    assert r"\alpha" in tex_out and r"\beta" in tex_out
    assert r"\FRAC" not in tex_out and r"\SQRT" not in tex_out and r"\ALPHA" not in tex_out

    docx_bytes = export_docx(
        exam,
        False,
        None,
        header_config={"officialHeader": True, "variantCode": "101"},
    )
    with zipfile.ZipFile(io.BytesIO(docx_bytes)) as zf:
        document = ET.fromstring(zf.read("word/document.xml"))
        doc_text = "".join(document.itertext())
    assert "ĐỀ ÔN TẬP " in doc_text
    math = "{http://schemas.openxmlformats.org/officeDocument/2006/math}"
    fractions = document.findall(f".//{math}f")
    assert any(
        "".join(fraction.find(f"{math}num").itertext()) == "1"
        and "".join(fraction.find(f"{math}den").itertext()) == "2"
        for fraction in fractions
    ), "Word phải giữ phân số 1/2 bằng công thức OMML bản địa"
    assert r"\FRAC" not in doc_text


# ---------------------------------------------------------------------------
# 6. Ranh giới lệnh \left / \right trong _LatexMathMLParser
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("latex", "expected_arrow"),
    [
        (r"A \leftarrow B", "←"),
        (r"A \rightarrow B", "→"),
        (r"A \leftrightarrow B", "↔"),
        (r"\left( A \rightarrow B \right)", "→"),
        (r"\left[ A \leftarrow B \right]", "←"),
        (r"\left\{ A \leftrightarrow B \right\}", "↔"),
    ],
)
def test_mathml_parser_left_right_command_boundaries_for_arrows(
    latex: str, expected_arrow: str
) -> None:
    mml = latex_to_mathml(latex)
    assert expected_arrow in mml
    omml_el = omml(mml)
    omml_text = "".join(t.text or "" for t in omml_el.findall(f".//{M}t"))
    assert expected_arrow in omml_text
    if latex.startswith(r"\left"):
        d_el = omml_el.find(f".//{M}d")
        assert d_el is not None
