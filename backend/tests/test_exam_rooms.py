"""Kiểm thử toàn diện cho module phòng thi trực tuyến và BTVN exam_rooms.py."""

from __future__ import annotations

import base64
import sqlite3
from contextlib import contextmanager
from copy import deepcopy
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI, HTTPException, Request
from fastapi.testclient import TestClient

from mach_backend.exam_rooms import (
    install_exam_rooms,
    is_public_room_path,
)


def _sample_exam() -> dict[str, Any]:
    data_wav = base64.b64encode(b"RIFF\x24\x00\x00\x00WAVEfmt ").decode("ascii")
    return {
        "id": "exam-demo-1",
        "revision": 3,
        "title": "Kiểm tra giữa kỳ I — Tổng hợp",
        "subject": "Toán",
        "grade": "9",
        "minutes": 45,
        "passages": [
            {
                "id": "pass-1",
                "title": "Đoạn nghe hiểu",
                "text": "Nghe đoạn hội thoại và chọn phương án đúng.",
                "audio": {
                    "fileId": "aud-inline-1",
                    "filename": "listening_part1.wav",
                    "maxPlays": 2,
                    "dataUri": f"data:audio/wav;base64,{data_wav}",
                },
            }
        ],
        "questions": [
            {
                "id": "q-mcq-1",
                "type": "mcq",
                "points": 1.0,
                "stem": "Giá trị của $2 + 3$ bằng bao nhiêu?",
                "options": ["3", "4", "5", "6"],
                "answer": 2,
                "answerKnown": True,
                "explanation": "Vì $2 + 3 = 5$.",
                "passageId": "pass-1",
                "audio": {
                    "fileId": "aud-cb-1",
                    "filename": "clip_q1.mp3",
                    "maxPlays": 2,
                },
            },
            {
                "id": "q-tf-1",
                "type": "truefalse",
                "points": 1.0,
                "stem": "Xét tính đúng sai của 4 khẳng định sau:",
                "options": ["1+1=2", "2+2=5", "3*3=9", "4-1=0"],
                "truthValues": [True, False, True, False],
                "answerKnown": True,
                "explanation": "Khẳng định a và c đúng; b và d sai.",
            },
            {
                "id": "q-short-1",
                "type": "short",
                "points": 1.0,
                "stem": "Tính $3 / 2$ viết dưới dạng số thập phân:",
                "answerText": "1,5",
                "answerKnown": True,
                "explanation": "$3 / 2 = 1{,}5$.",
            },
            {
                "id": "q-short-2",
                "type": "short",
                "points": 0.5,
                "stem": "Nghiệm âm hoặc tên chất:",
                "answerText": "-3;Hai rưỡi|2.5",
                "answerKnown": True,
                "explanation": "Đáp án đúng là $-3$, Hai rưỡi hoặc $2{,}5$.",
            },
            {
                "id": "q-essay-1",
                "type": "essay",
                "points": 2.0,
                "stem": "Giải thích quy tắc biến đổi biểu thức.",
                "explanation": "Nêu đủ 2 bước lập luận.",
                "rubric": [
                    {"id": "r1", "text": "Nêu đúng điều kiện xác định", "points": 1.0},
                    {"id": "r2", "text": "Biến đổi rút gọn chính xác", "points": 1.0},
                ],
            },
        ],
    }


def _build_test_harness(
    tmp_path: Path,
    *,
    row_factory: Any = None,
    exams_by_owner: dict[str, dict[str, dict[str, Any]]] | None = None,
    file_store: dict[str, tuple[bytes, str]] | None = None,
) -> dict[str, Any]:
    db_path = tmp_path / "rooms.sqlite3"
    clock_state = {"now": 1_730_000_000.0}
    exams = exams_by_owner or {
        "teacher-a": {"exam-demo-1": _sample_exam()},
        "teacher-b": {"exam-other": deepcopy(_sample_exam())},
    }
    files = file_store or {"aud-cb-1": (b"ID3\x03\x00\x00\x00\x00\x00\x00FAKE_MP3", "audio/mpeg")}

    @contextmanager
    def connect():
        conn = sqlite3.connect(db_path, timeout=5)
        if row_factory is not None:
            conn.row_factory = row_factory
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def owner_resolver(request: Request) -> str:
        return request.headers.get("X-Test-Owner", "")

    def read_exam(request: Request, exam_id: str) -> dict[str, Any]:
        uid = owner_resolver(request)
        owner_exams = exams.get(uid, {})
        if exam_id not in owner_exams:
            raise HTTPException(404, "Không tìm thấy đề thi.")
        return deepcopy(owner_exams[exam_id])

    def read_file_bytes(file_id: str, owner_id: str) -> tuple[bytes, str] | None:
        return files.get(file_id)

    app = FastAPI()
    install_exam_rooms(
        app,
        connect,
        owner_resolver,
        read_exam,
        read_file_bytes=read_file_bytes,
        clock=lambda: clock_state["now"],
    )
    client = TestClient(app)
    return {
        "client": client,
        "clock": clock_state,
        "db_path": db_path,
        "exams": exams,
    }


