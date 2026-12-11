"""Tích hợp workspace và ma trận với model giả lập tường minh; không là số đo AI thật."""

import importlib.util
import json
import os
import time
from copy import deepcopy
from pathlib import Path
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from mach_backend import local_workspace
from mach_backend.ai_questions import CheckJob
from mach_backend.local_workspace import create_app
from mach_backend.ollama_protocol import generation_format

SOURCE = "Mai mở cửa thư viện. Nam xếp sách lên kệ. Cô giáo ghi nhận việc giúp đỡ của hai bạn."


class FixtureProvider:
    def __init__(self, fail_first=False):
        self.calls = 0
        self.fail_first = fail_first

    async def __call__(self, job):
        self.calls += 1
        data = job.model_dump(mode="json", include={"jobId", "examId", "baseRevision"})
        if isinstance(job, CheckJob):
            data.update(
                questionId=str(job.question.questionId),
                questionVersion=job.question.questionVersion,
                answer=0,
                explanation="Lời giải test độc lập, không nhận đáp án đề xuất.",
                uncertain=False,
                evidence=[
                    {
                        **job.sources[0].model_dump(mode="json", exclude={"ownerId", "text"}),
                        "quote": "Mai mở cửa thư viện.",
                    }
                ],
            )
            return json.dumps(data, ensure_ascii=False)
        data["questions"] = [
            {
                **slot.model_dump(),
                "stem": f"Câu kiểm thử kỹ thuật {slot.topic} mức {slot.level}?",
                "options": ["A", "B", "C", "D"],
                "answer": 0,
                "explanation": "Phản hồi soạn sẵn cho test, không dùng trong demo AI thật.",
                "solutionSteps": [
                    "Đọc đoạn trích về việc mở cửa thư viện.",
                    "Xác định nhân vật rồi đối chiếu với phương án.",
                ],
                "rubric": [{"text": "Chọn đáp án", "pointsQ4": slot.pointsQ4}],
                "evidence": [
                    {
                        **job.sources[0].model_dump(mode="json", exclude={"ownerId", "text"}),
                        "quote": "Mai mở cửa thư viện.",
                    }
                ],
            }
            for i, slot in enumerate(job.slots)
        ]
        if self.fail_first and self.calls == 1:
            data["questions"][0]["rubric"][0]["pointsQ4"] = 1
        return json.dumps(data, ensure_ascii=False)


@pytest.fixture
def workspace(tmp_path):
    provider = FixtureProvider(fail_first=True)
    app = create_app(tmp_path, provider)
    with TestClient(app, headers={"Origin": "http://testserver"}) as client:
        exam = {
            "id": str(uuid4()),
            "revision": 1,
            "subject": "Ngữ văn",
            "grade": "8",
            "questions": [],
            "matrix": [{"topic": "Đọc hiểu", "targets": [1, 1, 0]}],
            "matrixConfirmed": True,
            "history": [],
            "undo": [],
            "redo": [],
            "docs": [],
            "title": "Đề thử",
            "instructions": "Thí sinh chọn đúng một phương án mỗi câu.",
            "layout": {"font": "Arial"},
        }
        assert (
            client.put(
                "/api/kv",
                json={
                    "key": "state",
                    "value": {"exams": [exam], "prefs": [], "current": exam["id"]},
                },
                headers={"If-Match": "0"},
            ).status_code
            == 200
        )
        yield client, exam, provider


def test_personal_lesson_cannot_be_submitted_after_its_rights_are_revoked(workspace):
    client, exam, provider = workspace
    route = "/api/lesson-catalog/sources"
    record = client.post(
        route,
        json={
            "grade": 8,
            "subject": "Ngữ văn",
            "title": "Nguồn tự soạn",
            "license_status": "teacher_owned",
            "content_excerpt": SOURCE,
        },
    )
    assert record.status_code == 201, record.text
    source = record.json()
    attached = {
        "id": source["id"],
        "version": source["updated_at"],
        "personalLesson": True,
        "pages": [{"number": 1, "text": "BẢN SAO KHÔNG TIN CẬY"}],
    }
    exam["docs"].append(attached)
    client.app.state.store.put("state", {"exams": [exam], "current": exam["id"]})
    prefix = f"/api/exams/{exam['id']}"
    approval = client.post(
        prefix + "/matrix/approve",
        json={
            "baseRevision": 1,
            "sourceName": "Nguồn tự soạn",
            "sourceText": "",
            "sources": [
                {
                    "sourceId": source["id"],
                    "sourceVersion": source["updated_at"],
                    "locator": {"kind": "page", "index": 1},
                }
            ],
        },
    )
    assert approval.status_code == 200, approval.text
    assert client.app.state.store.sources(exam["id"])[0].text == SOURCE
    assert (
        client.patch(route + "/" + source["id"], json={"license_status": "restricted"}).status_code
        == 200
    )
    blocked = client.post(
        prefix + "/proposals/generate",
        json={
            **{k: v for k, v in approval.json().items() if k not in {"sourceMode", "sourceNotice"}},
            "consent": True,
            "requestId": str(uuid4()),
        },
    )
    assert blocked.status_code == 403, blocked.text
    assert blocked.json()["detail"]["code"] == "source_license_restricted"
    assert provider.calls == 0


