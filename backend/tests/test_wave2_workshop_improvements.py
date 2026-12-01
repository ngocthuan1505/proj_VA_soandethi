"""Kiểm thử Wave 2: SSE previewQuestions, lời giải 2 chế độ solutionSteps và chống rò."""

from __future__ import annotations

import asyncio
import json
from uuid import uuid4

import pytest

from mach_backend.ai_contract import AIError
from mach_backend.ai_questions import ExamSlot, GeneratedQuestion, GenerateJob, validate_generation
from mach_backend.matrix_agent import DraftQuestion, run_matrix_agent
from mach_backend.mixed_questions import MixedDraftQuestion
from mach_backend.patch_confirmation import generated_question_snapshot
from mach_backend.share_snapshot import snapshot


def _sample_slot(ordinal: int = 0) -> ExamSlot:
    return ExamSlot(
        ordinal=ordinal,
        type="mcq",
        topic="Hàm số",
        level=0,
        points=10.0,
    )


def test_generated_question_solution_steps_optional_and_validated():
    slot = _sample_slot()
    exam_id = uuid4()
    job = GenerateJob(
        jobId=uuid4(),
        examId=exam_id,
        ownerId="teacher-w2",
        baseRevision=1,
        subject="Toán",
        grade="10",
        instructions="",
        slots=(slot,),
        sources=(),
    )
    payload_with_steps = {
        "jobId": str(job.jobId),
        "examId": str(exam_id),
        "baseRevision": 1,
        "questions": [
            {
                "ordinal": 0,
                "type": "mcq",
                "topic": "Hàm số",
                "level": 0,
                "points": 10.0,
                "stem": "Cho $f(x)=2x+1$. Tính $f(2)$.",
                "options": ["3", "4", "5", "6"],
                "answer": 2,
                "explanation": "Thay $x=2$ ta được $f(2)=5$.",
                "solutionSteps": [
                    "Xác định công thức hàm số $f(x)=2x+1$.",
                    "Thay $x=2$: $f(2)=2\\cdot 2+1=5$.",
                    "  ",
                ],
                "rubric": [{"text": "Chọn đúng đáp án 5.", "points": 10.0}],
                "evidence": [],
            }
        ],
    }
    proposal = validate_generation(job, json.dumps(payload_with_steps, ensure_ascii=False))
    q = proposal.questions[0]
    assert q.solutionSteps == (
        "Xác định công thức hàm số $f(x)=2x+1$.",
        "Thay $x=2$: $f(2)=2\\cdot 2+1=5$.",
    )

    # Công thức lỗi trong solutionSteps phải bị chặn giống explanation.
    bad_payload = json.loads(json.dumps(payload_with_steps, ensure_ascii=False))
    bad_payload["questions"][0]["solutionSteps"] = [r"Bước 1: $\frac{1}{2$."]
    with pytest.raises(AIError) as exc:
        validate_generation(job, json.dumps(bad_payload, ensure_ascii=False))
    assert exc.value.code == "invalid_math"

    # Tương thích ngược: không truyền solutionSteps vẫn hợp lệ và không xuất key null.
    legacy_raw = {
        k: v for k, v in payload_with_steps["questions"][0].items() if k != "solutionSteps"
    }
    legacy = GeneratedQuestion.model_validate_json(json.dumps(legacy_raw, ensure_ascii=False))
    assert legacy.solutionSteps is None
    assert "solutionSteps" not in legacy.model_dump(mode="json")


def test_draft_models_accept_optional_solution_steps():
    d = DraftQuestion.model_validate_json(
        json.dumps(
            {
                "stem": "Câu hỏi thử nghiệm",
                "options": ["A1", "B1", "C1", "D1"],
                "answer": 1,
                "explanation": "Giải ngắn.",
                "solutionSteps": ["Bước 1: Phân tích.", "Bước 2: Kết luận."],
                "evidenceIds": [],
            },
            ensure_ascii=False,
        )
    )
    assert d.solutionSteps == ("Bước 1: Phân tích.", "Bước 2: Kết luận.")

    m = MixedDraftQuestion.model_validate_json(
        json.dumps(
            {
                "stem": "Tự luận thử nghiệm",
                "options": [],
                "answer": "",
                "explanation": "Giải ngắn tự luận.",
                "solutionSteps": ["Bước 1: Thiết lập phương trình.", "Bước 2: Tìm nghiệm."],
                "rubric": [{"text": "Lập đúng phương trình", "points": 10.0}],
                "evidenceIds": [],
            },
            ensure_ascii=False,
        )
    )
    assert m.solutionSteps == ("Bước 1: Thiết lập phương trình.", "Bước 2: Tìm nghiệm.")


def test_share_snapshot_strips_solution_steps_for_student_and_keeps_for_teacher():
    exam = {
        "id": "exam-share-w2",
        "title": "Đề kiểm tra Wave 2",
        "subject": "Toán",
        "grade": "10",
        "minutes": 45,
        "questions": [
            {
                "id": "q-1",
                "v": 1,
                "type": "mcq",
                "stem": "Tính 2 + 3.",
                "options": ["4", "5", "6", "7"],
                "answer": 1,
                "explanation": "2 + 3 = 5.",
                "solutionSteps": ["Bước 1: Lấy 2 cộng 3.", "Bước 2: Thu được kết quả 5."],
                "topic": "Số học",
                "level": 0,
                "points": 10.0,
            }
        ],
    }
    student_snap = snapshot(exam, answers=False)
    assert student_snap["questions"][0]["solutionSteps"] == []
    assert student_snap["questions"][0]["explanation"] == ""

    teacher_snap = snapshot(exam, answers=True)
    assert teacher_snap["questions"][0]["solutionSteps"] == [
        "Bước 1: Lấy 2 cộng 3.",
        "Bước 2: Thu được kết quả 5.",
    ]


