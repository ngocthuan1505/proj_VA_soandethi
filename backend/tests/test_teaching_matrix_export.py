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


def test_wave13_choice_group_nfc_common_and_001_points_and_clean_meta():
    import unicodedata

    req = MatrixExportRequest.model_validate(
        {
            "matrix": {
                "title": unicodedata.normalize("NFD", "Đề 2 nhánh"),
                "subject": "Toán",
                "grade": "Lớp 12",
                "school": "",
                "department": "",
                "rows": [
                    {
                        "chapter": "Phần chung",
                        "topic": "Mệnh đề",
                        "choiceGroup": unicodedata.normalize("NFD", "PHẦN CHUNG"),
                        "targets": [2, 0, 0, 0],
                        "points": 0.01,
                    },
                    {
                        "chapter": "Tổ hợp A",
                        "topic": unicodedata.normalize("NFD", "Bài 1"),
                        "choiceGroup": unicodedata.normalize("NFD", "Nhánh A"),
                        "targets": [1, 0, 0, 0],
                        "pointsByLevel": [0.99, None, None, None],
                    },
                    {
                        "chapter": "Tổ hợp A",
                        "topic": "Bài 2",
                        "choiceGroup": "Nhánh A",
                        "targets": [1, 0, 0, 0],
                        "points": 1.0,
                    },
                ],
            },
            "format": "html",
            "section": "all",
        }
    )
    from mach_backend.teaching_matrix_export import export_tables

    _, matrix_rows, _, _ = export_tables(req.matrix)
    assert matrix_rows[0][0] == "Phần chung"
    assert matrix_rows[-1][0] == "Tổng"
    assert matrix_rows[-1][7] == "4"
    assert matrix_rows[-1][8] == "2.01"

    html = export_template(req)
    assert "Lớp Lớp 12" not in html
    assert "Toán · Lớp 12 · Thời gian: 45 phút" in html
    assert "<p><br></p>" not in html

    empty_grade = MatrixExportRequest.model_validate(
        {
            "matrix": {
                "title": "T",
                "subject": "",
                "grade": "",
                "rows": [{"topic": "C", "targets": [1, 0, 0, 0]}],
            },
            "format": "html",
        }
    )
    html_empty = export_template(empty_grade)
    assert "<p>Thời gian: 45 phút</p>" in html_empty
    assert " · Lớp " not in html_empty
