"""Kiểm thử BE14: Studio học liệu (đề cương, thẻ hỏi–đáp, trắc nghiệm nháp), bền vững & 0 rò HS."""

from __future__ import annotations

import io
import json
import zipfile
from copy import deepcopy
from pathlib import Path
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from mach_backend.ai_contract import AIError
from mach_backend.deepseek_model import DeepSeekModel
from mach_backend.exam_rooms import _scrub_student_exam
from mach_backend.exam_spec_export import redact_exam_for_student
from mach_backend.latex_export import export_exam_latex
from mach_backend.local_documents import chrome_path, exam_html
from mach_backend.local_workspace import create_app
from mach_backend.share_snapshot import snapshot
from mach_backend.studio_artifacts import _build_draft_quiz_local, _validate_generated_payload
from mach_backend.team_workspace import create_team_app
from mach_backend.word_export import export_docx


def test_quiz_options_stay_distinct_when_source_matches_template():
    fact = {
        "text": "Nội dung này không được đề cập trong 'Tài liệu'.",
        "sourceName": "Tài liệu",
        "page": 1,
        "sourceVersion": 1,
        "sourceId": "s1",
        "heading": "Bài học",
    }
    quiz = _build_draft_quiz_local([fact], count=1)
    q = _validate_generated_payload("draft_quiz", quiz)["questions"][0]
    assert len(set(q["options"])) == 4
    assert q["options"][q["answer"]] == fact["text"]


def test_quiz_with_invalid_ai_answer_is_rejected():
    for options, answer in [(["1", "2"], 2), (["1", "2"], True), (["A", " A "], 0)]:
        with pytest.raises(AIError) as captured:
            _validate_generated_payload(
                "draft_quiz",
                {"questions": [{"stem": "Tính 1+1", "options": options, "answer": answer}]},
            )
        assert captured.value.code == "generation_failed"


def test_quiz_allows_distinct_chemical_symbols():
    question = {"stem": "Chọn kí hiệu của coban.", "options": ["Co", "CO"], "answer": 0}
    result = _validate_generated_payload("draft_quiz", {"questions": [question]})
    assert result["questions"][0]["options"] == ["Co", "CO"]


ORIGIN = {"Origin": "http://testserver"}


def _seed_exam_with_sources(client: TestClient) -> tuple[str, dict[str, Any], list[dict[str, Any]]]:
    exam_id = str(uuid4())
    sources = [
        {
            "id": "src-dien-phan",
            "name": "SGK Hóa 12 — Điện phân",
            "version": 2,
            "kind": "teacher_upload",
            "origin": "teacher_upload",
            "pages": [
                {
                    "number": 1,
                    "title": "Nguyên tắc điện phân",
                    "text": (
                        "Điện phân là quá trình oxi hóa - khử xảy ra trên bề mặt các điện cực "
                        "dưới tác dụng của dòng điện một chiều đi qua dung dịch hoặc chất điện li "
                        "nóng chảy. Tại catot luôn xảy ra quá trình khử cation có tính oxi hóa "
                        "mạnh hơn trước. Tại anot luôn xảy ra quá trình oxi hóa anion có tính "
                        "khử mạnh hơn trước."
                    ),
                }
            ],
        },
        {
            "id": "src-pin-galvani",
            "name": "Tài liệu ôn tập — Pin Galvani",
            "version": 3,
            "kind": "teacher_upload",
            "origin": "teacher_upload",
            "pages": [
                {
                    "number": 2,
                    "title": "Sức điện động chuẩn",
                    "text": (
                        "Pin Galvani chuyển hóa trực tiếp hóa năng thành điện năng nhờ phản ứng "
                        "oxi hóa - khử tự diễn biến. "
                        "Sức điện động chuẩn của pin bằng thế điện cực chuẩn catot trừ anot."
                    ),
                }
            ],
        },
    ]
    exam = {
        "id": exam_id,
        "revision": 1,
        "title": "Đề Hóa học 12 — Điện hóa học",
        "subject": "Hóa học",
        "grade": "12",
        "minutes": 45,
        "docs": sources,
        "questions": [
            {
                "id": str(uuid4()),
                "v": 1,
                "type": "mcq",
                "level": 0,
                "points": 1.0,
                "stem": "Tại catot trong bình điện phân xảy ra quá trình nào?",
                "options": ["Quá trình khử", "Quá trình oxi hóa", "Trung hòa", "Nhiệt phân"],
                "answer": 0,
                "answerKnown": True,
                "explanation": "Tại catot xảy ra sự khử.",
            }
        ],
    }
    client.put(
        "/api/kv",
        headers={"If-Match": "0"},
        json={"key": "state", "value": {"exams": [exam], "prefs": [], "current": exam_id}},
    ).raise_for_status()
    return exam_id, exam, sources


