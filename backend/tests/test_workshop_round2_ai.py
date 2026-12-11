"""Kiểm thử Workshop vòng 2: W1 (GDPT 2018 & strictTeacherOnly), W2 (independentCheck) & W7."""

from __future__ import annotations

import asyncio
import json
from copy import deepcopy
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from mach_backend.agy_cli_model import DEFAULT_AGY_FAST_MODEL, DEFAULT_AGY_ORCHESTRATOR_MODEL
from mach_backend.ai_contract import AIError
from mach_backend.ai_questions import (
    ExamSlot,
    GenerateJob,
    find_gdpt2018_outdated_terms,
    format_batch_matrix_labels,
    normalize_curriculum_mode,
    validate_gdpt2018_text,
    validate_generation,
    validate_generation_plan,
)
from mach_backend.ai_router import (
    M03_EXAM_BLUEPRINT,
    M04_GEN_STANDARD,
    M05_GEN_HARD,
    M06_BLIND_SOLVE,
    CircuitBreaker,
    FixedTaskRouter,
    call_time_limit,
    classify_micro_task,
)
from mach_backend.auto_create import (
    AutoCreateDeps,
    register_auto_create_routes,
    verify_auto_questions,
)
from mach_backend.exam_planning import PlanRequest, propose_structure
from mach_backend.local_workspace import create_app
from mach_backend.matrix_agent import run_chunked_matrix_agent, run_matrix_agent
from mach_backend.poc_matrix import RunLog
from mach_backend.share_snapshot import snapshot
from mach_backend.workspace_agent import AgentGeneration
from mach_backend.workspace_store import WorkspaceStore


def _parse_sse(raw_text: str) -> list[tuple[str, dict]]:
    events: list[tuple[str, dict]] = []
    for block in raw_text.replace("\r\n", "\n").split("\n\n"):
        if not block.strip():
            continue
        ev_type = "message"
        data_lines: list[str] = []
        for line in block.splitlines():
            if line.startswith("event:"):
                ev_type = line[6:].strip()
            elif line.startswith("data:"):
                data_lines.append(line[5:].strip())
        if data_lines:
            events.append((ev_type, json.loads("\n".join(data_lines))))
    return events


def _base_teacher_source(owner: str = "fixture", *, text: str | None = None) -> dict:
    return {
        "ownerId": owner,
        "sourceId": str(uuid4()),
        "sourceVersion": 1,
        "locator": {"kind": "page", "index": 1},
        "text": text or "Đạo hàm của hàm số y = x^2 tại x = 2 bằng 4.",
    }


def _auto_question_for_slot(slot: dict, *, topic_prefix: str = "Hàm số") -> dict:
    ordinal = int(slot["ordinal"])
    q_type = str(slot.get("type") or "mcq")
    points = float(slot.get("points") or 0.5)
    stem = f"Câu {ordinal} ({slot.get('topic') or topic_prefix}): xét $y = 2x + {ordinal}$?"
    base = {
        "stem": stem,
        "explanation": f"Giải thích bước {ordinal}: hệ số góc $a = 2 > 0$.",
        "solutionSteps": [f"Bước 1 câu {ordinal}: xét $a=2>0$", f"Bước 2 câu {ordinal}: kết luận"],
        "evidenceIds": [0],
    }
    if q_type == "truefalse":
        return {
            **base,
            "options": ["Đúng 1", "Sai 2", "Đúng 3", "Sai 4"],
            "truthValues": [True, False, True, False],
        }
    if q_type == "short":
        return {**base, "answerText": str(ordinal)}
    if q_type == "essay":
        return {**base, "rubric": [{"text": f"Lập luận đúng câu {ordinal}.", "points": points}]}
    return {
        **base,
        "options": ["Đồng biến", "Nghịch biến", "Hằng số", "Không xác định"],
        "answer": 0,
    }


