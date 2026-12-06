"""Kiểm thử BE10: phát hiện trùng câu đổi số cùng mẫu (<NUM>/<VAR>) & kiểm đề Toán 12 khó.

Bao gồm:
1. Phát hiện đủ 3 loại trùng: `exact`, `near_duplicate`, `template_clone` với `q1Id`, `q2Id`,
   `matchType`, `similarity`;
2. Phân biệt rõ ca giống từ vựng nhưng khác dạng (khác `type` hoặc khác yêu cầu toán học)
   không bị cảnh báo oan;
3. Bộ đề 5 câu Toán 12 (hình học không gian/Oxyz + xác suất có điều kiện Bayes khó + ca
   thiếu giả thiết + ca có 2 đáp án hợp lý tương đương giá trị/đối chiếu).
"""

from __future__ import annotations

import time
from typing import Any

from fastapi.testclient import TestClient

from mach_backend.exam_analytics import analyze_exam
from mach_backend.local_workspace import create_app


def _math12_five_question_exam() -> dict[str, Any]:
    """Bộ đề 5 câu Toán 12: Oxyz, hình không gian, xác suất Bayes, thiếu giả thiết & 2 đáp án."""
    return {
        "id": "exam-math12-be10",
        "title": "Kiểm thử Toán 12 — Hình học Oxyz & Xác suất khó",
        "subject": "Toán",
        "grade": "12",
        "minutes": 45,
        "targetPoints": 10.0,
        "questions": [
            {
                "id": "m12-q1-oxyz-sphere-a",
                "v": 1,
                "type": "mcq",
                "level": 2,
                "points": 2.0,
                "topic": "Phương pháp tọa độ trong không gian Oxyz",
                "stem": (
                    "Trong không gian $Oxyz$, cho mặt cầu $(S): (x - 1)^2 + (y + 2)^2 "
                    "+ (z - 3)^2 = 16$. Tính bán kính của mặt cầu $(S)$."
                ),
                "options": ["$2$", "$4$", "$8$", "$16$"],
                "answer": 1,
                "answerKnown": True,
                "explanation": "Bán kính mặt cầu là $R = \\sqrt{16} = 4$.",
            },
            {
                "id": "m12-q2-oxyz-sphere-clone",
                "v": 1,
                "type": "mcq",
                "level": 2,
                "points": 2.0,
                "topic": "Phương pháp tọa độ trong không gian Oxyz",
                "stem": (
                    "Trong không gian $Oxyz$, cho mặt cầu $(T): (x + 4)^2 + (y - 5)^2 "
                    "+ (z + 6)^2 = 25$. Tính bán kính của mặt cầu $(T)$."
                ),
                "options": ["$3$", "$5$", "$10$", "$25$"],
                "answer": 1,
                "answerKnown": True,
                "explanation": "Bán kính mặt cầu là $R = \\sqrt{25} = 5$.",
            },
            {
                "id": "m12-q3-bayes-two-valid-options",
                "v": 1,
                "type": "mcq",
                "level": 3,
                "points": 2.0,
                "topic": "Xác suất có điều kiện và công thức Bayes",
                "stem": (
                    "Một xưởng có hai dây chuyền $A$ và $B$ sản xuất lần lượt $60\\%$ và $40\\%$ "
                    "sản phẩm; tỉ lệ chính phẩm tương ứng là $0,9$ và $0,8$. Chọn ngẫu nhiên một "
                    "sản phẩm thì được chính phẩm. Tính xác suất để sản phẩm đó do dây chuyền $A$ "
                    "sản xuất (xét thêm trường hợp 2 phương án tương đương giá trị)."
                ),
                "options": [r"$\frac{27}{43}$", "$0,5$", r"$\frac{1}{2}$", r"$\frac{16}{43}$"],
                "answer": 0,
                "answerKnown": True,
                "explanation": (
                    "Theo Bayes: $P(A|C) = \\frac{0,6 \\cdot 0,9}{0,6 \\cdot 0,9 + 0,4 \\cdot 0,8}"
                    " = \\frac{27}{43}$. (B và C cố ý bằng nhau 0,5 = 1/2 để kiểm tra.)"
                ),
            },
            {
                "id": "m12-q4-spatial-missing-premise",
                "v": 1,
                "type": "short",
                "level": 3,
                "points": 2.0,
                "topic": "Hình học không gian",
                "stem": (
                    "Tính thể tích khối chóp $S.ABCD$ có đáy là hình vuông và cạnh bên vuông góc "
                    "với mặt phẳng đáy."
                ),
                "answerText": "8",
                "answerKnown": True,
                "explanation": (
                    "Thiếu độ dài cạnh đáy và chiều cao SA nên không xác định được số đo."
                ),
            },
            {
                "id": "m12-q5-oxyz-different-type",
                "v": 1,
                "type": "essay",
                "level": 3,
                "points": 2.0,
                "topic": "Phương pháp tọa độ trong không gian Oxyz",
                "stem": (
                    "Trong không gian $Oxyz$, cho mặt phẳng $(P): 2x - y + 2z - 9 = 0$ và điểm "
                    "$M(1; -2; 3)$. Tính khoảng cách từ điểm $M$ đến mặt phẳng $(P)$ và viết "
                    "phương trình mặt cầu tâm $M$ tiếp xúc với $(P)$."
                ),
                "explanation": (
                    "Khoảng cách $d(M,(P)) = \\frac{|2 + 2 + 6 - 9|}{3} = \\frac{1}{3}$."
                ),
                "rubric": [
                    {"text": "Tính đúng khoảng cách $d(M,(P)) = 1/3$", "points": 1.0},
                    {
                        "text": "Viết đúng phương trình mặt cầu tâm $M$ bán kính $1/3$",
                        "points": 1.0,
                    },
                ],
            },
        ],
    }


