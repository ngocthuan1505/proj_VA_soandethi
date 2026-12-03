"""Kiểm thử FINAL02: kiểm toán sư phạm, độ phủ nguồn, preflight 0 dev jargon & Moodle BE11."""

from __future__ import annotations

import inspect
import xml.etree.ElementTree as ET
from copy import deepcopy
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from mach_backend.exam_analytics import _detect_multiple_valid_options, analyze_exam
from mach_backend.export_preflight import _OCR_REASON_LABELS, audit_export_preflight
from mach_backend.local_workspace import create_app
from mach_backend.moodle_export import (
    _extract_short_variants,
    _render_tags_xml,
    export_exam_moodle_xml,
)

ORIGIN = {"Origin": "http://testserver"}
ALLOWED_ACTION_TARGETS = {"answer", "stem", "options", "explanation", "rubric", "source"}
BANNED_DEV_JARGON = (
    "(needsOCR)",
    "ocrNeedsReview",
    "needsReview",
    "(\\ufffd)",
    "<figure>",
    "<svg>",
    "đối tượng JSON",
)


def _assert_question_issue_fields(issue: dict[str, Any]) -> None:
    assert str(issue.get("questionId") or "").strip(), f"Thiếu questionId: {issue}"
    assert type(issue.get("questionNumber")) is int and issue["questionNumber"] >= 1, issue
    assert type(issue.get("questionIndex")) is int and issue["questionIndex"] >= 0, issue
    assert issue["questionNumber"] == issue["questionIndex"] + 1, issue
    assert str(issue.get("suggestion") or "").strip(), f"Thiếu suggestion: {issue}"


