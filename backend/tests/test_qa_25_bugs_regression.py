"""Hồi quy QA cho tài nguyên web, ma trận, thống kê, tách câu, nhập và xuất."""

import asyncio
import io
import json
import mimetypes
import re
import socket
import sqlite3
import time
import zipfile
from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4
from xml.etree import ElementTree as ET

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image
from test_exam_rooms import _build_test_harness, _student_headers, _teacher_headers
from test_team_workspace import signed_client
from test_team_workspace import team as team
from test_tnmaker_export import _decode_qr_png_and_verify_ecc
from test_workspace_backup import backup_fixture

from mach_backend import web_sources
from mach_backend.ai_questions import points_p100
from mach_backend.auto_create import register_auto_create_routes
from mach_backend.exam_rooms import (
    _build_student_delivery,
    _parse_short_decimal,
    grade_question_response,
)
from mach_backend.local_workspace import create_app
from mach_backend.matrix_import import matrix_slots
from mach_backend.omr_sheet import SHORT_MAX_COLUMNS
from mach_backend.team_workspace import create_team_app
from mach_backend.tnmaker_export import encode_qr_png

ORIGIN = {"Origin": "http://testserver"}
PUBLIC_IP = "93.184.216.34"


@pytest.fixture
def local_client(tmp_path):
    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        yield client


@pytest.fixture
def mock_web(monkeypatch):
    def install(handler, records=None):
        async def resolve(_loop, host, port, **_kwargs):
            addresses = (records or {}).get(host, [PUBLIC_IP])
            return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (ip, port)) for ip in addresses]

        monkeypatch.setattr(asyncio.BaseEventLoop, "getaddrinfo", resolve)
        monkeypatch.setattr(
            web_sources,
            "_web_client",
            lambda: httpx.AsyncClient(transport=httpx.MockTransport(handler), trust_env=False),
        )

    return install


def test_es_modules_keep_mime_with_windows_plain_text_guess(tmp_path, local_client, monkeypatch):
    monkeypatch.setattr(mimetypes, "guess_type", lambda *_args, **_kwargs: ("text/plain", None))
    with TestClient(create_team_app(tmp_path / "team")) as guest:
        for path in ("/app.js", "/reference.js", "/assets/katex/katex.mjs"):
            for client in (local_client, guest):
                response = client.get(path, headers={"Accept-Encoding": "gzip"})
                assert response.status_code == 200
                assert response.headers["Content-Type"].split(";")[0] == "text/javascript"
            response = local_client.get(path, headers={"Accept-Encoding": "identity"})
            assert response.headers["Content-Type"].split(";")[0] == "text/javascript"
        for client in (local_client, guest):
            retired = client.get("/assets/exam-room.js", follow_redirects=False)
            assert retired.status_code == 303
            assert retired.headers["location"] == "/#home"
        response = local_client.get("/assets/katex/katex.mjs", headers={"Range": "bytes=0-9"})
        assert response.status_code == 206
        assert response.headers["Content-Type"].split(";")[0] == "text/javascript"


def test_bing_default_without_key_and_explicit_consent(local_client, mock_web):
    calls = []

    def upstream(request):
        calls.append(request)
        assert request.url.host == PUBLIC_IP
        assert request.extensions["sni_hostname"] == request.headers["Host"] == "www.bing.com"
        assert dict(request.url.params) == {"format": "rss", "q": "đề thử"}
        assert "X-Subscription-Token" not in request.headers
        return httpx.Response(
            200,
            text=(
                "<rss><channel><item><title>Đề thử</title>"
                "<link>https://source.example/a?a=1&amp;b=2</link>"
                "<description><![CDATA[<b>Trích đoạn</b>]]></description>"
                "</item></channel></rss>"
            ),
        )

    mock_web(upstream)
    assert local_client.get("/api/config").json()["search"]["provider"] == "bing"
    for path, body in (
        ("/api/search", {"query": "đề thử"}),
        ("/api/read-web", {"url": "https://source.example"}),
    ):
        assert local_client.post(path, json={**body, "consent": False}).status_code == 400
        assert local_client.post(path, json={**body, "consent": 1}).status_code == 422
    assert not calls
    response = local_client.post("/api/search", json={"query": "đề thử", "consent": True})
    assert response.status_code == 200, response.text
    assert response.json()["provider"] == "bing"
    assert response.json()["results"] == [
        {"title": "Đề thử", "url": "https://source.example/a?a=1&b=2", "snippet": "Trích đoạn"}
    ]


@pytest.mark.parametrize(
    "target",
    [
        "http://10.0.0.1/",
        "http://127.0.0.1/",
        "http://169.254.1.1/",
        "http://[::1]/",
        "http://[fe80::1]/",
        "http://[::ffff:127.0.0.1]/",
        "http://mixed.example/",
    ],
)
def test_read_web_blocks_initial_and_redirect_targets(local_client, mock_web, target):
    calls = []

    def upstream(request):
        calls.append(request)
        assert request.headers["Host"] == "source.example"
        return httpx.Response(302, headers={"Location": target})

    mock_web(upstream, {"mixed.example": [PUBLIC_IP, "192.168.1.5"]})
    blocked = local_client.post("/api/read-web", json={"url": target, "consent": True})
    assert blocked.status_code == 400, blocked.text
    assert not calls
    redirected = local_client.post(
        "/api/read-web", json={"url": "https://source.example/start", "consent": True}
    )
    assert redirected.status_code == 400, redirected.text
    assert len(calls) == 1


def test_read_web_preserves_hostname_across_relative_redirect(local_client, mock_web):
    def upstream(request):
        assert request.url.host == PUBLIC_IP
        assert request.headers["Host"] == "source.example"
        if request.url.path == "/start":
            return httpx.Response(303, headers={"Location": "/page"})
        return httpx.Response(
            200,
            headers={"Content-Type": "text/html; charset=utf-8"},
            text="<title>Bài mẫu</title><script>ẩn</script><p>Phần A</p><p>Phần B</p>",
        )

    mock_web(upstream)
    response = local_client.post(
        "/api/read-web", json={"url": "https://source.example/start", "consent": True}
    )
    assert response.status_code == 200, response.text
    assert response.json()["url"] == "https://source.example/page"
    assert response.json()["title"] == "Bài mẫu"
    assert response.json()["text"] == "Phần A\nPhần B"


