"""Kiểm thử Wave 5: sao lưu và khôi phục nguyên vẹn studio_artifacts & notebook_chat_turns."""

from __future__ import annotations

import base64
import io
import json
import sqlite3
from copy import deepcopy
from pathlib import Path
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from mach_backend.local_workspace import create_app
from mach_backend.notebook_chat import (
    list_owner_chat_turns,
    validate_and_restore_chat_turns,
)
from mach_backend.studio_artifacts import (
    list_owner_studio_artifacts,
    validate_and_restore_studio_artifacts,
)
from mach_backend.team_workspace import create_team_app
from mach_backend.workspace_backup import export_workspace_backup, export_workspace_extras, restore

ORIGIN = {"Origin": "http://testserver"}
PASSWORD = "mat-khau-chi-dung-test"


def _png_data_url(color: str = "white") -> str:
    buf = io.BytesIO()
    Image.new("RGB", (2, 2), color).save(buf, "PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def _seed_exam_with_studio_and_turns(
    client: TestClient,
    *,
    file_id: str = "doc-img-1",
    file_color: str = "white",
) -> tuple[str, dict[str, Any]]:
    exam_id = str(uuid4())
    png_url = _png_data_url(file_color)
    client.put(
        "/api/kv",
        headers={"If-Match": "0"},
        json={"key": f"file:{file_id}", "value": png_url},
    ).raise_for_status()

    source_doc = {
        "id": "src-quang-hop-w5",
        "sourceId": "src-quang-hop-w5",
        "fileId": file_id,
        "name": "SGK Sinh 11 — Quang hợp",
        "version": 2,
        "kind": "teacher_upload",
        "origin": "teacher_upload",
        "pages": [
            {
                "number": 1,
                "title": "Pha sáng quang hợp",
                "text": (
                    "Quang hợp diễn ra ở lục lạp. Pha sáng xảy ra tại màng tilacoit, "
                    "tạo ra ATP, NADPH và giải phóng khí O2 từ quá trình quang phân li nước."
                ),
            },
            {
                "number": 2,
                "title": "Pha tối quang hợp",
                "text": (
                    "Chu trình Calvin diễn ra tại chất nền stroma của lục lạp, "
                    "sử dụng ATP và NADPH để cố định CO2 thành cacbohidrat."
                ),
            },
        ],
    }
    exam = {
        "id": exam_id,
        "revision": 1,
        "title": "Đề Sinh 11 — Quang hợp Wave 5",
        "subject": "Sinh học",
        "grade": "11",
        "minutes": 45,
        "docs": [source_doc],
        "questions": [
            {
                "id": str(uuid4()),
                "v": 1,
                "type": "mcq",
                "level": 0,
                "points": 1.0,
                "stem": "Pha sáng quang hợp diễn ra ở đâu?",
                "options": ["Màng tilacoit", "Chất nền stroma", "Ti thể", "Nhân tế bào"],
                "answer": 0,
                "answerKnown": True,
                "explanation": "Pha sáng xảy ra tại màng tilacoit của lục lạp.",
            }
        ],
        "matrix": [{"topic": "Quang hợp", "targets": [1, 0, 0, 0]}],
        "history": [],
        "undo": [],
        "redo": [],
        "chat": [],
        "data": [],
        "quote": {"text": "", "versions": []},
    }
    client.put(
        "/api/kv",
        headers={"If-Match": "0"},
        json={"key": "state", "value": {"exams": [exam], "prefs": [], "current": exam_id}},
    ).raise_for_status()

    selected_ref = [
        {"id": source_doc["id"], "name": source_doc["name"], "version": 2, "fileId": file_id}
    ]
    for kind, title in (
        ("study_guide", "Đề cương Quang hợp"),
        ("flashcards", "Thẻ hỏi đáp Quang hợp"),
        ("draft_quiz", "Trắc nghiệm nháp Quang hợp"),
    ):
        res = client.post(
            f"/api/exams/{exam_id}/studio",
            json={
                "kind": kind,
                "title": title,
                "selectedSources": selected_ref,
                "count": 2,
            },
        )
        assert res.status_code == 201, res.text

    chat_res = client.post(
        "/api/assistant/chat",
        json={
            "examId": exam_id,
            "turnId": "turn-w5-1",
            "text": "Pha sáng quang hợp tại màng tilacoit tạo ra những sản phẩm nào?",
            "consent": True,
            "sourceSendConsent": True,
            "selectedSources": [
                {
                    "id": source_doc["id"],
                    "name": source_doc["name"],
                    "version": 2,
                    "kind": "teacher_upload",
                    "fileId": file_id,
                }
            ],
        },
    )
    assert chat_res.status_code == 200, chat_res.text

    miss_res = client.post(
        "/api/assistant/chat",
        json={
            "examId": exam_id,
            "turnId": "turn-w5-2",
            "text": "Hô hấp kị khí ở nấm men tạo ra axit lactic hay etanol?",
            "consent": True,
            "sourceSendConsent": True,
            "selectedSources": [
                {
                    "id": source_doc["id"],
                    "name": source_doc["name"],
                    "version": 2,
                    "kind": "teacher_upload",
                    "fileId": file_id,
                }
            ],
        },
    )
    assert miss_res.status_code == 200, miss_res.text
    return exam_id, exam


