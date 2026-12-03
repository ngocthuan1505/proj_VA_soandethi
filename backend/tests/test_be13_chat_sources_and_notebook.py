"""Kiểm thử BE13: hỏi đáp bám bộ nguồn từng lượt, trích dẫn [1]/[2] & thiếu bằng chứng."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any
from uuid import uuid4

from fastapi.testclient import TestClient

from mach_backend.local_workspace import create_app

ORIGIN = {"Origin": "http://testserver"}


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
