"""Kiểm thử BE04: rubric nhận thức theo môn, câu cùng động từ khác mức và barem tự luận mở."""

from __future__ import annotations

from copy import deepcopy
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from mach_backend.ai_contract import AIError
from mach_backend.ai_questions import GeneratedQuestion, RubricStep
from mach_backend.cognitive_rubrics import (
    adjust_essay_rubric,
    assess_cognitive_level,
    evaluate_open_essay_response,
    format_cognitive_rubric_prompt,
    get_subject_cognitive_rubric,
    list_supported_subjects,
    validate_open_essay_rubric,
)
from mach_backend.local_workspace import create_app


def test_be04_subject_cognitive_rubrics_cover_core_subjects_and_3_4_scales() -> None:
    subjects_4 = list_supported_subjects(scale=4)
    keys = {item["subjectKey"] for item in subjects_4}
    assert {
        "toan",
        "ngu_van",
        "tieng_anh",
        "khtn",
        "vat_li",
        "hoa_hoc",
        "sinh_hoc",
        "lich_su",
        "dia_li",
        "tin_hoc",
    }.issubset(keys)

    for subj in subjects_4:
        assert subj["scale"] == 4
        assert len(subj["levels"]) == 4
        prev_min = 0
        for idx, lv in enumerate(subj["levels"]):
            assert lv["level"] == idx
            assert lv["learningOutcome"].strip()
            assert len(lv["reasoningOperations"]) >= 2
            assert lv["minReasoningSteps"] >= prev_min
            assert len(lv["boundaryExamples"]) >= 1
            prev_min = lv["minReasoningSteps"]

    # Tương thích thang 3 mức (CV 7991) và bí danh tiếng Việt có/không dấu
    math_3 = get_subject_cognitive_rubric("Toan hoc", scale=3)
    assert math_3["subjectKey"] == "toan"
    assert math_3["scale"] == 3
    assert [lv["name"] for lv in math_3["levels"]] == ["Nhận biết", "Thông hiểu", "Vận dụng"]
    assert math_3["levels"][2]["sourceLevels"] == [2, 3]

    phys = get_subject_cognitive_rubric("Vật lý")
    assert phys["subjectKey"] == "vat_li"
    geo = get_subject_cognitive_rubric("Địa lý")
    assert geo["subjectKey"] == "dia_li"
    prompt_block = format_cognitive_rubric_prompt("Khoa học tự nhiên", scale=4)
    assert "KHOA HỌC TỰ NHIÊN" in prompt_block
    assert "KHÔNG phân mức mù theo động từ" in prompt_block


