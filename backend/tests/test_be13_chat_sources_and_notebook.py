"""Kiểm thử BE13: hỏi đáp bám bộ nguồn từng lượt, trích dẫn [1]/[2] & thiếu bằng chứng."""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from mach_backend.local_workspace import create_app
from mach_backend.notebook_chat import (
    ensure_chat_turns_schema,
    list_chat_turns,
    prepare_turn_source_grounding,
    save_chat_turn,
)

ORIGIN = {"Origin": "http://testserver"}


def test_chat_cites_persisted_document_body_not_client_preview_or_title():
    doc = {
        "id": "book",
        "name": "Generative Deep Learning",
        "version": 1,
        "pages": [
            {"number": 1, "text": "Second Edition David Foster Foreword by Karl Friston"},
            {"number": 2, "text": "Mạng nơ-ron học biểu diễn qua nhiều tầng xử lý dữ liệu."},
        ],
    }
    request = [
        {
            "id": "book",
            "name": doc["name"],
            "pages": [
                {"number": 1, "text": "Mạng nơ-ron học biểu diễn qua nhiều tầng xử lý dữ liệu."}
            ],
        }
    ]
    grounded = prepare_turn_source_grounding(
        "Mạng nơ-ron học biểu diễn như thế nào?",
        request,
        exam_docs_by_id={"book": doc},
        status_map=None,
        strict_teacher=False,
        source_send_consent=True,
        fallback_consent=False,
    )
    assert grounded["citations"][0]["page"] == 2
    assert grounded["contextFragments"][0]["excerpt"] == grounded["citations"][0]["excerpt"]


@pytest.mark.parametrize("already_renamed", [False, True])
def test_reopen_chat_history_after_interrupted_migration(tmp_path, already_renamed):
    path = tmp_path / "chat.db"
    with sqlite3.connect(path) as db:
        db.execute("""CREATE TABLE notebook_chat_turns (
            turn_id TEXT PRIMARY KEY, owner_id TEXT, exam_id TEXT, user_text TEXT,
            assistant_message TEXT, selected_sources_json TEXT, citations_json TEXT,
            missing_evidence INTEGER, created_at REAL)""")
        db.execute(
            "INSERT INTO notebook_chat_turns VALUES (?,?,?,?,?,?,?,?,?)",
            ("l1", "local", "exam-a", "Hỏi cũ", "Đáp cũ", "[]", "[]", 0, 1.0),
        )
    with sqlite3.connect(path) as db:
        if already_renamed:
            db.execute("ALTER TABLE notebook_chat_turns RENAME TO notebook_chat_turns_legacy_pk")
        else:

            def deny_copy(action, table, *_):
                if action == sqlite3.SQLITE_INSERT and table == "notebook_chat_turns":
                    return sqlite3.SQLITE_DENY
                return sqlite3.SQLITE_OK

            db.set_authorizer(deny_copy)
            with pytest.raises(sqlite3.DatabaseError):
                ensure_chat_turns_schema(db)
    with sqlite3.connect(path) as reopened:
        turns = list_chat_turns(reopened, owner_id="local", exam_id="exam-a")
        assert [turn["userText"] for turn in turns] == ["Hỏi cũ"]


def _seed_exam_with_two_sources(client: TestClient) -> tuple[str, dict[str, Any], dict[str, Any]]:
    exam_id = str(uuid4())
    src_a = {
        "id": "src-quang-hop",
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
            }
        ],
    }
    src_b = {
        "id": "src-ho-hap",
        "name": "Tài liệu ôn tập — Hô hấp tế bào",
        "version": 3,
        "kind": "teacher_upload",
        "origin": "teacher_upload",
        "pages": [
            {
                "number": 2,
                "title": "Chu trình Krebs",
                "text": (
                    "Hô hấp hiếu khí diễn ra ở ti thể qua đường phân, chu trình Krebs và "
                    "chuỗi truyền electron, giải phóng khoảng 30 đến 32 phân tử ATP."
                ),
            }
        ],
    }
    exam = {
        "id": exam_id,
        "revision": 1,
        "title": "Đề Sinh học 11 — Chuyển hóa năng lượng",
        "subject": "Sinh học",
        "grade": "11",
        "minutes": 45,
        "docs": [src_a, src_b],
        "questions": [],
    }
    client.put(
        "/api/kv",
        headers={"If-Match": "0"},
        json={"key": "state", "value": {"exams": [exam], "prefs": [], "current": exam_id}},
    ).raise_for_status()
    return exam_id, src_a, src_b


