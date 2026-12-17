"""Kiểm thử hồi quy & tính năng UV64 miền C: Phòng thi, điểm tự chọn, XLSX, Audio và Nhắc lịch."""

from __future__ import annotations

import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, Request
from fastapi.testclient import TestClient

from mach_backend.campaigns import install_campaign_routes
from mach_backend.exam_rooms import (
    _SCHEMA_SQL,
    install_exam_rooms,
)


def _build_rooms_harness(
    tmp_path: Path,
    *,
    exam_map: dict[str, dict[str, Any]],
) -> TestClient:
    db_path = tmp_path / "rooms.sqlite"
    conn = sqlite3.connect(db_path, check_same_thread=False)
    conn.executescript(_SCHEMA_SQL)

    @contextmanager
    def connect():
        yield conn
        conn.commit()

    app = FastAPI()

    def owner_resolver(request: Request) -> str:
        return request.headers.get("x-test-owner", "teacher-a")

    def read_exam(_request: Request, exam_id: str) -> dict[str, Any] | None:
        return exam_map.get(exam_id)

    install_exam_rooms(
        app,
        connect=connect,
        owner_resolver=owner_resolver,
        read_exam=read_exam,
        clock=lambda: 1_760_200_000.0,
    )
    return TestClient(app)


def _teacher_headers(owner: str = "teacher-a") -> dict[str, str]:
    return {"x-test-owner": owner}


def _student_headers(token: str) -> dict[str, str]:
    return {"X-Attempt-Token": token}


def test_reminders_and_proactive_digest_include_attached_exam_title(tmp_path: Path) -> None:
    db_path = tmp_path / "campaigns.sqlite"
    conn = sqlite3.connect(db_path, check_same_thread=False)

    @contextmanager
    def connect():
        yield conn
        conn.commit()

    now_ms = 1_760_200_000_000
    state_box: dict[str, Any] = {
        "state": {
            "exams": [
                {
                    "id": "ex-toan-11",
                    "title": "Đề Toán 11 Giữa Kì I",
                    "questions": [{"id": "q1", "approvalStatus": "approved"}],
                    "updated": now_ms - 3600_000,
                }
            ],
            "trash": [],
        }
    }
    app = FastAPI()
    install_campaign_routes(app, connect, lambda: state_box["state"], lambda _r: "teacher-a")
    client = TestClient(app)

    created = client.post(
        "/api/reminders",
        json={
            "title": "Rà lại ma trận trước khi in",
            "kind": "review",
            "targetType": "exam",
            "targetId": "ex-toan-11",
            "remindAt": now_ms + 3_600_000,
        },
    )
    assert created.status_code == 201
    rem = created.json()["reminder"]
    assert rem["targetTitle"] == "Đề Toán 11 Giữa Kì I"
    assert rem["examTitle"] == "Đề Toán 11 Giữa Kì I"

    listed = client.get("/api/reminders").json()["reminders"]
    assert listed[0]["targetTitle"] == "Đề Toán 11 Giữa Kì I"

    digest = client.get(f"/api/proactive/digest?nowMs={now_ms}").json()
    dl = digest["urgentDeadlines"][0]
    assert dl["targetId"] == "ex-toan-11"
    assert dl["targetTitle"] == "Đề Toán 11 Giữa Kì I"
    assert dl["examTitle"] == "Đề Toán 11 Giữa Kì I"
