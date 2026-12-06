"""Kiểm thử Vòng 5 (Batch 5.1): đồng bộ OMR theo variant, chặn audio giả qua KV & 409 đa cửa sổ."""

from __future__ import annotations

import base64
import re
from pathlib import Path
from uuid import uuid4

from fastapi.testclient import TestClient

from mach_backend.local_documents import exam_variant
from mach_backend.local_workspace import create_app

ORIGIN = {"Origin": "http://testserver"}


def _valid_wav_bytes() -> bytes:
    header = bytes.fromhex(
        "524946462c00000057415645666d74201000000001000100401f0000401f0000010008006461746108000000"
    )
    return header + bytes([128] * 8)


def _valid_mp3_bytes() -> bytes:
    return b"ID3\x03\x00\x00\x00\x00\x00\x00" + b"\xff\xfb\x90\x00" + b"\x00" * 16


def _extract_mcq_filled_letters(omr_html: str) -> dict[int, list[str]]:
    """Trích chữ cái đáp án được tô trên từng dòng Phần I trong HTML OMR."""
    result: dict[int, list[str]] = {}
    for row_match in re.finditer(
        r'<div class="mcq-row" data-q="(\d+)">.*?<span class="mcq-bubbles[^"]*">(.*?)</span></div>',
        omr_html,
        flags=re.DOTALL,
    ):
        q_num = int(row_match.group(1))
        filled = re.findall(
            r'<span class="bubble filled" data-filled="true">([A-F])</span>',
            row_match.group(2),
        )
        result[q_num] = filled
    return result


def test_omr_sheet_syncs_variant_order_options_passages_and_no_student_leak(tmp_path: Path):
    exam = {
        "id": "exam-omr-var-1",
        "revision": 1,
        "title": "Đề Tiếng Anh",
        "subject": "Tiếng Anh",
        "grade": "12",
        "questions": [
            {
                "id": "q1",
                "v": 1,
                "type": "mcq",
                "level": 0,
                "points": 1.0,
                "stem": "Chọn đáp án đúng cho phát biểu A.",
                "options": ["opt1-A", "opt1-B", "opt1-C", "opt1-D"],
                "answer": 0,
                "answerKnown": True,
            },
            {
                "id": "q2",
                "v": 1,
                "type": "mcq",
                "level": 0,
                "points": 1.0,
                "stem": "Chọn đáp án đúng cho phát biểu B.",
                "options": ["opt2-A", "opt2-B", "opt2-C", "opt2-D"],
                "answer": 1,
                "answerKnown": True,
            },
            {
                "id": "q3",
                "v": 1,
                "type": "mcq",
                "level": 1,
                "points": 1.0,
                "passageId": "passage-reading-1",
                "passageTitle": "Đoạn đọc hiểu",
                "passageText": "Nội dung bài đọc.",
                "stem": "Ý chính của đoạn đọc hiểu là gì?",
                "options": ["opt3-A", "opt3-B", "opt3-C", "opt3-D"],
                "answer": 2,
                "answerKnown": True,
            },
            {
                "id": "q4",
                "v": 1,
                "type": "mcq",
                "level": 1,
                "points": 1.0,
                "passageId": "passage-reading-1",
                "stem": "Chi tiết nào đúng theo đoạn văn?",
                "options": ["opt4-A", "opt4-B", "opt4-C", "opt4-D"],
                "answer": 3,
                "answerKnown": True,
            },
            {
                "id": "q5",
                "v": 1,
                "type": "truefalse",
                "level": 1,
                "points": 1.0,
                "stem": "Xét tính đúng sai của các mệnh đề sau.",
                "options": ["a", "b", "c", "d"],
                "truthValues": [True, False, True, False],
                "answerKnown": True,
            },
            {
                "id": "q6",
                "v": 1,
                "type": "short",
                "level": 2,
                "points": 1.0,
                "stem": "Tính giá trị biểu thức sau.",
                "answerText": "12,5",
                "answerKnown": True,
            },
        ],
    }
    variant = {
        "questionIds": ["q1", "q2", "q3", "q4"],
        "shuffleOptions": True,
        "offset": 1,
    }
    expected_exam = exam_variant(exam, variant)
    expected_mcq = [q for q in expected_exam["questions"] if q.get("type") == "mcq"]
    expected_letters = {
        idx: ["ABCD"[int(q["answer"])]] for idx, q in enumerate(expected_mcq, start=1)
    }
    assert expected_letters != {1: ["A"], 2: ["B"], 3: ["C"], 4: ["D"]}
    # Đảm bảo đề trộn thực sự giữ chùm đọc hiểu liền nhau
    passage_indices = [
        idx for idx, q in enumerate(expected_mcq) if q.get("passageId") == "passage-reading-1"
    ]
    assert len(passage_indices) == 2 and passage_indices[1] - passage_indices[0] == 1

    app = create_app(tmp_path)
    with TestClient(app, headers=ORIGIN) as client:
        teacher_res = client.post(
            "/api/exports/omr-sheet",
            json={"exam": exam, "teacher": True, "variant": variant},
        )
        assert teacher_res.status_code == 200, teacher_res.text
        teacher_html = teacher_res.json()["html"]
        assert "Mã đề 102" in teacher_html
        assert _extract_mcq_filled_letters(teacher_html) == expected_letters

        student_res = client.post(
            "/api/exports/omr-sheet",
            json={"exam": exam, "teacher": False, "variant": variant},
        )
        assert student_res.status_code == 200, student_res.text
        student_html = student_res.json()["html"]
        assert "Mã đề 102" in student_html
        assert 'data-filled="true"' not in student_html