def test_be13_per_turn_selected_sources_drop_one_preserve_history_and_missing_evidence(
    tmp_path: Path,
):
    """2 nguồn -> lượt 1 dẫn [1][2] -> bỏ 1 nguồn -> lượt 2 chỉ dẫn nguồn còn lại."""
    captured_payloads: list[dict[str, Any]] = []

    async def grounded_model(_purpose: str, body: dict[str, Any]) -> dict[str, Any]:
        user_payload = json.loads(body["messages"][1]["content"])
        captured_payloads.append(user_payload)
        frags = [
            item
            for item in user_payload.get("context", [])
            if isinstance(item, dict) and item.get("kind") == "source-fragment"
        ]
        if not frags:
            return {
                "content": json.dumps(
                    {
                        "message": (
                            "Không tìm thấy bằng chứng trong bộ nguồn đang chọn "
                            "để trả lời câu hỏi này."
                        )
                    },
                    ensure_ascii=False,
                )
            }
        markers = " ".join(f"[{idx}]" for idx in range(1, len(frags) + 1))
        return {
            "content": json.dumps(
                {"message": f"Theo tài liệu đang chọn {markers}, dữ kiện khớp trực tiếp."},
                ensure_ascii=False,
            )
        }

    with TestClient(create_app(tmp_path, agent_call=grounded_model), headers=ORIGIN) as client:
        exam_id, src_a, src_b = _seed_exam_with_two_sources(client)

        # 0) Kiểm chặt sourceSendConsent=False bị từ chối 403
        denied = client.post(
            "/api/assistant/chat",
            json={
                "examId": exam_id,
                "text": "Quang hợp tạo ra gì?",
                "consent": True,
                "sourceSendConsent": False,
                "selectedSources": [
                    {"id": src_a["id"], "name": src_a["name"], "version": src_a["version"]}
                ],
            },
        )
        assert denied.status_code == 403
        assert denied.json()["code"] == "source_consent_required"

        # 1) Lượt 1: chọn cả 2 nguồn (src_a v2 + src_b v3) và hỏi cả quang hợp + hô hấp ATP
        turn1 = client.post(
            "/api/assistant/chat",
            json={
                "examId": exam_id,
                "turnId": "turn-1",
                "text": "So sánh sản phẩm ATP của quang hợp ở lục lạp và hô hấp hiếu khí ở ti thể?",
                "consent": True,
                "sourceSendConsent": True,
                "selectedSources": [
                    {
                        "id": src_a["id"],
                        "name": src_a["name"],
                        "version": 2,
                        "kind": "teacher_upload",
                    },
                    {
                        "id": src_b["id"],
                        "name": src_b["name"],
                        "version": 3,
                        "kind": "teacher_upload",
                    },
                ],
            },
        )
        assert turn1.status_code == 200, turn1.text
        t1 = turn1.json()
        assert t1["turnId"] == "turn-1"
        assert t1["missingEvidence"] is False
        assert [(s["sourceId"], s["sourceVersion"]) for s in t1["selectedSources"]] == [
            ("src-quang-hop", 2),
            ("src-ho-hap", 3),
        ]
        t1_cite_ids = {c["sourceId"] for c in t1["citations"]}
        assert t1_cite_ids == {"src-quang-hop", "src-ho-hap"}
        assert [c["index"] for c in t1["citations"]] == [1, 2]
        assert all(c["excerpt"] and c["page"] >= 1 for c in t1["citations"])

        # 2) Lượt 2: bỏ nguồn Hô hấp (chỉ giữ src_a v2) -> CHỈ dẫn src_a, không lẫn src_b
        turn2 = client.post(
            "/api/assistant/chat",
            json={
                "examId": exam_id,
                "turnId": "turn-2",
                "text": (
                    "Pha sáng quang hợp ở màng tilacoit và chu trình Krebs diễn ra như thế nào?"
                ),
                "consent": True,
                "sourceSendConsent": True,
                "selectedSources": [
                    {
                        "id": src_a["id"],
                        "name": src_a["name"],
                        "version": 2,
                        "kind": "teacher_upload",
                    }
                ],
            },
        )
        assert turn2.status_code == 200, turn2.text
        t2 = turn2.json()
        assert t2["missingEvidence"] is False
        assert [s["sourceId"] for s in t2["selectedSources"]] == ["src-quang-hop"]
        assert {c["sourceId"] for c in t2["citations"]} == {"src-quang-hop"}
        assert all(c["sourceId"] != "src-ho-hap" for c in t2["citations"])
        # Đảm bảo payload gửi model ở lượt 2 không chứa mảnh nào của nguồn đã bỏ
        turn2_ctx_json = json.dumps(captured_payloads[-1]["context"], ensure_ascii=False)
        assert "Chu trình Krebs" not in turn2_ctx_json
        assert "tilacoit" in turn2_ctx_json

        # 3) Lượt 3: hỏi nội dung chỉ có ở nguồn đã bỏ (không có trong src_a đang chọn) -> báo thiếu
        turn3 = client.post(
            "/api/assistant/chat",
            json={
                "examId": exam_id,
                "turnId": "turn-3",
                "text": "Chu trình Krebs ở ti thể giải phóng bao nhiêu phân tử?",
                "consent": True,
                "sourceSendConsent": True,
                "selectedSources": [
                    {
                        "id": src_a["id"],
                        "name": src_a["name"],
                        "version": 2,
                        "kind": "teacher_upload",
                    }
                ],
            },
        )
        assert turn3.status_code == 200, turn3.text
        t3 = turn3.json()
        assert t3["missingEvidence"] is True
        assert t3["noMatchingSourceFragments"] is True
        assert t3["citations"] == []
        assert (
            "không tìm thấy bằng chứng" in t3["message"].casefold()
            or "chưa có bằng chứng" in t3["message"].casefold()
        )

        # 4) Lịch sử lượt lưu bền vững: lượt 1 vẫn giữ đủ 2 nguồn gốc & phiên bản (2, 3)
        hist_res = client.get(f"/api/exams/{exam_id}/chat/history")
        assert hist_res.status_code == 200, hist_res.text
        turns = hist_res.json()["turns"]
        assert [t["turnId"] for t in turns] == ["turn-1", "turn-2", "turn-3"]
        assert [(s["sourceId"], s["sourceVersion"]) for s in turns[0]["selectedSources"]] == [
            ("src-quang-hop", 2),
            ("src-ho-hap", 3),
        ]
        assert {c["sourceId"] for c in turns[0]["citations"]} == {"src-quang-hop", "src-ho-hap"}
        assert [s["sourceId"] for s in turns[1]["selectedSources"]] == ["src-quang-hop"]
        assert turns[2]["missingEvidence"] is True and turns[2]["citations"] == []

        # 5) Kiểm tra tương thích trên tuyến SSE /api/assistant/chat/stream
        with client.stream(
            "POST",
            "/api/assistant/chat/stream",
            json={
                "examId": exam_id,
                "turnId": "turn-4-sse",
                "text": "Quang phân li nước giải phóng khí O2 ở đâu?",
                "consent": True,
                "sourceSendConsent": True,
                "selectedSources": [
                    {
                        "id": src_a["id"],
                        "name": src_a["name"],
                        "version": 2,
                        "kind": "teacher_upload",
                    }
                ],
            },
        ) as stream_res:
            assert stream_res.status_code == 200
            raw_sse = stream_res.read().decode("utf-8")
        assert "event: done\n" in raw_sse
        done_json = json.loads(raw_sse.split("event: done\ndata: ", 1)[1].split("\n\n", 1)[0])
        assert done_json["turnId"] == "turn-4-sse"
        assert done_json["missingEvidence"] is False
        assert done_json["citations"][0]["sourceId"] == "src-quang-hop"
        assert done_json["citations"][0]["sourceVersion"] == 2


