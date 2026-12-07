"""Kiểm thử BE07: giải mù song song 16/22 câu, chống lặp timeout/no-progress và model preset."""

from __future__ import annotations

import asyncio
import json
from types import SimpleNamespace
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from mach_backend.agy_cli_model import (
    DEFAULT_AGY_FAST_MODEL,
    DEFAULT_AGY_ORCHESTRATOR_MODEL,
    resolve_agy_runtime_model,
)
from mach_backend.ai_contract import AIError
from mach_backend.ai_router import (
    M03_EXAM_BLUEPRINT,
    M04_GEN_STANDARD,
    M05_GEN_HARD,
    M06_BLIND_SOLVE,
    M09_SURGICAL_REPAIR,
    FixedTaskRouter,
    reset_shared_circuit_breaker,
)
from mach_backend.auto_create import (
    AUTO_BLIND_BATCH_MAX_SIZE,
    AUTO_CREATE_MAX_CONCURRENCY,
    AUTO_CREATE_MAX_REPAIR_ROUNDS,
    AutoCreateDeps,
    _build_auto_router,
    _phase1_plan_time_limit,
    _run_auto_independent_checks,
    register_auto_create_routes,
)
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


def _make_questions(count: int) -> list[dict]:
    return [
        {
            "id": f"q-{i}",
            "type": "mcq",
            "topic": "Hàm số",
            "level": 0,
            "points": round(10.0 / count, 2),
            "stem": f"Câu {i + 1}: Tính {i + 1} + 1?",
            "options": [str(i + 2), str(i + 3), str(i + 4), str(i + 5)],
            "answer": 0,
            "explanation": f"{i + 1} + 1 = {i + 2}.",
            "solutionSteps": [
                f"Bắt đầu từ số {i + 1}, cộng thêm một đơn vị.",
                f"Kết quả là {i + 2}, tương ứng phương án A.",
            ],
            "generatorProvider": "agy_fast",
            "generatorModel": DEFAULT_AGY_FAST_MODEL,
            "generatorFamily": "gemini",
        }
        for i in range(count)
    ]


def test_be07_constants_and_runtime_model_routing(tmp_path) -> None:
    assert DEFAULT_AGY_FAST_MODEL == "gemini-4-hydrogen-medium"
    assert DEFAULT_AGY_ORCHESTRATOR_MODEL == "gemini-4-hydrogen-medium"
    assert AUTO_CREATE_MAX_CONCURRENCY == 4
    assert AUTO_BLIND_BATCH_MAX_SIZE == 5

    assert (
        resolve_agy_runtime_model(
            DEFAULT_AGY_FAST_MODEL,
            tier="fast",
            time_preset="fast",
            explicit_fast_model=False,
        )
        == "gemini-4-hydrogen-low"
    )
    assert (
        resolve_agy_runtime_model(
            DEFAULT_AGY_FAST_MODEL,
            tier="fast",
            time_preset="fast",
            explicit_fast_model=True,
        )
        == "gemini-4-hydrogen-medium"
    )
    assert (
        resolve_agy_runtime_model(
            "gemini-4-neon-medium",
            tier="fast",
            time_preset="fast",
            explicit_fast_model=False,
        )
        == "gemini-4-neon-medium"
    )
    assert (
        resolve_agy_runtime_model(
            DEFAULT_AGY_FAST_MODEL,
            tier="fast",
            time_preset="standard",
            explicit_fast_model=False,
        )
        == "gemini-4-hydrogen-medium"
    )
    assert (
        resolve_agy_runtime_model(
            DEFAULT_AGY_ORCHESTRATOR_MODEL,
            tier="orchestrator",
            time_preset="fast",
            explicit_fast_model=False,
        )
        == "gemini-4-hydrogen-medium"
    )

    async def check_router():
        async with httpx.AsyncClient() as client:
            fast_prov = SimpleNamespace(
                agy_available=True,
                agy_custom_path="",
                agy_model=DEFAULT_AGY_ORCHESTRATOR_MODEL,
                agy_fast_model=DEFAULT_AGY_FAST_MODEL,
                agy_effort="medium",
                gemini_key="",
                gemini_free_tier=False,
                deepseek_key="",
                model="",
                provider_name="agy",
                extended_policy=ExtendedRunPolicy.from_preset("fast"),
            )
            r_fast, live_fast = _build_auto_router(
                client,
                RunLog(tmp_path / "r-fast"),
                fast_prov,
                budget=ExtendedCallBudget(12, 120),
            )
            assert live_fast and r_fast is not None
            assert r_fast.provider_models["agy_fast"] == "gemini-4-hydrogen-low"
            assert r_fast.provider_models["agy_orchestrator"] == DEFAULT_AGY_ORCHESTRATOR_MODEL

            std_prov = SimpleNamespace(
                **{
                    **fast_prov.__dict__,
                    "extended_policy": ExtendedRunPolicy.from_preset("standard"),
                }
            )
            r_std, _ = _build_auto_router(
                client,
                RunLog(tmp_path / "r-std"),
                std_prov,
                budget=ExtendedCallBudget(30, 300),
            )
            assert r_std is not None
            assert r_std.provider_models["agy_fast"] == DEFAULT_AGY_FAST_MODEL

    asyncio.run(check_router())