def test_exam_analytics_matrix_balance_two_track_and_cognitive_imbalance() -> None:
    # 1. Ma trận 2 hướng tự chọn (choiceGroup) khớp hoàn toàn -> balanced=True
    matched_two_track = {
        "title": "Đề Tin học 12 hai hướng",
        "subject": "Tin học",
        "minutes": 45,
        "targetPoints": 10.0,
        "matrix": [
            {
                "topic": "Mạng máy tính (2.00đ)",
                "type": "mcq",
                "targets": [1, 1, 0, 0],
                "pointsByLevel": [1.0, 1.0, None, None],
            },
            {
                "topic": "KHMT · Python",
                "type": "mcq",
                "choiceGroup": "KHMT",
                "targets": [0, 1, 1, 0],
                "points": 4.0,
            },
            {
                "topic": "THUD · SQL",
                "type": "short",
                "choiceGroup": "THUD",
                "targets": [0, 2, 0, 0],
                "points": 4.0,
            },
        ],
        "questions": [
            {
                "id": "q-c1",
                "v": 1,
                "type": "mcq",
                "topic": "Mạng máy tính",
                "level": 0,
                "points": 1.0,
                "stem": "Giao thức nào dùng để truyền trang web siêu văn bản?",
                "options": ["HTTP", "FTP", "SMTP", "POP3"],
                "answer": 0,
                "explanation": "HTTP truyền tải trang web.",
                "approval": {"status": "approved", "version": 1},
            },
            {
                "id": "q-c2",
                "v": 1,
                "type": "mcq",
                "topic": "Mạng máy tính",
                "level": 1,
                "points": 1.0,
                "stem": "Vì sao cần địa chỉ IP trong mạng cục bộ?",
                "options": ["Định danh thiết bị", "Tăng tốc CPU", "Thay RAM", "Tắt tường lửa"],
                "answer": 0,
                "explanation": "IP định danh thiết bị khi định tuyến gói tin.",
                "approval": {"status": "approved", "version": 1},
            },
            {
                "id": "q-kh1",
                "v": 1,
                "type": "mcq",
                "topic": "KHMT · Python",
                "choiceGroup": "KHMT",
                "level": 1,
                "points": 4.0,
                "stem": "Kiểu dữ liệu danh sách trong Python có đặc điểm nào?",
                "options": [
                    "Thay đổi được phần tử",
                    "Bất biến",
                    "Chỉ chứa số",
                    "Không cắt lát được",
                ],
                "answer": 0,
                "explanation": "List là kiểu tuần tự có thể thay đổi.",
                "approval": {"status": "approved", "version": 1},
            },
            {
                "id": "q-kh2",
                "v": 1,
                "type": "mcq",
                "topic": "KHMT · Python",
                "choiceGroup": "KHMT",
                "level": 2,
                "points": 4.0,
                "stem": "Phân tích lỗi thực tế khi đọc tệp CSV thiếu cột và đề xuất xử lí.",
                "options": ["Kiểm tra độ dài dòng", "Bỏ qua lỗi cú pháp", "Xóa tệp", "Tắt đọc tệp"],
                "answer": 0,
                "explanation": "Kiểm tra số cột trước khi truy cập chỉ mục.",
                "approval": {"status": "approved", "version": 1},
            },
            # Nhánh phụ THUD chỉ có 1 câu 4đ (nhỏ hơn nhánh KHMT 8đ) -> không cộng đè
            {
                "id": "q-th1",
                "v": 1,
                "type": "short",
                "topic": "THUD · SQL",
                "choiceGroup": "THUD",
                "level": 1,
                "points": 4.0,
                "stem": "Viết từ khóa lọc bản ghi trong câu lệnh SQL.",
                "answerText": "WHERE",
                "explanation": "Mệnh đề WHERE lọc bản ghi.",
                "approval": {"status": "approved", "version": 1},
            },
        ],
    }
    rep_ok = analyze_exam(matched_two_track)
    mb_ok = rep_ok["matrixBalance"]
    assert mb_ok["hasMatrix"] is True
    assert mb_ok["balanced"] is True
    assert mb_ok["activeChoiceGroup"] == "KHMT"
    assert mb_ok["effectiveQuestions"] == 4
    assert mb_ok["targetTotalQuestions"] == 4
    assert mb_ok["effectivePoints"] == 10.0
    assert mb_ok["targetTotalPoints"] == 10.0
    assert [row["actualCount"] for row in mb_ok["levels"]] == [1, 2, 1, 0]
    assert [row["targetCount"] for row in mb_ok["levels"]] == [1, 2, 1, 0]
    assert not any(i["code"] == "matrix_level_mismatch" for i in rep_ok["issues"])

    # 2. Lệch mức nhận thức so với ma trận -> phát matrix_level_mismatch (severity: warn)
    mismatched = deepcopy(matched_two_track)
    mismatched["questions"][1]["level"] = 0  # Đẩy câu 2 từ Thông hiểu (1) về Nhận biết (0)
    rep_bad = analyze_exam(mismatched)
    mb_bad = rep_bad["matrixBalance"]
    assert mb_bad["balanced"] is False
    assert len(mb_bad["mismatchedLevels"]) == 2
    mm_issues = [i for i in rep_bad["issues"] if i["code"] == "matrix_level_mismatch"]
    assert len(mm_issues) == 1
    assert mm_issues[0]["severity"] == "warn"
    assert "Nhận biết" in mm_issues[0]["message"]
    assert "Thông hiểu" in mm_issues[0]["message"]

    # 3. Chưa có ma trận nhưng >= 5 câu dồn 100% vào 1 mức độ -> phát cognitive_imbalance
    monotone_exam = {
        "title": "Đề chưa có ma trận dồn 1 mức",
        "subject": "Toán",
        "minutes": 15,
        "targetPoints": 5.0,
        "questions": [
            {
                "id": f"mono-{i}",
                "v": 1,
                "type": "mcq",
                "level": 0,
                "points": 1.0,
                "stem": f"Xác định hệ số góc của đường thẳng $y = {i + 2}x + 1$.",
                "options": [f"{i + 2}", "1", "0", "-1"],
                "answer": 0,
                "explanation": f"Hệ số góc là {i + 2}.",
                "approval": {"status": "approved", "version": 1},
            }
            for i in range(5)
        ],
    }
    rep_mono = analyze_exam(monotone_exam)
    assert rep_mono["matrixBalance"]["hasMatrix"] is False
    assert rep_mono["matrixBalance"]["balanced"] is False
    imb = [i for i in rep_mono["issues"] if i["code"] == "cognitive_imbalance"]
    assert len(imb) == 1
    assert imb[0]["severity"] in {"info", "warn"}
    assert "Nhận biết" in imb[0]["message"]


