"""Phòng thi trực tuyến và bài tập trên SQLite: tạo phòng, trộn đề, chấm điểm, xuất Excel/QR."""

from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import inspect
import io
import ipaddress
import json
import math
import re
import secrets
import socket
import sqlite3
import unicodedata
import zipfile
from collections.abc import Callable, Mapping
from contextlib import AbstractContextManager
from copy import deepcopy
from datetime import datetime
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from fractions import Fraction
from pathlib import Path
from typing import Any, Literal
from urllib.parse import urlsplit
from uuid import uuid4
from xml.sax.saxutils import escape as xml_escape

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator
from starlette.requests import ClientDisconnect

from mach_backend.ai_contract import AIError
from mach_backend.ai_questions import saved_answer
from mach_backend.exam_analytics import exam_choice_groups
from mach_backend.exam_spec_export import redact_exam_for_student
from mach_backend.export_preflight import audit_export_preflight
from mach_backend.local_documents import _plan_variant_units, exam_variant, shuffle_variant_question
from mach_backend.retired_features import retired_room_response
from mach_backend.tnmaker_export import _build_qr_matrix, _col_ref
from mach_backend.word_export import uses_table

type ConnectCallable = Callable[[], AbstractContextManager[sqlite3.Connection]]
type OwnerResolver = Callable[[Request], str]
type ReadExamCallable = Callable[[Request, str], Any]
type ReadFileBytesCallable = Callable[..., Any]

ROOT = Path(__file__).resolve().parents[3]
# Bảng chữ cái 31 ký tự rõ ràng, loại hoàn toàn 0/O/1/I/L để học sinh nhập không nhầm.
ROOM_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
ROOM_CODE_LEN = 6
ROOM_CODE_RE = re.compile(r"^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$")
PUBLIC_ROOM_CODE_RE = re.compile(r"^[A-Za-z0-9_-]{1,32}$")
SAFE_KATEX_SUBPATH_RE = re.compile(r"^[A-Za-z0-9_./-]+$")
MAX_SNAPSHOT_BYTES = 25 * 1024 * 1024
MAX_ESSAY_CHARS = 50_000
MAX_SHORT_CHARS = 1_000
_SMALL_ROOM_BODY_LIMIT = 16 * 1024
_LARGE_ROOM_BODY_LIMIT = 2 * 1024 * 1024
MAX_EVENTS_PER_ATTEMPT = 500
_COMMON_CHOICE_GROUPS = frozenset({"phần chung", "nội dung chung", "bắt buộc", "common"})
_REQUIRED_TABLES = frozenset(
    {
        "exam_rooms",
        "room_attempts",
        "attempt_answers",
        "attempt_events",
        "attempt_audio_plays",
    }
)

TF_RATIO_PCT: dict[int, int] = {0: 0, 1: 10, 2: 25, 3: 50, 4: 100}
VALID_ROOM_STATUSES = ("draft", "open", "closed", "archived")
VALID_MODES = ("exam", "homework")
VALID_RESULT_POLICIES = ("hidden", "score_only", "score_and_answers", "full_explanation")
VALID_EVENT_TYPES = (
    "tab_hidden",
    "window_blur",
    "fullscreen_exit",
    "copy_attempt",
    "auto_lock",
    "submit",
    "reconnect",
)

_STATIC_PUBLIC_ASSETS = frozenset(
    {
        "/assets/exam-room.css",
        "/assets/exam-room.js",
        "/assets/exam-room.html",
        "/assets/exam-icon.svg",
    }
)