def _teacher_headers(owner: str = "teacher-a") -> dict[str, str]:
    return {"X-Test-Owner": owner}


def _student_headers(token: str) -> dict[str, str]:
    return {"X-Attempt-Token": token}


def test_is_public_room_path_allowlist_and_traversal() -> None:
    assert is_public_room_path("/phong-thi") is True
    assert is_public_room_path("/phong-thi/K7M9P2") is True
    assert is_public_room_path("/api/rooms/public/K7M9P2") is True
    assert is_public_room_path("/api/rooms/public/K7M9P2/join") is True
    assert is_public_room_path("/api/rooms/public/attempts/att-1/answers") is True
    assert is_public_room_path("/assets/exam-room.html") is True
    assert is_public_room_path("/assets/exam-room.css") is True
    assert is_public_room_path("/assets/exam-room.js") is True
    assert is_public_room_path("/assets/exam-icon.svg") is True
    assert is_public_room_path("/assets/katex/katex.min.css") is True
    assert is_public_room_path("/assets/katex/contrib/auto-render.min.js") is True

    # Reject non-public, traversal, percent-encoding, and teacher API paths
    assert is_public_room_path("/phong-thi/") is False
    assert is_public_room_path("/phong-thi/../api/kv") is False
    assert is_public_room_path("/phong-thi/%2e%2e/api/kv") is False
    assert is_public_room_path("/phong-thi/abc/extra") is False
    assert is_public_room_path("/assets/katex/../team-login.js") is False
    assert is_public_room_path("/assets/katex/") is False
    assert is_public_room_path("/api/rooms") is False
    assert is_public_room_path("/api/rooms/room-123") is False
    assert is_public_room_path("/api/kv") is False
    assert is_public_room_path("/core.js") is False


def test_local_workspace_serves_exam_room_html_only_among_assets_html(tmp_path: Path) -> None:
    from mach_backend.local_workspace import create_app

    with TestClient(create_app(tmp_path)) as client:
        for retired_ui in ("/assets/exam-room.html", "/assets/exam-room.js", "/exam-rooms.js"):
            redirect = client.get(retired_ui, follow_redirects=False)
            assert redirect.status_code == 303
            assert redirect.headers["location"] == "/#home"
        rooms_api = client.get("/api/rooms")
        assert rooms_api.status_code == 410
        assert rooms_api.json()["code"] == "feature_removed"
        assert client.get("/assets/team-login.html").status_code == 404


@pytest.mark.parametrize(
    "method,path",
    [
        ("GET", "/api/rooms"),
        ("POST", "/api/rooms"),
        ("GET", "/api/rooms/old"),
        ("PATCH", "/api/rooms/old"),
        ("DELETE", "/api/rooms/old"),
        ("GET", "/api/rooms/old/analytics"),
        ("GET", "/api/rooms/old/export.xlsx"),
        ("GET", "/api/rooms/old/qr.svg"),
        ("GET", "/api/rooms/public/ABC234"),
        ("POST", "/api/rooms/public/ABC234/join"),
        ("POST", "/api/rooms/public/attempts/old/answers"),
        ("POST", "/api/rooms/public/attempts/old/submit"),
        ("POST", "/api/rooms/public/attempts/old/events"),
        ("GET", "/api/rooms/public/attempts/old/results"),
    ],
)
def test_retired_room_endpoints_do_not_expose_student_or_teacher_data(tmp_path, method, path):
    harness = _build_test_harness(tmp_path)
    client = harness["client"]
    with client:
        response = client.request(method, path, json={"studentName": "Không được lưu"})
        assert response.status_code == 410
        assert response.json() == {
            "error": "Chức năng phòng thi / chiến dịch đã được gỡ.",
            "code": "feature_removed",
        }
        assert response.headers["cache-control"] == "no-store"
    with sqlite3.connect(harness["db_path"]) as db:
        assert (
            db.execute("SELECT name FROM sqlite_master WHERE name='exam_rooms'").fetchone() is None
        )
    assert harness["exams"]