def test_exam_analytics_cognitive_verb_mismatch_and_source_coverage(tmp_path: Path) -> None:
    # Kiểm giữ nguyên chữ ký _detect_multiple_valid_options cho gói liên kết be-final-core
    sig = inspect.signature(_detect_multiple_valid_options)
    assert list(sig.parameters) == ["question", "qtype"]

    exam = {
        "title": "Đề kiểm tra độ phủ nguồn & động từ nhận thức",
        "subject": "Khoa học tự nhiên",
        "minutes": 20,
        "targetPoints": 4.0,
        "strictTeacherOnly": True,
        "docs": [
            {
                "id": "doc-khtn",
                "name": "Chuyen_de_KHTN_9.pdf",
                "pages": [{"number": 1, "text": "Ngưng tụ"}],
            }
        ],
        "questions": [
            {
                # Câu 1: gắn mức 0 (Nhận biết) nhưng stem + solutionSteps là Vận dụng ->
                # cognitive_verb_mismatch (info); vừa có source vừa có evidence trỏ doc-khtn
                "id": "q-cog-under",
                "type": "essay",
                "level": 0,
                "points": 2.0,
                "stem": (
                    "Giải thích hiện tượng kính xe ô tô bị mờ khi trời mưa và đề xuất "
                    "2 biện pháp khắc phục dựa trên hiện tượng ngưng tụ và đối lưu nhiệt."
                ),
                "solutionSteps": [
                    "Phân tích chênh lệch nhiệt độ giữa hơi nước và mặt kính.",
                    "Giải thích quá trình ngưng tụ hơi nước tạo giọt nhỏ.",
                    "Đề xuất 2 biện pháp điều chỉnh luồng gió và sấy kính.",
                ],
                "rubric": [
                    {"text": "Giải thích cơ chế ngưng tụ", "points": 1.0},
                    {"text": "Đề xuất 2 biện pháp hợp lí", "points": 1.0},
                ],
                "source": {"docId": "doc-khtn", "page": 1},
                "evidence": [{"sourceId": "doc-khtn", "quote": "Ngưng tụ trên mặt kính lạnh"}],
            },
            {
                # Câu 2: dùng sourceCitation hợp lệ, không lệch mức
                "id": "q-cited-alt",
                "type": "short",
                "level": 0,
                "points": 1.0,
                "stem": "Giải thích ký hiệu đơn vị N là đơn vị đo đại lượng nào?",
                "answerText": "Lực",
                "explanation": "N (Newton) là đơn vị đo lực.",
                "sourceCitation": {"docId": "doc-sgk", "docName": "SGK KHTN 9", "page": 12},
            },
            {
                # Câu 3: thiếu trích dẫn (chỉ ghi nhập tay) -> bị chặn error khi strictTeacherOnly
                "id": "q-uncited",
                "type": "short",
                "level": 0,
                "points": 1.0,
                "stem": "Kể tên dụng cụ đo cường độ dòng điện.",
                "answerText": "Ampe kế",
                "explanation": "Dùng ampe kế để đo cường độ dòng điện.",
                "source": {"docId": None, "location": "Bản nhập tay"},
            },
        ],
    }

    rep = analyze_exam(exam)
    cov = rep["sourceCoverage"]
    assert cov["totalQuestions"] == 3
    assert cov["citedQuestions"] == 2
    assert cov["uncitedQuestions"] == 1
    assert cov["coveragePercent"] == 66.7
    by_source = {entry["sourceId"]: entry for entry in cov["bySource"]}
    assert by_source["doc-khtn"]["label"] == "Chuyen_de_KHTN_9.pdf"
    assert by_source["doc-khtn"]["count"] == 1
    assert by_source["doc-sgk"]["label"] == "SGK KHTN 9"
    assert by_source["doc-sgk"]["count"] == 1

    # strictTeacherOnly=True -> missing_source_citation là error
    src_errs = [i for i in rep["issues"] if i["code"] == "missing_source_citation"]
    assert len(src_errs) == 1
    assert src_errs[0]["severity"] == "error"
    assert src_errs[0]["questionId"] == "q-uncited"
    _assert_question_issue_fields(src_errs[0])

    # cognitive_verb_mismatch có severity info và không trừ oan khi điểm chỉ do info
    cog_infos = [i for i in rep["issues"] if i["code"] == "cognitive_verb_mismatch"]
    assert len(cog_infos) == 1
    assert cog_infos[0]["severity"] == "info"
    assert cog_infos[0]["questionId"] == "q-cog-under"
    assert cog_infos[0]["declaredLevel"] == 0
    assert cog_infos[0]["suggestedLevel"] == 2
    assert "Giải thích" in cog_infos[0]["message"]
    _assert_question_issue_fields(cog_infos[0])

    # Tắt strictTeacherOnly nhưng còn docs -> missing_source_citation về info, giữ readinessScore
    soft_exam = deepcopy(exam)
    soft_exam["strictTeacherOnly"] = False
    soft_exam["questions"] = [soft_exam["questions"][1], soft_exam["questions"][2]]
    soft_exam["targetPoints"] = 2.0
    soft_exam["minutes"] = 4
    rep_soft = analyze_exam(soft_exam)
    soft_src = [i for i in rep_soft["issues"] if i["code"] == "missing_source_citation"]
    assert len(soft_src) == 1
    assert soft_src[0]["severity"] == "info"
    assert rep_soft["readinessScore"] == 100

    # Qua HTTP POST /api/exams/analyze vẫn giữ nguyên strictTeacherOnly
    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        res = client.post("/api/exams/analyze", json={"exam": exam})
        assert res.status_code == 200, res.text
        data = res.json()
        assert data["sourceCoverage"]["uncitedQuestions"] == 1
        assert any(
            i["code"] == "missing_source_citation" and i["severity"] == "error"
            for i in data["issues"]
        )


