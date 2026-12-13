"""Kiểm thử FINAL01: chuẩn hóa lỗi, AI readiness, lọc trang, DOCX tách trang & cầu nối Studio."""

from __future__ import annotations

import asyncio
import base64
import io
import json
import time
import zipfile
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient

from mach_backend.ai_contract import AIError
from mach_backend.ai_readiness import OFFLINE_MODE_INFO, compute_ai_readiness
from mach_backend.errors import format_pydantic_errors_vi, sanitize_teacher_error_message
from mach_backend.local_documents import (
    _sanitize_exam_for_student,
    chrome_path,
    exam_html,
    export_file,
    extract_text,
    parse_page_range,
)
from mach_backend.local_workspace import create_app
from mach_backend.poc_matrix import LocalModel
from mach_backend.rich_patch import project, text_to_rich_doc
from mach_backend.team_workspace import create_team_app
from mach_backend.word_export import export_docx

ORIGIN = {"Origin": "http://testserver"}


def _build_docx_data_url(document_xml_body: str) -> str:
    rels_mime = "application/vnd.openxmlformats-package.relationships+xml"
    doc_mime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"
    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        f'<Default Extension="rels" ContentType="{rels_mime}"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        f'<Override PartName="/word/document.xml" ContentType="{doc_mime}"/>'
        "</Types>"
    )
    rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
        'Target="word/document.xml"/>'
        "</Relationships>"
    )
    document_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        f"<w:body>{document_xml_body}</w:body>"
        "</w:document>"
    )
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as archive:
        archive.writestr("[Content_Types].xml", content_types)
        archive.writestr("_rels/.rels", rels)
        archive.writestr("word/document.xml", document_xml)
    return "data:application/octet-stream;base64," + base64.b64encode(buf.getvalue()).decode()


def _seed_exam(client: TestClient, exam: dict[str, Any]) -> None:
    client.put(
        "/api/kv",
        headers={"If-Match": "0"},
        json={"key": "state", "value": {"exams": [exam], "prefs": [], "current": exam["id"]}},
    ).raise_for_status()


def test_errors_sanitize_and_pydantic_vi_preserves_codes(tmp_path: Path):
    raw_ollama_err = (
        "Không kết nối được Ollama: [WinError 10061] "
        "All connection attempts failed; Connection refused"
    )
    conn_msg = sanitize_teacher_error_message("provider_unavailable", raw_ollama_err)
    assert "WinError" not in conn_msg
    assert "All connection attempts" not in conn_msg
    assert "Connection refused" not in conn_msg
    assert "Ollama" in conn_msg and "Kết nối AI" in conn_msg

    schema_msg = sanitize_teacher_error_message(
        "invalid_response", "AGY CLI trả về cấu trúc JSON không khớp schema."
    )
    assert "JSON không khớp schema" not in schema_msg
    assert "Trợ lý AI" in schema_msg

    http_msg = sanitize_teacher_error_message(
        "provider_unavailable", "Ollama tạm gián đoạn (HTTP 502)."
    )
    assert "HTTP 502" not in http_msg

    # Thông điệp tiếng Việt đã chuẩn từ BE01..BE14 phải giữ nguyên 100%.
    clean_vi = "Cần chọn ít nhất một nguồn có nội dung chữ hợp lệ để tạo học liệu Studio."
    assert sanitize_teacher_error_message("missing_source", clean_vi) == clean_vi

    py_msg = format_pydantic_errors_vi(
        [
            {"type": "missing", "loc": ("body", "kind"), "msg": "Field required"},
            {
                "type": "string_too_short",
                "loc": ("body", "title"),
                "msg": "String should have at least 3 characters",
                "ctx": {"min_length": 3},
            },
            {
                "type": "int_parsing",
                "loc": ("body", "count"),
                "msg": "Input should be a valid integer",
            },
        ]
    )
    for tech in ("Field required", "Input should be", "String should have at least"):
        assert tech not in py_msg
    assert "Thiếu thông tin bắt buộc" in py_msg

    async def failing_ai(_purpose: str, _body: dict[str, Any]) -> dict[str, Any]:
        raise AIError(
            "provider_unavailable",
            "All connection attempts failed ([WinError 10061] Connection refused)",
            http_status=503,
        )

    with TestClient(create_app(tmp_path, agent_call=failing_ai), headers=ORIGIN) as client:
        # /api/kv giữ nguyên định dạng 422 cũ {"detail": [...]}
        kv_bad = client.put("/api/kv", json={"key": "state"})
        assert kv_bad.status_code == 422
        assert "detail" in kv_bad.json() and "code" not in kv_bad.json()

        # Các tuyến API khác trả {"code": "validation_error", "error": <tiếng Việt>, "detail": ...}
        exam_id = str(uuid4())
        studio_bad = client.post(f"/api/exams/{exam_id}/studio", json={"count": 0})
        assert studio_bad.status_code == 422
        body = studio_bad.json()
        assert body["code"] == "validation_error"
        assert isinstance(body["detail"], list)
        assert "Field required" not in body["error"]
        assert "Input should be" not in body["error"]

        # AIError giữ nguyên http_status & code nhưng làm sạch thông điệp lỗi kỹ thuật
        _seed_exam(
            client,
            {
                "id": exam_id,
                "revision": 1,
                "title": "Đề thử",
                "docs": [
                    {
                        "id": "d1",
                        "name": "Nguồn 1",
                        "version": 1,
                        "kind": "teacher_upload",
                        "origin": "teacher_upload",
                        "pages": [{"number": 1, "text": "Nội dung học liệu hợp lệ dài hơn."}],
                    }
                ],
                "questions": [],
            },
        )
        ai_fail = client.post(
            f"/api/exams/{exam_id}/studio",
            json={
                "kind": "study_guide",
                "selectedSources": [{"id": "d1"}],
                "useAi": True,
                "sourceSendConsent": True,
            },
        )
        assert ai_fail.status_code == 503
        ai_body = ai_fail.json()
        assert ai_body["code"] == "provider_unavailable"
        assert "WinError" not in ai_body["error"]
        assert "All connection attempts" not in ai_body["error"]
        assert "Connection refused" not in ai_body["error"]