def test_workspace_write_openapi_and_invalid_input_keep_saved_revision(workspace):
    client, _, _ = workspace
    path = "/api/kv"
    before = client.get(path, params={"key": "state"}).json()
    schema = client.get("/openapi.json").json()
    put = schema["paths"][path]["put"]
    assert put["requestBody"]["content"]["application/json"]["schema"]["$ref"].endswith(
        "/WorkspaceWrite"
    )
    assert schema["components"]["schemas"]["WorkspaceWrite"]["required"] == ["key", "value"]
    assert any(
        field["in"] == "header" and field["name"] == "if-match" for field in put["parameters"]
    )
    assert schema["paths"][path]["get"]["responses"]["200"]["content"]["application/json"][
        "schema"
    ]["$ref"].endswith("/WorkspaceSnapshot")

    for body in ("null", "[]", "{", '{"key":"file:test"}'):
        assert (
            client.put(path, content=body, headers={"Content-Type": "application/json"}).status_code
            == 422
        )
    invalid_key = client.put(
        path,
        content='{"key":1e999,"value":{"private":"dữ liệu nháp"}}'.encode(),
        headers={"Content-Type": "application/json"},
    )
    assert invalid_key.status_code == 422
    assert "dữ liệu nháp" not in invalid_key.text
    for revision in (b"\xb2", b"9" * 5000):
        res = client.put(
            path, json={"key": "state", "value": before["value"]}, headers=[(b"If-Match", revision)]
        )
        assert res.status_code == 400
    res = client.put(
        path,
        content='{"key":"state","value":{"exams":[],"prefs":[],"invalid":1e999}}',
        headers={"Content-Type": "application/json"},
    )
    assert res.status_code == 400
    assert client.get(path, params={"key": "state"}).json() == before
    short_circuit = client.get(
        path,
        params={"key": "state"},
        headers={"X-Known-Revision": str(before["revision"])},
    ).json()
    assert short_circuit == {"unchanged": True, "revision": before["revision"]}
    stale_check = client.get(
        path,
        params={"key": "state"},
        headers={"X-Known-Revision": str(max(0, before["revision"] - 1))},
    ).json()
    assert stale_check == before


def test_repeated_save_keeps_workspace_revision_but_stale_write_still_conflicts(workspace):
    client, _, _ = workspace
    before = client.get("/api/kv?key=state").json()
    payload = {"key": "state", "value": before["value"]}
    same = client.put("/api/kv", json=payload, headers={"If-Match": str(before["revision"])})
    assert same.status_code == 200 and same.json()["revision"] == before["revision"]
    stale = client.put("/api/kv", json=payload, headers={"If-Match": str(before["revision"] - 1)})
    assert stale.status_code == 409
    assert client.get("/api/kv?key=state").json() == before


def generate(client, exam):
    prefix = "/api/exams/" + exam["id"]
    approval = client.post(
        prefix + "/matrix/approve",
        json={"baseRevision": 1, "sourceText": SOURCE, "sourceName": "Ngữ liệu test tự viết"},
    )
    assert approval.status_code == 200, approval.text
    result = client.post(
        prefix + "/proposals/generate",
        headers={
            "X-PoC-Config": client.get("/api/status")
            .json()
            .get("config", {})
            .get("fingerprint", "legacy")
        },
        json={
            **{k: v for k, v in approval.json().items() if k not in {"sourceMode", "sourceNotice"}},
            "requestId": str(uuid4()),
            "consent": True,
            "requireEvidence": True,
        },
    )
    assert result.status_code == 202, result.text
    base = prefix + "/proposals/" + result.json()["jobId"]
    for _ in range(50):
        result = client.get(base + "/status")
        if result.json()["status"] != "running":
            return base, result.json()
        time.sleep(0.02)
    pytest.fail("Fixture chưa xong")


def test_matrix_plan_uses_only_confirmed_exam_preferences(workspace):
    client, exam, _ = workspace
    snapshot = client.get("/api/kv?key=state").json()
    snapshot["value"]["exams"][0]["appliedPrefs"] = [
        {"text": "Dùng đơn vị mét", "confirmedAt": 1234},
        {"text": "Dùng quy tắc còn nháp"},
        {"text": "Mốc xác nhận không hợp lệ", "confirmedAt": True},
    ]
    client.put(
        "/api/kv",
        json={"key": "state", "value": snapshot["value"]},
        headers={"If-Match": str(snapshot["revision"])},
    ).raise_for_status()
    route = f"/api/exams/{exam['id']}/matrix/approve"
    request = {
        "baseRevision": 1,
        "sourceMode": "general",
        "sourceText": "",
        "sourceName": "Dữ liệu tự tạo",
    }
    plan = client.post(route, json=request).raise_for_status().json()["plan"]
    assert "Dùng đơn vị mét" in plan["instructions"]
    assert "quy tắc còn nháp" not in plan["instructions"]
    assert "Mốc xác nhận không hợp lệ" not in plan["instructions"]
    assert "Không bịa trích dẫn" in plan["instructions"]

    snapshot = client.get("/api/kv?key=state").json()
    snapshot["value"]["exams"][0]["generationRequest"] = "Chi tiết. " * 500
    client.put(
        "/api/kv",
        json={"key": "state", "value": snapshot["value"]},
        headers={"If-Match": str(snapshot["revision"])},
    ).raise_for_status()
    plan = client.post(route, json=request).raise_for_status().json()["plan"]
    assert len(plan["instructions"]) == 4000 and "Không bịa trích dẫn" in plan["instructions"]