@pytest.mark.parametrize(
    "count,expected_batches",
    [(4, [4]), (16, [4, 4, 4, 4]), (22, [5, 5, 4, 4, 4])],
)
def test_be07_blind_solve_parallel_chunking_and_single_call_compat(
    count: int, expected_batches: list[int]
) -> None:
    questions = _make_questions(count)
    seen_batches: list[list[int]] = []
    in_flight = 0
    max_in_flight = 0

    async def fake_blind_call(purpose: str, body: dict):
        nonlocal in_flight, max_in_flight
        assert purpose == M06_BLIND_SOLVE
        payload = json.loads(body["messages"][1]["content"])
        items = payload["questions"]
        seen_batches.append([int(item["ordinal"]) for item in items])
        in_flight += 1
        max_in_flight = max(max_in_flight, in_flight)
        await asyncio.sleep(0.03)
        in_flight -= 1
        return {
            "providerFamily": "deepseek_chat",
            "model": "deepseek-v4.1-flash",
            "content": json.dumps(
                {
                    "reviews": [
                        {
                            "ordinal": int(item["ordinal"]),
                            "answer": 0,
                            "solution": "Đáp án A.",
                            "optionVerdicts": ["correct", "incorrect", "incorrect", "incorrect"],
                            "uncertain": False,
                        }
                        for item in items
                    ]
                },
                ensure_ascii=False,
            ),
        }

    budget = ExtendedCallBudget(30, 120)
    asyncio.run(
        _run_auto_independent_checks(
            questions,
            [],
            subject="Toán",
            grade="10",
            curriculum_mode="gdpt2018",
            generator_family="gemini",
            active_agent_call=fake_blind_call,
            router=None,
            has_live=True,
            budget=budget,
            record_model=lambda _m: None,
        )
    )

    assert sorted(len(batch) for batch in seen_batches) == sorted(expected_batches)
    flattened = sorted(o for batch in seen_batches for o in batch)
    assert flattened == list(range(count))
    if count <= AUTO_BLIND_BATCH_MAX_SIZE:
        assert len(seen_batches) == 1
        assert max_in_flight == 1
    else:
        assert max_in_flight == AUTO_CREATE_MAX_CONCURRENCY
    assert all(q["independentCheck"]["verdict"] == "matched" for q in questions)


