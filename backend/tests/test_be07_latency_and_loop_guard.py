"""Kiểm thử BE07: đo thời gian từng pha (2/5/22 câu), trần ngân sách, chặn lặp và hủy AGY sạch."""

from __future__ import annotations

import asyncio
import json
import time
from types import SimpleNamespace
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from mach_backend import agy_cli_model
from mach_backend.agy_cli_model import AgyCliModel
from mach_backend.ai_contract import AIError
from mach_backend.ai_questions import ExamSlot, GenerateJob
from mach_backend.ai_router import (
    M03_EXAM_BLUEPRINT,
    M04_GEN_STANDARD,
    M05_GEN_HARD,
    M06_BLIND_SOLVE,
)
from mach_backend.auto_create import (
    AutoCreateDeps,
    recommended_budget_for_question_count,
    register_auto_create_routes,
)
from mach_backend.deepseek_model import DEEPSEEK_BASE_URL, DeepSeekModel
from mach_backend.matrix_agent import run_chunked_matrix_agent
from mach_backend.poc_matrix import RunLog
from mach_backend.poc_policy import ExtendedCallBudget, ExtendedRunPolicy
from mach_backend.workspace_agent import AgentGeneration
from mach_backend.workspace_store import WorkspaceStore


def _parse_sse(raw: str) -> list[tuple[str, dict]]:
    out: list[tuple[str, dict]] = []
    event = "message"
    for line in raw.splitlines():
        if line.startswith("event:"):
            event = line.split(":", 1)[1].strip()
        elif line.startswith("data:"):
            payload = line.split(":", 1)[1].strip()
            if payload:
                out.append((event, json.loads(payload)))
    return out


def _make_store_and_exam(tmp_path, name: str):
    store = WorkspaceStore(tmp_path / name)
    exam_id = str(uuid4())
    store.put(
        "state",
        {
            "current": exam_id,
            "exams": [
                {
                    "id": exam_id,
                    "title": f"Đề {name}",
                    "subject": "Toán",
                    "grade": "10",
                    "revision": 1,
                    "questions": [],
                    "docs": [],
                    "assistantSources": [],
                    "matrix": [],
                    "chat": [],
                    "history": [],
                    "undo": [],
                    "redo": [],
                }
            ],
        },
    )
    return store, exam_id


def _plan_matrix_for_count(count: int) -> list[dict]:
    if count == 2:
        return [{"topic": "Hàm số", "type": "mcq", "targets": [1, 1, 0, 0]}]
    if count == 5:
        return [
            {"topic": "Hàm số", "type": "mcq", "targets": [2, 2, 0, 0]},
            {"topic": "Đại số", "type": "short", "targets": [0, 0, 1, 0]},
        ]
    # 22 câu chuẩn phổ thông (12 MCQ + 4 Đúng/Sai + 4 Trả lời ngắn + 2 Tự luận)
    return [
        {"topic": "Hàm số", "type": "mcq", "targets": [6, 6, 0, 0]},
        {"topic": "Đồ thị", "type": "truefalse", "targets": [0, 2, 2, 0]},
        {"topic": "Đại số", "type": "short", "targets": [0, 2, 2, 0]},
        {"topic": "Phương trình", "type": "essay", "targets": [0, 0, 1, 1]},
    ]


def _planning_reply(count):
    slots = [
        {"topic": row["topic"], "type": row["type"], "level": level}
        for row in _plan_matrix_for_count(count)
        for level, quota in enumerate(row["targets"])
        for _ in range(quota)
    ]
    return json.dumps({"slots": slots, "notes": "Cơ cấu kiểm thử.", "minutes": 45})


