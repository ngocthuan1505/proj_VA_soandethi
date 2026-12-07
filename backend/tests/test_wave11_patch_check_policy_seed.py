from __future__ import annotations

import asyncio
import json
import math
import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from fractions import Fraction
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from uuid import UUID, uuid4

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError

from mach_backend import (
    ai_routes,
    check_arithmetic,
    errors,
    patch_jobs,
    poc_policy,
    poc_trace,
    presentation,
    source_policy,
    workspace_check,
)
from mach_backend import local_credentials as lc
from mach_backend import page_geometry as pg
from mach_backend.ai_contract import (
    AIError,
    BlockTarget,
    Locator,
    PatchJob,
    PatchProposal,
    PatchQuestionContext,
    SourceFragment,
    TextEdit,
)
from mach_backend.ai_questions import (
    BlindQuestion,
    ExamSlot,
    GenerateJob,
    GenerationPlan,
)
from mach_backend.ai_sources import SelectedSource
from mach_backend.check_routes import CheckInputs, build_check_router
from mach_backend.generation_submission import (
    GenerationInputs,
    GenerationSubmission,
    build_generation_job,
)
from mach_backend.local_workspace import WorkspaceStore
from mach_backend.patch_confirmation import (
    ConfirmationState,
    PendingPatch,
    apply_patch,
)
from mach_backend.patch_routes import build_patch_confirmation_router
from mach_backend.patch_submission import (
    PatchInputs,
    PatchSubmission,
    SelectedBlock,
    build_patch_job,
)
from mach_backend.poc_matrix import RunLog
from mach_backend.workshop_seed import get_workshop_seed_status, seed_workshop_demo_data
from mach_backend.workspace_agent import AgentGeneration

OWNER = "local"
DEFAULT_STEM = "Cho $x = 1$. Giá trị $x+1$ bằng bao nhiêu?"


def _plan() -> GenerationPlan:
    return GenerationPlan(
        subject="Toán",
        grade="12",
        instructions="Sinh 4 câu tự luận hàm số.",
        slots=tuple(ExamSlot(type="essay", topic="Hàm số", level=1, points=2.5) for _ in range(4)),
    )


def _source(
    source_id: UUID,
    *,
    kind: str = "document_page",
    text: str = "Tài liệu giáo viên về hàm số bậc ba có hai điểm cực trị.",
) -> SourceFragment:
    return SourceFragment(
        ownerId=OWNER,
        sourceId=source_id,
        sourceVersion=1,
        locator=Locator(kind="page", index=1),
        text=text,
        sourceKind=kind,
    )


def _selected(source_id: UUID) -> SelectedSource:
    return SelectedSource(
        sourceId=source_id,
        sourceVersion=1,
        locator=Locator(kind="page", index=1),
    )


def _patch_exam(
    exam_id: UUID,
    q_id: UUID,
    block_id: UUID,
    *,
    strict_teacher: bool = False,
    with_approval: bool = True,
    with_verification: bool = True,
    with_answer_review: bool = True,
) -> dict[str, object]:
    question: dict[str, object] = {
        "id": str(q_id),
        "v": 1,
        "type": "mcq",
        "stem": DEFAULT_STEM,
        "options": ["1", "2", "3", "4"],
        "answer": 1,
        "explanation": "Lời giải ban đầu.",
        "blockIds": {"explanation": str(block_id)},
    }
    if with_verification:
        question["verification"] = {"status": "verified"}
    if with_approval:
        question["approval"] = {"status": "approved", "version": 1}
    if with_answer_review:
        question["answerReview"] = {"status": "matched"}
    return {
        "id": str(exam_id),
        "revision": 1,
        "strictTeacherOnly": strict_teacher,
        "questions": [question],
    }


def _make_patch_job(
    *,
    job_id: UUID | None = None,
    exam_id: UUID | None = None,
    require_evidence: bool = False,
    block_id: UUID | None = None,
    q_id: UUID | None = None,
) -> PatchJob:
    jid = job_id or uuid4()
    eid = exam_id or uuid4()
    bid = block_id or uuid4()
    qid = q_id or uuid4()
    return PatchJob(
        jobId=jid,
        examId=eid,
        baseRevision=1,
        ownerId=OWNER,
        sources=(),
        requireEvidence=require_evidence,
        request="Làm rõ lời giải",
        targets=(
            BlockTarget(
                questionId=qid,
                questionVersion=1,
                blockId=bid,
                field="explanation",
                text="Lời giải ban đầu.",
                selection=None,
                context=PatchQuestionContext(
                    stem=DEFAULT_STEM,
                    options=("1", "2", "3", "4"),
                ),
            ),
        ),
    )


def _make_generate_job(*, exam_id: UUID | None = None) -> GenerateJob:
    return GenerateJob(
        jobId=uuid4(),
        examId=exam_id or uuid4(),
        baseRevision=1,
        ownerId=OWNER,
        sources=(),
        requireEvidence=False,
        subject="Toán",
        grade="12",
        instructions="Sinh 4 câu tự luận đạo hàm.",
        slots=tuple(ExamSlot(type="essay", topic="Đạo hàm", level=1, points=2.5) for _ in range(4)),
    )


def _check_app(
    tmp_path: Path,
    questions: list[dict[str, object]],
    *,
    passages: list[dict[str, object]] | None = None,
    exam_id: UUID | None = None,
    draft_status: str = "draft",
    owner_id: str = OWNER,
) -> tuple[TestClient, UUID, WorkspaceStore]:
    eid = exam_id or uuid4()
    store = WorkspaceStore(tmp_path, owner=owner_id)
    exam_obj: dict[str, object] = {
        "id": str(eid),
        "revision": 1,
        "title": "Đề kiểm tra thử",
        "draftStatus": draft_status,
        "questions": questions,
    }
    if passages is not None:
        exam_obj["passages"] = passages
    store.put("state", {"version": 1, "exams": [exam_obj]})
    captured: list[dict[str, object]] = []

    async def fake_fixture_call(_task: str, request_body: dict[str, object]) -> dict[str, object]:
        payload = json.loads(str(request_body["messages"][1]["content"]))  # type: ignore[index]
        captured.append(payload)
        q = payload["question"]
        content = workspace_check.MCQCheck(
            jobId=UUID(payload["jobId"]),
            examId=UUID(payload["examId"]),
            baseRevision=int(payload["baseRevision"]),
            questionId=UUID(q["questionId"]),
            questionVersion=int(q["questionVersion"]),
            answer=0,
            explanation="Kiểm tra hợp lệ.",
            uncertain=False,
            evidence=(),
            optionVerdicts=("correct", "incorrect", "incorrect", "incorrect"),
        ).model_dump_json()
        return {"content": content, "model": "qwen3:8b"}

    app = FastAPI()
    workspace_check.install_workspace_check(
        app,
        store,
        SimpleNamespace(model="qwen3:8b", enabled_ai_providers=["ollama"]),
        fake_fixture_call,
        tmp_path,
        owner_id=owner_id,
    )
    app.state.captured_jobs = captured  # type: ignore[attr-defined]
    return TestClient(app), eid, store


# ---------------------------------------------------------------------------
# 1. generation_submission.py & patch_submission.py (6 tests)
# ---------------------------------------------------------------------------


