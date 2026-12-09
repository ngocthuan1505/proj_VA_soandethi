"""Kiểm định toàn bộ các bản vá Wave 7 cho stream AGY, router, auto_create, rich_patch và check."""

import asyncio
import json
from copy import deepcopy
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

import anyio
import pytest
from fastapi.testclient import TestClient

from mach_backend import agy_cli_model, auto_create, check_arithmetic
from mach_backend.agy_cli_model import AgyCliModel
from mach_backend.ai_contract import (
    AIError,
    BlockTarget,
    PatchJob,
    PatchProposal,
    TextEdit,
    validate_math_markers,
)
from mach_backend.ai_questions import (
    MAX_MATRIX_QUESTIONS,
    ExamSlot,
    GenerateJob,
    _parse_short_fraction,
    short_answers_equivalent,
    validate_generation,
)
from mach_backend.ai_router import CircuitBreaker, FixedTaskRouter
from mach_backend.local_workspace import create_app
from mach_backend.matrix_agent import _run_matrix_agent_single
from mach_backend.patch_confirmation import ConfirmationState, PendingPatch, apply_patch
from mach_backend.patch_jobs import PatchJobRunner
from mach_backend.poc_scoped_patch import prepare_questions
from mach_backend.rich_patch import project, text_to_rich_doc, update_rich


def test_agy_windows_cmd_forces_stdin_and_kill_tree_shields(monkeypatch, tmp_path):
    monkeypatch.setattr("mach_backend.agy_cli_model.detect_agy_cli", lambda _: r"C:\bin\agy.cmd")
    monkeypatch.setattr("mach_backend.agy_cli_model._is_windows", lambda: True)
    seen_cmds: list[list[str]] = []
    seen_stdin: list[bytes] = []

    class FakeStream:
        def __init__(self, lines: list[bytes]) -> None:
            self._lines = list(lines)

        async def readline(self) -> bytes:
            return self._lines.pop(0) if self._lines else b""

        async def read(self) -> bytes:
            return b""

    class FakeStdin:
        def write(self, data: bytes) -> None:
            seen_stdin.append(data)

        async def drain(self) -> None:
            return None

        def close(self) -> None:
            return None

    class FakeTransport:
        def __init__(self) -> None:
            self.closed = False

        def is_closing(self) -> bool:
            return self.closed

        def close(self) -> None:
            self.closed = True

    class FakeProcess:
        def __init__(self, *, returncode=None) -> None:
            self.pid = 43210
            self.returncode = returncode
            self.stdin = FakeStdin()
            self.stdout = FakeStream(
                [
                    json.dumps(
                        {"event": "result", "result": {"status": "SUCCESS", "response": "OK"}}
                    ).encode()
                    + b"\n"
                ]
            )
            self.stderr = FakeStream([])
            self._transport = FakeTransport()
            self.killed = False

        def kill(self) -> None:
            self.killed = True
            self.returncode = -9

        async def wait(self) -> int:
            if self.returncode is None:
                self.returncode = 0
            return self.returncode

    async def fake_exec(*cmd, **_kwargs):
        seen_cmds.append(list(cmd))
        return FakeProcess(returncode=None)

    monkeypatch.setattr("mach_backend.agy_cli_model.asyncio.create_subprocess_exec", fake_exec)
    model = AgyCliModel(log=None, timeout_seconds=5)
    res = asyncio.run(model("chat", {"messages": [{"role": "user", "content": "A & B\nC"}]}))
    assert res["content"] == "OK"
    assert "--input-format" in seen_cmds[0] and "-p" not in seen_cmds[0]
    assert b"A & B" in b"".join(seen_stdin)

    taskkill_calls: list[list[str]] = []
    monkeypatch.setattr(
        agy_cli_model.subprocess,
        "run",
        lambda cmd, **_kw: taskkill_calls.append(list(cmd)) or SimpleNamespace(returncode=0),
    )

    async def run_shielded_kill():
        proc = FakeProcess(returncode=0)
        with anyio.CancelScope() as scope:
            scope.cancel()
            await model._kill_process_tree(proc, force_tree=True)
        assert proc._transport.closed is True

    asyncio.run(run_shielded_kill())
    assert taskkill_calls == [["taskkill", "/F", "/T", "/PID", "43210"]]