async def _mock_agent(purpose: str, body: dict[str, Any]) -> dict[str, Any]:
    _ = purpose
    payload = json.loads(body["messages"][1]["content"])
    frags = [
        item
        for item in payload.get("context", [])
        if isinstance(item, dict) and item.get("kind") == "source-fragment"
    ]
    if not frags:
        return {
            "content": json.dumps(
                {
                    "message": (
                        "Trong bộ nguồn đang chọn chưa có bằng chứng cho nội dung này; "
                        "không suy đoán ngoài nguồn."
                    )
                },
                ensure_ascii=False,
            )
        }
    return {
        "content": json.dumps(
            {"message": "Theo nguồn đang chọn [1], pha sáng tạo ATP, NADPH và O2."},
            ensure_ascii=False,
        )
    }


def test_full_backup_preview_restore_roundtrips_studio_and_chat_turns(tmp_path: Path):
    src_app = create_app(tmp_path / "src", agent_call=_mock_agent)
    dst_app = create_app(tmp_path / "dst", agent_call=_mock_agent)

    with (
        TestClient(src_app, headers=ORIGIN) as src,
        TestClient(dst_app, headers=ORIGIN) as dst,
    ):
        exam_id, _ = _seed_exam_with_studio_and_turns(src)

        exported_res = src.get("/api/workspace/backup")
        assert exported_res.status_code == 200, exported_res.text
        backup = exported_res.json()
        assert len(backup["studioArtifacts"]) == 3
        assert {a["kind"] for a in backup["studioArtifacts"]} == {
            "study_guide",
            "flashcards",
            "draft_quiz",
        }
        assert len(backup["notebookChatTurns"]) == 2
        assert backup["notebookChatTurns"][0]["citations"]
        assert backup["notebookChatTurns"][1]["missing_evidence"] is True

        extras_res = src.get("/api/workspace/backup/extras")
        assert extras_res.status_code == 200, extras_res.text
        assert extras_res.headers.get("cache-control") == "no-store"
        extras = extras_res.json()
        assert set(extras.keys()) == {
            "studioArtifacts",
            "notebookChatTurns",
            "examCampaigns",
            "teacherReminders",
        }
        assert extras["studioArtifacts"] == backup["studioArtifacts"]
        assert extras["notebookChatTurns"] == backup["notebookChatTurns"]

        preview_res = dst.post("/api/workspace/restore/preview", json=backup)
        assert preview_res.status_code == 200, preview_res.text
        preview = preview_res.json()
        assert preview["studioArtifacts"] == 3
        assert preview["notebookChatTurns"] == 2

        # Preview tuyệt đối không ghi dữ liệu trước khi bấm khôi phục
        assert dst.get("/api/workspace/backup/extras").json()["studioArtifacts"] == []
        assert dst.get("/api/workspace/backup/extras").json()["notebookChatTurns"] == []

        restore_res = dst.post(
            "/api/workspace/restore",
            json=backup,
            headers={"If-Match": str(preview["revision"])},
        )
        assert restore_res.status_code == 200, restore_res.text

        dst_studio = dst.get(f"/api/exams/{exam_id}/studio").json()["artifacts"]
        assert len(dst_studio) == 3
        assert [a["id"] for a in dst_studio] == [a["id"] for a in backup["studioArtifacts"]]
        assert [a["kind"] for a in dst_studio] == ["study_guide", "flashcards", "draft_quiz"]
        draft_quiz = next(a for a in dst_studio if a["kind"] == "draft_quiz")
        applied_quiz = dst.post(
            f"/api/exams/{exam_id}/studio/{draft_quiz['id']}/apply-quiz",
            json={"selectedIndices": [0], "expectedRevision": 1},
        )
        assert applied_quiz.status_code == 200, applied_quiz.text
        assert applied_quiz.json()["addedCount"] == 1

        dst_turns = dst.get(f"/api/exams/{exam_id}/chat/history").json()["turns"]
        assert [t["turnId"] for t in dst_turns] == ["turn-w5-1", "turn-w5-2"]
        assert dst_turns[0]["citations"][0]["sourceId"] == "src-quang-hop-w5"
        assert dst_turns[0]["missingEvidence"] is False
        assert dst_turns[1]["citations"] == []
        assert dst_turns[1]["missingEvidence"] is True