def test_generation_strict_teacher_only_rejects_catalog_only() -> None:
    exam_id, src_id = uuid4(), uuid4()
    plan = _plan()
    req = GenerationSubmission(
        consent=True,
        sources=[_selected(src_id)],
        requireEvidence=True,
        requestId=uuid4(),
        baseRevision=1,
        plan=plan,
        strictTeacherOnly=True,
    )
    inputs = GenerationInputs(
        owner_id=OWNER,
        exam={"id": str(exam_id), "revision": 1, "strictTeacherOnly": False},
        approved_plan=plan,
        sources=(_source(src_id, kind="curriculum_catalog"),),
    )
    with pytest.raises(AIError) as exc_info:
        build_generation_job(OWNER, exam_id, req, inputs)
    assert exc_info.value.code == "missing_source"
    assert "strictTeacherOnly" in str(exc_info.value)


def test_generation_strict_teacher_from_exam_flag_rejects_catalog_only() -> None:
    exam_id, src_id = uuid4(), uuid4()
    plan = _plan()
    req = GenerationSubmission(
        consent=True,
        sources=[_selected(src_id)],
        requireEvidence=False,
        requestId=uuid4(),
        baseRevision=1,
        plan=plan,
        strictTeacherOnly=None,
    )
    inputs = GenerationInputs(
        owner_id=OWNER,
        exam={"id": str(exam_id), "revision": 1, "strictTeacherOnly": True},
        approved_plan=plan,
        sources=(_source(src_id, kind="curriculum_catalog"),),
    )
    with pytest.raises(AIError) as exc_info:
        build_generation_job(OWNER, exam_id, req, inputs)
    assert exc_info.value.code == "missing_source"


def test_generation_catalog_only_runs_with_require_evidence_false_when_non_strict() -> None:
    exam_id, src_id = uuid4(), uuid4()
    plan = _plan()
    req = GenerationSubmission(
        consent=True,
        sources=[_selected(src_id)],
        requireEvidence=True,
        requestId=uuid4(),
        baseRevision=1,
        plan=plan,
        strictTeacherOnly=False,
    )
    inputs = GenerationInputs(
        owner_id=OWNER,
        exam={"id": str(exam_id), "revision": 1, "strictTeacherOnly": True},
        approved_plan=plan,
        sources=(_source(src_id, kind="curriculum_catalog"),),
    )
    job = build_generation_job(OWNER, exam_id, req, inputs)
    assert job.requireEvidence is False


def test_generation_empty_sources_require_evidence_true_still_raises() -> None:
    exam_id = uuid4()
    plan = _plan()
    req = GenerationSubmission(
        consent=False,
        sources=[],
        requireEvidence=True,
        requestId=uuid4(),
        baseRevision=1,
        plan=plan,
    )
    inputs = GenerationInputs(
        owner_id=OWNER,
        exam={"id": str(exam_id), "revision": 1},
        approved_plan=plan,
        sources=(),
    )
    with pytest.raises(AIError) as exc_info:
        build_generation_job(OWNER, exam_id, req, inputs)
    assert exc_info.value.code == "missing_source"


def test_patch_catalog_only_with_require_evidence_true_raises() -> None:
    exam_id, q_id, block_id, src_id = uuid4(), uuid4(), uuid4(), uuid4()
    req = PatchSubmission(
        consent=True,
        sources=[_selected(src_id)],
        requireEvidence=True,
        requestId=uuid4(),
        baseRevision=1,
        request="Sửa lời giải chi tiết hơn",
        targets=[SelectedBlock(questionId=q_id, questionVersion=1, blockId=block_id)],
    )
    inputs = PatchInputs(
        owner_id=OWNER,
        exam=_patch_exam(exam_id, q_id, block_id),
        sources=(_source(src_id, kind="curriculum_catalog"),),
    )
    with pytest.raises(AIError) as exc_info:
        build_patch_job(OWNER, exam_id, req, inputs)
    assert exc_info.value.code == "missing_source"
    assert "Mục lục/YCCĐ" in str(exc_info.value)


def test_patch_strict_teacher_and_citable_source_sets_require_evidence_true() -> None:
    exam_id, q_id, block_id, src_id = uuid4(), uuid4(), uuid4(), uuid4()
    req = PatchSubmission(
        consent=True,
        sources=[_selected(src_id)],
        requireEvidence=False,
        requestId=uuid4(),
        baseRevision=1,
        request="Cập nhật lời giải",
        targets=[SelectedBlock(questionId=q_id, questionVersion=1, blockId=block_id)],
    )
    strict_inputs = PatchInputs(
        owner_id=OWNER,
        exam=_patch_exam(exam_id, q_id, block_id, strict_teacher=True),
        sources=(_source(src_id, kind="curriculum_catalog"),),
    )
    with pytest.raises(AIError) as exc_info:
        build_patch_job(OWNER, exam_id, req, strict_inputs)
    assert exc_info.value.code == "missing_source"

    citable_inputs = PatchInputs(
        owner_id=OWNER,
        exam=_patch_exam(exam_id, q_id, block_id, strict_teacher=True),
        sources=(_source(src_id, kind="document_page"),),
    )
    job = build_patch_job(OWNER, exam_id, req, citable_inputs)
    assert job.requireEvidence is True


# ---------------------------------------------------------------------------
# 2. patch_confirmation.py (3 tests)
# ---------------------------------------------------------------------------


def test_apply_patch_clears_approval_and_pops_answer_review() -> None:
    exam_id, q_id, block_id = uuid4(), uuid4(), uuid4()
    job = _make_patch_job(exam_id=exam_id, q_id=q_id, block_id=block_id)
    proposal = PatchProposal(
        jobId=job.jobId,
        examId=exam_id,
        baseRevision=1,
        edits=(TextEdit(op="replace", blockId=block_id, content="Lời giải mới chuẩn hơn."),),
        evidence=(),
        message="Đã sửa",
    )
    exam = _patch_exam(exam_id, q_id, block_id, with_approval=True, with_answer_review=True)
    updated, receipt = apply_patch(
        ConfirmationState(
            owner_id=OWNER,
            pending=PendingPatch(job=job, proposal=proposal),
            exam=exam,
            sources=(),
        )
    )
    assert receipt.revision == 2
    q = updated["questions"][0]
    assert q["verification"] is None
    assert q["approval"] is None
    assert "answerReview" not in q


def test_apply_patch_preserves_absence_of_approval_key() -> None:
    exam_id, q_id, block_id = uuid4(), uuid4(), uuid4()
    job = _make_patch_job(exam_id=exam_id, q_id=q_id, block_id=block_id)
    proposal = PatchProposal(
        jobId=job.jobId,
        examId=exam_id,
        baseRevision=1,
        edits=(TextEdit(op="replace", blockId=block_id, content="Lời giải mới chuẩn hơn."),),
        evidence=(),
        message="Đã sửa",
    )
    exam = _patch_exam(exam_id, q_id, block_id, with_approval=False, with_answer_review=False)
    updated, _ = apply_patch(
        ConfirmationState(
            owner_id=OWNER,
            pending=PendingPatch(job=job, proposal=proposal),
            exam=exam,
            sources=(),
        )
    )
    assert "approval" not in updated["questions"][0]
    assert updated["questions"][0]["verification"] is None


def test_apply_patch_clears_approval_even_without_verification_key() -> None:
    exam_id, q_id, block_id = uuid4(), uuid4(), uuid4()
    job = _make_patch_job(exam_id=exam_id, q_id=q_id, block_id=block_id)
    proposal = PatchProposal(
        jobId=job.jobId,
        examId=exam_id,
        baseRevision=1,
        edits=(TextEdit(op="replace", blockId=block_id, content="Lời giải cập nhật."),),
        evidence=(),
        message="Đã sửa",
    )
    exam = _patch_exam(
        exam_id,
        q_id,
        block_id,
        with_approval=True,
        with_verification=False,
        with_answer_review=True,
    )
    updated, _ = apply_patch(
        ConfirmationState(
            owner_id=OWNER,
            pending=PendingPatch(job=job, proposal=proposal),
            exam=exam,
            sources=(),
        )
    )
    q = updated["questions"][0]
    assert q["approval"] is None
    assert "verification" not in q
    assert "answerReview" not in q