def test_ai_router_converts_inner_timeout_to_provider_timeout_and_falls_back():
    async def run():
        calls: list[str] = []

        async def slow_primary(_purpose, _body):
            calls.append("primary")
            raise TimeoutError("inner socket timeout")

        async def backup(_purpose, _body):
            calls.append("backup")
            return {"content": '{"ok": true}', "model": "deepseek-flash"}

        cb = CircuitBreaker()
        router = FixedTaskRouter(
            {"agy_fast": slow_primary, "deepseek_chat": backup}, circuit_breaker=cb
        )
        res = await router("matrix", {"messages": [{"role": "user", "content": "test"}]})
        assert calls == ["agy_fast", "deepseek_chat"] or calls == ["primary", "backup"]
        assert res["fallbackFrom"] == "agy_fast"
        assert cb.is_open("agy_fast") is True
        assert cb._open_reason.get("agy_fast") == "provider_timeout"

    asyncio.run(run())


def test_auto_create_asgi24_disconnect_ping_and_choice_group(monkeypatch):
    async def run_disconnect_and_ping():
        cancelled = asyncio.Event()
        released = asyncio.Event()

        async def stream_gen():
            try:
                yield "data: start\n\n"
                await asyncio.Event().wait()
            except asyncio.CancelledError:
                cancelled.set()
                raise
            finally:
                released.set()

        resp = auto_create._AutoCreateResponse(stream_gen(), media_type="text/event-stream")
        sent: list[dict] = []
        disconnect_gate = asyncio.Event()

        async def receive():
            await disconnect_gate.wait()
            return {"type": "http.disconnect"}

        async def send(msg):
            sent.append(msg)
            if msg.get("body"):
                disconnect_gate.set()

        scope = {"type": "http", "asgi": {"spec_version": "2.4"}}
        await asyncio.wait_for(resp(scope, receive, send), timeout=2.0)
        assert cancelled.is_set() and released.is_set()

    asyncio.run(run_disconnect_and_ping())

    # Verify normalized choiceGroup total_points & slot preservation
    slots = (
        ExamSlot(type="mcq", topic="Chung", level=0, points=6.0),
        ExamSlot(
            type="truefalse",
            topic="Nhánh A",
            level=1,
            points=4.0,
            choiceGroup=" Track A ",
            subLevels=(0, 1, 2, 3),
            scoringMode="cv7991_graduated",
        ),
        ExamSlot(
            type="truefalse",
            topic="Nhánh B",
            level=1,
            points=4.0,
            choiceGroup="Track B",
            subLevels=(0, 1, 2, 3),
            scoringMode="cv7991_graduated",
        ),
    )
    q_common = auto_create._normalize_question_for_slot(
        {
            "stem": "Câu chung?",
            "options": ["1", "2", "3", "4"],
            "answer": 0,
            "explanation": "Giải thích.",
        },
        slots[0],
        0,
        [],
    )
    q_a = auto_create._normalize_question_for_slot(
        {
            "stem": "Câu A?",
            "options": ["a", "b", "c", "d"],
            "truthValues": [True, False, True, False],
            "explanation": "Giải thích A.",
        },
        slots[1],
        1,
        [],
    )
    q_b = auto_create._normalize_question_for_slot(
        {
            "stem": "Câu B?",
            "options": ["a", "b", "c", "d"],
            "truthValues": [True, False, True, False],
            "explanation": "Giải thích B.",
        },
        slots[2],
        2,
        [],
    )
    assert q_a["choiceGroup"] == " Track A "
    assert q_a["subLevels"] == [0, 1, 2, 3]
    assert q_a["scoringMode"] == "cv7991_graduated"
    assert auto_create.verify_auto_questions([q_common, q_a, q_b], slots) == []

    q_bad = {**q_a, "choiceGroup": "Wrong"}
    issues = auto_create.verify_auto_questions([q_common, q_bad, q_b], slots)
    assert any(iss["code"] == "choice_group_mismatch" for iss in issues)