def test_be10_detects_exact_near_duplicate_template_clone_and_distinguishes_type():
    """Phát hiện đủ exact, near_duplicate, template_clone và không báo oan ca khác dạng."""
    exam = {
        "title": "Kiểm thử phân loại trùng lặp BE10",
        "minutes": 45,
        "targetPoints": 10.0,
        "questions": [
            {
                "id": "q-exact-1",
                "type": "mcq",
                "level": 0,
                "points": 2.0,
                "stem": "Tìm đạo hàm của hàm số $y = x^3 - 3x + 1$ trên tập số thực.",
                "options": ["$3x^2 - 3$", "$3x^2 + 3$", "$x^2 - 3$", "$3x - 3$"],
                "answer": 0,
                "explanation": "Áp dụng công thức đạo hàm đa thức.",
            },
            {
                "id": "q-exact-2",
                "type": "mcq",
                "level": 0,
                "points": 2.0,
                "stem": "Tìm đạo hàm của hàm số $y = x^3 - 3x + 1$ trên tập số thực!",
                "options": ["$3x^2 - 3$", "$3x^2 + 3$", "$x^2 - 3$", "$3x - 3$"],
                "answer": 0,
                "explanation": "Áp dụng công thức đạo hàm đa thức.",
            },
            {
                "id": "q-near-1",
                "type": "mcq",
                "level": 1,
                "points": 2.0,
                "stem": (
                    "Xác định đạo hàm của hàm số $y = x^3 - 3x + 1$ trên tập số thực và nêu hệ số."
                ),
                "options": ["$3x^2 - 3$", "$3x^2$", "$-3$", "$1$"],
                "answer": 0,
                "explanation": "Tương đồng từ vựng cao với q-exact-1.",
            },
            {
                "id": "q-clone-1",
                "type": "mcq",
                "level": 1,
                "points": 2.0,
                "stem": "Giải phương trình bậc hai $2x^2 - 5x + 3 = 0$ trong tập số thực.",
                "options": ["$1; 1,5$", "$-1; 1,5$", "$2; 3$", "$0; 3$"],
                "answer": 0,
                "explanation": "Delta bằng 1.",
            },
            {
                "id": "q-clone-2",
                "type": "mcq",
                "level": 1,
                "points": 2.0,
                "stem": "Giải phương trình bậc hai $4t^2 - 9t + 5 = 0$ trong tập số thực.",
                "options": ["$1; 1,25$", "$-1; 1,25$", "$4; 5$", "$0; 5$"],
                "answer": 0,
                "explanation": "Delta bằng 1.",
            },
            # Ca giống từ vựng nhưng khác dạng câu (essay vs mcq) và khác yêu cầu tính
            {
                "id": "q-diff-type",
                "type": "essay",
                "level": 2,
                "points": 0.0,
                "stem": (
                    "Biện luận theo tham số $m$ số nghiệm phương trình bậc hai "
                    "$2x^2 - 5x + m = 0$ trong tập số thực."
                ),
                "explanation": "Xét dấu biệt thức $\\Delta = 25 - 8m$.",
                "rubric": [{"text": "Xét đủ 3 trường hợp của $\\Delta$", "points": 1.0}],
            },
        ],
    }

    report = analyze_exam(exam)
    pairs = {(d["q1Id"], d["q2Id"]): d for d in report["duplicates"]}

    # 1) exact
    assert ("q-exact-1", "q-exact-2") in pairs
    assert pairs[("q-exact-1", "q-exact-2")]["matchType"] == "exact"
    assert pairs[("q-exact-1", "q-exact-2")]["similarity"] == 1.0

    # 2) near_duplicate
    assert ("q-exact-1", "q-near-1") in pairs
    assert pairs[("q-exact-1", "q-near-1")]["matchType"] == "near_duplicate"
    assert pairs[("q-exact-1", "q-near-1")]["similarity"] >= 0.65

    # 3) template_clone (đổi số & đổi biến x -> t)
    assert ("q-clone-1", "q-clone-2") in pairs
    assert pairs[("q-clone-1", "q-clone-2")]["matchType"] == "template_clone"
    assert pairs[("q-clone-1", "q-clone-2")]["similarity"] >= 0.82

    # 4) Không báo oan cặp khác dạng (q-clone-1 mcq vs q-diff-type essay)
    assert ("q-clone-1", "q-diff-type") not in pairs
    assert ("q-clone-2", "q-diff-type") not in pairs