def test_be07_simulated_timing_comparison_2_5_22_questions(tmp_path, monkeypatch) -> None:
    """So sánh thời gian mô phỏng trước (tuần tự/concurrency=3) vs sau (concurrency=4 + M06 //)."""
    import mach_backend.auto_create as auto_create_mod

    per_question_delay = 0.06

    def _run_sim(label: str, q_count: int) -> tuple[float, float, float, int]:
        store, exam_id = _make_store_and_exam(tmp_path, f"sim-{label}-{q_count}")
        provider = AgentGeneration(
            store,
            "qwen3:4b",
            tmp_path / f"agent-sim-{label}-{q_count}",
            job_status=lambda _j: SimpleNamespace(status="running", errorCode=None),
        )
        slots_data = [{"topic": "Hàm số", "type": "mcq", "level": i % 2} for i in range(q_count)]

        async def sim_ai(purpose: str, body: dict):
            if purpose == M03_EXAM_BLUEPRINT:
                await asyncio.sleep(0.01)
                return {
                    "providerFamily": "agy_fast",
                    "model": DEFAULT_AGY_FAST_MODEL,
                    "content": json.dumps({"slots": slots_data, "notes": "OK", "minutes": 45}),
                }
            if purpose in {M04_GEN_STANDARD, M05_GEN_HARD}:
                payload = json.loads(body["messages"][1]["content"])
                await asyncio.sleep(per_question_delay * len(payload["slots"]))
                return {
                    "providerFamily": "agy_fast",
                    "model": DEFAULT_AGY_FAST_MODEL,
                    "content": json.dumps(
                        {
                            "questions": [
                                {
                                    "stem": f"Câu {s['ordinal']}: Giá trị {s['ordinal']} + 1?",
                                    "options": [
                                        str(s["ordinal"] + 1),
                                        str(s["ordinal"] + 2),
                                        str(s["ordinal"] + 3),
                                        str(s["ordinal"] + 4),
                                    ],
                                    "answer": 0,
                                    "explanation": "Tính trực tiếp.",
                                    "solutionSteps": [
                                        "Thay các số đã cho vào phép cộng.",
                                        "Thực hiện phép cộng và đối chiếu với phương án A.",
                                    ],
                                    "rubric": [{"text": "Đúng", "points": s["points"]}],
                                }
                                for s in payload["slots"]
                            ]
                        },
                        ensure_ascii=False,
                    ),
                }
            if purpose == M06_BLIND_SOLVE:
                payload = json.loads(body["messages"][1]["content"])
                await asyncio.sleep(per_question_delay * len(payload["questions"]))
                return {
                    "providerFamily": "deepseek_chat",
                    "model": "deepseek-v4.1-flash",
                    "content": json.dumps(
                        {
                            "reviews": [
                                {
                                    "ordinal": int(item["ordinal"]),
                                    "answer": 0,
                                    "solution": "Khớp.",
                                    "optionVerdicts": [
                                        "correct",
                                        "incorrect",
                                        "incorrect",
                                        "incorrect",
                                    ],
                                    "uncertain": False,
                                }
                                for item in payload["questions"]
                            ]
                        },
                        ensure_ascii=False,
                    ),
                }
            raise AssertionError(f"Unexpected purpose: {purpose}")

        app = FastAPI()
        register_auto_create_routes(
            app,
            deps=AutoCreateDeps(
                store=store,
                provider=provider,
                agent_call=sim_ai,
                directory=tmp_path / f"logs-sim-{label}-{q_count}",
            ),
        )
        with TestClient(app) as client:
            res = client.post(
                f"/api/exams/{exam_id}/agent/auto-create",
                json={
                    "prompt": f"Soạn {q_count} câu trắc nghiệm Toán 10",
                    "expectedRevision": 1,
                    "consentGiven": True,
                },
            )
        assert res.status_code == 200, res.text
        events = _parse_sse(res.text)
        complete = next(p for name, p in events if name == "complete")
        assert complete["totalQuestions"] == q_count
        timings = complete["timings"]
        return (
            float(timings["swarmSeconds"]),
            float(timings["blindSolveSeconds"]),
            float(timings["elapsedSeconds"]),
            int(complete["stats"]["maxConcurrency"]),
        )

    after_2 = _run_sim("after", 2)
    after_5 = _run_sim("after", 5)
    after_22 = _run_sim("after", 22)

    assert after_2[3] == 4 and after_5[3] == 4 and after_22[3] == 4
    # Tỉ lệ tăng dần tự nhiên theo cỡ đề 2 -> 5 -> 22
    after_2_ai = after_2[0] + after_2[1]
    after_5_ai = after_5[0] + after_5[1]
    after_22_ai = after_22[0] + after_22[1]
    assert after_2[1] < after_5[1] < after_22[1]
    assert after_2_ai < after_5_ai < after_22_ai

    # Đối chứng Trước (concurrency=3, M06 đơn 1 lô 22 câu) vs Sau (concurrency=4, M06 song song)
    with monkeypatch.context() as mp:
        mp.setattr(auto_create_mod, "AUTO_CREATE_MAX_CONCURRENCY", 3)
        mp.setattr(auto_create_mod, "AUTO_BLIND_BATCH_MAX_SIZE", 60)
        before_22 = _run_sim("before", 22)

    assert before_22[3] == 3
    before_22_ai = before_22[0] + before_22[1]
    # Sau rút ngắn rõ rệt blindSolveSeconds cho 22 câu nhờ chia 5 lô chạy song song
    assert after_22[1] < before_22[1] * 0.55
    assert after_22_ai < before_22_ai * 0.65