@pytest.mark.parametrize(
    "q_count,expected_tier,expected_timeout,expected_calls,transient_failure",
    [
        (2, "small_2", 45, 8, False),
        (5, "short_5", 90, 14, False),
        (22, "standard_22", 240, 48, False),
        (22, "standard_22", 240, 48, True),
    ],
)
def test_be07_auto_create_phase_timings_and_ceilings_for_2_5_22_questions(
    tmp_path,
    q_count: int,
    expected_tier: str,
    expected_timeout: int,
    expected_calls: int,
    transient_failure: bool,
) -> None:
    """Đo thời gian từng pha (loopback ASGI + mock nhanh; không ngoại suy mạng 4G thật)."""
    rec = recommended_budget_for_question_count(q_count)
    assert rec["tier"] == expected_tier
    assert rec["recommendedTimeoutSeconds"] == expected_timeout
    assert rec["recommendedMaxCalls"] == expected_calls

    store, exam_id = _make_store_and_exam(tmp_path, f"be07-{q_count}")
    provider = AgentGeneration(
        store,
        "qwen3:4b",
        tmp_path / f"agent-{q_count}",
        job_status=lambda _j: SimpleNamespace(status="running", errorCode=None),
    )

    batch_calls = []

    async def fast_mock_ai(purpose: str, body: dict):
        if purpose == M03_EXAM_BLUEPRINT:
            return {
                "providerFamily": "agy_fast",
                "model": "gemini-4-hydrogen-medium",
                "content": _planning_reply(q_count),
            }
        if purpose in {M04_GEN_STANDARD, M05_GEN_HARD}:
            payload = json.loads(body["messages"][1]["content"])
            batch_calls.append(payload["batchIndex"])
            if transient_failure and payload["batchIndex"] == 1 and batch_calls.count(1) == 1:
                raise AIError("provider_unavailable", "Kênh tạm ngắt.")
            qs = []
            for s in payload["slots"]:
                ord_num = int(s["ordinal"])
                pts = float(s["points"])
                if s["type"] == "mcq":
                    qs.append(
                        {
                            "stem": f"Câu {ord_num}: Tính {ord_num} + 1 bằng bao nhiêu?",
                            "options": [
                                str(ord_num + 1),
                                str(ord_num + 2),
                                str(ord_num + 3),
                                str(ord_num + 4),
                            ],
                            "answer": 0,
                            "explanation": f"{ord_num} + 1 = {ord_num + 1}.",
                            "solutionSteps": [
                                "Xác định dữ kiện và yêu cầu trong đề bài mẫu.",
                                "Đối chiếu dữ kiện, tính toán và kết luận.",
                            ],
                            "rubric": [{"text": "Đúng", "points": pts}],
                        }
                    )
                elif s["type"] == "truefalse":
                    qs.append(
                        {
                            "stem": f"Câu {ord_num}: Xét 4 mệnh đề về hàm số y = {ord_num}x.",
                            "options": [
                                f"y(1) = {ord_num}",
                                "y(0) = 5",
                                f"y(2) = {2 * ord_num}",
                                "y(1) = -1",
                            ],
                            "truthValues": [True, False, True, False],
                            "explanation": "Thay x trực tiếp.",
                            "solutionSteps": [
                                "Xác định dữ kiện và yêu cầu trong đề bài mẫu.",
                                "Đối chiếu dữ kiện, tính toán và kết luận.",
                            ],
                            "rubric": [{"text": "Đúng", "points": pts}],
                        }
                    )
                elif s["type"] == "short":
                    qs.append(
                        {
                            "stem": f"Câu {ord_num}: Tìm giá trị của 2 * {ord_num}.",
                            "options": [],
                            "answerText": str(2 * ord_num),
                            "explanation": f"2 * {ord_num} = {2 * ord_num}.",
                            "solutionSteps": [
                                "Xác định dữ kiện và yêu cầu trong đề bài mẫu.",
                                "Đối chiếu dữ kiện, tính toán và kết luận.",
                            ],
                            "rubric": [{"text": "Đúng", "points": pts}],
                        }
                    )
                else:
                    qs.append(
                        {
                            "stem": f"Câu {ord_num}: Giải x + {ord_num} = {ord_num + 5}.",
                            "options": [],
                            "answer": None,
                            "explanation": "x = 5.",
                            "solutionSteps": [
                                "Xác định dữ kiện và yêu cầu trong đề bài mẫu.",
                                "Đối chiếu dữ kiện, tính toán và kết luận.",
                            ],
                            "rubric": [{"text": "Giải đúng x = 5.", "points": pts}],
                        }
                    )
            return {
                "providerFamily": "agy_fast",
                "model": "gemini-4-hydrogen-medium",
                "content": json.dumps({"questions": qs}, ensure_ascii=False),
            }
        if purpose == M06_BLIND_SOLVE:
            payload = json.loads(body["messages"][1]["content"])
            reviews = []
            for item in payload["questions"]:
                q_t = item["type"]
                reviews.append(
                    {
                        "ordinal": item["ordinal"],
                        "answer": 0
                        if q_t == "mcq"
                        else [True, False, True, False]
                        if q_t == "truefalse"
                        else str(2 * (int(item["ordinal"]) + 1))
                        if q_t == "short"
                        else None,
                        "solution": "Đối chiếu độc lập.",
                        "optionVerdicts": (
                            ["correct", "incorrect", "incorrect", "incorrect"]
                            if q_t == "mcq"
                            else []
                        ),
                        "uncertain": False,
                    }
                )
            return {
                "providerFamily": "deepseek_chat",
                "model": "deepseek-v4.1-flash",
                "content": json.dumps({"reviews": reviews}, ensure_ascii=False),
            }
        raise AssertionError(f"Unexpected purpose: {purpose}")

    app = FastAPI()
    register_auto_create_routes(
        app,
        deps=AutoCreateDeps(
            store=store,
            provider=provider,
            agent_call=fast_mock_ai,
            directory=tmp_path / f"logs-{q_count}",
        ),
    )
    with TestClient(app) as client:
        res = client.post(
            f"/api/exams/{exam_id}/agent/auto-create",
            json={
                "prompt": f"Soạn đề Toán 10 gồm {q_count} câu kiểm tra",
                "expectedRevision": 1,
                "consentGiven": True,
            },
        )
        assert res.status_code == 200, res.text
        events = _parse_sse(res.text)
        complete = next(p for name, p in events if name == "complete")
        assert complete["totalQuestions"] == q_count
        assert complete["totalPoints"] == 10.0
        persisted = store.get("state")["value"]["exams"][0]["questions"]
        expected = [(s["topic"], s["type"]) for s in json.loads(_planning_reply(q_count))["slots"]]
        for questions in [complete["questions"], persisted]:
            assert [(q["topic"], q["type"]) for q in questions] == expected

        # Kiểm tra không sinh trùng thân câu
        stems = [" ".join(q["stem"].casefold().split()) for q in complete["questions"]]
        assert len(set(stems)) == q_count

        # Đủ toàn bộ số đo từng pha + TTFT + batchTimings + recommendedBudget
        timings = complete["timings"]
        stats = complete["stats"]
        for key in (
            "planSeconds",
            "swarmSeconds",
            "firstQuestionSeconds",
            "blindSolveSeconds",
            "applySeconds",
            "elapsedSeconds",
        ):
            assert isinstance(timings[key], (int, float))
            assert timings[key] >= 0.0
            assert stats[key] == timings[key]
        assert timings["totalCalls"] >= 3
        assert timings["retries"] == int(transient_failure)
        for timing in timings["batchTimings"]:
            attempts = 2 if transient_failure and timing["batchIndex"] == 1 else 1
            assert batch_calls.count(timing["batchIndex"]) == timing["attempts"] == attempts
        assert len(timings["batchTimings"]) == stats["batchCount"]
        assert all(bt["status"] == "ok" and bt["seconds"] >= 0.0 for bt in timings["batchTimings"])
        assert timings["recommendedBudget"]["tier"] == expected_tier
        assert timings["elapsedSeconds"] < expected_timeout