@pytest.mark.parametrize("provider", ["brave", "searxng"])
def test_configured_search_providers(local_client, mock_web, provider):
    def upstream(request):
        if provider == "brave" and request.headers["Host"] == "api.search.brave.com":
            assert request.headers["X-Subscription-Token"] == "fixture-token"
            return httpx.Response(307, headers={"Location": "https://search.example/public"})
        assert request.headers["Host"] == "search.example"
        assert "X-Subscription-Token" not in request.headers
        result = {"url": "https://source.example/", "title": "Mẫu"}
        if provider == "brave":
            return httpx.Response(
                200, json={"web": {"results": [{**result, "description": "Mô tả"}]}}
            )
        assert request.url.path == "/instance/search"
        assert dict(request.url.params) == {"format": "json", "q": "mẫu"}
        return httpx.Response(200, json={"results": [{**result, "content": "Mô tả"}]})

    mock_web(upstream)
    response = local_client.post(
        "/api/config",
        json={
            "saveLocally": False,
            "search": {
                "provider": provider,
                "url": "https://search.example/instance",
                "key": "fixture-token",
            },
        },
    )
    assert response.status_code == 200, response.text
    assert response.json()["search"]["hasKey"]
    assert "fixture-token" not in response.text
    response = local_client.post("/api/search", json={"query": "mẫu", "consent": True})
    assert response.status_code == 200, response.text
    assert response.json()["results"][0]["snippet"] == "Mô tả"


def test_searxng_also_checks_redirect_target(local_client, mock_web):
    requests = []

    def upstream(request):
        requests.append(request)
        assert request.headers["Host"] == "search.example"
        return httpx.Response(302, headers={"Location": "http://127.0.0.1/"})

    mock_web(upstream)
    for host, count in (("127.0.0.1", 0), ("search.example", 1)):
        assert (
            local_client.post(
                "/api/config",
                json={
                    "saveLocally": False,
                    "search": {"provider": "searxng", "url": f"http://{host}"},
                },
            ).status_code
            == 200
        )
        response = local_client.post("/api/search", json={"query": "mẫu", "consent": True})
        assert response.status_code == 400, response.text
        assert len(requests) == count


@pytest.fixture
def qa_exam_fixture():
    path = Path(__file__).resolve().parents[2] / "tests" / "fixtures" / "qa-25-bugs.json"
    return json.loads(path.read_text(encoding="utf-8"))


@pytest.mark.parametrize(("count", "points"), [(40, 0.25), (50, 0.20), (60, None)])
def test_t4_matrix_templates_save_10_points(local_client, count, points):
    row = {"topic": "Đại số", "type": "mcq", "targets": [count, 0, 0, 0]}
    if points is not None:
        row["points"] = points
    response = local_client.post(
        "/api/matrix-templates",
        json={"name": f"Mẫu {count} câu", "subject": "Toán", "grade": "12", "rows": [row]},
    )
    assert response.status_code == 201, response.text
    template_id = response.json()["id"]
    saved = local_client.get(f"/api/matrix-templates/{template_id}").json()
    assert saved["rows"] == [row]
    assert saved["total_questions"] == count
    assert saved["total_points_q4"] == 40
    slots = matrix_slots(saved["rows"])
    assert len(slots) == count
    assert sum(points_p100(slot) for slot in slots) == 1000


def test_t4_auto_create_60_questions_without_ai(tmp_path):
    app = FastAPI()
    register_auto_create_routes(app, directory=tmp_path)
    with TestClient(app) as client:
        response = client.post(
            "/api/exams/qa-t4/agent/auto-create",
            json={"prompt": "Soạn đề Toán 12 chỉ trắc nghiệm 60 câu", "consentGiven": True},
        )
    assert response.status_code == 200, response.text
    complete = response.text.strip().split("\n\n")[-1]
    assert complete.startswith("event: complete\ndata: "), complete
    result = json.loads(complete.split("\ndata: ", 1)[1])
    assert result["totalQuestions"] == 60
    assert result["totalPoints"] == 10
    assert result["stats"]["fallbackUsed"] is True


def test_t4_matrix_and_auto_create_reject_61_questions(local_client):
    template = {"name": "Mẫu 61 câu", "subject": "Toán", "grade": "12"}
    for targets in ([61, 0, 0, 0], [30, 31, 0, 0]):
        response = local_client.post(
            "/api/matrix-templates",
            json={**template, "rows": [{"topic": "Đại số", "type": "mcq", "targets": targets}]},
        )
        assert response.status_code == 422, response.text
    response = local_client.post(
        "/api/exams/qa-t4/agent/auto-create",
        json={"prompt": "Soạn đề Toán 12 gồm 61 câu", "consentGiven": True},
    )
    assert response.status_code == 422, response.text
    assert response.json()["code"] == "invalid_question_count"


def test_t4_matrix_template_accepts_60_distinct_rows(local_client):
    response = local_client.post(
        "/api/matrix-templates",
        json={
            "name": "Mẫu 60 dòng",
            "subject": "Toán",
            "grade": "12",
            "rows": [
                {"topic": f"Chủ đề {index}", "type": "mcq", "targets": [1, 0, 0, 0]}
                for index in range(60)
            ],
        },
    )
    assert response.status_code == 201, response.text
    assert response.json()["total_questions"] == 60
    assert response.json()["total_points_q4"] == 40


def test_t4_effective_distribution_and_export_percentages(local_client, qa_exam_fixture):
    exam = qa_exam_fixture["twoTrackExam"]
    exam["questions"][1].pop("choiceGroup")  # Hướng A chỉ còn trên hàng ma trận.
    response = local_client.post("/api/exams/analyze", json={"exam": exam})
    assert response.status_code == 200, response.text
    report = response.json()
    assert report["totalQuestions"] == 4
    assert report["totalPoints"] == 10
    assert report["estimatedMinutes"] == 6  # MCQ mức 0 + hai câu ngắn mức 1 ở hướng B.
    assert [(row["count"], row["points"]) for row in report["typeDistribution"]] == [
        (1, 2),
        (0, 0),
        (2, 8),
        (0, 0),
    ]
    assert [row["percent"] for row in report["levelDistribution"]] == [33.3, 66.7, 0, 0]

    response = local_client.post("/api/exports/matrix-specification", json={"exam": exam})
    assert response.status_code == 200, response.text
    sheets = response.text.split('<section class="a4-sheet')[1:]
    assert len(sheets) == 2
    for sheet in sheets:
        assert sheet.count(">20.00%</td>") >= 1
        assert sheet.count(">80.00%</td>") >= 2
        assert ">44.44%</td>" not in sheet


