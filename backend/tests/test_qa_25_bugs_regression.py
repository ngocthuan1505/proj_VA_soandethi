"""Hồi quy QA cho tách câu và khôi phục đáp án JSON."""

from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from test_workspace_backup import backup_fixture

from mach_backend.local_workspace import create_app

ORIGIN = {"Origin": "http://testserver"}


@pytest.fixture
def local_client(tmp_path):
    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        yield client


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