def test_auto_create_phase2_timeout_emits_ping_and_casefold_total(monkeypatch, tmp_path):
    async def run():
        from fastapi import FastAPI

        orig_wait_for = asyncio.wait_for

        async def fast_wait_for(aw, timeout=None):
            if timeout == 15.0:
                return await orig_wait_for(aw, timeout=0.02)
            return await orig_wait_for(aw, timeout=timeout)

        monkeypatch.setattr(auto_create.asyncio, "wait_for", fast_wait_for)
        custom_slots = (
            ExamSlot(type="mcq", topic="Chung", level=0, points=6.0),
            ExamSlot(type="mcq", topic="A1", level=0, points=2.0, choiceGroup="Nhóm A"),
            ExamSlot(type="mcq", topic="A2", level=0, points=2.0, choiceGroup=" nhóm a "),
            ExamSlot(type="mcq", topic="B1", level=0, points=4.0, choiceGroup="Nhóm B"),
        )

        async def fake_propose(_plan_req, _call):
            return {
                "matrix": [
                    {"topic": s.topic, "type": s.type, "level": s.level, "count": 1}
                    for s in custom_slots
                ],
                "metadata": {"title": "Đề thử", "subject": "Toán", "grade": 9, "minutes": 45},
                "notes": "",
            }

        monkeypatch.setattr(auto_create, "propose_structure", fake_propose)
        monkeypatch.setattr(auto_create, "matrix_slots", lambda _rows: custom_slots)
        gate = asyncio.Event()
        seen_slot_groups: list[str | None] = []

        async def model(purpose, body):
            req = json.loads(body["messages"][1]["content"])
            if "slots" in req:
                await gate.wait()
                for s in req["slots"]:
                    seen_slot_groups.append(s.get("choiceGroup"))
                return {
                    "content": json.dumps(
                        {
                            "questions": [
                                {
                                    "stem": f"Câu hỏi số {s['ordinal']} về {s['topic']}?",
                                    "options": ["Đúng", "Sai 1", "Sai 2", "Sai 3"],
                                    "answer": 0,
                                    "explanation": "Giải thích chi tiết cho câu hỏi.",
                                }
                                for s in req["slots"]
                            ]
                        },
                        ensure_ascii=False,
                    )
                }
            if purpose == auto_create.M06_BLIND_SOLVE or "items" in req:
                items = req.get("items") or req.get("questions") or []
                return {
                    "content": json.dumps(
                        {
                            "reviews": [
                                {
                                    "ordinal": it["ordinal"],
                                    "answer": 0,
                                    "uncertain": False,
                                    "notes": "Khớp",
                                }
                                for it in items
                            ]
                        },
                        ensure_ascii=False,
                    )
                }
            return {"content": json.dumps({"questions": []})}

        app = FastAPI()
        auto_create.register_auto_create_routes(
            app, agent_call=model, chat_lock=asyncio.Lock(), directory=tmp_path
        )
        route = next(r for r in app.routes if r.path.endswith("/agent/auto-create"))
        resp = await route.endpoint(
            str(uuid4()),
            auto_create.AutoCreateRequest(
                prompt="Soạn đề Toán",
                consentGiven=True,
                persistToStore=False,
            ),
        )
        frames = []
        stream = resp.body_iterator
        try:
            async for frame in stream:
                frames.append(frame)
                if frame == ": ping\n\n":
                    gate.set()
                if "event: verify" in frame and '"totalPoints"' in frame:
                    break
        finally:
            await stream.aclose()
        assert ": ping\n\n" in frames
        assert sorted(g for g in seen_slot_groups if g is not None) == sorted(
            ["Nhóm A", " nhóm a ", "Nhóm B"]
        )
        verify_frame = next(
            (f for f in frames if "event: verify" in f and '"totalPoints"' in f),
            None,
        )
        assert verify_frame is not None, f"Missing final verify frame in: {frames}"
        payload = json.loads(verify_frame.split("data: ", 1)[1])
        assert payload["ok"] is True, payload
        assert payload["totalPoints"] == 10.0

    asyncio.run(run())


