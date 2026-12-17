"""Nguồn Vi tích phân không bị ngữ cảnh Địa lí lấn át; fast kết thúc đúng hạn."""

import asyncio
import json
import time
from uuid import uuid4

import pytest
from fastapi import FastAPI

from mach_backend.ai_contract import AIError
from mach_backend.auto_create import (
    AutoCreateRequest,
    register_auto_create_routes,
    source_request_context,
)
from mach_backend.poc_policy import ExtendedCallBudget


def test_calculus_source_is_math_and_university():
    sources = [
        {
            "name": "Đề thi Vi tích phân 2B HCMUS.pdf",
            "text": "TRƯỜNG ĐẠI HỌC KHOA HỌC TỰ NHIÊN\nTên học phần: Vi tích phân 2B",
        }
    ]
    assert source_request_context("Tạo đề dựa theo file", sources) == ("Toán", True)
    with pytest.raises(AIError) as error:
        source_request_context("Soạn đề môn Địa lí", sources)
    assert error.value.code == "source_subject_mismatch"


def test_fast_never_waits_forever_for_generation_and_uses_source_subject(tmp_path, monkeypatch):
    class ShortBudget(ExtendedCallBudget):
        def __init__(self, max_calls, seconds):
            assert seconds == 120
            super().__init__(max_calls, 1.2)

    monkeypatch.setattr("mach_backend.auto_create.ExtendedCallBudget", ShortBudget)

    async def run():
        purposes, payloads, cancelled = [], [], []

        async def model(purpose, body):
            purposes.append(purpose)
            payloads.append(json.dumps(body, ensure_ascii=False))
            try:
                await asyncio.Event().wait()
            finally:
                cancelled.append(purpose)

        app = FastAPI()
        register_auto_create_routes(app, agent_call=model, directory=tmp_path)
        route = next(r for r in app.routes if r.path.endswith("/agent/auto-create"))
        body = AutoCreateRequest(
            prompt="Soạn 2 câu dựa theo tài liệu",
            subject="Địa lí",
            grade="12",
            timePreset="fast",
            consentGiven=True,
            sources=[
                {
                    "docId": str(uuid4()),
                    "name": "Vi tích phân 2B.pdf",
                    "page": 1,
                    "text": "Tên học phần: Vi tích phân 2B. Tính tích phân kép.",
                }
            ],
        )
        response = await route.endpoint(str(uuid4()), body)
        started = time.monotonic()
        async with asyncio.timeout(4):
            frames = [frame async for frame in response.body_iterator]
        text = "".join(frames)
        assert time.monotonic() - started < 3
        assert "M03_EXAM_BLUEPRINT" not in purposes
        assert purposes and cancelled
        assert all("Địa lí" not in payload for payload in payloads)
        assert any("Toán" in payload for payload in payloads)
        assert any("Đại học" in payload for payload in payloads)
        assert any("Vi tích phân 2B.pdf" in payload for payload in payloads)
        assert "event: early_stopped" in text or "event: error" in text
        assert "event: complete" not in text

    asyncio.run(run())


def test_selected_empty_source_cannot_fall_back_to_geography(tmp_path):
    async def run():
        app = FastAPI()
        register_auto_create_routes(app, directory=tmp_path)
        route = next(r for r in app.routes if r.path.endswith("/agent/auto-create"))
        response = await route.endpoint(
            str(uuid4()),
            AutoCreateRequest(
                prompt="Soạn đề theo file",
                subject="Địa lí",
                consentGiven=True,
                sources=[{"docId": str(uuid4()), "name": "Vi tích phân.pdf", "text": ""}],
            ),
        )
        assert response.status_code == 422
        assert json.loads(response.body)["code"] == "missing_source"

    asyncio.run(run())


def test_independent_check_cannot_outlive_remaining_budget():
    from mach_backend.auto_create import _run_auto_independent_checks

    async def run():
        stopped = []

        async def model(*args):
            try:
                await asyncio.Event().wait()
            finally:
                stopped.append(True)

        # Keep the start check healthy but give the await a short deadline.
        class Budget:
            def near_deadline(self, reserve_seconds=1):
                return False

            def remaining(self):
                return 0.02

        question = {
            "stem": "Tính 1+1",
            "type": "mcq",
            "options": ["1", "2", "3", "4"],
            "answer": 1,
            "explanation": "1+1=2",
        }
        async with asyncio.timeout(1):
            await _run_auto_independent_checks(
                [question],
                [],
                subject="Toán",
                grade="10",
                curriculum_mode="custom_source",
                active_agent_call=model,
                router=None,
                has_live=False,
                budget=Budget(),
                record_model=lambda _: None,
            )
        assert stopped
        assert not question.get("independentCheck", {}).get("ok", False)

    asyncio.run(run())