def test_be13_same_turn_id_across_two_exams_preserves_both_histories_and_migrates_legacy_pk(
    tmp_path: Path,
):
    """Lỗi 13.1: Đề A và Đề B gửi trùng turnId phải giữ nguyên cả hai lịch sử; di trú bảng PK cũ."""

    # 1) Kiểm tra di trú an toàn từ lược đồ SQLite cũ (PRIMARY KEY (turn_id) đơn cột)
    legacy_db_path = tmp_path / "legacy_turns.db"
    with sqlite3.connect(legacy_db_path) as db:
        db.execute(
            """
            CREATE TABLE notebook_chat_turns (
                turn_id TEXT PRIMARY KEY,
                owner_id TEXT NOT NULL,
                exam_id TEXT NOT NULL,
                user_text TEXT NOT NULL,
                assistant_message TEXT NOT NULL,
                selected_sources_json TEXT NOT NULL,
                citations_json TEXT NOT NULL,
                missing_evidence INTEGER NOT NULL DEFAULT 0,
                created_at REAL NOT NULL
            )
            """
        )
        db.execute(
            """
            INSERT INTO notebook_chat_turns VALUES (
                'turn-shared', 'local', 'exam-legacy-a', 'Hỏi A', 'Trả lời A',
                '[]', '[]', 0, 100.0
            )
            """
        )
        ensure_chat_turns_schema(db)
        # Ghi Đề B trùng turn_id 'turn-shared' KHÔNG được xóa Đề A
        save_chat_turn(
            db,
            owner_id="local",
            exam_id="exam-legacy-b",
            turn_id="turn-shared",
            user_text="Hỏi B",
            assistant_message="Trả lời B",
            selected_sources=[],
            citations=[],
            missing_evidence=False,
        )
        hist_a = list_chat_turns(db, owner_id="local", exam_id="exam-legacy-a")
        hist_b = list_chat_turns(db, owner_id="local", exam_id="exam-legacy-b")
        assert len(hist_a) == 1 and hist_a[0]["userText"] == "Hỏi A"
        assert len(hist_b) == 1 and hist_b[0]["userText"] == "Hỏi B"

    # 2) Kiểm tra đầu-cuối qua HTTP trên create_app() với 2 đề gửi cùng turnId='turn-dup-1'
    async def simple_model(_purpose: str, _body: dict[str, Any]) -> dict[str, Any]:
        return {
            "content": json.dumps(
                {"message": "Theo nguồn đang chọn [1], dữ kiện khớp trực tiếp."},
                ensure_ascii=False,
            )
        }

    with TestClient(
        create_app(tmp_path / "app", agent_call=simple_model), headers=ORIGIN
    ) as client:
        exam_a_id = str(uuid4())
        exam_b_id = str(uuid4())
        src_a = {
            "id": "src-a",
            "name": "Nguồn Đề A",
            "version": 1,
            "kind": "teacher_upload",
            "origin": "teacher_upload",
            "pages": [
                {
                    "number": 1,
                    "text": (
                        "Quang hợp ở lục lạp tạo ra ATP và giải phóng khí O2 tại màng tilacoit."
                    ),
                }
            ],
        }
        src_b = {
            "id": "src-b",
            "name": "Nguồn Đề B",
            "version": 1,
            "kind": "teacher_upload",
            "origin": "teacher_upload",
            "pages": [
                {
                    "number": 1,
                    "text": (
                        "Điện phân dung dịch đồng sunfat xảy ra quá trình khử ion Cu2+ ở catot."
                    ),
                }
            ],
        }
        client.put(
            "/api/kv",
            headers={"If-Match": "0"},
            json={
                "key": "state",
                "value": {
                    "exams": [
                        {
                            "id": exam_a_id,
                            "revision": 1,
                            "title": "Đề A",
                            "docs": [src_a],
                            "questions": [],
                        },
                        {
                            "id": exam_b_id,
                            "revision": 1,
                            "title": "Đề B",
                            "docs": [src_b],
                            "questions": [],
                        },
                    ],
                    "prefs": [],
                    "current": exam_a_id,
                },
            },
        ).raise_for_status()

        r_a = client.post(
            "/api/assistant/chat",
            json={
                "examId": exam_a_id,
                "turnId": "turn-dup-1",
                "text": "Quang hợp ở lục lạp tạo ra gì?",
                "consent": True,
                "sourceSendConsent": True,
                "selectedSources": [{"id": "src-a", "name": "Nguồn Đề A", "version": 1}],
            },
        )
        assert r_a.status_code == 200, r_a.text

        r_b = client.post(
            "/api/assistant/chat",
            json={
                "examId": exam_b_id,
                "turnId": "turn-dup-1",
                "text": "Điện phân dung dịch đồng sunfat ở catot xảy ra gì?",
                "consent": True,
                "sourceSendConsent": True,
                "selectedSources": [{"id": "src-b", "name": "Nguồn Đề B", "version": 1}],
            },
        )
        assert r_b.status_code == 200, r_b.text

        hist_a_res = client.get(f"/api/exams/{exam_a_id}/chat/history")
        hist_b_res = client.get(f"/api/exams/{exam_b_id}/chat/history")
        assert hist_a_res.status_code == 200 and hist_b_res.status_code == 200
        turns_a = hist_a_res.json()["turns"]
        turns_b = hist_b_res.json()["turns"]
        assert len(turns_a) == 1 and turns_a[0]["turnId"] == "turn-dup-1"
        assert turns_a[0]["selectedSources"][0]["sourceId"] == "src-a"
        assert len(turns_b) == 1 and turns_b[0]["turnId"] == "turn-dup-1"
        assert turns_b[0]["selectedSources"][0]["sourceId"] == "src-b"