# ---------------------------------------------------------------------------
# 3. patch_jobs.py & patch_routes.py (6 tests)
# ---------------------------------------------------------------------------


def test_patch_job_runner_stream_events_never_duplicates_progress() -> None:
    async def run() -> tuple[list[int], list[int | None]]:
        gate = asyncio.Event()
        job = _make_patch_job()
        bid = job.targets[0].blockId

        async def provider(j: PatchJob) -> str:
            await asyncio.wait_for(gate.wait(), timeout=2.0)
            return PatchProposal(
                jobId=j.jobId,
                examId=j.examId,
                baseRevision=j.baseRevision,
                edits=(TextEdit(op="replace", blockId=bid, content="Lời giải hoàn chỉnh."),),
                evidence=(),
                message="Xong",
            ).model_dump_json()

        async def snap(_j: object) -> bool:
            return True

        async def publish(_pending: object) -> bool:
            return True

        runner = patch_jobs.PatchJobRunner(
            provider, snap, publish, timeout_seconds=5.0, max_active=2, max_retained=4
        )
        runner.submit(job)
        run_obj = runner._runs[job.jobId]
        ev1 = {"phase": "draft", "step": 1}
        runner._record_progress(run_obj, ev1)

        stream = runner.stream_events(OWNER, job.examId, job.jobId)
        frames: list[patch_jobs.PatchStreamFrame] = []
        frames.append(await asyncio.wait_for(anext(stream), timeout=2.0))
        frames.append(await asyncio.wait_for(anext(stream), timeout=2.0))
        for sub in tuple(run_obj.subscribers):
            sub.put_nowait(ev1)
        runner._record_progress(run_obj, {"phase": "finalizing", "step": 2})
        gate.set()
        async for frame in stream:
            frames.append(frame)

        progress_steps: list[int] = []
        for f in frames:
            if f.event != "progress":
                continue
            payload = json.loads(f.data_json)
            if isinstance(payload, dict) and "step" in payload:
                progress_steps.append(int(payload["step"]))
        patch_ids = [f.event_id for f in frames if f.event == "patch"]
        return progress_steps, patch_ids

    progress_steps, patch_ids = asyncio.run(run())
    assert progress_steps == [1, 2]
    assert patch_ids == [1, 2]


def test_patch_job_runner_submit_raises_job_limit_instead_of_stop_iteration() -> None:
    async def run() -> str:
        gate = asyncio.Event()

        async def provider(_j: PatchJob, **_kw) -> str:
            await asyncio.wait_for(gate.wait(), timeout=2.0)
            return "{}"

        async def snap(_j: object) -> bool:
            return True

        async def publish(_pending: object) -> bool:
            return True

        runner = patch_jobs.PatchJobRunner(
            provider, snap, publish, timeout_seconds=5.0, max_active=2, max_retained=2
        )
        job1 = _make_patch_job()
        job2 = _make_patch_job()
        runner.submit(job1)
        runner._max_retained = 1
        await asyncio.sleep(0.01)
        try:
            runner.submit(job2)
        except AIError as err:
            gate.set()
            await asyncio.sleep(0.02)
            return err.code
        gate.set()
        return "no_error"

    assert asyncio.run(run()) == "job_limit"


def test_patch_job_runner_extended_job_detects_swallowed_cancellation() -> None:
    async def run() -> tuple[str, bool]:
        started = asyncio.Event()
        swallowed = asyncio.Event()
        job = _make_generate_job()

        async def provider(_j: GenerateJob) -> str:
            started.set()
            try:
                await asyncio.sleep(5.0)
            except asyncio.CancelledError:
                swallowed.set()
            return "{}"

        async def snap(_j: object) -> bool:
            return True

        async def publish(_pending: object) -> bool:
            return True

        runner = patch_jobs.PatchJobRunner(
            provider, snap, publish, timeout_seconds=1200.0, max_active=1, max_retained=2
        )
        runner.submit(job)
        await asyncio.wait_for(started.wait(), timeout=2.0)
        run_obj = runner._runs[job.jobId]
        assert run_obj.task is not None
        run_obj.task.cancel()
        await asyncio.wait_for(run_obj.finished.wait(), timeout=2.0)
        return run_obj.state.status, swallowed.is_set()

    status, swallowed_hit = asyncio.run(run())
    assert swallowed_hit is True
    assert status == "cancelled"


def test_patch_job_runner_early_stop_safe_casts_non_int_counts() -> None:
    async def run() -> patch_jobs.PatchJobStatus:
        job = _make_generate_job()

        async def provider(_j: GenerateJob, **_kw) -> str:
            raise patch_jobs._EarlyStopCaptured(
                {
                    "questions": [{"stem": "Câu 1"}],
                    "passedCount": "not-an-int",
                    "totalSlots": True,
                }
            )

        async def snap(_j: object) -> bool:
            return True

        async def publish(_pending: object) -> bool:
            return True

        runner = patch_jobs.PatchJobRunner(
            provider, snap, publish, timeout_seconds=5.0, max_active=1, max_retained=2
        )
        runner.submit(job)
        run_obj = runner._runs[job.jobId]
        await asyncio.wait_for(run_obj.finished.wait(), timeout=2.0)
        return run_obj.state

    state = asyncio.run(run())
    assert state.status == "early_stopped"
    assert state.passedCount == 1
    assert state.totalSlots == 4


def test_patch_job_runner_early_stop_fallback_sets_invalid_result_and_finished() -> None:
    async def run() -> tuple[patch_jobs.PatchJobStatus, bool]:
        job = _make_generate_job()

        async def provider(_j: GenerateJob, **_kw) -> str:
            raise patch_jobs._EarlyStopCaptured(
                {
                    "questions": ["bad-non-dict"],
                    "passedCount": 0,
                    "totalSlots": 1,
                }
            )

        async def snap(_j: object) -> bool:
            return True

        async def publish(_pending: object) -> bool:
            return True

        runner = patch_jobs.PatchJobRunner(
            provider, snap, publish, timeout_seconds=5.0, max_active=1, max_retained=2
        )
        runner.submit(job)
        run_obj = runner._runs[job.jobId]
        await asyncio.wait_for(run_obj.finished.wait(), timeout=2.0)
        return run_obj.state, run_obj.finished.is_set()

    state, finished = asyncio.run(run())
    assert finished is True
    assert state.status == "failed"
    assert state.errorCode == "invalid_result"


def test_patch_routes_confirm_maps_403_404_409() -> None:
    codes_expected = [
        ("source_license_restricted", 403),
        ("proposal_not_found", 404),
        ("invalid_math", 409),
        ("stale_snapshot", 409),
        ("exam_read_only", 409),
        ("plan_not_approved", 409),
        ("rich_document_conflict", 409),
    ]
    for code, expected_status in codes_expected:

        class Repo:
            def __init__(self, err_code: str) -> None:
                self._err_code = err_code

            @contextmanager
            def transaction(
                self, _owner_id: str, _exam_id: UUID, _job_id: UUID
            ) -> Iterator[ConfirmationState]:
                raise AIError(self._err_code, f"Lỗi {self._err_code}")
                yield  # pragma: no cover

        app = FastAPI()
        app.include_router(build_patch_confirmation_router(Repo(code), lambda: OWNER))
        resp = TestClient(app).post(
            f"/api/exams/{uuid4()}/proposals/{uuid4()}/confirm",
            json={"baseRevision": 1},
        )
        assert resp.status_code == expected_status
        assert resp.json()["detail"]["code"] == code