def test_full_restore_of_legacy_backup_clears_orphaned_studio_and_turns(tmp_path: Path):
    app = create_app(tmp_path / "workspace", agent_call=_mock_agent)
    with TestClient(app, headers=ORIGIN) as client:
        exam_id, exam = _seed_exam_with_studio_and_turns(client)
        rev = client.get("/api/kv?key=state").json()["revision"]
        assert len(client.get(f"/api/exams/{exam_id}/studio").json()["artifacts"]) == 3
        assert len(client.get(f"/api/exams/{exam_id}/chat/history").json()["turns"]) == 2

        legacy_exam_id = str(uuid4())
        legacy_backup = {
            "format": "tro-ly-soan-de",
            "version": 1,
            "state": {
                "current": legacy_exam_id,
                "exams": [{**exam, "id": legacy_exam_id, "docs": [], "title": "Đề cũ"}],
                "prefs": [],
            },
            "files": {},
        }
        prev = client.post("/api/workspace/restore/preview", json=legacy_backup)
        assert prev.status_code == 200, prev.text
        assert "studioArtifacts" not in prev.json()
        assert "notebookChatTurns" not in prev.json()

        restored = client.post(
            "/api/workspace/restore",
            json=legacy_backup,
            headers={"If-Match": str(rev)},
        )
        assert restored.status_code == 200, restored.text

        extras = client.get("/api/workspace/backup/extras").json()
        assert extras["studioArtifacts"] == []
        assert extras["notebookChatTurns"] == []
        with client.app.state.store.connect() as db:
            assert list_owner_studio_artifacts(db, "local") == []
            assert list_owner_chat_turns(db, "local") == []


def test_full_restore_accepts_studio_and_turns_for_trashed_exam(tmp_path: Path):
    src_app = create_app(tmp_path / "src", agent_call=_mock_agent)
    dst_app = create_app(tmp_path / "dst", agent_call=_mock_agent)
    with (
        TestClient(src_app, headers=ORIGIN) as src,
        TestClient(dst_app, headers=ORIGIN) as dst,
    ):
        trashed_id, trashed_exam = _seed_exam_with_studio_and_turns(src)
        active_id = str(uuid4())
        active_exam = {**trashed_exam, "id": active_id, "title": "Đề đang mở", "docs": []}
        backup = src.get("/api/workspace/backup").json()
        backup["state"] = {
            "current": active_id,
            "exams": [active_exam],
            "trash": [{**trashed_exam, "deletedAt": 1700000000000}],
            "prefs": [],
        }

        prev = dst.post("/api/workspace/restore/preview", json=backup)
        assert prev.status_code == 200, prev.text
        assert prev.json()["studioArtifacts"] == 3
        assert prev.json()["notebookChatTurns"] == 2

        applied = dst.post(
            "/api/workspace/restore",
            json=backup,
            headers={"If-Match": str(prev.json()["revision"])},
        )
        assert applied.status_code == 200, applied.text
        extras = dst.get("/api/workspace/backup/extras").json()
        assert len(extras["studioArtifacts"]) == 3
        assert all(a["exam_id"] == trashed_id for a in extras["studioArtifacts"])
        assert len(extras["notebookChatTurns"]) == 2
        assert all(t["exam_id"] == trashed_id for t in extras["notebookChatTurns"])


