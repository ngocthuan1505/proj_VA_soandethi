"""Kiểm thử hồi quy QA Vòng 11: chống tràn ngang HTML A4 và cảnh báo ảnh nhúng trong .docx."""

import base64
import io
import re
import zipfile

from mach_backend.exam_spec_export import (
    export_answer_key_rubric_html,
    export_matrix_specification_html,
    export_student_exam_html,
)
from mach_backend.local_documents import extract_text


def _sample_exam_for_a4() -> dict:
    return {
        "title": "Đề kiểm tra giữa học kỳ I — Toán 9 (đủ 4 dạng)",
        "school": "TRƯỜNG THCS THỰC HÀNH",
        "subject": "Toán học",
        "grade": "9",
        "minutes": 90,
        "questions": [
            {
                "id": "q1",
                "type": "mcq",
                "topic": "Căn bậc hai và căn thức bậc hai với biểu thức dài",
                "lesson": "Bài 1: Căn bậc hai số học $a^2 + b^2$",
                "level": 0,
                "points": 0.5,
                "stem": "Giá trị của $\\sqrt{16}$ là bao nhiêu?",
                "options": ["2", "4", "8", "16"],
                "answer": 1,
                "explanation": "Vì $4^2 = 16$ nên $\\sqrt{16} = 4$.",
                "competency": "Nhận biết căn bậc hai số học của một số không âm",
            },
            {
                "id": "q2",
                "type": "truefalse",
                "topic": "Hệ thức lượng trong tam giác vuông",
                "lesson": "Bài 4: Một số hệ thức về cạnh và góc",
                "level": 1,
                "points": 1.0,
                "stem": "Xét tam giác vuông ABC vuông tại A:",
                "options": [
                    "$\\sin B = \\cos C$",
                    "$\\tan B = \\cot C$",
                    "$AB^2 + AC^2 = BC^2$",
                    "$\\sin^2 B + \\cos^2 B = 2$",
                ],
                "truthValues": [True, True, True, False],
                "explanation": "Dùng tỉ số lượng giác góc nhọn và định lý Pythagore.",
                "competency": "Vận dụng tỉ số lượng giác vào tam giác vuông",
            },
            {
                "id": "q3",
                "type": "short",
                "topic": "Phương trình bậc nhất hai ẩn",
                "lesson": "Bài 2: Hệ hai phương trình bậc nhất",
                "level": 2,
                "points": 1.5,
                "stem": "Tìm nghiệm nguyên dương $x$ của hệ $x + y = 5, x - y = 1$.",
                "answerText": "3",
                "explanation": "Cộng hai vế được $2x = 6 \\Rightarrow x = 3$.",
                "competency": "Giải hệ phương trình bằng phương pháp cộng đại số",
            },
            {
                "id": "q4",
                "type": "essay",
                "topic": "Hàm số bậc nhất và đồ thị $y = (m - 1)x + 2m$",
                "lesson": "Bài 3: Đường thẳng song song và đường thẳng cắt nhau",
                "level": 3,
                "points": 7.0,
                "stem": "Tìm $m$ để đồ thị hàm số cắt trục tung tại điểm có tung độ bằng $4$.",
                "answer": None,
                "explanation": "Thay $x = 0, y = 4$ ta có $2m = 4 \\Rightarrow m = 2$.",
                "rubric": [
                    {"text": "Thay tọa độ giao điểm $x = 0, y = 4$ đúng.", "points": 3.5},
                    {"text": "Giải được $m = 2$ và kết luận đầy đủ.", "points": 3.5},
                ],
                "competency": "Vận dụng cao tính chất đồ thị hàm số bậc nhất",
            },
        ],
    }


def _make_docx_data_url(body_xml: str) -> str:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as archive:
        archive.writestr(
            "word/document.xml",
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
            'xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" '
            'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
            'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" '
            'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
            'xmlns:v="urn:schemas-microsoft-com:vml" '
            'xmlns:o="urn:schemas-microsoft-com:office:office">'
            f"<w:body>{body_xml}</w:body></w:document>",
        )
    return "data:application/octet-stream;base64," + base64.b64encode(buf.getvalue()).decode()


