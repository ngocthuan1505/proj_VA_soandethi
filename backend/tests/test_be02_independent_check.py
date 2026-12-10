"""Kiểm thử nghiệm thu BE02: phân loại 3 mức giải mù độc lập (matched/mismatch/inconclusive)."""

from __future__ import annotations

import asyncio
import io
import json
from types import SimpleNamespace
from uuid import uuid4

from docx import Document
from fastapi import FastAPI
from fastapi.testclient import TestClient

from mach_backend.agy_cli_model import DEFAULT_AGY_FAST_MODEL
from mach_backend.ai_questions import (
    BlindQuestion,
    CheckJob,
    GenerateJob,
    IndependentCheck,
    evaluate_independent_check,
    infer_model_family,
    register_check_solver_meta,
    resolve_independent_verdict,
    short_answers_equivalent,
    validate_check,
)
from mach_backend.ai_router import (
    M03_EXAM_BLUEPRINT,
    M04_GEN_STANDARD,
    M05_GEN_HARD,
    M06_BLIND_SOLVE,
)
from mach_backend.auto_create import (
    AutoCreateDeps,
    _run_auto_independent_checks,
    register_auto_create_routes,
)
from mach_backend.export_preflight import audit_export_preflight
from mach_backend.latex_export import export_exam_latex
from mach_backend.local_documents import exam_html
from mach_backend.matrix_agent import run_matrix_agent
from mach_backend.share_snapshot import snapshot
from mach_backend.word_export import export_docx, export_inputs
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


def test_be02_infer_model_family_distinguishes_actual_model_from_wrapper_provider() -> None:
    assert infer_model_family("agy_orchestrator", "gemini-4-hydrogen-medium") == "gemini"
    assert infer_model_family("agy_orchestrator", "claude-sonnet-4-6") == "claude"
    assert infer_model_family("agy_fast", "gpt-4o-mini") == "openai"
    assert infer_model_family("deepseek_chat", "deepseek-chat") == "deepseek"
    assert infer_model_family("ollama", "qwen3:4b") == "qwen"
    assert infer_model_family("ollama", "llama3.2:3b") == "llama"
    assert infer_model_family("agy_fast", "") == "gemini"
    assert infer_model_family("local_verifier", "structural_check") == "local_verifier"


def test_be02_short_answers_equivalent_numeric_latex_percent_and_text() -> None:
    for candidate in (
        "0,5",
        "0.5",
        "0.50",
        "1/2",
        "2/4",
        "50%",
        r"$\frac{1}{2}$",
        r"\(\dfrac{1}{2}\)",
        r"$\tfrac{1}{2}$",
        r"$50\%$",
    ):
        assert short_answers_equivalent(candidate, "0,5"), f"Phải tương đương với 0,5: {candidate}"
        assert short_answers_equivalent("0,5", candidate), f"Phải đối xứng với 0,5: {candidate}"

    assert short_answers_equivalent(r"$-\frac{3}{2}$", "-1,5")
    assert short_answers_equivalent("-3/2", "-1.5")
    assert short_answers_equivalent("0,75", "3/4; 75%")
    assert short_answers_equivalent("  Đồng   biến ", "đồng biến")

    assert not short_answers_equivalent("0,75", "0,5")
    assert not short_answers_equivalent("5", "4")
    assert not short_answers_equivalent("1/0", "0")
    assert not short_answers_equivalent("unsure", "0,5")


def test_be02_short_answers_preserve_coordinates_intervals_and_absolute_values() -> None:
    for key, fragment in (("(1;2)", "(1"), ("[0;1)", "1)"), ("|x|", "x")):
        assert short_answers_equivalent(key, key)
        assert not short_answers_equivalent(fragment, key)
    assert short_answers_equivalent("(3;4)", "(1;2); (3;4)")
    assert short_answers_equivalent("0.5", "2|1/2|3")
    assert short_answers_equivalent("0.5", "2|1/2|-3")
    assert short_answers_equivalent("|x|", "5; |x|")
    assert short_answers_equivalent("2|x|", "2|x|")
    assert not short_answers_equivalent("x", "2|x|")