def test_batch_restore_new_collision_remap_skip_and_file_remap(tmp_path: Path):
    src_app = create_app(tmp_path / "src", agent_call=_mock_agent)
    dst_app = create_app(tmp_path / "dst", agent_call=_mock_agent)

    with (
        TestClient(src_app, headers=ORIGIN) as src,
        TestClient(dst_app, headers=ORIGIN) as dst,
    ):
        src_exam_id, src_exam = _seed_exam_with_studio_and_turns(
            src, file_id="shared-file", file_color="white"
        )
        src_backup = src.get("/api/workspace/backup").json()

        # Cho studio_artifacts[0].sources & turn[0] mang fileId='shared-file' để kiểm file_remap
        studio_items = deepcopy(src_backup["studioArtifacts"])
        studio_items[0]["sources"][0]["fileId"] = "shared-file"
        turn_items = deepcopy(src_backup["notebookChatTurns"])
        turn_items[0]["selected_sources"][0]["fileId"] = "shared-file"
        turn_items[0]["citations"][0]["fileId"] = "shared-file"

        # 1) Ở dst, tạo file cùng key 'shared-file' nhưng nội dung khác để kích hoạt file_remap
        dst.put(
            "/api/kv",
            headers={"If-Match": "0"},
            json={"key": "file:shared-file", "value": _png_data_url("black")},
        ).raise_for_status()

        batch_new = {
            "format": "tro-ly-soan-de-batch",
            "version": 1,
            "exams": [src_exam],
            "files": src_backup["files"],
            "studioArtifacts": studio_items,
            "notebookChatTurns": turn_items,
        }
        prev_new = dst.post("/api/workspace/restore/preview", json=batch_new)
        assert prev_new.status_code == 200, prev_new.text
        assert prev_new.json()["studioArtifacts"] == 3
        assert prev_new.json()["notebookChatTurns"] == 2

        res_new = dst.post(
            "/api/workspace/restore",
            json=batch_new,
            headers={"If-Match": str(prev_new.json()["revision"])},
        )
        assert res_new.status_code == 200, res_new.text
        body_new = res_new.json()
        assert body_new["importedExams"] == 1
        remapped_file_id = body_new["fileRemap"]["shared-file"]
        assert remapped_file_id != "shared-file"

        dst_studio = dst.get(f"/api/exams/{src_exam_id}/studio").json()["artifacts"]
        assert len(dst_studio) == 3
        assert dst_studio[0]["sources"][0]["fileId"] == remapped_file_id
        dst_turns = dst.get(f"/api/exams/{src_exam_id}/chat/history").json()["turns"]
        assert dst_turns[0]["selectedSources"][0]["fileId"] == remapped_file_id
        assert dst_turns[0]["citations"][0]["fileId"] == remapped_file_id

        # 2) Trùng UUID đề KHÔNG bật skipDuplicateIds -> cấp UUID mới cho đề, studio & turns
        batch_dup = {
            "format": "tro-ly-soan-de-batch",
            "version": 1,
            "exams": [{**src_exam, "title": "Đề Quang hợp (Bản nhập trùng)"}],
            "files": src_backup["files"],
            "studioArtifacts": studio_items,
            "notebookChatTurns": turn_items,
        }
        prev_dup = dst.post("/api/workspace/restore/preview", json=batch_dup)
        assert prev_dup.status_code == 200, prev_dup.text
        assert prev_dup.json()["studioArtifacts"] == 3
        assert prev_dup.json()["notebookChatTurns"] == 2

        res_dup = dst.post(
            "/api/workspace/restore",
            json=batch_dup,
            headers={"If-Match": str(prev_dup.json()["revision"])},
        )
        assert res_dup.status_code == 200, res_dup.text
        dup_body = res_dup.json()
        assert dup_body["importedExams"] == 1
        cloned_exam = next(
            e for e in dup_body["state"]["exams"] if e["title"] == "Đề Quang hợp (Bản nhập trùng)"
        )
        cloned_exam_id = cloned_exam["id"]
        assert cloned_exam_id != src_exam_id

        orig_studio = dst.get(f"/api/exams/{src_exam_id}/studio").json()["artifacts"]
        cloned_studio = dst.get(f"/api/exams/{cloned_exam_id}/studio").json()["artifacts"]
        assert len(orig_studio) == 3
        assert len(cloned_studio) == 3
        assert {a["id"] for a in orig_studio}.isdisjoint({a["id"] for a in cloned_studio})
        assert {a["kind"] for a in cloned_studio} == {"study_guide", "flashcards", "draft_quiz"}

        orig_turns = dst.get(f"/api/exams/{src_exam_id}/chat/history").json()["turns"]
        cloned_turns = dst.get(f"/api/exams/{cloned_exam_id}/chat/history").json()["turns"]
        assert len(orig_turns) == 2
        assert len(cloned_turns) == 2
        assert [t["turnId"] for t in cloned_turns] == ["turn-w5-1", "turn-w5-2"]

        # 3) Nhập trùng UUID đề VỚI skipDuplicateIds=True -> bỏ qua đề + studio + turns tương ứng
        batch_skip = {**batch_dup, "skipDuplicateIds": True}
        prev_skip = dst.post("/api/workspace/restore/preview", json=batch_skip)
        assert prev_skip.status_code == 200, prev_skip.text
        assert "studioArtifacts" not in prev_skip.json()
        assert "notebookChatTurns" not in prev_skip.json()

        res_skip = dst.post(
            "/api/workspace/restore",
            json=batch_skip,
            headers={"If-Match": str(prev_skip.json()["revision"])},
        )
        assert res_skip.status_code == 200, res_skip.text
        assert res_skip.json()["importedExams"] == 0
        assert res_skip.json()["skippedExams"] == 1
        extras_after_skip = dst.get("/api/workspace/backup/extras").json()
        assert len(extras_after_skip["studioArtifacts"]) == 6
        assert len(extras_after_skip["notebookChatTurns"]) == 4