def test_be10_math12_five_question_suite_hard_geometry_bayes_missing_premise_and_multi_answer(
    tmp_path,
):
    """Chạy bộ 5 câu Toán 12 (Oxyz, hình không gian, Bayes, thiếu giả thiết, 2 đáp án hợp lý)."""
    exam = _math12_five_question_exam()

    t0 = time.perf_counter()
    report = analyze_exam(exam)
    elapsed_ms = (time.perf_counter() - t0) * 1000
    assert elapsed_ms < 25.0

    # 1) Bắt đúng cặp Oxyz đổi số cùng mẫu (q1 vs q2) là template_clone
    dup_by_ids = {(d["q1Id"], d["q2Id"]): d for d in report["duplicates"]}
    assert ("m12-q1-oxyz-sphere-a", "m12-q2-oxyz-sphere-clone") in dup_by_ids
    clone_entry = dup_by_ids[("m12-q1-oxyz-sphere-a", "m12-q2-oxyz-sphere-clone")]
    assert clone_entry["matchType"] == "template_clone"
    assert clone_entry["similarity"] >= 0.90

    # Không báo oan q1/q2 với q5 (cùng từ vựng Oxyz + mặt cầu nhưng khác dạng essay & khác bài toán)
    assert ("m12-q1-oxyz-sphere-a", "m12-q5-oxyz-different-type") not in dup_by_ids
    assert ("m12-q2-oxyz-sphere-clone", "m12-q5-oxyz-different-type") not in dup_by_ids

    # 2) Bắt lỗi 2 đáp án hợp lý trên câu Bayes (0,5 và \frac{1}{2})
    multi_issues = [i for i in report["issues"] if i["code"] == "multiple_valid_options"]
    assert len(multi_issues) == 1
    assert multi_issues[0]["questionId"] == "m12-q3-bayes-two-valid-options"
    assert multi_issues[0]["optionIndices"] == [1, 2]

    # 3) Bắt cảnh báo thiếu giả thiết trên câu hình học không gian (m12-q4)
    premise_issues = [i for i in report["issues"] if i["code"] == "missing_premise"]
    assert len(premise_issues) == 1
    assert premise_issues[0]["questionId"] == "m12-q4-spatial-missing-premise"

    # 4) Bắt thêm ca independentCheck báo >= 2 phương án đúng & ca tham chiếu hình vẽ bị mất
    extra_exam = {
        "title": "Kiểm bổ sung đối chiếu 2 đáp án và thiếu hình",
        "minutes": 15,
        "targetPoints": 2.0,
        "questions": [
            {
                "id": "q-ind-two-correct",
                "type": "mcq",
                "level": 2,
                "points": 1.0,
                "stem": "Cho $x^2 = 4$. Giá trị nào sau đây là nghiệm của phương trình?",
                "options": ["$2$", "$-2$", "$3$", "$5$"],
                "answer": 0,
                "explanation": "Cả 2 và -2 đều là nghiệm.",
                "independentCheck": {
                    "verdict": "mismatch",
                    "optionVerdicts": ["Đúng", "Đúng", "Sai", "Sai"],
                },
            },
            {
                "id": "q-missing-figure",
                "type": "mcq",
                "level": 1,
                "points": 1.0,
                "stem": "Quan sát đồ thị bên, hàm số nghịch biến trên khoảng nào?",
                "options": ["$(-1; 1)$", "$(1; 3)$", "$(-\\infty; -1)$", "$(3; +\\infty)$"],
                "answer": 0,
                "explanation": "Đọc từ đồ thị.",
            },
        ],
    }
    extra_report = analyze_exam(extra_exam)
    extra_codes = {(i["code"], i.get("questionId")) for i in extra_report["issues"]}
    assert ("multiple_valid_options", "q-ind-two-correct") in extra_codes
    assert ("missing_premise", "q-missing-figure") in extra_codes

    # 5) Hồi quy: câu hợp lệ có `tables` (mảng), `richDoc` chứa bảng/ảnh hoặc `exam.data`
    # tuyệt đối không bị báo oan `missing_premise`
    visual_ok_exam = {
        "title": "Kiểm không báo oan câu có bảng/ảnh hợp lệ",
        "minutes": 20,
        "targetPoints": 3.0,
        "questions": [
            {
                "id": "q-has-tables-array",
                "type": "mcq",
                "level": 1,
                "points": 1.0,
                "stem": "Dựa vào bảng số liệu trên, tìm trung vị của mẫu số liệu ghép nhóm.",
                "tables": [
                    {
                        "headers": ["Nhóm", "Tần số"],
                        "rows": [["[0; 10)", "4"], ["[10; 20)", "6"]],
                    }
                ],
                "options": ["$11$", "$12$", "$13$", "$14$"],
                "answer": 1,
                "explanation": "Tính từ bảng ghép nhóm.",
            },
            {
                "id": "q-has-richdoc-table",
                "type": "mcq",
                "level": 1,
                "points": 1.0,
                "stem": "Quan sát bảng bên và cho biết giá trị lớn nhất.",
                "richDoc": {
                    "type": "doc",
                    "content": [
                        {
                            "type": "table",
                            "content": [],
                        }
                    ],
                },
                "options": ["$1$", "$2$", "$3$", "$4$"],
                "answer": 2,
                "explanation": "Đọc từ bảng trong richDoc.",
            },
            {
                "id": "q-has-richdoc-image",
                "type": "mcq",
                "level": 1,
                "points": 1.0,
                "stem": "Quan sát đồ thị bên, hàm số đồng biến trên khoảng nào?",
                "richDoc": {
                    "type": "doc",
                    "content": [
                        {
                            "type": "image",
                            "attrs": {"src": "data:image/png;base64,iVBORw0KGgo="},
                        }
                    ],
                },
                "options": ["$(-1; 1)$", "$(1; 3)$", "$(-\\infty; -1)$", "$(3; +\\infty)$"],
                "answer": 0,
                "explanation": "Đọc từ ảnh đồ thị trong richDoc.",
            },
        ],
    }
    visual_ok_report = analyze_exam(visual_ok_exam)
    assert not any(i["code"] == "missing_premise" for i in visual_ok_report["issues"])

    # 6) Kiểm qua API POST /api/exams/analyze
    with TestClient(create_app(tmp_path), headers={"Origin": "http://testserver"}) as client:
        res = client.post("/api/exams/analyze", json={"exam": exam})
        assert res.status_code == 200, res.text
        api_data = res.json()
        assert any(d["matchType"] == "template_clone" for d in api_data["duplicates"])
        assert any(i["code"] == "multiple_valid_options" for i in api_data["issues"])
        assert any(i["code"] == "missing_premise" for i in api_data["issues"])