def test_matrix_uses_exact_stored_page_and_preserves_provenance(workspace):
    client, exam, provider = workspace
    doc_id = str(uuid4())
    snapshot = client.get("/api/kv?key=state").json()
    snapshot["value"]["exams"][0]["docs"] = [
        {
            "id": doc_id,
            "version": 3,
            "name": "Sổ đọc minh họa",
            "text": "Không được sử dụng bản gộp này.",
            "pages": [
                {"number": 1, "text": "Căn cứ của trang không được chọn."},
                {"number": 2, "text": "Mai mở cửa thư viện. Nam đến đọc sách buổi sáng."},
            ],
        }
    ]
    client.put(
        "/api/kv",
        json={"key": "state", "value": snapshot["value"]},
        headers={"If-Match": str(snapshot["revision"])},
    ).raise_for_status()
    prefix = "/api/exams/" + exam["id"]
    source = {"sourceId": doc_id, "sourceVersion": 3, "locator": {"kind": "page", "index": 2}}
    data = {"baseRevision": 1, "sourceName": "Sổ đọc minh họa", "sourceText": ""}
    for invalid in ({**source, "sourceVersion": 2}, {**source, "sourceId": str(uuid4())}):
        assert client.post(prefix + "/matrix/approve", json={**data, "sources": [invalid]}).is_error
    assert provider.calls == 0
    approval = client.post(prefix + "/matrix/approve", json={**data, "sources": [source]})
    approval.raise_for_status()
    assert approval.json()["sources"] == [
        {**source, "locator": {**source["locator"], "regionId": None}}
    ]
    request = client.post(
        prefix + "/proposals/generate",
        json={
            **{k: v for k, v in approval.json().items() if k not in {"sourceMode", "sourceNotice"}},
            "requestId": str(uuid4()),
            "consent": True,
            "requireEvidence": True,
        },
    )
    assert request.status_code == 202, request.text
    for _ in range(50):
        result = client.get(prefix + "/proposals/" + request.json()["jobId"] + "/status").json()
        if result["status"] != "running":
            break
        time.sleep(0.02)
    assert result["status"] == "complete", result
    for question in result["proposal"]["questions"]:
        evidence = question["evidence"][0]
        assert evidence["sourceId"] == doc_id and evidence["sourceVersion"] == 3
        assert evidence["locator"]["kind"] == "page" and evidence["locator"]["index"] == 2
    assert client.get("/api/kv?key=state").json()["value"] == snapshot["value"]


def test_workspace_generation_retry_review_confirm_reload(workspace):
    client, exam, provider = workspace
    base, result = generate(client, exam)
    assert result["status"] == "complete", result
    assert provider.calls == 5
    before = client.get("/api/kv?key=state").json()["value"]
    assert before["exams"][0]["questions"] == []
    assert client.post(base + "/confirm", json={"baseRevision": 1}).status_code == 409
    for i, question in enumerate(result["proposal"]["questions"]):
        assert (
            client.post(
                base + "/review",
                json={
                    "ordinal": i,
                    "observed": question["level"],
                    "reason": "Nhãn test kỹ thuật",
                    "contentOk": True,
                    "reviewer": "Fixture test",
                },
            ).status_code
            == 200
        )
    receipt = client.post(base + "/confirm", json={"baseRevision": 1})
    assert receipt.status_code == 200, receipt.text
    saved = client.get("/api/kv?key=state").json()["value"]["exams"][0]
    assert saved["revision"] == 2 and len(saved["questions"]) == 2
    assert saved["layout"] == exam["layout"]
    assert saved["undo"][0]["state"]["questions"] == []
    assert len(saved["history"]) == 1
    assert saved["questions"][0]["source"]["quote"] == "Mai mở cửa thư viện."
    assert saved["docs"][0]["text"] == SOURCE
    assert client.post(base + "/confirm", json={"baseRevision": 1}).json() == receipt.json()


