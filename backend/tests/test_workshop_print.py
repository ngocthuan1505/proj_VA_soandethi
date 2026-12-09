import base64
from io import BytesIO
from zipfile import ZipFile

import pytest
from PIL import Image
from pypdf import PdfReader

from mach_backend.local_documents import chrome_path, exam_html, export_file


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