def _valid_backup_with_studio_and_turn() -> tuple[dict[str, Any], str, str]:
    exam_id = str(uuid4())
    art_id = str(uuid4())
    exam = {
        "id": exam_id,
        "revision": 1,
        "title": "Đề kiểm thử rollback",
        "subject": "Toán",
        "grade": "10",
        "questions": [
            {
                "id": str(uuid4()),
                "type": "mcq",
                "level": 0,
                "stem": "1 + 1 = ?",
                "options": ["1", "2", "3", "4"],
                "answer": 1,
                "points": 1.0,
            }
        ],
        "docs": [],
        "matrix": [],
        "history": [],
        "undo": [],
        "redo": [],
        "chat": [],
        "data": [],
        "quote": {"text": "", "versions": []},
    }
    backup = {
        "format": "tro-ly-soan-de",
        "version": 1,
        "state": {"current": exam_id, "exams": [exam], "prefs": []},
        "files": {},
        "studioArtifacts": [
            {
                "id": art_id,
                "exam_id": exam_id,
                "kind": "study_guide",
                "title": "Đề cương hợp lệ",
                "payload": {"content": "Nội dung ôn tập", "sections": []},
                "sources": [{"sourceId": "s1", "name": "Nguồn", "version": 1}],
                "created_at": 100.0,
                "updated_at": 100.0,
            }
        ],
        "notebookChatTurns": [
            {
                "turn_id": "turn-ok",
                "exam_id": exam_id,
                "user_text": "Hỏi hợp lệ?",
                "assistant_message": "Trả lời hợp lệ [1].",
                "selected_sources": [{"sourceId": "s1", "sourceName": "Nguồn"}],
                "citations": [{"index": 1, "marker": "[1]", "sourceId": "s1"}],
                "missing_evidence": False,
                "created_at": 200.0,
            }
        ],
    }
    return backup, exam_id, art_id


