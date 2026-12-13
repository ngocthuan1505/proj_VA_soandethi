import io
import json
import zipfile
from copy import deepcopy
from uuid import uuid4

from docx import Document
from fastapi.testclient import TestClient
from pypdf import PdfReader
from test_source_documents import data_url, pdf

from mach_backend.ai_contract import AIError
from mach_backend.local_documents import chrome_path
from mach_backend.local_workspace import create_app


def setup_client(tmp_path, call):
    app = create_app(tmp_path, agent_call=call)
    client = TestClient(app, headers={"Origin": "http://testserver"})
    question = {
        "id": str(uuid4()),
        "v": 1,
        "type": "mcq",
        "stem": "Tính $2+3$.",
        "options": ["5", "6", "7", "8"],
        "answer": 0,
    }
    exam = {
        "id": str(uuid4()),
        "revision": 1,
        "questions": [question, {**question, "id": str(uuid4()), "stem": "PRIVATE OTHER QUESTION"}],
    }
    state = {"current": exam["id"], "exams": [exam], "prefs": []}
    app.state.store.put("state", state)
    stamp = client.get("/api/config").json()["fingerprint"]
    client.headers["X-PoC-Config"] = stamp
    body = {
        "examId": exam["id"],
        "baseRevision": 1,
        "questionId": question["id"],
        "questionVersion": 1,
        "consent": True,
    }
    return client, body, state


def test_solution_is_one_scoped_call_and_does_not_save(tmp_path):
    calls = []

    async def call(purpose, payload):
        calls.append((purpose, payload))
        assert "PRIVATE OTHER QUESTION" not in json.dumps(payload)
        assert "tools" not in payload
        return {
            "content": json.dumps(
                {
                    "explanation": "Kết quả là 5.",
                    "solutionSteps": ["Hai số hạng là 2 và 3.", "Cộng $2+3=5$.", "Chọn A."],
                }
            )
        }

    client, body, state = setup_client(tmp_path, call)
    before = deepcopy(state)
    with client:
        response = client.post("/api/assistant/solution", json=body)
        assert response.status_code == 200, response.text
        result = response.json()
        assert len(result["proposal"]["questions"][0]["solutionSteps"]) == 3
        assert client.app.state.store.get("state")["value"] == before
        assert len(calls) == 1
        assert (tmp_path / "solution-logs" / result["jobId"] / "events.jsonl").exists()


def test_solution_checks_config_and_question_version_before_ai(tmp_path):
    async def call(*_args):
        raise AssertionError("AI must not be called")

    client, body, _ = setup_client(tmp_path, call)
    with client:
        response = client.post("/api/assistant/solution", json={**body, "questionVersion": 2})
        assert response.json()["code"] == "stale_snapshot"
        client.headers["X-PoC-Config"] = "old"
        assert client.post("/api/assistant/solution", json=body).json()["code"] == "config_changed"


def test_solution_errors_return_trace_id_and_preserve_exam(tmp_path):
    async def call(*_args):
        raise AIError("provider_timeout", "Hết thời gian chờ model.")

    client, body, state = setup_client(tmp_path, call)
    with client:
        response = client.post("/api/assistant/solution", json=body)
        assert response.json()["code"] == "provider_timeout"
        assert "Mã tác vụ:" in response.json()["error"]
        assert client.app.state.store.get("state")["value"] == state
        events = list((tmp_path / "solution-logs").glob("*/events.jsonl"))
        assert len(events) == 1
        assert (
            json.loads(events[0].read_text(encoding="utf-8").splitlines()[-1])["status"] == "failed"
        )


def test_solution_stream_reports_real_stages_and_final_result(tmp_path):
    async def call(*_args):
        return {
            "content": json.dumps(
                {
                    "explanation": "Kết quả là 5.",
                    "solutionSteps": ["Cộng hai số.", "Kết luận bằng 5."],
                }
            )
        }

    client, body, _ = setup_client(tmp_path, call)
    with client:
        response = client.post(
            "/api/assistant/solution", json=body, headers={"Accept": "text/event-stream"}
        )
        assert response.headers["content-type"].startswith("text/event-stream")
        frames = [
            json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data: ")
        ]
        assert [f["stage"] for f in frames if "stage" in f] == [
            "preparing",
            "generating",
            "validating",
            "ready",
        ]
        assert frames[-1]["status"] == "complete"