# ---------------------------------------------------------------------------
# 4. ai_routes.py & check_routes.py (5 tests)
# ---------------------------------------------------------------------------


def test_ai_routes_caps_check_timeout_at_300_seconds() -> None:
    seen_timeouts: list[float] = []
    real_build_check = ai_routes.build_check_router

    def spy_build_check(*args, **kwargs):
        seen_timeouts.append(kwargs["timeout_seconds"])
        return real_build_check(*args, **kwargs)

    class DummyRepo:
        @contextmanager
        def transaction(self, *_args):
            raise AIError("proposal_not_found", "x")
            yield  # pragma: no cover

    async def no_snapshot(_job: object) -> bool:
        return True

    async def no_publish(_pending: object) -> bool:
        return True

    async def noop_inputs(*_args, **_kwargs):
        raise AIError("exam_not_found", "x")

    with patch.object(ai_routes, "build_check_router", side_effect=spy_build_check):
        ai_routes.build_ai_router(
            authenticated_owner=lambda: OWNER,
            repository=DummyRepo(),
            read_patch=noop_inputs,
            read_generation=noop_inputs,
            read_check=noop_inputs,
            snapshot_is_current=no_snapshot,
            store_pending=no_publish,
            provider=None,
            timeout_seconds=900.0,
            max_active=2,
            max_retained=4,
        )
    assert seen_timeouts == [300.0]


def test_ai_routes_preserves_smaller_check_timeout() -> None:
    seen_timeouts: list[float] = []
    real_build_check = ai_routes.build_check_router

    def spy_build_check(*args, **kwargs):
        seen_timeouts.append(kwargs["timeout_seconds"])
        return real_build_check(*args, **kwargs)

    class DummyRepo:
        @contextmanager
        def transaction(self, *_args):
            raise AIError("proposal_not_found", "x")
            yield  # pragma: no cover

    async def no_snapshot(_job: object) -> bool:
        return True

    async def no_publish(_pending: object) -> bool:
        return True

    async def noop_inputs(*_args, **_kwargs):
        raise AIError("exam_not_found", "x")

    with patch.object(ai_routes, "build_check_router", side_effect=spy_build_check):
        ai_routes.build_ai_router(
            authenticated_owner=lambda: OWNER,
            repository=DummyRepo(),
            read_patch=noop_inputs,
            read_generation=noop_inputs,
            read_check=noop_inputs,
            snapshot_is_current=no_snapshot,
            store_pending=no_publish,
            provider=None,
            timeout_seconds=120.0,
            max_active=2,
            max_retained=4,
        )
    assert seen_timeouts == [120.0]


def test_check_routes_maps_quota_budget_auth_timeout_status_codes() -> None:
    mapping = [
        ("provider_quota", 429),
        ("cost_budget", 429),
        ("call_budget", 429),
        ("provider_auth", 503),
        ("provider_timeout", 504),
    ]
    for code, expected_status in mapping:
        eid, qid = uuid4(), uuid4()

        async def read_inputs(
            _owner: str,
            _exam_id: UUID,
            _question_id: UUID,
            _keys: object,
            cur_eid: UUID = eid,
            cur_qid: UUID = qid,
        ) -> CheckInputs:
            return CheckInputs(
                owner_id=OWNER,
                exam_id=cur_eid,
                base_revision=1,
                question=BlindQuestion(
                    questionId=cur_qid,
                    questionVersion=1,
                    type="mcq",
                    stem="1+1=?",
                    options=("1", "2", "3", "4"),
                ),
                saved_answer=1,
                sources=(),
            )

        async def failing_provider(_job: object, err_code: str = code) -> str:
            raise AIError(err_code, f"Error {err_code}")

        app = FastAPI()
        app.include_router(
            build_check_router(
                lambda: OWNER,
                read_inputs,
                failing_provider,
                timeout_seconds=5.0,
                max_active=2,
            )
        )
        resp = TestClient(app).post(
            f"/api/exams/{eid}/questions/{qid}/check",
            json={"consent": True, "baseRevision": 1, "questionVersion": 1, "sources": []},
        )
        assert resp.status_code == expected_status
        assert resp.json()["detail"]["code"] == code


def test_check_routes_maps_502_upstream_errors() -> None:
    for code in (
        "provider_http_error",
        "provider_empty_response",
        "incomplete_response",
        "invalid_response",
    ):
        eid, qid = uuid4(), uuid4()

        async def read_inputs(
            _owner: str,
            _exam_id: UUID,
            _question_id: UUID,
            _keys: object,
            cur_eid: UUID = eid,
            cur_qid: UUID = qid,
        ) -> CheckInputs:
            return CheckInputs(
                owner_id=OWNER,
                exam_id=cur_eid,
                base_revision=1,
                question=BlindQuestion(
                    questionId=cur_qid,
                    questionVersion=1,
                    type="mcq",
                    stem="1+1=?",
                    options=("1", "2", "3", "4"),
                ),
                saved_answer=1,
                sources=(),
            )

        async def failing_provider(_job: object, err_code: str = code) -> str:
            raise AIError(err_code, f"Upstream {err_code}")

        app = FastAPI()
        app.include_router(
            build_check_router(
                lambda: OWNER,
                read_inputs,
                failing_provider,
                timeout_seconds=5.0,
                max_active=2,
            )
        )
        resp = TestClient(app).post(
            f"/api/exams/{eid}/questions/{qid}/check",
            json={"consent": True, "baseRevision": 1, "questionVersion": 1, "sources": []},
        )
        assert resp.status_code == 502
        assert resp.json()["detail"]["code"] == code


def test_check_routes_sanitizes_secret_and_path_in_error_message() -> None:
    eid, qid = uuid4(), uuid4()

    async def read_inputs(*_args, **_kwargs) -> CheckInputs:
        return CheckInputs(
            owner_id=OWNER,
            exam_id=eid,
            base_revision=1,
            question=BlindQuestion(
                questionId=qid,
                questionVersion=1,
                type="mcq",
                stem="1+1=?",
                options=("1", "2", "3", "4"),
            ),
            saved_answer=1,
            sources=(),
        )

    async def failing_provider(_job: object) -> str:
        raise AIError(
            "provider_http_error",
            "Failed with Bearer secret-token-123456789 at C:\\Users\\thuan\\app.db",
        )

    app = FastAPI()
    app.include_router(
        build_check_router(
            lambda: OWNER,
            read_inputs,
            failing_provider,
            timeout_seconds=5.0,
            max_active=2,
        )
    )
    resp = TestClient(app).post(
        f"/api/exams/{eid}/questions/{qid}/check",
        json={"consent": True, "baseRevision": 1, "questionVersion": 1, "sources": []},
    )
    assert resp.status_code == 502
    msg = resp.json()["detail"]["message"]
    assert "secret-token" not in msg
    assert "C:\\Users\\thuan" not in msg


# ---------------------------------------------------------------------------
# 5. check_arithmetic.py (5 tests)
# ---------------------------------------------------------------------------


def test_check_arithmetic_nfc_dashes_and_decimal_latex_frac() -> None:
    assert check_arithmetic.number("−1,5") == Fraction(-3, 2)
    assert check_arithmetic.number("\u20142.5") == Fraction(-5, 2)
    assert check_arithmetic.number(r"\frac{1{,}5}{3}") == Fraction(1, 2)
    assert check_arithmetic.number(r"\dfrac{-0.5}{2}") == Fraction(-1, 4)