def test_be04_same_verb_different_level_detects_mismatches_with_concrete_reasons() -> None:
    # 1. Cùng động từ "Giải thích": nhắc lại định nghĩa vs giải thích hiện tượng thực tiễn + đề xuất
    recall_explain = {
        "type": "short",
        "stem": "Giải thích nghĩa gốc của từ 'ẩn dụ' theo định nghĩa trong SGK.",
        "explanation": (
            "Ẩn dụ là gọi tên sự vật, hiện tượng này bằng tên sự vật khác có nét tương đồng."
        ),
        "level": 2,  # Gắn nhầm Vận dụng cho câu Nhận biết
    }
    res_over = assess_cognitive_level(recall_explain, subject="Ngữ văn")
    assert res_over["aligned"] is False
    assert res_over["code"] == "cognitive_level_mismatch"
    assert res_over["sharedVerb"] == "Giải thích"
    assert res_over["declaredLevel"] == 2
    assert res_over["suggestedLevel"] == 0
    assert "Giải thích" in res_over["reason"]
    assert "Nhận biết" in res_over["reason"]

    applied_explain = {
        "type": "essay",
        "stem": (
            "Giải thích hiện tượng kính xe ô tô bị mờ khi trời mưa và đề xuất "
            "2 biện pháp khắc phục dựa trên quy luật ngưng tụ và đối lưu nhiệt."
        ),
        "solutionSteps": [
            "Xác định chênh lệch nhiệt độ giữa hơi nước trong xe và mặt kính lạnh.",
            "Giải thích quá trình ngưng tụ hơi nước tạo lớp giọt nhỏ làm mờ kính.",
            "Đề xuất 2 biện pháp điều chỉnh luồng gió đối lưu và sấy kính.",
        ],
        "level": 0,  # Gắn nhầm Nhận biết cho câu Vận dụng
    }
    res_under = assess_cognitive_level(applied_explain, subject="Khoa học tự nhiên")
    assert res_under["aligned"] is False
    assert res_under["code"] == "cognitive_level_mismatch"
    assert res_under["sharedVerb"] == "Giải thích"
    assert res_under["declaredLevel"] == 0
    assert res_under["suggestedLevel"] == 2
    assert res_under["estimatedSteps"] >= 3
    assert "Giải thích" in res_under["reason"]
    assert "Vận dụng" in res_under["reason"]

    # Gắn đúng mức -> không cảnh báo
    assert (
        assess_cognitive_level({**recall_explain, "level": 0}, subject="Ngữ văn")["aligned"] is True
    )
    assert (
        assess_cognitive_level({**applied_explain, "level": 2}, subject="Khoa học tự nhiên")[
            "aligned"
        ]
        is True
    )

    # 2. Cùng động từ "Tính": 1 bước trực tiếp vs bài toán thực tế nhiều bước vs tối ưu tham số
    calc_simple = {
        "type": "short",
        "stem": "Tính $2 + 3$.",
        "explanation": "2 + 3 = 5.",
        "level": 2,
    }
    r_simple = assess_cognitive_level(calc_simple, subject="Toán")
    assert r_simple["aligned"] is False
    assert r_simple["sharedVerb"] == "Tính"
    assert r_simple["suggestedLevel"] == 0

    calc_real = {
        "type": "essay",
        "stem": (
            "Một cửa hàng gửi tiết kiệm 50 triệu đồng lãi suất kép 6%/năm. "
            "Tính tổng số tiền sau 3 năm và so sánh với phương án đầu tư thu 9 triệu "
            "để chọn phương án có lợi hơn."
        ),
        "level": 0,
    }
    r_real = assess_cognitive_level(calc_real, subject="Toán")
    assert r_real["aligned"] is False
    assert r_real["sharedVerb"] == "Tính"
    assert r_real["suggestedLevel"] == 2

    calc_vdc = {
        "type": "essay",
        "stem": (
            "Tìm tham số $m$ và tính giá trị nhỏ nhất của biểu thức $P$ với điều kiện "
            "ràng buộc nghiệm đúng với mọi $x > 0$."
        ),
        "level": 0,
    }
    r_vdc_4 = assess_cognitive_level(calc_vdc, subject="Toán", scale=4)
    assert r_vdc_4["aligned"] is False
    assert r_vdc_4["suggestedLevel"] == 3
    assert r_vdc_4["suggestedLevelName"] == "Vận dụng cao"
    # Tương thích thang 3 mức: VDC gom vào mức 2 (Vận dụng)
    r_vdc_3 = assess_cognitive_level({**calc_vdc, "level": 2}, subject="Toán", scale=3)
    assert r_vdc_3["aligned"] is True
    assert r_vdc_3["suggestedLevel"] == 2

    # 3. Cùng động từ "So sánh": so 2 số vs so sánh 2 văn bản ngoài SGK
    cmp_simple = {"type": "mcq", "stem": "So sánh $-5$ và $-2$.", "level": 2}
    r_cmp_s = assess_cognitive_level(cmp_simple, subject="Toán")
    assert r_cmp_s["aligned"] is False
    assert r_cmp_s["sharedVerb"] == "So sánh"
    assert r_cmp_s["suggestedLevel"] == 0

    cmp_open = {
        "type": "essay",
        "stem": (
            "So sánh hai văn bản ngoài SGK để làm rõ sự chuyển biến thái độ của tác giả "
            "và liên hệ với tình huống thực tiễn hiện nay."
        ),
        "level": 0,
    }
    r_cmp_o = assess_cognitive_level(cmp_open, subject="Ngữ văn")
    assert r_cmp_o["aligned"] is False
    assert r_cmp_o["sharedVerb"] == "So sánh"
    assert r_cmp_o["suggestedLevel"] == 2