def test_solution_stream_errors_are_explicit(tmp_path):
    async def call(*_args):
        raise AIError("provider_timeout", "Model chưa trả lời.")

    client, body, _ = setup_client(tmp_path, call)
    with client:
        response = client.post(
            "/api/assistant/solution", json=body, headers={"Accept": "text/event-stream"}
        )
        assert "event: error" in response.text
        assert "event: result" not in response.text
        assert "provider_timeout" in response.text


def test_solution_generates_missing_answer_together_with_steps(tmp_path):
    async def call(_purpose, payload):
        assert "answer" in payload["format"]["required"]
        assert payload["format"]["properties"]["answer"]["type"] == "integer"
        return {
            "content": json.dumps(
                {
                    "answer": 0,
                    "explanation": "Tổng là 5.",
                    "solutionSteps": ["Lấy hai số hạng 2 và 3.", "Cộng lại được 5, chọn A."],
                }
            )
        }

    client, body, state = setup_client(tmp_path, call)
    state["exams"][0]["questions"][0]["answer"] = None
    state["exams"][0]["questions"][0]["answerKnown"] = False
    client.app.state.store.put("state", state)
    with client:
        response = client.post("/api/assistant/solution", json=body)
        assert response.status_code == 200, response.text
        question = response.json()["proposal"]["questions"][0]
        assert question["answer"] == 0 and question["answerKnown"] is True
        assert len(question["solutionSteps"]) == 2
        assert client.app.state.store.get("state")["value"] == state


def test_solution_rejects_invalid_math_and_revision_change(tmp_path):
    async def call(*_args):
        return {
            "content": json.dumps(
                {"explanation": "Kết quả.", "solutionSteps": ["Công thức $x=1", "Kết luận."]}
            )
        }

    client, body, state = setup_client(tmp_path, call)
    with client:
        response = client.post("/api/assistant/solution", json=body)
        assert response.json()["code"] == "invalid_math"
        assert client.app.state.store.get("state")["value"] == state

    async def changing_call(*_args):
        updated = deepcopy(state)
        updated["exams"][0]["revision"] = 2
        updated["exams"][0]["questions"][0]["stem"] = "Câu hỏi đã thay đổi."
        client.app.state.store.put("state", updated)
        return {
            "content": json.dumps(
                {
                    "explanation": "Kết quả.",
                    "solutionSteps": ["Tính tổng hai số.", "Kết luận bằng 5."],
                }
            )
        }

    client, body, state = setup_client(tmp_path / "changed", changing_call)
    with client:
        response = client.post("/api/assistant/solution", json=body)
        assert response.json()["code"] == "stale_snapshot"
        assert (
            "solutionSteps"
            not in client.app.state.store.get("state")["value"]["exams"][0]["questions"][0]
        )


def test_solution_rejects_summary_copied_as_steps_without_saving(tmp_path):
    async def call(*_args):
        return {
            "content": json.dumps(
                {
                    "explanation": "Hai số hạng là 2 và 3. Tổng là 5.",
                    "solutionSteps": ["Bước 1: Hai số hạng là 2 và 3.", "Bước 2: Tổng là 5."],
                }
            )
        }

    client, body, state = setup_client(tmp_path, call)
    with client:
        response = client.post("/api/assistant/solution", json=body)
        assert response.json()["code"] == "invalid_result"
        assert client.app.state.store.get("state")["value"] == state


