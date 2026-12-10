"""Kiểm thử BE06: kiểm chéo hai chiều theo họ model thực tế, metadata từng câu và báo cáo lệch."""

from __future__ import annotations

import asyncio
import json
import os
from types import SimpleNamespace
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient

from mach_backend import agy_cli_model
from mach_backend.ai_questions import (
    ExamSlot,
    GenerateJob,
    IndependentCheck,
    evaluate_independent_check,
    infer_model_family,
)
from mach_backend.ai_router import (
    M03_EXAM_BLUEPRINT,
    M04_GEN_STANDARD,
    M05_GEN_HARD,
    M06_BLIND_SOLVE,
    FixedTaskRouter,
    reset_shared_circuit_breaker,
)
from mach_backend.auto_create import (
    AutoCreateDeps,
    _run_auto_independent_checks,
    _same_family_fallback_order,
    register_auto_create_routes,
    verify_auto_questions,
)
from mach_backend.local_workspace import create_app
from mach_backend.matrix_agent import run_matrix_agent
from mach_backend.poc_matrix import RunLog
from mach_backend.share_snapshot import snapshot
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


def test_router_infers_actual_model_family_and_blocks_two_hydrogen_ports(tmp_path) -> None:
    reset_shared_circuit_breaker()
    events: list[dict] = []
    log = RunLog(tmp_path / "be06-router", on_event=events.append)
    called: list[str] = []

    def mk_provider(name: str, served_model: str):
        async def _fn(_purpose: str, _body: dict):
            called.append(name)
            return {"content": '{"reviews":[]}', "model": served_model}

        return _fn

    # 1. Hai cổng khác nhau (agy_fast & gateway_cross) cùng chạy Hydrogen -> cùng họ gemini
    router = FixedTaskRouter(
        {
            "agy_fast": mk_provider("agy_fast", "gemini-4-hydrogen-medium"),
            "gemini_flash": mk_provider("gemini_flash", "gemini-4-hydrogen"),
            "gateway_cross": mk_provider("gateway_cross", "gemini-4-hydrogen"),
            "deepseek_chat": mk_provider("deepseek_chat", "deepseek-v4.1-flash"),
            "ollama": mk_provider("ollama", "qwen3:8b"),
        },
        log=log,
        provider_models={
            "agy_fast": "gemini-4-hydrogen-medium",
            "gemini_flash": "gemini-4-hydrogen",
            "gateway_cross": "gemini-4-hydrogen",
            "deepseek_chat": "deepseek-v4.1-flash",
            "ollama": "qwen3:8b",
        },
    )
    chain_from_agy = router.candidate_chain(
        M06_BLIND_SOLVE,
        generator_family="agy_fast",
        generator_model="gemini-4-hydrogen-medium",
    )
    assert "agy_fast" not in chain_from_agy
    assert "gemini_flash" not in chain_from_agy
    assert "gateway_cross" not in chain_from_agy
    assert chain_from_agy[0] == "deepseek_chat"

    # Chiều ngược: DeepSeek v4.1 Flash -> chọn AGY/Gemini (loại DeepSeek)
    chain_from_ds = router.candidate_chain(
        M06_BLIND_SOLVE,
        generator_family="deepseek_chat",
        generator_model="deepseek-v4.1-flash",
    )
    assert "deepseek_chat" not in chain_from_ds
    assert [p for p in chain_from_ds if p in router.providers][0] == "agy_fast"

    # 2. Kiểm tra runtime khi gateway_cross không khai báo trước model nhưng trả về Hydrogen:
    # router phát hiện cùng họ gemini, ghi log same_model_family và chuyển sang deepseek_chat.
    called.clear()
    runtime_router = FixedTaskRouter(
        {
            "gateway_cross": mk_provider("gateway_cross", "gemini-4-hydrogen"),
            "deepseek_chat": mk_provider("deepseek_chat", "deepseek-v4.1-flash"),
        },
        log=log,
    )
    res_cross = asyncio.run(
        runtime_router(
            M06_BLIND_SOLVE,
            {"messages": []},
            generator_family="agy_fast",
            generator_model="gemini-4-hydrogen-medium",
            provider_order=(),
        )
    )
    assert res_cross["providerFamily"] == "deepseek_chat"
    assert res_cross["modelFamily"] == "deepseek"
    assert res_cross["generatorFamily"] == "gemini"
    assert res_cross["crossFamily"] is True
    assert res_cross["sameFamilyFallback"] is False

    # 3. Khi cổng duy nhất trả về cùng họ Hydrogen -> gắn cờ tường minh sameFamilyFallback=True
    same_only_router = FixedTaskRouter(
        {"gateway_cross": mk_provider("gateway_cross", "gemini-4-hydrogen")},
        log=log,
    )
    res_same = asyncio.run(
        same_only_router(
            M06_BLIND_SOLVE,
            {"messages": []},
            generator_family="agy_fast",
            generator_model="gemini-4-hydrogen-medium",
        )
    )
    assert res_same["providerFamily"] == "gateway_cross"
    assert res_same["modelFamily"] == "gemini"
    assert res_same["generatorFamily"] == "gemini"
    assert res_same["crossFamily"] is False
    assert res_same["sameFamilyFallback"] is True


