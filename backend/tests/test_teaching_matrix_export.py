from io import BytesIO
from zipfile import ZipFile

import pytest

from mach_backend.teaching_matrix_export import MatrixExportRequest, export_template


def payload(section="all", format="docx"):
    return MatrixExportRequest.model_validate(
        {
            "matrix": {
                "title": "Ma trận thử",
                "subject": "Toán",
                "grade": "11",
                "rows": [
                    {
                        "chapter": "Chương I",
                        "topic": "Hàm số",
                        "targets": [2, 1, 1, 0],
                        "points": 0.25,
                        "requirements": [
                            "Nhận biết hàm số",
                            "<script>Không thực thi</script>",
                            "Vận dụng",
                        ],
                    }
                ],
            },
            "section": section,
            "format": format,
        }
    )


@pytest.mark.parametrize(("section", "tables"), [("all", 2), ("matrix", 1), ("specs", 1)])
def test_docx_has_selected_tables_and_landscape(section, tables):
    binary = export_template(payload(section))
    with ZipFile(BytesIO(binary)) as archive:
        xml = archive.read("word/document.xml").decode()
    assert xml.count("<w:tbl>") == tables
    assert 'w:orient="landscape"' in xml
    assert "Hàm số" in xml
    if section != "matrix":
        assert "Nhận biết hàm số" in xml


def test_html_escapes_requirements_and_prints_landscape():
    html = export_template(payload(format="html"))
    assert "A4 landscape" in html
    assert "&lt;script&gt;" in html
    assert "<script>" not in html
    assert html.count("<table>") == 2


def test_export_rejects_negative_count():
    data = payload().model_dump()
    data["matrix"]["rows"][0]["targets"][0] = -1
    with pytest.raises(ValueError):
        MatrixExportRequest.model_validate(data)