@pytest.mark.parametrize("err_code", ["timeout", "provider_timeout", "call_budget"])
def test_be07_timeout_and_budget_errors_skip_double_retry(err_code: str) -> None:
    reset_shared_circuit_breaker()
    called: list[str] = []

    async def failing_ds(_purpose: str, _body: dict):
        called.append("deepseek_chat")
        raise AIError(err_code, "Quá hạn thời gian hoặc ngân sách.")

    async def forbidden_agy(_purpose: str, _body: dict):
        called.append("agy_fast")
        raise AssertionError("Không được gọi _same_family_fallback_order khi timeout/call_budget!")

    router = FixedTaskRouter(
        {"deepseek_chat": failing_ds, "agy_fast": forbidden_agy},
        provider_models={
            "deepseek_chat": "deepseek-v4.1-flash",
            "agy_fast": DEFAULT_AGY_FAST_MODEL,
        },
    )
    questions = _make_questions(2)
    budget = ExtendedCallBudget(10, 60)
    asyncio.run(
        _run_auto_independent_checks(
            questions,
            [],
            subject="Toán",
            grade="10",
            curriculum_mode="gdpt2018",
            generator_family="gemini",
            active_agent_call=None,
            router=router,
            has_live=True,
            budget=budget,
            record_model=lambda _m: None,
        )
    )
    assert called == ["deepseek_chat"]
    assert all(q["independentCheck"]["verdict"] == "inconclusive" for q in questions)
    assert all(
        q["independentCheck"]["provider"] in {"local_verifier", "local_arithmetic"}
        for q in questions
    )


def test_be07_near_deadline_skips_blind_ai_calls() -> None:
    called: list[str] = []

    async def should_not_call(_purpose: str, _body: dict):
        called.append("called")
        return {}

    router = FixedTaskRouter({"deepseek_chat": should_not_call})
    questions = _make_questions(2)
    near_budget = SimpleNamespace(
        near_deadline=lambda reserve_seconds=1.0: True,
        remaining=lambda: 0.5,
    )
    asyncio.run(
        _run_auto_independent_checks(
            questions,
            [],
            subject="Toán",
            grade="10",
            curriculum_mode="gdpt2018",
            generator_family="gemini",
            active_agent_call=None,
            router=router,
            has_live=True,
            budget=near_budget,  # type: ignore[arg-type]
            record_model=lambda _m: None,
        )
    )
    assert called == []
    assert all(q["independentCheck"]["verdict"] == "inconclusive" for q in questions)


def test_be07_provider_unconfigured_keeps_same_family_and_other_errors_strip_failed() -> None:
    reset_shared_circuit_breaker()
    # 1. provider_unconfigured -> giữ hành vi fallback cùng họ (sameFamilyFallback=True)
    agy_calls = 0

    async def agy_only(_purpose: str, body: dict):
        nonlocal agy_calls
        agy_calls += 1
        payload = json.loads(body["messages"][1]["content"])
        return {
            "model": DEFAULT_AGY_FAST_MODEL,
            "content": json.dumps(
                {
                    "reviews": [
                        {
                            "ordinal": int(item["ordinal"]),
                            "answer": 0,
                            "solution": "Cùng họ giải.",
                            "optionVerdicts": ["correct", "incorrect", "incorrect", "incorrect"],
                            "uncertain": False,
                        }
                        for item in payload["questions"]
                    ]
                }
            ),
        }

    single_router = FixedTaskRouter(
        {"agy_fast": agy_only},
        provider_models={"agy_fast": DEFAULT_AGY_FAST_MODEL},
    )
    qs_single = _make_questions(1)
    asyncio.run(
        _run_auto_independent_checks(
            qs_single,
            [],
            subject="Toán",
            grade="10",
            curriculum_mode="gdpt2018",
            generator_family="gemini",
            active_agent_call=None,
            router=single_router,
            has_live=True,
            budget=ExtendedCallBudget(10, 60),
            record_model=lambda _m: None,
        )
    )
    assert agy_calls == 1
    assert qs_single[0]["independentCheck"]["sameFamilyFallback"] is True

    # 2. Lỗi FALLBACK_ERROR_CODES khác -> loại kênh vừa lỗi trước khi fallback
    reset_shared_circuit_breaker()
    trace: list[str] = []

    async def fail_ds(_purpose: str, _body: dict):
        trace.append("deepseek_chat")
        raise AIError("provider_unavailable", "Kênh DeepSeek tạm lỗi.")

    async def ok_agy(purpose: str, body: dict):
        trace.append("agy_fast")
        return await agy_only(purpose, body)

    mixed_router = FixedTaskRouter(
        {"deepseek_chat": fail_ds, "agy_fast": ok_agy},
        provider_models={
            "deepseek_chat": "deepseek-v4.1-flash",
            "agy_fast": DEFAULT_AGY_FAST_MODEL,
        },
    )
    qs_mixed = _make_questions(1)
    asyncio.run(
        _run_auto_independent_checks(
            qs_mixed,
            [],
            subject="Toán",
            grade="10",
            curriculum_mode="gdpt2018",
            generator_family="gemini",
            active_agent_call=None,
            router=mixed_router,
            has_live=True,
            budget=ExtendedCallBudget(10, 60),
            record_model=lambda _m: None,
        )
    )
    # deepseek_chat chỉ bị gọi 1 lần, không bị gọi lại ở fallback!
    assert trace == ["deepseek_chat", "agy_fast"]
    assert qs_mixed[0]["independentCheck"]["sameFamilyFallback"] is True