def test_be06_bidirectional_per_question_cross_family_without_last_gen_race() -> None:
    reset_shared_circuit_breaker()
    blind_calls: list[tuple[str, list[int]]] = []

    async def call_agy(purpose: str, body: dict):
        assert purpose == M06_BLIND_SOLVE
        payload = json.loads(body["messages"][1]["content"])
        ords = [int(item["ordinal"]) for item in payload["questions"]]
        blind_calls.append(("agy_fast", ords))
        return {
            "model": "gemini-4-hydrogen-medium",
            "content": json.dumps(
                {
                    "reviews": [
                        {
                            "ordinal": o,
                            "answer": 1,
                            "solution": "Giải độc lập bởi AGY Hydrogen -> chọn B.",
                            "optionVerdicts": ["incorrect", "correct", "incorrect", "incorrect"],
                            "uncertain": False,
                        }
                        for o in ords
                    ]
                },
                ensure_ascii=False,
            ),
        }

    async def call_deepseek(purpose: str, body: dict):
        assert purpose == M06_BLIND_SOLVE
        payload = json.loads(body["messages"][1]["content"])
        ords = [int(item["ordinal"]) for item in payload["questions"]]
        blind_calls.append(("deepseek_chat", ords))
        return {
            "model": "deepseek-v4.1-flash",
            "content": json.dumps(
                {
                    "reviews": [
                        {
                            "ordinal": o,
                            "answer": 0,
                            "solution": "Giải độc lập bởi DeepSeek v4.1 Flash -> chọn A.",
                            "optionVerdicts": ["correct", "incorrect", "incorrect", "incorrect"],
                            "uncertain": False,
                        }
                        for o in ords
                    ]
                },
                ensure_ascii=False,
            ),
        }

    router = FixedTaskRouter(
        {"agy_fast": call_agy, "deepseek_chat": call_deepseek},
        provider_models={
            "agy_fast": "gemini-4-hydrogen-medium",
            "deepseek_chat": "deepseek-v4.1-flash",
        },
    )
    # Hai câu sinh song song từ hai họ khác nhau (câu 0 từ AGY/Gemini, câu 1 từ DeepSeek)
    questions = [
        {
            "id": "q-from-agy",
            "type": "mcq",
            "topic": "Hàm số",
            "level": 0,
            "points": 5.0,
            "stem": "Câu 1: 1 + 1 = ?",
            "options": ["2", "3", "4", "5"],
            "answer": 0,
            "explanation": "1 + 1 = 2.",
            "generatorProvider": "agy_fast",
            "generatorModel": "gemini-4-hydrogen-medium",
            "generatorFamily": "gemini",
        },
        {
            "id": "q-from-ds",
            "type": "mcq",
            "topic": "Đại số",
            "level": 1,
            "points": 5.0,
            "stem": "Câu 2: 2 + 2 = ?",
            "options": ["3", "4", "5", "6"],
            "answer": 1,
            "explanation": "2 + 2 = 4.",
            "generatorProvider": "deepseek_chat",
            "generatorModel": "deepseek-v4.1-flash",
            "generatorFamily": "deepseek",
        },
    ]

    recorded: list[str] = []
    budget = SimpleNamespace(remaining=lambda: 60.0)
    asyncio.run(
        _run_auto_independent_checks(
            questions,
            [],
            subject="Toán",
            grade="10",
            curriculum_mode="gdpt2018",
            active_agent_call=None,
            router=router,
            has_live=True,
            budget=budget,  # type: ignore[arg-type]
            record_model=lambda m: recorded.append(m) if m else None,
        )
    )

    # Câu 0 (AGY/Gemini) đi sang DeepSeek; Câu 1 (DeepSeek) đi sang AGY/Gemini
    assert ("deepseek_chat", [0]) in blind_calls
    assert ("agy_fast", [1]) in blind_calls

    ic0 = questions[0]["independentCheck"]
    assert ic0["provider"] == "deepseek_chat"
    assert ic0["model"] == "deepseek-v4.1-flash"
    assert ic0["modelFamily"] == "deepseek"
    assert ic0["generatorFamily"] == "gemini"
    assert ic0["crossFamily"] is True
    assert ic0["sameFamilyFallback"] is False
    assert ic0["verdict"] == "matched"

    ic1 = questions[1]["independentCheck"]
    assert ic1["provider"] == "agy_fast"
    assert ic1["model"] == "gemini-4-hydrogen-medium"
    assert ic1["modelFamily"] == "gemini"
    assert ic1["generatorFamily"] == "deepseek"
    assert ic1["crossFamily"] is True
    assert ic1["sameFamilyFallback"] is False
    assert ic1["verdict"] == "matched"