def test_t4_analytics_mcq_and_approval_versions(local_client, qa_exam_fixture):
    questions = [q for q in qa_exam_fixture["mixedExam"]["questions"] if q["type"] == "mcq"]
    for question in questions:
        question.pop("approval", None)
        question.pop("check", None)
    questions[0].pop("v")
    questions[0].update(approved=True, approval={"version": 1, "status": "approved"})
    questions[1].update(v=2, approval={"version": 1, "status": "approved"})
    questions[2].update(v=2, check={"version": 2, "status": "approved"})
    questions[3].update(v=1, approval={"version": True, "status": "approved"})
    questions[4]["answer"] = " f "
    response = local_client.post("/api/exams/analyze", json={"exam": {"questions": questions}})
    assert response.status_code == 200, response.text
    report = response.json()
    assert report["approvedCount"] == 1
    assert report["answerDistribution"]["E"] == 1
    assert report["answerDistribution"]["F"] == 1
    assert report["answerDistribution"]["totalMcq"] == len(questions)
    assert all(issue["code"] != "incomplete_options" for issue in report["issues"])


def test_team_members_use_search_config_updated_by_admin(team, mock_web):
    app, _, admin, member, _ = team
    with signed_client(app, admin["email"]) as owner, signed_client(app, member["email"]) as other:
        assert other.get("/api/config").json()["search"]["provider"] == "bing"
        search = {"provider": "brave", "key": "fixture-token"}
        assert other.post("/api/config", json={"search": search}).status_code == 403
        updated = owner.post("/api/config", json={"saveLocally": False, "search": search})
        assert updated.status_code == 200, updated.text

        def upstream(request):
            assert request.headers["Host"] == "api.search.brave.com"
            assert request.headers["X-Subscription-Token"] == "fixture-token"
            return httpx.Response(200, json={"web": {"results": []}})

        mock_web(upstream)
        response = other.post("/api/search", json={"query": "mẫu", "consent": True})
        assert response.status_code == 200, response.text
        assert response.json()["provider"] == "brave"
        assert "fixture-token" not in other.get("/api/config").text


@pytest.mark.parametrize("marker", [")", "."])
@pytest.mark.parametrize("space", [" ", "\u00a0"], ids=["space", "nbsp"])
def test_t3_parse_answer_formats_and_points(local_client, marker, space):
    separator = space * 2
    text = (
        "Câu 1: (0,20đ) Chọn giao thức.\n"
        f"A. DNS{separator}B. SSH{separator}C. FTP{separator}D. POP3{separator}E. HTTPS\n"
        "Câu 2: (0,40 điểm) Xét các nhận định.\n"
        f"{separator}a{marker} Một\n{separator}b{marker} Hai\n"
        f"{separator}c{marker} Ba\n{separator}d{marker} Bốn\n"
        "Câu 3: Chọn một ký tự.\nA. 1\nB. 2\nC. 3\nD. 4\nE. 5\nF. 6\n"
        "Câu 4: Chọn một trong hai.\nA. Có\nB. Không\n"
        f"Bài 1: Trình bày.\na{marker} Một\nb{marker} Hai\nc{marker} Ba\nd{marker} Bốn"
    )
    parsed = local_client.post("/api/parse-questions", json={"text": text})
    assert parsed.status_code == 200, parsed.text
    result = parsed.json()
    assert result["issues"] == []
    five, tf, six, two, essay = result["questions"]
    assert (five["type"], five["points"], five["options"]) == (
        "mcq",
        0.20,
        ["DNS", "SSH", "FTP", "POP3", "HTTPS"],
    )
    assert (tf["type"], tf["points"], tf["options"]) == (
        "truefalse",
        0.40,
        ["Một", "Hai", "Ba", "Bốn"],
    )
    assert tf["answer"] is None
    assert tf["answerKnown"] is False
    assert tf["truthValues"] == [None] * 4
    assert six["options"] == list("123456")
    assert two["options"] == ["Có", "Không"]
    assert essay["type"] == "essay" and essay["answer"] is None
    assert f"d{marker} Bốn" in essay["stem"]


@pytest.mark.parametrize("batch", [False, True], ids=["toan-kho", "lo-de"])
def test_t3_export_restore_keeps_ids_content_and_answer_meaning(tmp_path, local_client, batch):
    fixture = backup_fixture()
    exam = fixture["state"]["exams"][0]
    exam["undo"] = []
    mcq = exam["questions"][0]
    mcq["options"].extend(["E", "F"])
    mcq["answer"] = 5
    answer_forms = [
        {"type": "essay", "answer": 0},
        {"type": "essay", "answer": ""},
        {"type": "essay", "answer": None},
        {"type": "short", "answer": None, "answerKnown": False},
        {"type": "truefalse", "answer": None, "answerKnown": False},
        {"type": "truefalse", "answer": "", "answerKnown": False},
        {"type": "truefalse", "answer": [], "answerKnown": False, "truthValues": []},
        {
            "type": "truefalse",
            "answer": None,
            "answerKnown": False,
            "truthValues": [True, None, False, None],
        },
        {
            "type": "truefalse",
            "answer": [],
            "answerKnown": True,
            "truthValues": [False, True, True, False],
        },
        {"type": "truefalse", "answer": [True, False, False, True], "answerKnown": True},
        {"type": "truefalse", "answer": 0, "truthValues": [True, False, True, False]},
    ]
    for fields in answer_forms:
        exam["questions"].append(
            {
                **mcq,
                "id": str(uuid4()),
                "options": ["a", "b", "c", "d"] if fields["type"] == "truefalse" else [],
                **fields,
            }
        )

    revision = local_client.get("/api/kv?key=state").json()["revision"]
    saved = local_client.put(
        "/api/kv",
        json={"key": "state", "value": fixture["state"]},
        headers={"If-Match": str(revision)},
    )
    assert saved.status_code == 200, saved.text
    exported = local_client.get("/api/workspace/backup")
    assert exported.status_code == 200, exported.text
    payload = exported.json()
    if batch:
        payload = {
            "format": "tro-ly-soan-de-batch",
            "version": 1,
            "exams": payload["state"]["exams"],
            "files": payload["files"],
        }
    with TestClient(create_app(tmp_path / "destination"), headers=ORIGIN) as destination:
        preview = destination.post("/api/workspace/restore/preview", json=payload)
        assert preview.status_code == 200, preview.text
        restored = destination.post(
            "/api/workspace/restore",
            json=payload,
            headers={"If-Match": str(preview.json()["revision"])},
        )
        assert restored.status_code == 200, restored.text
        state = destination.get("/api/kv?key=state").json()["value"]
    restored_exam = next(ex for ex in state["exams"] if ex["id"] == exam["id"])
    expected_questions = [
        {**q, "answer": q["answer"] if isinstance(q["answer"], list) and q["answer"] else None}
        for q in exam["questions"][1:]
    ]
    assert restored_exam["questions"] == [mcq, *expected_questions]