def test_slow_blueprint_leaves_time_to_attempt_generation(tmp_path):
    store, exam_id = _make_store_and_exam(tmp_path, "slow-blueprint")
    provider = AgentGeneration(store, "qwen3:4b", tmp_path / "agent", job_status=lambda _job: None)
    provider.extended_policy = SimpleNamespace(timeoutSeconds=4, maxModelCalls=8)
    reached = []

    async def stalled_plan(purpose, _body):
        reached.append(purpose)
        if purpose == M03_EXAM_BLUEPRINT:
            await asyncio.Event().wait()
        raise AIError("provider_timeout", "Hết thời gian thử.")

    app = FastAPI()
    register_auto_create_routes(
        app,
        deps=AutoCreateDeps(
            store=store, provider=provider, agent_call=stalled_plan, directory=tmp_path / "logs"
        ),
    )
    with TestClient(app) as client:
        response = client.post(
            f"/api/exams/{exam_id}/agent/auto-create",
            json={
                "prompt": "Soạn 2 câu trắc nghiệm Toán lớp 5",
                "expectedRevision": 1,
                "consentGiven": True,
                "persistToStore": False,
            },
        )
    assert response.status_code == 200
    events = _parse_sse(response.text)
    assert any(kind == "step" and data.get("fallbackLocal") is True for kind, data in events)
    assert reached[0] == M03_EXAM_BLUEPRINT
    assert any(purpose in {M04_GEN_STANDARD, M05_GEN_HARD} for purpose in reached[1:])
    assert store.get("state")["value"]["exams"][0]["questions"] == []