def test_be06_same_family_fallback_flag_and_mismatch_in_issue_report(tmp_path) -> None:
    reset_shared_circuit_breaker()

    # 1. Chỉ có 2 cổng cùng họ Hydrogen (agy_fast + gemini_flash) -> sameFamilyFallback=True
    async def hydrogen_blind(_purpose: str, body: dict):
        payload = json.loads(body["messages"][1]["content"])
        return {
            "model": "gemini-4-hydrogen",
            "content": json.dumps(
                {
                    "reviews": [
                        {
                            "ordinal": int(item["ordinal"]),
                            "answer": 1,  # cố ý lệch với đáp án lưu 0
                            "solution": "Giải lại ra B.",
                            "optionVerdicts": ["incorrect", "correct", "incorrect", "incorrect"],
                            "uncertain": False,
                        }
                        for item in payload["questions"]
                    ]
                },
                ensure_ascii=False,
            ),
        }

    two_hydrogen_router = FixedTaskRouter(
        {"agy_fast": hydrogen_blind, "gemini_flash": hydrogen_blind},
        provider_models={
            "agy_fast": "gemini-4-hydrogen-medium",
            "gemini_flash": "gemini-4-hydrogen",
        },
    )
    qs_same = [
        {
            "id": "q-same-1",
            "type": "mcq",
            "topic": "Hàm số",
            "level": 0,
            "points": 10.0,
            "stem": "Câu 1: Giá trị 2 + 2?",
            "options": ["3", "4", "5", "6"],
            "answer": 0,
            "explanation": "Ghi nhầm 3.",
            "rubric": [{"text": "Chọn đúng", "points": 10.0}],
            "generatorProvider": "agy_fast",
            "generatorModel": "gemini-4-hydrogen-medium",
            "generatorFamily": "gemini",
        }
    ]
    asyncio.run(
        _run_auto_independent_checks(
            qs_same,
            [],
            subject="Toán",
            grade="10",
            curriculum_mode="gdpt2018",
            active_agent_call=None,
            router=two_hydrogen_router,
            has_live=True,
            budget=SimpleNamespace(remaining=lambda: 60.0),  # type: ignore[arg-type]
            record_model=lambda _m: None,
        )
    )
    ic_same = qs_same[0]["independentCheck"]
    assert ic_same["modelFamily"] == "gemini"
    assert ic_same["generatorFamily"] == "gemini"
    assert ic_same["crossFamily"] is False
    assert ic_same["sameFamilyFallback"] is True
    assert ic_same["verdict"] == "mismatch"

    # verify_auto_questions báo lỗi independent_check_mismatch vào danh sách issues
    slots = [ExamSlot(type="mcq", topic="Hàm số", level=0, points=10.0)]
    issues = verify_auto_questions(qs_same, slots, subject="Toán", grade="10")
    assert any(iss["code"] == "independent_check_mismatch" for iss in issues)

    # 2. End-to-end SSE auto-create: lưu metadata từng câu + báo mismatch trong verify & complete
    store = WorkspaceStore(tmp_path / "ws-be06")
    exam_id = str(uuid4())
    store.put(
        "state",
        {
            "current": exam_id,
            "exams": [
                {
                    "id": exam_id,
                    "title": "Đề BE06",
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
    provider = AgentGeneration(
        store,
        "qwen3:4b",
        tmp_path / "agent-be06",
        job_status=lambda _j: SimpleNamespace(status="running", errorCode=None),
    )

    async def fake_auto_ai(purpose: str, body: dict):
        if purpose == M03_EXAM_BLUEPRINT:
            return {
                "providerFamily": "agy_fast",
                "model": "gemini-4-hydrogen-medium",
                "content": json.dumps(
                    {
                        "title": "Đề BE06",
                        "minutes": 45,
                        "matrix": [
                            {"topic": "Hàm số", "type": "mcq", "targets": [3, 2, 0, 0]},
                            {"topic": "Đại số", "type": "short", "targets": [0, 0, 1, 0]},
                        ],
                    },
                    ensure_ascii=False,
                ),
            }
        if purpose in {M04_GEN_STANDARD, M05_GEN_HARD}:
            payload = json.loads(body["messages"][1]["content"])
            is_hard = purpose == M05_GEN_HARD
            qs_out = []
            for s in payload["slots"]:
                ord_num = int(s["ordinal"])
                pts = float(s["points"])
                if s["type"] == "mcq":
                    qs_out.append(
                        {
                            "stem": f"Câu {ord_num}: Giá trị 1 + {ord_num} bằng?",
                            "options": [
                                str(1 + ord_num),
                                str(2 + ord_num),
                                str(3 + ord_num),
                                str(4 + ord_num),
                            ],
                            "answer": 0,
                            "explanation": f"1 + {ord_num} = {1 + ord_num}.",
                            "solutionSteps": [
                                "Xác định dữ kiện và yêu cầu trong đề bài mẫu.",
                                "Đối chiếu dữ kiện, tính toán và kết luận.",
                            ],
                            "rubric": [{"text": "Đúng", "points": pts}],
                        }
                    )
                elif s["type"] == "short":
                    qs_out.append(
                        {
                            "stem": f"Câu {ord_num}: Giá trị 2 + 2 bằng bao nhiêu?",
                            "options": [],
                            "answerText": "3",  # cố ý lưu sai để tạo mismatch
                            "explanation": "Ghi nhầm 3.",
                            "solutionSteps": [
                                "Xác định dữ kiện và yêu cầu trong đề bài mẫu.",
                                "Đối chiếu dữ kiện, tính toán và kết luận.",
                            ],
                            "rubric": [{"text": "Đúng", "points": pts}],
                        }
                    )
                elif s["type"] == "truefalse":
                    qs_out.append(
                        {
                            "stem": f"Câu {ord_num}: Xét các mệnh đề về y = x.",
                            "options": ["y(1)=1", "y(0)=2", "y(2)=2", "y(3)=9"],
                            "truthValues": [True, False, True, False],
                            "explanation": "Thay trực tiếp.",
                            "solutionSteps": [
                                "Xác định dữ kiện và yêu cầu trong đề bài mẫu.",
                                "Đối chiếu dữ kiện, tính toán và kết luận.",
                            ],
                            "rubric": [{"text": "Đúng", "points": pts}],
                        }
                    )
                else:
                    qs_out.append(
                        {
                            "stem": f"Câu {ord_num}: Giải phương trình x + 1 = 3.",
                            "options": [],
                            "answer": None,
                            "explanation": "x = 2.",
                            "solutionSteps": [
                                "Xác định dữ kiện và yêu cầu trong đề bài mẫu.",
                                "Đối chiếu dữ kiện, tính toán và kết luận.",
                            ],
                            "rubric": [{"text": "Giải đúng", "points": pts}],
                        }
                    )
            return {
                "providerFamily": "deepseek_chat" if is_hard else "agy_fast",
                "model": "deepseek-v4.1-flash" if is_hard else "gemini-4-hydrogen-medium",
                "content": json.dumps({"questions": qs_out}, ensure_ascii=False),
            }
        if purpose == M06_BLIND_SOLVE:
            payload = json.loads(body["messages"][1]["content"])
            items = payload["questions"]
            if all(item["type"] == "mcq" for item in items):
                return {
                    "providerFamily": "deepseek_chat",
                    "model": "deepseek-v4.1-flash",
                    "content": json.dumps(
                        {
                            "reviews": [
                                {
                                    "ordinal": item["ordinal"],
                                    "answer": 0,
                                    "solution": "Tính trực tiếp khớp phương án A.",
                                    "optionVerdicts": [
                                        "correct",
                                        "incorrect",
                                        "incorrect",
                                        "incorrect",
                                    ],
                                    "uncertain": False,
                                }
                                for item in items
                            ]
                        },
                        ensure_ascii=False,
                    ),
                }
            return {
                "providerFamily": "agy_orchestrator",
                "model": "gemini-4-hydrogen-medium",
                "content": json.dumps(
                    {
                        "reviews": [
                            {
                                "ordinal": item["ordinal"],
                                "answer": "4"
                                if item["type"] == "short"
                                else 0
                                if item["type"] == "mcq"
                                else [True, False, True, False]
                                if item["type"] == "truefalse"
                                else None,
                                "solution": "2 + 2 = 4.",
                                "optionVerdicts": (
                                    ["correct", "incorrect", "incorrect", "incorrect"]
                                    if item["type"] == "mcq"
                                    else []
                                ),
                                "uncertain": False,
                            }
                            for item in items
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
            agent_call=fake_auto_ai,
            directory=tmp_path / "logs-be06",
        ),
    )
    with TestClient(app) as client:
        res = client.post(
            f"/api/exams/{exam_id}/agent/auto-create",
            json={
                "prompt": (
                    "Soạn đề Toán 10 45 phút gồm trắc nghiệm, đúng sai, trả lời ngắn và tự luận"
                ),
                "expectedRevision": 1,
                "consentGiven": True,
            },
        )
        assert res.status_code == 200, res.text
        events = _parse_sse(res.text)
        verify_ev = [p for name, p in events if name == "verify"][-1]
        complete_ev = next(p for name, p in events if name == "complete")

        assert verify_ev["mismatchCount"] >= 1
        assert any(iss["code"] == "independent_check_mismatch" for iss in verify_ev["issues"])
        assert complete_ev["mismatchCount"] >= 1
        assert complete_ev["stats"]["mismatchCount"] == complete_ev["mismatchCount"]
        assert any(iss["code"] == "independent_check_mismatch" for iss in complete_ev["issues"])

        q0 = next(q for q in complete_ev["questions"] if q["type"] == "mcq")
        q_last = next(q for q in complete_ev["questions"] if q["type"] == "short")
        assert q0["generated"]["provider"] == "agy_fast"
        assert q0["generated"]["model"] == "gemini-4-hydrogen-medium"
        assert q0["generated"]["modelFamily"] == "gemini"
        assert q0["independentCheck"]["crossFamily"] is True
        assert q0["independentCheck"]["sameFamilyFallback"] is False
        assert q0["independentCheck"]["generatorFamily"] == "gemini"
        assert q0["independentCheck"]["modelFamily"] == "deepseek"

        assert q_last["generated"]["provider"] == "deepseek_chat"
        assert q_last["generated"]["model"] == "deepseek-v4.1-flash"
        assert q_last["generated"]["modelFamily"] == "deepseek"
        assert q_last["independentCheck"]["crossFamily"] is True
        assert q_last["independentCheck"]["sameFamilyFallback"] is False
        assert q_last["independentCheck"]["generatorFamily"] == "deepseek"
        assert q_last["independentCheck"]["modelFamily"] == "gemini"
        assert q_last["independentCheck"]["verdict"] == "mismatch"

    # 3. Tương thích ngược đề cũ & chia sẻ giáo viên vs học sinh
    legacy_ic = IndependentCheck.model_validate(
        {"provider": "deepseek", "model": "deepseek-chat", "answer": 0, "matched": True}
    )
    assert "crossFamily" not in legacy_ic.model_dump(mode="json")
    assert "sameFamilyFallback" not in legacy_ic.model_dump(mode="json")

    exam_for_share = {
        "id": exam_id,
        "revision": 2,
        "title": "Đề chia sẻ BE06",
        "subject": "Toán",
        "grade": "10",
        "minutes": 15,
        "questions": [q0, q_last],
        "data": [],
    }
    teacher_snap = snapshot(exam_for_share, True)
    student_snap = snapshot(exam_for_share, False)
    assert teacher_snap["questions"][0]["independentCheck"]["crossFamily"] is True
    assert teacher_snap["questions"][0]["independentCheck"]["generatorFamily"] == "gemini"
    assert "independentCheck" not in student_snap["questions"][0]
    assert "independentCheck" not in student_snap["questions"][1]


def test_be06_workspace_check_and_matrix_agent_preserve_per_question_cross_family(
    tmp_path, monkeypatch
) -> None:
    reset_shared_circuit_breaker()
    # A. workspace_check đọc generator meta từng câu và gắn sameFamilyFallback khi thiếu đối trọng
    exam_id, q1_id, q2_id = map(str, (uuid4(), uuid4(), uuid4()))
    q1 = {
        "id": q1_id,
        "v": 1,
        "type": "mcq",
        "stem": "Thủ đô của Việt Nam là thành phố nào?",
        "options": ["Hà Nội", "Huế", "Đà Nẵng", "Cần Thơ"],
        "answer": 0,
        "explanation": "Hà Nội là thủ đô.",
        "rubric": [{"text": "Đúng", "points": 5.0}],
        "generatorProvider": "deepseek_chat",
        "generatorModel": "deepseek-v4.1-flash",
        "generatorFamily": "deepseek",
    }
    q2 = {
        "id": q2_id,
        "v": 1,
        "type": "mcq",
        "stem": "Sông Hồng chảy qua thành phố nào sau đây?",
        "options": ["Hà Nội", "Cần Thơ", "Nha Trang", "Đà Lạt"],
        "answer": 0,
        "explanation": "Sông Hồng chảy qua Hà Nội.",
        "rubric": [{"text": "Đúng", "points": 5.0}],
        "generatorProvider": "agy_fast",
        "generatorModel": "gemini-4-hydrogen-medium",
        "generatorFamily": "gemini",
    }
    app = create_app(tmp_path / "ws-check-be06")
    app.state.store.put(
        "state",
        {
            "current": exam_id,
            "exams": [{"id": exam_id, "revision": 1, "questions": [q1, q2], "docs": []}],
        },
    )

    from mach_backend import workspace_check

    seen_check_providers: list[tuple[str, str]] = []

    def fake_build_router(client, log, provider, *, budget, cost_tracker=None):
        async def _call_agy(_p, body):
            data = json.loads(body["messages"][1]["content"])
            seen_check_providers.append(("agy_fast", data["question"]["questionId"]))
            return {
                "model": "gemini-4-hydrogen-medium",
                "content": json.dumps(
                    {
                        "jobId": data["jobId"],
                        "examId": data["examId"],
                        "baseRevision": data["baseRevision"],
                        "questionId": data["question"]["questionId"],
                        "questionVersion": data["question"]["questionVersion"],
                        "answer": 0,
                        "explanation": "AGY giải chọn A.",
                        "uncertain": False,
                        "evidence": [],
                        "optionVerdicts": ["correct", "incorrect", "incorrect", "incorrect"],
                    },
                    ensure_ascii=False,
                ),
            }

        return FixedTaskRouter(
            {"agy_fast": _call_agy},
            log=log,
            provider_models={"agy_fast": "gemini-4-hydrogen-medium"},
        )

    monkeypatch.setattr(workspace_check, "build_check_router_for_provider", fake_build_router)
    with TestClient(app, headers={"Origin": "http://testserver"}) as client:
        fp = client.get("/api/config").json()["fingerprint"]
        headers = {"Origin": "http://testserver", "X-PoC-Config": fp}
        # Câu 1 sinh từ DeepSeek -> AGY giải -> chéo họ thật (crossFamily=True)
        r1 = client.post(
            f"/api/exams/{exam_id}/questions/{q1_id}/check",
            headers=headers,
            json={"baseRevision": 1, "questionVersion": 1, "consent": True, "sources": []},
        )
        assert r1.status_code == 200, r1.text
        ic1 = r1.json()["independentCheck"]
        assert ic1["generatorFamily"] == "deepseek"
        assert ic1["modelFamily"] == "gemini"
        assert ic1["crossFamily"] is True
        assert ic1["sameFamilyFallback"] is False

        # Câu 2 sinh từ AGY/Gemini, chỉ có AGY -> fallback cùng họ (sameFamilyFallback=True)
        r2 = client.post(
            f"/api/exams/{exam_id}/questions/{q2_id}/check",
            headers=headers,
            json={"baseRevision": 1, "questionVersion": 1, "consent": True, "sources": []},
        )
        assert r2.status_code == 200, r2.text
        ic2 = r2.json()["independentCheck"]
        assert ic2["generatorFamily"] == "gemini"
        assert ic2["modelFamily"] == "gemini"
        assert ic2["crossFamily"] is False
        assert ic2["sameFamilyFallback"] is True

    # B. matrix_agent lưu metadata sinh từng câu và chuyển _generatorFamily sang lượt giải mù
    job = GenerateJob(
        jobId=uuid4(),
        ownerId="teacher-be06",
        examId=uuid4(),
        baseRevision=1,
        subject="Toán",
        grade="10",
        slots=(ExamSlot(type="mcq", topic="Hàm số", level=0, points=10.0),),
        sources=(),
        requireEvidence=False,
    )
    blind_meta_seen: list[tuple[str, str]] = []

    async def fake_matrix_call(purpose: str, body: dict):
        if purpose == "agent":
            if len(body["messages"]) == 2:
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
                                            "stem": "Hàm số y = 2x đồng biến hay nghịch biến?",
                                            "options": [
                                                "Đồng biến trên R",
                                                "Nghịch biến trên R",
                                                "Không đổi",
                                                "Vừa đồng biến vừa nghịch biến",
                                            ],
                                            "answer": 0,
                                            "explanation": "Hệ số góc a = 2 > 0 nên hàm đồng biến.",
                                            "solutionSteps": [
                                                "Xác định dữ kiện và yêu cầu trong đề bài mẫu.",
                                                "Đối chiếu dữ kiện, tính toán và kết luận.",
                                            ],
                                            "evidenceIds": [],
                                        }
                                    ]
                                },
                            }
                        }
                    ],
                }
            return {
                "providerFamily": "agy_fast",
                "model": "gemini-4-hydrogen-medium",
                "tool_calls": [{"function": {"name": "finish_exam", "arguments": {}}}],
            }
        if purpose == "blind_content_check":
            blind_meta_seen.append(
                (str(body.get("_generatorFamily") or ""), str(body.get("_generatorModel") or ""))
            )
            return {
                "providerFamily": "deepseek_chat",
                "model": "deepseek-v4.1-flash",
                "content": json.dumps(
                    {
                        "reviews": [
                            {
                                "ordinal": 0,
                                "answer": 0,
                                "observedLevel": "Nhận biết",
                                "supported": True,
                                "topicMatches": True,
                                "uncertain": False,
                                "optionVerdicts": [
                                    "correct",
                                    "incorrect",
                                    "incorrect",
                                    "incorrect",
                                ],
                                "duplicateWith": [],
                                "duplicateUncertain": False,
                                "reason": "Hệ số góc dương.",
                                "solution": "a = 2 > 0 nên đồng biến.",
                            }
                        ]
                    },
                    ensure_ascii=False,
                ),
            }
        return {
            "content": json.dumps(
                {"reviews": [{"ordinal": 0, "consistent": True, "reason": "Khớp."}]},
                ensure_ascii=False,
            )
        }

    matrix_res = asyncio.run(run_matrix_agent(job, fake_matrix_call, lambda *_a, **_kw: None))
    assert matrix_res["status"] == "ready_for_teacher_review"
    assert blind_meta_seen == [("gemini", "gemini-4-hydrogen-medium")]
    mq = matrix_res["proposal"]["questions"][0]
    assert mq["generatorProvider"] == "agy_fast"
    assert mq["generatorModel"] == "gemini-4-hydrogen-medium"
    assert mq["generatorFamily"] == "gemini"
    assert mq["independentCheck"]["modelFamily"] == "deepseek"
    assert mq["independentCheck"]["generatorFamily"] == "gemini"
    assert mq["independentCheck"]["crossFamily"] is True
    assert mq["independentCheck"]["sameFamilyFallback"] is False

    # Kiểm tra evaluate_independent_check trực tiếp với hai cổng Hydrogen
    same_h = evaluate_independent_check(
        q_type="mcq",
        saved_ans=0,
        checked_ans=0,
        solution="Cùng họ Hydrogen.",
        option_verdicts=("correct", "incorrect", "incorrect", "incorrect"),
        provider="gateway_cross",
        model="gemini-4-hydrogen",
        generator_family="agy_fast",
        generator_model="gemini-4-hydrogen-medium",
    )
    assert infer_model_family("gateway_cross", "gemini-4-hydrogen") == "gemini"
    assert same_h.crossFamily is False
    assert same_h.sameFamilyFallback is True