def test_be13_explicit_turn_grounding_strips_unselected_catalog_sample_source_origin(
    tmp_path: Path,
):
    """Lỗi 13.2: explicit_turn_grounding=True lọc sạch catalog/sample/sourceOrigin khỏi prompt."""
    captured: list[dict[str, Any]] = []

    async def capture_model(_purpose: str, body: dict[str, Any]) -> dict[str, Any]:
        captured.append(json.loads(body["messages"][1]["content"]))
        return {
            "content": json.dumps(
                {"message": "Theo tài liệu đang chọn [1], pha sáng xảy ra tại màng tilacoit."},
                ensure_ascii=False,
            )
        }

    with TestClient(create_app(tmp_path, agent_call=capture_model), headers=ORIGIN) as client:
        exam_id, src_a, src_b = _seed_exam_with_two_sources(client)
        res = client.post(
            "/api/assistant/chat",
            json={
                "examId": exam_id,
                "turnId": "turn-clean-ctx",
                "text": "Pha sáng quang hợp diễn ra ở đâu?",
                "consent": True,
                "sourceSendConsent": True,
                "selectedSources": [
                    {
                        "id": src_a["id"],
                        "name": src_a["name"],
                        "version": src_a["version"],
                    }
                ],
                "context": [
                    {"kind": "question", "stem": "Câu đang soạn giữ nguyên trong ngữ cảnh"},
                    {
                        "id": "cat-unselected",
                        "catalog": True,
                        "text": "CANARY_CATALOG_UNSELECTED_9001",
                    },
                    {
                        "id": "sample-unselected",
                        "sample": True,
                        "text": "CANARY_SAMPLE_UNSELECTED_9002",
                    },
                    {
                        "id": "origin-unselected",
                        "sourceOrigin": "community_catalog",
                        "text": "CANARY_ORIGIN_UNSELECTED_9003",
                    },
                    {
                        "id": src_b["id"],
                        "name": src_b["name"],
                        "text": "CANARY_UNSELECTED_DOC_B_9004",
                    },
                ],
            },
        )
        assert res.status_code == 200, res.text
        assert len(captured) == 1
        ctx_blob = json.dumps(captured[0]["context"], ensure_ascii=False)
        assert "CANARY_CATALOG_UNSELECTED_9001" not in ctx_blob
        assert "CANARY_SAMPLE_UNSELECTED_9002" not in ctx_blob
        assert "CANARY_ORIGIN_UNSELECTED_9003" not in ctx_blob
        assert "CANARY_UNSELECTED_DOC_B_9004" not in ctx_blob
        assert "Câu đang soạn giữ nguyên trong ngữ cảnh" in ctx_blob
        assert "tilacoit" in ctx_blob