def test_studio_catalog_lesson_number_is_not_a_book_page(tmp_path: Path):
    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        exam_id, exam, docs = _seed_exam_with_sources(client)
        catalog = docs[0]
        catalog.update(catalog=True, sourceOrigin="lesson_catalog")
        catalog["pages"][0]["number"] = 12
        client.put(
            "/api/kv",
            headers={"If-Match": "1"},
            json={"key": "state", "value": {"exams": [exam], "prefs": [], "current": exam_id}},
        ).raise_for_status()
        url = f"/api/exams/{exam_id}/studio"
        artifact = (
            client.post(url, json={"kind": "draft_quiz", "sourceIds": [catalog["id"]], "count": 1})
            .raise_for_status()
            .json()
        )
        question = artifact["questions"][0]
        assert question.get("page") is None and not question.get("quote")
        assert "trang 12" not in question["stem"] + question["explanation"]
        client.post(f"{url}/{artifact['id']}/apply-quiz", json={}).raise_for_status()
        applied = client.get("/api/kv?key=state").json()["value"]["exams"][0]["questions"][-1]
        assert applied["source"]["docId"] == catalog["id"] and applied["source"]["catalog"]
        assert not applied["source"].get("page") and not applied["sourceCitation"]["quote"]


def test_be14_create_all_three_kinds_persist_across_restart_and_delete(tmp_path: Path):
    """Cùng 1 bộ nguồn tạo đủ 3 loại -> khởi động lại app mở lại đúng sản phẩm & phiên bản nguồn."""
    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        exam_id, _, sources = _seed_exam_with_sources(client)
        selected_refs = [
            {"id": s["id"], "name": s["name"], "version": s["version"]} for s in sources
        ]

        # 1) Tạo đủ 3 loại từ cùng 1 bộ nguồn (fallback cục bộ bám nguồn khi không gọi AI)
        res_guide = client.post(
            f"/api/exams/{exam_id}/studio",
            json={
                "kind": "study_guide",
                "title": "Đề cương Điện hóa 12",
                "selectedSources": selected_refs,
            },
        )
        assert res_guide.status_code == 201, res_guide.text
        guide = res_guide.json()
        assert guide["kind"] == "study_guide"
        assert guide["title"] == "Đề cương Điện hóa 12"
        assert "Điện phân" in guide["content"] and "Pin Galvani" in guide["content"]
        assert guide["sources"] == [
            {"sourceId": "src-dien-phan", "name": "SGK Hóa 12 — Điện phân", "version": 2},
            {"sourceId": "src-pin-galvani", "name": "Tài liệu ôn tập — Pin Galvani", "version": 3},
        ]
        assert guide["createdAt"] > 0

        res_cards = client.post(
            f"/api/exams/{exam_id}/studio",
            json={
                "kind": "flashcards",
                "selectedSources": selected_refs,
                "count": 3,
            },
        )
        assert res_cards.status_code == 201, res_cards.text
        cards = res_cards.json()
        assert cards["kind"] == "flashcards"
        assert len(cards["items"]) == 3
        assert all(
            item["front"] and item["back"] and item["sourceVersion"] in {2, 3}
            for item in cards["items"]
        )

        res_quiz = client.post(
            f"/api/exams/{exam_id}/studio",
            json={
                "kind": "draft_quiz",
                "selectedSources": selected_refs,
                "count": 3,
            },
        )
        assert res_quiz.status_code == 201, res_quiz.text
        quiz = res_quiz.json()
        assert quiz["kind"] == "draft_quiz"
        assert len(quiz["questions"]) == 3
        assert all(
            len(q["options"]) == 4 and 0 <= q["answer"] < 4 and q["explanation"]
            for q in quiz["questions"]
        )

    # 2) Khởi động lại app mới hoàn toàn trên cùng thư mục dữ liệu -> mở lại nguyên vẹn 3 sản phẩm
    with TestClient(create_app(tmp_path), headers=ORIGIN) as reopened:
        listed = reopened.get(f"/api/exams/{exam_id}/studio")
        assert listed.status_code == 200, listed.text
        artifacts = listed.json()["artifacts"]
        assert [a["kind"] for a in artifacts] == ["study_guide", "flashcards", "draft_quiz"]
        assert [a["id"] for a in artifacts] == [guide["id"], cards["id"], quiz["id"]]
        for art in artifacts:
            assert art["sources"] == [
                {"sourceId": "src-dien-phan", "name": "SGK Hóa 12 — Điện phân", "version": 2},
                {
                    "sourceId": "src-pin-galvani",
                    "name": "Tài liệu ôn tập — Pin Galvani",
                    "version": 3,
                },
            ]

        # 3) Xóa 1 sản phẩm và xác nhận chỉ còn 2 sản phẩm; xóa lại lần nữa -> 404
        deleted = reopened.delete(f"/api/exams/{exam_id}/studio/{cards['id']}")
        assert deleted.status_code == 200
        assert deleted.json()["deletedId"] == cards["id"]
        delete_again = reopened.delete(f"/api/exams/{exam_id}/studio/{cards['id']}")
        assert delete_again.status_code == 404
        assert delete_again.json()["code"] == "artifact_not_found"
        after = reopened.get(f"/api/exams/{exam_id}/studio").json()["artifacts"]
        assert [a["kind"] for a in after] == ["study_guide", "draft_quiz"]