@pytest.mark.parametrize(
    "failure",
    ["provider_timeout", "invalid_response", "provider_unconfigured", "provider_unavailable"],
)
def test_be07_partial_batch_keeps_only_questions_from_generator(tmp_path, failure) -> None:
    # A. Batch 2 hết timeout -> dừng sạch, giữ nguyên batch 1 đã xong, 0 câu placeholder giả
    store, exam_id = _make_store_and_exam(tmp_path, "be07-timeout")
    provider = AgentGeneration(
        store,
        "qwen3:4b",
        tmp_path / "agent-timeout",
        job_status=lambda _j: SimpleNamespace(status="running", errorCode=None),
    )

    async def partial_timeout_ai(purpose: str, body: dict):
        if purpose == M03_EXAM_BLUEPRINT:
            return {
                "providerFamily": "agy_fast",
                "model": "gemini-4-hydrogen-medium",
                "content": json.dumps(
                    {
                        "title": "Đề 8 câu kiểm timeout",
                        "minutes": 30,
                        "matrix": [{"topic": "Hàm số", "type": "mcq", "targets": [4, 4, 0, 0]}],
                    },
                    ensure_ascii=False,
                ),
            }
        payload = json.loads(body["messages"][1]["content"])
        if payload["batchIndex"] == 1:
            return {
                "providerFamily": "agy_fast",
                "model": "gemini-4-hydrogen-medium",
                "content": json.dumps(
                    {
                        "questions": [
                            {
                                "stem": f"Câu thật lô 1 #{s['ordinal']}: Tính {s['ordinal']} + 2?",
                                "options": [
                                    str(s["ordinal"] + 2),
                                    str(s["ordinal"] + 3),
                                    str(s["ordinal"] + 4),
                                    str(s["ordinal"] + 5),
                                ],
                                "answer": 0,
                                "explanation": "Tính trực tiếp.",
                                "solutionSteps": [
                                    "Xác định dữ kiện và yêu cầu trong đề bài mẫu.",
                                    "Đối chiếu dữ kiện, tính toán và kết luận.",
                                ],
                                "rubric": [{"text": "Đúng", "points": s["points"]}],
                            }
                            for s in payload["slots"]
                        ]
                    },
                    ensure_ascii=False,
                ),
            }
        if failure == "invalid_response":
            return {"model": "test", "questions": []}
        raise AIError(failure, "Lô hai chưa sinh được câu hỏi.")

    app = FastAPI()
    register_auto_create_routes(
        app,
        deps=AutoCreateDeps(
            store=store,
            provider=provider,
            agent_call=partial_timeout_ai,
            directory=tmp_path / "logs-timeout",
        ),
    )
    with TestClient(app) as client:
        res = client.post(
            f"/api/exams/{exam_id}/agent/auto-create",
            json={
                "prompt": "Soạn đề Toán 10 gồm 8 câu trắc nghiệm",
                "expectedRevision": 1,
                "consentGiven": True,
            },
        )
        assert res.status_code == 200, res.text
        events = _parse_sse(res.text)
        assert not any(name == "complete" for name, _ in events)
        stopped = next(p for name, p in events if name == "early_stopped")
        assert stopped["stoppedReason"] == failure
        batch_two = next(t for t in stopped["timings"]["batchTimings"] if t["batchIndex"] == 2)
        assert batch_two["attempts"] == (2 if failure == "provider_unavailable" else 1)
        assert stopped["placeholderFabricated"] is False
        assert stopped["saved"] is False
        assert stopped["passedCount"] == 4
        assert stopped["totalSlots"] == 8
        assert stopped["missingSlots"] == 4
        assert all(
            q["generated"]["provider"] != "local_template" for q in stopped["partialQuestions"]
        )
        assert all(q["stem"].startswith("Câu thật lô 1") for q in stopped["partialQuestions"])
        # Store gốc giữ nguyên không bị ghi đè câu giả
        _, saved_exam = store.exam(exam_id)
        assert saved_exam["questions"] == []


