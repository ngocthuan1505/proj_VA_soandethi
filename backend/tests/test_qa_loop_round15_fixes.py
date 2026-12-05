"""Kiểm thử hồi quy QA Vòng 15: bảo toàn bảng <w:tbl> thành Markdown hoặc cột đáp án từ .docx."""

import base64
import io
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape as xml_escape

from fastapi.testclient import TestClient

from mach_backend.local_documents import extract_text
from mach_backend.local_workspace import create_app

ORIGIN = {"Origin": "http://testserver"}


def _docx_data_url(body_xml: str) -> str:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as archive:
        archive.writestr(
            "word/document.xml",
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            f"<w:body>{body_xml}</w:body></w:document>",
        )
    return "data:application/octet-stream;base64," + base64.b64encode(buf.getvalue()).decode(
        "ascii"
    )


def _p(text: str) -> str:
    return f"<w:p><w:r><w:t>{xml_escape(text)}</w:t></w:r></w:p>"


def _tbl(rows: list[list[str]]) -> str:
    row_xml = []
    for row in rows:
        cells_xml = "".join(f"<w:tc>{_p(cell)}</w:tc>" for cell in row)
        row_xml.append(f"<w:tr>{cells_xml}</w:tr>")
    return f"<w:tbl>{''.join(row_xml)}</w:tbl>"


def test_docx_data_table_preserves_markdown_pipe_rows_through_extract_and_parse(tmp_path: Path):
    body = (
        _p("Câu 1. Bảng tần số điểm kiểm tra 15 phút của lớp:")
        + _tbl([["Điểm số", "7", "9"], ["Số học sinh", "4", "6"]])
        + _p("A. 10")
        + _p("B. 12")
        + _p("C. 8")
        + _p("D. 6")
    )
    extracted = extract_text("bang-so-lieu.docx", _docx_data_url(body))
    text = extracted["pages"][0]["text"]
    assert "| Điểm số | 7 | 9 |" in text
    assert "| Số học sinh | 4 | 6 |" in text
    assert "Điểm số\n7\n9" not in text

    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        parsed = client.post("/api/parse-questions", json={"pages": extracted["pages"]})
        assert parsed.status_code == 200, parsed.text
        q = parsed.json()["questions"][0]
    assert "| Điểm số | 7 | 9 |" in q["stem"]
    assert "| Số học sinh | 4 | 6 |" in q["stem"]
    assert q["type"] == "mcq"
    assert q["options"] == ["10", "12", "8", "6"]


def test_docx_column_option_tables_parse_mcq_and_truefalse_and_keep_page_breaks(tmp_path: Path):
    body = (
        _p("Câu 1. Giá trị của 1 + 1 là?")
        + _tbl([["A. 1", "B. 2"], ["C. 3", "D. 4"]])
        + _p("Câu 2. Xét các mệnh đề sau:")
        + _tbl([["a) Khẳng định 1", "b) Khẳng định 2"], ["c) Khẳng định 3", "d) Khẳng định 4"]])
        + _p("Câu 3. Ghi chú bổ sung:")
        + _tbl([["Hộp văn bản 1 cột"]])
        + "<w:tbl><w:tr>"
        "<w:tc><w:p><w:r><w:t>Ô trước ngắt</w:t>"
        '<w:br w:type="page"/><w:t>Ô sau ngắt</w:t></w:r></w:p></w:tc>'
        "<w:tc><w:p><w:r><w:t>Cột 2</w:t></w:r></w:p></w:tc>"
        "</w:tr></w:tbl>"
    )
    extracted = extract_text("lua-chon-bang.docx", _docx_data_url(body))
    assert len(extracted["pages"]) == 2
    page1_text = extracted["pages"][0]["text"]
    page2_text = extracted["pages"][1]["text"]

    assert "A. 1\tB. 2" in page1_text
    assert "C. 3\tD. 4" in page1_text
    assert "a) Khẳng định 1\tb) Khẳng định 2" in page1_text
    assert "c) Khẳng định 3\td) Khẳng định 4" in page1_text
    assert "Hộp văn bản 1 cột" in page1_text
    assert "| Hộp văn bản 1 cột |" not in page1_text
    assert "| Ô trước ngắt | Cột 2 |" in page1_text
    assert "| Ô sau ngắt |  |" in page2_text

    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        parsed = client.post(
            "/api/parse-questions",
            json={"pages": [{"number": 1, "text": page1_text}]},
        )
        assert parsed.status_code == 200, parsed.text
        questions = parsed.json()["questions"]

    q1, q2 = questions[0], questions[1]
    assert q1["type"] == "mcq"
    assert q1["incomplete"] is False
    assert q1["options"] == ["1", "2", "3", "4"]

    assert q2["type"] == "truefalse"
    assert q2["incomplete"] is False
    assert q2["options"] == [
        "Khẳng định 1",
        "Khẳng định 2",
        "Khẳng định 3",
        "Khẳng định 4",
    ]