@pytest.mark.parametrize(
    "mutator",
    [
        lambda b, _eid, _aid: b["studioArtifacts"][0].update(id="not-a-uuid"),
        lambda b, _eid, _aid: b["studioArtifacts"].append(deepcopy(b["studioArtifacts"][0])),
        lambda b, _eid, _aid: b["studioArtifacts"][0].update(kind="invalid_kind"),
        lambda b, _eid, _aid: b["studioArtifacts"][0].update(title="   "),
        lambda b, _eid, _aid: b["studioArtifacts"][0].update(title="A" * 201),
        lambda b, _eid, _aid: b["studioArtifacts"][0].update(payload={"content": "   "}),
        lambda b, _eid, _aid: b["studioArtifacts"][0].update(
            kind="flashcards", payload={"items": [{"front": "Hỏi", "back": ""}]}
        ),
        lambda b, _eid, _aid: b["studioArtifacts"][0].update(
            kind="draft_quiz",
            payload={"questions": [{"stem": "Q?", "options": ["A", "A"], "answer": 0}]},
        ),
        lambda b, _eid, _aid: b["studioArtifacts"][0].update(sources="not-a-list"),
        lambda b, _eid, _aid: b["studioArtifacts"][0].update(sources=[{} for _ in range(101)]),
        lambda b, _eid, _aid: b["studioArtifacts"][0].update(created_at=True),
        lambda b, _eid, _aid: b["studioArtifacts"][0].update(created_at=0),
        lambda b, _eid, _aid: b["studioArtifacts"][0].update(created_at=500.0, updated_at=100.0),
        lambda b, _eid, _aid: b["studioArtifacts"][0].update(exam_id=str(uuid4())),
        lambda b, _eid, _aid: b["notebookChatTurns"][0].update(turn_id=" "),
        lambda b, _eid, _aid: b["notebookChatTurns"][0].update(turn_id="t" * 129),
        lambda b, _eid, _aid: b["notebookChatTurns"].append(deepcopy(b["notebookChatTurns"][0])),
        lambda b, _eid, _aid: b["notebookChatTurns"][0].update(exam_id=""),
        lambda b, _eid, _aid: b["notebookChatTurns"][0].update(exam_id=str(uuid4())),
        lambda b, _eid, _aid: b["notebookChatTurns"][0].update(user_text=""),
        lambda b, _eid, _aid: b["notebookChatTurns"][0].update(user_text="x" * 20001),
        lambda b, _eid, _aid: b["notebookChatTurns"][0].update(assistant_message=""),
        lambda b, _eid, _aid: b["notebookChatTurns"][0].update(assistant_message="y" * 60001),
        lambda b, _eid, _aid: b["notebookChatTurns"][0].update(selected_sources=["bad"]),
        lambda b, _eid, _aid: b["notebookChatTurns"][0].update(citations={"bad": 1}),
        lambda b, _eid, _aid: b["notebookChatTurns"][0].update(missing_evidence=0),
        lambda b, _eid, _aid: b["notebookChatTurns"][0].update(created_at=False),
        lambda b, _eid, _aid: b["notebookChatTurns"][0].update(created_at=-1.0),
    ],
)
def test_invalid_studio_or_turns_returns_409_and_rolls_back_atomically(
    tmp_path: Path,
    mutator: Any,
):
    app = create_app(tmp_path / "app", agent_call=_mock_agent)
    with TestClient(app, headers=ORIGIN) as client:
        existing_exam_id, _ = _seed_exam_with_studio_and_turns(client)
        before_state = client.get("/api/kv?key=state").json()
        before_extras = client.get("/api/workspace/backup/extras").json()

        bad_backup, eid, aid = _valid_backup_with_studio_and_turn()
        mutator(bad_backup, eid, aid)

        for path in ("/api/workspace/restore/preview", "/api/workspace/restore"):
            res = client.post(
                path,
                json=bad_backup,
                headers={"If-Match": str(before_state["revision"])},
            )
            assert res.status_code == 409, res.text
            assert res.json()["code"] == "invalid_backup"

        assert client.get("/api/kv?key=state").json() == before_state
        assert client.get("/api/workspace/backup/extras").json() == before_extras
        assert len(client.get(f"/api/exams/{existing_exam_id}/studio").json()["artifacts"]) == 3
        assert len(client.get(f"/api/exams/{existing_exam_id}/chat/history").json()["turns"]) == 2