def test_w1_gdpt2018_filter_blocks_outdated_math12_and_allows_custom_source(tmp_path):
    assert normalize_curriculum_mode(None) == "gdpt2018"
    assert normalize_curriculum_mode("custom_source") == "custom_source"
    terms = find_gdpt2018_outdated_terms(
        "Giải phương trình bậc hai trên tập số phức và tính môđun số phức có phần ảo âm.",
        subject="Toán",
        grade="12",
    )
    assert terms
    assert any("số phức" in term for term in terms)
    assert "số ảo" in terms

    with pytest.raises(AIError) as exc_info:
        validate_gdpt2018_text(
            "Tìm số phức z thỏa mãn môđun số phức bằng 5.",
            subject="Toán",
            grade=12,
            curriculum_mode="gdpt2018",
        )
    assert exc_info.value.code == "outdated_curriculum"
    assert "GDPT 2018" in str(exc_info.value)

    # Khi dùng nguồn ngoài SGK (custom_source) như Cambridge thì cho phép.
    validate_gdpt2018_text(
        "Tìm số phức z thỏa mãn môđun số phức bằng 5.",
        subject="Toán",
        grade=12,
        curriculum_mode="custom_source",
    )

    # Kiểm tra exam_planning.propose_structure chặn GDPT 2018 và mở cho custom_source.
    blocked_req = PlanRequest(
        request="Ra đề ôn tập chương số phức và phương trình bậc hai trên tập số phức",
        subject="Toán",
        grade=12,
        term="Giữa kì 2",
        count=4,
        minutes=45,
        consent=True,
        curriculumMode="gdpt2018",
    )

    async def never_call(_purpose, _body):
        raise AssertionError("Không được gọi AI khi yêu cầu vi phạm GDPT 2018")

    with pytest.raises(AIError) as plan_exc:
        asyncio.run(propose_structure(blocked_req, never_call))
    assert plan_exc.value.code == "outdated_curriculum"

    seen_prompts: list[str] = []

    async def custom_plan_call(_purpose, body):
        seen_prompts.append(body["messages"][0]["content"])
        return {
            "content": json.dumps(
                {
                    "slots": [
                        {
                            "topic": "Số phức theo Cambridge A-Level",
                            "type": "mcq",
                            "level": 1,
                        }
                        for _ in range(4)
                    ],
                    "notes": "Theo giáo trình Cambridge",
                    "minutes": 45,
                },
                ensure_ascii=False,
            )
        }

    custom_req = PlanRequest(
        request="Ra đề chương số phức theo giáo trình Cambridge",
        subject="Toán",
        grade=12,
        term="Giữa kì 2",
        count=4,
        minutes=45,
        consent=True,
        curriculumMode="custom_source",
    )
    planned = asyncio.run(propose_structure(custom_req, custom_plan_call))
    assert planned["curriculumMode"] == "custom_source"
    assert "custom_source" in seen_prompts[0] or "Cambridge" in seen_prompts[0]

    # Kiểm tra validate_generation chặn hậu kiểm GDPT 2018 trên stem/explanation.
    math_job = GenerateJob.model_validate_json(
        json.dumps(
            {
                "jobId": str(uuid4()),
                "examId": str(uuid4()),
                "baseRevision": 1,
                "ownerId": "fixture",
                "subject": "Toán",
                "grade": "12",
                "curriculumMode": "gdpt2018",
                "requireEvidence": False,
                "slots": [{"type": "mcq", "topic": "Hàm số", "level": 0, "pointsQ4": 40}],
                "sources": [],
            },
            ensure_ascii=False,
        )
    )
    validate_generation_plan(math_job)
    outdated_draft = {
        "jobId": str(math_job.jobId),
        "examId": str(math_job.examId),
        "baseRevision": 1,
        "questions": [
            {
                "type": "mcq",
                "topic": "Hàm số",
                "level": 0,
                "pointsQ4": 40,
                "stem": "Cho số phức $z = 3 + 4i$. Tính môđun số phức $z$.",
                "options": ["3", "4", "5", "7"],
                "answer": 2,
                "explanation": "Môđun của số phức là $\\sqrt{3^2+4^2}=5$.",
                "solutionSteps": [
                    "Xác định dữ kiện và phương pháp theo yêu cầu câu hỏi.",
                    "Áp dụng phương pháp, đối chiếu dữ kiện để kết luận.",
                ],
                "rubric": [{"text": "Chọn đáp án đúng.", "pointsQ4": 40}],
                "evidence": [],
            }
        ],
    }
    with pytest.raises(AIError) as gen_exc:
        validate_generation(math_job, json.dumps(outdated_draft, ensure_ascii=False))
    assert gen_exc.value.code == "outdated_curriculum"

    custom_job = math_job.model_copy(update={"curriculumMode": "custom_source"})
    outdated_custom = {
        **outdated_draft,
        "jobId": str(custom_job.jobId),
        "examId": str(custom_job.examId),
    }
    proposal = validate_generation(custom_job, json.dumps(outdated_custom, ensure_ascii=False))
    assert len(proposal.questions) == 1

    # Kiểm tra AgentGeneration kế thừa strictTeacherOnly từ store và chặn nếu thiếu nguồn.
    store = WorkspaceStore(tmp_path / "ws-agent")
    exam_id = str(uuid4())
    store.put(
        "state",
        {
            "current": exam_id,
            "exams": [
                {
                    "id": exam_id,
                    "title": "Đề khóa nguồn",
                    "subject": "Toán",
                    "grade": "12",
                    "revision": 1,
                    "curriculumMode": "gdpt2018",
                    "strictTeacherOnly": True,
                    "questions": [],
                    "docs": [],
                }
            ],
        },
    )
    agent = AgentGeneration(
        store,
        "qwen3:4b",
        tmp_path / "agent",
        job_status=lambda _j: SimpleNamespace(status="running"),
    )
    strict_job = math_job.model_copy(update={"examId": exam_id, "strictTeacherOnly": False})
    with pytest.raises(AIError) as agent_exc:
        asyncio.run(agent(strict_job))
    assert agent_exc.value.code == "missing_source"