def test_be06_non_secret_agy_binary_probe(tmp_path, monkeypatch) -> None:
    # 1. Đầu dò thật an toàn cả khi máy/CI chưa cài agy
    real_detected = agy_cli_model.detect_agy_cli("")
    assert real_detected is None or (
        isinstance(real_detected, str)
        and os.path.basename(real_detected).casefold().startswith("agy")
    )

    # 2. Khi không có agy trên PATH và thư mục mặc định -> trả về None
    empty_dir = tmp_path / "no-agy"
    empty_dir.mkdir()
    monkeypatch.setattr(agy_cli_model, "_AGY_DETECT_CACHE", None)
    monkeypatch.delenv("AGY_CLI_PATH", raising=False)
    monkeypatch.delenv("ANTIGRAVITY_CLI_PATH", raising=False)
    monkeypatch.setenv("LOCALAPPDATA", str(empty_dir))
    monkeypatch.setenv("APPDATA", str(empty_dir))
    monkeypatch.setenv("ProgramFiles", str(empty_dir))
    monkeypatch.setenv("ProgramFiles(x86)", str(empty_dir))
    monkeypatch.setattr(agy_cli_model.shutil, "which", lambda _name: None)
    monkeypatch.setattr(agy_cli_model, "_windows_registry_agy_candidates", lambda: [])
    monkeypatch.setattr(agy_cli_model.Path, "home", classmethod(lambda cls: empty_dir))
    assert agy_cli_model.detect_agy_cli("") is None

    # 3. Ca dương tính: giả lập tệp nhị phân agy hợp lệ
    fake_bin = tmp_path / ("agy.cmd" if os.name == "nt" else "agy")
    fake_bin.write_text("@echo off\n", encoding="utf-8")
    detected_custom = agy_cli_model.detect_agy_cli(str(fake_bin))
    assert isinstance(detected_custom, str)
    assert os.path.basename(detected_custom).casefold().startswith("agy")

    monkeypatch.setattr(agy_cli_model, "_AGY_DETECT_CACHE", None)
    monkeypatch.setattr(agy_cli_model.shutil, "which", lambda _name: str(fake_bin))
    detected_which = agy_cli_model.detect_agy_cli("")
    assert isinstance(detected_which, str)
    assert os.path.basename(detected_which).casefold().startswith("agy")