def test_check_arithmetic_negative_plain_frac_and_parenthesized_operand() -> None:
    assert check_arithmetic.number("1/-2") == Fraction(-1, 2)
    assert check_arithmetic.number("(-2)") == Fraction(-2)
    q = BlindQuestion(
        questionId=uuid4(),
        questionVersion=1,
        type="mcq",
        stem="Tính $x + 3$ khi $x = -2$.",
        options=("1", "-1", "5", "-5"),
    )
    res = check_arithmetic.check_substitution(q)
    assert res == (0, "Thay x = -2, tính (-2) + (3) = 1.")


def test_check_arithmetic_zero_denominator_raises_and_reports_cleanly() -> None:
    with pytest.raises(ZeroDivisionError):
        check_arithmetic.number(r"\frac{5}{0}")
    with pytest.raises(ZeroDivisionError):
        check_arithmetic.number("5/0")
    q = BlindQuestion(
        questionId=uuid4(),
        questionVersion=1,
        type="mcq",
        stem=r"Tính $x + \frac{1}{0}$ khi $x = 5$.",
        options=("0", "1", "5", "6"),
    )
    res = check_arithmetic.check_substitution(q)
    assert res is not None
    idx, explanation = res
    assert idx is None
    assert "mẫu bằng 0" in explanation


def test_check_arithmetic_substitution_handles_parens_and_preserves_explanation() -> None:
    q = BlindQuestion(
        questionId=uuid4(),
        questionVersion=1,
        type="mcq",
        stem="Tính $x \\cdot (-3)$ khi $x = \u20132$.",
        options=("6", "-6", "(-6)", "5"),
    )
    res = check_arithmetic.check_substitution(q)
    assert res is not None
    assert res[0] == 0
    assert res[1] == "Thay x = -2, tính (-2) × (-3) = 6."


def test_check_arithmetic_substitution_handles_bad_expression_safely() -> None:
    q = BlindQuestion(
        questionId=uuid4(),
        questionVersion=1,
        type="mcq",
        stem="Tính $x + 1$ khi $x = 1,2,3$.",
        options=("1", "2", "3", "4"),
    )
    assert check_arithmetic.check_substitution(q) is None


# ---------------------------------------------------------------------------
# 6. workspace_check.py (9 tests)
# ---------------------------------------------------------------------------


def test_workspace_check_router_filters_disabled_provider_families(tmp_path: Path) -> None:
    provider = SimpleNamespace(
        enabled_ai_providers=["ollama"],
        provider_name="ollama",
        model="qwen3:8b",
        gemini_key="AIzaTestDummyKey1234567890",
        gemini_free_tier=True,
        all_gemini_keys=("AIzaTestDummyKey1234567890",),
        deepseek_key="sk-deepseek-dummy-12345",
        deepseek_url="https://api.deepseek.com/v1",
        agy_available=False,
        extended_policy=None,
        team_mode=False,
    )

    async def build() -> list[str]:
        async with httpx.AsyncClient() as client:
            router = workspace_check.build_check_router_for_provider(
                client, RunLog(tmp_path / "runlog1"), provider, budget=poc_policy.CallBudget(5, 60)
            )
            return list(router.providers.keys())

    assert asyncio.run(build()) == ["ollama"]


def test_workspace_check_router_all_disabled_raises_provider_unconfigured(tmp_path: Path) -> None:
    provider = SimpleNamespace(
        enabled_ai_providers=["gemini"],
        provider_name="ollama",
        model="",
        gemini_key="",
        gemini_free_tier=False,
        all_gemini_keys=(),
        deepseek_key="",
        agy_available=False,
        extended_policy=None,
        team_mode=False,
    )

    async def run() -> None:
        async with httpx.AsyncClient() as client:
            with pytest.raises(AIError) as exc_info:
                workspace_check.build_check_router_for_provider(
                    client,
                    RunLog(tmp_path / "runlog2"),
                    provider,
                    budget=poc_policy.CallBudget(5, 60),
                )
            assert exc_info.value.code == "provider_unconfigured"

    asyncio.run(run())


def test_workspace_check_solve_sets_httpx_180s_timeout(tmp_path: Path) -> None:
    seen_timeouts: list[httpx.Timeout] = []
    real_client_cls = httpx.AsyncClient

    class SpyClient(real_client_cls):
        def __init__(self, *args, **kwargs):
            if "timeout" in kwargs and isinstance(kwargs["timeout"], httpx.Timeout):
                seen_timeouts.append(kwargs["timeout"])
            super().__init__(*args, **kwargs)

    store = WorkspaceStore(tmp_path / "s2", owner=OWNER)
    exam_id, qid = uuid4(), str(uuid4())
    store.put(
        "state",
        {
            "version": 1,
            "exams": [
                {
                    "id": str(exam_id),
                    "revision": 1,
                    "questions": [
                        {
                            "id": qid,
                            "v": 1,
                            "type": "mcq",
                            "stem": "2+2=?",
                            "options": ["1", "2", "3", "4"],
                        }
                    ],
                }
            ],
        },
    )
    provider = AgentGeneration(store, "qwen3:8b", tmp_path / "s2", job_status=lambda *_: None)
    app = FastAPI()
    workspace_check.install_workspace_check(
        app, store, provider, None, tmp_path / "s2", owner_id=OWNER
    )

    with (
        patch.object(workspace_check.httpx, "AsyncClient", SpyClient),
        patch.object(
            workspace_check,
            "build_check_router_for_provider",
            side_effect=AIError("provider_timeout", "timeout"),
        ),
    ):
        resp = TestClient(app).post(
            f"/api/exams/{exam_id}/questions/{qid}/check",
            json={"consent": True, "baseRevision": 1, "questionVersion": 1, "sources": []},
        )
    assert resp.status_code == 504
    assert len(seen_timeouts) == 1
    assert seen_timeouts[0].read == 180.0
    assert seen_timeouts[0].connect == 5.0


def test_workspace_check_read_inputs_keeps_zero_in_dict_cell_and_rejects_raw_number_cell(
    tmp_path: Path,
) -> None:
    qid = str(uuid4())
    client, eid, _ = _check_app(
        tmp_path / "dictcell",
        [
            {
                "id": qid,
                "v": 1,
                "type": "mcq",
                "stem": "Đọc bảng số liệu:",
                "options": ["0", "1", "2", "3"],
                "tables": [{"headers": ["x"], "rows": [[{"value": 0}]]}],
            }
        ],
    )
    resp = client.post(
        f"/api/exams/{eid}/questions/{qid}/check",
        json={"consent": True, "baseRevision": 1, "questionVersion": 1, "sources": []},
    )
    assert resp.status_code == 200
    payload = client.app.state.captured_jobs[0]  # type: ignore[attr-defined]
    assert "0" in payload["question"]["stem"]
    with pytest.raises(TypeError, match="invalid table cell"):
        workspace_check._table_cell_text(12)

    qid2 = str(uuid4())
    client2, eid2, _ = _check_app(
        tmp_path / "rawcell",
        [
            {
                "id": qid2,
                "v": 1,
                "type": "mcq",
                "stem": "Đọc bảng:",
                "options": ["0", "1", "2", "3"],
                "tables": [{"rows": [[12]]}],
            }
        ],
    )
    resp2 = client2.post(
        f"/api/exams/{eid2}/questions/{qid2}/check",
        json={"consent": True, "baseRevision": 1, "questionVersion": 1, "sources": []},
    )
    assert resp2.status_code == 422
    assert resp2.json()["detail"]["code"] == "invalid_question"