@pytest.mark.parametrize(
    ("kind", "options", "fields"),
    [
        ("essay", [], {"answer": False}),
        ("essay", [], {"answer": 0.0}),
        ("short", [], {"answer": ["3/4"]}),
        ("short", [], {"answer": False, "answerText": "3/4"}),
        ("mcq", ["A", "B"], {"answer": 2}),
        ("mcq", list("ABCDEF"), {"answer": 6}),
        ("mcq", list("ABCDEF"), {"answer": True}),
        ("truefalse", list("abcd"), {"answer": 0, "answerKnown": False}),
        ("truefalse", list("abcd"), {"answer": False, "truthValues": [True] * 4}),
        ("truefalse", list("abcd"), {"answer": None, "truthValues": [True, 0, True, False]}),
        ("truefalse", list("abcd"), {"answer": [], "answerKnown": True}),
        (
            "truefalse",
            list("abcd"),
            {"answer": None, "truthValues": [True, False, None, True], "answerKnown": True},
        ),
    ],
)
def test_t3_restore_rejects_answers_of_wrong_shape(local_client, kind, options, fields):
    fixture = backup_fixture()
    question = fixture["state"]["exams"][0]["questions"][0]
    question.update(type=kind, options=options, **fields)
    before = local_client.get("/api/kv?key=state").json()
    for endpoint in ("restore/preview", "restore"):
        rejected = local_client.post(
            f"/api/workspace/{endpoint}",
            json=fixture,
            headers={"If-Match": str(before["revision"])},
        )
        assert rejected.status_code == 409 and rejected.json()["code"] == "invalid_backup"
    assert local_client.get("/api/kv?key=state").json() == before


@pytest.fixture
def qa_export_fixture():
    path = Path(__file__).resolve().parents[2] / "tests" / "fixtures" / "qa-25-bugs.json"
    return json.loads(path.read_text(encoding="utf-8"))


def test_t6_shuffles_all_mcq_sizes_and_grades_delivered_order(local_client, qa_export_fixture):
    exam = qa_export_fixture["mixedExam"]
    sections = qa_export_fixture["variant"]["sections"]
    original_by_id = {q["id"]: q for q in exam["questions"]}
    for offset in range(5):
        cfg = {"sections": sections, "offset": offset}
        preview = (
            local_client.post("/api/preview-variant", json={"exam": exam, "variant": cfg})
            .raise_for_status()
            .json()
        )
        delivery, mapping, _ = _build_student_delivery(
            exam,
            shuffle_questions=True,
            shuffle_options=True,
            variant_offset=offset,
            variant_config=cfg,
        )
        for index, question in enumerate(delivery["questions"]):
            qid = question["id"]
            assert mapping["questionOrder"][index] == qid
            original = original_by_id[qid]
            if original["type"] != "mcq":
                continue
            assert question["options"] != original["options"]
            correct = original["options"][original["answer"]]
            position = question["options"].index(correct)
            assert preview["questions"][index]["options"] == question["options"]
            preview_mapping = preview["questionMappings"][index]
            assert (
                preview_mapping["optionMapping"]["ABCDEF"[original["answer"]]] == "ABCDEF"[position]
            )
            assert grade_question_response(
                original, position, 100, mapping["optionOrder"][qid]
            ) == (1, 100)
            wrong = (position + 1) % len(question["options"])
            assert grade_question_response(original, wrong, 100, mapping["optionOrder"][qid]) == (
                1,
                0,
            )


def test_t6_room_shuffles_five_options_in_a_single_question_track(qa_export_fixture):
    exam = qa_export_fixture["mixedExam"]
    track_question = exam["questions"][3]
    track_question["choiceGroup"] = "Đại số"
    delivered, mapping, _ = _build_student_delivery(
        exam,
        shuffle_questions=True,
        shuffle_options=True,
        variant_offset=1,
        variant_config={},
    )
    qid = track_question["id"]
    assert delivered["questions"][3]["id"] == qid
    new_position = mapping["optionOrder"][qid].index(track_question["answer"])
    assert new_position != track_question["answer"]
    assert grade_question_response(
        track_question, new_position, 100, mapping["optionOrder"][qid]
    ) == (1, 100)


@pytest.mark.parametrize("student", ["75%", r"$75\%$", r"$\frac{3}{4}$", "0,75"])
def test_t6_short_grading_accepts_equivalent_answers(student):
    assert grade_question_response({"type": "short", "answerText": "3/4"}, student, 1000) == (
        1,
        1000,
    )


@pytest.mark.parametrize("student", ["1 1/2", r"$\frac{3}{0}$", "75%%"])
def test_t6_short_grading_rejects_invalid_numbers(student):
    assert _parse_short_decimal(student) is None
    assert grade_question_response({"type": "short", "answerText": "3/4"}, student, 1000) == (1, 0)


def test_exam_room_five_options_and_fraction_grade_through_submission(tmp_path, qa_exam_fixture):
    exam = qa_exam_fixture["mixedExam"]
    mcq = exam["questions"][3]
    short = exam["questions"][7]
    mcq["points"] = short["points"] = 5
    exam["questions"] = [mcq, short]
    expected = qa_exam_fixture["expected"]["answersByQuestionId"]
    harness = _build_test_harness(tmp_path, exams_by_owner={"teacher-a": {exam["id"]: exam}})

    with harness["client"] as client:
        room = (
            client.post(
                "/api/rooms",
                headers=_teacher_headers(),
                json={
                    "examId": exam["id"],
                    "shuffleOptions": True,
                    "resultPolicy": "score_and_answers",
                },
            )
            .raise_for_status()
            .json()
        )
        for student, correct in [("An", True), ("Bình", False)]:
            attempt = (
                client.post(
                    f"/api/rooms/public/{room['roomCode']}/join", json={"studentName": student}
                )
                .raise_for_status()
                .json()
            )
            delivered = {q["id"]: q for q in attempt["exam"]["questions"]}
            options = delivered[mcq["id"]]["options"]
            assert sorted(options) == sorted(mcq["options"])
            assert options != mcq["options"]
            answer = options.index(expected[mcq["id"]]["text"])

            url = f"/api/rooms/public/attempts/{attempt['attemptId']}"
            headers = _student_headers(attempt["attemptToken"])
            client.post(
                f"{url}/submit",
                headers=headers,
                json={
                    "answers": {
                        mcq["id"]: answer if correct else (answer + 1) % len(options),
                        short["id"]: "75%" if correct else "75%%",
                    }
                },
            ).raise_for_status()
            result = client.get(f"{url}/result", headers=headers).raise_for_status().json()
            assert result["autoScoreP100"] == (1000 if correct else 0)
            grades = {q["questionId"]: q for q in result["questions"]}
            assert grades[mcq["id"]]["correctAnswer"] == answer
            assert {qid: q["earnedPointsP100"] for qid, q in grades.items()} == {
                q["id"]: 500 if correct else 0 for q in exam["questions"]
            }