def test_be10_http_analyze_preserves_exam_data_quote_passages_docs_and_question_visuals(tmp_path):
    """POST /api/exams/analyze không làm rơi data/quote/passages/docs dẫn tới báo oan giả thiết."""
    exam_with_data = {
        "title": "Đề có bảng dữ kiện chung ở exam.data",
        "minutes": 30,
        "targetPoints": 2.0,
        "data": [{"label": "Lớp 10A", "value": 42}, {"label": "Lớp 10B", "value": 38}],
        "questions": [
            {
                "id": "q-data-linked",
                "type": "mcq",
                "level": 1,
                "points": 2.0,
                "stem": "Dựa vào bảng số liệu trên, lớp nào có sĩ số cao hơn?",
                "options": ["Lớp 10A", "Lớp 10B", "Bằng nhau", "Không xác định"],
                "answer": 0,
                "explanation": "42 > 38.",
            }
        ],
    }
    exam_with_passages = {
        "title": "Đề có ngữ liệu passages/quote/docs",
        "minutes": 30,
        "targetPoints": 4.0,
        "quote": {"text": "Đoạn ngữ liệu mở đầu về mùa thu Hà Nội."},
        "passages": [{"id": "p1", "text": "Ngữ liệu đọc hiểu số 1."}],
        "docs": [{"id": "d1", "text": "Tài liệu tham khảo đính kèm."}],
        "questions": [
            {
                "id": "q-passage-ref",
                "type": "mcq",
                "level": 1,
                "points": 2.0,
                "passageId": "p1",
                "stem": "Theo đoạn văn trên, tác giả nhắc đến mùa nào?",
                "options": ["Mùa xuân", "Mùa hạ", "Mùa thu", "Mùa đông"],
                "answer": 2,
                "explanation": "Trích trực tiếp từ ngữ liệu.",
            },
            {
                "id": "q-visual-rich",
                "type": "mcq",
                "level": 1,
                "points": 2.0,
                "stem": "Quan sát hình vẽ bên và chọn nhận định đúng.",
                "figures": [{"kind": "chart", "title": "Biểu đồ"}],
                "tables": [{"headers": ["A"], "rows": [["1"]]}],
                "richDoc": {"type": "doc", "content": [{"type": "image", "attrs": {"src": "x"}}]},
                "options": ["Đúng 1", "Sai 2", "Sai 3", "Sai 4"],
                "answer": 0,
                "explanation": "Đọc từ hình vẽ.",
            },
        ],
    }
    with TestClient(create_app(tmp_path), headers={"Origin": "http://testserver"}) as client:
        r_data = client.post("/api/exams/analyze", json={"exam": exam_with_data})
        assert r_data.status_code == 200, r_data.text
        assert not any(i["code"] == "missing_premise" for i in r_data.json()["issues"])

        r_pass = client.post("/api/exams/analyze", json={"exam": exam_with_passages})
        assert r_pass.status_code == 200, r_pass.text
        assert not any(i["code"] == "missing_premise" for i in r_pass.json()["issues"])