def test_workspace_check_read_inputs_rejects_rich_and_table_images_and_audio(
    tmp_path: Path,
) -> None:
    img_doc = {
        "type": "doc",
        "content": [{"type": "image", "attrs": {"src": "data:image/png;base64,AA=="}}],
    }
    cases = [
        {"stem": "Có ảnh", "richDoc": img_doc},
        {"stem": "Có ảnh ở đáp án", "optionDocs": [img_doc, None, None, None]},
        {"stem": "Có ảnh trong bảng", "tables": [{"rows": [[{"data": "img"}]]}]},
        {"stem": "Có âm thanh", "audio": {"src": "/audio/a.mp3"}},
        {"stem": "Có passageAudio", "passageAudio": {"src": "/audio/p.mp3"}},
    ]
    for idx, extra in enumerate(cases):
        qid = str(uuid4())
        q = {"id": qid, "v": 1, "type": "mcq", "options": ["A", "B", "C", "D"], **extra}
        client, eid, _ = _check_app(tmp_path / f"case_{idx}", [q])
        resp = client.post(
            f"/api/exams/{eid}/questions/{qid}/check",
            json={"consent": True, "baseRevision": 1, "questionVersion": 1, "sources": []},
        )
        assert resp.status_code == 422
        assert resp.json()["detail"]["code"] == "unsupported_check"

    qid_p = str(uuid4())
    client_p, eid_p, _ = _check_app(
        tmp_path / "case_passage",
        [
            {
                "id": qid_p,
                "v": 1,
                "type": "mcq",
                "stem": "Theo ngữ liệu",
                "options": ["A", "B", "C", "D"],
                "passageId": "p1",
            }
        ],
        passages=[{"id": "p1", "richDoc": img_doc}],
    )
    resp_p = client_p.post(
        f"/api/exams/{eid_p}/questions/{qid_p}/check",
        json={"consent": True, "baseRevision": 1, "questionVersion": 1, "sources": []},
    )
    assert resp_p.status_code == 422
    assert resp_p.json()["detail"]["code"] == "unsupported_check"


def test_workspace_check_read_inputs_falls_back_to_richdoc_and_rejects_none_stem(
    tmp_path: Path,
) -> None:
    qid = str(uuid4())
    client, eid, _ = _check_app(
        tmp_path / "richfallback",
        [
            {
                "id": qid,
                "v": 1,
                "type": "mcq",
                "stem": "   ",
                "richDoc": {
                    "type": "doc",
                    "content": [
                        {"type": "paragraph", "content": [{"type": "text", "text": "Từ richDoc"}]}
                    ],
                },
                "options": ["A", "B", "C", "D"],
            }
        ],
    )
    resp = client.post(
        f"/api/exams/{eid}/questions/{qid}/check",
        json={"consent": True, "baseRevision": 1, "questionVersion": 1, "sources": []},
    )
    assert resp.status_code == 200
    assert "Từ richDoc" in client.app.state.captured_jobs[0]["question"]["stem"]  # type: ignore[attr-defined]

    qid2 = str(uuid4())
    client2, eid2, _ = _check_app(
        tmp_path / "nonestem",
        [{"id": qid2, "v": 1, "type": "mcq", "stem": None, "options": ["A", "B", "C", "D"]}],
    )
    resp2 = client2.post(
        f"/api/exams/{eid2}/questions/{qid2}/check",
        json={"consent": True, "baseRevision": 1, "questionVersion": 1, "sources": []},
    )
    assert resp2.status_code == 422


def test_workspace_check_read_inputs_includes_headers_and_passage_within_limit(
    tmp_path: Path,
) -> None:
    qid = str(uuid4())
    long_passage = "Đoạn ngữ liệu dài " * 2500
    client, eid, _ = _check_app(
        tmp_path,
        [
            {
                "id": qid,
                "v": 1,
                "type": "mcq",
                "stem": "Câu hỏi đọc hiểu",
                "options": ["A", "B", "C", "D"],
                "passageId": "p1",
                "tables": [{"headers": ["Cột 1", "Cột 2"], "rows": [[{"text": "Giá trị 1"}, "y"]]}],
            }
        ],
        passages=[{"id": "p1", "text": long_passage}],
    )
    resp = client.post(
        f"/api/exams/{eid}/questions/{qid}/check",
        json={"consent": True, "baseRevision": 1, "questionVersion": 1, "sources": []},
    )
    assert resp.status_code == 200
    stem = client.app.state.captured_jobs[0]["question"]["stem"]  # type: ignore[attr-defined]
    assert "Cột 1" in stem
    assert "Đoạn ngữ liệu dài" in stem
    assert len(stem) <= workspace_check.MAX_BLOCK_TEXT


def test_rubric_item_adjustment_supports_points_q4_and_rejects_bool_nan_empty() -> None:
    ok_q4 = workspace_check.RubricItemAdjustment(text="Lập luận đúng", pointsQ4=8.0)
    assert ok_q4.pointsQ4 == 8.0

    with pytest.raises(ValidationError):
        workspace_check.RubricItemAdjustment(text="Thiếu điểm")
    with pytest.raises(ValidationError):
        workspace_check.RubricItemAdjustment(text="Bool điểm", points=True)  # type: ignore[arg-type]
    with pytest.raises(ValidationError):
        workspace_check.RubricItemAdjustment(text="NaN điểm", pointsQ4=float("nan"))


def test_patch_essay_rubric_checks_draft_status_and_clears_stale_fields(tmp_path: Path) -> None:
    qid = str(uuid4())
    essay_q = {
        "id": qid,
        "v": 2,
        "type": "essay",
        "stem": "Giải phương trình.",
        "points": 1.0,
        "rubric": [{"text": "Cũ", "points": 1.0}],
        "check": {"status": "matched"},
        "approval": {"status": "approved"},
        "answerReview": {"status": "matched"},
        "verification": {"status": "verified"},
        "verificationStatus": "verified",
        "approvalStatus": "approved",
    }
    ro_client, ro_eid, _ = _check_app(tmp_path / "ro", [dict(essay_q)], draft_status="published")
    ro_resp = ro_client.patch(
        f"/api/exams/{ro_eid}/questions/{qid}/rubric",
        json={"expectedRevision": 1, "rubric": [{"text": "Mới", "pointsQ4": 4}]},
    )
    assert ro_resp.status_code == 409
    assert ro_resp.json()["detail"]["code"] == "exam_read_only"

    draft_client, draft_eid, _ = _check_app(
        tmp_path / "draft", [dict(essay_q)], draft_status="draft"
    )
    ok_resp = draft_client.patch(
        f"/api/exams/{draft_eid}/questions/{qid}/rubric",
        json={"expectedRevision": 1, "rubric": [{"text": "Bước 1", "pointsQ4": 4}]},
    )
    assert ok_resp.status_code == 200
    body = ok_resp.json()
    assert body["questionVersion"] == 3
    q_after = body["question"]
    for stale_key in ("check", "approval", "answerReview", "verification"):
        assert stale_key not in q_after
    assert q_after["verificationStatus"] == "unverified"
    assert q_after["approvalStatus"] == "draft"


# ---------------------------------------------------------------------------
# 7. errors.py & poc_trace.py (5 tests)
# ---------------------------------------------------------------------------