def test_be07_repair_no_progress_breaks_early_and_summary_hides_timing_jargon(tmp_path) -> None:
    assert AUTO_CREATE_MAX_REPAIR_ROUNDS >= 2
    store, exam_id = _make_store_and_exam(tmp_path, "no-progress")
    provider = AgentGeneration(
        store,
        "qwen3:4b",
        tmp_path / "agent-np",
        job_status=lambda _j: SimpleNamespace(status="running", errorCode=None),
    )
    repair_calls = 0

    async def stuck_repair_ai(purpose: str, body: dict):
        nonlocal repair_calls
        if purpose == M03_EXAM_BLUEPRINT:
            return {
                "model": DEFAULT_AGY_ORCHESTRATOR_MODEL,
                "content": json.dumps(
                    {
                        "slots": [{"topic": "Hàm số", "type": "mcq", "level": 0} for _ in range(4)],
                        "notes": "OK",
                        "minutes": 45,
                    }
                ),
            }
        if purpose in {M04_GEN_STANDARD, M05_GEN_HARD}:
            payload = json.loads(body["messages"][1]["content"])
            return {
                "model": DEFAULT_AGY_FAST_MODEL,
                "content": json.dumps(
                    {
                        "questions": [
                            {
                                "stem": f"Câu {s['ordinal']}: Tính {s['ordinal']} + 1?",
                                # Cố ý trùng đáp án ở câu đầu
                                "options": (
                                    ["Trùng", "Trùng", "C", "D"]
                                    if s["ordinal"] == 1
                                    else [
                                        f"A{s['ordinal']}",
                                        f"B{s['ordinal']}",
                                        f"C{s['ordinal']}",
                                        f"D{s['ordinal']}",
                                    ]
                                ),
                                "answer": 0,
                                "explanation": "Giải.",
                                "solutionSteps": [
                                    "Xác định các số hạng trong biểu thức.",
                                    "Cộng các số hạng rồi đối chiếu các phương án.",
                                ],
                                "rubric": [{"text": "Đúng", "points": s["points"]}],
                            }
                            for s in payload["slots"]
                        ]
                    },
                    ensure_ascii=False,
                ),
            }
        if purpose == M09_SURGICAL_REPAIR:
            repair_calls += 1
            payload = json.loads(body["messages"][1]["content"])
            # Trả nguyên bản lỗi không tiến triển
            return {
                "model": DEFAULT_AGY_ORCHESTRATOR_MODEL,
                "content": json.dumps(
                    {"questions": [t["currentQuestion"] for t in payload["targets"]]},
                    ensure_ascii=False,
                ),
            }
        raise AssertionError(f"Unexpected: {purpose}")

    app = FastAPI()
    register_auto_create_routes(
        app,
        deps=AutoCreateDeps(
            store=store,
            provider=provider,
            agent_call=stuck_repair_ai,
            directory=tmp_path / "logs-np",
        ),
    )
    with TestClient(app) as client:
        res = client.post(
            f"/api/exams/{exam_id}/agent/auto-create",
            json={
                "prompt": "Soạn 4 câu trắc nghiệm Toán 10",
                "expectedRevision": 1,
                "consentGiven": True,
            },
        )
    events = _parse_sse(res.text)
    assert repair_calls == 1
    assert events[-1][0] == "error"
    assert events[-1][1]["code"] == "verification_failed"
    assert events[-1][1]["stoppedReason"] == "stopped_no_progress"
    goal_done = next(
        p
        for n, p in events
        if n == "step" and p.get("phase") == "goal" and p.get("status") == "done"
    )
    assert goal_done["repairRounds"] == 1
    assert goal_done["stoppedReason"] == "stopped_no_progress"

    # Kiểm tra summary_text sạch jargon kỹ thuật nhưng vẫn giữ stats
    store2, exam_id2 = _make_store_and_exam(tmp_path, "clean-summary")
    provider2 = AgentGeneration(
        store2,
        "qwen3:4b",
        tmp_path / "agent-clean",
        job_status=lambda _j: SimpleNamespace(status="running", errorCode=None),
    )

    async def ok_ai(purpose: str, body: dict):
        if purpose == M03_EXAM_BLUEPRINT:
            return {
                "model": DEFAULT_AGY_ORCHESTRATOR_MODEL,
                "content": json.dumps(
                    {
                        "slots": [{"topic": "Hàm số", "type": "mcq", "level": 0} for _ in range(2)],
                        "notes": "OK",
                        "minutes": 15,
                    }
                ),
            }
        if purpose in {M04_GEN_STANDARD, M05_GEN_HARD}:
            payload = json.loads(body["messages"][1]["content"])
            return {
                "model": DEFAULT_AGY_FAST_MODEL,
                "content": json.dumps(
                    {
                        "questions": [
                            {
                                "stem": f"Câu {s['ordinal']}: Tính {s['ordinal']} + 1?",
                                "options": [
                                    f"A{s['ordinal']}",
                                    f"B{s['ordinal']}",
                                    f"C{s['ordinal']}",
                                    f"D{s['ordinal']}",
                                ],
                                "answer": 0,
                                "explanation": "Tính trực tiếp.",
                                "solutionSteps": [
                                    "Thay các số đã cho vào phép cộng.",
                                    "Thực hiện phép cộng và đối chiếu với phương án A.",
                                ],
                                "rubric": [{"text": "Đúng", "points": s["points"]}],
                            }
                            for s in payload["slots"]
                        ]
                    },
                    ensure_ascii=False,
                ),
            }
        if purpose == M06_BLIND_SOLVE:
            payload = json.loads(body["messages"][1]["content"])
            return {
                "providerFamily": "deepseek_chat",
                "model": "deepseek-v4.1-flash",
                "content": json.dumps(
                    {
                        "reviews": [
                            {
                                "ordinal": int(item["ordinal"]),
                                "answer": 0,
                                "solution": "Khớp.",
                                "optionVerdicts": [
                                    "correct",
                                    "incorrect",
                                    "incorrect",
                                    "incorrect",
                                ],
                                "uncertain": False,
                            }
                            for item in payload["questions"]
                        ]
                    }
                ),
            }
        raise AssertionError(f"Unexpected: {purpose}")

    app2 = FastAPI()
    register_auto_create_routes(
        app2,
        deps=AutoCreateDeps(
            store=store2,
            provider=provider2,
            agent_call=ok_ai,
            directory=tmp_path / "logs-clean",
        ),
    )
    with TestClient(app2) as client:
        res2 = client.post(
            f"/api/exams/{exam_id2}/agent/auto-create",
            json={
                "prompt": "Soạn 2 câu trắc nghiệm Toán 10",
                "expectedRevision": 1,
                "consentGiven": True,
            },
        )
    complete2 = _parse_sse(res2.text)[-1][1]
    assert "vòng tự sửa" not in complete2["message"]
    assert "elapsedSeconds" in complete2["stats"]
    assert "repairRounds" in complete2["stats"]
    assert "batchTimings" in complete2["stats"]