def test_failed_file_write_rolls_back_studio_and_chat_turns_together(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
):
    app = create_app(tmp_path / "app", agent_call=_mock_agent)
    with TestClient(app, headers=ORIGIN) as client:
        _seed_exam_with_studio_and_turns(client)
        store = client.app.state.store
        before_state = store.get("state")
        before_extras = export_workspace_extras(store)
        assert len(before_extras["studioArtifacts"]) == 3
        assert len(before_extras["notebookChatTurns"]) == 2

        new_backup, eid, _ = _valid_backup_with_studio_and_turn()
        new_backup["state"]["exams"][0]["undo"] = [
            {"label": "Ảnh mới", "state": {"fileId": "img-fail"}}
        ]
        new_backup["files"] = {"img-fail": _png_data_url("red")}

        original_put = store.put

        def fail_on_file(key: str, *args: Any, **kwargs: Any) -> int:
            if key.startswith("file:"):
                raise OSError("Lỗi ghi tệp giả lập để kiểm rollback")
            return original_put(key, *args, **kwargs)

        monkeypatch.setattr(store, "put", fail_on_file)
        with pytest.raises(OSError):
            restore(store, new_backup, before_state["revision"])

        assert store.get("state") == before_state
        assert store.get("file:img-fail")["value"] is None
        assert export_workspace_extras(store) == before_extras
        # Kiểm cả trường hợp exam mới không lọt vào DB
        assert all(a["exam_id"] != eid for a in export_workspace_extras(store)["studioArtifacts"])


def test_direct_validators_idempotency_conflicts_and_cross_owner_protection():
    with sqlite3.connect(":memory:") as db:
        eid = str(uuid4())
        art_id = str(uuid4())
        studio_item = {
            "id": art_id,
            "exam_id": eid,
            "kind": "study_guide",
            "title": "Đề cương A",
            "payload": {"content": "Nội dung A", "sections": []},
            "sources": [{"sourceId": "s1", "name": "S1", "version": 1}],
            "created_at": 10.0,
            "updated_at": 10.0,
        }
        turn_item = {
            "turn_id": "t-1",
            "exam_id": eid,
            "user_text": "Hỏi?",
            "assistant_message": "Đáp [1].",
            "selected_sources": [{"sourceId": "s1"}],
            "citations": [{"index": 1, "sourceId": "s1"}],
            "missing_evidence": False,
            "created_at": 20.0,
        }
        assert validate_and_restore_studio_artifacts(db, "owner-a", [studio_item]) == 1
        assert validate_and_restore_chat_turns(db, "owner-a", [turn_item]) == 1

        # Idempotent merge khi giống hệt
        assert validate_and_restore_studio_artifacts(db, "owner-a", [studio_item]) == 1
        assert validate_and_restore_chat_turns(db, "owner-a", [turn_item]) == 1

        # Trùng ID nhưng khác nội dung -> ValueError
        with pytest.raises(ValueError):
            validate_and_restore_studio_artifacts(
                db, "owner-a", [{**studio_item, "title": "Đề cương B"}]
            )
        with pytest.raises(ValueError):
            validate_and_restore_chat_turns(
                db, "owner-a", [{**turn_item, "assistant_message": "Đáp khác"}]
            )

        # replace_owner trên owner-b trùng PK với owner-a -> ValueError và KHÔNG xóa dữ liệu owner-a
        with pytest.raises(ValueError):
            validate_and_restore_studio_artifacts(db, "owner-b", [studio_item], replace_owner=True)
        assert len(list_owner_studio_artifacts(db, "owner-a")) == 1

        # Quá giới hạn số lượng
        with pytest.raises(ValueError):
            validate_and_restore_studio_artifacts(db, "owner-a", [studio_item] * 5001)
        with pytest.raises(ValueError):
            validate_and_restore_chat_turns(db, "owner-a", [turn_item] * 20001)

        # Kiểm chặt toàn bộ trước khi ghi: phần tử 0 hợp lệ, phần tử 1 lỗi -> không ghi DB
        fresh_eid = str(uuid4())
        fresh_art_id = str(uuid4())
        with pytest.raises(ValueError):
            validate_and_restore_studio_artifacts(
                db,
                "owner-c",
                [
                    {**studio_item, "id": fresh_art_id, "exam_id": fresh_eid},
                    {**studio_item, "id": "bad-uuid", "exam_id": fresh_eid},
                ],
                replace_owner=True,
            )
        assert list_owner_studio_artifacts(db, "owner-c") == []
        with pytest.raises(ValueError):
            validate_and_restore_chat_turns(
                db,
                "owner-c",
                [
                    {**turn_item, "turn_id": "t-ok", "exam_id": fresh_eid},
                    {**turn_item, "turn_id": "", "exam_id": fresh_eid},
                ],
                replace_owner=True,
            )
        assert list_owner_chat_turns(db, "owner-c") == []


