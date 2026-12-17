"""Hết hạn ở lô sau phải trả lại các câu đã qua kiểm, không trả bản chưa kiểm."""

import asyncio
from uuid import uuid4

import pytest

from mach_backend import matrix_agent
from mach_backend.ai_contract import AIError
from mach_backend.ai_questions import ExamSlot, GenerateJob


@pytest.mark.parametrize("code", ["timeout", "provider_timeout", "call_budget"])
def test_timeout_after_verified_batch_returns_partial(monkeypatch, code):
    job = GenerateJob(
        jobId=uuid4(),
        ownerId="fixture",
        examId=uuid4(),
        baseRevision=1,
        subject="Toán",
        grade="10",
        requireEvidence=False,
        sources=(),
        slots=tuple(ExamSlot(type="mcq", topic="Hàm số", level=0, points=1) for _ in range(10)),
    )
    verified = [{"stem": f"Câu đã kiểm {i}", "type": "mcq", "level": 0} for i in range(6)]
    calls = []

    async def batch(*args, **kwargs):
        calls.append(1)
        if len(calls) == 2:
            raise AIError(code, "Fixture deadline")
        return {
            "status": "ready_for_teacher_review",
            "proposal": {"questions": verified},
            "report": {"ok": True},
        }

    monkeypatch.setattr(matrix_agent, "_run_matrix_agent_single", batch)
    result = asyncio.run(matrix_agent.run_chunked_matrix_agent(job, None, lambda *a, **k: None))
    assert result["status"] == "early_stopped"
    assert result["partialQuestions"] == verified
    assert result["passedCount"] == 6 and result["totalSlots"] == 10
    assert result["saved"] is False
    assert len(calls) == 2


def test_timeout_before_any_verified_question_is_not_success(monkeypatch):
    job = GenerateJob(
        jobId=uuid4(),
        ownerId="fixture",
        examId=uuid4(),
        baseRevision=1,
        subject="Toán",
        grade="10",
        requireEvidence=False,
        sources=(),
        slots=tuple(ExamSlot(type="mcq", topic="Hàm số", level=0, points=1) for _ in range(10)),
    )

    async def batch(*args, **kwargs):
        raise AIError("timeout", "Fixture deadline")

    monkeypatch.setattr(matrix_agent, "_run_matrix_agent_single", batch)
    with pytest.raises(AIError) as error:
        asyncio.run(matrix_agent.run_chunked_matrix_agent(job, None, lambda *a, **k: None))
    assert error.value.code == "timeout"
