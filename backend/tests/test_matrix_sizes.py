"""Sinh/kiểm/xác nhận nhiều kích thước bằng model giả lập tường minh."""

import json
import time
from pathlib import Path
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from test_local_workspace import generate
from test_local_workspace import workspace as workspace

from mach_backend.local_workspace import create_app


@pytest.mark.parametrize("count", [1, 3, 5, 8, 9, 30])
def test_changed_matrix_size_repairs_previews_and_saves_exact_count(workspace, tmp_path, count):
    original, exam, _ = workspace
    state = original.get("/api/kv?key=state").json()["value"]
    exam["matrix"] = [
        {"topic": "Đọc hiểu", "targets": [count - 2, 1, 1] if count > 2 else [1, 0, 0]}
    ]
    state["exams"] = [exam]
    attempts = 0
    levels = []

    async def model(purpose, body):
        nonlocal attempts, levels
        if purpose == "agent":
            levels = [
                s["level"] for s in json.loads(body["messages"][1]["content"])["matrix"]["slots"]
            ]
            if (
                body["messages"][-1]["role"] == "tool"
                and json.loads(body["messages"][-1]["content"])["ok"]
            ):
                return {"tool_calls": [{"function": {"name": "finish_exam", "arguments": {}}}]}
            attempts += 1
            return {
                "tool_calls": [
                    {
                        "function": {
                            "name": "check_exam",
                            "arguments": {
                                "questions": [
                                    {
                                        "stem": f"Câu fixture thứ {i + 1} cần tìm gì?",
                                        "options": ["Mai", "Nam", "Hà", "Lan"],
                                        "answer": 1 if attempts == 1 else 0,
                                        "explanation": "Mai mở cửa thư viện.",
                                        "solutionSteps": [
                                            "Đọc đoạn nói về thời điểm thư viện mở cửa.",
                                            "Đối chiếu tên người trong đoạn với các lựa chọn.",
                                        ],
                                        "evidenceIds": [0],
                                    }
                                    for i in range(count)
                                ]
                            },
                        }
                    }
                ]
            }
        if purpose == "blind_content_check":
            questions = json.loads(body["messages"][1]["content"])["questions"]
            positions = [
                next(option["index"] for option in q["options"] if option["text"] == "Mai")
                for q in questions
            ]
        else:
            positions = []
        reviews = [
            {
                "ordinal": i,
                "answer": positions[i],
                "observedLevel": levels[i],
                "supported": True,
                "topicMatches": True,
                "uncertain": False,
                "optionVerdicts": [
                    "correct" if idx == positions[i] else "incorrect" for idx in range(4)
                ],
                "duplicateWith": [],
                "duplicateUncertain": False,
                "reason": "Fixture kiểm cơ chế.",
            }
            if purpose == "blind_content_check"
            else {"ordinal": i, "consistent": True, "reason": "Fixture."}
            for i in range(count)
        ]
        return {"content": json.dumps({"reviews": reviews})}

    with TestClient(
        create_app(tmp_path / "sizes", agent_call=model), headers={"Origin": "http://testserver"}
    ) as client:
        client.put("/api/kv", json={"key": "state", "value": state}).raise_for_status()
        base, result = generate(client, exam)
        assert result["status"] == "complete", result
        assert attempts == 2 and len(result["proposal"]["questions"]) == count
        assert sum(q["pointsQ4"] for q in result["proposal"]["questions"]) == 40
        assert client.get("/api/kv?key=state").json()["value"] == state
        saved = client.post(
            base + "/confirm", json={"baseRevision": 1, "teacherConfirmation": True}
        )
        assert saved.status_code == 200, saved.text
        questions = client.get("/api/kv?key=state").json()["value"]["exams"][0]["questions"]
        assert len(questions) == count and sum(q["points"] for q in questions) == 10


def test_matrix_slots_share_remaining_points_and_do_not_merge_same_topic_types():
    from mach_backend.matrix_import import matrix_slots

    rows = [
        {"topic": "A", "type": "mcq", "targets": [2, 0, 0], "pointsQ4": 2},
        {"topic": "A", "type": "essay", "targets": [0, 1, 0]},
        {"topic": "A", "type": "short", "targets": [0, 0, 1]},
    ]
    slots = matrix_slots(rows)
    assert [q.type for q in slots] == ["mcq", "mcq", "essay", "short"]
    assert [q.pointsQ4 for q in slots] == [2, 2, 18, 18]
    assert sum(q.pointsQ4 for q in slots) == 40


@pytest.mark.parametrize(
    "rows",
    [
        [{"topic": "A", "targets": [61, 0, 0]}],
        [{"topic": "A", "targets": [1, 0, 0], "pointsQ4": 39}],
        [
            {"topic": "A", "targets": [2, 0, 0], "pointsQ4": 20},
            {"topic": "B", "targets": [1, 0, 0]},
        ],
        [{"topic": "A", "targets": [1, 0, 0]}, {"topic": "a", "targets": [1, 0, 0]}],
    ],
)
def test_invalid_matrix_cannot_allocate_or_silently_reduce_slots(rows):
    from mach_backend.ai_contract import AIError
    from mach_backend.matrix_import import matrix_slots

    with pytest.raises(AIError):
        matrix_slots(rows)