def test_be14_ai_channel_reuse_consent_guard_and_markdown_fenced_json(tmp_path: Path):
    """Lỗi 16.2 & 16.3: useAi=True bắt buộc sourceSendConsent=True và đọc sạch khối ```json```."""
    called_purposes: list[str] = []

    async def ok_ai(purpose: str, body: dict[str, Any]) -> dict[str, Any]:
        called_purposes.append(purpose)
        assert "messages" in body
        fact = json.loads(body["messages"][1]["content"])["facts"][0]
        anchor = json.dumps(
            {"sourceId": fact["sourceId"], "page": fact["page"], "quote": fact["text"]},
            ensure_ascii=False,
        )[1:-1]
        fenced_reply = (
            "Dưới đây là bộ thẻ hỏi–đáp bám sát nguồn:\n"
            "```json\n"
            '{"items": [{"front": "Tại catot trong bình điện phân xảy ra quá trình nào?", '
            + anchor
            + ", "
            '"back": "Quá trình khử cation (ví dụ $n = \\frac{1}{2}$ mol electron)."}]}\n'
            "```\n"
        )
        return {"content": fenced_reply}

    with TestClient(create_app(tmp_path, agent_call=ok_ai), headers=ORIGIN) as client:
        exam_id, _, sources = _seed_exam_with_sources(client)

        for kind in ("study_guide", "flashcards", "draft_quiz"):
            local = client.post(
                f"/api/exams/{exam_id}/studio",
                json={
                    "kind": kind,
                    "selectedSources": [{"id": sources[0]["id"]}],
                    "useAi": False,
                    "sourceSendConsent": False,
                },
            )
            assert local.status_code == 201, local.text
            assert local.json()["kind"] == kind
        assert called_purposes == []

        # 1) Thiếu sourceSendConsent (None) khi useAi=True -> 403 source_consent_required
        denied_missing = client.post(
            f"/api/exams/{exam_id}/studio",
            json={
                "kind": "flashcards",
                "selectedSources": [{"id": sources[0]["id"]}],
                "useAi": True,
            },
        )
        assert denied_missing.status_code == 403
        assert denied_missing.json()["code"] == "source_consent_required"
        assert called_purposes == []

        # 2) sourceSendConsent=False -> 403 source_consent_required
        denied_false = client.post(
            f"/api/exams/{exam_id}/studio",
            json={
                "kind": "flashcards",
                "selectedSources": [{"id": sources[0]["id"]}],
                "sourceSendConsent": False,
                "useAi": True,
            },
        )
        assert denied_false.status_code == 403
        assert denied_false.json()["code"] == "source_consent_required"
        assert called_purposes == []

        # 3) sourceSendConsent=True + phản hồi AI bọc ```json ... ``` -> 201 Created
        created = client.post(
            f"/api/exams/{exam_id}/studio",
            json={
                "kind": "flashcards",
                "selectedSources": [{"id": sources[0]["id"]}],
                "sourceSendConsent": True,
                "useAi": True,
            },
        )
        assert created.status_code == 201, created.text
        assert called_purposes == ["studio_artifact"]
        body = created.json()
        assert body["kind"] == "flashcards"
        assert len(body["items"]) == 1
        assert "khử cation" in body["items"][0]["back"]
        assert "\\frac{1}{2}" in body["items"][0]["back"]