def test_exam_analytics_all_question_issues_have_complete_jump_metadata() -> None:
    problem_exam = {
        "title": "Đề gom đủ mọi lỗi cấp câu",
        "subject": "Toán",
        "minutes": 45,
        "targetPoints": 4.0,
        "docs": [{"id": "d1", "name": "De_cuong.pdf"}],
        "questions": [
            {
                "id": "q-empty-sel",
                "type": "mcq",
                "level": 0,
                "points": 1.0,
                "stem": "Tính $1 + 1$.",
                "options": ["2", "   ", "3", "4"],
                "answer": 1,
                "explanation": "",
            },
            {
                "id": "q-dup-opts",
                "type": "mcq",
                "level": 0,
                "points": 1.0,
                "stem": r"Tính giá trị $\frac{1{2}$.",
                "options": ["$0{,}5$", "50%", "1", "2"],
                "answer": 0,
                "explanation": "Nửa đơn vị.",
            },
            {
                "id": "q-premise-dup-1",
                "type": "short",
                "level": 0,
                "points": 1.0,
                "stem": (
                    "Quan sát đồ thị bên rồi tính thể tích khối chóp S.ABCD có đáy là hình vuông."
                ),
                "answerText": "",
                "explanation": "",
            },
            {
                "id": "q-premise-dup-2",
                "type": "short",
                "level": 0,
                "points": 1.0,
                "stem": (
                    "Quan sát đồ thị bên rồi tính thể tích khối chóp S.ABCD có đáy là hình vuông."
                ),
                "answerText": "8",
                "explanation": "8.",
            },
        ],
    }
    rep = analyze_exam(problem_exam)
    question_level_codes = {
        "empty_selected_option",
        "missing_answer",
        "incomplete_options",
        "missing_rubric",
        "missing_explanation",
        "math_syntax_error",
        "multiple_valid_options",
        "missing_premise",
        "missing_source_citation",
        "cognitive_verb_mismatch",
        "duplicate_question",
    }
    seen_codes: set[str] = set()
    for issue in rep["issues"]:
        if issue["code"] in question_level_codes:
            seen_codes.add(issue["code"])
            _assert_question_issue_fields(issue)
    assert {
        "empty_selected_option",
        "incomplete_options",
        "missing_explanation",
        "math_syntax_error",
        "multiple_valid_options",
        "missing_premise",
        "missing_source_citation",
        "duplicate_question",
    }.issubset(seen_codes)