def test_ambiguous_total_points_column_requires_clarification_instead_of_ignoring_points():
    from mach_backend.matrix_import import parse_table

    assert (
        parse_table(
            [
                ["Chủ đề", "Điểm", "Nhận biết", "Thông hiểu", "Vận dụng"],
                ["Chuyển động", "3", "2", "1", "1"],
            ]
        )
        is None
    )


def workshop_cells(count):
    if count in {21, 22, 40}:
        source = Path(__file__).resolve().parents[2] / "tests/fixtures/gdpt-2018-workshop.json"
        index = {21: 0, 22: 1, 40: 2}[count]
        return json.loads(source.read_text(encoding="utf-8"))["fixtures"][index]["cells"]
    cells = []
    for start in range(0, count, 3):
        index = len(cells)
        cells.append(
            {
                "chapter": f"Chương {index // 4 + 1}",
                "topic": f"Chủ đề {index + 1}",
                "requirement": ("Giải thích và trình bày căn cứ của kết quả. " * 22).strip(),
                "type": ("mcq", "truefalse", "short", "essay")[index % 4],
                "level": (index // 4 + index) % 4,
                "count": min(3, count - start),
                "points": 10 / count,
                "firstOrdinal": start,
            }
        )
    return cells


@pytest.mark.parametrize("count", [20, 21, 22, 40, 50])
def test_workshop_matrix_generation_and_targeted_repair(workspace, tmp_path, count):
    cells = workshop_cells(count)
    by_ordinal = {cell["firstOrdinal"] + i: cell for cell in cells for i in range(cell["count"])}
    generation_batches = []
    repair = False
    failed_review = False

    def assert_cell(row, ordinal):
        cell = by_ordinal[ordinal]
        for field in ("chapter", "topic", "requirement"):
            assert row[field] == cell[field]
        return cell

    async def model(purpose, body):
        nonlocal failed_review
        payload = json.loads(body["messages"][1]["content"])
        if purpose == "agent":
            slots = payload["matrix"]["slots"]
            ordinals = [slot["matrixOrdinal"] for slot in slots]
            generation_batches.append(ordinals)
            mixed = any(slot["type"] != "mcq" for slot in slots)
            questions = []
            for slot, ordinal in zip(slots, ordinals, strict=True):
                cell = assert_cell(slot, ordinal)
                assert (slot["ordinal"], slot["type"], slot["level"]) == (
                    ordinal,
                    cell["type"],
                    cell["level"],
                )
                kind = cell["type"]
                answer = {"mcq": "0", "truefalse": "1010", "short": "42", "essay": ""}[kind]
                options = ["Mai", "Nam", "Hà", "Lan"] if kind in {"mcq", "truefalse"} else []
                question = {
                    "stem": f"Câu {ordinal + 1} lượt {len(generation_batches)}? "
                    + "Dữ kiện từ tình huống minh họa. " * 22,
                    "options": options,
                    "answer": answer if mixed else 0,
                    "explanation": "Giải từng bước theo dữ kiện.",
                    "solutionSteps": [
                        "Xác định yêu cầu và dữ kiện trong câu mẫu.",
                        "Tính kết quả rồi so sánh với đáp án của câu.",
                    ],
                    "evidenceIds": [],
                }
                if mixed:
                    points = {key: slot[key] for key in ("pointsQ4", "points") if key in slot}
                    question["rubric"] = [{"text": "Khớp đáp án theo yêu cầu.", **points}]
                questions.append(question)
            if repair and body["messages"][-1]["role"] == "tool":
                errors = json.loads(body["messages"][-1]["content"])["errors"]
                assert [(e["ordinal"], e["matrixOrdinal"]) for e in errors] == [(0, ordinals[0])]
            return {
                "tool_calls": [
                    {"function": {"name": "check_exam", "arguments": {"questions": questions}}}
                ]
            }

        questions = payload["questions"]
        cells_for_review = [assert_cell(q, q["matrixOrdinal"]) for q in questions]
        mixed = any(cell["type"] != "mcq" for cell in cells_for_review)
        reviews = []
        for row, cell in zip(questions, cells_for_review, strict=True):
            ordinal = row["ordinal"]
            kind = cell["type"]
            if purpose == "blind_content_check":
                if kind == "mcq":
                    position = next(opt["index"] for opt in row["options"] if opt["text"] == "Mai")
                    answer = str(position) if mixed else position
                    verdicts = ["correct" if idx == position else "incorrect" for idx in range(4)]
                else:
                    answer = {"truefalse": "1010", "short": "42", "essay": ""}[kind]
                    verdicts = (
                        ["correct", "incorrect", "correct", "incorrect"]
                        if kind == "truefalse"
                        else []
                    )
                reviews.append(
                    {
                        "ordinal": ordinal,
                        "answer": answer,
                        "observedLevel": cell["level"],
                        "supported": True,
                        "topicMatches": not repair or failed_review,
                        "uncertain": False,
                        "optionVerdicts": verdicts,
                        "duplicateWith": [],
                        "duplicateUncertain": False,
                        "reason": "Đối chiếu fixture.",
                        **({"solution": "Lập luận minh họa."} if mixed else {}),
                    }
                )
                if repair:
                    failed_review = True
            else:
                assert purpose == "explanation_check"
                reviews.append({"ordinal": ordinal, "consistent": True, "reason": "Fixture."})
        return {"content": json.dumps({"reviews": reviews})}

    app = create_app(tmp_path / "workshop", agent_call=model)
    app.state.provider.chunked = True
    original, exam, _ = workspace
    state = original.get("/api/kv?key=state").json()["value"]
    exam_id = exam["id"]
    matrix = [
        {
            "chapter": cell["chapter"],
            "topic": cell["topic"],
            "type": cell["type"],
            "requirements": [
                cell["requirement"] if level == cell["level"] else "" for level in range(4)
            ],
            "targets": [cell["count"] if level == cell["level"] else 0 for level in range(4)],
            "points": cell["points"],
        }
        for cell in cells
    ]
    exam.update(subject="Toán", grade="12", questions=[], matrix=matrix)
    state["exams"] = [exam]
    prefix = f"/api/exams/{exam_id}"
    with TestClient(app, headers={"Origin": "http://testserver"}) as client:
        client.put("/api/kv", json={"key": "state", "value": state}).raise_for_status()
        approved = (
            client.post(
                prefix + "/matrix/approve",
                json={
                    "baseRevision": 1,
                    "sourceMode": "general",
                    "sourceText": "",
                    "sourceName": "Fixture",
                },
            )
            .raise_for_status()
            .json()
        )

        def submit(revision, **extra):
            return client.post(
                prefix + "/proposals/generate",
                headers={"X-PoC-Config": client.get("/api/status").json()["config"]["fingerprint"]},
                json={
                    **approved,
                    "baseRevision": revision,
                    "requestId": str(uuid4()),
                    "consent": True,
                    "requireEvidence": False,
                    **extra,
                },
            )

        def confirm(submission, revision):
            base = prefix + "/proposals/" + submission.raise_for_status().json()["jobId"]
            for _ in range(200):
                result = client.get(base + "/status").raise_for_status().json()
                if result["status"] != "running":
                    break
                time.sleep(0.02)
            assert result["status"] == "complete", result
            response = client.post(
                base + "/confirm", json={"baseRevision": revision, "teacherConfirmation": True}
            )
            return response.raise_for_status().json()

        created = confirm(submit(1), 1)
        snapshot = client.get("/api/kv?key=state").json()["value"]
        saved = snapshot["exams"][0]["questions"]
        assert [ordinal for batch in generation_batches for ordinal in batch] == list(range(count))
        assert len(saved) == count
        assert sum(round(q["points"] * 100) for q in saved) == 1000
        for ordinal, question in enumerate(saved):
            cell = assert_cell(question, ordinal)
            assert (
                question["ordinal"],
                question["type"],
                question["level"],
                question["points"],
            ) == (
                ordinal,
                cell["type"],
                cell["level"],
                cell["points"],
            )
            assert sum(round(step["points"] * 100) for step in question["rubric"]) == round(
                cell["points"] * 100
            )
        if count == 50:
            run = app.state.store.get("matrix-agent-result:" + created["jobId"])["value"]
            assert run["modelCalls"] == 3 * len(generation_batches) > 30
            assert run["budget"]["timeoutSeconds"] > 900
            saved[0]["stemDoc"] = {
                "type": "doc",
                "content": [{"type": "paragraph", "content": [{"type": "text", "text": "a²"}]}],
            }
            saved[0]["source"] = {"quote": "Nguồn giáo viên đã gắn."}
            app.state.store.put("state", snapshot)
            ordinal = 16
            target = {"ordinal": ordinal, "questionId": saved[ordinal]["id"], "questionVersion": 1}
            assert submit(2, repairTarget={**target, "ordinal": ordinal + 1}).status_code == 409
            repair = True
            receipt = confirm(submit(2, repairTarget=target), 2)
            revised = client.get("/api/kv?key=state").json()["value"]["exams"][0]["questions"]
            assert receipt["changedQuestionIds"] == [target["questionId"]]
            assert generation_batches[-2:] == [[ordinal], [ordinal]]
            assert revised[:ordinal] == saved[:ordinal]
            assert revised[ordinal + 1 :] == saved[ordinal + 1 :]
            assert revised[ordinal]["id"] == target["questionId"]
            assert revised[ordinal]["v"] == 2
            assert revised[ordinal]["stem"] != saved[ordinal]["stem"]
            assert_cell(revised[ordinal], ordinal)
            assert submit(3, repairTarget=target).status_code == 409