def test_teacher_guides_edits_and_confirms_one_revision(tmp_path):
    order = ["Nêu phương pháp", "Tính tổng"]

    async def call(_purpose, payload):
        instructions = json.loads(payload["messages"][1]["content"])
        assert instructions["teacherGuidance"] == "Dùng phép cộng"
        assert instructions["stepOrder"] == order
        return {"content": json.dumps({"explanation": "Cộng hai số.", "solutionSteps": order})}

    client, body, original = setup_client(tmp_path, call)
    exam = original["exams"][0]
    doc_id = str(uuid4())
    quote = "Add the two numbers 2 and 3."
    file_id = str(uuid4())
    source_pdf = pdf("First page for the fixture.", quote)
    client.put(
        "/api/kv", json={"key": f"file:{file_id}", "value": data_url(source_pdf)}
    ).raise_for_status()
    extracted = (
        client.post("/api/extract", json={"fileId": file_id, "name": "phieu-fixture.pdf"})
        .raise_for_status()
        .json()
    )
    assert extracted["sentToAI"] is False and quote in extracted["pages"][1]["text"]
    exam.update(
        title="Đề fixture",
        variantCode="108",
        subject="Toán",
        grade="6",
        docs=[
            {
                "id": doc_id,
                "version": 3,
                "name": "Phiếu fixture",
                "fileId": file_id,
                "pages": extracted["pages"],
            }
        ],
    )
    exam["questions"][0].update(
        source={"docId": doc_id, "version": 3, "page": 2, "quote": quote},
        independentCheck={"answer": 0, "solution": "Đối chứng fixture.", "matched": True},
    )
    revision = client.get("/api/kv?key=state").json()["revision"]
    client.put(
        "/api/kv", headers={"If-Match": str(revision)}, json={"key": "state", "value": original}
    ).raise_for_status()
    body.update(teacherGuidance="Dùng phép cộng", stepOrder=order)
    with client:

        def proposal():
            res = client.post("/api/assistant/solution", json=body)
            assert res.status_code == 200, res.text
            return f"/api/exams/{body['examId']}/edits/{res.json()['confirmationId']}"

        discarded = proposal()
        assert client.post(discarded + "/discard").is_success
        assert client.post(discarded + "/confirm").json()["code"] == "proposal_not_found"
        assert client.app.state.store.get("state")["value"] == original
        stale, ready = proposal(), proposal()
        for invalid in ({"explanation": "Thiếu bước."}, {"solutionSteps": 7}, []):
            assert client.post(ready + "/confirm", json=invalid).status_code == 422
        reviewed = {"explanation": "Bản GV.", "solutionSteps": ["Phương pháp cộng.", "Tính 2+3=5."]}
        invalid_math = {**reviewed, "solutionSteps": ["Tính $x", "Kết luận."]}
        assert client.post(ready + "/confirm", json=invalid_math).json()["code"] == "invalid_math"
        receipt = client.post(ready + "/confirm", json=reviewed).json()
        assert receipt["revision"] == 2
        assert client.post(ready + "/confirm", json=reviewed).json() == receipt
        assert client.post(ready + "/confirm", json={}).json() == receipt
        assert client.post(stale + "/confirm").json()["code"] == "stale_snapshot"
        _, saved = client.app.state.store.exam(body["examId"])
        assert saved["questions"][0]["solutionSteps"] == reviewed["solutionSteps"]
        assert saved["questions"][0]["v"] == 2 and len(saved["history"]) == 1
        assert saved["questions"][1] == original["exams"][0]["questions"][1]

    with TestClient(create_app(tmp_path), headers={"Origin": "http://testserver"}) as reopened:
        exam = reopened.get("/api/kv?key=state").json()["value"]["exams"][0]
        assert exam["questions"][0]["source"] == original["exams"][0]["questions"][0]["source"]
        citation = exam["questions"][0]["source"]
        doc = next(d for d in exam["docs"] if d["id"] == citation["docId"])
        downloaded = reopened.get(f"/api/source-file/{doc['fileId']}").raise_for_status().content
        assert downloaded == source_pdf and doc["version"] == citation["version"]
        assert (
            citation["quote"]
            in PdfReader(io.BytesIO(downloaded)).pages[citation["page"] - 1].extract_text()
        )
        variants = (
            reopened.post(
                "/api/variants/shuffle",
                json={
                    "exam": exam,
                    "config": {"codes": ["102"], "seed": "workshop"},
                },
            )
            .raise_for_status()
            .json()["variants"]
        )
        variant_q = next(
            q for q in variants[0]["exam"]["questions"] if q["id"] == body["questionId"]
        )
        assert variant_q["options"][variant_q["independentCheck"]["answer"]] == "5"
        for fmt in ("docx", "pdf") if chrome_path() else ("docx",):
            result = (
                reopened.post(
                    "/api/variants/export-pack",
                    json={
                        "exam": exam,
                        "variants": variants,
                        "format": fmt,
                        "allowDraft": True,
                        "includeTeacherCopies": True,
                    },
                )
                .raise_for_status()
                .json()
            )
            with zipfile.ZipFile(
                io.BytesIO(reopened.get(result["url"]).raise_for_status().content)
            ) as pack:
                for teacher, path in [(True, "GIAO_VIEN/Ma_102_GV"), (False, "HOC_SINH/Ma_102")]:
                    file = io.BytesIO(pack.read(f"{path}.{fmt}"))
                    if fmt == "pdf":
                        text = " ".join(page.extract_text() for page in PdfReader(file).pages)
                    else:
                        text = " ".join(Document(file).element.body.itertext())
                    text = " ".join(text.split())
                    assert "102" in text and "108" not in text
                    for private in ("Phương pháp cộng.", "Tính 2+3=5.", "Đối chứng fixture."):
                        assert (private in text) == teacher


