"""Kiểm thử hồi quy QA Vòng 12: giữ 1 dòng cột TT/tỷ lệ % trên HTML A4 <= 820px."""

import re

from mach_backend.exam_spec_export import (
    export_answer_key_rubric_html,
    export_matrix_specification_html,
    export_student_exam_html,
)


def _sample_exam_for_r12() -> dict:
    return {
        "title": "Đề kiểm tra giữa học kỳ I — Toán 9 (đủ 4 mức độ & 100.00%)",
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
                "points": 2.5,
                "stem": "Giá trị của $\\sqrt{16}$ là bao nhiêu?",
                "options": ["2", "4", "8", "16"],
                "answer": 1,
                "explanation": (
                    "Vì $4^2 = 16$ nên $\\sqrt{16} = 4$; cần trình bày đủ lý giải để không tràn "
                    "bảng đáp án trắc nghiệm trên màn hình A4 dọc 794px."
                ),
                "competency": "Nhận biết căn bậc hai số học của một số không âm",
            },
            {
                "id": "q2",
                "type": "truefalse",
                "topic": "Hệ thức lượng trong tam giác vuông",
                "lesson": "Bài 4: Một số hệ thức về cạnh và góc",
                "level": 1,
                "points": 2.5,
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
                "points": 2.5,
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
                "points": 2.5,
                "stem": "Tìm $m$ để đồ thị hàm số cắt trục tung tại điểm có tung độ bằng $4$.",
                "answer": None,
                "explanation": "Thay $x = 0, y = 4$ ta có $2m = 4 \\Rightarrow m = 2$.",
                "rubric": [
                    {"text": "Thay tọa độ giao điểm $x = 0, y = 4$ đúng.", "points": 1.25},
                    {"text": "Giải được $m = 2$ và kết luận đầy đủ.", "points": 1.25},
                ],
                "competency": "Vận dụng cao tính chất đồ thị hàm số bậc nhất",
            },
        ],
    }


def test_a4_css_keeps_tt_and_percent_columns_single_line_and_preserves_print_and_landscape():
    exam = _sample_exam_for_r12()
    answer_html = export_answer_key_rubric_html(exam, teacher=True)
    student_html = export_student_exam_html(exam)
    matrix_portrait = export_matrix_specification_html(exam, orientation="portrait")
    matrix_landscape = export_matrix_specification_html(exam, orientation="landscape")

    assert "<th>TT</th>" in matrix_portrait
    assert "25.00%" in matrix_portrait
    assert "100.00%" in matrix_portrait

    for html_doc in (answer_html, student_html, matrix_portrait, matrix_landscape):
        screen_820_idx = html_doc.find("@media screen and (max-width: 820px)")
        print_idx = html_doc.find("@media print")
        assert screen_820_idx != -1 and print_idx != -1
        assert screen_820_idx < print_idx

        screen_css = html_doc[screen_820_idx:print_idx]
        assert "padding: 10mm 10mm 12mm;" in screen_css
        assert "overflow-x: auto;" in screen_css
        assert "font-size: 9pt;" in screen_css
        assert "padding: 4px 3px;" in screen_css
        assert "overflow-wrap: break-word;" in screen_css
        assert re.search(
            r"th:first-child,\s*td:first-child,\s*td\.num,\s*th:last-child[^{]*\{[^}]*"
            r"white-space:\s*nowrap;\s*overflow-wrap:\s*normal;",
            screen_css,
        )
        assert "td:not(.num):not(:first-child)" in screen_css
        assert "overflow-wrap: anywhere;" in screen_css
        assert re.search(
            r"\.math\s*\{[^}]*white-space:\s*normal;\s*overflow-wrap:\s*anywhere;",
            screen_css,
        )

        print_css = html_doc[print_idx:]
        assert "width: auto;" in print_css
        assert "max-width: none;" in print_css
        assert "padding: 0;" in print_css
        assert "box-shadow: none;" in print_css

    assert "@page{size:A4 landscape;}" in matrix_landscape
    assert "@media screen{.a4-sheet{width:min(297mm,100%);}}" in matrix_landscape
    assert re.search(r"@media print\{[^}]*297mm", matrix_landscape) is None