def test_conflict_after_preview_keeps_updated_exam(workspace):
    client, exam, _ = workspace
    base, result = generate(client, exam)
    for i, q in enumerate(result["proposal"]["questions"]):
        client.post(
            base + "/review",
            json={
                "ordinal": i,
                "observed": q["level"],
                "reason": "Rà mẫu test",
                "contentOk": True,
                "reviewer": "Fixture test",
            },
        )
    stored = client.get("/api/kv?key=state").json()
    changed = deepcopy(stored["value"])
    changed["exams"][0].update(revision=2, title="Giáo viên đã sửa")
    client.put(
        "/api/kv",
        json={"key": "state", "value": changed},
        headers={"If-Match": str(stored["revision"])},
    )
    assert client.post(base + "/confirm", json={"baseRevision": 1}).status_code == 409
    assert client.get("/api/kv?key=state").json()["value"] == changed


def test_loopback_boundary_and_private_files(workspace):
    client, _, _ = workspace
    assert client.get("/backend/uv.lock").status_code == 404
    assert client.get("/.git/config").status_code == 404
    assert client.get("/api/status", headers={"Host": "evil.example"}).status_code == 403
    assert (
        client.post(
            "/api/assistant/stream", headers={"Origin": "https://evil.example"}, json={}
        ).status_code
        == 403
    )
    assert client.post("/api/assistant/stream", json={}).status_code == 503


def test_mismatch_blocks_save_and_flows_into_next_generation(workspace):
    client, exam, _ = workspace
    base, _ = generate(client, exam)
    assert (
        client.post(
            base + "/review",
            json={
                "ordinal": 1,
                "observed": 0,
                "reason": "Câu chỉ hỏi lại một chi tiết trực tiếp.",
                "contentOk": True,
                "reviewer": "Fixture test",
            },
        ).status_code
        == 200
    )
    assert client.post(base + "/confirm", json={"baseRevision": 1}).status_code == 409
    approval = client.post(
        "/api/exams/" + exam["id"] + "/matrix/approve",
        json={"baseRevision": 1, "sourceText": SOURCE, "sourceName": "Nguồn test"},
    )
    assert approval.status_code == 200
    assert "Câu chỉ hỏi lại một chi tiết trực tiếp." in approval.json()["plan"]["instructions"]
    assert client.get("/api/kv?key=state").json()["value"]["exams"][0]["questions"] == []


def test_model_evidence_choices_keep_source_identity(workspace):
    client, exam, _ = workspace
    base, _ = generate(client, exam)
    row = client.app.state.store.get("matrix-source:" + exam["id"])["value"][0]
    with client.app.state.store.connect() as db:
        payload = db.execute(
            "SELECT payload FROM matrix_pending WHERE job_id=?", (base.split("/")[-1],)
        ).fetchone()[0]
    from mach_backend.patch_confirmation import PendingGeneration

    pending = PendingGeneration.model_validate_json(payload)
    evidence = generation_format(pending.job)["$defs"]["Evidence"]["properties"]
    assert evidence["sourceId"] == {"const": row["sourceId"]}
    assert evidence["sourceVersion"] == {"const": 1}
    assert evidence["quote"]["enum"] == [
        "Mai mở cửa thư viện.",
        "Nam xếp sách lên kệ.",
        "Cô giáo ghi nhận việc giúp đỡ của hai bạn.",
    ]


class AgentModelFixture:
    """Phản hồi giả lập để kiểm API tự sửa; không dùng làm số đo model thật."""

    def __init__(self, *, always_wrong=False):
        self.attempts = 0
        self.always_wrong = always_wrong

    async def __call__(self, purpose, body):
        if purpose == "agent":
            feedback = body["messages"][-1]
            if feedback["role"] == "tool" and json.loads(feedback["content"])["ok"]:
                name, arguments = "finish_exam", {}
            else:
                self.attempts += 1
                name = "check_exam"
                arguments = {
                    "questions": [
                        {
                            "stem": f"Câu giả lập {i}?",
                            "options": ["Mai", "Nam", "Lan", "Hà"],
                            "answer": 1 if self.attempts == 1 or self.always_wrong else 0,
                            "explanation": "Mai mở cửa thư viện.",
                            "solutionSteps": [
                                "Tìm đoạn nói về lúc mở thư viện.",
                                "Đối chiếu tên người xuất hiện trong đoạn với danh sách.",
                            ],
                            "evidenceIds": [0],
                        }
                        for i in range(2)
                    ]
                }
            return {"tool_calls": [{"function": {"name": name, "arguments": arguments}}]}
        reviews = [
            (
                {
                    "ordinal": i,
                    "answer": 0,
                    "observedLevel": i,
                    "supported": True,
                    "topicMatches": True,
                    "uncertain": False,
                    "optionVerdicts": ["correct", "incorrect", "incorrect", "incorrect"],
                    "duplicateWith": [],
                    "duplicateUncertain": False,
                    "reason": "Nhãn fixture kiểm tích hợp, không chấm sư phạm.",
                }
                if purpose == "blind_content_check"
                else {"ordinal": i, "consistent": True, "reason": "Fixture nhất quán."}
            )
            for i in range(2)
        ]
        return {"content": json.dumps({"reviews": reviews})}


