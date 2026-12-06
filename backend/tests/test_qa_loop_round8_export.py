"""Kiểm thử Vòng 8: định dạng inline code `...` khi xuất Word, HTML và PDF."""

from __future__ import annotations

import io
import zipfile
from copy import deepcopy
from pathlib import Path
from typing import Any
from xml.etree import ElementTree as ET

import pytest

from mach_backend.local_documents import chrome_path, exam_html, export_file
from mach_backend.rich_patch import project
from mach_backend.word_export import _strip_empty_text_nodes, export_docx

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
MATHML = (
    '<math xmlns="http://www.w3.org/1998/Math/MathML">'
    "<mfrac><mrow><mi>x</mi><mo>+</mo><mn>1</mn></mrow><mn>2</mn></mfrac></math>"
)


def _mcq(
    qid: str,
    stem: str,
    options: list[str],
    answer: int,
    explanation: str,
    *,
    choice_group: str = "",
) -> dict[str, Any]:
    q: dict[str, Any] = {
        "id": qid,
        "v": 1,
        "type": "mcq",
        "topic": "Tin học 12",
        "level": 0,
        "points": 1.0,
        "stem": stem,
        "options": options,
        "answer": answer,
        "answerKnown": True,
        "explanation": explanation,
    }
    if choice_group:
        q["choiceGroup"] = choice_group
    return q


def _tf(
    qid: str,
    stem: str,
    options: list[str],
    truth_values: list[bool],
    explanation: str,
    *,
    choice_group: str = "",
) -> dict[str, Any]:
    q: dict[str, Any] = {
        "id": qid,
        "v": 1,
        "type": "truefalse",
        "topic": "Tin học 12",
        "level": 1,
        "points": 1.0,
        "stem": stem,
        "options": options,
        "truthValues": truth_values,
        "answerKnown": True,
        "explanation": explanation,
    }
    if choice_group:
        q["choiceGroup"] = choice_group
    return q


def _ws_tin_hoc_12_tracks_exam() -> dict[str, Any]:
    return {
        "id": "ws-tin-hoc-12-tracks",
        "subject": "Tin học",
        "grade": "12",
        "minutes": 50,
        "title": "Đề kiểm tra Tin học 12 — 2 hướng KHMT & Ứng dụng",
        "school": "TRƯỜNG THPT · BẢN WORKSHOP 2026",
        "instructions": "Thí sinh làm Phần chung và chọn một nhánh tự chọn.",
        "matrix": [
            {
                "topic": "HTML & CSS cơ bản",
                "type": "truefalse",
                "targets": [0, 1, 1, 0],
                "points": 1,
            },
            {
                "topic": "Khoa học dữ liệu",
                "type": "truefalse",
                "targets": [0, 0, 1, 1],
                "points": 1,
                "choiceGroup": "KHMT",
            },
            {
                "topic": "Thiết kế Web",
                "type": "mcq",
                "targets": [1, 1, 0, 0],
                "points": 1,
                "choiceGroup": "Ứng dụng",
            },
        ],
        "questions": [
            _tf(
                "tin-tf-html",
                'Cho đoạn mã HTML: `<table border="1"><thead><tr><th>Họ tên</th>'
                "</tr></thead></table>`. Xét các nhận định sau:",
                [
                    "a) Thẻ `<thead>` dùng để nhóm hàng tiêu đề của bảng.",
                    "b) Thẻ `<th>` mặc định in đậm và căn giữa.",
                    "c) Bảng trên có 3 cột dữ liệu.",
                    "d) Có thể dùng `border-collapse: collapse;` để gộp viền.",
                ],
                [True, True, False, True],
                "LOI_GIAI_BI_MAT_HTML_TH_COLS",
            ),
            _tf(
                "tin-tf-monte",
                r"Dùng mô phỏng Monte Carlo gieo $N$ điểm vào hình vuông ngoại tiếp.",
                [
                    r"a) Tỉ số diện tích bằng $\frac{\pi}{4}$.",
                    r"b) Ước lượng $\pi \approx \frac{4k}{N}$.",
                    "c) Khi $N$ tăng thì sai số giảm dần.",
                    "d) Chỉ cần $N = 5$ là đạt 4 chữ số thập phân.",
                ],
                [True, True, True, False],
                "LOI_GIAI_BI_MAT_MONTE_CARLO",
                choice_group="KHMT",
            ),
            _mcq(
                "tin-mcq-rel",
                'Thuộc tính nào nên kết hợp cùng `target="_blank"` khi tạo liên kết?',
                [
                    'rel="noopener noreferrer"',
                    'type="module"',
                    'controls="true"',
                    'alt="blank"',
                ],
                0,
                "LOI_GIAI_BI_MAT_NOOPENER",
                choice_group="Ứng dụng",
            ),
            _mcq(
                "tin-mcq-alt",
                "Khi nhúng ảnh vào web, thuộc tính `alt` mang lại lợi ích nào?",
                [
                    "Tăng dung lượng ảnh gốc gấp đôi",
                    "Hỗ trợ trình đọc màn hình và hiển thị mô tả khi ảnh lỗi tải",
                    "Chuyển ảnh sang PDF",
                    "Tắt toàn bộ CSS",
                ],
                1,
                "LOI_GIAI_BI_MAT_ALT_TEXT",
                choice_group="Ứng dụng",
            ),
            _tf(
                "tin-tf-backup",
                "Trong quản trị sao lưu dữ liệu phòng máy:",
                [
                    "a) Áp dụng nguyên tắc sao lưu 3–2–1.",
                    "b) Cần kiểm thử khôi phục định kỳ.",
                    "c) Đặt mật khẩu tài khoản quản trị là `123456` để mọi học sinh tự sửa.",
                    "d) Ghi nhật ký bảo trì thiết bị.",
                ],
                [True, True, False, True],
                "LOI_GIAI_BI_MAT_MAT_KHAU_123456",
                choice_group="Ứng dụng",
            ),
        ],
    }