def test_be07_call_limit_stops_cleanly_between_batches(tmp_path):
    # near_deadline() kích hoạt khi cạn maxModelCalls -> dừng sạch giữa các lô
    store2, exam_id2 = _make_store_and_exam(tmp_path, "be07-deadline")
    provider2 = AgentGeneration(
        store2,
        "qwen3:4b",
        tmp_path / "agent-deadline",
        job_status=lambda _j: SimpleNamespace(status="running", errorCode=None),
    )
    # Trần 4 lượt gọi cho đề 20 câu (1 plan + 4 lô = 5 lượt) -> lô 4 dừng sạch tại call_budget
    provider2.extended_policy = ExtendedRunPolicy(
        timePreset="custom", timeoutSeconds=60, maxModelCalls=4, maxRepairRounds=1
    )
    seen_batches: list[int] = []

    async def slow_budget_ai(purpose: str, body: dict):
        if purpose == M03_EXAM_BLUEPRINT:
            return {
                "providerFamily": "agy_fast",
                "model": "gemini-4-hydrogen-medium",
                "content": json.dumps(
                    {
                        "title": "Đề 20 câu kiểm ngân sách",
                        "minutes": 45,
                        "matrix": [{"topic": "Hàm số", "type": "mcq", "targets": [10, 10, 0, 0]}],
                    },
                    ensure_ascii=False,
                ),
            }
        payload = json.loads(body["messages"][1]["content"])
        seen_batches.append(int(payload["batchIndex"]))
        return {
            "providerFamily": "agy_fast",
            "model": "gemini-4-hydrogen-medium",
            "content": json.dumps(
                {
                    "questions": [
                        {
                            "stem": f"Câu ngân sách #{s['ordinal']}: Tính {s['ordinal']} + 10?",
                            "options": [
                                str(s["ordinal"] + 10),
                                str(s["ordinal"] + 11),
                                str(s["ordinal"] + 12),
                                str(s["ordinal"] + 13),
                            ],
                            "answer": 0,
                            "explanation": "Cộng trực tiếp.",
                            "solutionSteps": [
                                "Xác định dữ kiện và yêu cầu trong đề bài mẫu.",
                                "Đối chiếu dữ kiện, tính toán và kết luận.",
                            ],
                            "rubric": [{"text": "Đúng", "points": s["points"]}],
                        }
                        for s in payload["slots"]
                    ]
                },
                ensure_ascii=False,
            ),
        }

    app2 = FastAPI()
    register_auto_create_routes(
        app2,
        deps=AutoCreateDeps(
            store=store2,
            provider=provider2,
            agent_call=slow_budget_ai,
            directory=tmp_path / "logs-deadline",
        ),
    )
    with TestClient(app2) as client:
        res2 = client.post(
            f"/api/exams/{exam_id2}/agent/auto-create",
            json={
                "prompt": "Soạn đề Toán 10 gồm 20 câu trắc nghiệm",
                "expectedRevision": 1,
                "consentGiven": True,
            },
        )
        assert res2.status_code == 200, res2.text
        events2 = _parse_sse(res2.text)
        assert not any(name == "complete" for name, _ in events2)
        stopped2 = next(p for name, p in events2 if name == "early_stopped")
        assert stopped2["stoppedReason"] in {"near_deadline", "call_budget"}
        assert stopped2["placeholderFabricated"] is False
        assert 0 < stopped2["passedCount"] < 20
        stems2 = [q["stem"] for q in stopped2["partialQuestions"]]
        assert len(set(stems2)) == len(stems2)