@pytest.mark.parametrize("always_wrong", [False, True])
def test_agent_handles_repairs_before_teacher_final_confirmation(workspace, tmp_path, always_wrong):
    original, exam, _ = workspace
    model = AgentModelFixture(always_wrong=always_wrong)
    directory = tmp_path / "agent"
    with TestClient(
        create_app(directory, agent_call=model), headers={"Origin": "http://testserver"}
    ) as client:
        state = original.get("/api/kv?key=state").json()["value"]
        assert client.put("/api/kv", json={"key": "state", "value": state}).status_code == 200
        base, result = generate(client, exam)
        assert model.attempts > 2 if always_wrong else model.attempts == 2
        assert client.get("/api/kv?key=state").json()["value"] == state
        trace = client.get(base + "/trace").json()
        checks = [t for t in trace if t.get("event") == "generation_result"]
        assert checks[0]["ok"] is False
        assert checks[0]["errors"][0]["code"] == "answer_disagreement"
        if always_wrong:
            assert result["status"] == "failed" and result["errorCode"] == "call_budget"
            assert not result.get("proposal")
            return
        assert result["status"] == "complete"
        assert checks[1]["ok"] is True
        report = client.get(base + "/report").json()
        assert report["status"] == "complete"
        assert report["summary"]["modelCalls"] == 7
        assert len(report["checks"]) == 10
        assert all(
            r["status"] == "PASS" and r["candidateHash"] == report["candidateHash"]
            for r in report["checks"]
        )
        assert client.post(base + "/confirm", json={"baseRevision": 1}).status_code == 400
        # Không cần người dùng tự xử lý từng lỗi giữa các lần model sinh.
        response = client.post(
            base + "/confirm", json={"baseRevision": 1, "teacherConfirmation": True}
        )
        assert response.status_code == 200, response.text
        saved = client.get("/api/kv?key=state").json()["value"]["exams"][0]
        assert saved["revision"] == 2 and len(saved["questions"]) == 2
        assert saved["undo"][0]["state"]["questions"] == []
        assert saved["quote"]["text"] == SOURCE
        assert saved["instructions"] == exam["instructions"]
        assert len(list((directory / "agent-logs").glob("*/events.jsonl"))) == 1


def test_agent_preview_survives_app_restart(workspace, tmp_path):
    original, exam, _ = workspace
    directory = tmp_path / "restart"
    state = original.get("/api/kv?key=state").json()["value"]
    with TestClient(
        create_app(directory, agent_call=AgentModelFixture()),
        headers={"Origin": "http://testserver"},
    ) as client:
        client.put("/api/kv", json={"key": "state", "value": state}).raise_for_status()
        base, result = generate(client, exam)
        assert result["status"] == "complete"
    with TestClient(create_app(directory), headers={"Origin": "http://testserver"}) as reopened:
        latest = reopened.get(f"/api/exams/{exam['id']}/proposals/latest").json()
        assert latest["status"] == "complete" and not latest["saved"]
        assert latest["proposal"] == result["proposal"]
        assert reopened.get(base + "/trace").status_code == 200
        assert reopened.get(base + "/status").json()["status"] == "complete"
        result = reopened.post(
            base + "/confirm", json={"baseRevision": 1, "teacherConfirmation": True}
        )
        assert result.status_code == 200, result.text
        assert reopened.get(base + "/status").json()["saved"]
        assert reopened.get("/api/kv?key=state").json()["value"]["exams"][0]["revision"] == 2


def test_generator_and_reviewer_route_to_distinct_models_with_one_budget(
    workspace, tmp_path, monkeypatch
):
    original, exam, _ = workspace
    fixture = AgentModelFixture()
    calls = []
    budgets = []
    pools = []

    class FakeGemini:
        def __init__(self, _client, _key, _log, *, model, budget, key_pool, auto_fallback):
            self.model, self.budget = model, budget
            budgets.append(budget)
            pools.append(key_pool)

        async def __call__(self, purpose, body):
            self.budget.spend()
            calls.append((purpose, self.model))
            return await fixture(purpose, body)

    monkeypatch.setattr("mach_backend.workspace_agent.GeminiModel", FakeGemini)
    with TestClient(
        create_app(tmp_path / "roles"), headers={"Origin": "http://testserver"}
    ) as client:
        state = original.get("/api/kv?key=state").json()["value"]
        client.put("/api/kv", json={"key": "state", "value": state}).raise_for_status()
        client.post(
            "/api/config",
            json={
                "routes": {"generate": "gemini", "check": "gemini"},
                "gemini": {
                    "key": "fake-key-only-in-test",
                    "freeTierConfirmed": True,
                    "model": "gemini-3.8-flash",
                    "checkModel": "gemini-3.6-flash",
                },
                "runBudget": {"maxModelCalls": 12, "timeoutSeconds": 60},
            },
        ).raise_for_status()
        base, result = generate(client, exam)
        assert result["status"] == "complete"
        assert budgets[0] is budgets[1] and budgets[0].calls == 6
        assert pools[0] is pools[1]
        assert all(
            model == ("gemini-3.8-flash" if purpose == "agent" else "gemini-3.6-flash")
            for purpose, model in calls
        )
        assert (
            client.get(base + "/report").json()["summary"]["reviewer"]["model"]
            == "gemini-3.6-flash"
        )