def test_be04_open_essay_rubric_sum_alternative_reasoning_and_teacher_adjustment() -> None:
    # Hỗ trợ điểm thập phân 2 chữ số không sai số IEEE-754 (0.40 + 0.60 + 0.50 = 1.50)
    essay_q = {
        "id": str(uuid4()),
        "type": "essay",
        "points": 1.5,
        "stem": "Phân tích ý nghĩa nhân văn của đoạn trích và nêu quan điểm cá nhân.",
        "rubric": [
            {"text": "Nêu đúng chủ đề nhân văn của đoạn trích.", "points": 0.4},
            {"text": "Phân tích ít nhất hai chi tiết nghệ thuật tiêu biểu.", "points": 0.6},
            {"text": "Trình bày quan điểm cá nhân hợp lí, có dẫn chứng.", "points": 0.5},
        ],
        "acceptAlternativeReasoning": True,
    }
    val = validate_open_essay_rubric(essay_q)
    assert val["ok"] is True
    assert val["pointsMatched"] is True
    assert val["rubricTotalPoints"] == 1.5
    assert val["expectedPoints"] == 1.5
    assert val["acceptAlternativeReasoning"] is True
    assert val["editable"] is True

    # Lệch tổng điểm -> báo lỗi rõ ràng
    bad_q = {
        **essay_q,
        "rubric": [
            {"text": "Ý 1", "points": 0.5},
            {"text": "Ý 2", "points": 0.75},
        ],
    }
    bad_val = validate_open_essay_rubric(bad_q)
    assert bad_val["ok"] is False
    assert bad_val["issues"][0]["code"] == "rubric_points_sum_mismatch"
    assert bad_val["issues"][0]["rubricTotalPoints"] == 1.25
    assert bad_val["issues"][0]["expectedPoints"] == 1.5
    assert bad_val["issues"][0]["deltaPoints"] == -0.25

    # Chấm tự luận mở: chấp nhận cách lập luận khác có căn cứ + lô-gic
    alt_ok = evaluate_open_essay_response(
        essay_q,
        matched_item_indices=[],
        alternative_approach=True,
        has_valid_evidence=True,
        logically_valid=True,
        alternative_summary="Tiếp cận qua đối chiếu góc nhìn tâm lí nhân vật có dẫn chứng văn bản",
    )
    assert alt_ok["alternativeReasoningAccepted"] is True
    assert alt_ok["awardedPoints"] == 1.5

    # Cách lập luận khác nhưng thiếu dẫn chứng -> không cộng trọn điểm mù quáng
    alt_missing = evaluate_open_essay_response(
        essay_q,
        matched_item_indices=[0],
        alternative_approach=True,
        has_valid_evidence=False,
        logically_valid=True,
    )
    assert alt_missing["alternativeReasoningAccepted"] is False
    assert alt_missing["awardedPoints"] == 0.4
    assert "dẫn chứng" in alt_missing["feedback"]

    # Tắt chấp nhận lập luận khác -> phát cảnh báo
    rigid_val = validate_open_essay_rubric({**essay_q, "acceptAlternativeReasoning": False})
    assert rigid_val["ok"] is True
    assert any(w["code"] == "alternative_reasoning_disabled" for w in rigid_val["warnings"])

    # Giáo viên điều chỉnh nhiều lần liên tiếp không bị khóa cứng
    adjusted_1, check_1 = adjust_essay_rubric(
        essay_q,
        rubric_items=[
            {"text": "Nêu luận điểm chính xác", "points": 0.5, "criterion": "Nội dung"},
            {"text": "Lập luận và dẫn chứng thuyết phục", "points": 1.0, "criterion": "Lập luận"},
        ],
        accept_alternative_reasoning=True,
        alternative_reasoning_criteria="Chấp nhận mọi cách diễn giải khác có dẫn chứng từ văn bản.",
    )
    assert check_1["ok"] is True
    assert adjusted_1["rubricTeacherAdjusted"] is True
    assert all(step["teacherAdjusted"] is True for step in adjusted_1["rubric"])

    adjusted_2, check_2 = adjust_essay_rubric(
        adjusted_1,
        question_points=2.0,
        rubric_items=[
            {"text": "Xác định vấn đề nghị luận", "points": 0.4},
            {"text": "Phân tích đa chiều có dẫn chứng", "points": 1.2},
            {"text": "Liên hệ thực tiễn và diễn đạt", "points": 0.4},
        ],
    )
    assert check_2["ok"] is True
    assert adjusted_2["points"] == 2.0
    assert adjusted_2["pointsQ4"] == 8
    assert check_2["rubricTotalPoints"] == 2.0

    with pytest.raises(AIError) as exc_info:
        adjust_essay_rubric(
            adjusted_2,
            rubric_items=[{"text": "Chỉ có 1 điểm", "points": 1.0}],
        )
    assert exc_info.value.code == "invalid_rubric"

    # Tương thích ngược schema ai_questions (RubricStep & GeneratedQuestion)
    legacy_step = RubricStep(text="Bước 1", points=0.5)
    assert set(legacy_step.model_dump().keys()) == {"text", "points"}
    open_q = GeneratedQuestion(
        type="essay",
        topic="Nghị luận xã hội",
        level=2,
        points=2.0,
        stem="Trình bày quan điểm của em về tinh thần tự học.",
        options=(),
        answer=None,
        explanation="Hướng dẫn chấm mở theo luận điểm.",
        solutionSteps=[
            "Xác định dữ kiện và phương pháp theo yêu cầu câu hỏi.",
            "Áp dụng phương pháp, đối chiếu dữ kiện để kết luận.",
        ],
        rubric=(
            RubricStep(text="Nêu quan điểm rõ ràng", points=0.5, teacherAdjusted=True),
            RubricStep(text="Lập luận và dẫn chứng phù hợp", points=1.5, teacherAdjusted=True),
        ),
        acceptAlternativeReasoning=True,
        alternativeReasoningCriteria="Chấp nhận lập luận khác có dẫn chứng thực tế.",
        rubricTeacherAdjusted=True,
        evidence=(),
    )
    dumped = open_q.model_dump()
    assert dumped["acceptAlternativeReasoning"] is True
    assert dumped["rubricTeacherAdjusted"] is True
    assert dumped["rubric"][0]["teacherAdjusted"] is True