def test_scientific_case_and_word_boundaries_are_meaningful_on_the_pc_api(tmp_path):
    questions = [
        {"id": "hoa", "options": ["Co", "CO", "Cu", "C"]},
        {"id": "ly", "options": ["1 mW", "1 MW", "1 W", "1 kW"]},
        {"id": "anh", "options": ["a part", "apart", "part", "parts"]},
        {"id": "toan", "options": ["$x$", "$X$", "$y$", "$z$"]},
        {"id": "trung", "options": ["Cà phê", " Ca\u0300  phê ", "Cacao", "Trà"]},
        {"id": "phan-so", "options": ["$0{,}5$", "50%", "1", "2"]},
    ]
    with TestClient(create_app(tmp_path), headers={"Origin": "http://testserver"}) as client:
        response = client.post("/api/exams/analyze", json={"exam": {"questions": questions}})
        preflight = client.post(
            "/api/exports/preflight",
            json={"exam": {"questions": [dict(q, type="mcq", answer=0) for q in questions]}},
        )
    response.raise_for_status()
    flagged = {
        issue["questionId"]
        for issue in response.json()["issues"]
        if issue["code"] == "multiple_valid_options"
    }
    assert flagged == {"trung", "phan-so"}
    preflight.raise_for_status()
    warnings = preflight.json()["warnings"]
    assert {w["questionId"] for w in warnings if w["code"] == "duplicate_options"} == {"trung"}
