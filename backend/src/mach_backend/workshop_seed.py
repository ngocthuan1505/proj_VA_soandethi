"""Bộ nạp dữ liệu mẫu Workshop (01/12/2026): an toàn, idempotent, giữ dữ liệu gốc."""

from __future__ import annotations

import base64
import hashlib
import html
import json
import os
import sqlite3
import time
from collections.abc import Generator
from contextlib import contextmanager
from copy import deepcopy
from datetime import datetime, timedelta
from typing import Any
from uuid import UUID, uuid5

from mach_backend.campaigns import VN_TZ, ensure_campaign_tables
from mach_backend.exam_rooms import (
    _ensure_schema as ensure_exam_rooms_schema,
)
from mach_backend.exam_rooms import (
    _grade_attempt_tx,
    _snapshot_exam_for_room,
)
from mach_backend.matrix_templates import (
    MatrixTemplateCreate,
    _compute_totals,
    _dump_rows,
    ensure_matrix_templates_schema,
)
from mach_backend.question_bank import (
    QuestionBankCreate,
    _derive_metadata,
    ensure_question_bank_schema,
)
from mach_backend.share_snapshot import snapshot as build_share_snapshot
from mach_backend.workspace_shares import search_text as share_search_text

WORKSHOP_NAMESPACE = UUID("8b7d4e10-2026-4c12-9a01-771122334455")
WORKSHOP_SEEDED_KEY = "workshop_seeded"
DEMO_ROOM_ID = "ws-demo-room-bgd2025"
DEMO_ROOM_CODE = "WS2025"
DEMO_CAMPAIGN_ID = "ws-demo-campaign-workshop-2026"
_QUESTION_BLOCK_FIELDS: tuple[str, ...] = (
    "answer",
    "answerText",
    "explanation",
    "figure",
    "options",
    "rubric",
    "stem",
    "truthValues",
)
_EXAM_BLOCK_FIELDS: tuple[str, ...] = ("heading", "general", "marking")

_KV_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS kv (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    rev INTEGER NOT NULL DEFAULT 1,
    updated INTEGER NOT NULL
)
"""

_SHARES_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS shared_snapshots(
    token TEXT PRIMARY KEY,
    owner TEXT NOT NULL,
    exam_id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    created INTEGER NOT NULL,
    revoked INTEGER NOT NULL,
    answers INTEGER NOT NULL,
    allow_copy INTEGER NOT NULL,
    snapshot TEXT NOT NULL,
    html TEXT NOT NULL,
    team_only INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS shared_snapshot_files(
    token TEXT NOT NULL,
    file_id TEXT NOT NULL,
    data TEXT NOT NULL,
    PRIMARY KEY (token, file_id)
);
CREATE INDEX IF NOT EXISTS shares_owner ON shared_snapshots(owner, exam_id);
CREATE TABLE IF NOT EXISTS community_listings(
    token TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    subject TEXT NOT NULL,
    grade TEXT NOT NULL,
    question_count INTEGER NOT NULL,
    search_title TEXT NOT NULL,
    search_subject TEXT NOT NULL,
    series TEXT NOT NULL DEFAULT '',
    chapter TEXT NOT NULL DEFAULT '',
    search_series TEXT NOT NULL DEFAULT '',
    search_chapter TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS community_clone_audit(
    clone_id TEXT PRIMARY KEY,
    source_token TEXT NOT NULL,
    source_exam_id TEXT NOT NULL,
    author_id TEXT NOT NULL,
    source_revision INTEGER NOT NULL,
    cloner_id TEXT NOT NULL,
    cloned_exam_id TEXT NOT NULL,
    cloned_at INTEGER NOT NULL,
    cloned_snapshot TEXT NOT NULL
);
"""


def _ws_uuid(key: str, owner_id: str = "local") -> str:
    seed = f"ws-demo:{key}" if owner_id == "local" else f"ws-demo:{owner_id}:{key}"
    return str(uuid5(WORKSHOP_NAMESPACE, seed))


def _ws_share_token(key: str, owner_id: str = "local") -> str:
    seed = f"ws-demo-share:{key}" if owner_id == "local" else f"ws-demo-share:{owner_id}:{key}"
    digest = hashlib.sha256(seed.encode()).digest()
    return base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")


def _workshop_seeded_key(owner_id: str = "local") -> str:
    return WORKSHOP_SEEDED_KEY if owner_id == "local" else f"{WORKSHOP_SEEDED_KEY}:{owner_id}"


def _owner_suffix(owner_id: str) -> str:
    if owner_id == "local":
        return ""
    return "-" + hashlib.sha256(owner_id.encode("utf-8")).hexdigest()[:8]


def _demo_room_identity(owner_id: str) -> tuple[str, str]:
    if owner_id == "local":
        return DEMO_ROOM_ID, DEMO_ROOM_CODE
    tag = hashlib.sha256(owner_id.encode("utf-8")).hexdigest()[:8]
    return f"{DEMO_ROOM_ID}-{tag}", f"{DEMO_ROOM_CODE}{tag.upper()}"


def _ensure_shares_schema(db: sqlite3.Connection) -> None:
    db.executescript(_SHARES_SCHEMA_SQL)
    snapshot_cols = {row[1] for row in db.execute("PRAGMA table_info(shared_snapshots)").fetchall()}
    if "team_only" not in snapshot_cols:
        db.execute("ALTER TABLE shared_snapshots ADD COLUMN team_only INTEGER NOT NULL DEFAULT 0")
    existing_cols = {
        row[1] for row in db.execute("PRAGMA table_info(community_listings)").fetchall()
    }
    for col in ("series", "chapter", "search_series", "search_chapter"):
        if col not in existing_cols:
            db.execute(f"ALTER TABLE community_listings ADD COLUMN {col} TEXT NOT NULL DEFAULT ''")


@contextmanager
def _open_db(conn_or_store: Any, *, read_only: bool = False) -> Generator[sqlite3.Connection]:
    if isinstance(conn_or_store, sqlite3.Connection):
        if not read_only:
            conn_or_store.execute(_KV_SCHEMA_SQL)
        yield conn_or_store
        return
    connect_fn = getattr(conn_or_store, "connect", None)
    if callable(connect_fn):
        with connect_fn() as db:
            if not isinstance(db, sqlite3.Connection):
                raise TypeError("Kết nối cơ sở dữ liệu không phải sqlite3.Connection.")
            if not read_only:
                db.execute(_KV_SCHEMA_SQL)
                if not db.in_transaction:
                    db.execute("BEGIN IMMEDIATE")
            yield db
            return
    raise TypeError("conn_or_store phải là sqlite3.Connection hoặc WorkspaceStore.")


def _kv_get(db: sqlite3.Connection, key: str) -> tuple[Any, int]:
    row = db.execute("SELECT value, rev FROM kv WHERE key = ?", (key,)).fetchone()
    if row is None:
        return None, 0
    return json.loads(row[0]), int(row[1])


def _kv_put(db: sqlite3.Connection, key: str, value: Any, now_ms: int) -> int:
    current = db.execute("SELECT value, rev FROM kv WHERE key = ?", (key,)).fetchone()
    rev = int(current[1]) if current else 0
    encoded = json.dumps(value, ensure_ascii=False, allow_nan=False)
    if current and current[0] == encoded:
        return rev
    rev += 1
    db.execute(
        "INSERT INTO kv VALUES(?,?,?,?) ON CONFLICT(key) DO UPDATE SET "
        "value=excluded.value, rev=excluded.rev, updated=excluded.updated",
        (key, encoded, rev, now_ms),
    )
    return rev


def _mcq(
    key: str,
    stem: str,
    options: list[str],
    answer: int,
    topic: str,
    level: int,
    points: float,
    explanation: str,
    doc_id: str,
    doc_name: str,
    *,
    choice_group: str | None = None,
) -> dict[str, Any]:
    item: dict[str, Any] = {
        "id": _ws_uuid(key),
        "v": 1,
        "type": "mcq",
        "stem": stem,
        "options": options,
        "answer": answer,
        "answerKnown": True,
        "answerText": "",
        "truthValues": [],
        "points": points,
        "topic": topic,
        "level": level,
        "explanation": explanation,
        "rubric": [],
        "source": {"docId": doc_id, "location": doc_name},
        "check": None,
    }
    if choice_group:
        item["choiceGroup"] = choice_group
    return item