def test_w1_strict_teacher_only_rejects_missing_non_teacher_and_uncited_without_fabrication(
    tmp_path,
):
    store = WorkspaceStore(tmp_path / "ws-strict")
    exam_id = str(uuid4())
    cat_doc_id = str(uuid4())
    teacher_doc_id = str(uuid4())
    q_id = str(uuid4())
    store.put(
        "state",
        {
            "current": exam_id,
            "exams": [
                {
                    "id": exam_id,
                    "title": "Đề Toán 12",
                    "subject": "Toán",
                    "grade": "12",
                    "minutes": 45,
                    "revision": 2,
                    "strictTeacherOnly": True,
                    "curriculumMode": "gdpt2018",
                    "questions": [
                        {
                            "id": q_id,
                            "v": 1,
                            "type": "mcq",
                            "stem": "Đạo hàm của $x^2$ tại $x=2$ bằng bao nhiêu?",
                            "options": ["2", "4", "6", "8"],
                            "answer": 1,
                        }
                    ],
                    "docs": [
                        {
                            "id": cat_doc_id,
                            "name": "SGK KNTT",
                            "version": 1,
                            "catalog": True,
                            "sourceOrigin": "lesson_catalog",
                            "pages": [{"number": 1, "text": "Tài liệu hệ thống."}],
                        },
                        {
                            "id": teacher_doc_id,
                            "name": "Tài liệu giáo viên tải lên",
                            "version": 1,
                            "pages": [
                                {
                                    "number": 1,
                                    "text": "Đạo hàm của hàm số y = x^2 tại x = 2 bằng 4.",
                                }
                            ],
                        },
                    ],
                    "assistantSources": [cat_doc_id],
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
        tmp_path / "agent",
        job_status=lambda _j: SimpleNamespace(status="running", errorCode=None),
    )

    async def uncited_ai(purpose: str, body: dict):
        if purpose == M03_EXAM_BLUEPRINT:
            return {
                "model": DEFAULT_AGY_ORCHESTRATOR_MODEL,
                "content": json.dumps(
                    {
                        "slots": [
                            {"topic": "Số phức Cambridge", "type": "mcq", "level": 0}
                            for _ in range(10)
                        ],
                        "minutes": 45,
                    },
                    ensure_ascii=False,
                ),
            }
        payload = json.loads(body["messages"][1]["content"])
        if payload.get("curriculumMode") == "custom_source" and purpose in {
            M04_GEN_STANDARD,
            M05_GEN_HARD,
        }:
            return {
                "model": DEFAULT_AGY_FAST_MODEL,
                "content": json.dumps(
                    {
                        "questions": [
                            _auto_question_for_slot(s, topic_prefix="Số phức Cambridge")
                            for s in payload["slots"]
                        ]
                    },
                    ensure_ascii=False,
                ),
            }
        if payload.get("curriculumMode") != "gdpt2018" and purpose == M06_BLIND_SOLVE:
            raise AssertionError("Test local blind fallback")
        # Cố tình trả về câu hỏi không có evidenceIds -> phải bị từ chối khi strictTeacherOnly=True
        return {
            "model": DEFAULT_AGY_FAST_MODEL,
            "content": json.dumps(
                {
                    "questions": [
                        {
                            "stem": f"Câu tự bịa ngoài nguồn #{i}?",
                            "options": ["A", "B", "C", "D"],
                            "answer": 0,
                            "explanation": "Không trích từ nguồn.",
                            "evidenceIds": [],
                        }
                        for i in range(10)
                    ]
                },
                ensure_ascii=False,
            ),
        }

    auto_app = FastAPI()
    register_auto_create_routes(
        auto_app,
        deps=AutoCreateDeps(
            store=store,
            provider=provider,
            agent_call=uncited_ai,
            directory=tmp_path / "logs",
        ),
    )

    with TestClient(
        create_app(tmp_path / "source-validation", agent_call=uncited_ai),
        headers={"Origin": "http://testserver"},
    ) as client:
        client.app.state.store.put("state", store.get("state")["value"])
        for version, expected in ((1, "invalid_source"), (2, "stale_snapshot")):
            invalid = client.post(
                f"/api/exams/{exam_id}/agent/auto-create",
                json={
                    "prompt": "Soạn đề Toán 12 về đạo hàm",
                    "expectedRevision": 2,
                    "sources": [
                        {
                            "docId": teacher_doc_id,
                            "page": 1,
                            "version": version,
                            "text": "Nội dung không nằm trong trang đã lưu.",
                        }
                    ],
                    "consentGiven": True,
                },
            )
            assert invalid.json()["code"] == expected

    with TestClient(auto_app) as client:
        # 1. Chỉ có nguồn SGK/catalog khi strictTeacherOnly=True -> HTTP 400 missing_source
        no_teacher = client.post(
            f"/api/exams/{exam_id}/agent/auto-create",
            json={
                "prompt": "Soạn đề Toán 12 về đạo hàm",
                "expectedRevision": 2,
                "sourceIds": [cat_doc_id],
                "strictTeacherOnly": True,
                "consentGiven": True,
            },
        )
        assert no_teacher.status_code == 400
        assert no_teacher.json()["code"] == "missing_source"

        # 2. Prompt chứa kiến thức cũ GDPT 2018 -> HTTP 422 outdated_curriculum
        outdated_req = client.post(
            f"/api/exams/{exam_id}/agent/auto-create",
            json={
                "prompt": "Soạn đề Toán 12 về số phức và môđun số phức",
                "expectedRevision": 2,
                "sourceIds": [teacher_doc_id],
                "curriculumMode": "gdpt2018",
                "consentGiven": True,
            },
        )
        assert outdated_req.status_code == 422
        assert outdated_req.json()["code"] == "outdated_curriculum"

        # 3. Có tài liệu giáo viên nhưng AI sinh câu không trích dẫn nguồn -> lỗi missing_evidence,
        # không bịa câu fallback và không tăng revision đề.
        uncited_resp = client.post(
            f"/api/exams/{exam_id}/agent/auto-create",
            json={
                "prompt": "Soạn đề Toán 12 về đạo hàm",
                "expectedRevision": 2,
                "sourceIds": [teacher_doc_id],
                "strictTeacherOnly": True,
                "consentGiven": True,
            },
        )
        assert uncited_resp.status_code == 200
        sse_events = _parse_sse(uncited_resp.text)
        err_frames = [payload for name, payload in sse_events if name == "error"]
        assert err_frames
        assert err_frames[-1]["code"] == "missing_evidence"
        assert "ngoài nguồn" in err_frames[-1]["error"].casefold()
        assert not any(name == "complete" for name, _ in sse_events)
        _, saved_after = store.exam(exam_id)
        assert saved_after["revision"] == 2

        # 3b. Khi bật curriculumMode="custom_source" -> cho phép chủ đề số phức giáo trình ngoài
        custom_resp = client.post(
            f"/api/exams/{exam_id}/agent/auto-create",
            json={
                "prompt": "Soạn đề Toán 12 về số phức và môđun số phức theo giáo trình Cambridge",
                "expectedRevision": 2,
                "sourceIds": [teacher_doc_id],
                "strictTeacherOnly": True,
                "curriculumMode": "custom_source",
                "persistToStore": False,
                "consentGiven": True,
            },
        )
        assert custom_resp.status_code == 200
        custom_evs = _parse_sse(custom_resp.text)
        assert any(name == "complete" for name, _ in custom_evs)

    # 4. Kiểm tra verify_auto_questions trực tiếp: custom_source bỏ qua lọc số phức, gdpt2018 chặn.
    slots = [ExamSlot(type="mcq", topic="Hàm số", level=0, pointsQ4=40)]
    q_list = [
        {
            "type": "mcq",
            "stem": "Tìm phần ảo của số phức z = 2 + 3i?",
            "options": ["2", "3", "-3", "0"],
            "answer": 1,
            "points": 10.0,
            "explanation": "Phần ảo là 3.",
            "evidence": [{"sourceId": teacher_doc_id, "quote": "Trích nguồn"}],
        }
    ]
    issues_gdpt = verify_auto_questions(
        q_list,
        slots,
        strict_teacher_only=True,
        curriculum_mode="gdpt2018",
        subject="Toán",
        grade="12",
    )
    assert any(iss["code"] == "outdated_curriculum" for iss in issues_gdpt)
    issues_custom = verify_auto_questions(
        q_list,
        slots,
        strict_teacher_only=True,
        curriculum_mode="custom_source",
        subject="Toán",
        grade="12",
    )
    assert not any(iss["code"] == "outdated_curriculum" for iss in issues_custom)

    # 5. workspace_check route: strictTeacherOnly=True mà không chọn nguồn giáo viên
    full_app = create_app(tmp_path / "full-check")
    full_exam = {
        "id": exam_id,
        "revision": 2,
        "strictTeacherOnly": True,
        "questions": [
            {
                "id": q_id,
                "v": 1,
                "type": "mcq",
                "stem": "Đạo hàm của $x^2$ tại $x=2$ bằng bao nhiêu?",
                "options": ["2", "4", "6", "8"],
                "answer": 1,
            }
        ],
        "docs": [
            {
                "id": cat_doc_id,
                "version": 1,
                "catalog": True,
                "sourceOrigin": "lesson_catalog",
                "pages": [{"number": 1, "text": "SGK."}],
            }
        ],
    }
    full_app.state.store.put("state", {"exams": [full_exam], "current": exam_id})
    with TestClient(full_app, headers={"Origin": "http://testserver"}) as client:
        cfg = client.get("/api/config").json()
        res = client.post(
            f"/api/exams/{exam_id}/questions/{q_id}/check",
            headers={"X-PoC-Config": cfg["fingerprint"]},
            json={
                "baseRevision": 2,
                "questionVersion": 1,
                "consent": True,
                "sources": [],
            },
        )
        assert res.status_code == 422
        assert res.json()["detail"]["code"] == "missing_source"


def test_w2_independent_check_attached_across_check_matrix_agent_and_auto_create(
    tmp_path, monkeypatch
):
    # A. workspace_check.py route gắn independentCheck đầy đủ trường
    app = create_app(tmp_path / "wc-ind")
    exam_id, q_id, t_id = str(uuid4()), str(uuid4()), str(uuid4())
    exam = {
        "id": exam_id,
        "revision": 1,
        "questions": [
            {
                "id": q_id,
                "v": 1,
                "type": "mcq",
                "stem": "Thủ đô của Việt Nam là thành phố nào?",
                "options": ["Hà Nội", "Huế", "Đà Nẵng", "Cần Thơ"],
                "answer": 0,
            }
        ],
        "docs": [
            {
                "id": t_id,
                "version": 1,
                "pages": [{"number": 1, "text": "Hà Nội là thủ đô của nước Việt Nam."}],
            }
        ],
    }
    app.state.store.put("state", {"exams": [exam], "current": exam_id})
    app.state.provider.deepseek_key = "sk-fixture-deepseek-only"

    async def fake_ds_check(self, _purpose, body):
        data = json.loads(body["messages"][1]["content"])
        assert "answer" not in data["question"]
        return {
            "providerFamily": "deepseek_reasoner",
            "model": "deepseek-reasoner",
            "content": json.dumps(
                {
                    "jobId": data["jobId"],
                    "examId": data["examId"],
                    "baseRevision": data["baseRevision"],
                    "questionId": data["question"]["questionId"],
                    "questionVersion": data["question"]["questionVersion"],
                    "optionVerdicts": ["correct", "incorrect", "incorrect", "incorrect"],
                    "answer": 0,
                    "explanation": "Đối chiếu nguồn xác nhận Hà Nội.",
                    "uncertain": False,
                    "evidence": [
                        {
                            "sourceId": data["sources"][0]["sourceId"],
                            "sourceVersion": 1,
                            "locator": data["sources"][0]["locator"],
                            "quote": "Hà Nội là thủ đô của nước Việt Nam.",
                        }
                    ],
                },
                ensure_ascii=False,
            ),
        }

    monkeypatch.setattr("mach_backend.workspace_check.DeepSeekModel.__call__", fake_ds_check)
    with TestClient(app, headers={"Origin": "http://testserver"}) as client:
        cfg = client.get("/api/config").json()
        resp = client.post(
            f"/api/exams/{exam_id}/questions/{q_id}/check",
            headers={"X-PoC-Config": cfg["fingerprint"]},
            json={
                "baseRevision": 1,
                "questionVersion": 1,
                "consent": True,
                "sources": [
                    {
                        "sourceId": t_id,
                        "sourceVersion": 1,
                        "locator": {"kind": "page", "index": 1},
                    }
                ],
            },
        )
        assert resp.status_code == 200, resp.text
        report = resp.json()
        ind = report["independentCheck"]
        assert ind["provider"] == "deepseek_chat"
        assert ind["model"] == "deepseek-reasoner"
        assert ind["answer"] == 0
        assert "Hà Nội" in ind["solution"]
        assert ind["optionVerdicts"] == ["correct", "incorrect", "incorrect", "incorrect"]
        assert ind["matched"] is True
        assert ind["uncertain"] is False

    # B. matrix_agent.py gắn independentCheck trên proposal và report
    src = _base_teacher_source(text="Giá trị của biểu thức 2 + 3 bằng 5.")
    job = GenerateJob.model_validate_json(
        json.dumps(
            {
                "jobId": str(uuid4()),
                "examId": str(uuid4()),
                "baseRevision": 1,
                "ownerId": "fixture",
                "subject": "Toán",
                "grade": "6",
                "requireEvidence": True,
                "slots": [{"type": "mcq", "topic": "Số tự nhiên", "level": 0, "pointsQ4": 40}],
                "sources": [src],
            },
            ensure_ascii=False,
        )
    )

    async def fake_matrix_call(purpose, body):
        if purpose == "agent":
            return {
                "tool_calls": [
                    {
                        "function": {
                            "name": "check_exam",
                            "arguments": {
                                "questions": [
                                    {
                                        "stem": "Giá trị của 2 + 3 bằng bao nhiêu?",
                                        "options": ["5", "4", "6", "7"],
                                        "answer": 0,
                                        "explanation": "Tổng 2 + 3 = 5.",
                                        "solutionSteps": [
                                            "Xác định dữ kiện và phương pháp theo yêu cầu câu hỏi.",
                                            "Áp dụng phương pháp, đối chiếu dữ kiện để kết luận.",
                                        ],
                                        "evidenceIds": [0],
                                    }
                                ]
                            },
                        }
                    }
                ]
            }
        data = json.loads(body["messages"][1]["content"])
        if purpose == "blind_content_check":
            assert "answer" not in data["questions"][0]
            opt_idx = next(o["index"] for o in data["questions"][0]["options"] if o["text"] == "5")
            verdicts = ["correct" if i == opt_idx else "incorrect" for i in range(4)]
            return {
                "providerFamily": "agy_orchestrator",
                "model": DEFAULT_AGY_ORCHESTRATOR_MODEL,
                "content": json.dumps(
                    {
                        "reviews": [
                            {
                                "ordinal": 0,
                                "answer": opt_idx,
                                "observedLevel": 0,
                                "supported": True,
                                "topicMatches": True,
                                "uncertain": False,
                                "optionVerdicts": verdicts,
                                "duplicateWith": [],
                                "duplicateUncertain": False,
                                "reason": "Khớp nguồn.",
                                "solution": "Cộng trực tiếp 2 + 3 = 5.",
                            }
                        ]
                    },
                    ensure_ascii=False,
                ),
            }
        return {
            "content": json.dumps(
                {"reviews": [{"ordinal": 0, "consistent": True, "reason": "Nhất quán."}]},
                ensure_ascii=False,
            )
        }

    m_res = asyncio.run(
        run_matrix_agent(job, fake_matrix_call, lambda *_a, **_kw: None, auto_finish_on_ok=True)
    )
    assert m_res["status"] == "ready_for_teacher_review"
    q_ind = m_res["proposal"]["questions"][0]["independentCheck"]
    assert q_ind["provider"] == "agy_orchestrator"
    assert q_ind["model"] == DEFAULT_AGY_ORCHESTRATOR_MODEL
    assert q_ind["solution"] == "Cộng trực tiếp 2 + 3 = 5."
    assert q_ind["matched"] is True
    assert q_ind["uncertain"] is False
    assert m_res["report"]["independentChecks"][0] == q_ind

    # C. auto_create.py chạy M06_BLIND_SOLVE (không lộ answer) và gắn independentCheck vào complete
    auto_store = WorkspaceStore(tmp_path / "ws-auto-ind")
    a_exam_id = str(uuid4())
    a_doc_id = str(uuid4())
    auto_store.put(
        "state",
        {
            "current": a_exam_id,
            "exams": [
                {
                    "id": a_exam_id,
                    "title": "Đề mẫu",
                    "subject": "Toán",
                    "grade": "11",
                    "revision": 1,
                    "questions": [],
                    "docs": [
                        {
                            "id": a_doc_id,
                            "name": "Tài liệu hàm số",
                            "version": 1,
                            "pages": [{"number": 1, "text": "Hàm số y = 2x + 1 đồng biến."}],
                        }
                    ],
                    "assistantSources": [a_doc_id],
                    "matrix": [],
                    "chat": [],
                    "history": [],
                    "undo": [],
                    "redo": [],
                }
            ],
        },
    )
    a_provider = AgentGeneration(
        auto_store,
        "qwen3:4b",
        tmp_path / "agent-auto",
        job_status=lambda _j: SimpleNamespace(status="running", errorCode=None),
    )

    blind_seen_payloads: list[dict] = []

    generated_family_by_stem = {}

    async def fake_auto_with_blind(purpose: str, body: dict):
        if purpose == M03_EXAM_BLUEPRINT:
            return {
                "model": DEFAULT_AGY_ORCHESTRATOR_MODEL,
                "content": json.dumps(
                    {
                        "slots": [
                            *[
                                {"topic": "Hàm số bậc nhất", "type": "mcq", "level": 0}
                                for _ in range(5)
                            ],
                            *[
                                {"topic": "Hàm số bậc hai", "type": "mcq", "level": 2}
                                for _ in range(5)
                            ],
                        ],
                        "minutes": 45,
                    },
                    ensure_ascii=False,
                ),
            }
        if purpose in {M04_GEN_STANDARD, M05_GEN_HARD}:
            payload = json.loads(body["messages"][1]["content"])
            qs = [_auto_question_for_slot(s) for s in payload["slots"]]
            # Một gateway phục vụ hai họ thực. Hai lô cần hai lượt giải mù riêng.
            family = "gemini" if payload["batchIndex"] % 2 else "deepseek"
            model = DEFAULT_AGY_FAST_MODEL if family == "gemini" else "deepseek-v4.1-flash"
            generated_family_by_stem.update({q["stem"]: family for q in qs})
            return {
                "providerFamily": "gateway_cross",
                "model": model,
                "content": json.dumps({"questions": qs}),
            }
        if purpose == M06_BLIND_SOLVE:
            b_payload = json.loads(body["messages"][1]["content"])
            blind_seen_payloads.append(b_payload)
            reviews = []
            for item in b_payload["questions"]:
                assert "answer" not in item
                assert "truthValues" not in item
                assert "answerText" not in item
                assert "explanation" not in item
                q_t = item.get("type", "mcq")
                q_ord = int(item["stem"].split()[1])
                ans = (
                    0
                    if q_t == "mcq"
                    else [True, False, True, False]
                    if q_t == "truefalse"
                    else str(q_ord)
                    if q_t == "short"
                    else None
                )
                verdicts = (
                    ["correct", "incorrect", "incorrect", "incorrect"]
                    if q_t == "mcq"
                    else ["correct", "incorrect", "correct", "incorrect"]
                    if q_t == "truefalse"
                    else []
                )
                reviews.append(
                    {
                        "ordinal": item["ordinal"],
                        "answer": ans,
                        "solution": f"Hệ số góc dương ở câu {q_ord}.",
                        "optionVerdicts": verdicts,
                        "uncertain": False,
                    }
                )
            return {
                "providerFamily": "agy_orchestrator",
                "model": DEFAULT_AGY_ORCHESTRATOR_MODEL,
                "content": json.dumps({"reviews": reviews}, ensure_ascii=False),
            }
        raise AssertionError(f"Unexpected purpose: {purpose}")

    auto_app = FastAPI()
    register_auto_create_routes(
        auto_app,
        deps=AutoCreateDeps(
            store=auto_store,
            provider=a_provider,
            agent_call=fake_auto_with_blind,
            directory=tmp_path / "logs-auto",
        ),
    )
    with TestClient(auto_app) as client:
        r = client.post(
            f"/api/exams/{a_exam_id}/agent/auto-create",
            json={
                "prompt": "Soạn đề Toán 11 về hàm số",
                "expectedRevision": 1,
                "sourceIds": [a_doc_id],
                "consentGiven": True,
            },
        )
        assert r.status_code == 200
        events = _parse_sse(r.text)
        complete_data = next(p for name, p in events if name == "complete")
        assert len(blind_seen_payloads) == 2
        assert {
            frozenset(generated_family_by_stem[q["stem"]] for q in payload["questions"])
            for payload in blind_seen_payloads
        } == {frozenset(["gemini"]), frozenset(["deepseek"])}
        for question in complete_data["questions"]:
            assert (
                question["generated"]["modelFamily"] == generated_family_by_stem[question["stem"]]
            )
        assert len(complete_data["questions"]) == 10
        for q in complete_data["questions"]:
            ind = q["independentCheck"]
            assert ind["provider"] == "agy_orchestrator", q
            assert ind["model"] == DEFAULT_AGY_ORCHESTRATOR_MODEL, q
            assert ind["modelFamily"] == "gemini", q
            if q["type"] == "essay":
                assert ind["verdict"] == "inconclusive", q
                assert ind["matched"] is None, q
                assert ind["uncertain"] is True, q
            else:
                assert ind["verdict"] == "matched", q
                assert ind["matched"] is True, q
                assert ind["uncertain"] is False, q
            if q["type"] == "mcq":
                assert ind["optionVerdicts"] == [
                    "correct",
                    "incorrect",
                    "incorrect",
                    "incorrect",
                ]


def test_w2_share_snapshot_strips_100_percent_independent_check_for_students(tmp_path):
    exam_id = str(uuid4())
    exam = {
        "id": exam_id,
        "revision": 5,
        "title": "Đề kiểm tra bảo mật học sinh",
        "subject": "Toán",
        "grade": "12",
        "minutes": 45,
        "chat": [{"role": "assistant", "text": "BÍ_MẬT_CHAT"}],
        "questions": [
            {
                "id": str(uuid4()),
                "v": 1,
                "type": "mcq",
                "stem": "Giá trị nhỏ nhất của hàm số $y = x^2 + 1$ là?",
                "points": 5.0,
                "options": ["0", "1", "2", "3"],
                "answer": 1,
                "answerKnown": True,
                "explanation": "SECRET_EXPLANATION_TEXT",
                "solutionSteps": ["SECRET_STEP_1", "SECRET_STEP_2"],
                "explanationDoc": {
                    "type": "doc",
                    "content": [
                        {
                            "type": "paragraph",
                            "content": [{"type": "text", "text": "SECRET_EXPLANATION_DOC"}],
                        }
                    ],
                },
                "rubric": [{"text": "SECRET_RUBRIC_ITEM", "points": 5.0}],
                "check": {"note": "SECRET_CHECK_NOTE"},
                "evidence": [{"quote": "SECRET_EVIDENCE_QUOTE"}],
                "approval": {"status": "approved", "name": "SECRET_REVIEWER"},
                "independentCheck": {
                    "provider": "agy_orchestrator",
                    "model": DEFAULT_AGY_ORCHESTRATOR_MODEL,
                    "answer": 1,
                    "solution": "SECRET_INDEPENDENT_SOLUTION",
                    "optionVerdicts": ["incorrect", "correct", "incorrect", "incorrect"],
                    "matched": True,
                    "uncertain": False,
                },
            },
            {
                "id": str(uuid4()),
                "v": 1,
                "type": "short",
                "stem": "Tính $2 + 3$?",
                "points": 5.0,
                "answer": "5",
                "answerText": "SECRET_SHORT_ANSWER",
                "truthValues": [True, False, True, False],
                "explanation": "SECRET_SHORT_EXPLANATION",
                "solutionSteps": ["SECRET_SHORT_STEP"],
                "independentCheck": {
                    "provider": "deepseek",
                    "model": "deepseek-reasoner",
                    "answer": "5",
                    "solution": "SECRET_SHORT_IND_SOL",
                    "optionVerdicts": [],
                    "matched": True,
                    "uncertain": False,
                },
            },
        ],
    }

    student = snapshot(deepcopy(exam), answers=False)
    serialized_student = json.dumps(student, ensure_ascii=False)
    for secret_token in (
        "independentCheck",
        "SECRET_INDEPENDENT_SOLUTION",
        "SECRET_SHORT_IND_SOL",
        "SECRET_EXPLANATION_TEXT",
        "SECRET_EXPLANATION_DOC",
        "SECRET_STEP_1",
        "SECRET_STEP_2",
        "SECRET_RUBRIC_ITEM",
        "SECRET_CHECK_NOTE",
        "SECRET_EVIDENCE_QUOTE",
        "SECRET_REVIEWER",
        "SECRET_SHORT_ANSWER",
        "SECRET_SHORT_EXPLANATION",
        "SECRET_SHORT_STEP",
        "explanationDoc",
    ):
        assert secret_token not in serialized_student

    for sq in student["questions"]:
        assert "independentCheck" not in sq
        assert "explanationDoc" not in sq
        assert "answerText" not in sq
        assert "truthValues" not in sq
        assert "evidence" not in sq
        assert "approval" not in sq
        assert sq["answer"] is None
        assert sq["answerKnown"] is False
        assert sq["explanation"] == ""
        assert sq["solutionSteps"] == []
        assert sq["rubric"] == []
        assert sq["check"] is None

    teacher = snapshot(deepcopy(exam), answers=True)
    assert teacher["questions"][0]["independentCheck"]["matched"] is True
    assert teacher["questions"][0]["independentCheck"]["solution"] == "SECRET_INDEPENDENT_SOLUTION"
    assert teacher["questions"][0]["answer"] == 1

    # Kiểm chứng qua đường HTTP /api/share -> /api/share/read/{token} và /s/{token}
    app = create_app(tmp_path / "share-w2")
    with TestClient(app, headers={"Origin": "http://testserver"}) as client:
        client.put(
            "/api/kv",
            json={"key": "state", "value": {"exams": [exam], "prefs": [], "current": exam_id}},
        ).raise_for_status()
        created = client.post(
            "/api/share",
            json={"examId": exam_id, "baseRevision": 5, "answers": False},
        )
        assert created.status_code == 200, created.text
        token = created.json()["token"]
        read_res = client.get(f"/api/share/read/{token}")
        assert read_res.status_code == 200
        read_text = read_res.text
        assert "independentCheck" not in read_text
        assert "SECRET_INDEPENDENT_SOLUTION" not in read_text
        assert "SECRET_EXPLANATION_DOC" not in read_text
        html_res = client.get(f"/s/{token}")
        assert html_res.status_code == 200
        assert "independentCheck" not in html_res.text
        assert "SECRET_INDEPENDENT_SOLUTION" not in html_res.text


def test_w7_sse_matrix_topic_level_and_agy_router_compatibility(tmp_path):
    topic_label, level_label = format_batch_matrix_labels(
        [
            ExamSlot(type="mcq", topic="Hàm số mũ", level=0, pointsQ4=20),
            ExamSlot(type="mcq", topic="Logarit", level=2, pointsQ4=20),
        ]
    )
    assert topic_label == "Hàm số mũ, Logarit"
    assert level_label == "Nhận biết / Vận dụng"

    # 1. matrix_agent.run_chunked_matrix_agent phát matrixTopic & matrixLevelLabel
    job_8 = GenerateJob.model_validate_json(
        json.dumps(
            {
                "jobId": str(uuid4()),
                "examId": str(uuid4()),
                "baseRevision": 1,
                "ownerId": "fixture",
                "subject": "Toán",
                "grade": "11",
                "requireEvidence": False,
                "slots": [
                    {"type": "mcq", "topic": "Lượng giác", "level": 0, "pointsQ4": 5}
                    for _ in range(5)
                ]
                + [
                    {"type": "short", "topic": "Dãy số", "level": 2, "pointsQ4": 5}
                    for _ in range(3)
                ],
                "sources": [],
            },
            ensure_ascii=False,
        )
    )

    counter = {"n": 0}

    async def fake_chunked_call(purpose, body):
        if purpose == "agent":
            payload = json.loads(body["messages"][1]["content"])
            qs = []
            for slot in payload["matrix"]["slots"]:
                counter["n"] += 1
                idx = counter["n"]
                slot_pts = float(slot.get("points") or (slot.get("pointsQ4", 4) / 4.0))
                if slot["type"] == "mcq":
                    qs.append(
                        {
                            "stem": f"Câu lượng giác #{idx}?",
                            "options": [f"A{idx}", f"B{idx}", f"C{idx}", f"D{idx}"],
                            "answer": 0,
                            "explanation": f"Giải #{idx}.",
                            "solutionSteps": [
                                "Xác định dữ kiện và phương pháp theo yêu cầu câu hỏi.",
                                "Áp dụng phương pháp, đối chiếu dữ kiện để kết luận.",
                            ],
                            "evidenceIds": [],
                        }
                    )
                else:
                    qs.append(
                        {
                            "stem": f"Điền giá trị dãy số #{idx}?",
                            "options": [],
                            "answer": str(idx),
                            "explanation": f"Giải dãy #{idx}.",
                            "solutionSteps": [
                                "Xác định dữ kiện và phương pháp theo yêu cầu câu hỏi.",
                                "Áp dụng phương pháp, đối chiếu dữ kiện để kết luận.",
                            ],
                            "rubric": [{"text": "Đúng", "points": slot_pts}],
                            "evidenceIds": [],
                        }
                    )
            return {
                "tool_calls": [{"function": {"name": "check_exam", "arguments": {"questions": qs}}}]
            }
        data = json.loads(body["messages"][1]["content"])
        if purpose == "blind_content_check":
            reviews = []
            for i, q in enumerate(data["questions"]):
                is_mcq = q.get("type", "mcq") == "mcq"
                num = q["stem"].split("#")[1].rstrip("?")
                ans_idx = (
                    next(o["index"] for o in q["options"] if o["text"] == f"A{num}")
                    if is_mcq
                    else None
                )
                reviews.append(
                    {
                        "ordinal": i,
                        "answer": ans_idx if is_mcq else num,
                        "observedLevel": 0 if is_mcq else 2,
                        "supported": True,
                        "topicMatches": True,
                        "uncertain": False,
                        "optionVerdicts": (
                            [
                                "correct" if o["index"] == ans_idx else "incorrect"
                                for o in q["options"]
                            ]
                            if is_mcq
                            else []
                        ),
                        "duplicateWith": [],
                        "duplicateUncertain": False,
                        "reason": "Khớp.",
                        "solution": f"Lời giải độc lập #{num}.",
                    }
                )
            return {
                "providerFamily": "agy_fast",
                "model": DEFAULT_AGY_FAST_MODEL,
                "content": json.dumps({"reviews": reviews}, ensure_ascii=False),
            }
        return {
            "content": json.dumps(
                {
                    "reviews": [
                        {"ordinal": i, "consistent": True, "reason": "OK."}
                        for i in range(len(data["questions"]))
                    ]
                }
            )
        }

    emitted: list[tuple[str, dict]] = []

    def emit_fn(event_name: str, **payload):
        emitted.append((event_name, payload))

    chunk_res = asyncio.run(run_chunked_matrix_agent(job_8, fake_chunked_call, emit_fn))
    assert chunk_res["status"] == "ready_for_teacher_review"
    started = [p for name, p in emitted if name == "batch_started"]
    done = [p for name, p in emitted if name == "batch_done"]
    assert len(started) == 2 and len(done) == 2
    assert started[0]["matrixTopic"] == "Lượng giác"
    assert started[0]["matrixLevelLabel"] == "Nhận biết"
    assert done[1]["matrixTopic"] == "Dãy số"
    assert done[1]["matrixLevelLabel"] == "Vận dụng"
    assert done[1]["previewQuestions"][-1]["independentCheck"]["model"] == DEFAULT_AGY_FAST_MODEL

    # 2. auto_create SSE batch_started & batch cũng phát matrixTopic & matrixLevelLabel
    store = WorkspaceStore(tmp_path / "ws-w7")
    exam_id = str(uuid4())
    doc_id = str(uuid4())
    store.put(
        "state",
        {
            "current": exam_id,
            "exams": [
                {
                    "id": exam_id,
                    "title": "Đề W7",
                    "subject": "Toán",
                    "grade": "11",
                    "revision": 1,
                    "questions": [],
                    "docs": [
                        {
                            "id": doc_id,
                            "name": "Nguồn 1",
                            "version": 1,
                            "pages": [{"number": 1, "text": "Cấp số cộng u_n = u_1 + (n-1)d."}],
                        }
                    ],
                    "assistantSources": [doc_id],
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
        tmp_path / "agent-w7",
        job_status=lambda _j: SimpleNamespace(status="running", errorCode=None),
    )

    async def w7_auto_ai(purpose: str, body: dict):
        if purpose == M03_EXAM_BLUEPRINT:
            return {
                "model": DEFAULT_AGY_ORCHESTRATOR_MODEL,
                "content": json.dumps(
                    {
                        "slots": [
                            *[{"topic": "Lượng giác", "type": "mcq", "level": 0} for _ in range(5)],
                            *[
                                {"topic": "Cấp số cộng", "type": "mcq", "level": 2}
                                for _ in range(5)
                            ],
                        ],
                        "minutes": 45,
                    },
                    ensure_ascii=False,
                ),
            }
        if purpose in {M04_GEN_STANDARD, M05_GEN_HARD}:
            payload = json.loads(body["messages"][1]["content"])
            return {
                "model": DEFAULT_AGY_FAST_MODEL,
                "content": json.dumps(
                    {
                        "questions": [
                            _auto_question_for_slot(s, topic_prefix="Cấp số cộng")
                            for s in payload["slots"]
                        ]
                    },
                    ensure_ascii=False,
                ),
            }
        if purpose == M06_BLIND_SOLVE:
            raise AssertionError("Test fallback giải đối chiếu cục bộ.")
        raise AssertionError(f"Unexpected purpose: {purpose}")

    auto_app = FastAPI()
    register_auto_create_routes(
        auto_app,
        deps=AutoCreateDeps(
            store=store,
            provider=provider,
            agent_call=w7_auto_ai,
            directory=tmp_path / "logs-w7",
        ),
    )
    with TestClient(auto_app) as client:
        res = client.post(
            f"/api/exams/{exam_id}/agent/auto-create",
            json={
                "prompt": "Soạn đề Toán 11",
                "expectedRevision": 1,
                "sourceIds": [doc_id],
                "consentGiven": True,
            },
        )
        assert res.status_code == 200
        evs = _parse_sse(res.text)
        b_started = [p for n, p in evs if n == "batch_started"]
        b_done = [p for n, p in evs if n == "batch"]
        assert len(b_started) == 2 and len(b_done) == 2
        assert all(p.get("matrixTopic") and p.get("matrixLevelLabel") for p in b_started)
        assert all(p.get("matrixTopic") and p.get("matrixLevelLabel") for p in b_done)
        complete = next(p for n, p in evs if n == "complete")
        assert all("independentCheck" in q for q in complete["questions"])

    # 3. Kiểm tra bảo toàn tương thích AGY CLI, 4 vai trò PR #51 CircuitBreaker & time budget
    assert DEFAULT_AGY_ORCHESTRATOR_MODEL == "gemini-4-hydrogen-medium"
    assert DEFAULT_AGY_FAST_MODEL == "gemini-4-hydrogen-medium"
    assert classify_micro_task("exam_blueprint") == M03_EXAM_BLUEPRINT
    assert classify_micro_task("blind_content_check") == M06_BLIND_SOLVE
    cb = CircuitBreaker()
    assert not cb.is_open("agy_orchestrator")
    cb.record_failure("agy_orchestrator", reason="rate_limited")
    assert cb.is_open("agy_orchestrator")
    cb.record_success("agy_orchestrator")
    assert not cb.is_open("agy_orchestrator")
    assert call_time_limit(M03_EXAM_BLUEPRINT, 120.0, has_fallback=True) > 0

    async def noop_provider(_p, _b):
        return {"content": "{}"}

    router = FixedTaskRouter(
        {
            "agy_orchestrator": noop_provider,
            "agy_fast": noop_provider,
            "deepseek_reasoner": noop_provider,
            "gemini_flash": noop_provider,
        },
        RunLog(tmp_path / "rt"),
        circuit_breaker=cb,
    )
    assert router.candidate_chain(M03_EXAM_BLUEPRINT)[0] == "agy_orchestrator"
    assert router.candidate_chain(M04_GEN_STANDARD)[0] == "agy_fast"
    assert router.candidate_chain(M05_GEN_HARD)[0] == "agy_orchestrator"
    blind_chain = router.candidate_chain(M06_BLIND_SOLVE, generator_family="agy_fast")
    assert blind_chain[0] == "deepseek_chat"
    assert "agy_fast" not in blind_chain
    assert "agy_orchestrator" not in blind_chain
    assert router.time_preset == "standard"