def test_rich_patch_preserves_images_multiline_math_and_blocks_code_mark():
    qid, bid = uuid4(), uuid4()

    # 1. Image preserved without duplication or drop across split/boundary edits
    doc_img = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "attrs": {"id": "p1"},
                "content": [
                    {"type": "text", "text": "ab"},
                    {"type": "image", "attrs": {"src": "x.png"}},
                    {"type": "text", "text": "cd"},
                ],
            }
        ],
    }
    res = update_rich(
        doc_img,
        BlockTarget(
            questionId=qid,
            questionVersion=1,
            blockId=bid,
            field="explanation",
            text="abcd",
            selection=(2, 4),
        ),
        "ab\ncd",
    )
    assert len(res["content"]) == 2
    assert [n["type"] for n in res["content"][0]["content"]] == ["text", "image"]
    assert [n["type"] for n in res["content"][1]["content"]] == ["text"]

    res_right = update_rich(
        doc_img,
        BlockTarget(
            questionId=qid,
            questionVersion=1,
            blockId=bid,
            field="explanation",
            text="abcd",
            selection=(0, 2),
        ),
        "aX\ncd",
    )
    assert len(res_right["content"]) == 2
    assert [n["type"] for n in res_right["content"][0]["content"]] == ["text", "text"]
    assert [n["type"] for n in res_right["content"][1]["content"]] == ["image", "text"]
    assert project(res_right, []) == "aX\ncd"

    # Deleting across inline image raises rich_error
    with pytest.raises(AIError) as err_img:
        update_rich(
            doc_img,
            BlockTarget(
                questionId=qid,
                questionVersion=1,
                blockId=bid,
                field="explanation",
                text="abcd",
                selection=(1, 3),
            ),
            "aXd",
        )
    assert err_img.value.code == "rich_document_conflict"

    # Multi-paragraph deletion containing image raises rich_error
    doc_multi = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "attrs": {"id": "p1"},
                "content": [{"type": "text", "text": "one"}],
            },
            {
                "type": "paragraph",
                "attrs": {"id": "p2"},
                "content": [{"type": "image", "attrs": {"src": "x.png"}}],
            },
            {
                "type": "paragraph",
                "attrs": {"id": "p3"},
                "content": [{"type": "text", "text": "two"}],
            },
        ],
    }
    with pytest.raises(AIError):
        update_rich(
            doc_multi,
            BlockTarget(
                questionId=qid,
                questionVersion=1,
                blockId=bid,
                field="explanation",
                text="one\n\ntwo",
                selection=(1, 7),
            ),
            "oXo",
        )

    # 2. _split_outside_math preserves multiline math in text_to_rich_doc and update_rich
    multi_math = "Giải hệ $\\begin{cases}\nx=1\\\\\ny=2\n\\end{cases}$.\nĐáp số."
    rich_multi = text_to_rich_doc(multi_math)
    assert len(rich_multi["content"]) == 2
    assert project(rich_multi, []) == multi_math

    edited_math = update_rich(
        rich_multi,
        BlockTarget(
            questionId=qid,
            questionVersion=1,
            blockId=bid,
            field="explanation",
            text=multi_math,
            selection=(0, len(multi_math)),
        ),
        "Giải hệ $\\begin{cases}\nx=3\\\\\ny=4\n\\end{cases}$.\nĐáp số.",
    )
    assert project(edited_math, []) == (
        "Giải hệ $\\begin{cases}\nx=3\\\\\ny=4\n\\end{cases}$.\nĐáp số."
    )

    # 3. Code mark containing/adding $...$ does not become mathInline
    doc_code = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "attrs": {"id": "p1"},
                "content": [
                    {"type": "text", "text": "echo $x$", "marks": [{"type": "code"}]},
                ],
            }
        ],
    }
    with pytest.raises(AIError):
        update_rich(
            doc_code,
            BlockTarget(
                questionId=qid,
                questionVersion=1,
                blockId=bid,
                field="explanation",
                text="echo $x$",
                selection=(0, 8),
            ),
            "echo $x$\nline2",
        )

    doc_adj = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "attrs": {"id": "p1"},
                "content": [
                    {"type": "text", "text": "code", "marks": [{"type": "code"}]},
                    {"type": "text", "text": "plain"},
                ],
            }
        ],
    }
    adj_res = update_rich(
        doc_adj,
        BlockTarget(
            questionId=qid,
            questionVersion=1,
            blockId=bid,
            field="explanation",
            text="codeplain",
            selection=(4, 9),
        ),
        "code$x$",
    )
    math_nodes = [n for n in adj_res["content"][0]["content"] if n.get("type") == "mathInline"]
    assert len(math_nodes) == 1
    assert not any(
        m.get("type") == "code" for m in (math_nodes[0].get("marks") or []) if isinstance(m, dict)
    )