def test_bio_sample_uses_full_source_and_keeps_reference_answers_out(workspace):
    client, _, _ = workspace
    sample = client.get("/api/poc/sample").json()
    assert sample["subject"] == "Sinh học"
    assert [r["targets"] for r in sample["matrix"]] == [[1, 1, 0], [1, 0, 1]]
    assert all(s in sample["text"] for s in ("S1.", "S2.", "S3.", "cùng nhiệt độ"))
    assert "Đáp án" not in sample["text"]
    assert client.get("/api/poc/sample?dataset=../.runtime").status_code == 400


@pytest.mark.parametrize(
    "case,code",
    [
        ("missing_question", "invalid_plan"),
        ("multiple_correct", "option_verdicts_failed"),
        ("unsupported", "unsupported_answer"),
        ("wrong_level", "level_disagreement"),
        ("duplicate", "semantic_duplicate"),
    ],
)
def test_demo_cases_detect_feedback_recheck_and_reach_final(workspace, tmp_path, case, code):
    script = Path(__file__).resolve().parents[2] / "scripts/chay-fixture-poc.py"
    spec = importlib.util.spec_from_file_location("poc_cases", script)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    original, exam, _ = workspace
    state = original.get("/api/kv?key=state").json()["value"]
    with TestClient(
        create_app(tmp_path / case, agent_call=module.FixtureCase(case)),
        headers={"Origin": "http://testserver"},
    ) as client:
        client.put("/api/kv", json={"key": "state", "value": state}).raise_for_status()
        base, result = generate(client, exam)
        assert result["status"] == "complete"
        checks = [
            e for e in client.get(base + "/trace").json() if e.get("event") == "generation_result"
        ]
        assert code in [e["code"] for e in checks[0]["errors"]]
        assert not checks[0]["ok"] and checks[-1]["ok"]
        assert client.get("/api/kv?key=state").json()["value"] == state


def test_mismatched_check_report_cannot_be_confirmed(workspace, tmp_path):
    original, exam, _ = workspace
    state = original.get("/api/kv?key=state").json()["value"]
    with TestClient(
        create_app(tmp_path / "bound", agent_call=AgentModelFixture()),
        headers={"Origin": "http://testserver"},
    ) as client:
        client.put("/api/kv", json={"key": "state", "value": state}).raise_for_status()
        base, _ = generate(client, exam)
        key = "matrix-agent-result:" + base.rsplit("/", 1)[-1]
        stored = client.app.state.store.get(key)["value"]
        stored["report"]["checks"][0]["candidateHash"] = "a" * 64
        client.app.state.store.put(key, stored)
        result = client.post(
            base + "/confirm", json={"baseRevision": 1, "teacherConfirmation": True}
        )
        assert result.status_code == 409
        assert result.json()["code"] == "needs_review"
        assert client.get("/api/kv?key=state").json()["value"] == state


def test_changed_connection_cannot_send_source_with_old_consent(tmp_path):
    model = AgentModelFixture()
    with TestClient(
        create_app(tmp_path, agent_call=model), headers={"Origin": "http://testserver"}
    ) as client:
        stamp = client.get("/api/config").json()["fingerprint"]
        client.post(
            "/api/config", json={"ollama": {"model": "other-local-model"}}
        ).raise_for_status()
        result = client.post(
            "/api/exams/" + str(uuid4()) + "/proposals/generate",
            headers={"X-PoC-Config": stamp},
            json={},
        )
        assert result.status_code == 409 and result.json()["code"] == "config_changed"
        assert model.attempts == 0