def test_errors_redacts_secrets_and_os_paths_while_preserving_safe_text() -> None:
    raw = (
        "Bearer abcdefghij12345 tvly-xyz987654321 "
        "api_key=my_secret_key_99 password: topsecretpass "
        "C:\\Users\\thuan\\repo\\local.sqlite D:/work/file.py \\\\nas\\share\\a.db "
        "/home/thuan/secret.json /var/log/mach.log | "
        "Giữ https://example.com/a/b, 1/2, /api/exams/1/check, Word/PDF, mục lục/YCCĐ."
    )
    clean = errors.sanitize_teacher_error_message("provider_http_error", raw)
    for leaked in (
        "abcdefghij12345",
        "tvly-xyz987654321",
        "my_secret_key_99",
        "topsecretpass",
        "C:\\Users\\thuan",
        "D:/work/file.py",
        "\\\\nas\\share",
        "/home/thuan",
        "/var/log/mach.log",
    ):
        assert leaked not in clean
    for preserved in (
        "https://example.com/a/b",
        "1/2",
        "/api/exams/1/check",
        "Word/PDF",
        "mục lục/YCCĐ",
    ):
        assert preserved in clean


def test_errors_translate_pydantic_skips_none_bounds() -> None:
    msg = errors._translate_pydantic_item(
        {"loc": ("body", "points"), "type": "greater_than_equal", "ctx": {"ge": None}}
    )
    assert "None" not in msg


def test_poc_trace_tool_calls_ignores_malformed_structures() -> None:
    assert poc_trace.tool_calls(None, "openai") == []
    assert poc_trace.tool_calls(
        {"message": {"content": '{"action": "check_exam", "arguments": {"n": 1}}'}},
        "structured",
    ) == [{"name": "check_exam", "arguments": {"n": 1}}]
    assert poc_trace.tool_calls({"message": {"content": 123}}, "structured") == []
    assert poc_trace.tool_calls(
        {
            "choices": [
                {
                    "message": {
                        "tool_calls": [
                            None,
                            {"function": {"name": "g", "arguments": '{"a": 1}'}, "id": "c1"},
                        ]
                    }
                }
            ]
        },
        "openai",
    ) == [{"name": "g", "arguments": {"a": 1}, "id": "c1"}]


def test_poc_trace_feedback_and_repair_tolerate_non_dict_entries() -> None:
    events = [
        None,
        "scalar",
        {"event": "teacher_feedback", "matches": None},
    ]
    assert poc_trace.feedback_matches(events, {"questions": []}) is False
    req = {
        "messages": [
            None,
            {"role": "user", "content": json.dumps({"repairOrdinals": [0]})},
        ]
    }
    assert poc_trace.repair_submission(None, {"questions": []}, {}) == {"questions": []}
    with pytest.raises(ValueError, match="Phạm vi sửa"):
        poc_trace.repair_submission(
            req,
            {"questions": []},
            {"report": {"errors": None}, "arguments": {"questions": [None]}},
        )


def test_poc_trace_inspect_run_redacts_output_and_skips_non_dict_events(tmp_path: Path) -> None:
    (tmp_path / "request.json").write_text(
        json.dumps({"note": "Bearer secret_token_123456"}), encoding="utf-8"
    )
    (tmp_path / "result.json").write_text(
        json.dumps({"path": "C:\\Users\\thuan\\secret.txt"}), encoding="utf-8"
    )
    (tmp_path / "events.jsonl").write_text(
        '"oops"\n' + json.dumps({"event": "response", "text": "tvly-secretkey99"}) + "\n",
        encoding="utf-8",
    )
    summary = poc_trace.inspect_run(tmp_path)
    dumped = json.dumps(summary, ensure_ascii=False)
    assert "secret_token_123456" not in dumped
    assert "C:\\Users\\thuan" not in dumped
    assert "tvly-secretkey99" not in dumped


# ---------------------------------------------------------------------------
# 8. source_policy.py & poc_policy.py (6 tests)
# ---------------------------------------------------------------------------


def test_source_policy_lookup_nfc_and_casefold_matching() -> None:
    db = sqlite3.connect(":memory:")
    db.execute("CREATE TABLE curriculum_sources (id TEXT PRIMARY KEY, license_status TEXT)")
    db.execute(
        "INSERT INTO curriculum_sources (id, license_status) VALUES ('ChânTrời-ABC', 'revoked')"
    )
    nfd_upper = "CHA\u0302NTRO\u031b\u0300I-abc"
    status_map = source_policy.lookup_curriculum_license_statuses(db, [nfd_upper])
    assert status_map.get("chântrời-abc") == "revoked"


def test_source_policy_is_source_revoked_matches_nfd_and_casefold() -> None:
    db = sqlite3.connect(":memory:")
    db.execute("CREATE TABLE curriculum_sources (id TEXT PRIMARY KEY, license_status TEXT)")
    db.execute(
        "INSERT INTO curriculum_sources (id, license_status) VALUES ('SáchToán12', 'revoked')"
    )
    item = {"sourceId": "SA\u0301CHTOA\u0301N12", "sourceKind": "curriculum_catalog"}
    assert source_policy.is_source_revoked(item, db=db) is True


def test_source_policy_embedded_non_str_invalid_and_filter_empty_entry() -> None:
    assert source_policy.embedded_license_status({"licenseStatus": 123}) == "invalid"
    assert source_policy.embedded_license_status({"licenseStatus": None}) is None
    db = sqlite3.connect(":memory:")
    db.execute("CREATE TABLE curriculum_sources (id TEXT PRIMARY KEY, license_status TEXT)")
    db.execute("INSERT INTO curriculum_sources (id, license_status) VALUES ('doc1', 'allowed')")
    db.execute("INSERT INTO curriculum_sources (id, license_status) VALUES ('doc2', 'revoked')")
    filtered = source_policy.filter_allowed_docs_for_hybrid(
        db, [(), ("doc1", "t1"), ("DOC2", "t2")]
    )
    assert filtered == [("doc1", "t1")]


def test_poc_policy_budget_rejects_bool_and_non_finite() -> None:
    with pytest.raises(ValueError):
        poc_policy.CallBudget(seconds=True)  # type: ignore[arg-type]
    with pytest.raises(ValueError):
        poc_policy.CallBudget(seconds=float("nan"))
    with pytest.raises(ValueError):
        poc_policy.ExtendedCallBudget(seconds=float("inf"))


def test_poc_policy_extended_budget_near_deadline_guards() -> None:
    budget = poc_policy.ExtendedCallBudget(max_calls=5, seconds=100)
    with pytest.raises(ValueError):
        budget.near_deadline(reserve_seconds=True)  # type: ignore[arg-type]
    with pytest.raises(ValueError):
        budget.near_deadline(reserve_seconds=float("nan"))
    assert isinstance(budget.near_deadline(reserve_seconds=5.0), bool)


def test_poc_policy_report_from_trace_tolerates_malformed_events_and_hashes() -> None:
    out = poc_policy.report_from_trace(
        [
            None,
            "not-a-dict",
            {"event": "tool_call", "tool": "check_exam", "generationAttempt": 1},
            {"event": "blind_content_check", "errors": None},
            {
                "event": "check_report",
                "candidateHash": "short-hash",
                "toolName": "blind_content_check",
                "status": "PASS",
            },
        ]
    )
    assert out["generationAttempt"] == 1
    assert "candidateHash" not in out


# ---------------------------------------------------------------------------
# 9. local_credentials.py (4 tests)
# ---------------------------------------------------------------------------


def test_local_credentials_restrict_subproc_failure_raises_generic_oserror(
    tmp_path: Path,
) -> None:
    target = tmp_path / "ai-connections.json"
    target.write_text("{}", encoding="utf-8")
    with patch.object(
        lc.subprocess,
        "run",
        side_effect=lc.subprocess.SubprocessError("secret-command-detail C:\\Users\\x"),
    ):
        with patch.object(lc.os, "name", "nt"):
            with pytest.raises(OSError, match="Không đặt được quyền riêng") as exc_info:
                lc.restrict_to_current_user(target)
    assert "secret-command-detail" not in str(exc_info.value)