def test_patch_jobs_active_and_confirmation_clears_stale_fields():
    async def run():
        async def noop_store(_):
            return True

        async def noop_check(_):
            return True

        runner = PatchJobRunner(
            None, noop_check, noop_store, timeout_seconds=10, max_active=1, max_retained=2
        )
        bg = asyncio.create_task(asyncio.Event().wait())
        runner._runs[uuid4()] = SimpleNamespace(state=SimpleNamespace(status="complete"), task=bg)
        assert runner.active is True
        bg.cancel()
        await asyncio.gather(bg, return_exceptions=True)
        assert runner.active is False

    asyncio.run(run())

    qid, eid, jid, bid = uuid4(), uuid4(), uuid4(), uuid4()
    exam = {
        "id": str(eid),
        "revision": 1,
        "draftStatus": "draft",
        "questions": [
            {
                "id": str(qid),
                "v": 1,
                "type": "mcq",
                "stem": "Câu 1?",
                "options": ["A", "B", "C", "D"],
                "answer": 0,
                "explanation": "Cũ",
                "solutionSteps": ["B1", "B2"],
                "solutionStepsDoc": {"type": "doc", "content": []},
                "independentCheck": {"verdict": "matched"},
                "blockIds": {"explanation": str(bid), "stem": str(uuid4())},
            }
        ],
    }
    job = PatchJob(
        jobId=jid,
        ownerId="local",
        examId=eid,
        baseRevision=1,
        request="Sửa lời giải",
        targets=(
            BlockTarget(
                questionId=qid,
                questionVersion=1,
                blockId=bid,
                field="explanation",
                text="Cũ",
            ),
        ),
    )
    proposal = PatchProposal(
        jobId=jid,
        examId=eid,
        baseRevision=1,
        edits=(TextEdit(op="replace", blockId=bid, content="Mới"),),
        evidence=(),
        message="Đã sửa.",
    )
    updated_exam, _ = apply_patch(
        ConfirmationState(
            owner_id="local",
            pending=PendingPatch(job=job, proposal=proposal),
            exam=exam,
            sources=(),
        )
    )
    q_after = updated_exam["questions"][0]
    assert "solutionSteps" not in q_after and "solutionStepsDoc" not in q_after
    assert "independentCheck" in q_after  # only explanation changed

    selected = {str(qid): deepcopy(exam["questions"][0])}
    candidates = {
        str(qid): {**deepcopy(exam["questions"][0]), "stem": "Câu 1 mới?", "explanation": "Mới"}
    }
    scoped_updates = prepare_questions(exam, selected, candidates, [])
    assert "independentCheck" not in scoped_updates[str(qid)]
    assert "solutionSteps" not in scoped_updates[str(qid)]
    assert "solutionStepsDoc" not in scoped_updates[str(qid)]