@pytest.fixture
def renderer(monkeypatch: pytest.MonkeyPatch):
    def render(math, figures, _chrome):
        return {"math": {latex: MATHML for latex in math}, "figures": []}

    monkeypatch.setattr("mach_backend.word_export.render_assets", render)
    monkeypatch.setattr("mach_backend.local_documents.render_assets", render)
    return render


def _extract_runs_from_docx(docx_bytes: bytes) -> tuple[str, list[tuple[str, str | None, bool]]]:
    with zipfile.ZipFile(io.BytesIO(docx_bytes)) as zf:
        doc_xml_bytes = zf.read("word/document.xml")
    root = ET.fromstring(doc_xml_bytes)
    runs: list[tuple[str, str | None, bool]] = []
    for p_el in root.findall(f".//{W}p"):
        for r_el in p_el.iter(f"{W}r"):
            text_val = "".join(t.text or "" for t in r_el.findall(f"{W}t"))
            rfonts = r_el.find(f"{W}rPr/{W}rFonts")
            font_name = None
            if rfonts is not None:
                font_name = rfonts.get(f"{W}ascii") or rfonts.get(f"{W}hAnsi")
            in_link = r_el in (
                p_el.findall(f".//{W}hyperlink//{W}r")
                if p_el.find(f".//{W}hyperlink") is not None
                else []
            )
            runs.append((text_val, font_name, in_link))
    return doc_xml_bytes.decode("utf-8"), runs


def test_ws_tin_hoc_12_tracks_export_cleans_backticks_consolas_and_zero_leak(
    renderer, tmp_path: Path
):
    exam = deepcopy(_ws_tin_hoc_12_tracks_exam())
    doc = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "content": [
                    {"type": "text", "text": "Kiểm tra `123456` và giữ `alt` cùng a ` b"},
                    {"type": "text", "text": ""},
                    {
                        "type": "text",
                        "text": " với $x + `y`$ và ",
                    },
                    {
                        "type": "text",
                        "text": "`123456`",
                        "marks": [{"type": "textStyle", "attrs": {"fontFamily": "Arial"}}],
                    },
                    {"type": "text", "text": " "},
                    {
                        "type": "text",
                        "text": "Xem `docs` tại đây",
                        "marks": [{"type": "link", "attrs": {"href": "https://example.test/docs"}}],
                    },
                ],
            }
        ],
    }
    exam["questions"].append(
        {
            "id": "tin-rich-inline",
            "v": 1,
            "type": "essay",
            "topic": "Thiết kế Web",
            "level": 1,
            "points": 1.0,
            "stem": project(_strip_empty_text_nodes(doc), []),
            "richDoc": doc,
            "options": [],
            "answer": 0,
            "explanation": "LOI_GIAI_BI_MAT_RICH_INLINE",
            "choiceGroup": "Ứng dụng",
        }
    )

    secret_markers = (
        "LOI_GIAI_BI_MAT_HTML_TH_COLS",
        "LOI_GIAI_BI_MAT_MONTE_CARLO",
        "LOI_GIAI_BI_MAT_NOOPENER",
        "LOI_GIAI_BI_MAT_ALT_TEXT",
        "LOI_GIAI_BI_MAT_MAT_KHAU_123456",
        "LOI_GIAI_BI_MAT_RICH_INLINE",
    )

    # 1. Word (.docx) bản học sinh: không stale_document, sạch backtick, font Consolas, 0 rò đáp án
    docx_bytes = export_docx(exam, False, None)
    doc_xml, runs = _extract_runs_from_docx(docx_bytes)

    for bad_bt in ("`123456`", "`alt`", '`target="_blank"`', "`border-collapse: collapse;`"):
        assert bad_bt not in doc_xml
    assert "a ` b" in doc_xml

    consolas_123456 = [txt for txt, font, _ in runs if txt == "123456" and font == "Consolas"]
    arial_123456 = [txt for txt, font, _ in runs if txt == "123456" and font == "Arial"]
    consolas_alt = [txt for txt, font, _ in runs if txt == "alt" and font == "Consolas"]
    link_docs = [
        txt for txt, font, in_link in runs if txt == "docs" and in_link and font == "Consolas"
    ]
    assert len(consolas_123456) >= 2
    assert len(arial_123456) == 1
    assert len(consolas_alt) >= 1
    assert len(link_docs) == 1

    leaked_docx = [s for s in secret_markers if s in doc_xml]
    assert leaked_docx == []

    # 2. HTML bản học sinh: dùng <code> + CSS inline code, sạch backtick, 0 rò đáp án
    html_out = exam_html(exam, False, "http://testserver")
    assert "<code>123456</code>" in html_out
    assert "<code>alt</code>" in html_out
    assert "<code>docs</code>" in html_out
    assert "<code>target=&quot;_blank&quot;</code>" in html_out
    assert 'code{font-family:"Consolas","Courier New",monospace;' in html_out
    for bad_bt in ("`123456`", "`alt`", "`docs`"):
        assert bad_bt not in html_out
    assert "a ` b" in html_out
    assert "rel=&quot;noopener noreferrer&quot;" in html_out
    assert [s for s in secret_markers if s in html_out] == []

    # 3. PDF bản học sinh (nếu có Chrome trên máy)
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
        assert "123456" in pdf_text
        assert "alt" in pdf_text
        assert "noopener noreferrer" in pdf_text
        for bad_bt in ("`123456`", "`alt`", '`target="_blank"`'):
            assert bad_bt not in pdf_text
        assert [s for s in secret_markers if s in pdf_text] == []
