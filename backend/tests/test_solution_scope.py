import json
from copy import deepcopy

import pytest
from test_solution_generation import setup_client


def seed(client, state):
    exam = state["exams"][0]
    exam.update(
        subject="Toán",
        grade="6",
        assistantSources=["used"],
        docs=[
            {"id": "used", "version": 1, "pages": [{"number": 1, "text": "Cộng hai số tự nhiên."}]},
            {"id": "unused", "version": 1, "text": "Tài liệu không dùng."},
        ],
    )
    client.app.state.store.put("state", state)


def result():
    return {
        "content": json.dumps(
            {"explanation": "Cộng hai số.", "solutionSteps": ["Tính tổng.", "Kết luận bằng 5."]}
        )
    }


def test_unrelated_edits_during_generation_and_before_confirmation_are_preserved(tmp_path):
    async def call(*_args):
        changed = deepcopy(state)
        exam = changed["exams"][0]
        exam.update(revision=2, chat=[{"role": "user", "text": "Tin mới"}])
        exam["questions"][1]["stem"] = "Câu khác được sửa trong lúc AI giải."
        client.app.state.store.put("state", changed)
        return result()

    client, body, state = setup_client(tmp_path, call)
    seed(client, state)
    with client:
        response = client.post("/api/assistant/solution", json=body)
        assert response.status_code == 200, response.text
        cid = response.json()["confirmationId"]
        current = client.app.state.store.get("state")["value"]
        current["exams"][0]["revision"] = 3
        current["exams"][0]["docs"][1]["text"] = "Đổi tài liệu không dùng."
        client.app.state.store.put("state", current)
        saved = client.post(f"/api/exams/{body['examId']}/edits/{cid}/confirm")
        assert saved.status_code == 200, saved.text
        updated = client.app.state.store.get("state")["value"]["exams"][0]
        assert updated["revision"] == 4
        assert updated["chat"][0]["text"] == "Tin mới"
        assert updated["questions"][1] == current["exams"][0]["questions"][1]
        assert updated["docs"] == current["exams"][0]["docs"]
        assert updated["questions"][0]["solutionSteps"] == ["Tính tổng.", "Kết luận bằng 5."]


@pytest.mark.parametrize("change", ["question", "source", "remove_source", "selection", "grade"])
def test_relevant_changes_still_block_confirmation(tmp_path, change):
    async def call(*_args):
        return result()

    client, body, state = setup_client(tmp_path, call)
    seed(client, state)
    with client:
        proposal = client.post("/api/assistant/solution", json=body).raise_for_status().json()
        current = deepcopy(state)
        exam = current["exams"][0]
        exam["revision"] = 2
        if change == "question":
            exam["questions"][0]["stem"] = "Tính 7+8."
        elif change == "source":
            exam["docs"][0]["pages"][0]["text"] = "Nguồn đã sửa không tăng version."
        elif change == "remove_source":
            exam["docs"].pop(0)
        elif change == "selection":
            exam["assistantSources"] = []
        else:
            exam["grade"] = "12"
        client.app.state.store.put("state", current)
        response = client.post(
            f"/api/exams/{body['examId']}/edits/{proposal['confirmationId']}/confirm"
        )
        assert response.json()["code"] == "stale_snapshot"
        assert client.app.state.store.get("state")["value"] == current


def test_solutions_for_two_questions_can_be_approved_independently(tmp_path):
    async def call(*_args):
        return result()

    client, body, state = setup_client(tmp_path, call)
    seed(client, state)
    with client:
        one = client.post("/api/assistant/solution", json=body).raise_for_status().json()
        second_body = {**body, "questionId": state["exams"][0]["questions"][1]["id"]}
        two = client.post("/api/assistant/solution", json=second_body).raise_for_status().json()
        for item in (one, two):
            res = client.post(f"/api/exams/{body['examId']}/edits/{item['confirmationId']}/confirm")
            assert res.status_code == 200, res.text
        updated = client.app.state.store.get("state")["value"]["exams"][0]
        assert updated["revision"] == 3
        assert all(q["v"] == 2 and len(q["solutionSteps"]) == 2 for q in updated["questions"])
        assert len(updated["history"]) == 2


@pytest.mark.parametrize("dependency", ["passage", "data"])
def test_linked_passage_or_data_change_invalidates_solution(tmp_path, dependency):
    async def call(*_args):
        return result()

    client, body, state = setup_client(tmp_path, call)
    seed(client, state)
    exam = state["exams"][0]
    if dependency == "passage":
        exam["questions"][0]["passageId"] = "p1"
        exam["passages"] = [{"id": "p1", "text": "Ngữ liệu gốc."}]
    else:
        exam["questions"][0]["dataLinked"] = True
        exam["data"] = [{"value": 5}]
    client.app.state.store.put("state", state)
    with client:
        proposal = client.post("/api/assistant/solution", json=body).raise_for_status().json()
        changed = deepcopy(state)
        if dependency == "passage":
            changed["exams"][0]["passages"][0]["text"] = "Ngữ liệu thay đổi."
        else:
            changed["exams"][0]["data"][0]["value"] = 9
        client.app.state.store.put("state", changed)
        response = client.post(
            f"/api/exams/{body['examId']}/edits/{proposal['confirmationId']}/confirm"
        )
        assert response.json()["code"] == "stale_snapshot"
        assert client.app.state.store.get("state")["value"] == changed
