"""Kiểm thử Wave 11 cứng hóa toàn diện module phòng thi trực tuyến exam_rooms.py."""

from __future__ import annotations

import sqlite3
from contextlib import contextmanager
from copy import deepcopy
from fractions import Fraction
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI, HTTPException, Request
from fastapi.testclient import TestClient

import mach_backend.exam_rooms as exam_rooms_mod
from mach_backend.ai_contract import AIError
from mach_backend.exam_rooms import (
    _build_student_delivery,
    _clean_choice_group,
    _extract_short_key,
    _normalize_qtype,
    _parse_short_decimal,
    _question_display_stem,
    _question_points_p100,
    _safe_math_truncate,
    _scrub_student_exam,
    _short_matches,
    _snapshot_exam_for_room,
    _to_p100,
    grade_question_response,
    install_exam_rooms,
)


def _teacher_headers(owner: str = "teacher-a") -> dict[str, str]:
    return {"X-Test-Owner": owner}


def _student_headers(token: str) -> dict[str, str]:
    return {"X-Attempt-Token": token}


def _create_room(
    client: TestClient, payload: dict[str, Any], owner: str = "teacher-a"
) -> dict[str, Any]:
    res = client.post("/api/rooms", headers=_teacher_headers(owner), json=payload)
    assert res.status_code == 201, res.text
    return res.json()


def _mcq(
    qid: str,
    stem: str,
    *,
    points: float = 1.0,
    answer: int = 0,
    options: list[str] | None = None,
    **extra: Any,
) -> dict[str, Any]:
    return {
        "id": qid,
        "type": "mcq",
        "points": points,
        "stem": stem,
        "options": options or ["Phương án A", "Phương án B", "Phương án C", "Phương án D"],
        "answer": answer,
        "answerKnown": True,
        **extra,
    }


def _essay(qid: str, stem: str, *, points: float = 3.0, **extra: Any) -> dict[str, Any]:
    return {
        "id": qid,
        "type": "essay",
        "points": points,
        "stem": stem,
        "rubric": [{"text": "Lập luận và kết quả đúng", "points": points}],
        **extra,
    }


def _build_harness(
    tmp_path: Path,
    *,
    exams_by_owner: dict[str, dict[str, dict[str, Any]]] | None = None,
    file_store: dict[str, tuple[bytes, str]] | None = None,
    readonly: bool = False,
    db_path_override: Path | None = None,
    with_app_ref: bool = False,
) -> dict[str, Any]:
    db_path = db_path_override or (tmp_path / "rooms_w11.sqlite3")
    clock_state = {"now": 1_740_000_000.0}
    exams = exams_by_owner or {"teacher-a": {}}
    files = file_store or {}

    @contextmanager
    def connect():
        if readonly:
            uri = f"{db_path.as_uri()}?mode=ro"
            conn = sqlite3.connect(uri, uri=True, timeout=5)
        else:
            conn = sqlite3.connect(db_path, timeout=5)
        try:
            yield conn
            if not readonly:
                conn.commit()
        except Exception:
            if not readonly:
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
    out: dict[str, Any] = {
        "client": TestClient(app),
        "clock": clock_state,
        "db_path": db_path,
        "exams": exams,
    }
    if with_app_ref:
        out["app"] = app
    return out


def _matrix_inferred_exam() -> dict[str, Any]:
    return {
        "id": "exam-mat-infer",
        "revision": 2,
        "title": "Đề suy nhánh từ ma trận",
        "subject": "Tin học",
        "grade": "12",
        "minutes": 45,
        "matrix": [
            {
                "topic": "Chủ đề Chung",
                "type": "mcq",
                "choiceGroup": "PHẦN CHUNG",
                "targets": [1, 0, 0, 0],
            },
            {
                "topic": "Khoa học máy tính",
                "type": "mcq",
                "choiceGroup": "Nhánh A",
                "targets": [1, 0, 0, 0],
            },
            {
                "topic": "Tin học ứng dụng",
                "type": "mcq",
                "choiceGroup": "Nhánh B",
                "targets": [1, 0, 0, 0],
            },
            {
                "topic": "Tin học ứng dụng",
                "type": "essay",
                "choiceGroup": "Nhánh B",
                "targets": [1, 0, 0, 0],
            },
        ],
        "questions": [
            _mcq(
                "q1",
                "Câu phần chung",
                points=4.0,
                answer=0,
                topic="Chủ đề Chung",
                level=0,
                choiceGroup="PHẦN CHUNG",
            ),
            _mcq("q2", "Câu nhánh A", points=6.0, answer=1, topic="Khoa học máy tính", level=0),
            _mcq("q3", "Câu nhánh B1", points=3.0, answer=0, topic="Tin học ứng dụng", level=0),
            _essay("q4", "Câu tự luận nhánh B2", points=3.0, topic="Tin học ứng dụng", level=0),
        ],
    }