def test_config_change_waits_for_active_task(workspace, tmp_path):
    import asyncio
    from threading import Event

    started = Event()

    fixture = AgentModelFixture()

    async def slow(purpose, body):
        if purpose == "agent":
            return await fixture(purpose, body)
        started.set()
        await asyncio.sleep(10)
        return {}

    original, exam, _ = workspace
    state = original.get("/api/kv?key=state").json()["value"]
    with TestClient(
        create_app(tmp_path / "active", agent_call=slow), headers={"Origin": "http://testserver"}
    ) as client:
        client.put("/api/kv", json={"key": "state", "value": state}).raise_for_status()
        approval = client.post(
            "/api/exams/" + exam["id"] + "/matrix/approve",
            json={"baseRevision": 1, "sourceText": SOURCE, "sourceName": "Fixture"},
        ).json()
        config = client.get("/api/config").json()
        prefix = "/api/exams/" + exam["id"] + "/proposals/"
        submitted = client.post(
            prefix + "generate",
            json={
                **{k: v for k, v in approval.items() if k not in {"sourceMode", "sourceNotice"}},
                "requestId": str(uuid4()),
                "consent": True,
                "requireEvidence": True,
            },
            headers={"X-PoC-Config": config["fingerprint"]},
        )
        assert submitted.status_code == 202
        assert client.get("/api/status").json()["aiBusy"]
        rejected = client.post("/api/config", json={"runBudget": {"maxModelCalls": 4}})
        assert rejected.status_code == 409 and rejected.json()["code"] == "job_limit"
        assert client.get("/api/config").json() == config
        assert started.wait(1)
        base = prefix + submitted.json()["jobId"]
        trace_now = client.get(base + "/trace").raise_for_status().json()
        previews = [event for event in trace_now if event["event"] == "candidate_preview"]
        assert previews[0]["previewQuestions"][0]["stem"] == "Câu giả lập 0?"
        assert client.get(base + "/status").json()["status"] == "running"
        cancelled = client.post(base + "/cancel", json={}).raise_for_status().json()
        assert cancelled["status"] == "cancelled" and cancelled["errorCode"] is None
        frames = client.get(base + "/events").raise_for_status().text.strip().split("\n\n")
        cursor = next(f.splitlines()[0][4:] for f in frames if '"candidate_preview"' in f)
        resumed = client.get(base + "/events", headers={"Last-Event-ID": cursor}).raise_for_status()
        assert '"candidate_preview"' not in resumed.text and '"cancelled"' in resumed.text
        assert client.get("/api/kv?key=state").json()["value"] == state
        for _ in range(50):
            trace = client.get(base + "/trace").json()
            if trace[-1]["event"] == "run_end":
                break
            time.sleep(0.02)
        assert trace[-1]["event"] == "run_end"
        assert trace[-1]["status"] == "cancelled" and "errorCode" not in trace[-1]
        summary_path = (
            tmp_path / "active" / "agent-logs" / submitted.json()["jobId"] / "result.json"
        )
        summary = json.loads(summary_path.read_text(encoding="utf-8"))
        assert summary["status"] == "cancelled" and "errorCode" not in summary
    with TestClient(create_app(tmp_path / "active")) as reopened:
        assert reopened.get(base + "/status").json()["status"] == "cancelled"
        assert reopened.get(base + "/trace").json()[-1]["status"] == "cancelled"


@pytest.mark.parametrize("runner_timeout", [False, True])
def test_timeout_keeps_partial_reports_unknown_and_draft_unchanged(
    workspace, tmp_path, runner_timeout
):
    import asyncio

    import httpx

    model = AgentModelFixture()

    async def call(purpose, body):
        if purpose == "explanation_check":
            if runner_timeout:
                try:
                    await asyncio.sleep(10)
                except asyncio.CancelledError:
                    raise asyncio.CancelledError from None
            raise httpx.ReadTimeout("Fixture dịch vụ quá thời gian.")
        return await model(purpose, body)

    original, exam, _ = workspace
    state = original.get("/api/kv?key=state").json()["value"]
    with TestClient(
        create_app(tmp_path / "timeout", agent_call=call), headers={"Origin": "http://testserver"}
    ) as client:
        if runner_timeout:
            client.app.state.runner._timeout_seconds = 0.5
        client.put("/api/kv", json={"key": "state", "value": state}).raise_for_status()
        base, result = generate(client, exam)
        expected = "timeout" if runner_timeout else "provider_timeout"
        assert result["status"] == "failed" and result["errorCode"] == expected
        report = client.get(base + "/report").json()
        assert len(report["checks"]) == 10 and report["candidateHash"]
        checks = {r["toolName"]: r["status"] for r in report["checks"]}
        assert checks["validate_schema"] == "PASS"
        assert checks["check_explanation"] == checks["aggregate_checks"] == "UNKNOWN"
        assert client.get("/api/kv?key=state").json()["value"] == state
        trace = client.get(base + "/trace").json()
        assert trace[-1]["event"] == "run_end"
        assert trace[-1]["status"] == "failed" and trace[-1]["errorCode"] == expected
        summary_path = tmp_path / "timeout" / "agent-logs" / result["jobId"] / "result.json"
        summary = json.loads(summary_path.read_text(encoding="utf-8"))
        assert summary["status"] == "failed" and summary["errorCode"] == expected
    with TestClient(create_app(tmp_path / "timeout")) as reopened:
        recovered = reopened.get(base + "/status").json()
        assert recovered["sequence"] == 2 and recovered["status"] == "failed"
        assert recovered["errorCode"] == expected and recovered["proposal"] is None
        assert reopened.get("/api/kv?key=state").json()["value"] == state


@pytest.mark.parametrize(
    "path", ["/", "/bootstrap.js", "/app.js", "/subject-profiles.js", "/assets/exam-room.html"]
)
def test_mutable_ui_files_do_not_mix_old_cached_modules(tmp_path, path):
    with TestClient(create_app(tmp_path)) as client:
        response = client.get(path)
        assert response.status_code == 200
        assert response.headers["cache-control"] == "no-store"