def test_be07_matrix_agent_per_batch_call_cap_and_loop_guard_preserve_batches() -> None:
    slots = tuple(
        ExamSlot(type="mcq", topic="Hàm số" if i < 5 else "Đại số", level=0, points=1.0)
        for i in range(10)
    )
    job = GenerateJob(
        jobId=uuid4(),
        ownerId="teacher-be07",
        examId=uuid4(),
        baseRevision=1,
        subject="Toán",
        grade="10",
        slots=slots,
        sources=(),
        requireEvidence=False,
    )
    budget = ExtendedCallBudget(max_calls=30, seconds=120)
    calls_per_batch: dict[int, int] = {1: 0, 2: 0}
    active_batch = {"idx": 1}

    async def stuck_second_batch_call(purpose: str, body: dict):
        budget.spend()
        if purpose == "agent":
            user_msg = json.loads(body["messages"][1]["content"])
            slot_list = list(user_msg["matrix"]["slots"])
            slot_count = len(slot_list)
            first_ord = int(slot_list[0]["matrixOrdinal"])
            b_idx = 1 if first_ord == 0 else 2
            active_batch["idx"] = b_idx
            calls_per_batch[b_idx] += 1
            if b_idx == 1:
                return {
                    "providerFamily": "agy_fast",
                    "model": "gemini-4-hydrogen-medium",
                    "tool_calls": [
                        {
                            "function": {
                                "name": "check_exam",
                                "arguments": {
                                    "questions": [
                                        {
                                            "stem": f"Câu đạt lô 1 #{i + 1}: Tính {i + 1} + 1?",
                                            "options": [
                                                str(i + 2),
                                                str(i + 3),
                                                str(i + 4),
                                                str(i + 5),
                                            ],
                                            "answer": 0,
                                            "explanation": f"{i + 1} + 1 = {i + 2}.",
                                            "solutionSteps": [
                                                "Xác định dữ kiện và yêu cầu trong đề bài mẫu.",
                                                "Đối chiếu dữ kiện, tính toán và kết luận.",
                                            ],
                                            "evidenceIds": [],
                                        }
                                        for i in range(slot_count)
                                    ]
                                },
                            }
                        }
                    ],
                }
            # Lô 2 cố tình lặp mãi lỗi trùng phương án (loop vô hạn nếu không có chặn lặp/trần lô)
            attempt_n = calls_per_batch[2]
            return {
                "providerFamily": "agy_fast",
                "model": "gemini-4-hydrogen-medium",
                "tool_calls": [
                    {
                        "function": {
                            "name": "check_exam",
                            "arguments": {
                                "questions": [
                                    {
                                        "stem": f"Câu kẹt lô 2 lần {attempt_n} #{i + 1}?",
                                        "options": ["Trùng", "Trùng", "C", "D"],
                                        "answer": 0,
                                        "explanation": "Lỗi trùng phương án.",
                                        "solutionSteps": [
                                            "Xác định dữ kiện và yêu cầu trong đề bài mẫu.",
                                            "Đối chiếu dữ kiện, tính toán và kết luận.",
                                        ],
                                        "evidenceIds": [],
                                    }
                                    for i in range(slot_count)
                                ]
                            },
                        }
                    }
                ],
            }
        if purpose == "blind_content_check":
            data = json.loads(body["messages"][1]["content"])
            reviews = []
            for i, q in enumerate(data["questions"]):
                opts = list(q.get("options") or [])
                expected_val = str(i + 2)
                ans_idx = 0
                for j, opt in enumerate(opts):
                    opt_text = (
                        str(opt.get("text") if isinstance(opt, dict) else opt)
                        .split(".", 1)[-1]
                        .strip()
                    )
                    if opt_text == expected_val:
                        ans_idx = j
                        break
                reviews.append(
                    {
                        "ordinal": i,
                        "answer": ans_idx,
                        "observedLevel": "Nhận biết",
                        "supported": True,
                        "topicMatches": True,
                        "uncertain": False,
                        "optionVerdicts": [
                            "correct" if j == ans_idx else "incorrect" for j in range(4)
                        ],
                        "duplicateWith": [],
                        "duplicateUncertain": False,
                        "reason": "Khớp.",
                        "solution": "Tính trực tiếp.",
                    }
                )
            return {
                "providerFamily": "deepseek_chat",
                "model": "deepseek-v4.1-flash",
                "content": json.dumps({"reviews": reviews}, ensure_ascii=False),
            }
        data_exp = json.loads(body["messages"][1]["content"])
        q_count = len(data_exp.get("questions") or [])
        return {
            "content": json.dumps(
                {
                    "reviews": [
                        {"ordinal": i, "consistent": True, "reason": "OK."} for i in range(q_count)
                    ]
                },
                ensure_ascii=False,
            )
        }

    res = asyncio.run(
        run_chunked_matrix_agent(
            job,
            stuck_second_batch_call,
            lambda *_a, **_kw: None,
            budget=budget,
            max_batch_calls=5,
        )
    )
    assert res["status"] in {"batch_budget_exceeded", "loop_guard_stopped"}
    # Lô 1 (6 câu) được bảo toàn đầy đủ, không trùng lặp; lô 2 không đốt hết ngân sách 30 lượt
    assert res["passedCount"] == 6
    assert len(res["partialQuestions"]) == 6
    assert budget.calls < budget.max_calls
    assert calls_per_batch[2] <= 5
    assert res["timings"]["firstQuestionSeconds"] is not None
    assert len(res["timings"]["batchTimings"]) == 2
    assert res["timings"]["batchTimings"][0]["status"] == "ready_for_teacher_review"