def test_export_preflight_zero_dev_jargon_jump_metadata_and_be10_sync(tmp_path: Path) -> None:
    # 1. Không còn bất kỳ nhãn kỹ thuật nào trong _OCR_REASON_LABELS
    for code, label in _OCR_REASON_LABELS.items():
        for banned in BANNED_DEV_JARGON:
            assert banned not in label, f"{code} còn thuật ngữ dev '{banned}': {label}"

    # 2. Quét tài liệu OCR + lỗi cấp câu đủ dạng + phương án tương đương số học BE10
    exam = {
        "title": "Đề kiểm tra Preflight 150%",
        "subject": "Toán",
        "minutes": 45,
        "docs": [
            {
                "id": "doc-ocr",
                "name": "De_scan_toan.pdf",
                "needsReview": True,
                "pages": [
                    {
                        "number": 1,
                        "text": (
                            "Nội dung [không rõ] có ký tự \ufffd cùng <figure><svg> "
                            r"và công thức $\frac{1}{2$."
                        ),
                        "needsOCR": True,
                        "needsReview": True,
                        "uncertain": ["[không rõ]"],
                    }
                ],
            }
        ],
        "questions": [
            {
                # Câu 1: liên kết OCR + thiếu duyệt + đáp án tương đương số 0,5 ≡ 50% (BE10)
                "id": "pf-q1",
                "v": 1,
                "type": "mcq",
                "points": 1.0,
                "stem": "Giá trị nào bằng một nửa đơn vị?",
                "options": ["$0{,}5$", "50%", "1", "2"],
                "answer": 0,
                "ocrNeedsReview": True,
                "needsReview": True,
                "source": {"docId": "doc-ocr", "page": 1},
            },
            {
                # Câu 2: phân biệt hoa/thường đúng BE10 (Co vs CO) -> không báo trùng oan
                "id": "pf-q2",
                "v": 1,
                "type": "mcq",
                "points": 1.0,
                "stem": "Chọn kí hiệu hóa học của nguyên tố Coban.",
                "options": ["Co", "CO", "Cu", "C"],
                "answer": 0,
                "approval": {"version": 1, "status": "approved"},
            },
            {
                # Câu 3: trùng text thường -> vẫn báo duplicate_options theo hợp đồng cũ
                "id": "pf-q3",
                "v": 1,
                "type": "mcq",
                "points": 1.0,
                "stem": "Đồ uống nào làm từ hạt cà phê?",
                "options": ["Cà phê", " Ca\u0300  phê ", "Trà", "Nước lọc"],
                "answer": 0,
                "approval": {"version": 1, "status": "approved"},
            },
            {
                # Câu 4: trống đề bài + thiếu đáp án + lỗi công thức trong giải thích
                "id": "pf-q4",
                "v": 1,
                "type": "short",
                "points": 1.0,
                "stem": "",
                "answerText": "",
                "explanation": r"Biểu thức $\sqrt{x$",
                "approval": {"version": 1, "status": "approved"},
            },
            {
                # Câu 5: tự luận thiếu barem + lệch giải độc lập
                "id": "pf-q5",
                "v": 1,
                "type": "essay",
                "points": 2.0,
                "stem": "Giải phương trình $x + 2 = 5$.",
                "rubric": [],
                "independentCheck": {"verdict": "inconclusive", "matched": None, "uncertain": True},
                "approval": {"version": 1, "status": "approved"},
            },
        ],
    }

    report = audit_export_preflight(
        exam,
        editor_pages=[{"page": 1, "questionIds": ["pf-q1", "pf-q2", "pf-q3", "pf-q4"]}],
    )

    # Kiểm tra 0 thuật ngữ dev trên toàn bộ thông báo trả cho người dùng
    all_messages = [
        *[item["message"] for item in report["ocrReviewItems"]],
        *[item["message"] for item in report["blockingIssues"]],
        *[item["message"] for item in report["warnings"]],
    ]
    for msg in all_messages:
        for banned in BANNED_DEV_JARGON:
            assert banned not in msg, f"Còn thuật ngữ dev '{banned}' trong thông báo: {msg}"

    # Đồng bộ BE10: pf-q1 (0,5 vs 50%) -> multiple_valid_options;
    # pf-q2 sạch; pf-q3 duplicate_options
    warn_by_code = {(w.get("questionId"), w["code"]): w for w in report["warnings"]}
    assert ("pf-q1", "multiple_valid_options") in warn_by_code
    assert warn_by_code[("pf-q1", "multiple_valid_options")]["optionIndices"] == [0, 1]
    assert warn_by_code[("pf-q1", "multiple_valid_options")]["actionTarget"] == "options"
    assert ("pf-q2", "multiple_valid_options") not in warn_by_code
    assert ("pf-q2", "duplicate_options") not in warn_by_code
    assert ("pf-q3", "duplicate_options") in warn_by_code
    assert ("pf-q1", "duplicate_options") not in warn_by_code  # Giữ hợp đồng test BE10 cũ!

    # Mọi issue cấp câu trong blockingIssues/warnings đều đủ chỉ mục + actionTarget + suggestion
    for bucket in (report["blockingIssues"], report["warnings"]):
        for issue in bucket:
            if issue.get("questionId") is not None or issue.get("ordinal") is not None:
                _assert_question_issue_fields(issue)
                assert issue.get("actionTarget") in ALLOWED_ACTION_TARGETS, issue

    by_block = {(b.get("questionId"), b["code"]): b for b in report["blockingIssues"]}
    assert by_block[("pf-q4", "empty_stem")]["actionTarget"] == "stem"
    assert by_block[("pf-q4", "missing_answer")]["actionTarget"] == "answer"
    assert by_block[("pf-q4", "invalid_math")]["actionTarget"] == "explanation"
    assert by_block[("pf-q5", "missing_rubric")]["actionTarget"] == "rubric"

    # Kiểm tra thông báo lỗi validator của POST /api/exports/preflight cũng sạch jargon dev
    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        bad_q = client.post(
            "/api/exports/preflight",
            json={"exam": {"questions": ["khong-phai-dict"]}},
        )
        assert bad_q.status_code == 422
        assert "đối tượng JSON" not in bad_q.text
        assert "exam.questions" not in bad_q.text

        bad_bool = client.post(
            "/api/exports/preflight",
            json={"exam": {"questions": []}, "editorPages": [{"page": True, "questionIds": []}]},
        )
        assert bad_bool.status_code == 422
        assert "đối tượng JSON" not in bad_bool.text