def test_studio_reads_persisted_page_and_requires_exact_ai_quote(tmp_path: Path):
    seen: list[dict[str, Any]] = []
    quote_override = ""

    async def grounded_ai(_purpose: str, body: dict[str, Any]) -> dict[str, Any]:
        request = json.loads(body["messages"][1]["content"])
        seen.append(request)
        fact = next(f for f in request["facts"] if f["page"] == 2)
        return {
            "content": json.dumps(
                {
                    "questions": [
                        {
                            "stem": "Câu hỏi về nội dung trang hai?",
                            "options": ["Đúng theo tài liệu", "Sai theo tài liệu"],
                            "answer": 0,
                            "sourceId": fact["sourceId"],
                            "page": 2,
                            "quote": quote_override or fact["text"],
                        }
                    ]
                },
                ensure_ascii=False,
            )
        }

    with TestClient(create_app(tmp_path, agent_call=grounded_ai), headers=ORIGIN) as client:
        exam_id, exam, sources = _seed_exam_with_sources(client)
        exam["docs"][0]["pages"] = [
            {"number": 1, "text": "Second Edition David Foster Foreword by Karl Friston"},
            {
                "number": 2,
                "text": "Mạng nơ-ron học biểu diễn qua nhiều tầng xử lý dữ liệu đầu vào.",
            },
        ]
        client.put(
            "/api/kv",
            headers={"If-Match": "1"},
            json={"key": "state", "value": {"exams": [exam], "prefs": [], "current": exam_id}},
        ).raise_for_status()
        result = client.post(
            f"/api/exams/{exam_id}/studio",
            json={
                "kind": "draft_quiz",
                "useAi": True,
                "sourceSendConsent": True,
                "selectedSources": [
                    {
                        "id": sources[0]["id"],
                        "pages": [{"number": 1, "text": "Tài liệu giả do giao diện gửi lên."}],
                    }
                ],
            },
        )
        assert result.status_code == 201, result.text
        assert seen[0]["facts"][0]["page"] == 2
        assert all("Tài liệu giả" not in f["text"] for f in seen[0]["facts"])
        assert result.json()["questions"][0]["quote"] == seen[0]["facts"][0]["text"]
        assert result.json()["questions"][0]["sourceVersion"] == exam["docs"][0]["version"]
        quote_override = "Nội dung chỉ có trên trang khác."
        rejected = client.post(
            f"/api/exams/{exam_id}/studio",
            json={
                "kind": "draft_quiz",
                "useAi": True,
                "sourceSendConsent": True,
                "selectedSources": [{"id": sources[0]["id"]}],
            },
        )
        assert rejected.status_code == 422 and rejected.json()["code"] == "source_quote_unverified"
        exam["docs"][0]["version"] += 1
        client.put(
            "/api/kv",
            headers={"If-Match": "2"},
            json={"key": "state", "value": {"exams": [exam], "prefs": [], "current": exam_id}},
        ).raise_for_status()
        applied = client.post(
            f"/api/exams/{exam_id}/studio/{result.json()['id']}/apply-quiz", json={}
        )
        assert applied.status_code == 409 and applied.json()["code"] == "stale_snapshot"
        assert client.get("/api/kv?key=state").json()["value"]["exams"][0] == exam