def test_poc_scoped_patch_type_aliases_and_short_equivalence(tmp_path):
    qid, eid = str(uuid4()), str(uuid4())
    stem_id, ans_id, exp_id, rub_id = (str(uuid4()) for _ in range(4))
    q = {
        "id": qid,
        "v": 1,
        "type": "short_answer",
        "stem": "Tính 1/2.",
        "options": [],
        "answer": 0,
        "answerText": "0,5",
        "answerKnown": True,
        "points": 1.0,
        "explanation": "Cũ.",
        "rubric": [{"text": "Đúng", "points": 1.0}],
        "blockIds": {
            "stem": stem_id,
            "answerText": ans_id,
            "explanation": exp_id,
            "rubric": rub_id,
        },
    }
    exam = {"id": eid, "revision": 1, "questions": [q], "docs": []}

    async def model(purpose, _body):
        if purpose == "scoped_patch":
            return {
                "content": json.dumps(
                    {
                        "edits": [{"op": "replace", "blockId": exp_id, "content": "Vì 1/2 = 0,5."}],
                        "message": "Đã cập nhật.",
                    }
                )
            }
        if purpose == "scoped_patch_blind":
            return {
                "content": json.dumps(
                    {
                        "reviews": [
                            {
                                "ordinal": 0,
                                "answer": r"\frac{1}{2}",
                                "solution": "0.5",
                                "uncertain": False,
                            }
                        ]
                    }
                )
            }
        return {"content": json.dumps({"reviews": [{"ordinal": 0, "agrees": True}]})}

    app = create_app(tmp_path, agent_call=model)
    app.state.store.put("state", {"current": eid, "exams": [exam]})
    with TestClient(app, headers={"Origin": "http://testserver"}) as client:
        fp = client.get("/api/config").json()["fingerprint"]
        res = client.post(
            "/api/assistant/patch",
            headers={"X-PoC-Config": fp},
            json={
                "exam": {"id": eid, "revision": 1},
                "request": "Làm rõ lời giải",
                "consent": True,
                "scopes": [
                    {
                        "id": qid,
                        "version": 1,
                        "field": "explanation",
                        "blockId": exp_id,
                        "wholeField": True,
                        "allowFields": ["explanation"],
                    }
                ],
            },
        )
        assert res.status_code == 200, res.text
        assert res.json()["confirmationId"] is not None


def test_math_markers_decimal_brace_and_check_arithmetic():
    with pytest.raises(AIError) as err:
        validate_math_markers("Giá trị $x+1\nCâu 2: $y=2$")
    assert err.value.code == "invalid_math"
    validate_math_markers("Hệ $\\begin{cases}\nx=1\\\\\ny=2\n\\end{cases}$")
    validate_math_markers("Lời giải $x % {chú thích\n+1$.")

    assert _parse_short_fraction("1{,}5") == _parse_short_fraction("3/2")
    assert short_answers_equivalent(r"\frac{1{,}5}{3}", "0.5")
    assert check_arithmetic.number(r"\tfrac{3}{4}") == check_arithmetic.number("0{,}75")
    assert check_arithmetic.number(r"\dfrac{1}{8}") == check_arithmetic.number("0{,}125")

    # GenerateProposal supports MAX_MATRIX_QUESTIONS * 2 and choiceGroup validation
    job_id, exam_id = uuid4(), uuid4()
    total_questions = MAX_MATRIX_QUESTIONS + 20
    half = total_questions // 2
    slots = tuple(
        ExamSlot(
            type="mcq",
            topic=f"Chủ đề {i}",
            level=0,
            points=0.25,
            choiceGroup="A" if i < half else "B",
        )
        for i in range(total_questions)
    )
    job = GenerateJob(
        jobId=job_id,
        examId=exam_id,
        baseRevision=1,
        ownerId="local",
        subject="Toán",
        grade="12",
        slots=slots,
    )
    questions_payload = [
        {
            "type": "mcq",
            "topic": s.topic,
            "level": s.level,
            "points": s.points,
            "choiceGroup": s.choiceGroup,
            "stem": f"Câu {i}?",
            "options": ["1", "2", "3", "4"],
            "answer": 0,
            "explanation": "Giải.",
            "solutionSteps": [
                "Xác định dữ kiện và phương pháp theo yêu cầu câu hỏi.",
                "Áp dụng phương pháp, đối chiếu dữ kiện để kết luận.",
            ],
            "rubric": [{"text": "Đúng.", "points": s.points}],
            "evidence": [],
        }
        for i, s in enumerate(slots)
    ]
    proposal = validate_generation(
        job,
        json.dumps(
            {
                "jobId": str(job_id),
                "examId": str(exam_id),
                "baseRevision": 1,
                "questions": questions_payload,
            }
        ),
    )
    assert len(proposal.questions) == total_questions

    questions_payload[0]["choiceGroup"] = "B"
    with pytest.raises(AIError) as cg_err:
        validate_generation(
            job,
            json.dumps(
                {
                    "jobId": str(job_id),
                    "examId": str(exam_id),
                    "baseRevision": 1,
                    "questions": questions_payload,
                }
            ),
        )
    assert cg_err.value.code == "invalid_plan"