def test_moodle_export_level_tags_dollar_unwrap_and_bidirectional_decimals(tmp_path: Path) -> None:
    # 1. _render_tags_xml chuyển mức số 0..3 / "0".."3" sang nhãn tiếng Việt
    assert "Nhận biết" in _render_tags_xml({"topic": "Đại số", "level": 0})
    assert "Thông hiểu" in _render_tags_xml({"topic": "Đại số", "level": "1"})
    assert "Vận dụng" in _render_tags_xml({"topic": "Đại số", "level": 2})
    assert "Vận dụng cao" in _render_tags_xml({"topic": "Đại số", "level": "3"})
    assert "Nhận biết" in _render_tags_xml({"level": "0"})
    assert "<tags>" not in _render_tags_xml({"level": True})

    # 2. _extract_short_variants bóc $...$ và sinh biến thể dấu thập phân hai chiều
    assert _extract_short_variants({"answerText": "$1,5$"}, 1) == ["1,5", "1.5"]
    assert _extract_short_variants({"answerText": "$1.5$"}, 1) == ["1.5", "1,5"]
    assert _extract_short_variants({"answerText": "$$-0{,}25$$"}, 1) == ["-0,25", "-0.25"]
    assert _extract_short_variants({"answerText": "1.5"}, 1) == ["1.5", "1,5"]
    assert _extract_short_variants({"answerText": "1,5"}, 1) == ["1,5", "1.5"]
    assert _extract_short_variants({"answerText": "$42$"}, 1) == ["42"]

    # 3. Không tạo thừa biến thể dấu thập phân cho tọa độ / ngày tháng / chuỗi nhiều dấu chấm
    assert _extract_short_variants({"answerText": "(1,5; 2)"}, 1) == ["(1,5; 2)"]
    assert _extract_short_variants({"answerText": "(1.5, 2.5)"}, 1) == ["(1.5, 2.5)"]
    assert _extract_short_variants({"answerText": "12.05.2026"}, 1) == ["12.05.2026"]
    assert _extract_short_variants({"answerText": "12/05/2026"}, 1) == ["12/05/2026"]

    # 4. Xuất Moodle XML hoàn chỉnh và qua API giữ khóa học sinh 403
    exam = {
        "title": "Đề kiểm tra Moodle BE11 tinh chỉnh",
        "subject": "Toán",
        "grade": "10",
        "questions": [
            {
                "id": "m-1",
                "type": "mcq",
                "topic": "Mệnh đề",
                "level": 0,
                "points": 1.0,
                "stem": "Câu 1 mức nhận biết số 0?",
                "options": ["A1", "B1", "C1", "D1"],
                "answer": 0,
                "answerKnown": True,
            },
            {
                "id": "m-2",
                "type": "short",
                "topic": "Phương trình",
                "level": "3",
                "points": 1.0,
                "stem": "Nghiệm của $2x - 3 = 0$:",
                "answerText": "$1.5$",
                "answerKnown": True,
            },
        ],
    }
    xml_out = export_exam_moodle_xml(exam, teacher=True, audience="teacher")
    root = ET.fromstring(xml_out)
    q_nodes = root.findall("question")
    assert [t.text for t in q_nodes[1].findall("tags/tag/text")] == ["Mệnh đề", "Nhận biết"]
    assert [t.text for t in q_nodes[2].findall("tags/tag/text")] == ["Phương trình", "Vận dụng cao"]
    assert [a.findtext("text") for a in q_nodes[2].findall("answer")] == ["1.5", "1,5"]

    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        denied = client.post("/api/export/moodle", json={"exam": exam, "teacher": False})
        assert denied.status_code == 403
        assert denied.json()["code"] == "teacher_only"
