"""Tái hiện lỗi lịch sử công cụ ở vòng sửa câu; không gọi model thật."""

import asyncio
import copy
import json
from uuid import uuid4

from mach_backend.ai_questions import GenerateJob
from mach_backend.gemini_model import gemini_messages
from mach_backend.matrix_agent import run_matrix_agent
from mach_backend.workspace_agent import apply_surgical_repair


def test_surgical_repair_can_be_sent_to_gemini_and_preserves_passed_questions():
    previous = [{"stem": f"Câu hỏi {i}", "answer": 0} for i in range(4)]
    feedback = {
        "ok": False,
        "errors": [{"ordinal": 3, "code": "level_disagreement", "reason": "Chưa vận dụng."}],
    }
    body = {
        "messages": [
            {"role": "system", "content": "Soạn theo ma trận."},
            {"role": "user", "content": json.dumps({"matrix": {"slots": [{"level": 2}] * 4}})},
            {
                "role": "assistant",
                "tool_calls": [
                    {
                        "id": "check-1",
                        "type": "function",
                        "function": {"name": "check_exam", "arguments": {"questions": previous}},
                    }
                ],
            },
            {"role": "tool", "tool_name": "check_exam", "content": json.dumps(feedback)},
        ],
        "tools": [
            {
                "type": "function",
                "function": {
                    "name": "check_exam",
                    "parameters": {"properties": {"questions": {"minItems": 4, "maxItems": 4}}},
                },
            }
        ],
    }
    original = copy.deepcopy(body)
    seen = []

    async def model(_purpose, request):
        # Bộ chuyển Gemini thật phải chấp nhận lịch sử đã thu gọn trước khi gọi HTTP.
        converted = gemini_messages(request["messages"])
        seen.append(converted)
        assert json.loads(converted[-1]["content"])["errors"] == feedback["errors"]
        assignment = json.loads(converted[1]["content"])
        assert assignment["repairOrdinals"] == [3]
        return {
            "tool_calls": [
                {
                    "function": {
                        "name": "check_exam",
                        "arguments": {"questions": [{"stem": "Tình huống mới", "answer": 1}]},
                    }
                }
            ]
        }

    response = asyncio.run(apply_surgical_repair(model, "agent", body, enable_stem_proposal=False))
    questions = response["tool_calls"][0]["function"]["arguments"]["questions"]
    assert questions[:3] == previous[:3]
    assert questions[3]["stem"] == "Tình huống mới"
    assert len(seen) == 1
    assert body == original


def test_level_mismatch_is_repaired_and_checked_again_before_teacher_preview():
    job = GenerateJob.model_validate(
        {
            "jobId": uuid4(),
            "examId": uuid4(),
            "baseRevision": 1,
            "ownerId": "fixture",
            "subject": "Ngữ văn",
            "grade": "6",
            "requireEvidence": False,
            "slots": [{"type": "mcq", "topic": "Đọc chi tiết", "level": 0, "pointsQ4": 20}] * 2,
            "sources": (),
        }
    )
    questions = [
        {
            "stem": "Mai báo với ai?",
            "options": ["Lan", "Nam", "Cô Loan", "Bảo vệ"],
            "answer": 2,
            "explanation": "Mai báo với cô Loan.",
            "solutionSteps": ["Xác định câu văn nói về Mai.", "Đối chiếu tên người Mai báo tin."],
            "evidenceIds": [],
        },
        {
            "stem": "Nam dùng dụng cụ nào để đóng đinh?",
            "options": ["Búa", "Kéo", "Thước", "Bút"],
            "answer": 0,
            "explanation": "Nam dùng búa.",
            "solutionSteps": [
                "Tìm hành động đóng đinh.",
                "Xác định dụng cụ Nam dùng để thực hiện.",
            ],
            "evidenceIds": [],
        },
    ]
    log, submitted = [], []

    async def provider(purpose, body):
        gemini_messages(body["messages"])
        data = json.loads(body["messages"][1]["content"])
        if purpose == "agent":
            if json.loads(body["messages"][-1]["content"]).get("ok"):
                return {
                    "tool_calls": [
                        {"id": "finish", "function": {"name": "finish_exam", "arguments": {}}}
                    ]
                }
            patch = copy.deepcopy(questions)
            if data.get("repairOrdinals"):
                assert data["repairOrdinals"] == [0]
                patch = [patch[0]]
                patch[0]["stem"] = "Người được Mai báo tin là ai?"
            submitted.append(patch)
            return {
                "tool_calls": [
                    {
                        "id": f"check-{len(submitted)}",
                        "function": {
                            "name": "check_exam",
                            "arguments": {"questions": patch},
                        },
                    }
                ]
            }
        if purpose == "blind_content_check":
            reviews = []
            for question in data["questions"]:
                answer = 0 if "Nam dùng" in question["stem"] else 2
                reviews.append(
                    {
                        "ordinal": question["ordinal"],
                        "answer": answer,
                        "observedLevel": 1 if question["stem"] == "Mai báo với ai?" else 0,
                        "supported": True,
                        "topicMatches": True,
                        "uncertain": False,
                        "optionVerdicts": [
                            "correct" if i == answer else "incorrect" for i in range(4)
                        ],
                        "duplicateWith": [],
                        "duplicateUncertain": False,
                        "reason": "Nhận xét giả lập.",
                    }
                )
            return {"content": json.dumps({"reviews": reviews})}
        assert purpose == "explanation_check"
        return {
            "content": json.dumps(
                {
                    "reviews": [
                        {"ordinal": q["ordinal"], "consistent": True, "reason": "Lời giải khớp."}
                        for q in data["questions"]
                    ]
                }
            )
        }

    async def call(purpose, body):
        return await apply_surgical_repair(provider, purpose, body, enable_stem_proposal=False)

    result = asyncio.run(
        run_matrix_agent(
            job,
            call,
            lambda event, **fields: log.append({"event": event, **fields}),
            max_attempts=3,
        )
    )
    assert result["status"] == "ready_for_teacher_review", result.get("report", {}).get("errors")
    assert result["saved"] is False
    assert len(submitted) == 2 and len(submitted[1]) == 1
    previews = [r["previewQuestions"] for r in log if r["event"] == "candidate_preview"]
    assert [[q["ordinal"] for q in attempt] for attempt in previews] == [[1, 2], [1, 2]]
    assert previews[0][0]["stem"] != previews[1][0]["stem"]
    assert previews[0][1] == previews[1][1]
    assert [row["ok"] for row in log if row["event"] == "generation_result"] == [False, True]
    assert result["proposal"]["questions"][1]["stem"] == questions[1]["stem"]