def test_be07_agy_cli_non_streaming_cancel_taskkill_and_streaming_stall(
    tmp_path, monkeypatch
) -> None:
    fake_exe = tmp_path / "agy.exe"
    fake_exe.write_text("", encoding="utf-8")
    monkeypatch.setattr(agy_cli_model, "_is_windows", lambda: True)

    killed_cmds: list[list[str]] = []

    def fake_subprocess_run(cmd, **_kwargs):
        killed_cmds.append(list(cmd))
        return SimpleNamespace(returncode=0, stdout=b"", stderr=b"")

    monkeypatch.setattr(agy_cli_model.subprocess, "run", fake_subprocess_run)

    # 1. Non-streaming AGY hủy được bằng task.cancel() và gọi taskkill /F /T /PID
    class HangingProcess:
        def __init__(self, pid: int):
            self.pid = pid
            self.returncode: int | None = None
            self.killed = False

        async def communicate(self, _input=None):
            await asyncio.sleep(30)
            return b"", b""

        def kill(self):
            self.killed = True
            self.returncode = -9

        async def wait(self):
            self.returncode = self.returncode if self.returncode is not None else -9
            return self.returncode

    captured_cmds: list[list[str]] = []

    async def fake_spawn(*cmd, **_kwargs):
        captured_cmds.append(list(cmd))
        return HangingProcess(pid=42424)

    monkeypatch.setattr(agy_cli_model.asyncio, "create_subprocess_exec", fake_spawn)

    async def run_cancel():
        model = AgyCliModel(
            RunLog(tmp_path / "agy-cancel"),
            custom_path=str(fake_exe),
            budget=ExtendedCallBudget(max_calls=5, seconds=30),
        )
        task = asyncio.create_task(
            model("chat", {"messages": [{"role": "user", "content": "Xin chào"}]})
        )
        await asyncio.sleep(0.05)
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task

    asyncio.run(run_cancel())
    assert ["taskkill", "/F", "/T", "/PID", "42424"] in killed_cmds

    # 2. Non-streaming AGY tôn trọng budget.remaining() và diệt cây tiến trình khi timeout
    killed_cmds.clear()
    captured_cmds.clear()

    async def run_budget_timeout():
        tight_budget = ExtendedCallBudget(max_calls=5, seconds=0.6)
        model = AgyCliModel(
            RunLog(tmp_path / "agy-timeout"),
            custom_path=str(fake_exe),
            budget=tight_budget,
            timeout_seconds=180,
        )
        with pytest.raises(AIError) as err:
            await model("chat", {"messages": [{"role": "user", "content": "Hết hạn"}]})
        return err.value

    timeout_err = asyncio.run(run_budget_timeout())
    assert timeout_err.code == "provider_timeout"
    assert "--print-timeout" in captured_cmds[0]
    pt_idx = captured_cmds[0].index("--print-timeout")
    assert captured_cmds[0][pt_idx + 1] == "1s"
    assert ["taskkill", "/F", "/T", "/PID", "42424"] in killed_cmds

    # 3. Streaming stall timeout: ngưng tiến triển sau 1 dòng -> diệt tiến trình trước timeout tổng
    killed_cmds.clear()

    class StalledStreamStdin:
        def write(self, _data):
            pass

        async def drain(self):
            pass

        def close(self):
            pass

    class StalledStreamStdout:
        def __init__(self):
            self.sent_first = False

        async def readline(self):
            if not self.sent_first:
                self.sent_first = True
                return (json.dumps({"delta": "Đang mở đầu..."}) + "\n").encode("utf-8")
            await asyncio.sleep(30)
            return b""

    class StalledStreamStderr:
        async def read(self):
            await asyncio.sleep(30)
            return b""

    class StalledStreamProcess:
        def __init__(self, pid: int):
            self.pid = pid
            self.returncode: int | None = None
            self.stdin = StalledStreamStdin()
            self.stdout = StalledStreamStdout()
            self.stderr = StalledStreamStderr()

        def kill(self):
            self.returncode = -9

        async def wait(self):
            self.returncode = self.returncode if self.returncode is not None else -9
            return self.returncode

        async def communicate(self):
            return b"", b""

    async def fake_spawn_stream(*_cmd, **_kwargs):
        return StalledStreamProcess(pid=51515)

    monkeypatch.setattr(agy_cli_model.asyncio, "create_subprocess_exec", fake_spawn_stream)

    async def run_stall():
        model = AgyCliModel(
            RunLog(tmp_path / "agy-stall"),
            custom_path=str(fake_exe),
            timeout_seconds=30,
            idle_timeout_seconds=0.25,
        )
        t0 = time.perf_counter()
        with pytest.raises(AIError) as err:
            await model(
                "chat",
                {"messages": [{"role": "user", "content": "Kiểm tra treo stream"}]},
                stream=True,
            )
        return err.value, time.perf_counter() - t0

    stall_err, stall_elapsed = asyncio.run(run_stall())
    assert stall_err.code == "provider_timeout"
    assert stall_elapsed < 3.0
    assert ["taskkill", "/F", "/T", "/PID", "51515"] in killed_cmds