def test_local_credentials_blocks_symlink_and_junction_on_load_save_clear(
    tmp_path: Path,
) -> None:
    store = lc.LocalConnectionStore(tmp_path)
    with patch.object(Path, "is_symlink", return_value=True):
        with pytest.raises(OSError):
            store.load()
        with pytest.raises(OSError):
            store.save({"geminiKey": "x"})
        with pytest.raises(OSError):
            store.clear()

    if hasattr(Path, "is_junction"):
        with patch.object(Path, "is_junction", return_value=True):
            with pytest.raises(OSError):
                store.load()


def test_local_credentials_save_normalizes_nfc_and_converts_nan_to_oserror(
    tmp_path: Path,
) -> None:
    store = lc.LocalConnectionStore(tmp_path)
    with (
        patch.object(lc, "restrict_to_current_user"),
        patch.object(lc, "protect", side_effect=lambda data, *, decrypt=False: data),
    ):
        store.save({"kho\u0301a": "gia\u0301 tri\u0323"})
        loaded = store.load()
        assert loaded == {"khóa": "giá trị"}

        with pytest.raises(OSError):
            store.save({"bad": float("nan")})


def test_local_credentials_load_preserves_corrupt_file_bytes(tmp_path: Path) -> None:
    store = lc.LocalConnectionStore(tmp_path)
    corrupt = "{broken json!!!"
    store.path.write_text(corrupt, encoding="utf-8")
    with pytest.raises(OSError):
        store.load()
    assert store.path.read_text(encoding="utf-8") == corrupt


# ---------------------------------------------------------------------------
# 10. page_geometry.py & presentation.py (3 tests)
# ---------------------------------------------------------------------------


def test_page_geometry_handles_non_mapping_and_nan_gracefully() -> None:
    w_none, h_none, m_none, c_none = pg.page_geometry(None)
    w_list, h_list, m_list, c_list = pg.page_geometry([])  # type: ignore[arg-type]
    _, _, m_nan, _ = pg.page_geometry({"marginLeft": float("nan")})
    assert (w_none, h_none, m_none, c_none) == pg.page_geometry({})
    assert (w_list, h_list, m_list, c_list) == pg.page_geometry({})
    assert all(math.isfinite(val) for val in m_nan)


def test_presentation_script_section_split_dom_heading_media_and_input_guard() -> None:
    script = presentation.PRESENTATION_SCRIPT
    assert "split(' ').filter(Boolean)" in script
    assert "DOCUMENT_POSITION_FOLLOWING" in script
    assert "activeHeadings" in script
    assert "pauseHiddenMedia" in script
    assert "input,textarea,select,audio,video" in script


def test_presentation_css_unchanged_contract_markers() -> None:
    css = presentation.PRESENTATION_CSS
    assert ".exam-presentation-toolbar" in css
    assert ".exam-presenting" in css
    assert "[data-exam-section-header]:not(.is-current)" in css


# ---------------------------------------------------------------------------
# 11. workshop_seed.py (5 tests)
# ---------------------------------------------------------------------------


def test_workshop_seed_status_empty_db_is_strict_read_only(tmp_path: Path) -> None:
    db_file = tmp_path / "empty_workshop.sqlite"
    sqlite3.connect(db_file).close()
    with sqlite3.connect(f"file:{db_file}?mode=ro", uri=True) as ro_conn:
        status = get_workshop_seed_status(ro_conn, owner_id=OWNER)
    assert status["ok"] is True
    assert status["seeded"] is False
    assert all(v == 0 for v in status["counts"].values())
    with sqlite3.connect(db_file) as conn:
        tables = conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'").fetchall()
    assert tables == []


def test_workshop_seed_multi_owner_isolation(tmp_path: Path) -> None:
    store = WorkspaceStore(tmp_path, owner="teacher-a")
    res_a = seed_workshop_demo_data(store, owner_id="teacher-a")
    res_b = seed_workshop_demo_data(store, owner_id="teacher-b")
    assert res_a["ok"] is True
    assert res_b["ok"] is True

    status_a = get_workshop_seed_status(store, owner_id="teacher-a")
    status_b = get_workshop_seed_status(store, owner_id="teacher-b")
    assert status_a["seeded"] is True
    assert status_b["seeded"] is True
    assert status_a["counts"]["exam_rooms"] == 1
    assert status_b["counts"]["exam_rooms"] == 1
    assert status_a["counts"]["submissions"] == 7
    assert status_b["counts"]["submissions"] == 7


def test_workshop_seed_math_essay_formula_fixed_in_question_and_attempts(tmp_path: Path) -> None:
    store = WorkspaceStore(tmp_path, owner=OWNER)
    seed_workshop_demo_data(store, owner_id=OWNER)
    state = store.get("state")["value"]
    math_exam = next(
        e for e in state["exams"] if str(e.get("demoSeedKey", "")).endswith("exam-toan12")
    )
    q_es = next(q for q in math_exam["questions"] if q.get("type") == "essay")
    assert "2x + y - m(m^2 - 1) = 0" in q_es["explanation"]
    assert "2m(m^2 - 1)" not in q_es["explanation"]

    with store.connect() as db:
        rows = db.execute("SELECT attempt_id, response_json FROM attempt_answers").fetchall()
    joined = "\n".join(str(row[1]) for row in rows)
    assert "2m(m² - 1)" not in joined
    assert "2m³ - 2m" not in joined
    assert "m(m² - 1)" in joined


def test_workshop_seed_attaches_deterministic_block_ids_and_approval(tmp_path: Path) -> None:
    store1 = WorkspaceStore(tmp_path / "run1", owner=OWNER)
    store2 = WorkspaceStore(tmp_path / "run2", owner=OWNER)
    seed_workshop_demo_data(store1, owner_id=OWNER)
    seed_workshop_demo_data(store2, owner_id=OWNER)

    e1 = next(
        e
        for e in store1.get("state")["value"]["exams"]
        if str(e.get("demoSeedKey", "")).endswith("exam-toan12")
    )
    e2 = next(
        e
        for e in store2.get("state")["value"]["exams"]
        if str(e.get("demoSeedKey", "")).endswith("exam-toan12")
    )
    assert e1["blockIds"] == e2["blockIds"]
    q1 = e1["questions"][0]
    q2 = e2["questions"][0]
    assert q1["blockIds"] == q2["blockIds"]
    assert q1["approval"]["status"] == "approved"
    assert q1["approvalStatus"] == "approved"


def test_workshop_seed_status_counts_scoped_and_resilient_to_missing_tables(tmp_path: Path) -> None:
    db_file = tmp_path / "partial.sqlite"
    with sqlite3.connect(db_file) as conn:
        conn.execute("CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT, rev INTEGER)")
        conn.execute(
            "INSERT INTO kv (key, value, rev) VALUES (?, ?, 1)",
            ("workshop_seeded:u1", json.dumps({"seededAt": 1000})),
        )
        conn.execute(
            "INSERT INTO kv (key, value, rev) VALUES (?, ?, 1)",
            ("state", json.dumps({"exams": [{"id": "e1"}]})),
        )
        conn.commit()
    with sqlite3.connect(f"file:{db_file}?mode=ro", uri=True) as ro_conn:
        st_u1 = get_workshop_seed_status(ro_conn, owner_id="u1")
        st_u2 = get_workshop_seed_status(ro_conn, owner_id="u2")
    assert st_u1["seeded"] is True
    assert st_u2["seeded"] is False
    assert st_u1["counts"]["submissions"] == 0
    assert st_u1["counts"]["community_shares"] == 0