def test_w11_clean_choice_group_nfc_whitespace_and_common_labels() -> None:
    assert _clean_choice_group("PHẦN CHUNG") == ""
    assert _clean_choice_group("Pha\u0302\u0300n   chung") == ""
    assert _clean_choice_group("  nội   dung\tchung ") == ""
    assert _clean_choice_group("Bắt buộc") == ""
    assert _clean_choice_group("Common") == ""
    nfd_track = "Nha\u0301nh   Khoa  ho\u0323c"
    assert _clean_choice_group(nfd_track) == "Nhánh Khoa học"


def test_w11_matrix_inferred_choice_group_before_scrub_and_casefold_total() -> None:
    exam = _matrix_inferred_exam()
    snap, total_p100 = _snapshot_exam_for_room(exam)
    assert total_p100 == 1000
    assert "choiceGroup" not in snap["questions"][0]
    assert snap["questions"][1]["choiceGroup"] == "Nhánh A"
    assert snap["questions"][2]["choiceGroup"] == "Nhánh B"

    delivery, _, _ = _build_student_delivery(
        snap,
        variant_offset=0,
        shuffle_questions=False,
        shuffle_options=False,
        variant_config={},
    )
    _scrub_student_exam(delivery)
    assert "matrix" not in delivery
    assert "choiceGroup" not in delivery["questions"][0]
    assert delivery["questions"][1]["choiceGroup"] == "Nhánh A"
    assert delivery["questions"][2]["choiceGroup"] == "Nhánh B"


def test_w11_short_answer_known_false_ignored() -> None:
    q = {
        "id": "qs-unk",
        "type": "short",
        "answerText": "42",
        "answer": 42,
        "answerKnown": False,
    }
    assert _extract_short_key(q) is None
    assert grade_question_response(q, "42", 100) == (1, 0)


def test_w11_short_parse_dfrac_tfrac_frac_and_comma_brace() -> None:
    assert _parse_short_decimal("1{,}5") == Fraction(3, 2)
    assert _parse_short_decimal(r"\dfrac{3}{2}") == Fraction(3, 2)
    assert _parse_short_decimal(r"\tfrac{-5}{4}") == Fraction(-5, 4)
    assert _parse_short_decimal(r"\(\frac{1}{2}\)") == Fraction(1, 2)
    assert _short_matches("1,5", r"\dfrac{3}{2}") is True
    assert _short_matches("-1.25", r"\tfrac{-5}{4}") is True
    assert _short_matches("0,5", r"\frac{1}{2}") is True
    assert _short_matches("0,5", "1/3") is False
    assert _short_matches("1,5", "1{,}5") is True


def test_w11_saved_answer_ai_error_handled_safely(monkeypatch: pytest.MonkeyPatch) -> None:
    def _boom(_q: Any) -> Any:
        raise AIError("no_answer", "Thiếu dữ liệu AI")

    monkeypatch.setattr(exam_rooms_mod, "saved_answer", _boom)
    q = {"id": "q-ai-err", "type": "short"}
    assert _extract_short_key(q) is None
    assert grade_question_response(q, "10", 100) == (1, 0)