@pytest.mark.parametrize("while_sending", [False, True], ids=["await-model", "send-progress"])
def test_disconnect_during_generation_cancels_all_active_batches(tmp_path, while_sending):
    store, exam_id = _make_store_and_exam(tmp_path, "disconnect")

    async def simulate():
        running = set()
        started = asyncio.Event()
        sending = asyncio.Event()
        calls = []

        async def model(purpose, body):
            calls.append(purpose)
            if purpose == M03_EXAM_BLUEPRINT:
                return {"content": _planning_reply(22)}
            assert purpose in {M04_GEN_STANDARD, M05_GEN_HARD}
            task = asyncio.current_task()
            running.add(task)
            if len(running) == 2:
                started.set()
            try:
                await asyncio.Event().wait()
            finally:
                running.remove(task)

        app = FastAPI()
        register_auto_create_routes(
            app, deps=AutoCreateDeps(store=store, agent_call=model, directory=tmp_path / "logs")
        )
        body = json.dumps(
            {"prompt": "Soạn đề Toán 10 gồm 22 câu", "consentGiven": True, "expectedRevision": 1}
        ).encode()
        body_sent = False

        async def receive():
            nonlocal body_sent
            if not body_sent:
                body_sent = True
                return {"type": "http.request", "body": body}
            await started.wait()
            if while_sending:
                await sending.wait()
            return {"type": "http.disconnect"}

        messages = []

        async def send(message):
            messages.append(message)
            if while_sending and b"event: batch_started" in message.get("body", b""):
                sending.set()
                await asyncio.Event().wait()

        await asyncio.wait_for(
            app(
                {
                    "type": "http",
                    "asgi": {"version": "3.0", "spec_version": "2.3"},
                    "http_version": "1.1",
                    "method": "POST",
                    "scheme": "http",
                    "path": f"/api/exams/{exam_id}/agent/auto-create",
                    "query_string": b"",
                    "headers": [(b"content-type", b"application/json")],
                },
                receive,
                send,
            ),
            timeout=5,
        )
        assert messages[0]["status"] == 200 and started.is_set(), messages
        assert not running, "Đã ngắt HTTP nhưng các lô vẫn giữ yêu cầu AI"
        assert M06_BLIND_SOLVE not in calls

    asyncio.run(simulate())
    exam = store.get("state")["value"]["exams"][0]
    assert exam["revision"] == 1 and exam["questions"] == []


def test_be07_deepseek_passes_budget_remaining_as_http_timeout(tmp_path) -> None:
    seen_timeouts: list[float] = []

    def respond(request: httpx.Request) -> httpx.Response:
        to = request.extensions.get("timeout") or {}
        if isinstance(to, dict) and to.get("read") is not None:
            seen_timeouts.append(float(to["read"]))
        body = json.loads(request.content)
        if body.get("stream"):
            chunk = {
                "model": "deepseek-v4.1-flash",
                "choices": [{"delta": {"content": "OK"}, "finish_reason": None}],
            }
            return httpx.Response(200, text=f"data: {json.dumps(chunk)}\n\ndata: [DONE]\n\n")
        return httpx.Response(
            200,
            json={
                "model": "deepseek-v4.1-flash",
                "choices": [
                    {"finish_reason": "stop", "message": {"role": "assistant", "content": "OK"}}
                ],
                "usage": {"prompt_tokens": 5, "completion_tokens": 2},
            },
        )

    async def run_ds():
        budget = ExtendedCallBudget(max_calls=10, seconds=12.0)
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            ds = DeepSeekModel(
                client,
                "sk-be07-timeout-fixture-0001",
                RunLog(tmp_path / "ds-timeout"),
                model="deepseek-v4.1-flash",
                base_url=DEEPSEEK_BASE_URL,
                budget=budget,
            )
            await ds("chat", {"messages": [{"role": "user", "content": "Hi"}]})
            _ = [ev async for ev in ds.stream_chat([{"role": "user", "content": "Hi"}])]

    asyncio.run(run_ds())
    assert len(seen_timeouts) == 2
    assert all(1.0 <= t <= 12.0 for t in seen_timeouts)