def test_reviewed_solution_rejects_unclosed_math_without_mutating_exam(tmp_path):
    async def call(_purpose, _payload):
        return {
            "content": json.dumps(
                {"explanation": "Cộng hai số.", "solutionSteps": ["Tính tổng.", "Kết luận bằng 5."]}
            )
        }

    client, body, original = setup_client(tmp_path, call)
    with client:
        proposal = client.post("/api/assistant/solution", json=body).raise_for_status().json()
        response = client.post(
            f"/api/exams/{body['examId']}/edits/{proposal['confirmationId']}/confirm",
            json={"explanation": "Cộng hai số.", "solutionSteps": ["Tính $x", "Kết luận."]},
        )
        assert response.json()["code"] == "invalid_math"
        assert client.app.state.store.get("state")["value"] == original


def test_pending_solution_and_receipt_survive_more_than_fifty_new_proposals(tmp_path):
    async def call(_purpose, _payload):
        return {
            "content": json.dumps(
                {"explanation": "Cộng hai số.", "solutionSteps": ["Tính tổng.", "Kết luận bằng 5."]}
            )
        }

    client, body, _ = setup_client(tmp_path, call)
    with client:

        def propose():
            response = client.post("/api/assistant/solution", json=body)
            assert response.status_code == 200, response.text
            return response.json()["confirmationId"]

        first = propose()
        for _ in range(52):
            propose()
        url = f"/api/exams/{body['examId']}/edits/{first}/confirm"
        saved = client.post(url)
        assert saved.status_code == 200, saved.text
        body.update(baseRevision=2, questionVersion=2)
        for _ in range(52):
            propose()
        assert client.post(url).json() == saved.json()


def test_proposal_cleanup_only_removes_expired_receipts(tmp_path):
    from mach_backend.poc_scoped_patch import prune_scoped_receipts
    from mach_backend.workspace_store import WorkspaceStore

    store = WorkspaceStore(tmp_path)
    for key, value in [
        ("pending", {"updates": {"q": {}}}),
        ("old", {"receipt": {"revision": 1}}),
        ("recent", {"receipt": {"revision": 2}}),
    ]:
        store.put("scoped-patch:" + key, value)
    with store.connect() as db:
        db.execute(
            "UPDATE kv SET updated=0 WHERE key IN ('scoped-patch:pending','scoped-patch:old')"
        )
        prune_scoped_receipts(db)
    assert store.get("scoped-patch:pending")["value"] is not None
    assert store.get("scoped-patch:old")["value"] is None
    assert store.get("scoped-patch:recent")["value"]["receipt"]["revision"] == 2