def test_t6_public_share_keeps_choice_tracks_table_and_passage(local_client, qa_export_fixture):
    exam = qa_export_fixture["mixedExam"]
    exam["revision"] = 1
    exam["questions"] = exam["questions"][:3]
    common, track_a, track_b = exam["questions"]
    track_a.update(choiceGroup="Đại số", groupId="nhom-a", passageId="p1")
    track_b.update(choiceGroup="Hình học")
    table = {
        "caption": "Bảng <mẫu>",
        "title": "Dữ kiện",
        "headers": ["Vận tốc", r"$\frac{3}{4}$"],
        "rows": [[30, 0]],
    }
    track_a["tables"] = [table]
    exam["passages"] = {"p1": {"title": "Ngữ liệu riêng", "text": "Nội dung công khai"}}
    local_client.put(
        "/api/kv",
        json={
            "key": "state",
            "value": {"exams": [exam], "current": exam["id"], "prefs": []},
        },
    ).raise_for_status()
    token = (
        local_client.post(
            "/api/share",
            json={
                "examId": exam["id"],
                "baseRevision": 1,
                "allowCopy": True,
            },
        )
        .raise_for_status()
        .json()["token"]
    )
    body = local_client.get(f"/s/{token}").raise_for_status().text
    assert all(label in body for label in ("PHẦN CHUNG", "PHẦN RIÊNG", "Đại số", "Hình học"))
    assert "<caption>Bảng &lt;mẫu&gt;</caption>" in body
    assert '<thead><tr><th scope="col">Vận tốc</th><th scope="col"><math ' in body
    assert body.count("Nội dung công khai") == 1
    shared = local_client.get(f"/api/share/read/{token}").raise_for_status().json()["exam"]
    assert [q.get("choiceGroup") for q in shared["questions"]] == [
        common.get("choiceGroup"),
        "Đại số",
        "Hình học",
    ]
    assert shared["questions"][1]["passageId"] == "p1"
    assert shared["questions"][1]["groupId"] == "nhom-a"
    assert shared["questions"][1]["answer"] is None
    assert shared["questions"][1]["tables"] == [{**table, "rows": [["30", "0"]]}]


def test_t5_omr_teacher_ef_and_short_grid(local_client, qa_export_fixture):
    exam = qa_export_fixture["mixedExam"]
    exam["questions"].append({"type": "short", "answer": "-123,5", "answerKnown": True})
    response = local_client.post("/api/exports/omr-sheet", json={"exam": exam, "teacher": True})
    output = response.raise_for_status().json()["html"]
    for number, letter in [(4, "E"), (5, "F")]:
        row = re.search(rf'data-q="{number}">(.*?)</div>', output)
        assert row is not None
        assert re.findall(r'data-filled="true">([A-F])</span>', row[1]) == [letter]
    for number, expected in [(1, "3/4"), (2, "-12,5"), (3, "-123,5")]:
        card = re.search(rf'data-short-q="{number}">(.*?)</table>', output)
        assert card is not None
        assert re.findall(r'class="write-cell">(.*?)</td>', card[1]) == [
            *expected,
            *([""] * max(0, SHORT_MAX_COLUMNS - len(expected))),
        ]
        filled = {}
        for row in re.findall(r"<tr>(.*?)</tr>", card[1])[1:]:
            for column, cell in enumerate(re.findall(r"<td>(.*?)</td>", row)):
                mark = re.search(r'data-filled="true">(.)</span>', cell)
                if mark:
                    assert column not in filled
                    filled[column] = mark[1]
        assert filled == dict(enumerate(expected))
    student = local_client.post("/api/exports/omr-sheet", json={"exam": exam})
    student_html = student.raise_for_status().json()["html"]
    assert 'data-filled="true"' not in student_html
    student_cards = re.findall(r'data-short-q="\d+">(.*?)</table>', student_html)
    assert len(student_cards) == 3
    for card in student_cards:
        assert re.findall(r'class="write-cell">(.*?)</td>', card) == [""] * 6
        assert card.count('class="bubble">/</span>') == 6


@pytest.mark.parametrize(("length", "version"), [(230, 9), (231, 10), (271, 10), (1367, 26)])
def test_t5_qr_capacity_boundaries(length, version):
    payload = "A" * (length - 2) + "é"
    png = encode_qr_png(payload)
    with Image.open(io.BytesIO(png)) as image:
        assert image.width == (17 + 4 * version + 8) * 8
    assert _decode_qr_png_and_verify_ecc(png) == payload


def test_t5_qr_rejects_oversize():
    with pytest.raises(ValueError, match="1367 byte"):
        encode_qr_png("A" * 1366 + "é")


def _read_t5_pack(client, exam, sections):
    response = client.post("/api/exports/tnmaker-pack", json={"exam": exam, "sections": sections})
    package = response.raise_for_status().json()
    raw_zip = client.get(package["url"]).raise_for_status().content
    return package, zipfile.ZipFile(io.BytesIO(raw_zip))


def _t5_decoded_answers(package, archive):
    answer_keys = {}
    for entry in package["qrFiles"]:
        decoded = _decode_qr_png_and_verify_ecc(archive.read(entry["filename"]))
        key, schema, *chunks = decoded.split("|")
        assert key == "KEY"
        assert [chunk.split(":")[0] for chunk in chunks] == entry["codes"]
        for chunk in chunks:
            code, letters = chunk.split(":")
            assert code not in answer_keys
            if schema == "V1":
                answer_keys[code] = dict(enumerate(letters, 1))
            else:
                assert schema == "V2"
                answer_keys[code] = {int(item[:-1]): item[-1] for item in letters.split(",")}
    assert list(answer_keys) == package["codes"]
    return answer_keys


def _t5_assert_answers_match_preview(client, exam, sections, keys):
    for code, key in keys.items():
        variant = {"sections": sections, "offset": int(code) - 101}
        response = client.post("/api/preview-variant", json={"exam": exam, "variant": variant})
        preview = response.raise_for_status().json()
        assert preview["maxVariants"] == len(keys)
        expected = {}
        for number, new_question in enumerate(preview["questions"], 1):
            original = exam["questions"][new_question["originalNumber"] - 1]
            if original["type"] == "mcq":
                right_option = original["options"][original["answer"]]
                expected[number] = "ABCDEF"[new_question["options"].index(right_option)]
        assert key == expected