@pytest.mark.parametrize("purpose", ["chat", "generate", "studio_artifact"])
def test_poc_matrix_fast_loopback_timeout_for_chat_and_generate(purpose: str):
    def respond(request: httpx.Request) -> httpx.Response:
        timeout = request.extensions["timeout"]
        assert timeout["connect"] == 0.8
        raise httpx.ConnectError(
            "[WinError 10061] No connection could be made; Connection refused",
            request=request,
        )

    async def run() -> None:
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            budget = SimpleNamespace(spend=lambda: None, remaining=lambda: 20)
            model = LocalModel(
                client,
                "qwen2.5:3b",
                base_url="http://127.0.0.1:11434",
                budget=budget,
            )
            with pytest.raises(AIError) as caught:
                await model(purpose, {"messages": [{"role": "user", "content": "hi"}]})
            assert caught.value.code == "provider_unavailable"
            msg = str(caught.value)
            assert "WinError" not in msg
            assert "Kết nối AI" in msg

            with pytest.raises(AIError) as vision_caught:
                await model.vision_ocr(["ZmFrZQ=="], "Đọc trang")
            assert vision_caught.value.code == "provider_unavailable"
            assert "WinError" not in str(vision_caught.value)

    asyncio.run(run())


def test_ai_readiness_offline_and_clean_vs_configured_channels(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setattr("mach_backend.ai_readiness._is_ollama_tcp_reachable", lambda **_: False)
    app = create_app(tmp_path)

    with TestClient(app, headers=ORIGIN) as client:
        status_res = client.get("/api/status")
        assert status_res.status_code == 200
        assert status_res.json()["aiReadiness"] is True

        t0 = time.perf_counter()
        res = client.get("/api/ai/readiness")
        elapsed = time.perf_counter() - t0
        assert res.status_code == 200
        assert elapsed < 1.0
        data = res.json()
        assert data["offlineMode"] == OFFLINE_MODE_INFO
        assert data["offlineMode"]["ready"] is True
        assert data["aiMode"]["ready"] is False
        assert data["aiMode"]["status"] == "needs_setup"
        assert data["aiMode"]["activeChannel"] == "none"
        assert data["managedAi"] is False
        assert "Thiết lập kết nối AI" in data["aiMode"]["actionHint"]

        # Bật Gemini Free -> ready=True ngay lập tức
        app.state.provider.gemini_key = "AIzaTestFakeOnlyKey123456"
        app.state.provider.gemini_free_tier = True
        ready_res = client.get("/api/ai/readiness").json()
        assert ready_res["aiMode"]["ready"] is True
        assert ready_res["aiMode"]["status"] == "ready"
        assert ready_res["aiMode"]["activeChannel"] == "gemini"

        # Kiểm tra busy
        busy_payload = compute_ai_readiness(app.state.provider, ai_busy=True)
        assert busy_payload["aiMode"]["ready"] is False
        assert busy_payload["aiMode"]["status"] == "busy"

    # Phân biệt chế độ nhóm (managedAi + teamMode) với PC cá nhân
    monkeypatch.setenv("MACH_TEAM_ADMIN_PASSWORD", "mat-khau-readiness-test")
    team_app = create_team_app(tmp_path / "team")
    admin = team_app.state.accounts.administrator()
    assert admin is not None
    with TestClient(team_app, headers=ORIGIN) as tclient:
        tclient.post(
            "/api/account/login",
            json={"email": admin["email"], "password": "mat-khau-readiness-test"},
        ).raise_for_status()
        team_ready = tclient.get("/api/ai/readiness").json()
        assert team_ready["teamMode"] is True
        assert team_ready["managedAi"] is True
        assert team_ready["aiMode"]["status"] == "needs_setup"
        assert "Quản trị viên" in team_ready["aiMode"]["actionHint"]

    member_hint = compute_ai_readiness(
        app.state.provider.__class__(
            app.state.store,
            "qwen2.5:3b",
            tmp_path / "logs",
            job_status=lambda _j: {},
        ),
        team_mode=True,
        managed_ai=True,
        is_admin=False,
    )
    assert member_hint["aiMode"]["status"] == "needs_setup"
    assert "quản trị viên" in member_hint["aiMode"]["actionHint"].casefold()


def test_parse_page_range_and_docx_page_splitting():
    assert parse_page_range("tr. 12–18") == [12, 13, 14, 15, 16, 17, 18]
    assert parse_page_range("2-4, 7") == [2, 3, 4, 7]
    assert parse_page_range("tr. 12–18", max_page=15) == [12, 13, 14, 15]
    assert parse_page_range(5) == [5]
    assert parse_page_range([4, 2, 3, 2]) == [2, 3, 4]
    assert parse_page_range(True) == []
    assert parse_page_range("") == []

    # DOCX có w:br[@w:type="page"] và w:lastRenderedPageBreak -> tách 3 trang
    multi_xml = (
        "<w:p><w:r><w:t>Nội dung trang một</w:t></w:r></w:p>"
        '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'
        "<w:p><w:r><w:t>Nội dung trang hai</w:t></w:r></w:p>"
        "<w:p><w:r><w:lastRenderedPageBreak/><w:t>Nội dung trang ba</w:t></w:r></w:p>"
    )
    multi = extract_text("multi.docx", _build_docx_data_url(multi_xml))
    assert [(p["number"], p["text"]) for p in multi["pages"]] == [
        (1, "Nội dung trang một"),
        (2, "Nội dung trang hai"),
        (3, "Nội dung trang ba"),
    ]

    # DOCX không có ngắt trang -> giữ đúng 1 trang như cũ
    single_xml = (
        "<w:p><w:r><w:t>Đoạn một</w:t></w:r></w:p><w:p><w:r><w:t>Đoạn hai</w:t></w:r></w:p>"
    )
    single = extract_text("single.docx", _build_docx_data_url(single_xml))
    assert len(single["pages"]) == 1
    assert single["pages"][0]["number"] == 1
    assert "Đoạn một" in single["pages"][0]["text"] and "Đoạn hai" in single["pages"][0]["text"]


def test_page_lock_in_studio_and_notebook_chat(tmp_path: Path):
    captured_chat_contexts: list[list[dict[str, Any]]] = []

    async def chat_spy(_purpose: str, body: dict[str, Any]) -> dict[str, Any]:
        payload = json.loads(body["messages"][1]["content"])
        frags = [
            c
            for c in payload.get("context", [])
            if isinstance(c, dict) and c.get("kind") == "source-fragment"
        ]
        captured_chat_contexts.append(frags)
        if not frags:
            return {"content": json.dumps({"message": "Chưa có bằng chứng trong trang đã chọn."})}
        return {"content": json.dumps({"message": "Theo trang đã chọn [1], dữ kiện đúng."})}

    exam_id = str(uuid4())
    doc_id = "doc-sinh-11"
    exam = {
        "id": exam_id,
        "revision": 1,
        "title": "Đề Sinh 11",
        "docs": [
            {
                "id": doc_id,
                "name": "Chuyên đề Sinh 11",
                "version": 1,
                "kind": "teacher_upload",
                "origin": "teacher_upload",
                "pages": [
                    {
                        "number": 1,
                        "title": "Quang hợp",
                        "text": "Quang hợp ở lục lạp tạo ra tinh bột và giải phóng khí O2.",
                    },
                    {
                        "number": 2,
                        "title": "Điện phân",
                        "text": "Điện phân dung dịch muối ăn thu được khí clo ở cực dương anot.",
                    },
                    {
                        "number": 3,
                        "title": "Chu trình Krebs",
                        "text": "Chu trình Krebs diễn ra trong chất nền ti thể tạo NADH và FADH2.",
                    },
                ],
            }
        ],
        "assistantSourcePages": {doc_id: [2]},
        "questions": [],
    }

    with TestClient(create_app(tmp_path, agent_call=chat_spy), headers=ORIGIN) as client:
        _seed_exam(client, exam)

        # 1) Studio tự tôn trọng exam["assistantSourcePages"] == {doc_id: [2]}
        r_studio = client.post(
            f"/api/exams/{exam_id}/studio",
            json={
                "kind": "study_guide",
                "selectedSources": [{"id": doc_id}],
            },
        )
        assert r_studio.status_code == 201, r_studio.text
        content = r_studio.json()["content"]
        assert "Điện phân" in content
        assert "Quang hợp" not in content
        assert "Krebs" not in content

        # 2) Studio dùng pageRange="tr. 3-3" ghi đè chọn đúng trang 3
        r_cards = client.post(
            f"/api/exams/{exam_id}/studio",
            json={
                "kind": "flashcards",
                "selectedSources": [{"id": doc_id, "pageRange": "tr. 3-3"}],
                "count": 2,
            },
        )
        assert r_cards.status_code == 201, r_cards.text
        card_item = r_cards.json()["items"][0]
        assert card_item["page"] == 3
        assert "Krebs" in card_item["back"] or "Krebs" in card_item["front"]

        # 3) Chat tôn trọng assistantSourcePages ([2]) -> hỏi trang 2 trích trang 2
        chat_ok = client.post(
            "/api/assistant/chat",
            json={
                "examId": exam_id,
                "text": "Điện phân dung dịch muối ăn thu được khí clo ở đâu?",
                "consent": True,
                "sourceSendConsent": True,
                "selectedSources": [{"id": doc_id}],
            },
        )
        assert chat_ok.status_code == 200, chat_ok.text
        c_ok = chat_ok.json()
        assert c_ok["missingEvidence"] is False
        assert [c["page"] for c in c_ok["citations"]] == [2]

        # 4) Chat hỏi nội dung trang 1 (bị khóa ngoài [2]) -> missingEvidence=True, không rò trang 1
        chat_blocked = client.post(
            "/api/assistant/chat",
            json={
                "examId": exam_id,
                "text": "Quang hợp ở lục lạp tạo ra tinh bột như thế nào?",
                "consent": True,
                "sourceSendConsent": True,
                "selectedSources": [{"id": doc_id}],
            },
        )
        assert chat_blocked.status_code == 200, chat_blocked.text
        c_blk = chat_blocked.json()
        assert c_blk["missingEvidence"] is True
        assert c_blk["citations"] == []
        assert captured_chat_contexts[-1] == []


def test_text_to_rich_doc_invariant_and_apply_quiz_bridge_and_docx_export(tmp_path: Path):
    samples = [
        "",
        "Câu đơn thuần không công thức.",
        "Dòng một\n\nDòng ba có $\\frac{1}{2}$ và $$x^2 + 1 = 0$$.",
        "Giá vé là \\$10 và nghiệm là $x = 2$.",
    ]
    for sample in samples:
        doc = text_to_rich_doc(sample)
        assert project(doc, []) == sample
        for para in doc["content"]:
            for node in para["content"]:
                if node["type"] == "text":
                    assert node["text"] != ""
                elif node["type"] == "mathInline":
                    assert node["attrs"]["id"]
                    assert node["attrs"]["latex"]

    exam_id = str(uuid4())
    existing_q_id = str(uuid4())
    existing_q = {
        "id": existing_q_id,
        "v": 1,
        "type": "mcq",
        "level": 0,
        "points": 0.5,
        "stem": "Câu gốc đã có sẵn trong đề.",
        "options": ["Đúng", "Sai", "Khác", "Bỏ"],
        "answer": 0,
        "answerKnown": True,
        "explanation": "Giải thích câu gốc.",
    }
    page_text = (
        "Hàm số bậc hai $y = x^2 - 2x + 1$ đạt giá trị nhỏ nhất tại $x = 1$. "
        "CO là cacbon monoxit; Co là coban."
    )
    exam = {
        "id": exam_id,
        "revision": 1,
        "title": "Đề Toán 10 — Cầu nối Studio",
        "subject": "Toán",
        "grade": "10",
        "minutes": 45,
        "docs": [
            {
                "id": "src-toan-1",
                "name": "SGK Toán 10",
                "version": 2,
                "kind": "teacher_upload",
                "origin": "teacher_upload",
                "pages": [{"number": 4, "title": "Hàm số bậc hai", "text": page_text}],
            }
        ],
        "questions": [existing_q],
    }

    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        _seed_exam(client, exam)

    async def quiz_ai(_purpose: str, _body: dict[str, Any]) -> dict[str, Any]:
        return {
            "content": json.dumps(
                {
                    "questions": [
                        {
                            "type": "mcq",
                            "stem": "Giá trị nhỏ nhất của $y = x^2 - 2x + 1$ đạt tại đâu?",
                            "options": ["$x = 1$", "$x = 0$", "$x = -1$", "$x = 2$"],
                            "answer": 0,
                            "explanation": (
                                "Vì $y = (x - 1)^2 \\ge 0$ nên đạt cực tiểu tại $x = 1$."
                            ),
                            "sourceId": "src-toan-1",
                            "sourceVersion": 2,
                            "page": 4,
                            "topic": "Hàm số bậc hai",
                            "quote": (
                                "Hàm số bậc hai $y = x^2 - 2x + 1$ "
                                "đạt giá trị nhỏ nhất tại $x = 1$."
                            ),
                        },
                        {
                            "type": "mcq",
                            "stem": "Kí hiệu hóa học của khí cacbon monoxit là gì?",
                            "options": ["CO", "Co", "CO2", "C"],
                            "answer": 0,
                            "explanation": "CO là cacbon monoxit; Co là coban.",
                            "sourceId": "src-toan-1",
                            "sourceVersion": 2,
                            "page": 4,
                            "quote": "CO là cacbon monoxit; Co là coban.",
                        },
                    ]
                },
                ensure_ascii=False,
            )
        }

    with TestClient(create_app(tmp_path, agent_call=quiz_ai), headers=ORIGIN) as client:
        r_quiz = client.post(
            f"/api/exams/{exam_id}/studio",
            json={
                "kind": "draft_quiz",
                "selectedSources": [{"id": "src-toan-1"}],
                "useAi": True,
                "sourceSendConsent": True,
            },
        )
        assert r_quiz.status_code == 201, r_quiz.text
        quiz_id = r_quiz.json()["id"]

        # 1) Chặn kênh học sinh 403 teacher_only
        r_student = client.post(
            f"/api/exams/{exam_id}/studio/{quiz_id}/apply-quiz",
            json={"teacher": False, "audience": "student"},
        )
        assert r_student.status_code == 403
        assert r_student.json()["code"] == "teacher_only"

        # 2) Sai expectedRevision -> 409 stale_snapshot
        r_stale = client.post(
            f"/api/exams/{exam_id}/studio/{quiz_id}/apply-quiz",
            json={"expectedRevision": 99},
        )
        assert r_stale.status_code == 409
        assert r_stale.json()["code"] == "stale_snapshot"

        # 3) Đưa 2 câu từ draft_quiz vào đề (nối cuối, không ghi đè câu gốc, rev 1 -> 2)
        r_apply = client.post(
            f"/api/exams/{exam_id}/studio/{quiz_id}/apply-quiz",
            json={
                "selectedIndices": [0, 1],
                "expectedRevision": 1,
                "pointsPerQuestion": 0.25,
                "defaultLevel": 1,
            },
        )
        assert r_apply.status_code == 200, r_apply.text
        applied = r_apply.json()
        assert applied["revision"] == 2
        assert applied["addedCount"] == 2
        assert applied["totalQuestions"] == 3

        saved_exam = applied["exam"]
        assert saved_exam["questions"][0]["id"] == existing_q_id
        assert len(saved_exam["undo"]) == 1 and saved_exam["redo"] == []
        assert len(saved_exam["history"]) == 1

        q1 = saved_exam["questions"][1]
        assert q1["type"] == "mcq" and q1["v"] == 1 and q1["points"] == 0.25 and q1["level"] == 1
        assert q1["answerKnown"] is True
        assert project(q1["richDoc"], []) == q1["stem"]
        assert [project(d, []) for d in q1["optionDocs"]] == q1["options"]
        assert project(q1["explanationDoc"], []) == q1["explanation"]
        assert q1["source"]["docId"] == "src-toan-1" and q1["source"]["page"] == 4
        assert (
            q1["sourceCitation"]["page"] == 4
            and q1["sourceCitation"]["section"] == "Hàm số bậc hai"
        )

        # 4) Hỗ trợ flashcards -> câu hỏi ngắn (short)
        r_fc = client.post(
            f"/api/exams/{exam_id}/studio",
            json={"kind": "flashcards", "selectedSources": [{"id": "src-toan-1"}], "count": 1},
        )
        assert r_fc.status_code == 201, r_fc.text
        fc_id = r_fc.json()["id"]
        r_apply_fc = client.post(
            f"/api/exams/{exam_id}/studio/{fc_id}/apply-quiz",
            json={"expectedRevision": 2, "pointsPerQuestion": 0.5, "defaultLevel": 2},
        )
        assert r_apply_fc.status_code == 200, r_apply_fc.text
        fc_exam = r_apply_fc.json()["exam"]
        assert fc_exam["revision"] == 3 and len(fc_exam["questions"]) == 4
        short_q = fc_exam["questions"][3]
        assert short_q["type"] == "short"
        assert short_q["answerText"] and short_q["explanation"] == short_q["answerText"]
        assert project(short_q["richDoc"], []) == short_q["stem"]
        assert project(short_q["explanationDoc"], []) == short_q["explanation"]

        # 5) Xuất .docx thật cả bản GV và bản HS -> KHÔNG lỗi stale_document và 0 rò bản HS
        out_dir = tmp_path / "exports"
        out_dir.mkdir()
        docx_teacher = export_file(
            {"type": "exam", "exam": fc_exam, "format": "docx", "teacher": True},
            out_dir,
            "http://testserver",
        )
        teacher_bytes = (out_dir / docx_teacher["filename"]).read_bytes()
        with zipfile.ZipFile(io.BytesIO(teacher_bytes)) as tzip:
            t_doc_xml = tzip.read("word/document.xml").decode("utf-8")
            assert "m:oMath" in t_doc_xml
            assert "CO là cacbon monoxit" in t_doc_xml

        docx_student = export_docx(fc_exam, False, chrome_path())
        with zipfile.ZipFile(io.BytesIO(docx_student)) as szip:
            s_doc_xml = szip.read("word/document.xml").decode("utf-8")
            assert "CO là cacbon monoxit" not in s_doc_xml
            assert short_q["answerText"] not in s_doc_xml

        student_html = exam_html(fc_exam, False, "http://testserver")
        assert "CO là cacbon monoxit" not in student_html
        assert short_q["answerText"] not in student_html
        sanitized_student = _sanitize_exam_for_student(fc_exam)
        assert all(
            "sourceCitation" not in q and "answerText" not in q
            for q in sanitized_student["questions"]
        )

        # 6) Từ chối 422 khi câu MCQ trùng số theo BE10 ("0,5" vs "50%") hoặc phương án rỗng
        with client.app.state.store.connect() as db:
            bad_dup_id = str(uuid4())
            bad_empty_id = str(uuid4())
            bad_payload = json.dumps(
                {
                    "questions": [
                        {
                            "stem": "Chọn 0,5",
                            "options": ["0,5", "50%", "1", "2"],
                            "answer": 0,
                        }
                    ]
                }
            )
            empty_payload = json.dumps(
                {
                    "questions": [
                        {
                            "stem": "Câu thiếu phương án",
                            "options": ["A", "   ", "C", "D"],
                            "answer": 0,
                        }
                    ]
                }
            )
            now = time.time()
            insert_sql = (
                "INSERT INTO studio_artifacts "
                "(id, owner_id, exam_id, kind, title, payload_json, sources_json, "
                "created_at, updated_at) VALUES (?, 'local', ?, 'draft_quiz', ?, ?, '[]', ?, ?)"
            )
            db.execute(insert_sql, (bad_dup_id, exam_id, "Trùng BE10", bad_payload, now, now))
            db.execute(insert_sql, (bad_empty_id, exam_id, "Thiếu PA", empty_payload, now, now))

        dup_res = client.post(f"/api/exams/{exam_id}/studio/{bad_dup_id}/apply-quiz", json={})
        assert dup_res.status_code == 422
        assert dup_res.json()["code"] == "duplicate_options"

        empty_res = client.post(f"/api/exams/{exam_id}/studio/{bad_empty_id}/apply-quiz", json={})
        assert empty_res.status_code == 422
        assert empty_res.json()["code"] == "invalid_options"