def test_be02_evaluate_independent_check_three_way_classification() -> None:
    # 1. Tự luận sai lời giải nhưng có chữ -> KHÔNG bao giờ kết luận matched=True
    essay_ind = evaluate_independent_check(
        q_type="essay",
        saved_ans=None,
        checked_ans=None,
        solution="Nghiệm đúng là x = 2 (lời giải giáo viên ghi nhầm x = 5).",
        uncertain=False,
        provider="agy_orchestrator",
        model="gemini-4-hydrogen-medium",
    )
    assert essay_ind.verdict == "inconclusive"
    assert essay_ind.matched is None
    assert essay_ind.uncertain is True
    assert essay_ind.modelFamily == "gemini"
    assert essay_ind.reason

    # 2. Bộ giải trả 'unsure' / uncertain=True -> inconclusive, không gắn mismatch hay matched
    unsure_ind = evaluate_independent_check(
        q_type="short",
        saved_ans="0,5",
        checked_ans="unsure",
        solution="Thiếu giả thiết để chốt đáp án.",
        uncertain=False,
        provider="deepseek_chat",
        model="deepseek-chat",
    )
    assert unsure_ind.verdict == "inconclusive"
    assert unsure_ind.matched is None
    assert unsure_ind.uncertain is True
    assert unsure_ind.answer is None
    assert unsure_ind.modelFamily == "deepseek"

    # 3. Trả lời ngắn tương đương (0,5 vs \frac{1}{2}) -> matched
    short_ok = evaluate_independent_check(
        q_type="short",
        saved_ans="0,5",
        checked_ans=r"$\frac{1}{2}$",
        solution="Tính ra 1/2.",
        uncertain=False,
        provider="deepseek_chat",
        model="deepseek-chat",
    )
    assert short_ok.verdict == "matched"
    assert short_ok.matched is True
    assert short_ok.uncertain is False

    # 4. Trả lời ngắn lệch -> mismatch
    short_bad = evaluate_independent_check(
        q_type="short",
        saved_ans="0,5",
        checked_ans="0,25",
        solution="Tính ra 1/4.",
        uncertain=False,
        provider="deepseek_chat",
        model="deepseek-chat",
    )
    assert short_bad.verdict == "mismatch"
    assert short_bad.matched is False
    assert short_bad.uncertain is False

    # 5. MCQ sai đáp án -> mismatch
    mcq_bad = evaluate_independent_check(
        q_type="mcq",
        saved_ans=0,
        checked_ans=2,
        solution="Đáp án đúng là C.",
        option_verdicts=("incorrect", "incorrect", "correct", "incorrect"),
        uncertain=False,
        provider="agy_orchestrator",
        model="claude-sonnet-4-6",
    )
    assert mcq_bad.verdict == "mismatch"
    assert mcq_bad.matched is False
    assert mcq_bad.uncertain is False
    assert mcq_bad.modelFamily == "claude"

    # 6. MCQ có optionVerdicts mâu thuẫn với answer -> inconclusive
    mcq_contradict = evaluate_independent_check(
        q_type="mcq",
        saved_ans=0,
        checked_ans=0,
        solution="Mâu thuẫn nhận định phương án.",
        option_verdicts=("incorrect", "correct", "incorrect", "incorrect"),
        uncertain=False,
        provider="agy_orchestrator",
        model="gemini-4-hydrogen-medium",
    )
    assert mcq_contradict.verdict == "inconclusive"
    assert mcq_contradict.matched is None
    assert mcq_contradict.uncertain is True

    # 7. Đúng/Sai mâu thuẫn optionVerdicts -> inconclusive
    tf_contradict = evaluate_independent_check(
        q_type="truefalse",
        saved_ans=(True, False, True, False),
        checked_ans=(True, False, True, False),
        solution="Nhận định mâu thuẫn.",
        option_verdicts=("correct", "correct", "incorrect", "incorrect"),
        uncertain=False,
        provider="deepseek_chat",
        model="deepseek-chat",
    )
    assert tf_contradict.verdict == "inconclusive"
    assert tf_contradict.matched is None
    assert tf_contradict.uncertain is True


def test_be02_validate_check_populates_model_family_and_verdict() -> None:
    job_id = uuid4()
    exam_id = uuid4()
    q_id = uuid4()
    job = CheckJob(
        jobId=job_id,
        ownerId="teacher-1",
        examId=exam_id,
        baseRevision=1,
        question=BlindQuestion(
            questionId=q_id,
            questionVersion=1,
            type="short",
            stem="Tính giá trị của 1/2 dưới dạng số thập phân.",
            options=(),
        ),
        sources=(),
    )
    register_check_solver_meta(
        job_id,
        provider="agy_orchestrator",
        model="gemini-4-hydrogen-medium",
        option_verdicts=(),
    )
    raw = json.dumps(
        {
            "jobId": str(job_id),
            "examId": str(exam_id),
            "baseRevision": 1,
            "questionId": str(q_id),
            "questionVersion": 1,
            "answer": r"$\frac{1}{2}$",
            "explanation": "1 chia 2 bằng 0,5.",
            "uncertain": False,
            "evidence": [],
        },
        ensure_ascii=False,
    )
    report = validate_check(job, raw, saved_answer="0,5")
    assert report.comparison == "needs_review"  # giữ nguyên contract CheckReport cho short/essay
    assert report.independentCheck is not None
    assert report.independentCheck.verdict == "matched"
    assert report.independentCheck.matched is True
    assert report.independentCheck.modelFamily == "gemini"