def test_t5_mixed_sections_match_teacher_zip_and_qr(local_client, qa_export_fixture):
    exam = qa_export_fixture["mixedExam"]
    sections = qa_export_fixture["variant"]["sections"]
    original_package, original_archive = _read_t5_pack(local_client, exam, [])
    with original_archive:
        assert _t5_decoded_answers(original_package, original_archive)["101"][5] == "F"

    package, archive = _read_t5_pack(local_client, exam, sections)
    with archive:
        keys = _t5_decoded_answers(package, archive)
    assert package["codes"] == ["101", "102", "103", "104", "105"]
    assert package["warnings"] == []
    response = local_client.post(
        "/api/save-export",
        json={
            "type": "variant-pack",
            "exam": exam,
            "format": "html",
            "sections": sections,
            "allowDraft": True,
        },
    )
    raw = local_client.get(response.raise_for_status().json()["url"]).raise_for_status().content
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        assert set(archive.namelist()) == {
            "GIAO_VIEN/Doi_chieu_dap_an.html",
            *(f"HOC_SINH/Ma_{code}.html" for code in keys),
        }
        teacher = archive.read("GIAO_VIEN/Doi_chieu_dap_an.html").decode("utf-8")
    rows = re.findall(r"<tr><th scope='row'>(\d+)</th>(.*?)</tr>", teacher)
    assert len(rows) == len(exam["questions"])
    answers = qa_export_fixture["expected"]["answersByQuestionId"]
    for column, (code, qr_key) in enumerate(keys.items()):
        preview_response = (
            local_client.post(
                "/api/preview-variant",
                json={"exam": exam, "variant": {"sections": sections, "offset": int(code) - 101}},
            )
            .raise_for_status()
            .json()
        )
        assert preview_response["maxVariants"] == len(keys)
        preview = preview_response["questions"]
        assert sorted(q["originalNumber"] for q in preview) == list(range(1, len(rows) + 1))
        expected_qr = {}
        for (number, row), displayed in zip(rows, preview, strict=True):
            cells = re.findall(r"<td>([^<]+) <small>\(gốc: (\d+)\)</small>", row)
            assert len(cells) == len(keys)
            label, source = cells[column]
            assert int(source) == displayed["originalNumber"]
            original = exam["questions"][int(source) - 1]
            expected = answers[original["id"]]
            if original["type"] == "mcq":
                letter = "ABCDEF"[displayed["options"].index(expected["text"])]
                assert label == letter
                expected_qr[int(number)] = letter
            elif original["type"] == "truefalse":
                true_statements = expected["trueStatements"]
                assert sorted(displayed["options"]) == sorted(original["options"])
                assert label == " · ".join(
                    f"{i}. {'Đúng' if text in true_statements else 'Sai'}"
                    for i, text in enumerate(displayed["options"], 1)
                )
            elif original["type"] == "short":
                assert label == expected["text"]
            else:
                assert label == "Xem hướng dẫn chấm"
        assert qr_key == expected_qr


def test_t5_section_offset_wraps_at_passage_block_count(local_client, qa_export_fixture):
    exam = qa_export_fixture["mixedExam"]
    sections = qa_export_fixture["variant"]["sections"]
    questions = exam["questions"]
    truefalse = [
        {**q, "id": f"{q['id']}-{i}", "passageId": f"passage-{block}"}
        for block, q in enumerate(questions[5:7])
        for i in range(2)
    ]
    exam["questions"] = [*questions[:5], *truefalse, *questions[7:]]
    sections[1]["questionIds"] = [q["id"] for q in truefalse]
    package, archive = _read_t5_pack(local_client, exam, sections)
    with archive:
        keys = _t5_decoded_answers(package, archive)
    assert len(keys) == 5
    _t5_assert_answers_match_preview(local_client, exam, sections, keys)
    for code, expected_order in [(103, [6, 7, 8, 9]), (104, [8, 9, 6, 7])]:
        response = local_client.post(
            "/api/preview-variant",
            json={"exam": exam, "variant": {"sections": sections, "offset": code - 101}},
        )
        variant = response.raise_for_status().json()
        assert [q["originalNumber"] for q in variant["questions"][5:9]] == expected_order


@pytest.mark.parametrize(
    ("question_count", "indexed", "split"),
    [(45, True, False), (60, False, False), (60, True, True)],
)
def test_t5_large_qr_pack(local_client, question_count, indexed, split):
    mcq = [
        {
            "id": f"tn-{index}",
            "type": "mcq",
            "stem": f"Trắc nghiệm {index}",
            "options": [f"Phương án {letter}" for letter in "ABCDEF"],
            "answer": index % 6,
        }
        for index in range(question_count - (2 if indexed else 0))
    ]
    questions = (
        [{"id": f"ds-{i}", "type": "truefalse", "truthValues": [True] * 4} for i in range(2)]
        if indexed
        else []
    )
    sections = [{"questionIds": [q["id"] for q in mcq], "shuffleOptions": True}]
    if indexed:
        sections.append({"questionIds": [q["id"] for q in questions]})
    exam = {"title": "Đề kiểm thử", "questions": questions + mcq}
    package, archive = _read_t5_pack(local_client, exam, sections)
    assert package["codes"] == [str(code) for code in range(101, 107)]
    assert package["qrFormat"] == ("V2_indexed" if indexed else "V1_contiguous")
    with archive:
        keys = _t5_decoded_answers(package, archive)
        if split:
            manifest = json.loads(archive.read("QR_DapAn.json"))
            assert package["warnings"] == manifest["warnings"]
            assert manifest["qrFiles"] == package["qrFiles"]
            readme = archive.read("README.txt").decode("utf-8")
            assert package["warnings"][0] in readme
            for code in keys:
                assert f"QR_DapAn_Ma{code}.png" in readme
            assert "QR_DapAn.png" not in archive.namelist()
        else:
            assert set(archive.namelist()) == {"DapAn.xlsx", "QR_DapAn.png"}
            assert package["warnings"] == []
        with zipfile.ZipFile(io.BytesIO(archive.read("DapAn.xlsx"))) as book:
            sheet = ET.fromstring(book.read("xl/worksheets/sheet1.xml"))
        rows = [
            [cell.text for cell in row.findall(".//{*}t")] for row in sheet.findall(".//{*}row")
        ]
        assert rows == [
            ["MaDe", "Cau", "DapAn"],
            *[
                [code, str(number), letter]
                for code, key in keys.items()
                for number, letter in key.items()
            ],
        ]
    _t5_assert_answers_match_preview(local_client, exam, sections, keys)