def test_team_workspace_backup_and_extras_auth_and_owner_isolation(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setenv("MACH_TEAM_ADMIN_PASSWORD", PASSWORD)
    app = create_team_app(tmp_path, agent_call=_mock_agent)
    accounts = app.state.accounts
    admin = accounts.administrator()
    assert admin is not None
    member = accounts.create(
        "teacher-b@example.test",
        PASSWORD,
        "Giáo viên B",
        accounts.invite(email="teacher-b@example.test"),
    )

    with TestClient(app, headers=ORIGIN) as guest:
        assert guest.get("/api/workspace/backup").status_code == 401
        assert guest.get("/api/workspace/backup/extras").status_code == 401

    with (
        TestClient(app, headers=ORIGIN) as client_a,
        TestClient(app, headers=ORIGIN) as client_b,
    ):
        client_a.post(
            "/api/account/login", json={"email": admin["email"], "password": PASSWORD}
        ).raise_for_status()
        client_b.post(
            "/api/account/login", json={"email": member["email"], "password": PASSWORD}
        ).raise_for_status()

        exam_a, _ = _seed_exam_with_studio_and_turns(client_a, file_id="a-file")
        exam_b = str(uuid4())
        client_b.put(
            "/api/kv",
            headers={"If-Match": "0"},
            json={
                "key": "state",
                "value": {
                    "current": exam_b,
                    "exams": [
                        {
                            "id": exam_b,
                            "revision": 1,
                            "title": "Đề riêng B",
                            "docs": [
                                {
                                    "id": "src-b",
                                    "name": "Nguồn riêng B",
                                    "version": 1,
                                    "kind": "teacher_upload",
                                    "origin": "teacher_upload",
                                    "pages": [
                                        {
                                            "number": 1,
                                            "text": (
                                                "Định luật Ôm phát biểu cường độ dòng điện tỉ lệ "
                                                "thuận với hiệu điện thế đặt vào hai đầu đoạn mạch."
                                            ),
                                        }
                                    ],
                                }
                            ],
                            "questions": [],
                        }
                    ],
                    "prefs": [],
                },
            },
        ).raise_for_status()
        client_b.post(
            f"/api/exams/{exam_b}/studio",
            json={
                "kind": "study_guide",
                "title": "Học liệu riêng B",
                "selectedSources": [{"id": "src-b", "name": "Nguồn riêng B", "version": 1}],
            },
        ).raise_for_status()

        backup_a = client_a.get("/api/workspace/backup").json()
        extras_a = client_a.get("/api/workspace/backup/extras").json()
        backup_b = client_b.get("/api/workspace/backup").json()
        extras_b = client_b.get("/api/workspace/backup/extras").json()

        assert len(backup_a["studioArtifacts"]) == 3
        assert len(backup_a["notebookChatTurns"]) == 2
        assert extras_a["studioArtifacts"] == backup_a["studioArtifacts"]
        assert extras_a["notebookChatTurns"] == backup_a["notebookChatTurns"]

        assert len(backup_b["studioArtifacts"]) == 1
        assert backup_b["studioArtifacts"][0]["title"] == "Học liệu riêng B"
        assert backup_b["notebookChatTurns"] == []
        assert extras_b["studioArtifacts"] == backup_b["studioArtifacts"]
        assert extras_b["notebookChatTurns"] == []

        # Đảm bảo không rò chéo giữa kho A và kho B
        assert all(a["exam_id"] == exam_a for a in extras_a["studioArtifacts"])
        assert all(t["exam_id"] == exam_a for t in extras_a["notebookChatTurns"])
        assert all(a["exam_id"] == exam_b for a in extras_b["studioArtifacts"])

        # Sai X-Workspace-Context trên /extras bị chặn 409
        stale_res = client_b.get(
            "/api/workspace/backup/extras",
            headers={"X-Workspace-Context": f"team:{admin['id']}"},
        )
        assert stale_res.status_code == 409
        assert stale_res.json()["code"] == "workspace_context_changed"

        # Kiểm export_workspace_backup trực tiếp trên store của owner A giữ đủ studio & turns
        store_a = app.state.workspaces[admin["id"]].state.store
        direct_a = export_workspace_backup(store_a)
        assert len(direct_a["studioArtifacts"]) == 3
        assert len(direct_a["notebookChatTurns"]) == 2