@pytest.mark.parametrize("path", ["/api/lesson-catalog", "/assets/usability.js"])
def test_public_text_revalidates_each_encoding(tmp_path, path):
    with TestClient(create_app(tmp_path)) as client:
        plain = client.get(path, headers={"Accept-Encoding": "gzip;q=0, *;q=1"})
        compressed = client.get(path, headers={"Accept-Encoding": "GZip"})
        assert plain.status_code == compressed.status_code == 200
        assert "content-encoding" not in plain.headers
        assert compressed.headers["content-encoding"] == "gzip"
        assert plain.content == compressed.content
        assert int(compressed.headers["content-length"]) < len(plain.content)
        assert plain.headers["etag"] != compressed.headers["etag"]
        for representation, encoding in [(plain, "identity"), (compressed, "gzip")]:
            etag = representation.headers["etag"]
            unchanged = client.get(
                path, headers={"Accept-Encoding": encoding, "If-None-Match": f'"old", W/{etag}'}
            )
            assert unchanged.status_code == 304
            assert unchanged.content == b""
            for response in (representation, unchanged):
                assert response.headers["etag"] == etag
                assert response.headers["cache-control"] == "public, no-cache"
                assert response.headers["vary"] == "Accept-Encoding"
        assert client.get(path, headers={"If-None-Match": "*"}).status_code == 304
        assert (
            client.get(
                path,
                headers={
                    "Accept-Encoding": "identity",
                    "If-None-Match": compressed.headers["etag"],
                },
            ).status_code
            == 200
        )


def test_asset_validator_changes_and_ranges_still_work(tmp_path, monkeypatch):
    root = tmp_path / "public"
    asset = root / "assets" / "fixture.js"
    asset.parent.mkdir(parents=True)
    asset.write_bytes(b"a" * 2048)
    monkeypatch.setattr(local_workspace, "ROOT", root)
    path = "/assets/fixture.js"
    with TestClient(create_app(tmp_path / "data"), headers={"Accept-Encoding": "gzip"}) as client:
        before = client.get(path)
        stamp = asset.stat()
        asset.write_bytes(b"b" * 2048)
        os.utime(asset, ns=(stamp.st_atime_ns, stamp.st_mtime_ns))
        after = client.get(path, headers={"If-None-Match": before.headers["etag"]})
        assert after.status_code == 200
        assert after.headers["etag"] != before.headers["etag"]
        assert after.content == b"b" * 2048

        partial = client.get(path, headers={"Range": "bytes=0-3"})
        assert partial.status_code == 206
        assert partial.headers["content-range"] == "bytes 0-3/2048"
        assert "content-encoding" not in partial.headers
        assert partial.content == b"bbbb"


def test_private_json_remains_uncached_even_with_wildcard_validator(workspace):
    client, exam, _ = workspace
    headers = {"Accept-Encoding": "gzip", "If-None-Match": "*"}
    for path in ("/api/kv?key=state", "/api/account", "/api/lesson-catalog/sources"):
        response = client.get(path, headers=headers)
        assert response.status_code == 200
        assert response.headers["cache-control"] == "no-store"
        assert "content-encoding" not in response.headers
    assert client.get("/api/kv?key=state", headers=headers).json()["value"]["current"] == exam["id"]


def test_private_sse_keeps_streaming_headers_and_events(tmp_path):
    async def fixture_chat(_purpose, _body):
        return {"content": json.dumps({"message": "Xin chào " * 300})}

    with (
        TestClient(
            create_app(tmp_path, agent_call=fixture_chat),
            headers={"Origin": "http://testserver", "Accept-Encoding": "gzip"},
        ) as client,
        client.stream(
            "POST", "/api/assistant/chat/stream", json={"text": "Xin chào", "consent": True}
        ) as response,
    ):
        assert response.status_code == 200
        assert response.headers["content-type"].startswith("text/event-stream")
        assert response.headers["cache-control"] == "no-store"
        assert response.headers["x-accel-buffering"] == "no"
        assert "content-encoding" not in response.headers
        assert b"event: done" in response.read()


def test_entry_versions_transitive_modules_without_changing_source(tmp_path):
    from mach_backend.local_workspace import ui_entry

    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text(
        '<script type="module" src="bootstrap.js"></script>', encoding="utf-8"
    )
    for name, value in [
        ("bootstrap.js", "import('./app.js')"),
        ("app.js", "import './subject-profiles.js'"),
        ("subject-profiles.js", "export const first=1;"),
    ]:
        (tmp_path / name).write_text(value, encoding="utf-8")

    def mapping(html):
        return json.loads(html.split('<script type="importmap">')[1].split("</script>")[0])[
            "imports"
        ]

    first = ui_entry(tmp_path)
    before = mapping(first)
    assert "/bootstrap.js?v=" in first and set(before) == {
        "/app.js",
        "/bootstrap.js",
        "/subject-profiles.js",
    }
    (tmp_path / "subject-profiles.js").write_text(
        "export const first=1;export const added=2;", encoding="utf-8"
    )
    second = mapping(ui_entry(tmp_path))
    assert before["/subject-profiles.js"] != second["/subject-profiles.js"]
    assert before["/app.js"] == second["/app.js"]
    assert (tmp_path / "app.js").read_text(encoding="utf-8") == "import './subject-profiles.js'"