def test_put_kv_rejects_fake_audio_and_restores_valid_audio(tmp_path: Path):
    def to_data_url(mime: str, raw: bytes) -> str:
        return f"data:{mime};base64,{base64.b64encode(raw).decode('ascii')}"

    app = create_app(tmp_path / "src")
    wav_uri = to_data_url("audio/wav", _valid_wav_bytes())
    mp3_uri = to_data_url("audio/mpeg", _valid_mp3_bytes())
    fake_mp3_uri = to_data_url("audio/mpeg", b"This is plain ASCII text pretending to be MP3")
    fake_exe_wav_uri = to_data_url("audio/wav", b"MZ\x90\x00fake-executable-payload")

    with TestClient(app, headers=ORIGIN) as client:
        for bad_key, bad_val in (
            ("file:aud-fake-mp3", fake_mp3_uri),
            ("file:aud-fake-wav", fake_exe_wav_uri),
            ("file:other-id-fake", fake_mp3_uri),
            ("file:aud-malformed", "not-a-data-uri"),
            ("file:aud-text-mime", to_data_url("text/plain", b"hello")),
        ):
            r_bad = client.put(
                "/api/kv",
                headers={"If-Match": "0"},
                json={"key": bad_key, "value": bad_val},
            )
            assert r_bad.status_code == 400, f"{bad_key}: {r_bad.text}"
            assert ".mp3 / .wav" in r_bad.text

        # Tệp văn bản/ảnh thông thường vẫn ghi bình thường
        r_text = client.put(
            "/api/kv",
            headers={"If-Match": "0"},
            json={"key": "file:doc-1", "value": to_data_url("text/plain", b"Ghi chu hop le")},
        )
        assert r_text.status_code == 200, r_text.text

        r_wav = client.put(
            "/api/kv",
            headers={"If-Match": "0"},
            json={"key": "file:aud-wav", "value": wav_uri},
        )
        assert r_wav.status_code == 200, r_wav.text
        r_mp3 = client.put(
            "/api/kv",
            headers={"If-Match": "0"},
            json={"key": "file:aud-mp3", "value": mp3_uri},
        )
        assert r_mp3.status_code == 200, r_mp3.text

        exam_id = str(uuid4())
        q_id = str(uuid4())
        exam_state = {
            "exams": [
                {
                    "id": exam_id,
                    "revision": 1,
                    "title": "Đề Nghe",
                    "subject": "Tiếng Anh",
                    "grade": "10",
                    "audio": {
                        "fileId": "aud-wav",
                        "filename": "bai-nghe.wav",
                        "mimeType": "audio/wav",
                    },
                    "docs": [{"fileId": "doc-1", "name": "ghi-chu.txt"}],
                    "matrix": [],
                    "history": [],
                    "undo": [],
                    "redo": [],
                    "chat": [],
                    "data": [],
                    "quote": {"text": "", "versions": []},
                    "questions": [
                        {
                            "id": q_id,
                            "v": 1,
                            "type": "mcq",
                            "level": 0,
                            "stem": "Nghe đoạn hội thoại",
                            "options": ["A", "B", "C", "D"],
                            "answer": 0,
                            "audio": {
                                "fileId": "aud-mp3",
                                "filename": "cau-1.mp3",
                                "mimeType": "audio/mpeg",
                            },
                        }
                    ],
                }
            ],
            "prefs": [],
            "current": exam_id,
        }
        r_state = client.put(
            "/api/kv", headers={"If-Match": "0"}, json={"key": "state", "value": exam_state}
        )
        assert r_state.status_code == 200, r_state.text
        backup = client.get("/api/workspace/backup").json()

    # Khôi phục sang workspace mới phải thành công HTTP 200
    dst_app = create_app(tmp_path / "dst")
    with TestClient(dst_app, headers=ORIGIN) as dst_client:
        prev = dst_client.post("/api/workspace/restore/preview", json=backup)
        assert prev.status_code == 200, prev.text
        restored = dst_client.post(
            "/api/workspace/restore",
            json=backup,
            headers={"If-Match": str(prev.json()["revision"])},
        )
        assert restored.status_code == 200, restored.text
        assert dst_client.get("/api/kv?key=file:aud-wav").json()["value"] == wav_uri
        assert dst_client.get("/api/kv?key=file:aud-mp3").json()["value"] == mp3_uri


def test_put_kv_stale_snapshot_returns_409_with_multi_window_message(tmp_path: Path):
    app = create_app(tmp_path)
    base_state = {"exams": [], "prefs": [], "current": None}
    with TestClient(app, headers=ORIGIN) as client:
        r1 = client.put(
            "/api/kv", headers={"If-Match": "0"}, json={"key": "state", "value": base_state}
        )
        assert r1.status_code == 200
        rev1 = r1.json()["revision"]

        updated_state = {
            "exams": [{"id": "e1", "revision": 1, "title": "Đề A", "questions": []}],
            "prefs": [],
            "current": "e1",
        }
        r2 = client.put(
            "/api/kv",
            headers={"If-Match": str(rev1)},
            json={"key": "state", "value": updated_state},
        )
        assert r2.status_code == 200

        stale = client.put(
            "/api/kv",
            headers={"If-Match": str(rev1)},
            json={"key": "state", "value": {**updated_state, "current": None}},
        )
        assert stale.status_code == 409, stale.text
        body = stale.json()
        assert body["code"] == "stale_snapshot"
        assert (
            body["error"]
            == "Có bản mới ở cửa sổ khác. Hãy chọn bản đề để tiếp tục hoặc tải bản đang soạn."
        )
        assert "Hãy tạo lại đề xuất" not in body["error"]