def test_blind_solver_isolates_duplicate_and_malformed_reviews() -> None:
    questions = [
        {"stem": "Chọn phương án E.", "type": "mcq", "options": list("ABCDE"), "answer": 4}
        for _ in range(4)
    ]

    async def solve(_purpose, body):
        payload = json.loads(body["messages"][1]["content"])
        assert all("answer" not in q for q in payload["questions"])
        review = {
            "answer": 4,
            "optionVerdicts": ["incorrect"] * 4 + ["correct"],
            "solution": "Chọn E.",
            "uncertain": False,
        }
        return {
            "model": "deepseek-v4.1-flash",
            "providerFamily": "deepseek_chat",
            "reviews": [
                {**review, "ordinal": 0, "answer": 2},
                {**review, "ordinal": 0},
                {**review, "ordinal": 1, "optionVerdicts": [{"value": "incorrect"}] * 5},
                {**review, "ordinal": 2, "optionVerdicts": ["maybe"] * 5},
                {**review, "ordinal": 3},
            ],
        }

    asyncio.run(
        _run_auto_independent_checks(
            questions,
            [],
            subject="Toán",
            grade="5",
            curriculum_mode="gdpt2018",
            generator_family="gemini",
            active_agent_call=solve,
            router=None,
            has_live=True,
            budget=SimpleNamespace(),
            record_model=lambda _: None,
        )
    )
    assert [q["independentCheck"]["verdict"] for q in questions] == [
        "inconclusive",
        "inconclusive",
        "inconclusive",
        "matched",
    ]


def test_m06_skips_only_the_alias_of_the_same_agy_call():
    async def primary(purpose, body):
        return {}

    async def other(purpose, body):
        return {}

    router = FixedTaskRouter({"agy_orchestrator": primary, "agy": primary, "gemini_flash": other})
    assert _same_family_fallback_order(router) == ("agy_orchestrator", "gemini_flash")
    router = FixedTaskRouter({"agy_orchestrator": primary, "agy": other})
    assert _same_family_fallback_order(router) == ("agy_orchestrator", "agy")
    assert _same_family_fallback_order(FixedTaskRouter({"agy": primary})) == ("agy",)