def test_be04_workspace_check_http_routes_for_rubrics_cognitive_check_and_patch(tmp_path) -> None:
    exam_id = str(uuid4())
    q_id = str(uuid4())
    exam = {
        "id": exam_id,
        "title": "Đề KHTN kiểm BE04",
        "subject": "Khoa học tự nhiên",
        "grade": "9",
        "revision": 3,
        "questions": [
            {
                "id": q_id,
                "v": 1,
                "type": "essay",
                "level": 0,  # Gắn nhầm Nhận biết cho câu Vận dụng dùng động từ "Giải thích"
                "points": 2.0,
                "stem": (
                    "Giải thích hiện tượng kính xe ô tô bị mờ khi trời mưa và đề xuất "
                    "2 biện pháp khắc phục dựa trên hiện tượng ngưng tụ và đối lưu."
                ),
                "explanation": (
                    "Hơi nước ngưng tụ trên mặt kính lạnh; dùng luồng gió sấy và cân bằng nhiệt."
                ),
                "rubric": [
                    {"text": "Giải thích đúng cơ chế ngưng tụ hơi nước.", "points": 1.0},
                    {"text": "Đề xuất 2 biện pháp hợp lí.", "points": 1.0},
                ],
            }
        ],
        "docs": [],
    }

    app = create_app(tmp_path)
    app.state.store.put("state", {"exams": [exam], "current": exam_id})
    with TestClient(app, headers={"Origin": "http://testserver"}) as client:
        client.headers["X-PoC-Config"] = client.get("/api/config").json()["fingerprint"]

        # 1. GET /api/rubrics/cognitive (tất cả môn và lọc theo môn + thang 3 mức)
        r_all = client.get("/api/rubrics/cognitive")
        assert r_all.status_code == 200
        assert r_all.json()["count"] >= 10
        r_math3 = client.get("/api/rubrics/cognitive", params={"subject": "Toán", "scale": 3})
        assert r_math3.status_code == 200
        assert r_math3.json()["rubric"]["subjectKey"] == "toan"
        assert len(r_math3.json()["rubric"]["levels"]) == 3

        # 2. POST cognitive-check phát hiện lệch mức cùng động từ mà không sửa store
        before = deepcopy(app.state.store.get("state"))
        r_chk = client.post(f"/api/exams/{exam_id}/questions/{q_id}/cognitive-check", json={})
        assert r_chk.status_code == 200, r_chk.text
        payload = r_chk.json()
        assert payload["cognitive"]["aligned"] is False
        assert payload["cognitive"]["sharedVerb"] == "Giải thích"
        assert payload["cognitive"]["suggestedLevel"] == 2
        assert payload["warnings"][0]["code"] == "cognitive_level_mismatch"
        assert payload["rubricCheck"]["ok"] is True
        assert app.state.store.get("state") == before

        # 3. PATCH rubric từ chối tổng điểm lệch (422) và revision cũ (409)
        r_bad_sum = client.patch(
            f"/api/exams/{exam_id}/questions/{q_id}/rubric",
            json={
                "expectedRevision": 3,
                "rubric": [{"text": "Thiếu điểm", "points": 1.25}],
            },
        )
        assert r_bad_sum.status_code == 422
        assert app.state.store.get("state") == before

        r_stale = client.patch(
            f"/api/exams/{exam_id}/questions/{q_id}/rubric",
            json={
                "expectedRevision": 1,
                "rubric": [{"text": "Đủ điểm", "points": 2.0}],
            },
        )
        assert r_stale.status_code == 409

        # 4. PATCH rubric hợp lệ cập nhật điểm thập phân + bật lập luận khác + tăng revision
        r_ok = client.patch(
            f"/api/exams/{exam_id}/questions/{q_id}/rubric",
            json={
                "expectedRevision": 3,
                "rubric": [
                    {"text": "Nêu đúng cơ chế ngưng tụ", "points": 0.4, "criterion": "Cơ chế"},
                    {"text": "Giải thích chênh lệch nhiệt độ", "points": 0.6},
                    {"text": "Đề xuất 2 biện pháp có căn cứ", "points": 1.0},
                ],
                "acceptAlternativeReasoning": True,
                "alternativeReasoningCriteria": (
                    "Chấp nhận cách giải thích theo áp suất hơi bão hòa nếu lô-gic đúng."
                ),
            },
        )
        assert r_ok.status_code == 200, r_ok.text
        data_ok = r_ok.json()
        assert data_ok["revision"] == 4
        assert data_ok["questionVersion"] == 2
        assert data_ok["question"]["rubricTeacherAdjusted"] is True
        assert data_ok["rubricCheck"]["rubricTotalPoints"] == 2.0
        assert data_ok["rubricCheck"]["pointsMatched"] is True

        # Giáo viên có thể sửa lại lần 2 bình thường (không khóa cứng)
        r_ok2 = client.patch(
            f"/api/exams/{exam_id}/questions/{q_id}/rubric",
            json={
                "expectedRevision": 4,
                "questionPoints": 2.5,
                "rubric": [
                    {"text": "Cơ chế vật lí", "points": 1.0},
                    {"text": "Đề xuất và chứng minh hiệu quả biện pháp", "points": 1.5},
                ],
            },
        )
        assert r_ok2.status_code == 200, r_ok2.text
        assert r_ok2.json()["revision"] == 5
        assert r_ok2.json()["question"]["points"] == 2.5
        assert r_ok2.json()["rubricCheck"]["rubricTotalPoints"] == 2.5
