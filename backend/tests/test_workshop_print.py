import base64
import shutil
import subprocess
from io import BytesIO
from zipfile import ZipFile

import pytest
from PIL import Image
from pypdf import PdfReader

from mach_backend.local_documents import chrome_path, exam_html, export_file
from mach_backend.word_export import solution_step_fields


def print_fixture():
    image = Image.new("RGB", (1400, 500), "white")
    for x, y in ((0, 0), (1360, 0), (0, 460), (1360, 460)):
        image.paste("black", (x, y, x + 40, y + 40))
    data = BytesIO()
    image.save(data, format="PNG")
    src = "data:image/png;base64," + base64.b64encode(data.getvalue()).decode()
    step = {
        "type": "paragraph",
        "content": [
            {"type": "text", "text": "Bước hình."},
            {"type": "image", "attrs": {"src": src, "alt": "Đủ bốn góc"}},
        ],
    }
    code = "N" * 100 + "ENDCODE"
    cell = {
        "type": "doc",
        "content": [{"type": "codeBlock", "content": [{"type": "text", "text": code}]}],
    }
    row_vals = ["1", "2", "3", "4", "5", "6", cell, "COTCUOI"]
    return {
        "title": "Đề giả lập",
        "layout": {"paperSize": "A5", "showPageNumbers": False},
        "questions": [
            {
                "id": "q1",
                "v": 1,
                "type": "short",
                "stem": "Đọc bảng.",
                "answerText": "5",
                "tables": [{"headers": [f"C{i}" for i in range(1, 9)], "rows": [row_vals]}],
                "explanation": "**Phương pháp** rồi *tính*.",
                "solutionSteps": ["Nêu cách.", "Bước hình."],
                "solutionStepsDoc": [None, {"type": "doc", "content": [step]}],
                "formulas": [{"latex": "\\alpha\nx"}],
            }
        ],
    }


def test_teacher_html_keeps_step_image_emphasis_and_multiline_math():
    exam = print_fixture()
    html = exam_html(exam, True, "", [])
    assert "Đủ bốn góc" in html.split('class="solution-steps-box"')[1].split("</ol>")[0]
    assert "<strong>Phương pháp</strong>" in html and "<em>tính</em>" in html
    assert "\\alpha\nx" in html
    assert "Đủ bốn góc" not in exam_html(exam, False, "", [])


@pytest.mark.parametrize("as_list", [False, True])
def test_distinct_and_markdown_equivalent_steps(as_list):
    rich = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "content": [{"type": "text", "text": "Bước 10", "marks": [{"type": "bold"}]}],
            }
        ],
    }
    q = {
        "solutionStepsDoc": [rich] if as_list else rich,
        "solutionSteps": ["**Bước 10**", "Bước 1"],
    }
    assert [text for text, _ in solution_step_fields(q)] == ["Bước 10", "Bước 1"]
    q["solutionSteps"] = ["Bước 1"]
    assert [text for text, _ in solution_step_fields(q)] == ["Bước 10", "Bước 1"]


@pytest.mark.skipif(
    not chrome_path() or not shutil.which("pdftotext"), reason="Cần Chrome và Poppler."
)
@pytest.mark.parametrize("preset", ["classic", "bgd_thpt_2025", "primary_tt27"])
@pytest.mark.parametrize("teacher", [False, True])
def test_truefalse_labels_once_in_printed_pdf(tmp_path, teacher, preset):
    options = [f"PHAT_BIEU_{i}" for i in range(4)]
    exam = {
        "title": "Đúng/Sai",
        "layout": {"examPreset": preset},
        "questions": [
            {
                "id": "tf",
                "v": 1,
                "type": "truefalse",
                "stem": "Chọn đúng sai.",
                "options": options,
                "truthValues": [True, False, True, False],
                "answerKnown": True,
            }
        ],
    }
    meta = export_file(
        {"type": "exam", "exam": exam, "format": "pdf", "teacher": teacher}, tmp_path, ""
    )
    pdf = tmp_path / meta["filename"]
    layout = subprocess.check_output(
        ["pdftotext", "-layout", "-enc", "UTF-8", str(pdf), "-"], encoding="utf-8"
    )
    lines = [" ".join(line.split()) for line in layout.splitlines() if "PHAT_BIEU_" in line]
    box = "[ ] " if preset == "primary_tt27" and not teacher else ""
    assert lines == [
        f"{box}{label}) {option}" for label, option in zip("abcd", options, strict=True)
    ]


@pytest.mark.skipif(not chrome_path(), reason="Cần Chrome/Edge để xuất tệp có toán.")
def test_downloaded_pdf_and_docx_preserve_print_data(tmp_path):
    exam = print_fixture()
    for fmt in ("pdf", "docx"):
        result = export_file(
            {"type": "exam", "exam": exam, "teacher": True, "format": fmt}, tmp_path, ""
        )
        path = tmp_path / result["filename"]
        if fmt == "pdf":
            pdf = PdfReader(path)
            text = "".join(page.extract_text() for page in pdf.pages)
            compact = "".join(text.split())
            assert "COTCUOI" in compact and "ENDCODE" in compact
            assert any(page.images for page in pdf.pages)
        else:
            with ZipFile(path) as archive:
                xml = archive.read("word/document.xml").decode()
                assert "Đủ bốn góc" in xml and "ENDCODE" in xml
                assert "**" not in xml and "word/footer1.xml" not in archive.namelist()


def test_caption_math_and_custom_latex_page_chrome():
    from mach_backend.latex_export import export_exam_latex
    from mach_backend.local_documents import _image_html

    data = BytesIO()
    Image.new("RGB", (10, 10), "white").save(data, format="PNG")
    image = _image_html(
        "data:image/png;base64," + base64.b64encode(data.getvalue()).decode(), r"Đồ thị $x^2$"
    )
    assert '<span class="math">x^2</span>' in image
    exam = {
        "title": "Đề",
        "questions": [],
        "layout": {
            "headerText": "HEADER_TUY_CHINH",
            "footerText": "FOOTER_TUY_CHINH",
            "watermarkText": "BAN_NHAP",
        },
    }
    result = export_exam_latex(exam)
    assert r"HEADER\_TUY\_CHINH" in result
    assert r"FOOTER\_TUY\_CHINH" in result
    assert r"BAN\_NHAP" in result