def test_be02_auto_create_blind_solve_classifies_essay_unsure_short_and_wrong_mcq(tmp_path) -> None:
    questions = [
        {
            "id": "q-mcq-wrong",
            "type": "mcq",
            "topic": "Hàm số",
            "level": 0,
            "points": 2.5,
            "stem": "Tính 2 + 2.",
            "options": ["3", "4", "5", "6"],
            "answer": 0,  # đáp án lưu SAI (3)
            "explanation": "SECRET_SAVED_EXPL_MCQ: ghi nhầm 3.",
            "rubric": [{"text": "SECRET_RUBRIC_MCQ", "points": 2.5}],
        },
        {
            "id": "q-short-equiv",
            "type": "short",
            "topic": "Phân số",
            "level": 1,
            "points": 2.5,
            "stem": "Viết 50% dưới dạng số thập phân.",
            "options": [],
            "answer": "0,5",
            "answerText": "0,5",
            "explanation": "SECRET_SAVED_EXPL_SHORT: 50% = 0,5.",
            "rubric": [{"text": "SECRET_RUBRIC_SHORT", "points": 2.5}],
        },
        {
            "id": "q-short-unsure",
            "type": "short",
            "topic": "Thống kê",
            "level": 2,
            "points": 2.0,
            "stem": "Tính giá trị m khi thiếu bảng số liệu.",
            "options": [],
            "answer": "12",
            "answerText": "12",
            "explanation": "SECRET_SAVED_EXPL_UNSURE.",
            "rubric": [{"text": "SECRET_RUBRIC_UNSURE", "points": 2.0}],
        },
        {
            "id": "q-essay-wrong",
            "type": "essay",
            "topic": "Phương trình",
            "level": 3,
            "points": 3.0,
            "stem": "Giải phương trình 2x = 6.",
            "options": [],
            "answer": None,
            "explanation": "SECRET_SAVED_EXPL_ESSAY: x = 99 (sai hoàn toàn).",
            "rubric": [{"text": "SECRET_RUBRIC_ESSAY: x = 99", "points": 3.0}],
        },
    ]

    seen_payloads: list[dict] = []

    async def fake_blind_call(purpose: str, body: dict):
        assert purpose == M06_BLIND_SOLVE
        raw_user = body["messages"][1]["content"]
        # Giữ mù tuyệt đối: không rò rỉ đáp án, lời giải, barem trong prompt gửi bộ giải
        for secret in (
            "SECRET_SAVED_EXPL_MCQ",
            "SECRET_SAVED_EXPL_SHORT",
            "SECRET_SAVED_EXPL_UNSURE",
            "SECRET_SAVED_EXPL_ESSAY",
            "SECRET_RUBRIC_MCQ",
            "SECRET_RUBRIC_ESSAY",
        ):
            assert secret not in raw_user
        payload = json.loads(raw_user)
        seen_payloads.append(payload)
        for item in payload["questions"]:
            for forbidden in ("answer", "answerText", "truthValues", "explanation", "rubric"):
                assert forbidden not in item
        return {
            "providerFamily": "agy_orchestrator",
            "model": "claude-sonnet-4-6",
            "content": json.dumps(
                {
                    "reviews": [
                        {
                            "ordinal": 0,
                            "answer": 1,  # 4 (khác đáp án lưu 0 = 3)
                            "solution": "2 + 2 = 4 nên chọn B.",
                            "optionVerdicts": ["incorrect", "correct", "incorrect", "incorrect"],
                            "uncertain": False,
                        },
                        {
                            "ordinal": 1,
                            "answer": r"$\frac{1}{2}$",  # tương đương 0,5
                            "solution": "50% = 1/2 = 0,5.",
                            "optionVerdicts": [],
                            "uncertain": False,
                        },
                        {
                            "ordinal": 2,
                            "answer": "unsure",
                            "solution": "Thiếu bảng dữ kiện để tính m.",
                            "optionVerdicts": [],
                            "uncertain": False,
                        },
                        {
                            "ordinal": 3,
                            "answer": None,
                            "solution": "Chia hai vế cho 2 thu được x = 3.",
                            "optionVerdicts": [],
                            "uncertain": False,
                        },
                    ]
                },
                ensure_ascii=False,
            ),
        }

    budget = SimpleNamespace(remaining=lambda: 60.0)
    recorded_models: list[str] = []
    asyncio.run(
        _run_auto_independent_checks(
            questions,
            [],
            subject="Toán",
            grade="10",
            curriculum_mode="gdpt2018",
            generator_family="deepseek_chat",
            active_agent_call=fake_blind_call,
            router=None,
            has_live=False,
            budget=budget,  # type: ignore[arg-type]
            record_model=lambda m: recorded_models.append(m) if m else None,
        )
    )

    assert len(seen_payloads) == 1
    mcq_ic = questions[0]["independentCheck"]
    assert mcq_ic["verdict"] == "mismatch"
    assert mcq_ic["matched"] is False
    assert mcq_ic["uncertain"] is False
    assert mcq_ic["provider"] == "agy_orchestrator"
    assert mcq_ic["model"] == "claude-sonnet-4-6"
    assert mcq_ic["modelFamily"] == "claude"

    short_ok_ic = questions[1]["independentCheck"]
    assert short_ok_ic["verdict"] == "matched"
    assert short_ok_ic["matched"] is True
    assert short_ok_ic["uncertain"] is False
    assert short_ok_ic["modelFamily"] == "claude"

    short_unsure_ic = questions[2]["independentCheck"]
    assert short_unsure_ic["verdict"] == "inconclusive"
    assert short_unsure_ic["matched"] is None
    assert short_unsure_ic["uncertain"] is True
    assert short_unsure_ic["answer"] is None

    essay_ic = questions[3]["independentCheck"]
    assert essay_ic["verdict"] == "inconclusive"
    assert essay_ic["matched"] is None
    assert essay_ic["uncertain"] is True
    assert essay_ic["solution"] == "Chia hai vế cho 2 thu được x = 3."

    # Kiểm tra end-to-end auto-create route cũng trả đầy đủ modelFamily & verdict cho câu tự luận
    store = WorkspaceStore(tmp_path / "ws-be02")
    exam_id = str(uuid4())
    store.put(
        "state",
        {
            "current": exam_id,
            "exams": [
                {
                    "id": exam_id,
                    "title": "Đề BE02",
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
        tmp_path / "agent-be02",
        job_status=lambda _j: SimpleNamespace(status="running", errorCode=None),
    )

    async def fake_route_call(purpose: str, body: dict):
        if purpose == M03_EXAM_BLUEPRINT:
            return {
                "model": DEFAULT_AGY_FAST_MODEL,
                "content": json.dumps(
                    {
                        "slots": [
                            {"topic": "Hàm số", "type": "mcq", "level": 0, "points": 1.0},
                            {"topic": "Hàm số", "type": "mcq", "level": 0, "points": 1.0},
                            {"topic": "Hàm số", "type": "mcq", "level": 1, "points": 1.0},
                            {"topic": "Hàm số", "type": "mcq", "level": 1, "points": 1.0},
                            {"topic": "Đồ thị", "type": "truefalse", "level": 1, "points": 1.0},
                            {"topic": "Đồ thị", "type": "truefalse", "level": 1, "points": 1.0},
                            {"topic": "Đại số", "type": "short", "level": 1, "points": 1.0},
                            {"topic": "Đại số", "type": "short", "level": 2, "points": 1.0},
                            {"topic": "Phương trình", "type": "essay", "level": 2, "points": 1.0},
                            {"topic": "Phương trình", "type": "essay", "level": 3, "points": 1.0},
                        ],
                        "minutes": 45,
                    },
                    ensure_ascii=False,
                ),
            }
        if purpose in {M04_GEN_STANDARD, M05_GEN_HARD}:
            payload = json.loads(body["messages"][1]["content"])
            out_qs = []
            for idx, slot in enumerate(payload["slots"]):
                ord_num = int(slot.get("ordinal", idx)) + 1
                pts = (
                    float(slot["pointsQ4"]) / 4.0
                    if slot.get("pointsQ4") is not None
                    else float(slot.get("points") or 2.5)
                )
                s_type = slot["type"]
                if s_type == "mcq":
                    out_qs.append(
                        {
                            "type": "mcq",
                            "topic": slot["topic"],
                            "level": slot["level"],
                            "points": pts,
                            "stem": f"Câu {ord_num}: Tính giá trị 2 + 2 trong tập số thực.",
                            "options": ["3", "4", "5", "6"],
                            "answer": 0,  # cố ý lưu đáp án SAI (3)
                            "explanation": "Ghi nhầm đáp án A (3).",
                            "solutionSteps": [
                                "Xác định dữ kiện và yêu cầu trong đề bài mẫu.",
                                "Đối chiếu dữ kiện, tính toán và kết luận.",
                            ],
                            "rubric": [{"text": "Chọn đúng đáp án.", "points": pts}],
                        }
                    )
                elif s_type == "truefalse":
                    out_qs.append(
                        {
                            "type": "truefalse",
                            "topic": slot["topic"],
                            "level": slot["level"],
                            "points": pts,
                            "stem": f"Câu {ord_num}: Xét bốn mệnh đề về hàm số y = 2x.",
                            "options": [
                                "Hàm số đồng biến trên R.",
                                "Đồ thị đi qua điểm (1; 3).",
                                "Tại x = 0 thì y = 0.",
                                "Hệ số góc bằng -2.",
                            ],
                            "truthValues": [True, False, True, False],
                            "explanation": "Thay tọa độ và xét hệ số góc dương.",
                            "solutionSteps": [
                                "Xác định dữ kiện và yêu cầu trong đề bài mẫu.",
                                "Đối chiếu dữ kiện, tính toán và kết luận.",
                            ],
                            "rubric": [{"text": "Xác định đúng 4 mệnh đề.", "points": pts}],
                        }
                    )
                elif s_type == "short":
                    out_qs.append(
                        {
                            "type": "short",
                            "topic": slot["topic"],
                            "level": slot["level"],
                            "points": pts,
                            "stem": f"Câu {ord_num}: Viết giá trị thập phân của phân số 1/2.",
                            "options": [],
                            "answer": "0,5",
                            "answerText": "0,5",
                            "explanation": "Thực hiện phép chia 1 cho 2 thu được 0,5.",
                            "solutionSteps": [
                                "Xác định dữ kiện và yêu cầu trong đề bài mẫu.",
                                "Đối chiếu dữ kiện, tính toán và kết luận.",
                            ],
                            "rubric": [{"text": "Tính đúng giá trị 0,5.", "points": pts}],
                        }
                    )
                else:
                    out_qs.append(
                        {
                            "type": "essay",
                            "topic": slot["topic"],
                            "level": slot["level"],
                            "points": pts,
                            "stem": f"Câu {ord_num}: Giải phương trình 2x - 4 = 0 và kết luận.",
                            "options": [],
                            "answer": None,
                            "explanation": "Ghi sai cố ý: chuyển vế sai nên ra x = 99.",
                            "solutionSteps": [
                                "Xác định dữ kiện và yêu cầu trong đề bài mẫu.",
                                "Đối chiếu dữ kiện, tính toán và kết luận.",
                            ],
                            "rubric": [
                                {
                                    "text": "Biến đổi đúng phương trình và kết luận tập nghiệm.",
                                    "points": pts,
                                }
                            ],
                        }
                    )
            return {"model": DEFAULT_AGY_FAST_MODEL, "content": json.dumps({"questions": out_qs})}
        if purpose == M06_BLIND_SOLVE:
            b_payload = json.loads(body["messages"][1]["content"])
            reviews = []
            for item in b_payload["questions"]:
                q_t = item.get("type", "mcq")
                if q_t == "mcq":
                    reviews.append(
                        {
                            "ordinal": item["ordinal"],
                            "answer": 1,  # 4 (lệch với đáp án lưu 0)
                            "solution": "2 + 2 = 4 nên chọn B.",
                            "optionVerdicts": ["incorrect", "correct", "incorrect", "incorrect"],
                            "uncertain": False,
                        }
                    )
                elif q_t == "truefalse":
                    reviews.append(
                        {
                            "ordinal": item["ordinal"],
                            "answer": [True, False, True, False],
                            "solution": "Đúng/Sai lần lượt là Đ-S-Đ-S.",
                            "optionVerdicts": ["correct", "incorrect", "correct", "incorrect"],
                            "uncertain": False,
                        }
                    )
                elif q_t == "short":
                    reviews.append(
                        {
                            "ordinal": item["ordinal"],
                            "answer": r"$\frac{1}{2}$",  # tương đương 0,5
                            "solution": "1 chia 2 bằng 1/2 = 0,5.",
                            "optionVerdicts": [],
                            "uncertain": False,
                        }
                    )
                else:
                    reviews.append(
                        {
                            "ordinal": item["ordinal"],
                            "answer": None,
                            "solution": "Chuyển vế thu được 2x = 4 suy ra x = 2.",
                            "optionVerdicts": [],
                            "uncertain": False,
                        }
                    )
            return {
                "providerFamily": "deepseek_chat",
                "model": "deepseek-chat",
                "content": json.dumps({"reviews": reviews}, ensure_ascii=False),
            }
        raise AssertionError(f"Unexpected purpose: {purpose}")

    app = FastAPI()
    register_auto_create_routes(
        app,
        deps=AutoCreateDeps(
            store=store,
            provider=provider,
            agent_call=fake_route_call,
            directory=tmp_path / "logs-be02",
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
        assert res.status_code == 200
        events = _parse_sse(res.text)
        assert any(name == "complete" for name, _ in events), events[-3:]
        complete = next(p for name, p in events if name == "complete")
        qs = complete["questions"]
        by_type = {q["type"]: q["independentCheck"] for q in qs}
        assert by_type["mcq"]["verdict"] == "mismatch"
        assert by_type["mcq"]["matched"] is False
        assert by_type["mcq"]["modelFamily"] == "deepseek"
        assert by_type["short"]["verdict"] == "matched"
        assert by_type["short"]["matched"] is True
        assert by_type["essay"]["verdict"] == "inconclusive"
        assert by_type["essay"]["matched"] is None
        assert by_type["essay"]["uncertain"] is True


def test_be02_backward_compat_old_exams_preflight_share_and_exports() -> None:
    # Đề cũ không có trường verdict / modelFamily / reason vẫn mở, kiểm preflight, chia sẻ và xuất
    legacy_matched = IndependentCheck.model_validate(
        {
            "provider": "agy_orchestrator",
            "model": "gemini-4-hydrogen-medium",
            "answer": 0,
            "solution": "Lời giải cũ khớp.",
            "matched": True,
            "uncertain": False,
        }
    )
    assert resolve_independent_verdict(legacy_matched) == "matched"

    legacy_mismatch = IndependentCheck.model_validate(
        {
            "provider": "deepseek",
            "model": "deepseek-chat",
            "answer": 2,
            "solution": "Lời giải cũ lệch.",
            "matched": False,
            "uncertain": False,
        }
    )
    assert resolve_independent_verdict(legacy_mismatch) == "mismatch"

    legacy_uncertain = IndependentCheck.model_validate(
        {
            "provider": "local_verifier",
            "model": "structural_check",
            "answer": None,
            "solution": "Chưa có bộ giải.",
            "matched": False,
            "uncertain": True,
        }
    )
    assert resolve_independent_verdict(legacy_uncertain) == "inconclusive"

    exam = {
        "id": str(uuid4()),
        "revision": 3,
        "title": "Đề tương thích BE02",
        "school": "THPT Mẫu",
        "subject": "Toán",
        "grade": "10",
        "minutes": 45,
        "questions": [
            {
                "id": "q-legacy-ok",
                "v": 1,
                "type": "mcq",
                "points": 3.0,
                "stem": "Tính 1 + 1.",
                "options": ["2", "3", "4", "5"],
                "answer": 0,
                "explanation": "1 + 1 = 2.",
                "independentCheck": legacy_matched.model_dump(mode="json"),
            },
            {
                "id": "q-mismatch",
                "v": 1,
                "type": "mcq",
                "points": 3.0,
                "stem": "Tính 2 + 3.",
                "options": ["4", "5", "6", "7"],
                "answer": 0,
                "explanation": "Lưu nhầm 4.",
                "independentCheck": {
                    "provider": "agy_orchestrator",
                    "model": "claude-sonnet-4-6",
                    "modelFamily": "claude",
                    "answer": 1,
                    "solution": "2 + 3 = 5 (B).",
                    "verdict": "mismatch",
                    "matched": False,
                    "uncertain": False,
                },
            },
            {
                "id": "q-inconclusive",
                "v": 1,
                "type": "essay",
                "points": 4.0,
                "stem": "Giải phương trình x + 1 = 3.",
                "options": [],
                "explanation": "x = 2.",
                "rubric": [{"text": "Tìm đúng x = 2.", "points": 4.0}],
                "independentCheck": {
                    "provider": "agy_orchestrator",
                    "model": "gemini-4-hydrogen-medium",
                    "modelFamily": "gemini",
                    "answer": None,
                    "solution": "Ta có x = 3 - 1 = 2.",
                    "verdict": "inconclusive",
                    "matched": None,
                    "uncertain": True,
                    "reason": "Câu tự luận cần giáo viên so sánh theo barem.",
                },
            },
        ],
    }

    report = audit_export_preflight(exam)
    assert report["ready"] is True
    ind_warn_codes = {
        w["questionId"]: w["code"]
        for w in report["warnings"]
        if str(w.get("code", "")).startswith("independent_check_")
    }
    assert "q-legacy-ok" not in ind_warn_codes
    assert ind_warn_codes["q-mismatch"] == "independent_check_mismatch"
    assert ind_warn_codes["q-inconclusive"] == "independent_check_inconclusive"

    # Chia sẻ giáo viên giữ modelFamily / verdict / reason; chia sẻ học sinh xóa sạch 100%
    teacher_snap = snapshot(exam, answers=True)
    student_snap = snapshot(exam, answers=False)
    assert teacher_snap["questions"][1]["independentCheck"]["modelFamily"] == "claude"
    assert teacher_snap["questions"][2]["independentCheck"]["verdict"] == "inconclusive"
    assert teacher_snap["questions"][2]["independentCheck"]["matched"] is None
    assert all("independentCheck" not in sq for sq in student_snap["questions"])

    # Xuất LaTeX và Word bản giáo viên hiển thị đúng cả 3 mức phân loại
    tex = export_exam_latex(exam, teacher=True)
    assert "Khớp đáp án" in tex
    assert "Lệch đáp án" in tex
    assert "Chưa đủ căn cứ (cần giáo viên đối chiếu)" in tex

    docx_bytes = export_docx(exam, True, None)
    doc = Document(io.BytesIO(docx_bytes))
    full_text = "\n".join(p.text for p in doc.paragraphs)
    assert "Khớp đáp án" in full_text
    assert "Lệch đáp án" in full_text
    assert "Chưa đủ căn cứ (cần giáo viên đối chiếu)" in full_text


def test_be02_matrix_agent_short_equiv_and_essay_inconclusive() -> None:
    job = GenerateJob.model_validate_json(
        json.dumps(
            {
                "jobId": str(uuid4()),
                "examId": str(uuid4()),
                "baseRevision": 1,
                "ownerId": "fixture",
                "subject": "Toán",
                "grade": "10",
                "requireEvidence": False,
                "slots": [
                    {"type": "short", "topic": "Phân số", "level": 0, "pointsQ4": 20},
                    {"type": "essay", "topic": "Phương trình", "level": 2, "pointsQ4": 20},
                ],
                "sources": [],
            },
            ensure_ascii=False,
        )
    )

    async def fake_matrix_call(purpose: str, body: dict):
        if purpose == "agent":
            return {
                "tool_calls": [
                    {
                        "function": {
                            "name": "check_exam",
                            "arguments": {
                                "questions": [
                                    {
                                        "stem": "Viết giá trị thập phân của phân số 1/2.",
                                        "options": [],
                                        "answer": "0,5",
                                        "explanation": "1 chia 2 bằng 0,5.",
                                        "solutionSteps": [
                                            "Xác định dữ kiện và yêu cầu trong đề bài mẫu.",
                                            "Đối chiếu dữ kiện, tính toán và kết luận.",
                                        ],
                                        "rubric": [{"text": "Đúng 0,5.", "pointsQ4": 20}],
                                        "evidenceIds": [],
                                    },
                                    {
                                        "stem": "Giải phương trình 2x = 6.",
                                        "options": [],
                                        "answer": "",
                                        "explanation": "Lời giải có thể cần rà lại: x = 3.",
                                        "solutionSteps": [
                                            "Xác định dữ kiện và yêu cầu trong đề bài mẫu.",
                                            "Đối chiếu dữ kiện, tính toán và kết luận.",
                                        ],
                                        "rubric": [{"text": "Nêu đủ bước giải.", "pointsQ4": 20}],
                                        "evidenceIds": [],
                                    },
                                ]
                            },
                        }
                    }
                ]
            }
        data = json.loads(body["messages"][1]["content"])
        if purpose == "blind_content_check":
            for q in data["questions"]:
                assert "answer" not in q
            return {
                "providerFamily": "deepseek_chat",
                "model": "deepseek-chat",
                "content": json.dumps(
                    {
                        "reviews": [
                            {
                                "ordinal": 0,
                                "answer": r"$\frac{1}{2}$",  # tương đương với "0,5"
                                "observedLevel": 0,
                                "supported": True,
                                "topicMatches": True,
                                "uncertain": False,
                                "optionVerdicts": [],
                                "duplicateWith": [],
                                "duplicateUncertain": False,
                                "reason": "Tính đúng 1/2.",
                                "solution": "1 chia 2 bằng 1/2 = 0,5.",
                            },
                            {
                                "ordinal": 1,
                                "answer": "",
                                "observedLevel": 2,
                                "supported": True,
                                "topicMatches": True,
                                "uncertain": False,
                                "optionVerdicts": [],
                                "duplicateWith": [],
                                "duplicateUncertain": False,
                                "reason": "Cần giáo viên đối chiếu theo barem.",
                                "solution": "Chia hai vế cho 2 thu được x = 3.",
                            },
                        ]
                    },
                    ensure_ascii=False,
                ),
            }
        if purpose == "level_check":
            lvl = int(data["question"]["ordinal"]) * 2
            return {
                "content": json.dumps(
                    {"observedLevel": lvl, "reason": "Đúng mức nhận thức."},
                    ensure_ascii=False,
                )
            }
        return {
            "content": json.dumps(
                {
                    "reviews": [
                        {"ordinal": 0, "consistent": True, "reason": "Nhất quán."},
                        {"ordinal": 1, "consistent": True, "reason": "Nhất quán."},
                    ]
                },
                ensure_ascii=False,
            )
        }

    m_res = asyncio.run(
        run_matrix_agent(job, fake_matrix_call, lambda *_a, **_kw: None, auto_finish_on_ok=True)
    )
    assert m_res["status"] == "ready_for_teacher_review"
    short_ic = m_res["proposal"]["questions"][0]["independentCheck"]
    assert short_ic["verdict"] == "matched"
    assert short_ic["matched"] is True
    assert short_ic["modelFamily"] == "deepseek"
    essay_ic = m_res["proposal"]["questions"][1]["independentCheck"]
    assert essay_ic["verdict"] == "inconclusive"
    assert essay_ic["matched"] is None
    assert essay_ic["uncertain"] is True
    assert essay_ic["modelFamily"] == "deepseek"


def test_be02_html_teacher_renders_independent_check_and_student_strips_100_percent() -> None:
    exam = {
        "id": str(uuid4()),
        "revision": 2,
        "title": "Đề kiểm HTML/PDF giải độc lập BE02",
        "school": "THPT Mẫu",
        "subject": "Toán",
        "grade": "11",
        "minutes": 45,
        "questions": [
            {
                "id": "q-html-mismatch",
                "v": 1,
                "type": "mcq",
                "points": 3.0,
                "stem": "Tính $2 + 3$.",
                "options": ["4", "5", "6", "7"],
                "answer": 0,
                "explanation": "BI_MAT_HTML_Q1",
                "independentCheck": {
                    "provider": "agy_orchestrator",
                    "model": "claude-sonnet-4-6",
                    "modelFamily": "claude",
                    "answer": 1,
                    "solution": "BI_MAT_IND_Q1: $2 + 3 = 5$.",
                    "verdict": "mismatch",
                    "matched": False,
                    "uncertain": False,
                },
            },
            {
                "id": "q-html-short",
                "v": 1,
                "type": "short",
                "points": 3.0,
                "stem": "Viết $50\\%$ dạng thập phân.",
                "options": [],
                "answer": "0,5",
                "answerText": "0,5",
                "explanation": "BI_MAT_HTML_Q2",
                "independentCheck": {
                    "provider": "deepseek_chat",
                    "model": "deepseek-chat",
                    "modelFamily": "deepseek",
                    "answer": r"$\frac{1}{2}$",
                    "solution": r"BI_MAT_IND_Q2: $50\% = \frac{1}{2}$.",
                    "verdict": "matched",
                    "matched": True,
                    "uncertain": False,
                },
            },
            {
                "id": "q-html-essay",
                "v": 1,
                "type": "essay",
                "points": 4.0,
                "stem": "Giải phương trình $2x = 6$.",
                "options": [],
                "explanation": "BI_MAT_HTML_Q3",
                "rubric": [{"text": "BI_MAT_RUBRIC_Q3", "points": 4.0}],
                "independentCheck": {
                    "provider": "agy_orchestrator",
                    "model": "hydrogen-medium",
                    "modelFamily": "gemini",
                    "answer": None,
                    "solution": "BI_MAT_IND_Q3: $x = 3$.",
                    "verdict": "inconclusive",
                    "matched": None,
                    "uncertain": True,
                    "reason": "Câu tự luận cần giáo viên đối chiếu theo barem.",
                },
            },
        ],
    }

    # export_inputs bản giáo viên phải gom cả công thức trong independentCheck.answer & solution
    teacher_formulas, _ = export_inputs(exam, True)
    assert r"\frac{1}{2}" in teacher_formulas
    assert "x = 3" in teacher_formulas
    rendered_math = {latex: f"<math>{latex}</math>" for latex in teacher_formulas}

    html_teacher = exam_html(
        exam,
        True,
        "http://testserver",
        rendered_math=rendered_math,
    )
    assert "Đối chiếu giải độc lập" in html_teacher
    assert 'data-independent-verdict="mismatch"' in html_teacher
    assert 'data-independent-verdict="matched"' in html_teacher
    assert 'data-independent-verdict="inconclusive"' in html_teacher
    assert "Lệch đáp án" in html_teacher
    assert "Khớp đáp án" in html_teacher
    assert "Chưa đủ căn cứ (cần giáo viên đối chiếu)" in html_teacher
    assert "claude-sonnet-4-6" in html_teacher
    assert "họ gemini" in html_teacher
    assert "Câu tự luận cần giáo viên đối chiếu theo barem." in html_teacher
    assert "<math>\\frac{1}{2}</math>" in html_teacher
    assert '<div class="ind-check-reason">' in html_teacher
    assert "theo barem.</p></div>" in html_teacher

    # Bản học sinh lọc sạch 100% independentCheck và không gom công thức của independentCheck
    student_formulas, _ = export_inputs(exam, False)
    assert r"\frac{1}{2}" not in student_formulas
    assert "x = 3" not in student_formulas
    student_math = {latex: f"<math>{latex}</math>" for latex in student_formulas}
    html_student = exam_html(
        exam,
        False,
        "http://testserver",
        rendered_math=student_math,
    )
    assert "independent-check" not in html_student
    assert "Đối chiếu giải độc lập" not in html_student
    for secret in ("BI_MAT_HTML_", "BI_MAT_IND_", "BI_MAT_RUBRIC_"):
        assert secret not in html_student