def test_a4_html_exports_prevent_horizontal_overflow_and_keep_print_css():
    exam = _sample_exam_for_a4()
    answer_html = export_answer_key_rubric_html(exam, teacher=True)
    student_html = export_student_exam_html(exam)
    matrix_portrait = export_matrix_specification_html(exam, orientation="portrait")
    matrix_landscape = export_matrix_specification_html(exam, orientation="landscape")

    for html_doc in (answer_html, student_html, matrix_portrait, matrix_landscape):
        assert '<section class="a4-sheet">' in html_doc
        assert "width: min(210mm, 100%);" in html_doc
        assert "max-width: 100%;" in html_doc
        assert re.search(r"(?<!min\()width:\s*210mm;", html_doc) is None
        screen_820_idx = html_doc.find("@media screen and (max-width: 820px)")
        print_idx = html_doc.find("@media print")
        assert screen_820_idx != -1 and print_idx != -1
        assert screen_820_idx < print_idx
        assert "padding: 10mm 10mm 12mm;" in html_doc[screen_820_idx:print_idx]
        assert "overflow-wrap: anywhere;" in html_doc[screen_820_idx:print_idx]
        assert "width: auto;" in html_doc[print_idx:]
        assert "max-width: none;" in html_doc[print_idx:]

    assert "@page{size:A4 landscape;}" in matrix_landscape
    assert "@media screen{.a4-sheet{width:min(297mm,100%);}}" in matrix_landscape
    # Bảo đảm @media screen cho landscape đứng ngoài hoặc không phá @media print
    assert re.search(r"@media print\{[^}]*297mm", matrix_landscape) is None


def test_docx_extract_warns_embedded_images_outside_objects_only():
    drawing_doc = _make_docx_data_url(
        "<w:p><w:r><w:t>Câu 1. Quan sát hình sau:</w:t></w:r></w:p>"
        "<w:p><w:r><w:drawing><wp:inline><a:graphic><a:graphicData>"
        '<pic:pic><pic:blipFill><a:blip r:embed="rId4"/></pic:blipFill></pic:pic>'
        "</a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>"
    )
    res_drawing = extract_text("co-anh.docx", drawing_doc)
    assert res_drawing["sentToAI"] is False
    assert "Câu 1. Quan sát hình sau:" in res_drawing["pages"][0]["text"]
    assert res_drawing["warnings"] == [
        {
            "code": "docx_embedded_images_skipped",
            "count": 1,
            "message": (
                "Tệp Word có 1 ảnh nhúng chưa tự đưa vào văn bản nguồn; "
                "hệ thống đã giữ chữ, bảng và công thức OMML — "
                "thầy cô có thể chèn ảnh riêng nếu cần."
            ),
        }
    ]

    pict_doc = _make_docx_data_url(
        "<w:p><w:r><w:t>Hình minh họa cũ:</w:t></w:r>"
        '<w:r><w:pict><v:shape><v:imagedata r:id="rId5"/></v:shape></w:pict></w:r></w:p>'
    )
    res_pict = extract_text("pict.docx", pict_doc)
    assert [w["code"] for w in res_pict["warnings"]] == ["docx_embedded_images_skipped"]
    assert res_pict["warnings"][0]["count"] == 1

    # Ảnh xem trước nằm BÊN TRONG <w:object> của OLE MathType KHÔNG bị đếm nhầm
    ole_with_preview = _make_docx_data_url(
        "<w:p><w:r><w:t>Giải phương trình:</w:t></w:r>"
        '<w:r><w:object><w:pict><v:shape><v:imagedata r:id="rId1"/></v:shape></w:pict>'
        '<o:OLEObject ProgID="Equation.DSMT4"/></w:object></w:r></w:p>'
    )
    res_ole = extract_text("ole-preview.docx", ole_with_preview)
    assert [w["code"] for w in res_ole["warnings"]] == ["mathtype_ole_formulas"]
    assert res_ole["warnings"][0]["count"] == 1

    # Khi vừa có OLE MathType vừa có ảnh nhúng ngoài <w:object> thì cảnh báo cả 2 đúng thứ tự
    both_doc = _make_docx_data_url(
        "<w:p><w:r><w:t>Câu 2. Đề có cả công thức OLE và ảnh nhúng.</w:t></w:r></w:p>"
        "<w:p><w:r><w:object><w:pict><v:shape/></w:pict>"
        '<o:OLEObject ProgID="Equation.DSMT4"/></w:object></w:r></w:p>'
        "<w:p><w:r><w:drawing><wp:inline><a:graphic><a:graphicData>"
        '<pic:pic><pic:blipFill><a:blip r:embed="rId9"/></pic:blipFill></pic:pic>'
        "</a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>"
    )
    res_both = extract_text("both.docx", both_doc)
    assert [(w["code"], w["count"]) for w in res_both["warnings"]] == [
        ("mathtype_ole_formulas", 1),
        ("docx_embedded_images_skipped", 1),
    ]