def _is_future_reminder_timestamp(raw_value: object, now_ms: int) -> bool:
    if isinstance(raw_value, (int, float)):
        # Support epoch milliseconds or epoch seconds.
        ts_ms = int(raw_value * 1000) if raw_value < 10_000_000_000 else int(raw_value)
        return ts_ms > now_ms
    if isinstance(raw_value, str) and raw_value.strip():
        text = raw_value.strip()
        if text.isdigit():
            val = int(text)
            ts_ms = val * 1000 if val < 10_000_000_000 else val
            return ts_ms > now_ms
        try:
            dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=UTC)
            return int(dt.timestamp() * 1000) > now_ms
        except ValueError:
            return False
    return False


def _has_three_quarter_75pct_submission(
    db_path: Path, room_id: str, answer_keys: list[dict]
) -> bool:
    """Verify seeded room contains an attempt demonstrating 3/4 = 75% (true/false or short)."""
    key_by_qid = {str(item["questionId"]): item for item in answer_keys}
    with sqlite3.connect(db_path) as db:
        rows = db.execute(
            """
            SELECT ans.question_id, ans.question_type, ans.response_json,
                   ans.earned_points_p100, ans.max_points_p100
            FROM attempt_answers ans
            JOIN room_attempts a ON a.id = ans.attempt_id
            WHERE a.room_id = ?
            """,
            (room_id,),
        ).fetchall()
    for qid, qtype, resp_json, earned_p100, max_p100 in rows:
        resp = json.loads(resp_json) if resp_json else None
        key = key_by_qid.get(str(qid), {})
        if qtype == "short":
            ans_text = str(key.get("answerText") or "").strip()
            resp_text = str(resp or "").strip()
            if (ans_text == "3/4" and "75%" in resp_text) or (
                resp_text == "3/4" and "75%" in ans_text
            ):
                return True
        if qtype == "truefalse" and isinstance(resp, list):
            truth = key.get("truthValues")
            if isinstance(truth, list) and len(truth) == 4 and len(resp) == 4:
                matches = sum(1 for a, b in zip(resp, truth, strict=True) if a is b)
                if matches == 3:
                    return True
            if earned_p100 is not None and max_p100 and abs((earned_p100 / max_p100) - 0.75) < 0.01:
                return True
    return False


def test_workshop_empty_db_without_demo_seed_env(tmp_path, monkeypatch):
    """DB mới tạo khi MACH_DEMO_SEED không được set phải hoàn toàn trống rỗng."""
    monkeypatch.delenv("MACH_DEMO_SEED", raising=False)
    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        state_kv = client.get("/api/kv?key=state").raise_for_status().json()
        assert state_kv["value"] is None
        assert state_kv["revision"] == 0

        bank = client.get("/api/question-bank").raise_for_status().json()
        assert bank["items"] == []
        assert bank["total"] == 0

        matrices = client.get("/api/matrix-templates").raise_for_status().json()
        assert matrices["templates"] == []
        assert matrices["total"] == 0

        rooms_res = client.get("/api/rooms")
        assert rooms_res.status_code == 410
        assert rooms_res.json()["code"] == "feature_removed"

        reminders = client.get("/api/reminders").raise_for_status().json()
        assert reminders["reminders"] == []

        community = client.get("/api/community-exams").raise_for_status().json()
        assert community["exams"] == []


def test_workshop_seed_demo_populates_complete_dataset(tmp_path, monkeypatch):
    """POST /api/workshop/seed-demo phải nạp đầy đủ dữ liệu mẫu Workshop."""
    monkeypatch.delenv("MACH_DEMO_SEED", raising=False)
    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        seed_res = client.post("/api/workshop/seed-demo")
        assert seed_res.status_code == 200, seed_res.text
        body = seed_res.json()
        assert body["ok"] is True
        assert isinstance(body.get("seeded"), dict)

        status_res = client.get("/api/workshop/seed-status")
        assert status_res.status_code == 200, status_res.text

        # >= 6 đề mẫu trong KV state
        state_kv = client.get("/api/kv?key=state").raise_for_status().json()
        state = state_kv["value"]
        assert isinstance(state, dict)
        assert len(state.get("exams") or []) >= 6

        # >= 30 câu ngân hàng đủ 4 mức độ nhận thức
        bank = client.get("/api/question-bank?limit=500").raise_for_status().json()
        assert bank["total"] >= 30
        assert {item["level"] for item in bank["items"]} == {0, 1, 2, 3}

        # >= 6 mẫu ma trận
        matrices = client.get("/api/matrix-templates").raise_for_status().json()
        assert matrices["total"] >= 6

        # /api/rooms đã gỡ (410 feature_removed), dữ liệu mẫu vẫn được nạp sạch trong SQLite
        rooms_res = client.get("/api/rooms")
        assert rooms_res.status_code == 410
        assert rooms_res.json()["code"] == "feature_removed"
        status_body = status_res.json()
        assert status_body["counts"]["exam_rooms"] >= 1
        assert status_body["counts"]["submissions"] >= 6
        with sqlite3.connect(tmp_path / "workspace.sqlite") as db:
            room_row = db.execute(
                "SELECT id, teacher_snapshot_json FROM exam_rooms ORDER BY created_at LIMIT 1"
            ).fetchone()
            assert room_row is not None
            room_id, snap_json = str(room_row[0]), str(room_row[1])
            attempt_count = db.execute(
                "SELECT COUNT(*) FROM room_attempts WHERE room_id = ?", (room_id,)
            ).fetchone()[0]
            assert attempt_count >= 6
            pending_count = db.execute(
                "SELECT COUNT(*) FROM room_attempts WHERE room_id = ? "
                "AND grading_status = 'needs_manual'",
                (room_id,),
            ).fetchone()[0]
            assert pending_count >= 1, "Dữ liệu mẫu phải có ít nhất 1 bài chờ chấm tự luận"
            retired_detail = client.get(f"/api/rooms/{room_id}")
            assert retired_detail.status_code == 410
            assert retired_detail.json()["code"] == "feature_removed"
        snap = json.loads(snap_json)
        answer_keys = [
            {"questionId": q["id"], **q}
            for q in (snap.get("questions") or [])
            if isinstance(q, dict)
        ]
        assert _has_three_quarter_75pct_submission(
            tmp_path / "workspace.sqlite",
            room_id,
            answer_keys,
        ), "Dữ liệu mẫu phải có bài nộp chứa câu 3/4 = 75%"

        # >= 2 nhắc việc tương lai
        now_ms = int(time.time() * 1000)
        reminders = client.get("/api/reminders").raise_for_status().json()["reminders"]
        future_reminders = [
            r for r in reminders if _is_future_reminder_timestamp(r.get("remindAt"), now_ms)
        ]
        assert len(future_reminders) >= 2, f"Cần >= 2 nhắc việc tương lai, nhận: {reminders}"

        # >= 3 đề cộng đồng
        community = client.get("/api/community-exams").raise_for_status().json()["exams"]
        assert len(community) >= 3