_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS exam_rooms (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    exam_id TEXT NOT NULL,
    exam_revision INTEGER NOT NULL DEFAULT 1,
    room_code TEXT UNIQUE NOT NULL,
    pin_hash TEXT NOT NULL DEFAULT '',
    pin_salt TEXT NOT NULL DEFAULT '',
    mode TEXT NOT NULL DEFAULT 'exam' CHECK (mode IN ('exam', 'homework')),
    title TEXT NOT NULL,
    class_label TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('draft', 'open', 'closed', 'archived')),
    allow_lan INTEGER NOT NULL DEFAULT 0,
    duration_minutes INTEGER NOT NULL DEFAULT 45,
    opens_at INTEGER,
    deadline_at INTEGER,
    max_attempts INTEGER NOT NULL DEFAULT 1,
    shuffle_questions INTEGER NOT NULL DEFAULT 0,
    shuffle_options INTEGER NOT NULL DEFAULT 0,
    variant_config_json TEXT NOT NULL DEFAULT '{}',
    result_policy TEXT NOT NULL DEFAULT 'score_only'
        CHECK (result_policy IN ('hidden', 'score_only', 'score_and_answers', 'full_explanation')),
    release_results_after_close INTEGER NOT NULL DEFAULT 0,
    require_fullscreen INTEGER NOT NULL DEFAULT 0,
    max_tab_switches INTEGER NOT NULL DEFAULT 0,
    teacher_snapshot_json TEXT NOT NULL,
    total_points_p100 INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_exam_rooms_owner_created
    ON exam_rooms (owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS room_attempts (
    id TEXT PRIMARY KEY,
    room_id TEXT NOT NULL,
    token_hash TEXT UNIQUE NOT NULL,
    student_name TEXT NOT NULL,
    student_code TEXT NOT NULL DEFAULT '',
    student_class TEXT NOT NULL DEFAULT '',
    attempt_no INTEGER NOT NULL DEFAULT 1,
    variant_offset INTEGER NOT NULL DEFAULT 0,
    variant_code TEXT NOT NULL DEFAULT '101',
    delivery_map_json TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'in_progress'
        CHECK (status IN ('in_progress', 'submitted', 'auto_submitted', 'locked')),
    started_at INTEGER NOT NULL,
    expires_at INTEGER,
    submitted_at INTEGER,
    auto_score_p100 INTEGER NOT NULL DEFAULT 0,
    manual_score_p100 INTEGER NOT NULL DEFAULT 0,
    score_adjustment_p100 INTEGER NOT NULL DEFAULT 0,
    adjustment_note TEXT NOT NULL DEFAULT '',
    total_score_p100 INTEGER NOT NULL DEFAULT 0,
    grading_status TEXT NOT NULL DEFAULT 'auto_graded'
        CHECK (grading_status IN ('auto_graded', 'needs_manual', 'graded')),
    tab_switch_count INTEGER NOT NULL DEFAULT 0,
    fullscreen_exit_count INTEGER NOT NULL DEFAULT 0,
    last_heartbeat_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_room_attempts_room
    ON room_attempts (room_id, started_at DESC);

CREATE TABLE IF NOT EXISTS attempt_answers (
    attempt_id TEXT NOT NULL,
    question_id TEXT NOT NULL,
    question_type TEXT NOT NULL CHECK (question_type IN ('mcq', 'truefalse', 'short', 'essay')),
    max_points_p100 INTEGER NOT NULL DEFAULT 0,
    response_json TEXT NOT NULL DEFAULT 'null',
    is_auto_graded INTEGER NOT NULL DEFAULT 0,
    earned_points_p100 INTEGER,
    grader_note TEXT NOT NULL DEFAULT '',
    graded_by TEXT NOT NULL DEFAULT '',
    graded_at INTEGER,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (attempt_id, question_id)
);

CREATE TABLE IF NOT EXISTS attempt_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    attempt_id TEXT NOT NULL,
    event_type TEXT NOT NULL CHECK (
        event_type IN (
            'tab_hidden',
            'window_blur',
            'fullscreen_exit',
            'copy_attempt',
            'auto_lock',
            'submit',
            'reconnect'
        )
    ),
    detail_json TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_attempt_events_attempt
    ON attempt_events (attempt_id, created_at DESC);

CREATE TABLE IF NOT EXISTS attempt_audio_plays (
    attempt_id TEXT NOT NULL,
    file_id TEXT NOT NULL,
    play_count INTEGER NOT NULL DEFAULT 0,
    max_plays INTEGER NOT NULL DEFAULT 2,
    last_played_at INTEGER NOT NULL,
    active_lease_id TEXT NOT NULL DEFAULT '',
    active_lease_at INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (attempt_id, file_id)
);
"""


def is_public_room_path(path: str) -> bool:
    """Kiểm tra đường dẫn có thuộc cổng học sinh công khai (không cần đăng nhập GV) hay không."""
    if not isinstance(path, str) or not path:
        return False
    if "%" in path or "\\" in path or "\x00" in path or "//" in path or ".." in path.split("/"):
        return False
    if path == "/phong-thi":
        return True
    if path.startswith("/phong-thi/"):
        code = path.removeprefix("/phong-thi/")
        return "/" not in code and PUBLIC_ROOM_CODE_RE.fullmatch(code) is not None
    if path.startswith("/api/rooms/public/"):
        tail = path.removeprefix("/api/rooms/public/")
        return bool(tail) and SAFE_KATEX_SUBPATH_RE.fullmatch(tail) is not None
    if path in _STATIC_PUBLIC_ASSETS:
        return True
    if path.startswith("/assets/katex/"):
        sub = path.removeprefix("/assets/katex/")
        return bool(sub) and SAFE_KATEX_SUBPATH_RE.fullmatch(sub) is not None
    return False


def _table_exists(db: sqlite3.Connection, table_name: str) -> bool:
    row = db.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?",
        (table_name,),
    ).fetchone()
    return row is not None


def _schema_ready(db: sqlite3.Connection) -> bool:
    tables = {
        str(row[0])
        for row in db.execute("SELECT name FROM sqlite_master WHERE type = 'table'").fetchall()
    }
    if not _REQUIRED_TABLES.issubset(tables):
        return False
    attempt_cols = {
        str(row[1]) for row in db.execute("PRAGMA table_info(room_attempts)").fetchall()
    }
    if not {"score_adjustment_p100", "adjustment_note"}.issubset(attempt_cols):
        return False
    audio_cols = {
        str(row[1]) for row in db.execute("PRAGMA table_info(attempt_audio_plays)").fetchall()
    }
    return {"active_lease_id", "active_lease_at"}.issubset(audio_cols)


def _is_readonly_sqlite_error(err: sqlite3.OperationalError) -> bool:
    msg = str(err).lower()
    return "readonly" in msg or "read-only" in msg


def _ensure_schema(db: sqlite3.Connection) -> None:
    if _schema_ready(db):
        return
    try:
        db.executescript(_SCHEMA_SQL)
        attempt_cols = {
            str(row[1]) for row in db.execute("PRAGMA table_info(room_attempts)").fetchall()
        }
        if "score_adjustment_p100" not in attempt_cols:
            db.execute(
                "ALTER TABLE room_attempts "
                "ADD COLUMN score_adjustment_p100 INTEGER NOT NULL DEFAULT 0"
            )
        if "adjustment_note" not in attempt_cols:
            db.execute(
                "ALTER TABLE room_attempts ADD COLUMN adjustment_note TEXT NOT NULL DEFAULT ''"
            )
        audio_cols = {
            str(row[1]) for row in db.execute("PRAGMA table_info(attempt_audio_plays)").fetchall()
        }
        if "active_lease_id" not in audio_cols:
            db.execute(
                "ALTER TABLE attempt_audio_plays "
                "ADD COLUMN active_lease_id TEXT NOT NULL DEFAULT ''"
            )
        if "active_lease_at" not in audio_cols:
            db.execute(
                "ALTER TABLE attempt_audio_plays "
                "ADD COLUMN active_lease_at INTEGER NOT NULL DEFAULT 0"
            )
    except sqlite3.OperationalError as err:
        if _is_readonly_sqlite_error(err):
            return
        raise


def _begin_immediate(db: sqlite3.Connection) -> None:
    if not db.in_transaction:
        db.execute("BEGIN IMMEDIATE")


def _now_ms(clock: Callable[[], float]) -> int:
    return int(clock() * 1000)


def _sha256_hex(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def _hash_pin(pin: str) -> tuple[str, str]:
    clean = pin.strip()
    if not clean:
        return "", ""
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(clean.encode("utf-8"), salt=salt, n=4096, r=8, p=1, dklen=32)
    return digest.hex(), salt.hex()


def _verify_pin(pin: str, stored_hash: str, stored_salt: str) -> bool:
    if not stored_hash or not stored_salt:
        return True
    try:
        salt = bytes.fromhex(stored_salt)
        expected = bytes.fromhex(stored_hash)
    except ValueError:
        return False
    given = hashlib.scrypt(pin.strip().encode("utf-8"), salt=salt, n=4096, r=8, p=1, dklen=32)
    return hmac.compare_digest(given, expected)


def _generate_room_code() -> str:
    return "".join(secrets.choice(ROOM_CODE_ALPHABET) for _ in range(ROOM_CODE_LEN))


def _parse_epoch_ms(value: int | float | str | None, *, field_name: str) -> int | None:
    if value is None or value == "":
        return None
    if isinstance(value, bool):
        raise HTTPException(422, f"Trường {field_name} không hợp lệ.")
    if isinstance(value, (int, float)):
        if not math.isfinite(value) or value < 0:
            raise HTTPException(422, f"Trường {field_name} phải là thời điểm hợp lệ.")
        return int(value)
    if isinstance(value, str):
        raw = value.strip()
        if not raw:
            return None
        if raw.isdigit():
            return int(raw)
        try:
            iso = raw[:-1] + "+00:00" if raw.endswith("Z") else raw
            dt = datetime.fromisoformat(iso)
            return int(dt.timestamp() * 1000)
        except ValueError:
            raise HTTPException(
                422, f"Trường {field_name} không đúng định dạng thời gian."
            ) from None
    raise HTTPException(422, f"Trường {field_name} không hợp lệ.")


def _to_decimal(value: Any) -> Decimal | None:
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, float) and not math.isfinite(value):
        return None
    if not isinstance(value, (int, float, str, Decimal)):
        return None
    try:
        clean = (
            unicodedata.normalize("NFC", str(value))
            .strip()
            .replace("\u2212", "-")
            .replace(",", ".")
        )
        dec = Decimal(clean)
    except (InvalidOperation, ValueError):
        return None
    return dec if dec.is_finite() else None


def _to_p100(value: Any) -> int | None:
    dec = _to_decimal(value)
    if dec is None or dec < Decimal("0"):
        return None
    try:
        return int((dec * Decimal("100")).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
    except (InvalidOperation, ValueError):
        return None


def _to_signed_p100(value: Any) -> int | None:
    dec = _to_decimal(value)
    if dec is None:
        return None
    try:
        return int((dec * Decimal("100")).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
    except (InvalidOperation, ValueError):
        return None


def _q4_to_p100(value: Any) -> int | None:
    dec = _to_decimal(value)
    if dec is None or dec < Decimal("0"):
        return None
    try:
        return int((dec * Decimal("25")).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
    except (InvalidOperation, ValueError):
        return None


def _apply_score_adjustment(
    base_total_p100: int, adjustment_p100: int, total_points_p100: int
) -> int:
    raw = int(base_total_p100) + int(adjustment_p100)
    if total_points_p100 > 0:
        return max(0, min(int(total_points_p100), raw))
    return max(0, raw)


def _question_points_p100(question: dict[str, Any]) -> int:
    if question.get("points") is not None:
        parsed = _to_p100(question["points"])
        if parsed is not None:
            return parsed
    if question.get("pointsQ4") is not None:
        parsed_q4 = _q4_to_p100(question["pointsQ4"])
        if parsed_q4 is not None:
            return parsed_q4
    rubric = question.get("rubric")
    if isinstance(rubric, list) and rubric:
        total = 0
        has_any = False
        for step in rubric:
            if not isinstance(step, dict):
                continue
            if step.get("points") is not None:
                p = _to_p100(step["points"])
                if p is not None:
                    total += p
                    has_any = True
            elif step.get("pointsQ4") is not None:
                p_q4 = _q4_to_p100(step["pointsQ4"])
                if p_q4 is not None:
                    total += p_q4
                    has_any = True
        if has_any:
            return total
    return 100


_QTYPE_ALIASES: dict[str, Literal["mcq", "truefalse", "short", "essay"]] = {
    "mcq": "mcq",
    "choice": "mcq",
    "single_choice": "mcq",
    "single choice": "mcq",
    "singlechoice": "mcq",
    "multiple_choice": "mcq",
    "multiple-choice": "mcq",
    "multiple choice": "mcq",
    "multichoice": "mcq",
    "trac_nghiem": "mcq",
    "trac nghiem": "mcq",
    "tracnghiem": "mcq",
    "trắc nghiệm": "mcq",
    "tn": "mcq",
    "abcd": "mcq",
    "nhiều lựa chọn": "mcq",
    "nhieu lua chon": "mcq",
    "truefalse": "truefalse",
    "true_false": "truefalse",
    "true-false": "truefalse",
    "true false": "truefalse",
    "tf": "truefalse",
    "đúng sai": "truefalse",
    "đúng/sai": "truefalse",
    "đúng / sai": "truefalse",
    "đúng - sai": "truefalse",
    "đúng–sai": "truefalse",
    "dung_sai": "truefalse",
    "dungsai": "truefalse",
    "dung sai": "truefalse",
    "dung/sai": "truefalse",
    "dung / sai": "truefalse",
    "ds": "truefalse",
    "short": "short",
    "short_answer": "short",
    "short-answer": "short",
    "short answer": "short",
    "shortanswer": "short",
    "trả lời ngắn": "short",
    "tra_loi_ngan": "short",
    "traloingan": "short",
    "tra loi ngan": "short",
    "tln": "short",
    "numeric": "short",
    "fill": "short",
    "essay": "essay",
    "tu_luan": "essay",
    "tuluan": "essay",
    "tu luan": "essay",
    "tự luận": "essay",
    "tl": "essay",
    "open": "essay",
    "long": "essay",
}


def _strip_vi_accents_lower(text: str) -> str:
    replaced = text.replace("đ", "d").replace("Đ", "d")
    decomposed = unicodedata.normalize("NFD", replaced)
    return "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn").casefold()


def _normalize_qtype(raw_type: Any) -> Literal["mcq", "truefalse", "short", "essay"]:
    cleaned = unicodedata.normalize("NFC", str(raw_type or "")).strip()
    if not cleaned:
        return "mcq"
    lowered = cleaned.casefold()
    if lowered in _QTYPE_ALIASES:
        return _QTYPE_ALIASES[lowered]
    folded = " ".join(re.sub(r"[-–—−_/]+", " ", lowered).split())
    if folded in _QTYPE_ALIASES:
        return _QTYPE_ALIASES[folded]
    unaccented = " ".join(re.sub(r"[-–—−_/]+", " ", _strip_vi_accents_lower(cleaned)).split())
    return _QTYPE_ALIASES.get(unaccented, "mcq")


def _normalize_audio_entry(audio: Any) -> dict[str, Any] | None:
    if not isinstance(audio, dict):
        return None
    copy_audio = deepcopy(audio)
    file_id = str(copy_audio.get("fileId") or copy_audio.get("id") or "").strip()
    if not file_id:
        file_id = f"aud-{uuid4().hex[:12]}"
    copy_audio["fileId"] = file_id
    raw_max = copy_audio.get("maxPlays")
    max_plays = int(raw_max) if isinstance(raw_max, int) and not isinstance(raw_max, bool) else 2
    copy_audio["maxPlays"] = max(1, min(20, max_plays))
    return copy_audio


def _normalize_audio_field(raw_audio: Any) -> Any:
    if isinstance(raw_audio, dict):
        return _normalize_audio_entry(raw_audio)
    if isinstance(raw_audio, list):
        return [
            _normalize_audio_entry(item) if isinstance(item, dict) else item for item in raw_audio
        ]
    return raw_audio


_COMMON_SENTINEL = "__MACH_COMMON_CHOICE_GROUP__"


def _clean_choice_group(raw: Any) -> str:
    if raw is None or isinstance(raw, bool):
        return ""
    cleaned = " ".join(unicodedata.normalize("NFC", str(raw)).split())
    if not cleaned or cleaned.casefold() in _COMMON_CHOICE_GROUPS:
        return ""
    return cleaned


def _question_choice_group(question: dict[str, Any]) -> str:
    raw = question.get("choiceGroup")
    if raw is not None and str(raw).strip():
        return _clean_choice_group(raw)
    return _clean_choice_group(question.get("track"))


def _resolve_exam_choice_groups(questions: list[dict[str, Any]], matrix: Any = None) -> list[str]:
    """Suy nhánh qua exam_choice_groups, chuẩn NFC/khoảng trắng và khử trùng casefold."""
    q_copies: list[dict[str, Any]] = []
    for q in questions:
        if not isinstance(q, dict):
            q_copies.append({})
            continue
        qc = dict(q)
        raw_grp = q.get("choiceGroup")
        if raw_grp is None or not str(raw_grp).strip():
            raw_grp = q.get("track")
        if raw_grp is not None and str(raw_grp).strip():
            cleaned = _clean_choice_group(raw_grp)
            qc["choiceGroup"] = cleaned if cleaned else _COMMON_SENTINEL
        else:
            qc.pop("choiceGroup", None)
        qc.pop("track", None)
        q_copies.append(qc)

    m_copies: list[dict[str, Any]] | None = None
    if isinstance(matrix, list):
        m_copies = []
        for row in matrix:
            if not isinstance(row, dict):
                continue
            rc = dict(row)
            raw_rgrp = row.get("choiceGroup")
            if raw_rgrp is None or not str(raw_rgrp).strip():
                raw_rgrp = row.get("track")
            cleaned_r = _clean_choice_group(raw_rgrp)
            rc["choiceGroup"] = cleaned_r if cleaned_r else _COMMON_SENTINEL
            rc.pop("track", None)
            m_copies.append(rc)

    raw_resolved = exam_choice_groups(q_copies, m_copies)
    canonical_by_fold: dict[str, str] = {}
    out: list[str] = []
    for item in raw_resolved:
        if item == _COMMON_SENTINEL:
            out.append("")
            continue
        cleaned = _clean_choice_group(item)
        if not cleaned:
            out.append("")
            continue
        canonical = canonical_by_fold.setdefault(cleaned.casefold(), cleaned)
        out.append(canonical)
    return out


def _extract_choice_groups(exam_snapshot: dict[str, Any]) -> list[str]:
    groups: list[str] = []
    seen_fold: set[str] = set()
    for q in exam_snapshot.get("questions") or []:
        if not isinstance(q, dict):
            continue
        grp = _question_choice_group(q)
        if grp:
            fold = grp.casefold()
            if fold not in seen_fold:
                seen_fold.add(fold)
                groups.append(grp)
    return groups


def _snapshot_exam_for_room(exam: dict[str, Any]) -> tuple[dict[str, Any], int]:
    if not isinstance(exam, dict):
        raise HTTPException(422, "Dữ liệu đề thi không hợp lệ.")
    raw_questions = exam.get("questions")
    if not isinstance(raw_questions, list) or not raw_questions:
        raise HTTPException(422, "Đề thi chưa có câu hỏi để mở phòng thi.")

    snap = deepcopy(exam)
    for transient in ("undo", "redo", "history", "chat", "aiConfig", "apiKey", "secret", "token"):
        snap.pop(transient, None)

    if isinstance(snap.get("matrix"), list):
        cleaned_matrix: list[Any] = []
        for row in snap["matrix"]:
            if isinstance(row, dict):
                rc = dict(row)
                raw_rgrp = rc.get("choiceGroup")
                if raw_rgrp is None or not str(raw_rgrp).strip():
                    raw_rgrp = rc.get("track")
                cleaned_r = _clean_choice_group(raw_rgrp)
                if cleaned_r:
                    rc["choiceGroup"] = cleaned_r
                else:
                    rc.pop("choiceGroup", None)
                rc.pop("track", None)
                cleaned_matrix.append(rc)
            else:
                cleaned_matrix.append(row)
        snap["matrix"] = cleaned_matrix

    questions: list[dict[str, Any]] = []
    for idx, raw_q in enumerate(raw_questions, 1):
        if not isinstance(raw_q, dict):
            raise HTTPException(422, f"Câu {idx} không hợp lệ.")
        q = deepcopy(raw_q)
        q["id"] = str(q.get("id") or f"q-{idx}").strip() or f"q-{idx}"
        q["type"] = _normalize_qtype(q.get("type"))
        if isinstance(q.get("audio"), dict):
            q["audio"] = _normalize_audio_entry(q["audio"])
        if isinstance(q.get("passageAudio"), (dict, list)):
            q["passageAudio"] = _normalize_audio_field(q["passageAudio"])
        p100 = _question_points_p100(q)
        q["_maxPointsP100"] = p100
        questions.append(q)

    resolved_groups = _resolve_exam_choice_groups(questions, snap.get("matrix"))
    common_p100 = 0
    track_totals_p100: dict[str, int] = {}
    for q, grp in zip(questions, resolved_groups, strict=True):
        p100 = int(q["_maxPointsP100"])
        if grp:
            q["choiceGroup"] = grp
            q.pop("track", None)
            grp_fold = grp.casefold()
            track_totals_p100[grp_fold] = track_totals_p100.get(grp_fold, 0) + p100
        else:
            q.pop("choiceGroup", None)
            q.pop("track", None)
            common_p100 += p100

    snap["questions"] = questions
    total_p100 = common_p100 + (max(track_totals_p100.values()) if track_totals_p100 else 0)

    if isinstance(snap.get("audio"), dict):
        snap["audio"] = _normalize_audio_entry(snap["audio"])

    raw_passages = snap.get("passages")
    if isinstance(raw_passages, list):
        for p in raw_passages:
            if isinstance(p, dict):
                if isinstance(p.get("audio"), dict):
                    p["audio"] = _normalize_audio_entry(p["audio"])
                if isinstance(p.get("passageAudio"), (dict, list)):
                    p["passageAudio"] = _normalize_audio_field(p["passageAudio"])
    elif isinstance(raw_passages, dict):
        for p in raw_passages.values():
            if isinstance(p, dict):
                if isinstance(p.get("audio"), dict):
                    p["audio"] = _normalize_audio_entry(p["audio"])
                if isinstance(p.get("passageAudio"), (dict, list)):
                    p["passageAudio"] = _normalize_audio_field(p["passageAudio"])

    try:
        encoded = json.dumps(snap, ensure_ascii=False, allow_nan=False)
    except ValueError:
        raise HTTPException(422, "Đề thi chứa giá trị số không hợp lệ (NaN/Infinity).") from None
    if len(encoded.encode("utf-8")) > MAX_SNAPSHOT_BYTES:
        raise HTTPException(413, "Kích thước đề thi vượt giới hạn tạo phòng.")
    return snap, total_p100


def _collect_audio_entries(exam_snapshot: dict[str, Any]) -> dict[str, dict[str, Any]]:
    found: dict[str, dict[str, Any]] = {}

    def _add_audio(raw_audio: Any) -> None:
        if isinstance(raw_audio, dict):
            fid = str(raw_audio.get("fileId") or "").strip()
            if fid:
                found[fid] = raw_audio
        elif isinstance(raw_audio, list):
            for item in raw_audio:
                if isinstance(item, dict):
                    fid = str(item.get("fileId") or "").strip()
                    if fid:
                        found[fid] = item

    _add_audio(exam_snapshot.get("audio"))
    for q in exam_snapshot.get("questions") or []:
        if isinstance(q, dict):
            _add_audio(q.get("audio"))
            _add_audio(q.get("passageAudio"))
    raw_passages = exam_snapshot.get("passages")
    passage_items = (
        raw_passages
        if isinstance(raw_passages, list)
        else list(raw_passages.values())
        if isinstance(raw_passages, dict)
        else []
    )
    for p in passage_items:
        if isinstance(p, dict):
            _add_audio(p.get("audio"))
            _add_audio(p.get("passageAudio"))
    return found


def _build_student_delivery(
    exam_snapshot: dict[str, Any],
    *,
    shuffle_questions: bool,
    shuffle_options: bool,
    variant_offset: int,
    variant_config: dict[str, Any],
) -> tuple[dict[str, Any], dict[str, Any], str]:
    """Tạo đề biến thể an toàn cho 1 lượt làm bài, giữ delivery_map và xóa sạch đáp án."""
    variant_exam = deepcopy(exam_snapshot)
    questions = variant_exam["questions"]
    choice_groups = _resolve_exam_choice_groups(questions, variant_exam.get("matrix"))
    for q, grp in zip(questions, choice_groups, strict=True):
        if grp:
            q["choiceGroup"] = grp
            q.pop("track", None)
        else:
            q.pop("choiceGroup", None)
            q.pop("track", None)
    orig_by_id = {q["id"]: q for q in questions}
    group_by_id = {q["id"]: grp for q, grp in zip(questions, choice_groups, strict=True)}
    variant_code = str(101 + variant_offset)

    explicit_sections = variant_config.get("sections") if isinstance(variant_config, dict) else None
    explicit_ids = variant_config.get("questionIds") if isinstance(variant_config, dict) else None

    if shuffle_questions and isinstance(explicit_sections, list) and explicit_sections:
        try:
            variant_exam = exam_variant(
                variant_exam,
                {"sections": explicit_sections, "offset": variant_offset},
                choice_groups=choice_groups,
            )
        except AIError:
            pass
    elif shuffle_questions and isinstance(explicit_ids, list) and len(explicit_ids) >= 2:
        try:
            plan = _plan_variant_units(questions, explicit_ids, choice_groups=choice_groups)
            max_v = max(1, min(6, len(plan["units"])))
            variant_exam = exam_variant(
                variant_exam,
                {
                    "questionIds": explicit_ids,
                    "shuffleOptions": shuffle_options,
                    "offset": variant_offset % max_v,
                },
                choice_groups=choice_groups,
            )
        except AIError:
            pass
    elif shuffle_questions:
        # Gom các nhóm câu liên tiếp đồng nhất (loại, bảng dữ kiện, sectionId, nhánh) để trộn.
        sections: list[dict[str, Any]] = []
        current_sig: tuple[Any, ...] | None = None
        current_ids: list[str] = []
        for idx, q in enumerate(questions):
            sig = (
                _normalize_qtype(q.get("type")),
                uses_table(q),
                q.get("sectionId"),
                choice_groups[idx].casefold(),
            )
            if sig != current_sig:
                if len(current_ids) >= 2:
                    sections.append({"questionIds": current_ids, "shuffleOptions": shuffle_options})
                current_sig = sig
                current_ids = [q["id"]]
            else:
                current_ids.append(q["id"])
        if len(current_ids) >= 2:
            sections.append({"questionIds": current_ids, "shuffleOptions": shuffle_options})

        if sections:
            for sec in sections:
                sec_ids = sec["questionIds"]
                try:
                    cur_groups = [
                        group_by_id.get(q["id"], _question_choice_group(q))
                        for q in variant_exam["questions"]
                    ]
                    plan = _plan_variant_units(
                        variant_exam["questions"], sec_ids, choice_groups=cur_groups
                    )
                    max_v = max(1, min(6, len(plan["units"])))
                    variant_exam = exam_variant(
                        variant_exam,
                        {
                            "questionIds": sec_ids,
                            "shuffleOptions": shuffle_options,
                            "offset": variant_offset % max_v,
                        },
                        choice_groups=cur_groups,
                    )
                except AIError:
                    if shuffle_options:
                        variant_exam["questions"] = [
                            shuffle_variant_question(q, variant_offset)
                            if q["id"] in set(sec_ids)
                            else q
                            for q in variant_exam["questions"]
                        ]
            variant_exam["title"] = (
                f"{exam_snapshot.get('title') or 'Đề kiểm tra'} · Mã đề {variant_code}"
            )
        elif shuffle_options:
            variant_exam["questions"] = [
                shuffle_variant_question(q, variant_offset) for q in variant_exam["questions"]
            ]
    elif shuffle_options:
        variant_exam["questions"] = [
            shuffle_variant_question(q, variant_offset) for q in variant_exam["questions"]
        ]

    # Xử lý thêm trường hợp chỉ shuffle_questions=True nhưng 1 nhóm có câu không nằm trong sections.
    if shuffle_options and shuffle_questions:
        # Đảm bảo câu MCQ đơn lẻ (nhóm 1 câu) cũng được trộn phương án nếu chưa trộn.
        updated_qs: list[dict[str, Any]] = []
        for q in variant_exam["questions"]:
            orig_q = orig_by_id.get(q["id"], q)
            if (
                _normalize_qtype(q.get("type")) == "mcq"
                and q.get("options") == orig_q.get("options")
                and isinstance(q.get("options"), list)
                and 2 <= len(q["options"]) <= 6
            ):
                updated_qs.append(shuffle_variant_question(q, variant_offset))
            else:
                updated_qs.append(q)
        variant_exam["questions"] = updated_qs

    for q in variant_exam["questions"]:
        qid = str(q.get("id") or "")
        grp = group_by_id.get(qid, _question_choice_group(q))
        if grp:
            q["choiceGroup"] = grp
            q.pop("track", None)
        else:
            q.pop("choiceGroup", None)
            q.pop("track", None)

    question_order: list[str] = []
    option_order: dict[str, list[int]] = {}
    for q in variant_exam["questions"]:
        qid = str(q["id"])
        question_order.append(qid)
        orig_q = orig_by_id.get(qid, q)
        if _normalize_qtype(q.get("type")) == "mcq":
            orig_opts = orig_q.get("options") or []
            var_opts = q.get("options") or []
            if (
                isinstance(orig_opts, list)
                and isinstance(var_opts, list)
                and len(orig_opts) == len(var_opts)
                and len(set(orig_opts)) == len(orig_opts)
                and set(orig_opts) == set(var_opts)
            ):
                option_order[qid] = [orig_opts.index(opt) for opt in var_opts]
            else:
                option_order[qid] = list(range(len(var_opts)))

    delivery_map = {"questionOrder": question_order, "optionOrder": option_order}
    redacted = redact_exam_for_student(variant_exam)
    _scrub_student_exam(redacted)
    return redacted, delivery_map, variant_code


def _scrub_audio_dict(audio: Any) -> dict[str, Any] | None:
    if not isinstance(audio, dict):
        return None
    cleaned = deepcopy(audio)
    cleaned.pop("dataUri", None)
    cleaned.pop("dataUrl", None)
    cleaned.pop("src", None)
    return cleaned


def _scrub_audio_field(raw_audio: Any) -> Any:
    if isinstance(raw_audio, dict):
        return _scrub_audio_dict(raw_audio)
    if isinstance(raw_audio, list):
        return [_scrub_audio_dict(item) if isinstance(item, dict) else item for item in raw_audio]
    return raw_audio


def _scrub_student_exam(exam: dict[str, Any]) -> None:
    """Xóa mọi trường nội bộ của giáo viên hoặc dữ liệu âm thanh thô khỏi bản gửi học sinh."""
    for extra_key in (
        "docs",
        "appliedPrefs",
        "matrix",
        "matrixConfirmed",
        "undo",
        "redo",
        "aiPlan",
        "activeAIJob",
        "aiClarification",
        "aiPendingPatch",
        "chat",
        "history",
        "aiConfig",
        "apiKey",
        "secret",
        "token",
        "markingGuidance",
        "draftWarnings",
        "isDraft",
        "notes",
        "comments",
        "comment",
        "teacherNote",
        "reviewNotes",
        "graderNote",
        "aiNotes",
        "answerKey",
        "studio",
        "studioArtifacts",
        "draftQuiz",
        "answerReview",
        "optionMarks",
        "sourceCitation",
        "generatorFamily",
        "assistantSources",
        "assistantSourcePages",
        "strictTeacherOnly",
        "notebookNotes",
        "sourceNotes",
        "exportHistory",
    ):
        exam.pop(extra_key, None)

    for q in exam.get("questions") or []:
        if not isinstance(q, dict):
            continue
        if uses_table(q):
            q["dataLinked"] = True
        q["answer"] = None
        q["answerKnown"] = False
        grp = _question_choice_group(q)
        if grp:
            q["choiceGroup"] = grp
            q.pop("track", None)
        else:
            q.pop("choiceGroup", None)
            q.pop("track", None)
        for secret_q_key in (
            "source",
            "rule",
            "algebra",
            "verification",
            "generated",
            "answerText",
            "truthValues",
            "explanation",
            "explanationDoc",
            "solution",
            "solutionDoc",
            "solutionSteps",
            "solutionStepsDoc",
            "rubric",
            "evidence",
            "check",
            "approval",
            "independentCheck",
            "comments",
            "comment",
            "teacherNote",
            "reviewNotes",
            "graderNote",
            "draftWarnings",
            "isDraft",
            "aiNotes",
            "answerReview",
            "optionMarks",
            "sourceCitation",
            "generatorFamily",
            "assistantSources",
            "assistantSourcePages",
            "strictTeacherOnly",
            "notebookNotes",
            "sourceNotes",
            "exportHistory",
        ):
            q.pop(secret_q_key, None)
        p100 = q.pop("_maxPointsP100", None)
        if p100 is None and q.get("points") is None and q.get("pointsQ4") is not None:
            p100 = _question_points_p100(q)
        if p100 is not None and q.get("points") is None:
            q["points"] = round(p100 / 100.0, 2)
        if isinstance(q.get("audio"), dict):
            q["audio"] = _scrub_audio_dict(q["audio"])
        if isinstance(q.get("passageAudio"), (dict, list)):
            q["passageAudio"] = _scrub_audio_field(q["passageAudio"])

    if isinstance(exam.get("audio"), dict):
        exam["audio"] = _scrub_audio_dict(exam["audio"])

    raw_passages = exam.get("passages")
    if isinstance(raw_passages, list):
        for p in raw_passages:
            if isinstance(p, dict):
                if isinstance(p.get("audio"), dict):
                    p["audio"] = _scrub_audio_dict(p["audio"])
                if isinstance(p.get("passageAudio"), (dict, list)):
                    p["passageAudio"] = _scrub_audio_field(p["passageAudio"])
    elif isinstance(raw_passages, dict):
        for p in raw_passages.values():
            if isinstance(p, dict):
                if isinstance(p.get("audio"), dict):
                    p["audio"] = _scrub_audio_dict(p["audio"])
                if isinstance(p.get("passageAudio"), (dict, list)):
                    p["passageAudio"] = _scrub_audio_field(p["passageAudio"])


def _attach_audio_play_counts(
    exam: dict[str, Any],
    play_map: Mapping[str, tuple[int, int] | tuple[int, int, str]],
    attempt_id: str,
) -> dict[str, dict[str, Any]]:
    audio_summary: dict[str, dict[str, Any]] = {}

    def enrich(aud: Any) -> None:
        if isinstance(aud, list):
            for item in aud:
                enrich(item)
            return
        if not isinstance(aud, dict):
            return
        fid = str(aud.get("fileId") or "").strip()
        if not fid:
            return
        default_max = int(aud.get("maxPlays") or 2)
        entry = play_map.get(fid)
        if entry is None:
            used, max_p, lease_id = 0, default_max, ""
        elif len(entry) >= 3:
            used, max_p, lease_id = int(entry[0]), int(entry[1]), str(entry[2] or "")
        else:
            used, max_p, lease_id = int(entry[0]), int(entry[1]), ""
        rem = max(0, max_p - used)
        aud["playsUsed"] = used
        aud["playsRemaining"] = rem
        aud["maxPlays"] = max_p
        aud["pendingLeaseId"] = lease_id
        aud["url"] = f"/api/rooms/public/attempts/{attempt_id}/audio/{fid}"
        audio_summary[fid] = {
            "playsUsed": used,
            "playsRemaining": rem,
            "maxPlays": max_p,
            "pendingLeaseId": lease_id,
        }

    for q in exam.get("questions") or []:
        if isinstance(q, dict):
            enrich(q.get("audio"))
            enrich(q.get("passageAudio"))
    enrich(exam.get("audio"))

    raw_passages = exam.get("passages")
    passage_items = (
        raw_passages
        if isinstance(raw_passages, list)
        else list(raw_passages.values())
        if isinstance(raw_passages, dict)
        else []
    )
    for p in passage_items:
        if isinstance(p, dict):
            enrich(p.get("audio"))
            enrich(p.get("passageAudio"))
    return audio_summary


def _parse_mcq_answer(question: dict[str, Any]) -> int | None:
    if question.get("answerKnown") is False:
        return None
    ans = question.get("answer")
    if isinstance(ans, int) and not isinstance(ans, bool) and 0 <= ans < 26:
        return ans
    if isinstance(ans, str):
        clean = ans.strip().upper()
        if len(clean) == 1 and "A" <= clean <= "Z":
            return ord(clean) - 65
    return None


def _parse_truefalse_key(question: dict[str, Any]) -> tuple[bool, bool, bool, bool] | None:
    if question.get("answerKnown") is False:
        return None
    raw = question.get("truthValues")
    if raw is None:
        raw = question.get("answer")
    if isinstance(raw, (list, tuple)) and len(raw) == 4:
        out: list[bool] = []
        for item in raw:
            if type(item) is bool:
                out.append(item)
            elif isinstance(item, str) and item.strip().casefold() in {"đ", "đúng", "true", "t"}:
                out.append(True)
            elif isinstance(item, str) and item.strip().casefold() in {"s", "sai", "false", "f"}:
                out.append(False)
            else:
                return None
        return (out[0], out[1], out[2], out[3])
    return None


_SHORT_DECIMAL_RE = re.compile(r"^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$")
_SHORT_LATEX_FRACTION_RE = re.compile(r"([+-]?)\s*\\(?:[dt]?frac)\s*\{([^{}]+)\}\s*\{([^{}]+)\}")
_MAX_SHORT_NUMERIC_LEN = 32


def _normalize_short_raw(value: str) -> str:
    return unicodedata.normalize("NFC", value).strip().replace("\u2212", "-")


def _parse_short_decimal(text: str) -> Fraction | None:
    normalized = _normalize_short_raw(text)
    if not normalized or len(normalized) > _MAX_SHORT_NUMERIC_LEN:
        return None
    for left_delim, right_delim in (("$$", "$$"), ("$", "$"), ("\\[", "\\]"), ("\\(", "\\)")):
        if (
            len(normalized) >= len(left_delim) + len(right_delim)
            and normalized.startswith(left_delim)
            and normalized.endswith(right_delim)
        ):
            normalized = normalized[len(left_delim) : -len(right_delim)].strip()
            break
    normalized = normalized.replace("{,}", ",")
    unit = 1
    if normalized.endswith("%"):
        normalized = normalized[:-1].removesuffix("\\").rstrip()
        unit = 100
    latex_fraction = _SHORT_LATEX_FRACTION_RE.fullmatch(normalized)
    if latex_fraction is not None:
        sign, numerator, denominator = latex_fraction.groups()
        normalized = f"{numerator.strip()}/{denominator.strip()}"
        if sign == "-":
            unit = -unit
    compact = re.sub(r"\s*/\s*", "/", normalized)
    compact = re.sub(r"^([+-])\s+", r"\1", compact)
    compact = re.sub(r"/\s*([+-])\s*", r"/\1", compact)
    compact = compact.replace(",", ".")
    if not compact or any(ch.isspace() for ch in compact) or len(compact) > _MAX_SHORT_NUMERIC_LEN:
        return None

    if "/" in compact:
        parts = compact.split("/")
        if len(parts) != 2:
            return None
        num_str, den_str = parts
        if not _SHORT_DECIMAL_RE.fullmatch(num_str) or not _SHORT_DECIMAL_RE.fullmatch(den_str):
            return None
        try:
            den = Fraction(den_str)
            if den == 0:
                return None
            return Fraction(num_str) / (den * unit)
        except (ValueError, ZeroDivisionError):
            return None

    if not _SHORT_DECIMAL_RE.fullmatch(compact):
        return None
    try:
        return Fraction(compact) / unit
    except ValueError:
        return None


_NONFINITE_SHORT_LITERALS = frozenset(
    {"nan", "+nan", "-nan", "inf", "+inf", "-inf", "infinity", "+infinity", "-infinity"}
)


def _is_nonfinite_short_literal(text: str) -> bool:
    return unicodedata.normalize("NFC", text).strip().casefold() in _NONFINITE_SHORT_LITERALS


def _extract_short_key(question: Mapping[str, Any]) -> str | None:
    """Trích xuất khóa trả lời ngắn; bỏ qua answerKnown=False, answer=0 chưa xác nhận, NaN/Inf."""
    if question.get("answerKnown") is False:
        return None
    raw_text = question.get("answerText")
    if isinstance(raw_text, str):
        clean_text = unicodedata.normalize("NFC", raw_text).strip()
        if clean_text and not _is_nonfinite_short_literal(clean_text):
            return clean_text
        if clean_text:
            return None
    elif isinstance(raw_text, (int, float)) and not isinstance(raw_text, bool):
        if not math.isfinite(float(raw_text)):
            return None
        return str(raw_text)

    ans = question.get("answer")
    if isinstance(ans, str):
        clean_ans = unicodedata.normalize("NFC", ans).strip()
        if clean_ans and not _is_nonfinite_short_literal(clean_ans):
            return clean_ans
        if clean_ans:
            return None
    elif isinstance(ans, (int, float)) and not isinstance(ans, bool):
        if not math.isfinite(float(ans)):
            return None
        if type(ans) is int and ans == 0 and question.get("answerKnown") is not True:
            return None
        return str(ans)

    try:
        fallback = saved_answer(dict(question))
    except AIError:
        return None
    if fallback is None:
        return None
    if isinstance(fallback, (int, float)) and not isinstance(fallback, bool):
        if not math.isfinite(float(fallback)):
            return None
        return str(fallback)
    if isinstance(fallback, str):
        clean_fb = unicodedata.normalize("NFC", fallback).strip()
        if not clean_fb or _is_nonfinite_short_literal(clean_fb):
            return None
        return clean_fb
    return None


def _short_matches(student_raw: Any, key_raw: Any) -> bool:
    if not isinstance(student_raw, str):
        if isinstance(student_raw, (int, float)) and not isinstance(student_raw, bool):
            if not math.isfinite(float(student_raw)):
                return False
            student_str = str(student_raw)
        else:
            return False
    else:
        student_str = student_raw
    s_norm = _normalize_short_raw(student_str)
    if not s_norm or _is_nonfinite_short_literal(s_norm):
        return False

    if isinstance(key_raw, (int, float)) and not isinstance(key_raw, bool):
        if not math.isfinite(float(key_raw)):
            return False
        key_str = str(key_raw)
    elif isinstance(key_raw, str):
        key_str = key_raw
    else:
        return False

    candidates = [part.strip() for part in re.split(r"[;|]", key_str) if part.strip()]
    if not candidates:
        return False

    s_num = _parse_short_decimal(s_norm)
    s_text = " ".join(s_norm.split()).casefold()

    for cand in candidates:
        k_norm = _normalize_short_raw(cand)
        if _is_nonfinite_short_literal(k_norm):
            continue
        k_num = _parse_short_decimal(k_norm)
        if s_num is not None and k_num is not None:
            if s_num == k_num:
                return True
        elif s_text == " ".join(k_norm.split()).casefold():
            return True
    return False


def grade_question_response(
    orig_question: dict[str, Any],
    student_response: Any,
    max_points_p100: int,
    option_order: list[int] | None = None,
) -> tuple[int, int | None]:
    """Chấm điểm nguyên p100 cho từng câu; trả về (is_auto_graded, earned_points_p100)."""
    qtype = _normalize_qtype(orig_question.get("type"))
    if qtype == "essay":
        return 0, None

    if qtype == "mcq":
        if isinstance(student_response, dict):
            student_response = student_response.get("answer", student_response.get("choice"))
        choice_idx: int | None = None
        if isinstance(student_response, int) and not isinstance(student_response, bool):
            choice_idx = student_response
        elif isinstance(student_response, str):
            clean = student_response.strip().upper()
            if len(clean) == 1 and "A" <= clean <= "Z":
                choice_idx = ord(clean) - 65
        if choice_idx is None or choice_idx < 0:
            return 1, 0
        if option_order:
            if choice_idx >= len(option_order):
                return 1, 0
            orig_choice = option_order[choice_idx]
        else:
            orig_choice = choice_idx
        key_idx = _parse_mcq_answer(orig_question)
        earned = max_points_p100 if (key_idx is not None and orig_choice == key_idx) else 0
        return 1, earned

    if qtype == "truefalse":
        key_tf = _parse_truefalse_key(orig_question)
        if key_tf is None:
            return 1, 0
        if isinstance(student_response, dict):
            student_response = student_response.get("truthValues", student_response.get("answer"))
        if not isinstance(student_response, list) or len(student_response) != 4:
            return 1, 0
        matches = 0
        for idx, truth in enumerate(key_tf):
            val = student_response[idx]
            if type(val) is bool and val == truth:
                matches += 1
        pct = TF_RATIO_PCT.get(matches, 0)
        return 1, (max_points_p100 * pct + 50) // 100

    # short
    if isinstance(student_response, dict):
        student_response = student_response.get("answerText", student_response.get("answer"))
    key_raw = _extract_short_key(orig_question)
    return 1, (max_points_p100 if _short_matches(student_response, key_raw) else 0)


def _is_student_response_answered(qtype: str, response_val: Any) -> bool:
    qtype = _normalize_qtype(qtype)
    if response_val is None:
        return False
    if qtype == "mcq":
        if isinstance(response_val, dict):
            response_val = response_val.get("answer", response_val.get("choice"))
        if isinstance(response_val, bool):
            return False
        if isinstance(response_val, int):
            return response_val >= 0
        return isinstance(response_val, str) and bool(response_val.strip())
    if qtype == "truefalse":
        if isinstance(response_val, dict):
            response_val = response_val.get("truthValues", response_val.get("answer"))
        return isinstance(response_val, list) and any(type(item) is bool for item in response_val)
    if isinstance(response_val, dict):
        response_val = response_val.get(
            "answerText", response_val.get("text", response_val.get("answer"))
        )
    if isinstance(response_val, (int, float)) and not isinstance(response_val, bool):
        return math.isfinite(float(response_val))
    return isinstance(response_val, str) and bool(response_val.strip())


def _summarize_attempt_scores(
    orig_questions: list[dict[str, Any]],
    answer_data_by_qid: dict[str, tuple[str, int, Any, int, int | None]],
) -> dict[str, Any]:
    """Tính điểm hiệu lực và trạng thái chấm bài, hỗ trợ đề có nhánh tự chọn (choiceGroup)."""
    groups: list[str] = []
    canonical_by_fold: dict[str, str] = {}
    for q in orig_questions:
        if not isinstance(q, dict):
            continue
        grp = _question_choice_group(q)
        if grp:
            fold = grp.casefold()
            if fold not in canonical_by_fold:
                canonical_by_fold[fold] = grp
                groups.append(grp)

    common_auto = 0
    common_manual = 0
    common_essays = 0
    common_ungraded_essays = 0
    track_stats: dict[str, dict[str, int]] = {
        g: {
            "auto": 0,
            "manual": 0,
            "maxP100": 0,
            "questionCount": 0,
            "answeredCount": 0,
            "essays": 0,
            "ungradedEssays": 0,
            "answeredUngradedEssays": 0,
        }
        for g in groups
    }

    for q in orig_questions:
        if not isinstance(q, dict):
            continue
        qid = str(q.get("id") or "")
        qtype = _normalize_qtype(q.get("type"))
        max_p100 = int(q.get("_maxPointsP100", _question_points_p100(q)))
        raw_grp = _question_choice_group(q)
        grp = canonical_by_fold.get(raw_grp.casefold(), raw_grp) if raw_grp else ""
        row_data = answer_data_by_qid.get(qid)
        if row_data is not None:
            qtype = row_data[0] or qtype
            max_p100 = int(row_data[1])
            response_val = row_data[2]
            is_auto = int(row_data[3])
            earned = row_data[4]
        else:
            response_val = None
            is_auto = 0 if qtype == "essay" else 1
            earned = None

        answered = _is_student_response_answered(qtype, response_val)
        is_essay = qtype == "essay"
        earned_val = int(earned or 0)

        if not grp:
            if is_essay:
                common_essays += 1
                if earned is None:
                    common_ungraded_essays += 1
                else:
                    common_manual += earned_val
            elif is_auto:
                common_auto += earned_val
            else:
                common_manual += earned_val
        else:
            st = track_stats[grp]
            st["questionCount"] += 1
            st["maxP100"] += max_p100
            if answered:
                st["answeredCount"] += 1
            if is_essay:
                st["essays"] += 1
                if earned is None:
                    st["ungradedEssays"] += 1
                    if answered:
                        st["answeredUngradedEssays"] += 1
                else:
                    st["manual"] += earned_val
            elif is_auto:
                st["auto"] += earned_val
            else:
                st["manual"] += earned_val

    if not groups:
        auto_score = common_auto
        manual_score = common_manual
        total_score = auto_score + manual_score
        ungraded_essay_count = common_ungraded_essays
        has_any_essay = common_essays > 0
        chosen_track: str | None = None
        track_scores: dict[str, dict[str, int]] = {}
    else:
        track_scores = {
            g: {
                "scoreP100": st["auto"] + st["manual"],
                "autoScoreP100": st["auto"],
                "manualScoreP100": st["manual"],
                "maxPointsP100": st["maxP100"],
                "answeredCount": st["answeredCount"],
                "questionCount": st["questionCount"],
            }
            for g, st in track_stats.items()
        }
        attempted = [g for g in groups if track_stats[g]["answeredCount"] > 0]
        if len(attempted) == 1:
            chosen_track = attempted[0]
        elif len(attempted) > 1:
            chosen_track = max(
                attempted,
                key=lambda g: (
                    track_stats[g]["auto"] + track_stats[g]["manual"],
                    track_stats[g]["answeredCount"],
                    -groups.index(g),
                ),
            )
        else:
            chosen_track = None

        chosen_st = track_stats.get(chosen_track) if chosen_track else None
        auto_score = common_auto + (chosen_st["auto"] if chosen_st else 0)
        manual_score = common_manual + (chosen_st["manual"] if chosen_st else 0)
        total_score = auto_score + manual_score
        other_answered_ungraded = sum(
            track_stats[g]["answeredUngradedEssays"] for g in attempted if g != chosen_track
        )
        other_answered_essays = sum(
            1
            for q in orig_questions
            if isinstance(q, dict)
            and _normalize_qtype(q.get("type")) == "essay"
            and (raw_g := _question_choice_group(q))
            and (g := canonical_by_fold.get(raw_g.casefold(), raw_g)) != chosen_track
            and g in attempted
            and (
                (r_data := answer_data_by_qid.get(str(q.get("id") or ""))) is not None
                and (_is_student_response_answered("essay", r_data[2]) or r_data[4] is not None)
            )
        )
        ungraded_essay_count = (
            common_ungraded_essays
            + (chosen_st["ungradedEssays"] if chosen_st else 0)
            + other_answered_ungraded
        )
        has_any_essay = (
            common_essays > 0
            or (chosen_st["essays"] > 0 if chosen_st else False)
            or other_answered_essays > 0
        )

    if ungraded_essay_count > 0:
        grading_status = "needs_manual"
    elif has_any_essay:
        grading_status = "graded"
    else:
        grading_status = "auto_graded"

    return {
        "autoScoreP100": auto_score,
        "manualScoreP100": manual_score,
        "totalScoreP100": total_score,
        "gradingStatus": grading_status,
        "ungradedEssayCount": ungraded_essay_count,
        "isProvisionalScore": ungraded_essay_count > 0,
        "chosenTrack": chosen_track,
        "trackScores": track_scores,
        "trackStats": track_stats,
        "groups": groups,
    }


def _grade_attempt_tx(
    db: sqlite3.Connection,
    attempt_id: str,
    exam_snapshot: dict[str, Any],
    delivery_map: dict[str, Any],
    now_ms: int,
) -> tuple[int, int, int, str]:
    """Chấm toàn bộ phần tự động của một lượt thi trong giao dịch SQLite."""
    orig_questions = [q for q in (exam_snapshot.get("questions") or []) if isinstance(q, dict)]
    orig_by_id = {str(q["id"]): q for q in orig_questions}
    option_order_map = delivery_map.get("optionOrder") or {}

    existing_rows = db.execute(
        "SELECT question_id, question_type, max_points_p100, response_json, "
        "is_auto_graded, earned_points_p100 FROM attempt_answers WHERE attempt_id = ?",
        (attempt_id,),
    ).fetchall()
    existing_by_qid = {row[0]: row for row in existing_rows}

    answer_data_by_qid: dict[str, tuple[str, int, Any, int, int | None]] = {}

    for qid, orig_q in orig_by_id.items():
        qtype = _normalize_qtype(orig_q.get("type"))
        max_p100 = int(orig_q.get("_maxPointsP100", _question_points_p100(orig_q)))
        row = existing_by_qid.get(qid)
        if row is not None:
            response_val = json.loads(row[3])
            existing_earned = row[5]
        else:
            response_val = None
            existing_earned = None

        if qtype == "essay":
            if row is None:
                db.execute(
                    """
                    INSERT INTO attempt_answers (
                        attempt_id, question_id, question_type, max_points_p100,
                        response_json, is_auto_graded, earned_points_p100,
                        grader_note, graded_by, graded_at, updated_at
                    ) VALUES (?, ?, 'essay', ?, 'null', 0, NULL, '', '', NULL, ?)
                    """,
                    (attempt_id, qid, max_p100, now_ms),
                )
            answer_data_by_qid[qid] = (qtype, max_p100, response_val, 0, existing_earned)
            continue

        is_auto, earned = grade_question_response(
            orig_q, response_val, max_p100, option_order_map.get(qid)
        )
        answer_data_by_qid[qid] = (qtype, max_p100, response_val, is_auto, earned)
        if row is None:
            db.execute(
                """
                INSERT INTO attempt_answers (
                    attempt_id, question_id, question_type, max_points_p100,
                    response_json, is_auto_graded, earned_points_p100,
                    grader_note, graded_by, graded_at, updated_at
                ) VALUES (?, ?, ?, ?, 'null', ?, ?, '', '', ?, ?)
                """,
                (attempt_id, qid, qtype, max_p100, is_auto, earned, now_ms, now_ms),
            )
        else:
            db.execute(
                """
                UPDATE attempt_answers
                SET is_auto_graded = ?, earned_points_p100 = ?, graded_at = ?, updated_at = ?
                WHERE attempt_id = ? AND question_id = ?
                """,
                (is_auto, earned, now_ms, now_ms, attempt_id, qid),
            )

    summary = _summarize_attempt_scores(orig_questions, answer_data_by_qid)
    return (
        summary["autoScoreP100"],
        summary["manualScoreP100"],
        summary["totalScoreP100"],
        summary["gradingStatus"],
    )


def _validate_student_answer_value(qtype: str, value: Any, option_count: int) -> Any:
    if value is None:
        return None
    if qtype == "mcq":
        if isinstance(value, str):
            clean = value.strip().upper()
            if len(clean) == 1 and "A" <= clean <= "Z":
                value = ord(clean) - 65
            else:
                raise HTTPException(422, "Đáp án trắc nghiệm phải là chỉ số phương án hợp lệ.")
        if (
            isinstance(value, bool)
            or not isinstance(value, int)
            or not 0 <= value < max(4, option_count)
        ):
            raise HTTPException(422, "Lựa chọn trắc nghiệm không hợp lệ.")
        return value
    if qtype == "truefalse":
        if not isinstance(value, list) or len(value) != 4:
            raise HTTPException(422, "Câu Đúng/Sai phải là danh sách 4 nhận định.")
        cleaned: list[bool | None] = []
        for item in value:
            if item is None or type(item) is bool:
                cleaned.append(item)
            else:
                raise HTTPException(
                    422,
                    "Giá trị nhận định Đúng/Sai phải là true, false hoặc null.",
                )
        return cleaned
    if qtype == "short":
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            if not math.isfinite(float(value)):
                raise HTTPException(422, "Câu trả lời ngắn phải là số hữu hạn hợp lệ.")
            value = str(value)
        if not isinstance(value, str):
            raise HTTPException(422, "Câu trả lời ngắn phải là văn bản.")
        if _is_nonfinite_short_literal(value):
            raise HTTPException(422, "Câu trả lời ngắn phải là số hữu hạn hợp lệ.")
        if len(value) > MAX_SHORT_CHARS:
            raise HTTPException(422, f"Đáp án trả lời ngắn tối đa {MAX_SHORT_CHARS} ký tự.")
        return value
    if qtype == "essay":
        if not isinstance(value, str):
            raise HTTPException(422, "Bài làm tự luận phải là văn bản.")
        if len(value) > MAX_ESSAY_CHARS:
            raise HTTPException(422, f"Bài làm tự luận tối đa {MAX_ESSAY_CHARS} ký tự.")
        return value
    return value


def _guess_audio_mime(data: bytes, filename: str = "") -> str:
    if data.startswith(b"ID3") or (len(data) >= 2 and data[0] == 0xFF and (data[1] & 0xE0) == 0xE0):
        return "audio/mpeg"
    if data.startswith(b"RIFF") and data[8:12] == b"WAVE":
        return "audio/wav"
    if data.startswith(b"OggS"):
        return "audio/ogg"
    if data.startswith(b"fLaC"):
        return "audio/flac"
    if len(data) >= 12 and data[4:8] == b"ftyp":
        return "audio/mp4"
    ext = Path(filename).suffix.lower()
    return {
        ".mp3": "audio/mpeg",
        ".wav": "audio/wav",
        ".ogg": "audio/ogg",
        ".m4a": "audio/mp4",
        ".mp4": "audio/mp4",
        ".webm": "audio/webm",
        ".flac": "audio/flac",
    }.get(ext, "audio/mpeg")


def _decode_data_uri(data_uri: str, filename: str = "") -> tuple[bytes, str] | None:
    if not isinstance(data_uri, str) or not data_uri.startswith("data:"):
        return None
    try:
        header, encoded = data_uri.split(",", 1)
    except ValueError:
        return None
    if not header.endswith(";base64"):
        return None
    mime = header[5:-7].strip() or "audio/mpeg"
    if not re.fullmatch(r"[A-Za-z0-9.+_-]+/[A-Za-z0-9.+_-]+", mime):
        mime = "audio/mpeg"
    try:
        raw = base64.b64decode(encoded, validate=True)
    except (ValueError, binascii.Error):
        return None
    return raw, mime or _guess_audio_mime(raw, filename)


def _call_read_file_bytes(callback: ReadFileBytesCallable, file_id: str, owner_id: str) -> Any:
    try:
        sig = inspect.signature(callback)
        params = [
            p
            for p in sig.parameters.values()
            if p.kind in (p.POSITIONAL_ONLY, p.POSITIONAL_OR_KEYWORD)
        ]
    except (TypeError, ValueError):
        params = []
    if len(params) >= 2:
        first_name = params[0].name.lower()
        if "owner" in first_name or "user" in first_name:
            return callback(owner_id, file_id)
        return callback(file_id, owner_id)
    return callback(file_id)


def _resolve_audio_payload(
    *,
    db: sqlite3.Connection,
    owner_id: str,
    file_id: str,
    audio_meta: dict[str, Any],
    read_file_bytes: ReadFileBytesCallable | None,
) -> tuple[bytes, str] | None:
    filename = str(audio_meta.get("filename") or "")
    for key in ("dataUri", "dataUrl", "src"):
        raw_uri = audio_meta.get(key)
        if isinstance(raw_uri, str) and raw_uri.startswith("data:"):
            decoded = _decode_data_uri(raw_uri, filename)
            if decoded is not None:
                return decoded

    if read_file_bytes is not None:
        result = _call_read_file_bytes(read_file_bytes, file_id, owner_id)
        if result is not None:
            if isinstance(result, tuple) and len(result) == 2:
                raw_bytes, mime = result
                if isinstance(raw_bytes, (bytes, bytearray)):
                    data = bytes(raw_bytes)
                    return data, str(mime or _guess_audio_mime(data, filename))
            elif isinstance(result, (bytes, bytearray)):
                data = bytes(result)
                return data, _guess_audio_mime(data, filename)
            elif isinstance(result, str):
                decoded = _decode_data_uri(result, filename)
                if decoded is not None:
                    return decoded

    try:
        kv_row = db.execute("SELECT value FROM kv WHERE key = ?", ("file:" + file_id,)).fetchone()
    except sqlite3.OperationalError:
        kv_row = None
    if kv_row is not None and kv_row[0]:
        try:
            kv_val = json.loads(kv_row[0])
        except ValueError:
            kv_val = kv_row[0]
        if isinstance(kv_val, str):
            decoded = _decode_data_uri(kv_val, filename)
            if decoded is not None:
                return decoded
    return None


_XML_INVALID_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]")


def _sanitize_xlsx_text(value: str) -> str:
    cleaned = _XML_INVALID_RE.sub("", value)
    if len(cleaned) > 32767:
        return cleaned[:32764] + "..."
    return cleaned


def _format_answer_for_xlsx(
    orig_q: dict[str, Any],
    response_val: Any,
    option_order: list[int] | None = None,
) -> str:
    qtype = _normalize_qtype(orig_q.get("type"))
    if response_val is None:
        return ""
    if qtype == "mcq":
        raw = (
            response_val.get("answer", response_val.get("choice"))
            if isinstance(response_val, dict)
            else response_val
        )
        idx: int | None = None
        if isinstance(raw, int) and not isinstance(raw, bool):
            idx = raw
        elif isinstance(raw, str):
            clean = raw.strip().upper()
            if len(clean) == 1 and "A" <= clean <= "Z":
                idx = ord(clean) - 65
        if idx is None or idx < 0:
            return ""
        orig_idx = option_order[idx] if (option_order and idx < len(option_order)) else idx
        orig_opts = orig_q.get("options") or []
        letter = chr(65 + orig_idx) if 0 <= orig_idx < 26 else str(orig_idx + 1)
        if 0 <= orig_idx < len(orig_opts) and isinstance(orig_opts[orig_idx], str):
            opt_text = orig_opts[orig_idx].strip()
            return f"{letter}. {opt_text}" if opt_text else letter
        return letter
    if qtype == "truefalse":
        raw = (
            response_val.get("truthValues", response_val.get("answer"))
            if isinstance(response_val, dict)
            else response_val
        )
        if not isinstance(raw, list) or not any(type(v) is bool for v in raw):
            return ""
        parts: list[str] = []
        for idx in range(min(4, len(raw))):
            val = raw[idx]
            label = "Đúng" if val is True else ("Sai" if val is False else "—")
            parts.append(f"{chr(97 + idx)}) {label}")
        return "; ".join(parts)
    if qtype == "short":
        raw = (
            response_val.get("answerText", response_val.get("answer"))
            if isinstance(response_val, dict)
            else response_val
        )
        return "" if raw is None else str(raw).strip()
    if isinstance(response_val, dict):
        raw = response_val.get("text", response_val.get("answerText", response_val.get("answer")))
        return "" if raw is None else str(raw)
    return str(response_val)


def _build_sheet_xml(rows: list[list[Any]]) -> str:
    sheet_rows: list[str] = []
    for r_idx, row in enumerate(rows, 1):
        cells: list[str] = []
        for c_idx, val in enumerate(row):
            ref = _col_ref(c_idx, r_idx)
            if val is None:
                cells.append(f'<c r="{ref}" t="inlineStr"><is><t></t></is></c>')
            elif not isinstance(val, bool) and isinstance(val, (int, float)) and math.isfinite(val):
                cells.append(f'<c r="{ref}" t="n"><v>{val}</v></c>')
            else:
                safe_text = xml_escape(_sanitize_xlsx_text(str(val)))
                cells.append(f'<c r="{ref}" t="inlineStr"><is><t>{safe_text}</t></is></c>')
        sheet_rows.append(f'<row r="{r_idx}">{"".join(cells)}</row>')
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        f"<sheetData>{''.join(sheet_rows)}</sheetData>"
        "</worksheet>"
    )


def _build_room_export_xlsx(
    score_rows: list[list[Any]],
    question_rows: list[list[Any]],
    detail_rows: list[list[Any]] | None = None,
) -> bytes:
    """Dựng tệp XLSX 3 sheet ('BangDiem', 'ThongKeCauHoi', 'BaiLamChiTiet') thuần Python stdlib."""
    sheet1_xml = _build_sheet_xml(score_rows)
    sheet2_xml = _build_sheet_xml(question_rows)
    default_detail_rows: list[list[Any]] = [["STT", "HoTen", "MaHS", "Lop", "LanThi", "MaDe"]]
    sheet3_xml = _build_sheet_xml(detail_rows if detail_rows is not None else default_detail_rows)

    workbook_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        "<sheets>"
        '<sheet name="BangDiem" sheetId="1" r:id="rId1"/>'
        '<sheet name="ThongKeCauHoi" sheetId="2" r:id="rId2"/>'
        '<sheet name="BaiLamChiTiet" sheetId="3" r:id="rId3"/>'
        "</sheets>"
        "</workbook>"
    )
    workbook_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" '
        'Target="worksheets/sheet1.xml"/>'
        '<Relationship Id="rId2" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" '
        'Target="worksheets/sheet2.xml"/>'
        '<Relationship Id="rId3" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" '
        'Target="worksheets/sheet3.xml"/>'
        "</Relationships>"
    )
    root_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
        'Target="xl/workbook.xml"/>'
        "</Relationships>"
    )
    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" '
        'ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/xl/workbook.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        '<Override PartName="/xl/worksheets/sheet1.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        '<Override PartName="/xl/worksheets/sheet2.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        '<Override PartName="/xl/worksheets/sheet3.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        "</Types>"
    )

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", root_rels)
        zf.writestr("xl/workbook.xml", workbook_xml)
        zf.writestr("xl/_rels/workbook.xml.rels", workbook_rels)
        zf.writestr("xl/worksheets/sheet1.xml", sheet1_xml)
        zf.writestr("xl/worksheets/sheet2.xml", sheet2_xml)
        zf.writestr("xl/worksheets/sheet3.xml", sheet3_xml)
    return buf.getvalue()


def _build_qr_svg(payload: str, *, border: int = 4) -> str:
    """Sinh mã QR SVG chuẩn ISO 18004 từ ma trận QR của tnmaker_export."""
    mat, size = _build_qr_matrix(payload)
    dim = size + 2 * border
    paths: list[str] = []
    for r, row in enumerate(mat):
        for c, dark in enumerate(row):
            if dark:
                paths.append(f"M{c + border} {r + border}h1v1h-1z")
    d = "".join(paths)
    escaped_label = xml_escape(f"Mã QR vào phòng thi: {payload}")
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {dim} {dim}" '
        f'width="240" height="240" shape-rendering="crispEdges" role="img" '
        f'aria-label="{escaped_label}">'
        '<rect width="100%" height="100%" fill="#ffffff"/>'
        f'<path d="{d}" fill="#111827"/>'
        "</svg>"
    )


class CreateRoomRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    examId: str = Field(min_length=1, max_length=120)
    mode: Literal["exam", "homework"] = "exam"
    title: str | None = Field(default=None, max_length=240)
    classLabel: str = Field(default="", max_length=120)
    status: Literal["draft", "open"] = "open"
    allowLan: bool = False
    durationMinutes: int | None = Field(default=None, ge=0, le=600)
    opensAt: int | float | str | None = None
    deadlineAt: int | float | str | None = None
    maxAttempts: int = Field(default=1, ge=1, le=50)
    shuffleQuestions: bool = False
    shuffleOptions: bool = False
    variantConfig: dict[str, Any] = Field(default_factory=dict)
    resultPolicy: Literal["hidden", "score_only", "score_and_answers", "full_explanation"] = (
        "score_only"
    )
    releaseResultsAfterClose: bool = False
    requireFullscreen: bool = False
    maxTabSwitches: int = Field(default=0, ge=0, le=100)
    pin: str = Field(default="", max_length=32)

    @field_validator("classLabel", "pin", mode="after")
    @classmethod
    def strip_text(cls, value: str) -> str:
        return unicodedata.normalize("NFC", value).strip()


class UpdateRoomRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["draft", "open", "closed", "archived"] | None = None
    mode: Literal["exam", "homework"] | None = None
    title: str | None = Field(default=None, min_length=1, max_length=240)
    classLabel: str | None = Field(default=None, max_length=120)
    allowLan: bool | None = None
    durationMinutes: int | None = Field(default=None, ge=0, le=600)
    opensAt: int | float | str | None = None
    deadlineAt: int | float | str | None = None
    maxAttempts: int | None = Field(default=None, ge=1, le=50)
    shuffleQuestions: bool | None = None
    shuffleOptions: bool | None = None
    resultPolicy: (
        Literal["hidden", "score_only", "score_and_answers", "full_explanation"] | None
    ) = None
    releaseResultsAfterClose: bool | None = None
    requireFullscreen: bool | None = None
    maxTabSwitches: int | None = Field(default=None, ge=0, le=100)
    pin: str | None = Field(default=None, max_length=32)


class GradeEssayRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    earnedPointsP100: int | None = Field(default=None, ge=0, le=10000)
    earnedPoints: float | None = Field(default=None, ge=0, le=100)
    graderNote: str = Field(default="", max_length=2000)


class LockAttemptRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: str = Field(default="teacher_lock", max_length=200)


class JoinRoomRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    studentName: str = Field(min_length=1, max_length=120)
    studentCode: str = Field(default="", max_length=60)
    studentClass: str = Field(default="", max_length=60)
    pin: str = Field(default="", max_length=32)

    @field_validator("studentName", "studentCode", "studentClass", "pin", mode="after")
    @classmethod
    def clean_fields(cls, value: str) -> str:
        return unicodedata.normalize("NFC", value).strip()


class SaveAnswersRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    answers: dict[str, Any] = Field(default_factory=dict)


class RecordEventRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    eventType: Literal[
        "tab_hidden",
        "window_blur",
        "fullscreen_exit",
        "copy_attempt",
        "reconnect",
    ]
    detail: dict[str, Any] = Field(default_factory=dict)


class SubmitAttemptRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    answers: dict[str, Any] | None = None
    autoSubmit: bool = False


class AdjustAttemptScoreRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    adjustmentPointsP100: int | None = Field(default=None, ge=-10000, le=10000)
    adjustmentPoints: float | None = Field(default=None, ge=-100, le=100)
    adjustmentNote: str = Field(default="", max_length=500)


class AckAudioPlayRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    leaseId: str = Field(min_length=1, max_length=120)


class RegradeQuestionUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    questionId: str = Field(min_length=1, max_length=120)
    answer: int | str | None = None
    truthValues: list[bool] | None = None
    answerText: str | None = None
    points: float | None = Field(default=None, ge=0, le=100)


class RegradeRoomRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    questions: list[RegradeQuestionUpdate] = Field(min_length=1, max_length=300)


_ROOM_SELECT_COLS = (
    "id, owner_id, exam_id, exam_revision, room_code, pin_hash, pin_salt, "
    "mode, title, class_label, status, allow_lan, duration_minutes, "
    "opens_at, deadline_at, max_attempts, shuffle_questions, shuffle_options, "
    "variant_config_json, result_policy, release_results_after_close, "
    "require_fullscreen, max_tab_switches, teacher_snapshot_json, "
    "total_points_p100, created_at, updated_at"
)


def _local_lan_urls(join_path: str, *, base_url: str) -> list[str]:
    if not base_url:
        return []
    port_part = ""
    m = re.match(r"^(https?)://([^/:]+)(?::(\d+))?", base_url.strip(), re.I)
    if not m:
        return []
    scheme = m.group(1).lower()
    if m.group(3):
        port_part = f":{m.group(3)}"
    urls: list[str] = []
    seen: set[str] = set()
    try:
        infos = socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET)
        for info in infos:
            ip_str = str(info[4][0])
            ip_obj = ipaddress.ip_address(ip_str)
            if ip_obj.is_private and not ip_obj.is_loopback and ip_str not in seen:
                seen.add(ip_str)
                urls.append(f"{scheme}://{ip_str}{port_part}{join_path}")
    except OSError:
        return []
    return urls[:4]


def _room_to_dict(
    row: tuple[Any, ...],
    *,
    base_url: str = "",
    attempt_count: int = 0,
    needs_manual_count: int = 0,
) -> dict[str, Any]:
    (
        room_id,
        owner_id,
        exam_id,
        exam_revision,
        room_code,
        pin_hash,
        _pin_salt,
        mode,
        title,
        class_label,
        status,
        allow_lan,
        duration_minutes,
        opens_at,
        deadline_at,
        max_attempts,
        shuffle_questions,
        shuffle_options,
        variant_config_json,
        result_policy,
        release_results_after_close,
        require_fullscreen,
        max_tab_switches,
        teacher_snapshot_json,
        total_points_p100,
        created_at,
        updated_at,
    ) = row
    snap = json.loads(teacher_snapshot_json)
    join_path = f"/phong-thi/{room_code}"
    clean_base = base_url.rstrip("/")
    return {
        "id": room_id,
        "ownerId": owner_id,
        "examId": exam_id,
        "examRevision": exam_revision,
        "roomCode": room_code,
        "requiresPin": bool(pin_hash),
        "mode": mode,
        "title": title,
        "classLabel": class_label,
        "subject": str(snap.get("subject") or ""),
        "grade": str(snap.get("grade") or ""),
        "questionCount": len(snap.get("questions") or []),
        "status": status,
        "allowLan": bool(allow_lan),
        "durationMinutes": duration_minutes,
        "opensAt": opens_at,
        "deadlineAt": deadline_at,
        "maxAttempts": max_attempts,
        "shuffleQuestions": bool(shuffle_questions),
        "shuffleOptions": bool(shuffle_options),
        "variantConfig": json.loads(variant_config_json or "{}"),
        "resultPolicy": result_policy,
        "releaseResultsAfterClose": bool(release_results_after_close),
        "requireFullscreen": bool(require_fullscreen),
        "maxTabSwitches": max_tab_switches,
        "totalPointsP100": total_points_p100,
        "choiceGroups": _extract_choice_groups(snap),
        "markingGuidance": str(snap.get("markingGuidance") or "").strip(),
        "joinPath": join_path,
        "joinUrl": (clean_base + join_path) if clean_base else join_path,
        "lanUrls": _local_lan_urls(join_path, base_url=clean_base) if allow_lan else [],
        "attemptCount": attempt_count,
        "needsManualCount": needs_manual_count,
        "createdAt": created_at,
        "updatedAt": updated_at,
    }


def _room_attempt_counts(db: sqlite3.Connection, room_id: str) -> tuple[int, int]:
    row = db.execute(
        """
        SELECT COUNT(id),
               COALESCE(
                   SUM(
                       CASE WHEN grading_status = 'needs_manual' AND status != 'in_progress'
                            THEN 1 ELSE 0 END
                   ),
                   0
               )
        FROM room_attempts
        WHERE room_id = ?
        """,
        (room_id,),
    ).fetchone()
    if row is None:
        return 0, 0
    return int(row[0] or 0), int(row[1] or 0)


def _is_unescaped_dollar(text: str, idx: int) -> bool:
    backslashes = 0
    pos = idx - 1
    while pos >= 0 and text[pos] == "\\":
        backslashes += 1
        pos -= 1
    return backslashes % 2 == 0


def _safe_math_truncate(text: str, limit: int = 160) -> str:
    """Cắt ngắn văn bản mà không cắt ngang giữa cặp công thức `$...$` hoặc `$$...$$`."""
    if limit <= 0:
        return ""
    if len(text) <= limit:
        return text

    spans: list[tuple[int, int]] = []
    open_delim: str | None = None
    open_start = -1
    i = 0
    n = len(text)
    while i < n:
        if open_delim is None:
            if text.startswith("```", i):
                end_fence = text.find("```", i + 3)
                if end_fence != -1:
                    i = end_fence + 3
                    continue
            if text[i] == "`":
                end_bt = text.find("`", i + 1)
                if end_bt != -1 and "\n" not in text[i + 1 : end_bt]:
                    i = end_bt + 1
                    continue
        if text[i] == "$" and _is_unescaped_dollar(text, i):
            if open_delim is None:
                if i + 1 < n and text[i + 1] == "$":
                    open_delim = "$$"
                    open_start = i
                    i += 2
                else:
                    open_delim = "$"
                    open_start = i
                    i += 1
            elif open_delim == "$":
                spans.append((open_start, i + 1))
                open_delim = None
                open_start = -1
                i += 1
            else:
                if i + 1 < n and text[i + 1] == "$":
                    spans.append((open_start, i + 2))
                    open_delim = None
                    open_start = -1
                    i += 2
                else:
                    i += 1
        else:
            i += 1

    unclosed_start = open_start if open_delim is not None else None
    max_extend = max(60, limit // 2)

    for span_start, span_end in spans:
        if span_start < limit < span_end:
            if span_end - limit <= max_extend:
                return text[:span_end]
            return text[:span_start].rstrip()

    if unclosed_start is not None and unclosed_start < limit:
        return text[:unclosed_start].rstrip()

    return text[:limit]


def _rich_doc_plain_text(node: Any, depth: int = 0) -> str:
    """Trích xuất văn bản thuần từ cây TipTap richDoc (khớp semantics documentPlain)."""
    if not isinstance(node, dict) or depth > 64:
        return ""
    kind = node.get("type")
    if kind == "text":
        text = node.get("text")
        return text if isinstance(text, str) else ""
    if kind == "mathInline":
        attrs = node.get("attrs")
        if isinstance(attrs, dict):
            latex = str(attrs.get("latex") or "")
            if latex.strip():
                return f"$${latex}$$" if attrs.get("display") else f"${latex}$"
        return ""
    if kind == "hardBreak":
        return "\n"
    if kind in ("image", "horizontalRule"):
        return ""
    children = node.get("content")
    if not isinstance(children, list):
        return ""
    parts = [_rich_doc_plain_text(child, depth + 1) for child in children]
    if kind == "codeBlock":
        return "".join(parts)
    if kind == "tableRow":
        return " | ".join(parts)
    if kind in (
        "doc",
        "blockquote",
        "listItem",
        "bulletList",
        "orderedList",
        "table",
        "tableCell",
        "tableHeader",
    ):
        return "\n".join(parts)
    return "".join(parts)


def _question_display_stem(question: Mapping[str, Any]) -> str:
    raw_stem = question.get("stem")
    if isinstance(raw_stem, str) and raw_stem.strip():
        return raw_stem
    rich_doc = question.get("richDoc")
    if isinstance(rich_doc, dict):
        plain = _rich_doc_plain_text(rich_doc).strip()
        if plain:
            return plain
    return str(raw_stem or "")


def _norm_student_identity(value: Any) -> str:
    if value is None:
        return ""
    return " ".join(unicodedata.normalize("NFC", str(value)).split()).casefold()


def _validate_qr_base_url(raw_base: str | None) -> str | None:
    if not raw_base or not isinstance(raw_base, str):
        return None
    candidate = raw_base.strip()
    if not candidate or any(ch.isspace() or ch in "<>\"'\\" for ch in candidate):
        return None
    if "?" in candidate or "#" in candidate:
        return None
    try:
        parsed = urlsplit(candidate)
    except ValueError:
        return None
    scheme = parsed.scheme.lower()
    if scheme not in {"http", "https"}:
        return None
    if not parsed.hostname:
        return None
    if parsed.username is not None or parsed.password is not None:
        return None
    if parsed.query or parsed.fragment:
        return None
    if parsed.path not in ("", "/"):
        return None
    try:
        port = parsed.port
    except ValueError:
        return None
    host = parsed.hostname
    if ":" in host and not host.startswith("["):
        host = f"[{host}]"
    netloc = f"{host}:{port}" if port is not None else host
    return f"{scheme}://{netloc}"


def _truncate_event_detail_json(detail: Any, max_len: int = 2000) -> str:
    payload = detail if isinstance(detail, dict) else {}
    try:
        encoded = json.dumps(payload, ensure_ascii=False, allow_nan=False)
    except (TypeError, ValueError):
        raise HTTPException(422, "Chi tiết sự kiện không hợp lệ.") from None
    if len(encoded) <= max_len:
        return encoded
    trimmed: dict[str, Any] = {}
    for key, val in payload.items():
        s_key = str(key)[:80]
        if isinstance(val, str):
            trimmed[s_key] = val[:200]
        elif isinstance(val, (int, float, bool)) or val is None:
            trimmed[s_key] = val
        else:
            trimmed[s_key] = str(val)[:200]
        candidate = json.dumps(
            {**trimmed, "_truncated": True, "_originalLength": len(encoded)},
            ensure_ascii=False,
            allow_nan=False,
        )
        if len(candidate) > max_len:
            trimmed.pop(s_key, None)
            break
    summary = json.dumps(
        {**trimmed, "_truncated": True, "_originalLength": len(encoded)},
        ensure_ascii=False,
        allow_nan=False,
    )
    if len(summary) <= max_len:
        return summary
    return json.dumps({"_truncated": True, "_originalLength": len(encoded)})


def _room_body_limit_bytes(method: str, path: str) -> int | None:
    if method in {"GET", "HEAD", "OPTIONS"}:
        return None
    if path != "/api/rooms" and not path.startswith("/api/rooms/"):
        return None
    if (
        path.endswith("/join")
        or path.endswith("/events")
        or path.endswith("/ack")
        or path.endswith("/lock")
        or "/grades/" in path
        or path.endswith("/adjustment")
    ):
        return _SMALL_ROOM_BODY_LIMIT
    if (
        path.endswith("/answers")
        or path.endswith("/submit")
        or path.endswith("/regrade")
        or path == "/api/rooms"
        or re.fullmatch(r"/api/rooms/[^/]+", path) is not None
    ):
        return _LARGE_ROOM_BODY_LIMIT
    return _SMALL_ROOM_BODY_LIMIT


async def _enforce_room_body_limit(request: Request, max_bytes: int) -> Response | None:
    raw_len = request.headers.get("content-length")
    if raw_len is not None:
        stripped = raw_len.strip()
        if not stripped.isdigit() or int(stripped) > max_bytes:
            return JSONResponse(
                {
                    "error": "Nội dung gửi lên vượt giới hạn cho phép.",
                    "code": "payload_too_large",
                },
                status_code=413,
            )
    cached = getattr(request, "_body", None)
    if cached is not None:
        if len(cached) > max_bytes:
            return JSONResponse(
                {
                    "error": "Nội dung gửi lên vượt giới hạn cho phép.",
                    "code": "payload_too_large",
                },
                status_code=413,
            )
        return None
    total = 0
    chunks: list[bytes] = []
    try:
        async for chunk in request.stream():
            total += len(chunk)
            if total > max_bytes:
                return JSONResponse(
                    {
                        "error": "Nội dung gửi lên vượt giới hạn cho phép.",
                        "code": "payload_too_large",
                    },
                    status_code=413,
                )
            chunks.append(chunk)
    except ClientDisconnect:
        return Response(status_code=499)
    request._body = b"".join(chunks)
    return None


def _validate_room_exam_ready(snap: dict[str, Any]) -> dict[str, Any]:
    """Kiểm đề trước khi mở phòng bằng preflight và chặn câu bất đồng đáp án hiện tại."""
    try:
        report = audit_export_preflight(snap)
    except AIError as err:
        issue = {
            "code": err.code,
            "severity": "blocking",
            "questionId": None,
            "ordinal": None,
            "field": "exam",
            "message": str(err),
        }
        raise HTTPException(
            422,
            detail={
                "code": "room_preflight_failed",
                "message": f"Đề thi chưa sẵn sàng để mở phòng: {err}",
                "blockingIssues": [issue],
            },
        ) from None

    blocking_issues: list[dict[str, Any]] = list(report.get("blockingIssues") or [])
    for ordinal, q in enumerate(snap.get("questions") or [], 1):
        if not isinstance(q, dict):
            continue
        chk = q.get("check")
        if not isinstance(chk, dict):
            continue
        q_version = q.get("v")
        chk_version = chk.get("version")
        if q_version is not None and chk_version is not None and chk_version != q_version:
            continue

        raw_problems = chk.get("problems")
        problems = raw_problems if isinstance(raw_problems, list) else []
        disagree_msgs = [
            p.strip() for p in problems if isinstance(p, str) and p.strip().startswith("Bất đồng:")
        ]
        solver = chk.get("solver")
        has_disagreement = (
            chk.get("comparison") == "disagrees"
            or chk.get("status") == "disagrees"
            or (isinstance(solver, dict) and solver.get("comparison") == "disagrees")
            or bool(disagree_msgs)
        )
        if not has_disagreement:
            continue

        q_id = str(q.get("id") or f"q-{ordinal}").strip() or f"q-{ordinal}"
        msg = (
            f"Câu {ordinal}: {disagree_msgs[0]}"
            if disagree_msgs
            else f"Câu {ordinal}: đáp án lưu đang bất đồng với kết quả kiểm tra độc lập."
        )
        blocking_issues.append(
            {
                "code": "answer_disagreement",
                "severity": "blocking",
                "questionId": q_id,
                "ordinal": ordinal,
                "field": "answer",
                "message": msg,
            }
        )

    report["blockingIssues"] = blocking_issues
    if blocking_issues:
        first_msg = str(blocking_issues[0].get("message") or "").strip()
        summary_msg = (
            f"Đề thi chưa sẵn sàng để mở phòng ({len(blocking_issues)} lỗi chặn): {first_msg}"
            if first_msg
            else "Đề thi chưa sẵn sàng để mở phòng; hãy kiểm tra lại câu hỏi và đáp án."
        )
        raise HTTPException(
            422,
            detail={
                "code": "room_preflight_failed",
                "message": summary_msg,
                "blockingIssues": blocking_issues[:10],
            },
        )
    return report


def _public_room_metadata(row: tuple[Any, ...]) -> dict[str, Any]:
    (
        _room_id,
        _owner_id,
        _exam_id,
        _exam_revision,
        room_code,
        pin_hash,
        _pin_salt,
        mode,
        title,
        class_label,
        status,
        _allow_lan,
        duration_minutes,
        opens_at,
        deadline_at,
        max_attempts,
        _shuffle_questions,
        _shuffle_options,
        _variant_config_json,
        result_policy,
        release_results_after_close,
        require_fullscreen,
        max_tab_switches,
        teacher_snapshot_json,
        total_points_p100,
        _created_at,
        _updated_at,
    ) = row
    snap = json.loads(teacher_snapshot_json)
    return {
        "roomCode": room_code,
        "requiresPin": bool(pin_hash),
        "mode": mode,
        "title": title,
        "classLabel": class_label,
        "subject": str(snap.get("subject") or ""),
        "grade": str(snap.get("grade") or ""),
        "questionCount": len(snap.get("questions") or []),
        "status": status,
        "durationMinutes": duration_minutes,
        "opensAt": opens_at,
        "deadlineAt": deadline_at,
        "maxAttempts": max_attempts,
        "resultPolicy": result_policy,
        "releaseResultsAfterClose": bool(release_results_after_close),
        "requireFullscreen": bool(require_fullscreen),
        "maxTabSwitches": max_tab_switches,
        "totalPointsP100": total_points_p100,
        "choiceGroups": _extract_choice_groups(snap),
    }


def _attempt_summary_dict(row: tuple[Any, ...], total_points_p100: int) -> dict[str, Any]:
    (
        attempt_id,
        room_id,
        student_name,
        student_code,
        student_class,
        attempt_no,
        variant_offset,
        variant_code,
        status,
        started_at,
        expires_at,
        submitted_at,
        auto_score_p100,
        manual_score_p100,
        total_score_p100,
        grading_status,
        tab_switch_count,
        fullscreen_exit_count,
        last_heartbeat_at,
    ) = row[:19]
    score_adjustment_p100 = int(row[19]) if len(row) > 19 and row[19] is not None else 0
    adjustment_note = str(row[20] or "") if len(row) > 20 else ""
    return {
        "id": attempt_id,
        "roomId": room_id,
        "studentName": student_name,
        "studentCode": student_code,
        "studentClass": student_class,
        "attemptNo": attempt_no,
        "variantOffset": variant_offset,
        "variantCode": variant_code,
        "status": status,
        "startedAt": started_at,
        "expiresAt": expires_at,
        "submittedAt": submitted_at,
        "autoScoreP100": auto_score_p100,
        "manualScoreP100": manual_score_p100,
        "scoreAdjustmentP100": score_adjustment_p100,
        "adjustmentNote": adjustment_note,
        "totalScoreP100": total_score_p100,
        "totalPointsP100": total_points_p100,
        "gradingStatus": grading_status,
        "isProvisionalScore": grading_status == "needs_manual",
        "tabSwitchCount": tab_switch_count,
        "fullscreenExitCount": fullscreen_exit_count,
        "lastHeartbeatAt": last_heartbeat_at,
    }


_ATTEMPT_PUBLIC_COLS = (
    "id, room_id, token_hash, student_name, student_code, student_class, "
    "attempt_no, variant_offset, variant_code, delivery_map_json, status, "
    "started_at, expires_at, submitted_at, auto_score_p100, manual_score_p100, "
    "total_score_p100, grading_status, tab_switch_count, fullscreen_exit_count, "
    "last_heartbeat_at, score_adjustment_p100, adjustment_note"
)


def install_exam_rooms(app: FastAPI, *_args, **_kwargs) -> None:
    """Tương thích entrypoint cũ; không tạo bảng hay đăng ký nghiệp vụ phòng thi."""

    @app.middleware("http")
    async def retired_rooms(request: Request, call_next):
        response = retired_room_response(request.url.path)
        return response if response is not None else await call_next(request)