def test_workspace_check_tables_dict_alias_and_no_fabricated_family(tmp_path):
    eid, qid = str(uuid4()), str(uuid4())
    q = {
        "id": qid,
        "v": 1,
        "type": "multiple_choice",
        "stem": "Đọc bảng số liệu.",
        "options": ["A", "B", "C", "D"],
        "answer": 0,
        "tables": [
            {
                "rows": [
                    [
                        {
                            "type": "doc",
                            "content": [
                                {
                                    "type": "paragraph",
                                    "content": [{"type": "text", "text": "Ô rich"}],
                                }
                            ],
                        },
                        {"text": "42"},
                    ]
                ]
            }
        ],
    }
    seen = []

    async def model(_purpose, body):
        data = json.loads(body["messages"][1]["content"])
        seen.append(data["question"]["stem"])
        return {
            "providerFamily": "deepseek_chat",
            "model": "deepseek-flash",
            "content": json.dumps(
                {
                    **{k: data[k] for k in ("jobId", "examId", "baseRevision")},
                    "questionId": qid,
                    "questionVersion": 1,
                    "optionVerdicts": ["correct", "incorrect", "incorrect", "incorrect"],
                    "answer": 0,
                    "explanation": "OK.",
                    "uncertain": False,
                    "evidence": [],
                }
            ),
        }

    app = create_app(tmp_path, agent_call=model)
    app.state.provider.provider_name = "gemini"
    app.state.store.put(
        "state",
        {"current": eid, "exams": [{"id": eid, "revision": 1, "questions": [q], "docs": []}]},
    )
    with TestClient(app, headers={"Origin": "http://testserver"}) as client:
        fp = client.get("/api/config").json()["fingerprint"]
        res = client.post(
            f"/api/exams/{eid}/questions/{qid}/check",
            headers={"X-PoC-Config": fp},
            json={"baseRevision": 1, "questionVersion": 1, "consent": True, "sources": []},
        )
        assert res.status_code == 200, res.text
        assert "Ô rich | 42" in seen[0]
        ic = res.json()["independentCheck"]
        assert ic.get("generatorFamily") is None