def test_w11_decimal_round_half_up_points_and_points_q4() -> None:
    assert _to_p100("1.005") == 101
    assert _to_p100(0.255) == 26
    assert _to_p100("1\u002c25") == 125
    assert _to_p100(float("nan")) is None
    assert _to_p100(float("inf")) is None
    assert _question_points_p100({"pointsQ4": 5}) == 125
    assert _question_points_p100({"points": None, "pointsQ4": 3}) == 75
    assert _question_points_p100({"points": float("nan"), "pointsQ4": 2}) == 50
    assert _question_points_p100({"points": 0.5, "pointsQ4": None}) == 50


def test_w11_scrub_student_exam_populates_points_from_points_q4() -> None:
    exam_data = {
        "id": "ex-q4",
        "questions": [_mcq("q1", "Hỏi", points=1.0, pointsQ4=3)],
    }
    del exam_data["questions"][0]["points"]
    _scrub_student_exam(exam_data)
    assert exam_data["questions"][0]["points"] == 0.75


def test_w11_normalize_qtype_wave9_aliases() -> None:
    aliases = {
        "Trắc nghiệm": "mcq",
        "multiple-choice": "mcq",
        "TN": "mcq",
        "single_choice": "mcq",
        "Đúng / Sai": "truefalse",
        "ĐS": "truefalse",
        "true_false": "truefalse",
        "Trả lời ngắn": "short",
        "TLN": "short",
        "numeric": "short",
        "fill": "short",
        "Tự luận": "essay",
        "TL": "essay",
        "open": "essay",
    }
    for raw, expected in aliases.items():
        assert _normalize_qtype(raw) == expected


def test_w11_safe_math_truncate_skips_code_backticks_and_fences() -> None:
    text = "Biến `$PATH` và ```$ignored\n``` có $x^2 + y^2 = z^2$ rất tốt " + ("abc " * 20)
    out = _safe_math_truncate(text, 48)
    assert "$x^2 + y^2 = z^2$" in out

    code_only = "Mã `$PATH` kèm đoạn mô tả dài phía sau rất chi tiết"
    assert _safe_math_truncate(code_only, 25) == code_only[:25]


def test_w11_question_display_stem_fallback_from_rich_doc() -> None:
    q = {
        "id": "q-rich-only",
        "type": "mcq",
        "stem": "",
        "richDoc": {
            "type": "doc",
            "content": [
                {
                    "type": "paragraph",
                    "content": [
                        {"type": "text", "text": "Tính tích phân "},
                        {"type": "mathInline", "attrs": {"latex": r"\int_0^1 x\,dx"}},
                    ],
                }
            ],
        },
    }
    stem = _question_display_stem(q)
    assert "Tính tích phân" in stem
    assert r"\int_0^1 x\,dx" in stem


def test_w11_scrub_removes_all_ten_new_teacher_secret_fields() -> None:
    leaked_keys = (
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
    )
    exam_dirty: dict[str, Any] = {
        "id": "exam-dirty",
        "title": "Đề chứa khóa ẩn",
        "questions": [_mcq("q-dirty-1", "Câu 1", **{k: f"secret-{k}" for k in leaked_keys})],
        **{k: f"root-secret-{k}" for k in leaked_keys},
    }
    _scrub_student_exam(exam_dirty)
    for k in leaked_keys:
        assert k not in exam_dirty, f"Rò khóa cấp đề: {k}"
        assert k not in exam_dirty["questions"][0], f"Rò khóa cấp câu: {k}"


def test_w11_scrub_removes_track_alias_when_common() -> None:
    exam_data = {
        "id": "ex-track",
        "questions": [
            _mcq("q1", "Chung", track="PHẦN CHUNG"),
            _mcq("q2", "Riêng", track="  Nhánh Tin "),
        ],
    }
    _scrub_student_exam(exam_data)
    assert "track" not in exam_data["questions"][0]
    assert "choiceGroup" not in exam_data["questions"][0]
    assert exam_data["questions"][1]["choiceGroup"] == "Nhánh Tin"


def test_w11_short_negative_unicode_minus_and_zero_formats() -> None:
    q = {"id": "qs-neg", "type": "short", "answerText": "-5"}
    assert _short_matches("−5", q["answerText"]) is True
    assert _short_matches(" -5,0 ", q["answerText"]) is True
    assert _short_matches("-0", "0") is True
    assert _short_matches("0,00", "0") is True