def test_workshop_seed_demo_shared_snapshots_on_current_schema(tmp_path, monkeypatch):
    """Bản cài mới dùng schema chia sẻ có team_only. Nạp lại giữ ba bản học sinh."""
    from mach_backend.workshop_seed import seed_workshop_demo_data

    monkeypatch.delenv("MACH_DEMO_SEED", raising=False)
    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        first = client.post("/api/workshop/seed-demo").raise_for_status().json()
        assert first["seeded"]["community_shares"] == 3
        second = client.post("/api/workshop/seed-demo").raise_for_status().json()
        assert second["already_present"] is True
        assert all(count == 0 for count in second["seeded"].values())
    with sqlite3.connect(tmp_path / "workspace.sqlite") as db:
        rows = db.execute("SELECT answers, allow_copy, team_only FROM shared_snapshots").fetchall()
    assert rows == [(0, 1, 0)] * 3

    # Kiểm trực tiếp seed_workshop_demo_data trên DB mới (tự tạo 11 cột) và DB cũ 10 cột
    with sqlite3.connect(tmp_path / "standalone.sqlite") as db:
        standalone = seed_workshop_demo_data(db)
        assert standalone["seeded"]["community_shares"] == 3
        cols = {row[1] for row in db.execute("PRAGMA table_info(shared_snapshots)").fetchall()}
        assert "team_only" in cols
        assert (
            db.execute("SELECT answers, allow_copy, team_only FROM shared_snapshots").fetchall()
            == [(0, 1, 0)] * 3
        )

    with sqlite3.connect(tmp_path / "legacy10.sqlite") as db:
        db.execute(
            "CREATE TABLE shared_snapshots("
            "token TEXT PRIMARY KEY, owner TEXT NOT NULL, exam_id TEXT NOT NULL, "
            "revision INTEGER NOT NULL, created INTEGER NOT NULL, revoked INTEGER NOT NULL, "
            "answers INTEGER NOT NULL, allow_copy INTEGER NOT NULL, "
            "snapshot TEXT NOT NULL, html TEXT NOT NULL)"
        )
        legacy = seed_workshop_demo_data(db)
        assert legacy["seeded"]["community_shares"] == 3
        assert (
            db.execute("SELECT answers, allow_copy, team_only FROM shared_snapshots").fetchall()
            == [(0, 1, 0)] * 3
        )


def test_workshop_seed_demo_preserves_existing_user_exams(tmp_path, monkeypatch):
    """Seed Workshop tuyệt đối không xóa hay ghi đè đề riêng đã có của giáo viên."""
    monkeypatch.delenv("MACH_DEMO_SEED", raising=False)
    custom_exam = {
        "id": "user-custom-exam-001",
        "title": "Đề kiểm tra riêng của giáo viên",
        "subject": "Toán",
        "grade": "10",
        "minutes": 45,
        "revision": 1,
        "questions": [
            {
                "id": "user-q-1",
                "type": "mcq",
                "stem": "Giá trị của 2 + 3 là bao nhiêu?",
                "options": ["4", "5", "6", "7"],
                "answer": 1,
                "answerKnown": True,
                "level": 0,
                "points": 10,
                "topic": "Số học",
            }
        ],
        "docs": [],
        "matrix": [],
        "undo": [],
        "redo": [],
    }
    custom_prefs = ["Luôn giữ ngữ cảnh bài toán thực tế địa phương"]

    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        before_rev = client.get("/api/kv?key=state").raise_for_status().json()["revision"]
        put_res = client.put(
            "/api/kv",
            json={
                "key": "state",
                "value": {
                    "version": 1,
                    "current": custom_exam["id"],
                    "exams": [custom_exam],
                    "prefs": custom_prefs,
                },
            },
            headers={"If-Match": str(before_rev)},
        )
        assert put_res.status_code == 200, put_res.text

        seed_res = client.post("/api/workshop/seed-demo")
        assert seed_res.status_code == 200, seed_res.text

        after_state = client.get("/api/kv?key=state").raise_for_status().json()["value"]
        exams_by_id = {ex["id"]: ex for ex in after_state["exams"]}
        assert custom_exam["id"] in exams_by_id
        preserved = exams_by_id[custom_exam["id"]]
        assert preserved["title"] == custom_exam["title"]
        assert preserved["questions"] == custom_exam["questions"]
        assert after_state.get("prefs") == custom_prefs
        assert len(after_state["exams"]) >= 7


def test_workshop_seed_demo_is_idempotent(tmp_path, monkeypatch):
    """Gọi POST /api/workshop/seed-demo lần thứ 2 không được nhân đôi dữ liệu demo."""
    monkeypatch.delenv("MACH_DEMO_SEED", raising=False)
    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        first = client.post("/api/workshop/seed-demo").raise_for_status().json()
        assert first["ok"] is True

        def snapshot_counts() -> dict[str, int]:
            state = client.get("/api/kv?key=state").raise_for_status().json()["value"]
            bank = client.get("/api/question-bank?limit=500").raise_for_status().json()
            matrices = client.get("/api/matrix-templates").raise_for_status().json()
            rooms_res = client.get("/api/rooms")
            assert rooms_res.status_code == 410
            assert rooms_res.json()["code"] == "feature_removed"
            seed_counts = (
                client.get("/api/workshop/seed-status").raise_for_status().json()["counts"]
            )
            reminders = client.get("/api/reminders").raise_for_status().json()["reminders"]
            community = client.get("/api/community-exams").raise_for_status().json()["exams"]
            return {
                "exams": len(state.get("exams") or []),
                "question_bank": bank["total"],
                "matrix_templates": matrices["total"],
                "exam_rooms": int(seed_counts["exam_rooms"]),
                "submissions": int(seed_counts["submissions"]),
                "reminders": len(reminders),
                "community_shares": len(community),
            }

        counts_after_first = snapshot_counts()

        second = client.post("/api/workshop/seed-demo").raise_for_status().json()
        assert second["ok"] is True
        assert second.get("already_present") is True

        counts_after_second = snapshot_counts()
        assert counts_after_second == counts_after_first