def test_patch_confirmation_preserves_solution_steps():
    q = GeneratedQuestion.model_validate_json(
        json.dumps(
            {
                "type": "mcq",
                "topic": "Hàm số",
                "level": 0,
                "points": 10.0,
                "stem": "Giá trị của $3^2$ là?",
                "options": ["6", "8", "9", "12"],
                "answer": 2,
                "explanation": "$3^2 = 9$.",
                "solutionSteps": ["Viết $3^2 = 3 \\times 3$.", "Tính tích bằng 9."],
                "rubric": [{"text": "Chọn 9", "points": 10.0}],
                "evidence": [],
            },
            ensure_ascii=False,
        )
    )
    snap = generated_question_snapshot(q)
    assert snap["solutionSteps"] == [
        "Viết $3^2 = 3 \\times 3$.",
        "Tính tích bằng 9.",
    ]
    assert "solutionSteps" in snap["blockIds"]


def test_run_matrix_agent_emits_preview_questions_on_batch_done():
    slots = tuple(
        ExamSlot(
            ordinal=i,
            type="mcq",
            topic="Hàm số",
            level=0,
            points=1.25,
        )
        for i in range(8)
    )
    job = GenerateJob(
        jobId=uuid4(),
        examId=uuid4(),
        ownerId="teacher-w2",
        baseRevision=1,
        subject="Toán",
        grade="10",
        instructions="",
        slots=slots,
        sources=(),
    )
    events: list[tuple[str, dict]] = []

    def emit(event: str, **payload):
        events.append((event, payload))

    async def fake_call(phase: str, request: dict) -> dict:
        if phase == "agent":
            user_msg = json.loads(request["messages"][1]["content"])
            batch_slots = user_msg["matrix"]["slots"]
            questions = [
                {
                    "stem": f"Câu hỏi kiểm thử số {slot['matrixOrdinal'] + 1} về hàm số?",
                    "options": ["Đáp án 1", "Đáp án 2", "Đáp án 3", "Đáp án 4"],
                    "answer": slot["matrixOrdinal"] % 4,
                    "explanation": f"Giải thích ngắn gọn cho câu {slot['matrixOrdinal'] + 1}.",
                    "solutionSteps": [
                        f"Bước 1 câu {slot['matrixOrdinal'] + 1}: Đọc dữ kiện.",
                        f"Bước 2 câu {slot['matrixOrdinal'] + 1}: Chọn kết quả đúng.",
                    ],
                    "evidenceIds": [],
                }
                for slot in batch_slots
            ]
            return {
                "tool_calls": [
                    {
                        "id": "call_1",
                        "function": {"name": "check_exam", "arguments": {"questions": questions}},
                    }
                ]
            }
        if phase == "blind_content_check":
            user_msg = json.loads(request["messages"][1]["content"])
            reviews = []
            for q in user_msg["questions"]:
                ord_val = q["ordinal"]
                ans = q["matrixOrdinal"] % 4
                verdicts = ["correct" if i == ans else "incorrect" for i in range(4)]
                reviews.append(
                    {
                        "ordinal": ord_val,
                        "answer": ans,
                        "observedLevel": "Nhận biết",
                        "supported": True,
                        "topicMatches": True,
                        "uncertain": False,
                        "optionVerdicts": verdicts,
                        "duplicateWith": [],
                        "duplicateUncertain": False,
                        "reason": "Hợp lệ.",
                    }
                )
            return {"content": json.dumps({"reviews": reviews}, ensure_ascii=False)}
        if phase == "explanation_check":
            user_msg = json.loads(request["messages"][1]["content"])
            reviews = [
                {"ordinal": q["ordinal"], "consistent": True, "reason": "Khớp."}
                for q in user_msg["questions"]
            ]
            return {"content": json.dumps({"reviews": reviews}, ensure_ascii=False)}
        raise AssertionError(f"Unexpected phase: {phase}")

    result = asyncio.run(run_matrix_agent(job, fake_call, emit, auto_finish_on_ok=True))
    assert result["status"] == "ready_for_teacher_review"
    assert result["report"]["ok"] is True
    assert len(result["proposal"]["questions"]) == 8
    assert result["proposal"]["questions"][0]["solutionSteps"][0].startswith("Bước 1 câu 1")
    batch_done_events = [payload for name, payload in events if name == "batch_done"]
    # 8 MCQ slots -> 2 batches (6 + 2), emitted incrementally!
    assert len(batch_done_events) == 2
    assert len(batch_done_events[0]["previewQuestions"]) == 6
    assert batch_done_events[0]["previewQuestions"][0]["ordinal"] == 1
    assert len(batch_done_events[1]["previewQuestions"]) == 8
    assert batch_done_events[1]["previewQuestions"][7]["ordinal"] == 8