def test_be07_phase1_fast_plan_limit_and_repair_continues_when_progressing(tmp_path) -> None:
    assert _phase1_plan_time_limit("fast", 300.0) == 35.0
    assert _phase1_plan_time_limit("fast", 120.0) == 24.0
    assert _phase1_plan_time_limit("standard", 300.0) == 75.0

    store, exam_id = _make_store_and_exam(tmp_path, "progress-repair")
    provider = AgentGeneration(
        store,
        "qwen3:4b",
        tmp_path / "agent-progress",
        job_status=lambda _j: SimpleNamespace(status="running", errorCode=None),
    )
    repair_round = 0

    async def progressive_repair_ai(purpose: str, body: dict):
        nonlocal repair_round
        if purpose == M03_EXAM_BLUEPRINT:
            return {
                "model": DEFAULT_AGY_ORCHESTRATOR_MODEL,
                "content": json.dumps(
                    {
                        "slots": [{"topic": "Hàm số", "type": "mcq", "level": 0} for _ in range(4)],
                        "notes": "OK",
                        "minutes": 30,
                    }
                ),
            }
        if purpose in {M04_GEN_STANDARD, M05_GEN_HARD}:
            payload = json.loads(body["messages"][1]["content"])
            return {
                "model": DEFAULT_AGY_FAST_MODEL,
                "content": json.dumps(
                    {
                        "questions": [
                            {
                                "stem": f"Câu {s['ordinal']}: Tính {s['ordinal']} + 1?",
                                # Cố ý tạo lỗi ở 2 câu (ordinal 1 và 2)
                                "options": (
                                    ["Trùng", "Trùng", "C", "D"]
                                    if s["ordinal"] in {1, 2}
                                    else [
                                        f"A{s['ordinal']}",
                                        f"B{s['ordinal']}",
                                        f"C{s['ordinal']}",
                                        f"D{s['ordinal']}",
                                    ]
                                ),
                                "answer": 0,
                                "explanation": "Giải.",
                                "solutionSteps": [
                                    "Xác định các số hạng trong biểu thức.",
                                    "Cộng các số hạng rồi đối chiếu các phương án.",
                                ],
                                "rubric": [{"text": "Đúng", "points": s["points"]}],
                            }
                            for s in payload["slots"]
                        ]
                    },
                    ensure_ascii=False,
                ),
            }
        if purpose == M09_SURGICAL_REPAIR:
            repair_round += 1
            payload = json.loads(body["messages"][1]["content"])
            fixed = []
            for target in payload["targets"]:
                q = dict(target["currentQuestion"])
                ord_idx = int(target["ordinal"])
                # Vòng 1 sửa xong câu 0 (giảm lỗi 2 -> 1); vòng 2 sửa nốt câu 1
                if repair_round == 1 and ord_idx == 1:
                    fixed.append(q)
                else:
                    q["options"] = [f"A-{ord_idx}", f"B-{ord_idx}", f"C-{ord_idx}", f"D-{ord_idx}"]
                    fixed.append(q)
            return {
                "model": DEFAULT_AGY_ORCHESTRATOR_MODEL,
                "content": json.dumps({"questions": fixed}, ensure_ascii=False),
            }
        if purpose == M06_BLIND_SOLVE:
            payload = json.loads(body["messages"][1]["content"])
            return {
                "providerFamily": "deepseek_chat",
                "model": "deepseek-v4.1-flash",
                "content": json.dumps(
                    {
                        "reviews": [
                            {
                                "ordinal": int(item["ordinal"]),
                                "answer": 0,
                                "solution": "Khớp.",
                                "optionVerdicts": [
                                    "correct",
                                    "incorrect",
                                    "incorrect",
                                    "incorrect",
                                ],
                                "uncertain": False,
                            }
                            for item in payload["questions"]
                        ]
                    }
                ),
            }
        raise AssertionError(f"Unexpected: {purpose}")

    app = FastAPI()
    register_auto_create_routes(
        app,
        deps=AutoCreateDeps(
            store=store,
            provider=provider,
            agent_call=progressive_repair_ai,
            directory=tmp_path / "logs-progress",
        ),
    )
    with TestClient(app) as client:
        res = client.post(
            f"/api/exams/{exam_id}/agent/auto-create",
            json={
                "prompt": "Soạn 4 câu trắc nghiệm Toán 10",
                "expectedRevision": 1,
                "consentGiven": True,
            },
        )
    events = _parse_sse(res.text)
    assert repair_round == 2
    assert events[-1][0] == "complete"
    assert events[-1][1]["stats"]["repairRounds"] == 2