def test_solution_generation_pages_context_short_answer_and_cost_sync(tmp_path, monkeypatch):
    eid, qid, doc_id = str(uuid4()), str(uuid4()), str(uuid4())
    seen_payloads = []
    synced = []

    async def model(_purpose, body):
        seen_payloads.append(json.loads(body["messages"][1]["content"]))
        return {
            "content": json.dumps(
                {
                    "answer": "42",
                    "explanation": "Đáp án là 42.",
                    "solutionSteps": ["Đọc bảng dữ kiện.", "Suy ra kết quả 42."],
                }
            )
        }

    class FakeProvider:
        active_model = "fake-model"
        deepseek_key = "sk-test"

        def build_cost_tracker(self):
            return {"spent": 0.01}

        def sync_cost_tracker(self, tracker):
            synced.append(tracker)

    from mach_backend import solution_generation

    app = create_app(tmp_path, agent_call=model)
    exam = {
        "id": eid,
        "revision": 1,
        "assistantSources": [doc_id],
        "assistantSourcePages": {doc_id: [2]},
        "docs": [
            {
                "id": doc_id,
                "selectedPages": [2, 3],
                "pages": [
                    {"number": 1, "text": "TRANG_1_KHONG_CHON"},
                    {"number": 2, "text": "TRANG_2_HOP_LE"},
                    {"number": 3, "text": "TRANG_3_KHONG_CHON"},
                ],
            }
        ],
        "data": [{"label": "Nhiệt độ", "value": "42"}],
        "questions": [
            {
                "id": qid,
                "v": 1,
                "type": "short_answer",
                "stem": "Đọc giá trị.",
                "answer": 0,
                "answerKnown": False,
                "dataLinked": True,
                "formulas": [{"latex": "x=42"}],
                "tables": [{"rows": [["A", "B"]]}],
            }
        ],
    }
    app.state.store.put("state", {"current": eid, "exams": [exam]})
    with TestClient(app, headers={"Origin": "http://testserver"}) as client:
        fp = client.get("/api/config").json()["fingerprint"]
        res = client.post(
            "/api/assistant/solution",
            headers={"X-PoC-Config": fp},
            json={
                "examId": eid,
                "baseRevision": 1,
                "questionId": qid,
                "questionVersion": 1,
                "consent": True,
            },
        )
        assert res.status_code == 200, res.text
        q_out = res.json()["proposal"]["questions"][0]
        assert q_out["answer"] == 0
        assert q_out["answerText"] == "42"
        assert q_out["answerKnown"] is True

    payload_text = json.dumps(seen_payloads[0], ensure_ascii=False)
    assert "TRANG_2_HOP_LE" in payload_text
    assert "TRANG_1_KHONG_CHON" not in payload_text
    assert "TRANG_3_KHONG_CHON" not in payload_text
    assert "Nhiệt độ" in payload_text and "x=42" in payload_text

    from fastapi import FastAPI

    f_app = FastAPI()
    f_app.state.runner = SimpleNamespace(active=False)

    def fake_router(_client, _log, _provider, *, budget, cost_tracker=None):
        assert cost_tracker == {"spent": 0.01}

        async def _call(task, body, **_kw):
            return await model(task, body)

        return _call

    monkeypatch.setattr(solution_generation, "_build_default_patch_router", fake_router)
    solution_generation.install_solution_generation(
        f_app, app.state.store, FakeProvider(), None, Path(tmp_path), asyncio.Lock()
    )
    with TestClient(f_app) as f_client:
        f_res = f_client.post(
            "/api/assistant/solution",
            json={
                "examId": eid,
                "baseRevision": 1,
                "questionId": qid,
                "questionVersion": 1,
                "consent": True,
            },
        )
        assert f_res.status_code == 200, f_res.text
    assert synced == [{"spent": 0.01}]


def test_matrix_agent_stops_on_repeated_no_progress():
    async def run():
        job = GenerateJob(
            jobId=uuid4(),
            examId=uuid4(),
            baseRevision=1,
            ownerId="local",
            subject="Toán",
            grade="10",
            slots=(ExamSlot(type="mcq", topic="Hàm số", level=0, points=10.0),),
        )

        async def bad_call(purpose, _body):
            assert purpose == "agent"
            return {
                "tool_calls": [
                    {
                        "function": {
                            "name": "check_exam",
                            "arguments": {
                                "questions": [
                                    {
                                        "stem": "Trùng?",
                                        "options": ["A", "A", "B", "C"],
                                        "answer": 0,
                                        "explanation": "L",
                                        "evidenceIds": [],
                                    }
                                ]
                            },
                        }
                    }
                ]
            }

        events = []
        res = await _run_matrix_agent_single(
            job, bad_call, lambda ev, **kw: events.append((ev, kw)), max_attempts=None, max_turns=10
        )
        assert res["status"] == "no_progress"
        assert any(
            ev == "generation_stopped" and kw.get("reason") == "no_progress" for ev, kw in events
        )

    asyncio.run(run())