def test_be14_create_app_wires_real_provider_when_agent_call_is_none(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    """Lỗi 16.1: create_app() thật (agent_call=None) gọi đúng provider khi useAi=True."""
    provider_calls: list[tuple[str, str]] = []

    async def fake_deepseek_call(
        self: DeepSeekModel, purpose: str, body: dict[str, Any]
    ) -> dict[str, Any]:
        provider_calls.append((purpose, self.model))
        assert "messages" in body
        return {
            "content": (
                "```json\n"
                '{"content": "# Đề cương từ DeepSeek thật\\n- Tại catot xảy ra sự khử.", '
                '"sections": [{"heading": "Điện phân", "bullets": ["Khử ở catot"]}]}\n'
                "```"
            )
        }

    monkeypatch.setattr(DeepSeekModel, "__call__", fake_deepseek_call)

    app = create_app(tmp_path)
    app.state.provider.provider_name = "deepseek"
    app.state.provider.deepseek_key = "sk-test-fake-only"
    app.state.provider.deepseek_model = "deepseek-chat"

    with TestClient(app, headers=ORIGIN) as client:
        exam_id, _, sources = _seed_exam_with_sources(client)
        res = client.post(
            f"/api/exams/{exam_id}/studio",
            json={
                "kind": "study_guide",
                "selectedSources": [{"id": sources[0]["id"]}],
                "sourceSendConsent": True,
                "useAi": True,
            },
        )
        assert res.status_code == 201, res.text
        assert provider_calls == [("studio_artifact", "deepseek-chat")]
        data = res.json()
        assert "Đề cương từ DeepSeek thật" in data["content"]


def test_be14_team_workspace_studio_protected_by_start_lock(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    """Lỗi 16.4: POST /api/exams/{exam_id}/studio trên team_workspace được bảo vệ bởi start_lock."""
    password = "mat-khau-test-studio-lock"
    monkeypatch.setenv("MACH_TEAM_ADMIN_PASSWORD", password)
    app = create_team_app(tmp_path)
    admin = app.state.accounts.administrator()
    assert admin is not None

    with TestClient(app, headers=ORIGIN) as client:
        login = client.post(
            "/api/account/login", json={"email": admin["email"], "password": password}
        )
        assert login.status_code == 200, login.text
        exam_id, _, sources = _seed_exam_with_sources(client)

        ws = app.state.workspaces[admin["id"]]
        original_ai_busy = ws.state.ai_busy
        # Giả lập đang có lượt AI chiếm khóa -> POST /studio bị chặn 409 job_limit bởi start_lock
        ws.state.ai_busy = lambda: True
        try:
            blocked = client.post(
                f"/api/exams/{exam_id}/studio",
                json={
                    "kind": "study_guide",
                    "selectedSources": [{"id": sources[0]["id"]}],
                },
            )
            assert blocked.status_code == 409, blocked.text
            assert blocked.json()["code"] == "job_limit"
        finally:
            ws.state.ai_busy = original_ai_busy

        allowed = client.post(
            f"/api/exams/{exam_id}/studio",
            json={
                "kind": "study_guide",
                "selectedSources": [{"id": sources[0]["id"]}],
            },
        )
        assert allowed.status_code == 201, allowed.text


def test_be14_failure_never_saves_empty_artifact(tmp_path: Path):
    """Tạo thất bại (AI lỗi, AI trả rỗng, hoặc nguồn rỗng) tuyệt đối KHÔNG lưu bản rỗng."""

    async def broken_ai(_purpose: str, _body: dict[str, Any]) -> dict[str, Any]:
        return {"content": json.dumps({"content": ""})}

    with TestClient(create_app(tmp_path, agent_call=broken_ai), headers=ORIGIN) as client:
        exam_id, _, sources = _seed_exam_with_sources(client)

        # 1) AI trả nội dung rỗng -> 502 và 0 bản lưu
        fail_empty_ai = client.post(
            f"/api/exams/{exam_id}/studio",
            json={
                "kind": "study_guide",
                "selectedSources": [{"id": sources[0]["id"]}],
                "sourceSendConsent": True,
                "useAi": True,
            },
        )
        assert fail_empty_ai.status_code == 502
        assert fail_empty_ai.json()["code"] == "generation_failed"

        # 2) Nguồn không có chữ -> 422 và 0 bản lưu
        fail_no_text = client.post(
            f"/api/exams/{exam_id}/studio",
            json={
                "kind": "flashcards",
                "selectedSources": [{"id": "src-rong", "name": "Rỗng", "content": "   "}],
            },
        )
        assert fail_no_text.status_code == 422
        assert fail_no_text.json()["code"] == "missing_source"

        # 3) Xác nhận bảng Studio hoàn toàn sạch (0 bản rỗng bị lưu)
        listed = client.get(f"/api/exams/{exam_id}/studio")
        assert listed.status_code == 200
        assert listed.json()["artifacts"] == []


def test_be14_zero_student_leak_across_studio_api_and_all_student_exports(tmp_path: Path):
    """Khóa kênh HS trên Studio API (403) và chặn rò đáp án draft_quiz trên mọi bản xuất HS."""
    canary_ans = "BE14CANARYSTUDIOANSWER7741"
    canary_expl = "BE14CANARYSTUDIOEXPL7742"
    canary_card = "BE14CANARYFLASHCARDBACK7743"

    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        exam_id, exam, sources = _seed_exam_with_sources(client)

        # 1) Chặn kênh học sinh trên cả GET, POST, DELETE Studio API
        assert client.get(f"/api/exams/{exam_id}/studio?teacher=false").status_code == 403
        assert client.get(f"/api/exams/{exam_id}/studio?audience=student").status_code == 403
        post_student = client.post(
            f"/api/exams/{exam_id}/studio",
            json={
                "kind": "draft_quiz",
                "selectedSources": [{"id": sources[0]["id"]}],
                "teacher": False,
                "audience": "student",
            },
        )
        assert post_student.status_code == 403
        assert post_student.json()["code"] == "teacher_only"
        assert (
            client.delete(f"/api/exams/{exam_id}/studio/any-id?audience=student").status_code == 403
        )

    # 2) Nếu dữ liệu đề có gắn kèm studio / studioArtifacts / draftQuiz -> mọi kênh HS đạt 0 rò rỉ
    exam_with_studio = deepcopy(exam)
    exam_with_studio["studioArtifacts"] = [
        {
            "id": "art-1",
            "kind": "draft_quiz",
            "questions": [
                {
                    "stem": "Câu nháp Studio",
                    "options": [canary_ans, "B", "C", "D"],
                    "answer": 0,
                    "explanation": canary_expl,
                }
            ],
        },
        {
            "id": "art-2",
            "kind": "flashcards",
            "items": [{"front": "Hỏi", "back": canary_card}],
        },
    ]
    exam_with_studio["studio"] = {"draft": canary_ans}
    exam_with_studio["draftQuiz"] = {"answer": canary_expl}

    canaries = (canary_ans, canary_expl, canary_card)

    redacted = redact_exam_for_student(exam_with_studio)
    scrubbed = deepcopy(exam_with_studio)
    _scrub_student_exam(scrubbed)
    student_snap = snapshot(exam_with_studio, False)
    student_html = exam_html(exam_with_studio, False, "http://testserver")
    student_tex = export_exam_latex(exam_with_studio, teacher=False)
    student_docx = export_docx(exam_with_studio, False, chrome_path())
    with zipfile.ZipFile(io.BytesIO(student_docx)) as zf:
        docx_xml = "\n".join(
            zf.read(name).decode("utf-8", errors="ignore")
            for name in zf.namelist()
            if name.endswith((".xml", ".rels"))
        )
    assert "word/document.xml" in zipfile.ZipFile(io.BytesIO(student_docx)).namelist()

    for label, blob in (
        ("redact_exam_for_student", json.dumps(redacted, ensure_ascii=False)),
        ("_scrub_student_exam", json.dumps(scrubbed, ensure_ascii=False)),
        ("share_snapshot(False)", json.dumps(student_snap, ensure_ascii=False)),
        ("exam_html(False)", student_html),
        ("export_exam_latex(False)", student_tex),
        ("export_docx(False) XML", docx_xml),
    ):
        for token in canaries:
            assert token not in blob, f"Rò dữ liệu Studio/draft_quiz tại kênh {label}: {token}"