def _tf(
    key: str,
    stem: str,
    options: list[str],
    truth_values: list[bool],
    topic: str,
    level: int,
    points: float,
    explanation: str,
    doc_id: str,
    doc_name: str,
    *,
    choice_group: str | None = None,
    tables: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    item: dict[str, Any] = {
        "id": _ws_uuid(key),
        "v": 1,
        "type": "truefalse",
        "stem": stem,
        "options": options,
        "answer": None,
        "answerKnown": True,
        "answerText": "",
        "truthValues": truth_values,
        "points": points,
        "topic": topic,
        "level": level,
        "explanation": explanation,
        "rubric": [],
        "source": {"docId": doc_id, "location": doc_name},
        "check": None,
    }
    if choice_group:
        item["choiceGroup"] = choice_group
    if tables:
        item["tables"] = tables
    return item


def _short(
    key: str,
    stem: str,
    answer_text: str,
    topic: str,
    level: int,
    points: float,
    explanation: str,
    doc_id: str,
    doc_name: str,
) -> dict[str, Any]:
    return {
        "id": _ws_uuid(key),
        "v": 1,
        "type": "short",
        "stem": stem,
        "options": [],
        "answer": None,
        "answerKnown": True,
        "answerText": answer_text,
        "truthValues": [],
        "points": points,
        "topic": topic,
        "level": level,
        "explanation": explanation,
        "rubric": [],
        "source": {"docId": doc_id, "location": doc_name},
        "check": None,
    }


def _essay(
    key: str,
    stem: str,
    points: float,
    topic: str,
    level: int,
    explanation: str,
    rubric: list[tuple[str, float]],
    doc_id: str,
    doc_name: str,
) -> dict[str, Any]:
    return {
        "id": _ws_uuid(key),
        "v": 1,
        "type": "essay",
        "stem": stem,
        "options": [],
        "answer": None,
        "answerKnown": False,
        "answerText": "",
        "truthValues": [],
        "points": points,
        "topic": topic,
        "level": level,
        "explanation": explanation,
        "rubric": [{"text": text, "points": pts} for text, pts in rubric],
        "source": {"docId": doc_id, "location": doc_name},
        "check": None,
    }


def _make_exam(
    *,
    key: str,
    title: str,
    subject: str,
    grade: str,
    minutes: int,
    instructions: str,
    doc_name: str,
    doc_text: str,
    questions: list[dict[str, Any]],
    matrix: list[dict[str, Any]],
    now_ms: int,
    workflow_status: str = "reviewed",
    full_exam: bool = False,
    quote_text: str = "",
    owner_id: str = "local",
) -> dict[str, Any]:
    doc_id = _ws_uuid(f"{key}-doc", owner_id=owner_id)
    for idx, q in enumerate(questions):
        if owner_id != "local":
            q["id"] = _ws_uuid(f"{key}:q:{idx}:{q['id']}", owner_id=owner_id)
            if isinstance(q.get("tables"), list):
                for t_idx, tbl in enumerate(q["tables"]):
                    if isinstance(tbl, dict) and tbl.get("id"):
                        tbl["id"] = _ws_uuid(f"{key}:tbl:{idx}:{t_idx}", owner_id=owner_id)
        if isinstance(q.get("source"), dict):
            q["source"]["docId"] = doc_id
            q["source"]["location"] = doc_name
        if not isinstance(q.get("blockIds"), dict):
            q["blockIds"] = {
                field: _ws_uuid(f"qblock:{q['id']}:{field}", owner_id=owner_id)
                for field in _QUESTION_BLOCK_FIELDS
            }
        if workflow_status == "approved":
            if "approval" not in q or q.get("approval") is None:
                q["approval"] = {
                    "version": q.get("v", 1),
                    "status": "approved",
                    "at": now_ms,
                    "method": "Mẫu chuẩn Workshop",
                }
            if "approvalStatus" not in q:
                q["approvalStatus"] = "approved"
    quote_obj: dict[str, Any] = {"text": "", "chosen": None, "versions": []}
    if quote_text:
        ver_id = _ws_uuid(f"{key}-quote", owner_id=owner_id)
        quote_obj = {
            "text": quote_text,
            "chosen": ver_id,
            "versions": [
                {
                    "id": ver_id,
                    "label": "Ngữ liệu chuẩn Workshop",
                    "text": quote_text,
                    "docId": doc_id,
                    "location": doc_name,
                }
            ],
        }
    demo_seed_key = f"ws-demo-{key}" if owner_id == "local" else f"ws-demo:{owner_id}:{key}"
    return {
        "id": _ws_uuid(key, owner_id=owner_id),
        "demoSeedKey": demo_seed_key,
        "blockIds": {
            field: _ws_uuid(f"{key}:block:{field}", owner_id=owner_id)
            for field in _EXAM_BLOCK_FIELDS
        },
        "title": title,
        "subject": subject,
        "grade": grade,
        "minutes": minutes,
        "school": "TRƯỜNG THPT · WORKSHOP 2026",
        "department": "SỞ GIÁO DỤC VÀ ĐÀO TẠO",
        "workflowStatus": workflow_status,
        "instructions": instructions,
        "sample": True,
        "fullExam": full_exam,
        "questions": questions,
        "docs": [
            {
                "id": doc_id,
                "name": doc_name,
                "kind": "text",
                "version": 1,
                "sample": True,
                "text": doc_text,
                "pages": [{"number": 1, "text": doc_text}],
            }
        ],
        "data": [],
        "matrix": matrix,
        "matrixConfirmed": True,
        "quote": quote_obj,
        "appliedPrefs": [],
        "chat": [
            {
                "role": "assistant",
                "text": (
                    f"Đề mẫu Workshop ({subject} {grade}) đã sẵn sàng để chỉnh sửa, "
                    "lập ma trận, xuất Word/PDF hoặc mở Phòng thi."
                ),
                "at": now_ms,
            }
        ],
        "history": [],
        "undo": [],
        "redo": [],
        "revision": 1,
        "updated": now_ms,
    }


def _build_demo_exams(now_ms: int, *, owner_id: str = "local") -> list[dict[str, Any]]:
    # 1. Toán 12 — Cấu trúc BGD 2025 (12 TNKQ + 4 Đ/S + 6 TLN + 1 Tự luận mở rộng = 10,00 điểm)
    m_doc_id = _ws_uuid("exam-toan12-doc", owner_id=owner_id)
    m_doc_name = "Khung đề minh họa Toán 12 · BGD 2025"
    math_questions = [
        _mcq(
            "m-q01",
            "Cho hàm số $y = x^3 - 3x + 2$. Hàm số đồng biến trên khoảng nào sau đây?",
            ["$(-1; 1)$", "$(-\\infty; -1)$", "$(0; 2)$", "$(-2; 0)$"],
            1,
            "Hàm số & Đạo hàm",
            0,
            0.25,
            "$y' = 3x^2 - 3 > 0 \\Leftrightarrow x < -1$ hoặc $x > 1$.",
            m_doc_id,
            m_doc_name,
        ),
        _mcq(
            "m-q02",
            "Đường tiệm cận ngang của đồ thị hàm số $y = \\frac{2x - 1}{x + 3}$ là:",
            ["$y = 2$", "$y = -3$", "$x = -3$", "$y = \\frac{1}{3}$"],
            0,
            "Hàm số & Đạo hàm",
            0,
            0.25,
            "$\\lim_{x\\to\\pm\\infty}\\frac{2x-1}{x+3}=2$.",
            m_doc_id,
            m_doc_name,
        ),
        _mcq(
            "m-q03",
            "Giá trị lớn nhất của hàm số $f(x) = -x^2 + 4x + 1$ trên đoạn $[0; 3]$ bằng:",
            ["$1$", "$4$", "$5$", "$6$"],
            2,
            "Hàm số & Đạo hàm",
            1,
            0.25,
            "$f(2) = 5$ là giá trị lớn nhất trên $[0; 3]$.",
            m_doc_id,
            m_doc_name,
        ),
        _mcq(
            "m-q04",
            "Đồ thị hàm số $y = \\frac{x^2 + x + 1}{x - 1}$ có đường tiệm cận xiên là:",
            ["$y = x + 2$", "$y = x + 1$", "$y = x - 2$", "$y = 2x + 1$"],
            0,
            "Hàm số & Đạo hàm",
            1,
            0.25,
            "$y = x + 2 + \\frac{3}{x-1}$ nên tiệm cận xiên $y = x + 2$.",
            m_doc_id,
            m_doc_name,
        ),
        _mcq(
            "m-q05",
            "Họ nguyên hàm của hàm số $f(x) = 3x^2 + \\cos x$ là:",
            [
                "$x^3 + \\sin x + C$",
                "$x^3 - \\sin x + C$",
                "$6x - \\sin x + C$",
                "$3x^3 + \\sin x + C$",
            ],
            0,
            "Nguyên hàm & Tích phân",
            0,
            0.25,
            "$\\int (3x^2 + \\cos x)\\,dx = x^3 + \\sin x + C$.",
            m_doc_id,
            m_doc_name,
        ),
        _mcq(
            "m-q06",
            "Tính tích phân $I = \\int_0^2 (2x + 1)\\,dx$.",
            ["$4$", "$5$", "$6$", "$8$"],
            2,
            "Nguyên hàm & Tích phân",
            1,
            0.25,
            "$I = [x^2 + x]_0^2 = 6$.",
            m_doc_id,
            m_doc_name,
        ),
        _mcq(
            "m-q07",
            "Diện tích hình phẳng giới hạn bởi $y = x^2$, $y = 0$, $x = 0$, $x = 3$ bằng:",
            ["$3$", "$6$", "$9$", "$27$"],
            2,
            "Nguyên hàm & Tích phân",
            1,
            0.25,
            "$S = \\int_0^3 x^2\\,dx = 9$.",
            m_doc_id,
            m_doc_name,
        ),
        _mcq(
            "m-q08",
            (
                "Trong không gian $Oxyz$, cho $A(1; -2; 3)$ và $B(3; 0; 1)$. Tọa độ "
                "$\\overrightarrow{AB}$ là:"
            ),
            ["$(2; 2; -2)$", "$(4; -2; 4)$", "$(-2; -2; 2)$", "$(2; -2; -2)$"],
            0,
            "Hình học Oxyz",
            0,
            0.25,
            "$\\overrightarrow{AB} = (2; 2; -2)$.",
            m_doc_id,
            m_doc_name,
        ),
        _mcq(
            "m-q09",
            "Một vectơ pháp tuyến của mặt phẳng $(P): 2x - y + 3z - 5 = 0$ là:",
            ["$(2; -1; 3)$", "$(2; 1; 3)$", "$(2; -1; -5)$", "$(-1; 3; -5)$"],
            0,
            "Hình học Oxyz",
            0,
            0.25,
            "Hệ số trước $x, y, z$ là $(2; -1; 3)$.",
            m_doc_id,
            m_doc_name,
        ),
        _mcq(
            "m-q10",
            "Mặt cầu $(S): (x - 1)^2 + (y + 2)^2 + z^2 = 9$ có tâm $I$ và bán kính $R$ là:",
            [
                "$I(1; -2; 0), R = 3$",
                "$I(-1; 2; 0), R = 3$",
                "$I(1; -2; 0), R = 9$",
                "$I(1; 2; 0), R = 3$",
            ],
            0,
            "Hình học Oxyz",
            1,
            0.25,
            "Tâm $I(1; -2; 0)$, bán kính $R = 3$.",
            m_doc_id,
            m_doc_name,
        ),
        _mcq(
            "m-q11",
            "Khoảng biến thiên của mẫu số liệu ghép nhóm từ $[10; 20)$ đến $[50; 60)$ bằng:",
            ["$40$", "$50$", "$60$", "$10$"],
            1,
            "Thống kê & Xác suất",
            0,
            0.25,
            "$R = 60 - 10 = 50$.",
            m_doc_id,
            m_doc_name,
        ),
        _mcq(
            "m-q12",
            "Cho $P(B) = 0{,}5$ và $P(A \\cap B) = 0{,}2$. Tính $P(A \\mid B)$.",
            ["$0{,}1$", "$0{,}25$", "$0{,}4$", "$0{,}7$"],
            2,
            "Thống kê & Xác suất",
            1,
            0.25,
            "$P(A \\mid B) = 0{,}2 / 0{,}5 = 0{,}4$.",
            m_doc_id,
            m_doc_name,
        ),
        _tf(
            "m-tf01",
            "Cho hàm số $f(x) = x^3 - 3x^2 + 2$. Xét tính đúng/sai của các mệnh đề sau:",
            [
                "a) Đạo hàm của hàm số là $f'(x) = 3x^2 - 6x$.",
                "b) Hàm số đạt cực đại tại $x = 0$ với $f(0) = 2$.",
                "c) Hàm số đồng biến trên khoảng $(0; 2)$.",
                "d) Tiếp tuyến của đồ thị tại $M(1; 0)$ có hệ số góc bằng $-3$.",
            ],
            [True, True, False, True],
            "Hàm số & Đạo hàm",
            1,
            1.0,
            "a, b, d Đúng; c Sai vì $f'(x) < 0$ trên $(0; 2)$.",
            m_doc_id,
            m_doc_name,
        ),
        _tf(
            "m-tf02",
            (
                "Một chất điểm chuyển động với vận tốc $v(t) = 3t^2 - 6t + 5$ (m/s), $t \\ge "
                "0$. Xét các khẳng định:"
            ),
            [
                "a) Vận tốc tại $t = 0$ là $5\\text{ m/s}$.",
                "b) Gia tốc tại thời điểm $t$ là $a(t) = 6t - 6\\text{ (m/s}^2\\text{)}$.",
                "c) Quãng đường đi được trong $2$ giây đầu là $6\\text{ m}$.",
                "d) Vận tốc nhỏ nhất bằng $2\\text{ m/s}$ tại $t = 1\\text{ s}$.",
            ],
            [True, True, True, True],
            "Nguyên hàm & Tích phân",
            2,
            1.0,
            "Cả 4 mệnh đề đều Đúng.",
            m_doc_id,
            m_doc_name,
        ),
        _tf(
            "m-tf03",
            (
                "Trong không gian $Oxyz$, cho $(P): x + 2y - 2z + 3 = 0$ và $M(1; 0; 2)$. "
                "Xét các khẳng định:"
            ),
            [
                "a) Vectơ $\\vec{n} = (1; 2; -2)$ là vectơ pháp tuyến của $(P)$.",
                "b) Điểm $M$ thuộc mặt phẳng $(P)$.",
                "c) Khoảng cách từ $M$ đến $(P)$ bằng $0$.",
                "d) Đường thẳng qua $M$ vuông góc $(P)$ có VTCP $\\vec{u} = (1; 2; -2)$.",
            ],
            [True, True, True, True],
            "Hình học Oxyz",
            2,
            1.0,
            "Thay tọa độ $M$ vào $(P)$ được $0$, cả 4 mệnh đề Đúng.",
            m_doc_id,
            m_doc_name,
        ),
        _tf(
            "m-tf04",
            (
                "Xưởng có 2 dây chuyền I (60%, đạt chuẩn 95%) và II (40%, đạt chuẩn 90%). "
                "Chọn ngẫu nhiên 1 sản phẩm:"
            ),
            [
                "a) Xác suất sản phẩm do dây chuyền I sản xuất là $0{,}6$.",
                "b) Xác suất sản phẩm đạt chuẩn biết thuộc dây chuyền II là $0{,}9$.",
                "c) Xác suất sản phẩm được chọn đạt chuẩn là $0{,}93$.",
                "d) Biết sản phẩm đạt chuẩn, xác suất thuộc dây chuyền I lớn hơn $0{,}65$.",
            ],
            [True, True, True, False],
            "Thống kê & Xác suất",
            1,
            1.0,
            "$P(I\\mid C) = 0{,}57/0{,}93 \\approx 0{,}613 < 0{,}65$ nên d Sai.",
            m_doc_id,
            m_doc_name,
        ),
        _short(
            "m-sh01",
            "Tìm giá trị nhỏ nhất của $y = x + \\frac{4}{x}$ trên $(0; +\\infty)$.",
            "4",
            "Ứng dụng thực tiễn Toán 12",
            1,
            0.25,
            "Theo AM–GM: $y \\ge 4$.",
            m_doc_id,
            m_doc_name,
        ),
        _short(
            "m-sh02",
            "Tính tích phân $\\int_1^3 (2x - 1)\\,dx$.",
            "6",
            "Ứng dụng thực tiễn Toán 12",
            1,
            0.25,
            "$[x^2 - x]_1^3 = 6$.",
            m_doc_id,
            m_doc_name,
        ),
        _short(
            "m-sh03",
            "Tính khoảng cách từ điểm $A(2; -1; 2)$ đến gốc tọa độ $O$.",
            "3",
            "Ứng dụng thực tiễn Toán 12",
            2,
            0.25,
            "$OA = \\sqrt{4+1+4} = 3$.",
            m_doc_id,
            m_doc_name,
        ),
        _short(
            "m-sh04",
            (
                "Hộp có $5$ bi đỏ, $3$ bi xanh. Lấy $2$ bi không hoàn lại. Tính xác suất cả "
                "$2$ bi đều đỏ (phân số tối giản)."
            ),
            "5/14",
            "Ứng dụng thực tiễn Toán 12",
            2,
            0.25,
            "$P = \\frac{5}{8}\\cdot\\frac{4}{7} = \\frac{5}{14}$.",
            m_doc_id,
            m_doc_name,
        ),
        _short(
            "m-sh05",
            (
                "Thể tích khối tròn xoay khi quay $y = \\sqrt{x}$ ($0 \\le x \\le 4$) quanh "
                "$Ox$ bằng $k\\pi$. Tìm $k$."
            ),
            "8",
            "Ứng dụng thực tiễn Toán 12",
            2,
            0.25,
            "$V = \\pi\\int_0^4 x\\,dx = 8\\pi$.",
            m_doc_id,
            m_doc_name,
        ),
        _short(
            "m-sh06",
            (
                "Bể hộp chữ nhật không nắp đáy vuông cạnh $x$, thể tích $32\\text{ m}^3$. "
                "Tìm $x$ để diện tích toàn phần nhỏ nhất."
            ),
            "4",
            "Ứng dụng thực tiễn Toán 12",
            3,
            0.25,
            "$S(x) = x^2 + \\frac{128}{x}$ đạt cực tiểu tại $x = 4$.",
            m_doc_id,
            m_doc_name,
        ),
        _essay(
            "m-es01",
            (
                "Cho hàm số $y = x^3 - 3mx^2 + 3(m^2 - 1)x$.\na) Khảo sát và tìm cực trị của "
                "hàm số khi $m = 1$.\nb) Tìm $m$ để hai điểm cực trị $A, B$ cùng gốc tọa độ "
                "$O$ tạo thành tam giác có diện tích bằng $2$."
            ),
            1.5,
            "Tối ưu hóa & Biện luận tham số",
            3,
            (
                "a) Với $m = 1$: $y' = 3x^2 - 6x = 0 \\Leftrightarrow x = 0$ (CĐ $0$) và $x "
                "= 2$ (CT $-4$).\nb) Đường thẳng qua hai cực trị $AB: 2x + y - m(m^2 - 1) = "
                "0$. Tính $AB = 2\\sqrt{5}$ và $d(O, AB) = \\frac{|m(m^2-1)|}{\\sqrt{5}}$, "
                "giải $S_{\\triangle OAB} = 2$."
            ),
            [
                ("Tìm đúng cực đại $(0; 0)$ và cực tiểu $(2; -4)$ khi $m = 1$", 0.5),
                ("Lập phương trình đường thẳng đi qua hai điểm cực trị $A, B$", 0.5),
                ("Tính đúng diện tích tam giác $OAB$ và giải tìm $m$", 0.5),
            ],
            m_doc_id,
            m_doc_name,
        ),
    ]
    math_exam = _make_exam(
        key="exam-toan12",
        title="Đề minh họa BGD 2025 — Toán 12 (4 phần chuẩn Workshop)",
        subject="Toán",
        grade="12",
        minutes=90,
        instructions=(
            "Đề gồm 4 phần chuẩn BGD 2025: 12 câu TNKQ, 4 câu Đúng/Sai (a–d), 6 câu Trả lời "
            "ngắn và 1 bài Tự luận mở rộng. Tổng 10,0 điểm."
        ),
        doc_name=m_doc_name,
        doc_text=(
            "Đề minh họa Toán 12 theo cấu trúc BGD 2025 gồm 4 chuyên đề trọng tâm: Hàm số, "
            "Tích phân, Oxyz và Thống kê – Xác suất."
        ),
        questions=math_questions,
        matrix=[
            {"topic": "Hàm số & Đạo hàm", "type": "mcq", "targets": [2, 2, 0, 0], "points": 0.25},
            {
                "topic": "Nguyên hàm & Tích phân",
                "type": "mcq",
                "targets": [1, 2, 0, 0],
                "points": 0.25,
            },
            {"topic": "Hình học Oxyz", "type": "mcq", "targets": [2, 1, 0, 0], "points": 0.25},
            {
                "topic": "Thống kê & Xác suất",
                "type": "mcq",
                "targets": [1, 1, 0, 0],
                "points": 0.25,
            },
            {
                "topic": "Hàm số & Đạo hàm",
                "type": "truefalse",
                "targets": [0, 1, 0, 0],
                "points": 1.0,
            },
            {
                "topic": "Nguyên hàm & Tích phân",
                "type": "truefalse",
                "targets": [0, 0, 1, 0],
                "points": 1.0,
            },
            {"topic": "Hình học Oxyz", "type": "truefalse", "targets": [0, 0, 1, 0], "points": 1.0},
            {
                "topic": "Thống kê & Xác suất",
                "type": "truefalse",
                "targets": [0, 1, 0, 0],
                "points": 1.0,
            },
            {
                "topic": "Ứng dụng thực tiễn Toán 12",
                "type": "short",
                "targets": [0, 2, 3, 1],
                "points": 0.25,
            },
            {
                "topic": "Tối ưu hóa & Biện luận tham số",
                "type": "essay",
                "targets": [0, 0, 0, 1],
                "points": 1.5,
            },
        ],
        now_ms=now_ms,
        workflow_status="approved",
        owner_id=owner_id,
    )

    # 2. Tin học 12 — 2 hướng KHMT & Ứng dụng + câu 5 lựa chọn A-E
    it_doc_id = _ws_uuid("exam-tinhoc12-doc", owner_id=owner_id)
    it_doc_name = "Khung đề Tin học 12 · 2 định hướng KHMT & Ứng dụng"
    it_exam = _make_exam(
        key="exam-tinhoc12",
        title="Đề kiểm tra Tin học 12 — 2 hướng KHMT & Ứng dụng (có câu A–E)",
        subject="Tin học",
        grade="12",
        minutes=50,
        instructions=(
            "Thí sinh làm đủ Phần chung (có câu 5 lựa chọn A–E) và chọn một trong hai nhánh: "
            "KHMT hoặc Ứng dụng."
        ),
        doc_name=it_doc_name,
        doc_text=(
            "Tin học 12 GDPT 2018 gồm Phần chung (AI, Mạng, HTML/CSS) và 2 nhánh tự chọn "
            "KHMT & Ứng dụng."
        ),
        questions=[
            _mcq(
                "it-q01",
                (
                    "Thiết bị nào hoạt động ở tầng mạng để định tuyến gói tin giữa các mạng "
                    "LAN khác nhau?"
                ),
                ["Hub", "Repeater", "Router", "Access Point", "Patch Panel"],
                2,
                "Mạng & AI",
                0,
                1.0,
                "Router định tuyến gói tin theo địa chỉ IP (câu 5 lựa chọn A–E).",
                it_doc_id,
                it_doc_name,
            ),
            _mcq(
                "it-q02",
                "Giao thức nào truyền tải trang web có mã hóa bảo mật giữa trình duyệt và máy chủ?",
                ["FTP", "SMTP", "TELNET", "HTTPS", "ICMP"],
                3,
                "Mạng & AI",
                0,
                1.0,
                "HTTPS sử dụng TLS/SSL bảo mật dữ liệu (câu 5 lựa chọn A–E).",
                it_doc_id,
                it_doc_name,
            ),
            _mcq(
                "it-q03",
                "Nhận dạng giọng nói chuyển lời nói thành văn bản thuộc lĩnh vực nào của Tin học?",
                [
                    "Trí tuệ nhân tạo & Xử lý ngôn ngữ tự nhiên",
                    "Định dạng bảng tính thủ công",
                    "Nén ảnh tĩnh",
                    "Cấp phát cáp mạng",
                ],
                0,
                "Mạng & AI",
                1,
                1.0,
                "ASR là nhánh ứng dụng quan trọng của Trí tuệ nhân tạo.",
                it_doc_id,
                it_doc_name,
            ),
            _mcq(
                "it-q04",
                "Hành vi nào thể hiện đạo đức số khi chia sẻ học liệu trực tuyến?",
                [
                    "Ghi rõ nguồn trích dẫn và tôn trọng bản quyền tác giả",
                    "Sao chép không ghi nguồn",
                    "Đăng ảnh riêng tư chưa xin phép",
                    "Phát tán tin chưa kiểm chứng",
                ],
                0,
                "Mạng & AI",
                1,
                1.0,
                "Tôn trọng bản quyền là chuẩn mực ứng xử văn minh trên mạng.",
                it_doc_id,
                it_doc_name,
            ),
            _tf(
                "it-tf01",
                (
                    "Xét đoạn mã HTML bảng điểm dùng thẻ `<thead>`, `<th>`, `<tbody>`. Đánh "
                    "giá các nhận định sau:"
                ),
                [
                    "a) Thẻ `<thead>` nhóm phần hàng tiêu đề của bảng.",
                    "b) Thẻ `<th>` biểu diễn ô tiêu đề cột/hàng.",
                    "c) Một bảng HTML không được phép dùng chung với CSS.",
                    "d) Thuộc tính `border-collapse: collapse;` giúp gộp viền các ô liền kề.",
                ],
                [True, True, False, True],
                "HTML & CSS",
                1,
                2.0,
                "Bảng HTML luôn định dạng được bằng CSS nên ý c Sai.",
                it_doc_id,
                it_doc_name,
            ),
            _mcq(
                "it-cs01",
                (
                    "[Nhánh KHMT] Bài toán dự đoán điểm thi (số thực liên tục) trong Học máy "
                    "có giám sát là:"
                ),
                [
                    "Phân cụm",
                    "Hồi quy (Regression)",
                    "Luật kết hợp",
                    "Giảm chiều dữ liệu",
                    "Tìm đường ngắn nhất",
                ],
                1,
                "Học máy & Dữ liệu",
                1,
                2.0,
                "Dự đoán giá trị liên tục là bài toán Hồi quy.",
                it_doc_id,
                it_doc_name,
                choice_group="KHMT",
            ),
            _tf(
                "it-cs02",
                "[Nhánh KHMT] Trong tiền xử lý dữ liệu trước khi huấn luyện mô hình học máy:",
                [
                    "a) Cần xử lý dữ liệu thiếu và loại bỏ bản ghi nhiễu bất thường.",
                    "b) Tách tập train/test trước khi chuẩn hóa để tránh rò rỉ dữ liệu.",
                    "c) Nên trộn nhãn tập test vào tập train để đánh giá khách quan hơn.",
                    "d) Kiểm tra ngoại lai (outliers) giúp mô hình ổn định hơn.",
                ],
                [True, True, False, True],
                "Học máy & Dữ liệu",
                2,
                2.0,
                "Trộn test vào train gây data leakage nên c Sai.",
                it_doc_id,
                it_doc_name,
                choice_group="KHMT",
            ),
            _mcq(
                "it-ap01",
                (
                    '[Nhánh Ứng dụng] Khi mở liên kết ở tab mới bằng `target="_blank"`, '
                    "thuộc tính an toàn nên đi kèm là:"
                ),
                [
                    'rel="noopener noreferrer"',
                    'alt="link"',
                    'controls="true"',
                    'type="reset"',
                    'async="false"',
                ],
                0,
                "Thiết kế Web & Hệ thống",
                1,
                2.0,
                "`noopener noreferrer` bảo vệ cửa sổ gốc khỏi tab mới.",
                it_doc_id,
                it_doc_name,
                choice_group="Ứng dụng",
            ),
            _tf(
                "it-ap02",
                "[Nhánh Ứng dụng] Trong thiết kế web đáp ứng (Responsive) và sao lưu phòng máy:",
                [
                    "a) Giao diện đáp ứng tự thích nghi giữa màn hình máy tính và điện thoại.",
                    "b) Thuộc tính `alt` hỗ trợ trình đọc màn hình cho người khiếm thị.",
                    "c) Nên dùng mật khẩu `123456` cho tài khoản quản trị để dễ nhớ.",
                    "d) Quy tắc sao lưu 3–2–1 giúp giảm nguy cơ mất dữ liệu.",
                ],
                [True, True, False, True],
                "Thiết kế Web & Hệ thống",
                2,
                2.0,
                "Mật khẩu yếu gây mất an toàn hệ thống nên c Sai.",
                it_doc_id,
                it_doc_name,
                choice_group="Ứng dụng",
            ),
        ],
        matrix=[
            {"topic": "Mạng & AI", "type": "mcq", "targets": [2, 2, 0, 0], "points": 1.0},
            {"topic": "HTML & CSS", "type": "truefalse", "targets": [0, 1, 0, 0], "points": 2.0},
            {
                "topic": "Học máy & Dữ liệu",
                "type": "mcq",
                "targets": [0, 1, 0, 0],
                "points": 2.0,
                "choiceGroup": "KHMT",
            },
            {
                "topic": "Học máy & Dữ liệu",
                "type": "truefalse",
                "targets": [0, 0, 1, 0],
                "points": 2.0,
                "choiceGroup": "KHMT",
            },
            {
                "topic": "Thiết kế Web & Hệ thống",
                "type": "mcq",
                "targets": [0, 1, 0, 0],
                "points": 2.0,
                "choiceGroup": "Ứng dụng",
            },
            {
                "topic": "Thiết kế Web & Hệ thống",
                "type": "truefalse",
                "targets": [0, 0, 1, 0],
                "points": 2.0,
                "choiceGroup": "Ứng dụng",
            },
        ],
        now_ms=now_ms - 60_000,
        owner_id=owner_id,
    )

    # 3. Vật lí 12 — Nhiệt học & Điện từ (kèm bảng thí nghiệm có caption & hasHeader)
    p_doc_id = _ws_uuid("exam-vatli12-doc", owner_id=owner_id)
    p_doc_name = "Tư liệu thí nghiệm Vật lí 12 · Nhiệt học & Điện từ"
    phys_table = {
        "id": _ws_uuid("phys-table-1", owner_id=owner_id),
        "caption": "Bảng 1. Kết quả đo nhiệt độ nước theo thời gian đun (P = 120 W, m = 0,20 kg)",
        "hasHeader": True,
        "rows": [
            ["Lần đo", "Thời gian t (s)", "Nhiệt độ T (°C)", "Độ tăng ΔT (K)", "Nhiệt lượng Q (J)"],
            ["1", "0", "25,0", "0,0", "0"],
            ["2", "60", "33,5", "8,5", "7 200"],
            ["3", "120", "42,1", "17,1", "14 400"],
            ["4", "180", "50,6", "25,6", "21 600"],
            ["5", "240", "59,2", "34,2", "28 800"],
        ],
    }
    phys_exam = _make_exam(
        key="exam-vatli12",
        title="Đề kiểm tra Vật lí 12 — Nhiệt học & Điện từ (có bảng thí nghiệm)",
        subject="Vật lí",
        grade="12",
        minutes=50,
        instructions=(
            "Đề gồm TNKQ, Đúng/Sai từ bảng số liệu thí nghiệm và Trả lời ngắn. Tổng 10,0 điểm."
        ),
        doc_name=p_doc_name,
        doc_text="Vật lí 12: Định luật I nhiệt động lực học, khí lí tưởng và cảm ứng điện từ.",
        questions=[
            _mcq(
                "p-q01",
                "Trong hệ thức $\\Delta U = A + Q$, quy ước $Q > 0$ biểu thị điều gì?",
                [
                    "Hệ truyền nhiệt ra ngoài",
                    "Hệ nhận nhiệt lượng từ môi trường",
                    "Hệ thực hiện công",
                    "Nội năng không đổi",
                ],
                1,
                "Nhiệt học",
                0,
                1.0,
                "$Q > 0$: hệ nhận nhiệt lượng.",
                p_doc_id,
                p_doc_name,
            ),
            _mcq(
                "p-q02",
                "Đơn vị SI của nhiệt dung riêng là:",
                [
                    "$\\text{J/kg}$",
                    "$\\text{J/(kg}\\cdot\\text{K)}$",
                    "$\\text{J/K}$",
                    "$\\text{W/K}$",
                ],
                1,
                "Nhiệt học",
                0,
                1.0,
                "$c = Q / (m\\Delta T)$ đo bằng $\\text{J/(kg}\\cdot\\text{K)}$.",
                p_doc_id,
                p_doc_name,
            ),
            _mcq(
                "p-q03",
                "Nhiệt độ $27^\\circ\\text{C}$ tương ứng với bao nhiêu Kelvin?",
                ["$246\\text{ K}$", "$273\\text{ K}$", "$300\\text{ K}$", "$310\\text{ K}$"],
                2,
                "Nhiệt học",
                1,
                1.0,
                "$T = 27 + 273 = 300\\text{ K}$.",
                p_doc_id,
                p_doc_name,
            ),
            _mcq(
                "p-q04",
                (
                    "Lực từ tác dụng lên đoạn dây dẫn dài $l$ mang dòng điện $I$ đặt vuông "
                    "góc từ trường $B$ là:"
                ),
                ["$F = BIl$", "$F = BI/l$", "$F = 0$", "$F = B/(Il)$"],
                0,
                "Điện từ",
                0,
                1.0,
                "$\\sin 90^\\circ = 1 \\Rightarrow F = BIl$.",
                p_doc_id,
                p_doc_name,
            ),
            _tf(
                "p-tf01",
                (
                    "Dựa vào bảng số liệu thí nghiệm đo nhiệt dung riêng của nước ($m = "
                    "0{,}20\\text{ kg}$, $P = 120\\text{ W}$), xét các nhận định:"
                ),
                [
                    "a) Sau $240\\text{ s}$, nhiệt lượng tỏa ra là $28\\,800\\text{ J}$.",
                    "b) Độ tăng nhiệt độ tỉ lệ gần như tuyến tính với thời gian đun.",
                    "c) Từ lần đo 5, $c \\approx 4\\,211\\text{ J/(kg}\\cdot\\text{K)}$.",
                    "d) Hao phí nhiệt ra môi trường làm $c$ đo được nhỏ hơn giá trị thực.",
                ],
                [True, True, True, False],
                "Thí nghiệm nhiệt dung riêng",
                2,
                2.0,
                (
                    "Hao phí nhiệt làm $\\Delta T$ giảm nên $c = Pt/(m\\Delta T)$ đo được "
                    "lớn hơn thực tế."
                ),
                p_doc_id,
                p_doc_name,
                tables=[phys_table],
            ),
            _tf(
                "p-tf02",
                (
                    "Khung dây $N = 100$ vòng, $S = 20\\text{ cm}^2$ vuông góc $\\vec{B}$. "
                    "Trong $0{,}2\\text{ s}$, $B$ tăng đều từ $0{,}1\\text{ T}$ lên "
                    "$0{,}5\\text{ T}$:"
                ),
                [
                    "a) Diện tích mỗi vòng là $2\\times 10^{-3}\\text{ m}^2$.",
                    "b) Độ biến thiên từ thông $\\Delta\\Phi = 0{,}08\\text{ Wb}$.",
                    "c) Suất điện động cảm ứng có độ lớn $0{,}4\\text{ V}$.",
                    "d) Khi $B$ không đổi thì suất điện động cảm ứng đạt cực đại.",
                ],
                [True, True, True, False],
                "Điện từ",
                2,
                2.0,
                "Khi $B$ không đổi thì $\\Delta\\Phi = 0 \\Rightarrow e_c = 0$.",
                p_doc_id,
                p_doc_name,
            ),
            _short(
                "p-sh01",
                (
                    "Nén đẳng nhiệt lượng khí từ $6\\text{ lít}$ ($2\\text{ atm}$) xuống "
                    "$3\\text{ lít}$. Tính áp suất mới (atm)."
                ),
                "4",
                "Tính toán Nhiệt – Điện từ",
                2,
                1.0,
                "$p_2 = p_1 V_1 / V_2 = 4\\text{ atm}$.",
                p_doc_id,
                p_doc_name,
            ),
            _short(
                "p-sh02",
                (
                    "Khung dây $R = 2\\,\\Omega$ có suất điện động cảm ứng $0{,}5\\text{ "
                    "V}$. Tính cường độ dòng cảm ứng (A)."
                ),
                "0,25",
                "Tính toán Nhiệt – Điện từ",
                3,
                1.0,
                "$I_c = 0{,}5 / 2 = 0{,}25\\text{ A}$.",
                p_doc_id,
                p_doc_name,
            ),
        ],
        matrix=[
            {"topic": "Nhiệt học", "type": "mcq", "targets": [2, 1, 0, 0], "points": 1.0},
            {"topic": "Điện từ", "type": "mcq", "targets": [1, 0, 0, 0], "points": 1.0},
            {
                "topic": "Thí nghiệm nhiệt dung riêng",
                "type": "truefalse",
                "targets": [0, 0, 1, 0],
                "points": 2.0,
            },
            {"topic": "Điện từ", "type": "truefalse", "targets": [0, 0, 1, 0], "points": 2.0},
            {
                "topic": "Tính toán Nhiệt – Điện từ",
                "type": "short",
                "targets": [0, 0, 1, 1],
                "points": 1.0,
            },
        ],
        now_ms=now_ms - 120_000,
        owner_id=owner_id,
    )

    # 4. Hóa học 12 — Este, Lipit & Pin điện hóa
    c_doc_id = _ws_uuid("exam-hoahoc12-doc", owner_id=owner_id)
    c_doc_name = "Chuyên đề Hóa học 12 · Este, Lipit & Pin điện hóa"
    chem_exam = _make_exam(
        key="exam-hoahoc12",
        title="Đề kiểm tra Hóa học 12 — Este, Lipit & Pin điện hóa (KaTeX chuẩn)",
        subject="Hóa học",
        grade="12",
        minutes=50,
        instructions=(
            "Cho $\\text{H}=1, \\text{C}=12, \\text{O}=16, \\text{Na}=23$. Tổng điểm 10,0."
        ),
        doc_name=c_doc_name,
        doc_text="Hóa học 12: Este, Lipit và Pin điện hóa Galvani Zn–Cu.",
        questions=[
            _mcq(
                "c-q01",
                "Công thức cấu tạo thu gọn của ethyl acetate là:",
                [
                    "$\\text{HCOOCH}_3$",
                    "$\\text{CH}_3\\text{COOCH}_3$",
                    "$\\text{CH}_3\\text{COOC}_2\\text{H}_5$",
                    "$\\text{C}_2\\text{H}_5\\text{COOCH}_3$",
                ],
                2,
                "Este & Lipit",
                0,
                1.0,
                "Ethyl acetate là $\\text{CH}_3\\text{COOC}_2\\text{H}_5$.",
                c_doc_id,
                c_doc_name,
            ),
            _mcq(
                "c-q02",
                "Este nào có mùi thơm đặc trưng của chuối chín?",
                ["Isoamyl acetate", "Methyl formate", "Vinyl acetate", "Phenyl acetate"],
                0,
                "Este & Lipit",
                0,
                1.0,
                "Isoamyl acetate có mùi chuối chín.",
                c_doc_id,
                c_doc_name,
            ),
            _mcq(
                "c-q03",
                "Trong pin Galvani $\\text{Zn}-\\text{Cu}$, quá trình oxi hóa xảy ra ở đâu?",
                ["Anode ($\\text{Zn}$)", "Cathode ($\\text{Cu}$)", "Cầu muối", "Mạch ngoài"],
                0,
                "Pin điện hóa",
                0,
                1.0,
                "Ở anode: $\\text{Zn} \\rightarrow \\text{Zn}^{2+} + 2e^-$.",
                c_doc_id,
                c_doc_name,
            ),
            _mcq(
                "c-q04",
                (
                    "Biết $E^\\circ_{\\text{Zn}^{2+}/\\text{Zn}} = -0{,}76\\text{ V}$, "
                    "$E^\\circ_{\\text{Cu}^{2+}/\\text{Cu}} = +0{,}34\\text{ V}$. Sức điện "
                    "động chuẩn của pin $\\text{Zn}-\\text{Cu}$ bằng:"
                ),
                [
                    "$0{,}42\\text{ V}$",
                    "$1{,}10\\text{ V}$",
                    "$-1{,}10\\text{ V}$",
                    "$0{,}76\\text{ V}$",
                ],
                1,
                "Pin điện hóa",
                1,
                1.0,
                "$E^\\circ_{\\text{pin}} = 0{,}34 - (-0{,}76) = 1{,}10\\text{ V}$.",
                c_doc_id,
                c_doc_name,
            ),
            _tf(
                "c-tf01",
                (
                    "Đun nóng $4{,}4\\text{ g}$ $\\text{CH}_3\\text{COOC}_2\\text{H}_5$ "
                    "($M=88$) với $100\\text{ mL}$ dung dịch $\\text{NaOH } 1\\text{ M}$:"
                ),
                [
                    "a) Số mol este là $0{,}05\\text{ mol}$.",
                    "b) Đây là phản ứng xà phòng hóa một chiều.",
                    "c) Sau phản ứng dư $0{,}05\\text{ mol}$ $\\text{NaOH}$.",
                    "d) Dung dịch sau phản ứng tách thành hai lớp không tan.",
                ],
                [True, True, True, False],
                "Este & Lipit",
                2,
                2.0,
                "Muối $\\text{CH}_3\\text{COONa}$ và ethanol đều tan tốt tạo dung dịch đồng nhất.",
                c_doc_id,
                c_doc_name,
            ),
            _tf(
                "c-tf02",
                (
                    "Pin Galvani tạo từ $\\text{Fe}^{2+}/\\text{Fe}$ ($-0{,}44\\text{ V}$) "
                    "và $\\text{Ag}^+/\\text{Ag}$ ($+0{,}80\\text{ V}$):"
                ),
                [
                    "a) Thanh $\\text{Fe}$ là anode.",
                    "b) Tại cathode xảy ra sự khử $\\text{Ag}^+ + e^- \\rightarrow \\text{Ag}$.",
                    "c) $E^\\circ_{\\text{pin}} = 1{,}24\\text{ V}$.",
                    "d) Khối lượng thanh $\\text{Fe}$ tăng dần khi pin hoạt động.",
                ],
                [True, True, True, False],
                "Pin điện hóa",
                2,
                2.0,
                "Thanh $\\text{Fe}$ tan dần nên khối lượng giảm.",
                c_doc_id,
                c_doc_name,
            ),
            _short(
                "c-sh01",
                (
                    "Xà phòng hóa hoàn toàn $8{,}8\\text{ g}$ ethyl acetate bằng "
                    "$\\text{NaOH}$ vừa đủ. Tính khối lượng muối $\\text{CH}_3\\text{COONa}$ "
                    "thu được (g)."
                ),
                "8,2",
                "Tính toán Hóa 12",
                2,
                1.0,
                "$0{,}1 \\times 82 = 8{,}2\\text{ g}$.",
                c_doc_id,
                c_doc_name,
            ),
            _short(
                "c-sh02",
                (
                    "Tính $E^\\circ_{\\text{pin}}$ (V) của pin $\\text{Mg}-\\text{Cu}$ "
                    "($E^\\circ_{\\text{Mg}^{2+}/\\text{Mg}}=-2{,}36\\text{ V}$, "
                    "$E^\\circ_{\\text{Cu}^{2+}/\\text{Cu}}=+0{,}34\\text{ V}$)."
                ),
                "2,7",
                "Tính toán Hóa 12",
                3,
                1.0,
                "$0{,}34 - (-2{,}36) = 2{,}70\\text{ V}$.",
                c_doc_id,
                c_doc_name,
            ),
        ],
        matrix=[
            {"topic": "Este & Lipit", "type": "mcq", "targets": [2, 0, 0, 0], "points": 1.0},
            {"topic": "Pin điện hóa", "type": "mcq", "targets": [1, 1, 0, 0], "points": 1.0},
            {"topic": "Este & Lipit", "type": "truefalse", "targets": [0, 0, 1, 0], "points": 2.0},
            {"topic": "Pin điện hóa", "type": "truefalse", "targets": [0, 0, 1, 0], "points": 2.0},
            {"topic": "Tính toán Hóa 12", "type": "short", "targets": [0, 0, 1, 1], "points": 1.0},
        ],
        now_ms=now_ms - 180_000,
        owner_id=owner_id,
    )

    # 5. Ngữ văn 12 — Đọc hiểu & Nghị luận kèm barem
    v_doc_id = _ws_uuid("exam-nguvan12-doc", owner_id=owner_id)
    v_doc_name = "Ngữ liệu Đọc hiểu & Nghị luận Ngữ văn 12 · Workshop"
    v_quote = (
        "Tuổi trẻ đôi khi giống như khoảng lặng trước bình minh: vừa chênh vênh trước "
        "những ngã rẽ, "
        "vừa rực sáng bởi khát vọng tự mình viết nên hành trình. Điều làm nên bản lĩnh "
        "của một con người "
        "không phải là chưa từng vấp ngã, mà là sau mỗi lần đối diện với giới hạn của "
        "bản thân, họ biết lắng nghe, "
        "sửa sai và bước tiếp bằng sự tỉnh táo lẫn lòng nhân ái."
    )
    lit_exam = _make_exam(
        key="exam-nguvan12",
        title="Đề kiểm tra Ngữ văn 12 — Đọc hiểu & Nghị luận (kèm barem chấm)",
        subject="Ngữ văn",
        grade="12",
        minutes=120,
        instructions=(
            "Phần I. Đọc hiểu (4,0 điểm). Phần II. Viết: Nghị luận xã hội (2,0 điểm) và Nghị "
            "luận văn học (4,0 điểm)."
        ),
        doc_name=v_doc_name,
        doc_text=v_quote,
        quote_text=v_quote,
        full_exam=True,
        questions=[
            _essay(
                "v-e01",
                "Xác định phương thức biểu đạt chính của đoạn ngữ liệu trên.",
                1.0,
                "Đọc hiểu",
                0,
                "Phương thức biểu đạt chính: Nghị luận.",
                [("Nêu đúng phương thức biểu đạt chính: Nghị luận", 1.0)],
                v_doc_id,
                v_doc_name,
            ),
            _essay(
                "v-e02",
                (
                    "Phân tích tác dụng của biện pháp tu từ so sánh trong câu: "
                    '"Tuổi trẻ đôi khi giống như khoảng lặng trước bình minh...".'
                ),
                1.5,
                "Đọc hiểu",
                1,
                (
                    "So sánh tuổi trẻ với khoảng lặng trước bình minh làm nổi bật trạng thái "
                    "vừa băn khoăn vừa rực sáng khát vọng."
                ),
                [
                    ("Chỉ đúng phép so sánh", 0.5),
                    ("Phân tích rõ tác dụng nghệ thuật và nội dung", 1.0),
                ],
                v_doc_id,
                v_doc_name,
            ),
            _essay(
                "v-e03",
                (
                    'Theo anh/chị, vì sao cần kết hợp cả "sự tỉnh táo" lẫn '
                    '"lòng nhân ái" sau mỗi lần vấp ngã?'
                ),
                1.5,
                "Đọc hiểu",
                2,
                (
                    "Tỉnh táo giúp nhận diện nguyên nhân và điều chỉnh đúng hướng; nhân ái "
                    "giữ tâm thế bao dung, không cực đoan."
                ),
                [
                    ("Giải thích hợp lý ý nghĩa của sự tỉnh táo", 0.75),
                    ("Giải thích hợp lý ý nghĩa của lòng nhân ái và sự gắn kết", 0.75),
                ],
                v_doc_id,
                v_doc_name,
            ),
            _essay(
                "v-e04",
                (
                    "Viết đoạn văn nghị luận (khoảng 200 chữ) về ý nghĩa của việc dám đối "
                    "diện với giới hạn của bản thân."
                ),
                2.0,
                "Nghị luận xã hội",
                2,
                "Đảm bảo hình thức đoạn văn, lập luận rõ ràng, có dẫn chứng và liên hệ bản thân.",
                [
                    ("Đảm bảo cấu trúc đoạn văn và giải thích vấn đề", 0.5),
                    ("Phân tích sâu ý nghĩa kèm dẫn chứng phù hợp", 1.0),
                    ("Bàn luận mở rộng và rút ra bài học nhận thức", 0.5),
                ],
                v_doc_id,
                v_doc_name,
            ),
            _essay(
                "v-e05",
                (
                    "Viết bài văn nghị luận (khoảng 600 chữ) phân tích vẻ đẹp con người vượt "
                    "qua nghịch cảnh trong một tác phẩm văn học hiện đại Việt Nam."
                ),
                4.0,
                "Nghị luận văn học",
                3,
                (
                    "Bố cục 3 phần chặt chẽ, phân tích sâu nhân vật và nghệ thuật tự sự, "
                    "giàu cảm xúc và sáng tạo."
                ),
                [
                    ("Xác định đúng vấn đề và giới thiệu tác phẩm", 0.75),
                    ("Phân tích diễn biến tâm lý, phẩm giá nhân vật bằng dẫn chứng cụ thể", 1.75),
                    ("Đánh giá nghệ thuật xây dựng nhân vật", 0.75),
                    ("Sáng tạo, liên hệ mở rộng và chuẩn diễn đạt", 0.75),
                ],
                v_doc_id,
                v_doc_name,
            ),
        ],
        matrix=[
            {
                "topic": "Đọc hiểu",
                "type": "essay",
                "targets": [1, 1, 1, 0],
                "pointsByLevel": [1.0, 1.5, 1.5, None],
            },
            {"topic": "Nghị luận xã hội", "type": "essay", "targets": [0, 0, 1, 0], "points": 2.0},
            {"topic": "Nghị luận văn học", "type": "essay", "targets": [0, 0, 0, 1], "points": 4.0},
        ],
        now_ms=now_ms - 240_000,
        owner_id=owner_id,
    )

    # 6. Tiếng Anh 12 — Cấu trúc BGD 2025
    e_doc_id = _ws_uuid("exam-tienganh12-doc", owner_id=owner_id)
    e_doc_name = "Reading & Cloze Materials · English 12 BGD 2025"
    eng_quote = (
        "In an era where artificial intelligence generates articles within seconds, "
        "digital literacy "
        "has become an essential life skill. Digitally literate learners verify sources, "
        "compare perspectives, "
        "and question emotional language before sharing information online."
    )
    eng_exam = _make_exam(
        key="exam-tienganh12",
        title="Đề minh họa BGD 2025 — Tiếng Anh 12 (Đọc điền, Sắp xếp, Đọc hiểu)",
        subject="Tiếng Anh",
        grade="12",
        minutes=50,
        instructions=(
            "Choose the letter A, B, C, or D to indicate the best answer to each question."
        ),
        doc_name=e_doc_name,
        doc_text=eng_quote,
        quote_text=eng_quote,
        questions=[
            _mcq(
                "e-q01",
                "Participants will take part (1) _____ planting native trees on Green Campus Day.",
                ["in", "on", "at", "for"],
                0,
                "Đọc điền thông báo",
                0,
                1.0,
                "Cụm cố định: take part in + V-ing.",
                e_doc_id,
                e_doc_name,
            ),
            _mcq(
                "e-q02",
                "Together, we can build an (2) _____ learning environment.",
                ["eco-friendly", "ecology", "ecologist", "ecologically"],
                0,
                "Đọc điền thông báo",
                0,
                1.0,
                "Tính từ đứng trước danh từ learning environment.",
                e_doc_id,
                e_doc_name,
            ),
            _mcq(
                "e-q03",
                "Remember (3) _____ at the main gate by 7:30 a.m.",
                ["gathering", "to gather", "gather", "gathered"],
                1,
                "Đọc điền thông báo",
                1,
                1.0,
                "Remember + to V: nhớ phải làm gì.",
                e_doc_id,
                e_doc_name,
            ),
            _mcq(
                "e-q04",
                (
                    "Choose the best arrangement:\na. Nam: Thanks! I practiced speaking "
                    "every evening.\nb. Linh: Congratulations on winning first prize!\nc. "
                    "Linh: Your hard work really paid off."
                ),
                ["b - a - c", "a - b - c", "c - b - a", "b - c - a"],
                0,
                "Sắp xếp hội thoại & đoạn văn",
                1,
                1.0,
                "Chúc mừng (b) → Cảm ơn (a) → Khen ngợi (c).",
                e_doc_id,
                e_doc_name,
            ),
            _mcq(
                "e-q05",
                (
                    "Choose the best paragraph order:\na. Secondly, it helps workers adapt "
                    "to technology.\nb. Lifelong learning is no longer optional.\nc. First "
                    "of all, it keeps the mind active.\nd. Therefore, daily study habits "
                    "bring lasting benefits."
                ),
                ["b - c - a - d", "c - b - a - d", "b - a - c - d", "d - b - c - a"],
                0,
                "Sắp xếp hội thoại & đoạn văn",
                2,
                1.0,
                "Topic sentence (b) → First (c) → Secondly (a) → Conclusion (d).",
                e_doc_id,
                e_doc_name,
            ),
            _mcq(
                "e-q06",
                "What is the main idea of the passage on digital literacy?",
                [
                    "Social media should be banned",
                    "Digital literacy helps students verify online information critically",
                    "AI replaces teachers",
                    "Books are outdated",
                ],
                1,
                "Đọc hiểu",
                0,
                1.0,
                "Đoạn văn nhấn mạnh kỹ năng kiểm chứng thông tin thời đại AI.",
                e_doc_id,
                e_doc_name,
            ),
            _mcq(
                "e-q07",
                'The word "verify" in the passage is closest in meaning to _____.',
                ["ignore", "check the accuracy of", "delete", "advertise"],
                1,
                "Đọc hiểu",
                1,
                1.0,
                "Verify = kiểm chứng độ chính xác.",
                e_doc_id,
                e_doc_name,
            ),
            _mcq(
                "e-q08",
                "Which habit is NOT mentioned for digitally literate learners?",
                [
                    "Verifying sources",
                    "Comparing perspectives",
                    "Questioning emotional language",
                    "Creating viral ads",
                ],
                3,
                "Đọc hiểu",
                1,
                1.0,
                "Bài không nhắc đến tạo quảng cáo lan truyền.",
                e_doc_id,
                e_doc_name,
            ),
            _mcq(
                "e-q09",
                "Why is digital literacy essential in the AI era?",
                [
                    "Because AI can generate articles within seconds",
                    "Because exams are cancelled",
                    "Because libraries are closed",
                    "Because print newspapers disappeared",
                ],
                0,
                "Đọc hiểu",
                2,
                1.0,
                "Câu mở đầu nêu rõ AI tạo bài viết chỉ trong vài giây.",
                e_doc_id,
                e_doc_name,
            ),
            _mcq(
                "e-q10",
                "What can be inferred about overly emotional headlines?",
                [
                    "They are always scientific",
                    "They may mislead readers and require closer verification",
                    "They cannot be read online",
                    "They are preferred in textbooks",
                ],
                1,
                "Đọc hiểu",
                3,
                1.0,
                "Cần đặt câu hỏi với ngôn ngữ kích động để tránh bị dẫn dắt.",
                e_doc_id,
                e_doc_name,
            ),
        ],
        matrix=[
            {"topic": "Đọc điền thông báo", "type": "mcq", "targets": [2, 1, 0, 0], "points": 1.0},
            {
                "topic": "Sắp xếp hội thoại & đoạn văn",
                "type": "mcq",
                "targets": [0, 1, 1, 0],
                "points": 1.0,
            },
            {"topic": "Đọc hiểu", "type": "mcq", "targets": [1, 2, 1, 1], "points": 1.0},
        ],
        now_ms=now_ms - 300_000,
        owner_id=owner_id,
    )

    return [math_exam, it_exam, phys_exam, chem_exam, lit_exam, eng_exam]


def _build_question_bank_items(*, owner_id: str = "local") -> list[tuple[str, dict[str, Any]]]:
    """32 câu hỏi Ngân hàng trải rộng 9 môn, đủ 4 mức Nhận biết–Thông hiểu–Vận dụng–Vận dụng cao."""
    specs: list[tuple[str, str, str, str, str, int, float, list[str], dict[str, Any]]] = [
        (
            "qb-01",
            "Toán",
            "12",
            "Hàm số & Đạo hàm",
            "mcq",
            0,
            0.25,
            ["BGD2025", "Workshop"],
            {
                "type": "mcq",
                "stem": "Hàm số $y = x^3 - 3x$ đạt cực tiểu tại điểm nào?",
                "options": ["$x = -1$", "$x = 0$", "$x = 1$", "$x = 3$"],
                "answer": 2,
                "answerKnown": True,
                "explanation": "$y' = 3x^2 - 3$ đổi dấu $-$ sang $+$ qua $x = 1$.",
            },
        ),
        (
            "qb-02",
            "Toán",
            "12",
            "Nguyên hàm & Tích phân",
            "mcq",
            1,
            0.25,
            ["BGD2025", "Tích phân"],
            {
                "type": "mcq",
                "stem": "Giá trị tích phân $\\int_0^{\\pi/2} \\sin x\\,dx$ bằng:",
                "options": ["$0$", "$1$", "$-1$", "$2$"],
                "answer": 1,
                "answerKnown": True,
                "explanation": "$[-\\cos x]_0^{\\pi/2} = 0 - (-1) = 1$.",
            },
        ),
        (
            "qb-03",
            "Toán",
            "12",
            "Hình học Oxyz",
            "short",
            2,
            0.5,
            ["BGD2025", "Oxyz"],
            {
                "type": "short",
                "stem": (
                    "Tính khoảng cách từ $M(1; 2; 2)$ tới mặt phẳng $(P): 2x - 2y + z - 3 = 0$."
                ),
                "options": [],
                "answer": None,
                "answerText": "1",
                "answerKnown": True,
                "explanation": "$d = \\frac{|2 - 4 + 2 - 3|}{\\sqrt{4+4+1}} = \\frac{3}{3} = 1$.",
            },
        ),
        (
            "qb-04",
            "Toán",
            "12",
            "Xác suất có điều kiện",
            "truefalse",
            3,
            1.0,
            ["BGD2025", "Bayes"],
            {
                "type": "truefalse",
                "stem": (
                    "Cho $P(A) = 0{,}4$, $P(B \\mid A) = 0{,}5$, $P(B \\mid \\overline{A}) = "
                    "0{,}25$. Xét các mệnh đề:"
                ),
                "options": [
                    "a) $P(\\overline{A}) = 0{,}6$.",
                    "b) $P(A \\cap B) = 0{,}2$.",
                    "c) $P(B) = 0{,}35$.",
                    "d) $P(A \\mid B) = \\frac{4}{7}$.",
                ],
                "truthValues": [True, True, True, True],
                "answerKnown": True,
                "explanation": (
                    "$P(B) = 0{,}4\\cdot 0{,}5 + 0{,}6\\cdot 0{,}25 = 0{,}35$; $P(A\\mid B) "
                    "= 0{,}2/0{,}35 = 4/7$."
                ),
            },
        ),
        (
            "qb-05",
            "Tin học",
            "12",
            "Mạng máy tính",
            "mcq",
            0,
            0.25,
            ["BGD2025", "5 lựa chọn"],
            {
                "type": "mcq",
                "stem": (
                    "Thiết bị nào chuyển tiếp khung dữ liệu dựa trên địa chỉ MAC trong mạng LAN?"
                ),
                "options": ["Repeater", "Hub", "Switch", "Modem", "Firewall phần mềm"],
                "answer": 2,
                "answerKnown": True,
                "explanation": "Switch hoạt động ở tầng liên kết dữ liệu dựa vào bảng địa chỉ MAC.",
            },
        ),
        (
            "qb-06",
            "Tin học",
            "12",
            "HTML & CSS",
            "mcq",
            1,
            0.25,
            ["Web", "GDPT2018"],
            {
                "type": "mcq",
                "stem": "Trong HTML5, thẻ nào khai báo nội dung điều hướng chính của trang web?",
                "options": ["`<nav>`", "`<footer>`", "`<aside>`", "`<mark>`"],
                "answer": 0,
                "answerKnown": True,
                "explanation": "Thẻ ngữ nghĩa `<nav>` biểu thị khu vực điều hướng.",
            },
        ),
        (
            "qb-07",
            "Tin học",
            "12",
            "Học máy KHMT",
            "truefalse",
            2,
            1.0,
            ["KHMT", "Workshop"],
            {
                "type": "truefalse",
                "stem": "Xét bài toán phân loại nhị phân trong Học máy:",
                "options": [
                    "a) Precision đo tỉ lệ dự đoán dương tính đúng.",
                    "b) Recall đo khả năng phát hiện đúng các mẫu dương tính thực tế.",
                    (
                        "c) Overfitting xảy ra khi mô hình học thuộc dữ liệu huấn luyện "
                        "nhưng kém tổng quát trên dữ liệu mới."
                    ),
                    (
                        "d) Luôn chọn mô hình có sai số bằng 0 trên tập train bất chấp kết "
                        "quả tập validation."
                    ),
                ],
                "truthValues": [True, True, True, False],
                "answerKnown": True,
                "explanation": "Sai số bằng 0 trên train thường là overfitting nên ý d Sai.",
            },
        ),
        (
            "qb-08",
            "Tin học",
            "12",
            "An toàn hệ thống",
            "essay",
            3,
            1.5,
            ["Ứng dụng", "An ninh mạng"],
            {
                "type": "essay",
                "stem": (
                    "Đề xuất quy trình sao lưu dữ liệu 3–2–1 và phân quyền truy cập tối "
                    "thiểu cho phòng máy thực hành của trường THPT."
                ),
                "options": [],
                "answer": None,
                "answerKnown": False,
                "explanation": (
                    "Gồm 3 bản sao, 2 loại phương tiện lưu trữ khác nhau, 1 bản ngoài vị trí "
                    "vật lý; tài khoản học sinh không có quyền Administrator."
                ),
                "rubric": [
                    {"text": "Trình bày đúng nguyên tắc sao lưu 3–2–1", "points": 0.75},
                    {
                        "text": "Nêu giải pháp phân quyền tối thiểu và lịch kiểm thử khôi phục",
                        "points": 0.75,
                    },
                ],
            },
        ),
        (
            "qb-09",
            "Vật lí",
            "12",
            "Vật lí nhiệt",
            "mcq",
            0,
            0.25,
            ["Nhiệt học"],
            {
                "type": "mcq",
                "stem": (
                    "Nhiệt nóng chảy riêng $\\lambda$ của một chất rắn kết tinh có đơn vị SI là:"
                ),
                "options": [
                    "$\\text{J/kg}$",
                    "$\\text{J/(kg}\\cdot\\text{K)}$",
                    "$\\text{J/m}^3$",
                    "$\\text{W/kg}$",
                ],
                "answer": 0,
                "answerKnown": True,
                "explanation": "$Q = \\lambda m \\Rightarrow \\lambda = Q/m$ (J/kg).",
            },
        ),
        (
            "qb-10",
            "Vật lí",
            "12",
            "Khí lí tưởng",
            "mcq",
            1,
            0.25,
            ["Khí lí tưởng"],
            {
                "type": "mcq",
                "stem": (
                    "Trong quá trình đẳng tích của một lượng khí lí tưởng xác định, áp suất "
                    "tỉ lệ thuận với:"
                ),
                "options": [
                    "Nhiệt độ Celsius",
                    "Nhiệt độ tuyệt đối Kelvin",
                    "Thể tích bình chứa",
                    "Khối lượng riêng không đổi",
                ],
                "answer": 1,
                "answerKnown": True,
                "explanation": "Định luật Charles: $p / T = \\text{const}$.",
            },
        ),
        (
            "qb-11",
            "Vật lí",
            "12",
            "Cảm ứng điện từ",
            "short",
            2,
            0.5,
            ["Điện từ", "BGD2025"],
            {
                "type": "short",
                "stem": (
                    "Một khung dây $50$ vòng có từ thông biến thiên đều $0{,}04\\text{ Wb}$ "
                    "trong $0{,}1\\text{ s}$. Tính độ lớn suất điện động cảm ứng (V)."
                ),
                "options": [],
                "answer": None,
                "answerText": "20",
                "answerKnown": True,
                "explanation": (
                    "$|e_c| = N|\\Delta\\Phi/\\Delta t| = 50 \\times 0{,}04 / 0{,}1 = "
                    "20\\text{ V}$."
                ),
            },
        ),
        (
            "qb-12",
            "Vật lí",
            "12",
            "Hạt nhân nguyên tử",
            "truefalse",
            3,
            1.0,
            ["Hạt nhân"],
            {
                "type": "truefalse",
                "stem": (
                    "Xét chất phóng xạ có chu kì bán rã $T = 10\\text{ ngày}$ và số hạt nhân "
                    "ban đầu $N_0$:"
                ),
                "options": [
                    "a) Sau $10\\text{ ngày}$ còn lại $50\\%$ số hạt nhân ban đầu.",
                    "b) Sau $20\\text{ ngày}$ còn lại $25\\%$ số hạt nhân ban đầu.",
                    "c) Sau $30\\text{ ngày}$ đã có $87{,}5\\%$ số hạt nhân bị phân rã.",
                    (
                        "d) Chu kì bán rã tăng gấp đôi khi tăng nhiệt độ mẫu phóng xạ lên "
                        "$100^\\circ\\text{C}$."
                    ),
                ],
                "truthValues": [True, True, True, False],
                "answerKnown": True,
                "explanation": "Phóng xạ không phụ thuộc nhiệt độ môi trường nên ý d Sai.",
            },
        ),
        (
            "qb-13",
            "Hóa học",
            "12",
            "Este & Lipit",
            "mcq",
            0,
            0.25,
            ["Hữu cơ", "KaTeX"],
            {
                "type": "mcq",
                "stem": "Công thức phân tử của methyl formate là:",
                "options": [
                    "$\\text{C}_2\\text{H}_4\\text{O}_2$",
                    "$\\text{C}_3\\text{H}_6\\text{O}_2$",
                    "$\\text{C}_4\\text{H}_8\\text{O}_2$",
                    "$\\text{CH}_2\\text{O}_2$",
                ],
                "answer": 0,
                "answerKnown": True,
                "explanation": "$\\text{HCOOCH}_3$ có CTPT $\\text{C}_2\\text{H}_4\\text{O}_2$.",
            },
        ),
        (
            "qb-14",
            "Hóa học",
            "12",
            "Carbohydrate",
            "mcq",
            1,
            0.25,
            ["Carbohydrate"],
            {
                "type": "mcq",
                "stem": "Chất nào sau đây thuộc loại disaccharide?",
                "options": ["Glucose", "Fructose", "Saccharose", "Cellulose"],
                "answer": 2,
                "answerKnown": True,
                "explanation": (
                    "Saccharose ($\\text{C}_{12}\\text{H}_{22}\\text{O}_{11}$) là disaccharide."
                ),
            },
        ),
        (
            "qb-15",
            "Hóa học",
            "12",
            "Pin điện hóa",
            "short",
            2,
            0.5,
            ["Điện hóa", "KaTeX"],
            {
                "type": "short",
                "stem": (
                    "Tính $E^\\circ_{\\text{pin}}$ (V) của pin $\\text{Ni}-\\text{Cu}$ biết "
                    "$E^\\circ_{\\text{Ni}^{2+}/\\text{Ni}} = -0{,}25\\text{ V}$, "
                    "$E^\\circ_{\\text{Cu}^{2+}/\\text{Cu}} = +0{,}34\\text{ V}$."
                ),
                "options": [],
                "answer": None,
                "answerText": "0,59",
                "answerKnown": True,
                "explanation": "$0{,}34 - (-0{,}25) = 0{,}59\\text{ V}$.",
            },
        ),
        (
            "qb-16",
            "Hóa học",
            "12",
            "Điện phân",
            "truefalse",
            3,
            1.0,
            ["Điện hóa", "Vận dụng cao"],
            {
                "type": "truefalse",
                "stem": "Điện phân dung dịch $\\text{CuSO}_4$ với điện cực trơ (graphite):",
                "options": [
                    (
                        "a) Tại cathode xảy ra sự khử $\\text{Cu}^{2+} + 2e^- \\rightarrow "
                        "\\text{Cu}$."
                    ),
                    "b) Tại anode xảy ra sự oxi hóa nước giải phóng khí $\\text{O}_2$.",
                    "c) Độ pH của dung dịch tăng dần trong quá trình điện phân.",
                    "d) Màu xanh của dung dịch nhạt dần theo thời gian điện phân.",
                ],
                "truthValues": [True, True, False, True],
                "answerKnown": True,
                "explanation": "Quá trình tạo $\\text{H}_2\\text{SO}_4$ nên pH giảm dần, ý c Sai.",
            },
        ),
        (
            "qb-17",
            "Ngữ văn",
            "12",
            "Đọc hiểu văn bản",
            "essay",
            0,
            0.5,
            ["Đọc hiểu"],
            {
                "type": "essay",
                "stem": "Nêu dấu hiệu nhận biết thể thơ tự do trong một văn bản thơ hiện đại.",
                "options": [],
                "answer": None,
                "answerKnown": False,
                "explanation": (
                    "Số chữ trong mỗi dòng, số dòng trong mỗi khổ và cách gieo vần, ngắt "
                    "nhịp không bị ràng buộc theo quy tắc cố định."
                ),
                "rubric": [
                    {
                        "text": "Nêu đúng đặc điểm không giới hạn số chữ/dòng, vần nhịp linh hoạt",
                        "points": 0.5,
                    }
                ],
            },
        ),
        (
            "qb-18",
            "Ngữ văn",
            "12",
            "Tiếng Việt",
            "essay",
            1,
            1.0,
            ["Biện pháp tu từ"],
            {
                "type": "essay",
                "stem": (
                    "Phân tích hiệu quả nghệ thuật của biện pháp điệp cấu trúc trong văn bản "
                    "nghị luận."
                ),
                "options": [],
                "answer": None,
                "answerKnown": False,
                "explanation": (
                    "Tạo nhịp điệu hùng hồn, nhấn mạnh luận điểm trung tâm và tăng sức "
                    "thuyết phục cho lập luận."
                ),
                "rubric": [
                    {"text": "Nêu tác dụng tạo nhịp điệu, âm hưởng", "points": 0.5},
                    {
                        "text": "Nêu tác dụng nhấn mạnh luận điểm và tăng sức thuyết phục",
                        "points": 0.5,
                    },
                ],
            },
        ),
        (
            "qb-19",
            "Ngữ văn",
            "12",
            "Nghị luận xã hội",
            "essay",
            2,
            2.0,
            ["NLXH"],
            {
                "type": "essay",
                "stem": (
                    "Viết đoạn văn khoảng 200 chữ trình bày suy nghĩ về vai trò của tư duy "
                    "phản biện trong thời đại thông tin số."
                ),
                "options": [],
                "answer": None,
                "answerKnown": False,
                "explanation": (
                    "Giải thích tư duy phản biện, phân tích vai trò lọc tin giả và ra quyết "
                    "định sáng suốt, rút ra bài học hành động."
                ),
                "rubric": [
                    {"text": "Đảm bảo hình thức đoạn văn, giải thích khái niệm", "points": 0.5},
                    {"text": "Phân tích vai trò và dẫn chứng thực tế", "points": 1.0},
                    {"text": "Phản biện mở rộng và liên hệ bản thân", "points": 0.5},
                ],
            },
        ),
        (
            "qb-20",
            "Ngữ văn",
            "12",
            "Nghị luận văn học",
            "essay",
            3,
            4.0,
            ["NLVH"],
            {
                "type": "essay",
                "stem": (
                    "So sánh cảm hứng nhân đạo trong hai tác phẩm truyện ngắn hiện đại Việt "
                    "Nam sau 1945."
                ),
                "options": [],
                "answer": None,
                "answerKnown": False,
                "explanation": (
                    "Làm rõ điểm tương đồng (trân trọng phẩm giá con người) và khác biệt "
                    "(bối cảnh lịch sử, bút pháp nghệ thuật)."
                ),
                "rubric": [
                    {"text": "Giới thiệu hai tác phẩm và vấn đề so sánh", "points": 0.5},
                    {
                        "text": "Phân tích từng tác phẩm và chỉ ra điểm tương đồng, khác biệt",
                        "points": 2.5,
                    },
                    {"text": "Lý giải nguyên nhân khác biệt và đánh giá nghệ thuật", "points": 1.0},
                ],
            },
        ),
        (
            "qb-21",
            "Tiếng Anh",
            "12",
            "Ngữ pháp & Từ vựng",
            "mcq",
            0,
            0.25,
            ["BGD2025"],
            {
                "type": "mcq",
                "stem": (
                    "The school launched a campaign to raise students' _____ of plastic pollution."
                ),
                "options": ["aware", "awareness", "awaken", "awarely"],
                "answer": 1,
                "answerKnown": True,
                "explanation": "Cụm từ cố định: raise someone's awareness of something.",
            },
        ),
        (
            "qb-22",
            "Tiếng Anh",
            "12",
            "Đọc điền",
            "mcq",
            1,
            0.25,
            ["Cloze"],
            {
                "type": "mcq",
                "stem": "By the time the workshop started, all participants _____ their materials.",
                "options": ["prepare", "have prepared", "had prepared", "will prepare"],
                "answer": 2,
                "answerKnown": True,
                "explanation": (
                    "Hành động xảy ra trước một mốc quá khứ dùng thì quá khứ hoàn thành."
                ),
            },
        ),
        (
            "qb-23",
            "Tiếng Anh",
            "12",
            "Sắp xếp đoạn văn",
            "mcq",
            2,
            0.25,
            ["Rearrangement"],
            {
                "type": "mcq",
                "stem": (
                    "Choose the logical order of steps for writing a summary:\na. Read the "
                    "original text carefully.\nb. Revise for clarity and conciseness.\nc. "
                    "Identify the main ideas in each paragraph."
                ),
                "options": ["a - c - b", "c - a - b", "b - a - c", "a - b - c"],
                "answer": 0,
                "answerKnown": True,
                "explanation": "Đọc kỹ (a) → Xác định ý chính (c) → Chỉnh sửa gọn rõ (b).",
            },
        ),
        (
            "qb-24",
            "Tiếng Anh",
            "12",
            "Đọc hiểu suy luận",
            "mcq",
            3,
            0.25,
            ["Inference"],
            {
                "type": "mcq",
                "stem": (
                    "If an article cites only anonymous posts without verifiable data, a "
                    "critical reader should _____."
                ),
                "options": [
                    "share it immediately",
                    "treat its claims with caution and cross-check primary sources",
                    "assume it is peer-reviewed",
                    "ignore the author's purpose",
                ],
                "answer": 1,
                "answerKnown": True,
                "explanation": (
                    "Độc giả có tư duy phản biện luôn đối chiếu nguồn sơ cấp đáng tin cậy."
                ),
            },
        ),
        (
            "qb-25",
            "Sinh học",
            "11",
            "Quang hợp",
            "mcq",
            0,
            0.25,
            ["Sinh 11"],
            {
                "type": "mcq",
                "stem": "Khí thải ra trong pha sáng quang hợp có nguồn gốc từ phân tử nào?",
                "options": [
                    "$\\text{CO}_2$",
                    "$\\text{H}_2\\text{O}$",
                    "$\\text{C}_6\\text{H}_{12}\\text{O}_6$",
                    "ATP",
                ],
                "answer": 1,
                "answerKnown": True,
                "explanation": "Quang phân li nước tạo khí $\\text{O}_2$.",
            },
        ),
        (
            "qb-26",
            "Sinh học",
            "11",
            "Tuần hoàn",
            "mcq",
            1,
            0.25,
            ["Sinh 11"],
            {
                "type": "mcq",
                "stem": "Nhóm động vật nào có hệ tuần hoàn hở?",
                "options": [
                    "Côn trùng và phần lớn thân mềm",
                    "Cá xương",
                    "Chim và thú",
                    "Lưỡng cư",
                ],
                "answer": 0,
                "answerKnown": True,
                "explanation": "Chân khớp và đa số thân mềm có hệ tuần hoàn hở.",
            },
        ),
        (
            "qb-27",
            "Sinh học",
            "11",
            "Hô hấp tế bào",
            "short",
            2,
            0.5,
            ["Sinh 11"],
            {
                "type": "short",
                "stem": (
                    "Nếu 1 phân tử glucose tạo 32 ATP trong hô hấp hiếu khí, thì 3 phân tử "
                    "glucose tạo bao nhiêu ATP?"
                ),
                "options": [],
                "answer": None,
                "answerText": "96",
                "answerKnown": True,
                "explanation": "$3 \\times 32 = 96\\text{ ATP}$.",
            },
        ),
        (
            "qb-28",
            "Lịch sử",
            "12",
            "Cách mạng tháng Tám",
            "mcq",
            0,
            0.25,
            ["Lịch sử 12"],
            {
                "type": "mcq",
                "stem": (
                    "Quốc hội khóa I nước Việt Nam Dân chủ Cộng hòa được bầu qua cuộc Tổng "
                    "tuyển cử ngày nào?"
                ),
                "options": ["2/9/1945", "6/1/1946", "19/12/1946", "7/5/1954"],
                "answer": 1,
                "answerKnown": True,
                "explanation": "Ngày 6/1/1946 diễn ra cuộc Tổng tuyển cử đầu tiên trên cả nước.",
            },
        ),
        (
            "qb-29",
            "Lịch sử",
            "12",
            "Kháng chiến chống Mỹ",
            "truefalse",
            2,
            1.0,
            ["Tư liệu", "BGD2025"],
            {
                "type": "truefalse",
                "stem": "Xét ý nghĩa lịch sử của Hiệp định Pa-ri năm 1973 về Việt Nam:",
                "options": [
                    (
                        "a) Mỹ công nhận độc lập, chủ quyền, thống nhất và toàn vẹn lãnh thổ "
                        "của Việt Nam."
                    ),
                    "b) Mỹ cam kết rút toàn bộ quân viễn chinh và quân đồng minh khỏi miền Nam.",
                    "c) Tạo so sánh lực lượng có lợi để nhân dân ta tiến lên giải phóng miền Nam.",
                    (
                        "d) Hiệp định Pa-ri trực tiếp kết thúc hoàn toàn chiến tranh ngay "
                        "trong tháng 1/1973."
                    ),
                ],
                "truthValues": [True, True, True, False],
                "answerKnown": True,
                "explanation": "Chiến tranh kết thúc hoàn toàn vào 30/4/1975 nên ý d Sai.",
            },
        ),
        (
            "qb-30",
            "Địa lí",
            "12",
            "Địa lí tự nhiên",
            "mcq",
            0,
            0.25,
            ["Địa lí 12"],
            {
                "type": "mcq",
                "stem": "Hệ thống sông lớn nhất ở miền Bắc nước ta là:",
                "options": ["Sông Hồng", "Sông Mã", "Sông Thu Bồn", "Sông Đồng Nai"],
                "answer": 0,
                "answerKnown": True,
                "explanation": "Hệ thống sông Hồng có lưu vực lớn nhất miền Bắc.",
            },
        ),
        (
            "qb-31",
            "Địa lí",
            "12",
            "Kinh tế vùng",
            "mcq",
            1,
            0.25,
            ["Địa lí 12"],
            {
                "type": "mcq",
                "stem": "Vùng nào dẫn đầu cả nước về tỉ trọng giá trị sản xuất công nghiệp?",
                "options": ["Tây Nguyên", "Đông Nam Bộ", "Bắc Trung Bộ", "Đồng bằng sông Cửu Long"],
                "answer": 1,
                "answerKnown": True,
                "explanation": "Đông Nam Bộ dẫn đầu cả nước về giá trị sản xuất công nghiệp.",
            },
        ),
        (
            "qb-32",
            "Địa lí",
            "12",
            "Tính toán địa lí",
            "short",
            3,
            0.5,
            ["Địa lí 12", "Thống kê"],
            {
                "type": "short",
                "stem": (
                    "Một tỉnh có diện tích $2\\,500\\text{ km}^2$ và dân số $1\\,250\\,000$ "
                    "người. Tính mật độ dân số (người/$\\text{km}^2$)."
                ),
                "options": [],
                "answer": None,
                "answerText": "500",
                "answerKnown": True,
                "explanation": "$1\\,250\\,000 / 2\\,500 = 500\\text{ người/km}^2$.",
            },
        ),
    ]
    out: list[tuple[str, dict[str, Any]]] = []
    for key, subject, grade, topic, qtype, level, points, tags, question in specs:
        q_copy = deepcopy(question)
        q_copy["id"] = _ws_uuid(f"qb-q-{key}", owner_id=owner_id)
        q_copy["points"] = points
        q_copy["topic"] = topic
        q_copy["level"] = level
        out.append(
            (
                _ws_uuid(key, owner_id=owner_id),
                {
                    "subject": subject,
                    "grade": grade,
                    "topic": topic,
                    "qtype": qtype,
                    "level": level,
                    "points": points,
                    "tags": tags,
                    "question": q_copy,
                },
            )
        )
    return out


def _build_matrix_templates(*, owner_id: str = "local") -> list[tuple[str, dict[str, Any]]]:
    """6 mẫu ma trận chuẩn BGD 2025 & Công văn 7991."""
    templates = [
        (
            "tpl-toan12-bgd2025",
            {
                "name": "Toán 12 · Ma trận chuẩn BGD 2025 (12 TNKQ · 4 Đ/S · 6 TLN)",
                "subject": "Toán",
                "grade": "12",
                "notes": (
                    "Chuẩn cấu trúc thi tốt nghiệp THPT từ 2025 của Bộ GD&ĐT (90 phút, tổng "
                    "10,0 điểm)."
                ),
                "rows": [
                    {
                        "topic": "Ứng dụng đạo hàm & Khảo sát hàm số",
                        "type": "mcq",
                        "targets": [2, 2, 0, 0],
                        "points": 0.25,
                    },
                    {
                        "topic": "Nguyên hàm & Tích phân",
                        "type": "mcq",
                        "targets": [1, 2, 0, 0],
                        "points": 0.25,
                    },
                    {
                        "topic": "Hình học tọa độ Oxyz",
                        "type": "mcq",
                        "targets": [2, 1, 0, 0],
                        "points": 0.25,
                    },
                    {
                        "topic": "Thống kê & Xác suất có điều kiện",
                        "type": "mcq",
                        "targets": [1, 1, 0, 0],
                        "points": 0.25,
                    },
                    {
                        "topic": "Hàm số & Tích phân (Đúng/Sai)",
                        "type": "truefalse",
                        "targets": [0, 1, 1, 0],
                        "points": 1.0,
                    },
                    {
                        "topic": "Oxyz & Xác suất (Đúng/Sai)",
                        "type": "truefalse",
                        "targets": [0, 1, 1, 0],
                        "points": 1.0,
                    },
                    {
                        "topic": "Bài toán thực tế & Tối ưu (Trả lời ngắn)",
                        "type": "short",
                        "targets": [0, 1, 3, 2],
                        "points": 0.5,
                    },
                ],
            },
        ),
        (
            "tpl-tinhoc12-tracks",
            {
                "name": "Tin học 12 · Ma trận 2 hướng lựa chọn (KHMT & Ứng dụng)",
                "subject": "Tin học",
                "grade": "12",
                "notes": (
                    "Phần chung (6,0đ) + chọn 1 trong 2 định hướng KHMT hoặc Ứng dụng "
                    "(4,0đ). Tổng hiệu lực 10,0đ."
                ),
                "rows": [
                    {
                        "topic": "AI, Mạng máy tính & Đạo đức số",
                        "type": "mcq",
                        "targets": [2, 2, 0, 0],
                        "points": 1.0,
                    },
                    {
                        "topic": "HTML & CSS cơ bản",
                        "type": "truefalse",
                        "targets": [0, 1, 0, 0],
                        "points": 2.0,
                    },
                    {
                        "topic": "Học máy & Khoa học dữ liệu",
                        "type": "mcq",
                        "targets": [1, 1, 0, 0],
                        "points": 1.0,
                        "choiceGroup": "KHMT",
                    },
                    {
                        "topic": "Mô phỏng & Đánh giá mô hình",
                        "type": "truefalse",
                        "targets": [0, 0, 1, 0],
                        "points": 2.0,
                        "choiceGroup": "KHMT",
                    },
                    {
                        "topic": "Thiết kế Web đa phương tiện",
                        "type": "mcq",
                        "targets": [1, 1, 0, 0],
                        "points": 1.0,
                        "choiceGroup": "Ứng dụng",
                    },
                    {
                        "topic": "Quản trị hệ thống & Sao lưu",
                        "type": "truefalse",
                        "targets": [0, 0, 1, 0],
                        "points": 2.0,
                        "choiceGroup": "Ứng dụng",
                    },
                ],
            },
        ),
        (
            "tpl-vatli12-bgd2025",
            {
                "name": "Vật lí 12 · Ma trận BGD 2025 (Nhiệt học & Điện từ)",
                "subject": "Vật lí",
                "grade": "12",
                "notes": (
                    "Cấu trúc 50 phút theo BGD 2025 gồm TNKQ, Đúng/Sai số liệu thí nghiệm và "
                    "Trả lời ngắn."
                ),
                "rows": [
                    {
                        "topic": "Vật lí nhiệt & Khí lí tưởng",
                        "type": "mcq",
                        "targets": [4, 4, 2, 0],
                        "points": 0.25,
                    },
                    {
                        "topic": "Từ trường & Cảm ứng điện từ",
                        "type": "mcq",
                        "targets": [4, 2, 2, 0],
                        "points": 0.25,
                    },
                    {
                        "topic": "Thí nghiệm nhiệt & Điện từ (Đúng/Sai)",
                        "type": "truefalse",
                        "targets": [0, 2, 2, 0],
                        "points": 1.0,
                    },
                    {
                        "topic": "Bài toán tính toán Vật lí 12",
                        "type": "short",
                        "targets": [0, 2, 2, 2],
                        "points": 0.25,
                    },
                ],
            },
        ),
        (
            "tpl-hoahoc12-cv7991",
            {
                "name": "Hóa học 12 · Ma trận Công văn 7991 (Este, Lipit & Pin điện hóa)",
                "subject": "Hóa học",
                "grade": "12",
                "notes": "Phân bổ 4 mức nhận thức theo Công văn 7991/BGDĐT-GDTrH, tổng 10,0 điểm.",
                "rows": [
                    {
                        "topic": "Este & Lipit",
                        "type": "mcq",
                        "targets": [4, 4, 0, 0],
                        "points": 0.25,
                    },
                    {
                        "topic": "Pin điện hóa & Điện phân",
                        "type": "mcq",
                        "targets": [4, 4, 0, 0],
                        "points": 0.25,
                    },
                    {
                        "topic": "Thí nghiệm hóa học thực tiễn",
                        "type": "truefalse",
                        "targets": [0, 1, 2, 0],
                        "points": 1.0,
                    },
                    {
                        "topic": "Tính toán hiệu suất & Sức điện động",
                        "type": "short",
                        "targets": [0, 1, 2, 1],
                        "points": 0.5,
                    },
                    {
                        "topic": "Tổng hợp & biện luận phản ứng",
                        "type": "essay",
                        "targets": [0, 0, 0, 1],
                        "points": 1.0,
                    },
                ],
            },
        ),
        (
            "tpl-nguvan12-cv7991",
            {
                "name": "Ngữ văn 12 · Ma trận Đọc hiểu & Nghị luận (Công văn 7991)",
                "subject": "Ngữ văn",
                "grade": "12",
                "notes": (
                    "Đọc hiểu ngữ liệu ngoài SGK (4,0đ) + Viết NLXH (2,0đ) + Viết NLVH (4,0đ)."
                ),
                "rows": [
                    {
                        "topic": "Đọc hiểu văn bản ngoài SGK",
                        "type": "essay",
                        "targets": [2, 2, 1, 0],
                        "pointsByLevel": [0.5, 1.0, 1.0, None],
                    },
                    {
                        "topic": "Viết đoạn văn Nghị luận xã hội",
                        "type": "essay",
                        "targets": [0, 0, 1, 0],
                        "points": 2.0,
                    },
                    {
                        "topic": "Viết bài văn Nghị luận văn học",
                        "type": "essay",
                        "targets": [0, 0, 0, 1],
                        "points": 4.0,
                    },
                ],
            },
        ),
        (
            "tpl-tienganh12-bgd2025",
            {
                "name": "Tiếng Anh 12 · Ma trận BGD 2025 (40 câu · 50 phút)",
                "subject": "Tiếng Anh",
                "grade": "12",
                "notes": (
                    "Gồm Đọc điền thông báo/tờ rơi, Sắp xếp hội thoại/đoạn văn và 2 bài Đọc "
                    "hiểu chuẩn 2025."
                ),
                "rows": [
                    {
                        "topic": "Đọc điền thông báo & tờ rơi (Cloze)",
                        "type": "mcq",
                        "targets": [6, 6, 0, 0],
                        "points": 0.25,
                    },
                    {
                        "topic": "Sắp xếp hội thoại, thư & đoạn văn",
                        "type": "mcq",
                        "targets": [1, 2, 2, 0],
                        "points": 0.25,
                    },
                    {
                        "topic": "Đọc điền mệnh đề theo ngữ cảnh",
                        "type": "mcq",
                        "targets": [1, 2, 2, 0],
                        "points": 0.25,
                    },
                    {
                        "topic": "Đọc hiểu văn bản học thuật",
                        "type": "mcq",
                        "targets": [4, 6, 5, 3],
                        "points": 0.25,
                    },
                ],
            },
        ),
    ]
    return [(_ws_uuid(key, owner_id=owner_id), payload) for key, payload in templates]


def _render_simple_share_html(exam: dict[str, Any]) -> str:
    title = html.escape(str(exam.get("title") or "Đề thi Workshop"))
    subject = html.escape(str(exam.get("subject") or ""))
    grade = html.escape(str(exam.get("grade") or ""))
    minutes = html.escape(str(exam.get("minutes") or 50))
    instructions = html.escape(str(exam.get("instructions") or ""))
    items: list[str] = []
    for idx, q in enumerate(exam.get("questions") or [], 1):
        if not isinstance(q, dict):
            continue
        stem = html.escape(str(q.get("stem") or "")).replace("\n", "<br>")
        opts = q.get("options") or []
        opts_html = ""
        if isinstance(opts, list) and opts:
            opts_html = (
                "<ol type='A'>" + "".join(f"<li>{html.escape(str(o))}</li>" for o in opts) + "</ol>"
            )
        items.append(f"<section><h3>Câu {idx}.</h3><p>{stem}</p>{opts_html}</section>")
    body = "".join(items)
    return (
        '<!doctype html><html lang="vi"><head><meta charset="utf-8">'
        f"<title>{title}</title></head><body>"
        f"<main><h1>{title}</h1><p>Môn {subject} · Lớp {grade} · {minutes} phút</p>"
        f"<p>{instructions}</p>{body}</main></body></html>"
    )


def _seed_exam_room_and_submissions(
    db: sqlite3.Connection,
    owner_id: str,
    math_exam: dict[str, Any],
    now_ms: int,
) -> tuple[int, int]:
    ensure_exam_rooms_schema(db)
    inserted_rooms = 0
    inserted_attempts = 0
    room_id_target, room_code_target = _demo_room_identity(owner_id)

    existing_room = db.execute(
        "SELECT id, teacher_snapshot_json FROM exam_rooms WHERE id = ? OR room_code = ?",
        (room_id_target, room_code_target),
    ).fetchone()

    if existing_room is None:
        snap, total_p100 = _snapshot_exam_for_room(math_exam)
        db.execute(
            """
            INSERT INTO exam_rooms (
                id, owner_id, exam_id, exam_revision, room_code, pin_hash, pin_salt,
                mode, title, class_label, status, allow_lan, duration_minutes,
                opens_at, deadline_at, max_attempts, shuffle_questions, shuffle_options,
                variant_config_json, result_policy, release_results_after_close,
                require_fullscreen, max_tab_switches, teacher_snapshot_json,
                total_points_p100, created_at, updated_at
            ) VALUES (
                ?, ?, ?, ?, ?, '', '',
                'exam', ?, ?, 'open', 0, ?,
                NULL, NULL, 1, 0, 0,
                '{}', 'score_and_answers', 0,
                0, 3, ?,
                ?, ?, ?
            )
            """,
            (
                room_id_target,
                owner_id,
                math_exam["id"],
                int(math_exam.get("revision") or 1),
                room_code_target,
                "Phòng thi Workshop BGD 2025 · Toán 12",
                "12A1 · Workshop",
                int(math_exam.get("minutes") or 90),
                json.dumps(snap, ensure_ascii=False, allow_nan=False),
                total_p100,
                now_ms - 7_200_000,
                now_ms - 3_600_000,
            ),
        )
        room_id = room_id_target
        inserted_rooms = 1
    else:
        room_id = str(existing_room[0])
        snap = json.loads(existing_room[1])

    questions = [q for q in (snap.get("questions") or []) if isinstance(q, dict)]
    mcq_qs = [q for q in questions if q.get("type") == "mcq"]
    tf_qs = [q for q in questions if q.get("type") == "truefalse"]
    short_qs = [q for q in questions if q.get("type") == "short"]
    essay_qs = [q for q in questions if q.get("type") == "essay"]

    def _tf_with_matches(truth: list[bool], match_count: int) -> list[bool]:
        out = list(truth)
        flips = max(0, min(4, 4 - match_count))
        for idx in range(flips):
            pos = 3 - idx
            out[pos] = not out[pos]
        return out

    # 7 bài nộp thực tế phủ đều phổ điểm 0–10, có câu Đ/S đúng 3/4 ý & 1 bài tự luận đang chờ chấm.
    profiles: list[dict[str, Any]] = [
        {
            "id": "ws-demo-attempt-01",
            "name": "Nguyễn Minh Anh",
            "code": "250101",
            "cls": "12A1",
            "mcq_correct": 12,
            "tf_matches": [4, 4, 4, 4],
            "short_correct": 5,
            "essay_text": (
                "a) Với m = 1, y' = 3x² - 6x = 0 ⇔ x = 0 (CĐ y = 0) hoặc x = 2 (CT y = "
                "-4).\nb) Đường thẳng qua hai điểm cực trị là 2x + y - m(m² - 1) = 0; tính "
                "được AB = 2√5 và giải phương trình diện tích tìm đúng m."
            ),
            "essay_score_p100": 150,
            "tab_switches": 0,
            "offset_min": 55,
        },
        {
            "id": "ws-demo-attempt-02",
            "name": "Trần Quốc Bảo",
            "code": "250102",
            "cls": "12A1",
            "mcq_correct": 10,
            "tf_matches": [4, 3, 4, 4],  # 3/4 ý đúng ở câu Đ/S số 2!
            "short_correct": 4,
            "essay_text": (
                "a) Tìm đúng cực đại (0; 0) và cực tiểu (2; -4).\nb) Lập đúng phương trình "
                "đường thẳng đi qua hai điểm cực trị, còn thiếu bước kết luận trường hợp âm."
            ),
            "essay_score_p100": 125,
            "tab_switches": 0,
            "offset_min": 50,
        },
        {
            "id": "ws-demo-attempt-03",
            "name": "Lê Thảo Nguyên",
            "code": "250103",
            "cls": "12A1",
            "mcq_correct": 9,
            "tf_matches": [4, 3, 4, 2],  # 3/4 ý đúng ở câu Đ/S số 2 + chờ chấm tự luận!
            "short_correct": 4,
            "essay_text": (
                "a) Khi m = 1 ta có y = x³ - 3x², y' = 3x² - 6x. Bảng biến thiên cho cực đại "
                "tại x = 0 (y = 0) và cực tiểu tại x = 2 (y = -4).\nb) Với mọi m, y' = 3(x - "
                "m + 1)(x - m - 1) = 0 có hai nghiệm phân biệt x₁ = m - 1, x₂ = m + 1. Đường "
                "thẳng AB: y = -2x + m³ - m. Em tính d(O, AB) = |m³ - m|/√5 và giải "
                "S_OAB = 2."
            ),
            "essay_score_p100": None,  # Chờ giáo viên chấm trên Cockpit!
            "tab_switches": 1,
            "offset_min": 42,
        },
        {
            "id": "ws-demo-attempt-04",
            "name": "Phạm Gia Huy",
            "code": "250104",
            "cls": "12A1",
            "mcq_correct": 8,
            "tf_matches": [4, 3, 3, 2],  # 2 câu đúng 3/4 ý
            "short_correct": 3,
            "essay_text": (
                "a) Tính đúng đạo hàm và tìm được 2 cực trị (0;0), (2;-4).\nb) Lập được "
                "phương trình đường thẳng qua 2 cực trị nhưng chưa hoàn thành bước giải tìm "
                "m."
            ),
            "essay_score_p100": 100,
            "tab_switches": 0,
            "offset_min": 38,
        },
        {
            "id": "ws-demo-attempt-05",
            "name": "Hoàng Khánh Linh",
            "code": "250105",
            "cls": "12A2",
            "mcq_correct": 6,
            "tf_matches": [3, 3, 2, 2],
            "short_correct": 2,
            "essay_text": (
                "a) Em tìm được y' = 3x² - 6x, x = 0 và x = 2 là hai điểm cực trị.\nb) Chưa "
                "kịp làm xong phần b."
            ),
            "essay_score_p100": 75,
            "tab_switches": 0,
            "offset_min": 30,
        },
        {
            "id": "ws-demo-attempt-06",
            "name": "Vũ Đức Mạnh",
            "code": "250106",
            "cls": "12A2",
            "mcq_correct": 4,
            "tf_matches": [2, 1, 1, 0],
            "short_correct": 1,
            "essay_text": "a) Tính được đạo hàm y' = 3x² - 6x khi m = 1.",
            "essay_score_p100": 50,
            "tab_switches": 2,
            "offset_min": 24,
        },
        {
            "id": "ws-demo-attempt-07",
            "name": "Đỗ Hải Yến",
            "code": "250107",
            "cls": "12A2",
            "mcq_correct": 2,
            "tf_matches": [1, 0, 0, 0],
            "short_correct": 0,
            "essay_text": "Em mới viết lại đề bài câu a, chưa kịp biến đổi.",
            "essay_score_p100": 25,
            "tab_switches": 0,
            "offset_min": 18,
        },
    ]

    delivery_map = {
        "questionOrder": [str(q["id"]) for q in questions],
        "optionOrder": {str(q["id"]): list(range(len(q.get("options") or []))) for q in mcq_qs},
    }
    delivery_json = json.dumps(delivery_map, ensure_ascii=False)

    owner_suffix = _owner_suffix(owner_id)
    for idx, prof in enumerate(profiles):
        att_id = f"{prof['id']}{owner_suffix}"
        exists = db.execute("SELECT 1 FROM room_attempts WHERE id = ?", (att_id,)).fetchone()
        if exists is not None:
            continue

        started_at = now_ms - (90 + idx * 5) * 60_000
        submitted_at = started_at + int(prof["offset_min"]) * 60_000
        token_hash = hashlib.sha256(f"ws-demo-token:{att_id}".encode()).hexdigest()

        db.execute(
            """
            INSERT INTO room_attempts (
                id, room_id, token_hash, student_name, student_code, student_class,
                attempt_no, variant_offset, variant_code, delivery_map_json, status,
                started_at, expires_at, submitted_at, auto_score_p100, manual_score_p100,
                score_adjustment_p100, adjustment_note, total_score_p100, grading_status,
                tab_switch_count, fullscreen_exit_count, last_heartbeat_at
            ) VALUES (
                ?, ?, ?, ?, ?, ?,
                1, 0, '101', ?, 'submitted',
                ?, ?, ?, 0, 0,
                0, '', 0, 'auto_graded',
                ?, 0, ?
            )
            """,
            (
                att_id,
                room_id,
                token_hash,
                prof["name"],
                prof["code"],
                prof["cls"],
                delivery_json,
                started_at,
                started_at + 90 * 60_000,
                submitted_at,
                int(prof["tab_switches"]),
                submitted_at,
            ),
        )

        # Ghi câu trả lời MCQ
        for m_idx, q in enumerate(mcq_qs):
            key_ans = int(q.get("answer") or 0)
            chosen = key_ans if m_idx < int(prof["mcq_correct"]) else (key_ans + 1) % 4
            db.execute(
                """
                INSERT INTO attempt_answers (
                    attempt_id, question_id, question_type, max_points_p100,
                    response_json, is_auto_graded, earned_points_p100,
                    grader_note, graded_by, graded_at, updated_at
                ) VALUES (?, ?, 'mcq', ?, ?, 1, NULL, '', '', NULL, ?)
                """,
                (att_id, str(q["id"]), int(q["_maxPointsP100"]), json.dumps(chosen), submitted_at),
            )

        # Ghi câu trả lời Đúng/Sai
        tf_plan: list[int] = list(prof["tf_matches"])
        for t_idx, q in enumerate(tf_qs):
            truth = [bool(v) for v in (q.get("truthValues") or [True, True, False, True])]
            match_cnt = tf_plan[t_idx] if t_idx < len(tf_plan) else 2
            resp = _tf_with_matches(truth, match_cnt)
            db.execute(
                """
                INSERT INTO attempt_answers (
                    attempt_id, question_id, question_type, max_points_p100,
                    response_json, is_auto_graded, earned_points_p100,
                    grader_note, graded_by, graded_at, updated_at
                ) VALUES (?, ?, 'truefalse', ?, ?, 1, NULL, '', '', NULL, ?)
                """,
                (att_id, str(q["id"]), int(q["_maxPointsP100"]), json.dumps(resp), submitted_at),
            )

        # Ghi câu trả lời Trả lời ngắn
        for s_idx, q in enumerate(short_qs):
            ans_txt = str(q.get("answerText") or "0")
            resp_txt = ans_txt if s_idx < int(prof["short_correct"]) else "999"
            db.execute(
                """
                INSERT INTO attempt_answers (
                    attempt_id, question_id, question_type, max_points_p100,
                    response_json, is_auto_graded, earned_points_p100,
                    grader_note, graded_by, graded_at, updated_at
                ) VALUES (?, ?, 'short', ?, ?, 1, NULL, '', '', NULL, ?)
                """,
                (
                    att_id,
                    str(q["id"]),
                    int(q["_maxPointsP100"]),
                    json.dumps(resp_txt),
                    submitted_at,
                ),
            )

        # Ghi câu Tự luận (1 bài giữ NULL để demo Cockpit chấm tay!)
        for q in essay_qs:
            e_score = prof["essay_score_p100"]
            db.execute(
                """
                INSERT INTO attempt_answers (
                    attempt_id, question_id, question_type, max_points_p100,
                    response_json, is_auto_graded, earned_points_p100,
                    grader_note, graded_by, graded_at, updated_at
                ) VALUES (?, ?, 'essay', ?, ?, 0, ?, ?, ?, ?, ?)
                """,
                (
                    att_id,
                    str(q["id"]),
                    int(q["_maxPointsP100"]),
                    json.dumps(str(prof["essay_text"]), ensure_ascii=False),
                    e_score,
                    "Đã đối chiếu barem chấm chi tiết." if e_score is not None else "",
                    owner_id if e_score is not None else "",
                    submitted_at + 60_000 if e_score is not None else None,
                    submitted_at,
                ),
            )

        auto_s, manual_s, total_s, g_status = _grade_attempt_tx(
            db, att_id, snap, delivery_map, submitted_at
        )
        db.execute(
            """
            UPDATE room_attempts
            SET auto_score_p100 = ?, manual_score_p100 = ?, total_score_p100 = ?,
                grading_status = ?
            WHERE id = ?
            """,
            (auto_s, manual_s, total_s, g_status, att_id),
        )
        db.execute(
            "INSERT INTO attempt_events(attempt_id, event_type, detail_json, created_at) "
            "VALUES (?, 'submit', '{\"source\":\"workshop_seed\"}', ?)",
            (att_id, submitted_at),
        )
        if int(prof["tab_switches"]) > 0:
            db.execute(
                "INSERT INTO attempt_events(attempt_id, event_type, detail_json, created_at) "
                "VALUES (?, 'tab_hidden', '{\"durationSec\":12}', ?)",
                (att_id, started_at + 15 * 60_000),
            )
        inserted_attempts += 1

    return inserted_rooms, inserted_attempts


def _seed_reminders_and_campaign(
    db: sqlite3.Connection,
    owner_id: str,
    math_exam_id: str,
    it_exam_id: str,
    now_ms: int,
) -> int:
    ensure_campaign_tables(db)
    now_dt = datetime.now(VN_TZ)
    day_1_ms = int((now_dt + timedelta(days=1)).timestamp() * 1000)
    day_3_ms = int((now_dt + timedelta(days=3)).timestamp() * 1000)
    day_5_ms = int((now_dt + timedelta(days=5)).timestamp() * 1000)
    day_7_ms = int((now_dt + timedelta(days=7)).timestamp() * 1000)

    suffix = _owner_suffix(owner_id)
    campaign_id = f"{DEMO_CAMPAIGN_ID}{suffix}"
    room_id, _ = _demo_room_identity(owner_id)

    # 1 chiến dịch mẫu gắn 2 đề Toán & Tin
    camp_exists = db.execute("SELECT 1 FROM exam_campaigns WHERE id = ?", (campaign_id,)).fetchone()
    if camp_exists is None:
        db.execute(
            """
            INSERT INTO exam_campaigns (
                id, owner_id, title, subject, grade, target_count, exam_ids_json,
                due_at, status, note, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)
            """,
            (
                campaign_id,
                owner_id,
                "Bộ đề Kiểm tra Cuối kì I · Workshop 2026",
                "Toán",
                "12",
                4,
                json.dumps([math_exam_id, it_exam_id], ensure_ascii=False),
                day_7_ms,
                "Chiến dịch mẫu chuẩn hóa ma trận và xuất mã đề A–D cho đợt kiểm tra định kỳ.",
                now_ms,
                now_ms,
            ),
        )

    reminders = [
        (
            "ws-demo-reminder-01",
            "Chấm bài tự luận Phòng thi WS2025 · Toán 12",
            "grading",
            "room",
            room_id,
            day_1_ms,
        ),
        (
            "ws-demo-reminder-02",
            "Duyệt ma trận & xuất PDF/Word đề Toán 12 BGD 2025",
            "review",
            "exam",
            math_exam_id,
            day_3_ms,
        ),
        (
            "ws-demo-reminder-03",
            "Hoàn thiện bộ đề Tin học 12 (2 hướng KHMT & Ứng dụng)",
            "deadline",
            "exam",
            it_exam_id,
            day_5_ms,
        ),
    ]
    inserted = 0
    for rid, title, kind, target_type, target_id, remind_at in reminders:
        rem_id = f"{rid}{suffix}"
        exists = db.execute("SELECT 1 FROM teacher_reminders WHERE id = ?", (rem_id,)).fetchone()
        if exists is not None:
            continue
        db.execute(
            """
            INSERT INTO teacher_reminders (
                id, owner_id, title, kind, target_type, target_id,
                remind_at, snoozed_until, done_at, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)
            """,
            (rem_id, owner_id, title, kind, target_type, target_id, remind_at, now_ms),
        )
        inserted += 1
    return inserted


def _seed_community_shares(
    db: sqlite3.Connection,
    owner_id: str,
    exams: list[dict[str, Any]],
    now_ms: int,
) -> int:
    _ensure_shares_schema(db)
    meta = [
        ("share-toan12", exams[0], "Kết nối tri thức", "Tổng ôn BGD 2025"),
        ("share-vatli12", exams[2], "Chân trời sáng tạo", "Vật lí nhiệt & Điện từ"),
        ("share-tienganh12", exams[5], "Global Success", "Reading & Cloze BGD 2025"),
    ]
    inserted = 0
    for idx, (share_key, exam, series, chapter) in enumerate(meta):
        token = _ws_share_token(share_key, owner_id=owner_id)
        exists = db.execute("SELECT 1 FROM shared_snapshots WHERE token = ?", (token,)).fetchone()
        if exists is not None:
            continue
        student_snap = build_share_snapshot(exam, answers=False)
        html_doc = _render_simple_share_html(student_snap)
        created = now_ms - idx * 30_000
        db.execute(
            "INSERT INTO shared_snapshots "
            "(token,owner,exam_id,revision,created,revoked,answers,"
            "allow_copy,snapshot,html,team_only) "
            "VALUES(?,?,?,?,?,0,0,1,?,?,0)",
            (
                token,
                owner_id,
                str(exam["id"]),
                int(exam.get("revision") or 1),
                created,
                json.dumps(student_snap, ensure_ascii=False, allow_nan=False),
                html_doc,
            ),
        )
        title = str(student_snap.get("title") or "Đề thi cộng đồng")[:240]
        subject = str(student_snap.get("subject") or "")[:80]
        grade = str(student_snap.get("grade") or "")[:16]
        db.execute(
            "INSERT INTO community_listings VALUES(?,?,?,?,?,?,?,?,?,?,?)",
            (
                token,
                title,
                subject,
                grade,
                len(student_snap.get("questions") or []),
                share_search_text(title),
                share_search_text(subject),
                series,
                chapter,
                share_search_text(series),
                share_search_text(chapter),
            ),
        )
        inserted += 1
    return inserted


def seed_workshop_demo_data(conn_or_store: Any, owner_id: str = "local") -> dict[str, Any]:
    """Nạp trọn bộ dữ liệu mẫu Workshop (idempotent 100%, giữ nguyên dữ liệu người dùng)."""
    now_ms = int(time.time() * 1000)
    now_sec = float(now_ms) / 1000.0
    demo_exams = _build_demo_exams(now_ms, owner_id=owner_id)
    demo_qb = _build_question_bank_items(owner_id=owner_id)
    demo_tpls = _build_matrix_templates(owner_id=owner_id)

    inserted_exams = 0
    inserted_qb = 0
    inserted_tpls = 0
    inserted_rooms = 0
    inserted_attempts = 0
    inserted_reminders = 0
    inserted_shares = 0

    with _open_db(conn_or_store) as db:
        # 1. KV state: bảo toàn 100% exams & prefs sẵn có của người dùng
        state_val, _ = _kv_get(db, "state")
        state: dict[str, Any]
        if isinstance(state_val, dict):
            state = deepcopy(state_val)
            raw_exams = state.get("exams")
            exams_list: list[Any] = raw_exams if isinstance(raw_exams, list) else []
            raw_prefs = state.get("prefs")
            prefs_list: list[Any] = raw_prefs if isinstance(raw_prefs, list) else []
            raw_trash = state.get("trash")
            trash_list: list[Any] = raw_trash if isinstance(raw_trash, list) else []
            state["exams"] = exams_list
            state["prefs"] = prefs_list
            state["trash"] = trash_list
        else:
            exams_list = []
            trash_list = []
            state = {"exams": exams_list, "prefs": [], "trash": trash_list, "current": None}

        existing_exam_ids = {
            str(e.get("id"))
            for e in [*exams_list, *trash_list]
            if isinstance(e, dict) and e.get("id")
        }
        existing_demo_keys = {
            str(e.get("demoSeedKey"))
            for e in [*exams_list, *trash_list]
            if isinstance(e, dict) and e.get("demoSeedKey")
        }
        for exam in demo_exams:
            if exam["id"] in existing_exam_ids or exam["demoSeedKey"] in existing_demo_keys:
                continue
            exams_list.append(exam)
            existing_exam_ids.add(exam["id"])
            existing_demo_keys.add(exam["demoSeedKey"])
            inserted_exams += 1

        if not state.get("current") and exams_list:
            state["current"] = exams_list[0]["id"]

        if inserted_exams > 0 or state_val is None:
            _kv_put(db, "state", state, now_ms)

        # 2. Ngân hàng câu hỏi (>= 30 câu)
        ensure_question_bank_schema(db)
        for item_id, payload in demo_qb:
            exists = db.execute("SELECT 1 FROM question_bank WHERE id = ?", (item_id,)).fetchone()
            if exists is not None:
                continue
            validated = QuestionBankCreate.model_validate(payload)
            (
                clean_subject,
                clean_grade,
                clean_topic,
                clean_qtype,
                clean_level,
                clean_points_q4,
                clean_points_real,
                clean_tags,
                search_text,
            ) = _derive_metadata(
                subject=validated.subject,
                grade=validated.grade,
                topic=validated.topic,
                qtype=validated.qtype,
                level=validated.level,
                points_q4=validated.points_q4,
                points=validated.points,
                tags=validated.tags,
                question=validated.question,
            )
            db.execute(
                """
                INSERT INTO question_bank (
                    id, owner_id, subject, grade, topic, qtype, level, points_q4, points_real,
                    tags_json, question_json, search_text, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    item_id,
                    owner_id,
                    clean_subject,
                    clean_grade,
                    clean_topic,
                    clean_qtype,
                    clean_level,
                    clean_points_q4,
                    clean_points_real,
                    json.dumps(clean_tags, ensure_ascii=False, separators=(",", ":")),
                    json.dumps(
                        validated.question,
                        ensure_ascii=False,
                        allow_nan=False,
                        separators=(",", ":"),
                    ),
                    search_text,
                    now_ms,
                    now_ms,
                ),
            )
            inserted_qb += 1

        # 3. Mẫu Ma trận (>= 6 mẫu)
        ensure_matrix_templates_schema(db)
        for tpl_id, payload in demo_tpls:
            exists = db.execute("SELECT 1 FROM matrix_templates WHERE id = ?", (tpl_id,)).fetchone()
            if exists is not None:
                continue
            validated_tpl = MatrixTemplateCreate.model_validate(payload)
            total_q, total_q4 = _compute_totals(validated_tpl.rows)
            db.execute(
                """
                INSERT INTO matrix_templates (
                    id, owner_id, name, subject, grade, rows_json,
                    total_questions, total_points_q4, notes, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    tpl_id,
                    owner_id,
                    validated_tpl.name,
                    validated_tpl.subject,
                    validated_tpl.grade,
                    _dump_rows(validated_tpl.rows),
                    total_q,
                    total_q4,
                    validated_tpl.notes,
                    now_sec,
                    now_sec,
                ),
            )
            inserted_tpls += 1

        # 4. Phòng thi Demo + 7 bài nộp
        inserted_rooms, inserted_attempts = _seed_exam_room_and_submissions(
            db, owner_id, demo_exams[0], now_ms
        )

        # 5. Nhắc việc tương lai + Chiến dịch
        inserted_reminders = _seed_reminders_and_campaign(
            db, owner_id, demo_exams[0]["id"], demo_exams[1]["id"], now_ms
        )

        # 6. Đề chia sẻ / Cộng đồng (>= 3 đề)
        inserted_shares = _seed_community_shares(db, owner_id, demo_exams, now_ms)

        # 7. Đánh dấu workshop_seeded
        marker_key = _workshop_seeded_key(owner_id)
        marker, _ = _kv_get(db, marker_key)
        if not marker:
            _kv_put(
                db,
                marker_key,
                {"seededAt": now_ms, "version": 1, "ownerId": owner_id},
                now_ms,
            )

        total_inserted = (
            inserted_exams
            + inserted_qb
            + inserted_tpls
            + inserted_rooms
            + inserted_attempts
            + inserted_reminders
            + inserted_shares
        )
        return {
            "ok": True,
            "already_present": total_inserted == 0,
            "seeded": {
                "exams": inserted_exams,
                "question_bank": inserted_qb,
                "matrix_templates": inserted_tpls,
                "exam_rooms": inserted_rooms,
                "submissions": inserted_attempts,
                "reminders": inserted_reminders,
                "community_shares": inserted_shares,
            },
            "totals": {
                "exams": len(demo_exams),
                "question_bank": len(demo_qb),
                "matrix_templates": len(demo_tpls),
                "exam_rooms": 1,
                "submissions": 7,
                "reminders": 3,
                "community_shares": 3,
            },
        }


def get_workshop_seed_status(conn_or_store: Any, owner_id: str = "local") -> dict[str, Any]:
    """Kiểm tra trạng thái dữ liệu mẫu Workshop mà không ghi vào DB trống."""
    with _open_db(conn_or_store, read_only=True) as db:

        def _has_table(table: str) -> bool:
            try:
                has_table = db.execute(
                    "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?",
                    (table,),
                ).fetchone()
                return has_table is not None
            except sqlite3.OperationalError:
                return False

        def _safe_kv_get(key: str) -> Any:
            if not _has_table("kv"):
                return None
            try:
                val, _ = _kv_get(db, key)
                return val
            except (sqlite3.OperationalError, ValueError, TypeError):
                return None

        def _state_exams_count() -> int:
            if not _has_table("kv"):
                return 0
            try:
                row = db.execute(
                    "SELECT CASE "
                    "WHEN json_valid(value) AND json_type(value) = 'object' "
                    "     AND json_type(value, '$.exams') = 'array' "
                    "THEN json_array_length(value, '$.exams') ELSE 0 END "
                    "FROM kv WHERE key = 'state'"
                ).fetchone()
                return int(row[0]) if row and row[0] is not None else 0
            except sqlite3.OperationalError:
                state_val = _safe_kv_get("state")
                return (
                    len(state_val.get("exams") or [])
                    if isinstance(state_val, dict) and isinstance(state_val.get("exams"), list)
                    else 0
                )

        marker = _safe_kv_get(_workshop_seeded_key(owner_id))
        exams_count = _state_exams_count()

        def _table_count(table: str, where_sql: str = "", params: tuple[Any, ...] = ()) -> int:
            if not _has_table(table):
                return 0
            try:
                row = db.execute(f"SELECT COUNT(*) FROM {table} {where_sql}", params).fetchone()
                return int(row[0]) if row else 0
            except sqlite3.OperationalError:
                return 0

        submissions_count = (
            _table_count(
                "room_attempts",
                "WHERE room_id IN (SELECT id FROM exam_rooms WHERE owner_id = ?)",
                (owner_id,),
            )
            if _has_table("exam_rooms")
            else 0
        )
        community_shares_count = (
            _table_count(
                "community_listings",
                "WHERE token IN (SELECT token FROM shared_snapshots WHERE owner = ?)",
                (owner_id,),
            )
            if _has_table("shared_snapshots") and _has_table("community_listings")
            else _table_count("community_listings")
        )

        return {
            "ok": True,
            "seeded": bool(marker),
            "autoSeedEnabled": os.environ.get("MACH_DEMO_SEED") == "1",
            "marker": marker,
            "counts": {
                "exams": exams_count,
                "question_bank": _table_count("question_bank", "WHERE owner_id = ?", (owner_id,)),
                "matrix_templates": _table_count(
                    "matrix_templates", "WHERE owner_id = ?", (owner_id,)
                ),
                "exam_rooms": _table_count("exam_rooms", "WHERE owner_id = ?", (owner_id,)),
                "submissions": submissions_count,
                "reminders": _table_count("teacher_reminders", "WHERE owner_id = ?", (owner_id,)),
                "community_shares": community_shares_count,
            },
        }
