"""Kiểm thử Wave 11 cứng hóa toàn diện module phòng thi trực tuyến exam_rooms.py."""

from __future__ import annotations

import asyncio
import base64
import json
import sqlite3
import xml.etree.ElementTree as ET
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
    MAX_EVENTS_PER_ATTEMPT,
    _build_student_delivery,
    _clean_choice_group,
    _extract_choice_groups,
    _extract_short_key,
    _normalize_qtype,
    _parse_short_decimal,
    _question_display_stem,
    _question_points_p100,
    _resolve_exam_choice_groups,
    _safe_math_truncate,
    _scrub_student_exam,
    _short_matches,
    _snapshot_exam_for_room,
    _to_p100,
    _truncate_event_detail_json,
    _validate_qr_base_url,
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


def test_w11_two_track_casefold_dedup_total_p100(tmp_path: Path) -> None:
    exam = {
        "id": "exam-casefold-track",
        "revision": 1,
        "title": "Đề 2 nhánh tổng 10đ",
        "subject": "Tin học",
        "grade": "12",
        "minutes": 45,
        "questions": [
            _mcq("c1", "Chung", points=6.0, choiceGroup="Nội dung chung"),
            _mcq("a1", "Nhánh A1", points=2.0, choiceGroup="Nha\u0301nh  A"),
            _mcq("a2", "Nhánh A2", points=2.0, choiceGroup="nhánh a"),
            _mcq("b1", "Nhánh B1", points=4.0, choiceGroup="Nhánh B"),
        ],
    }
    resolved = _resolve_exam_choice_groups(exam["questions"])
    assert resolved == ["", "Nhánh A", "Nhánh A", "Nhánh B"]
    assert _extract_choice_groups(exam) == ["Nhánh A", "Nhánh B"]

    h = _build_harness(tmp_path, exams_by_owner={"teacher-a": {exam["id"]: exam}})
    room = _create_room(h["client"], {"examId": exam["id"], "title": "Phòng 2 nhánh"})
    assert room["totalPointsP100"] == 1000


def test_w11_analytics_denominator_excludes_unchosen_track_unanswered(tmp_path: Path) -> None:
    exam = _matrix_inferred_exam()
    h = _build_harness(tmp_path, exams_by_owner={"teacher-a": {exam["id"]: exam}})
    client = h["client"]
    room = _create_room(
        client,
        {"examId": exam["id"], "shuffleQuestions": False, "shuffleOptions": False},
    )
    code = room["roomCode"]

    j1 = client.post(
        f"/api/rooms/public/{code}/join",
        json={"studentName": "HS Mot", "studentCode": "HS1"},
    ).json()
    client.post(
        f"/api/rooms/public/attempts/{j1['attemptId']}/submit",
        headers=_student_headers(j1["attemptToken"]),
        json={"answers": {"q1": 0, "q2": 1}},
    )

    j2 = client.post(
        f"/api/rooms/public/{code}/join",
        json={"studentName": "HS Hai", "studentCode": "HS2"},
    ).json()
    client.post(
        f"/api/rooms/public/attempts/{j2['attemptId']}/submit",
        headers=_student_headers(j2["attemptToken"]),
        json={"answers": {"q1": 1, "q3": 0}},
    )

    an = client.get(f"/api/rooms/{room['id']}/analytics", headers=_teacher_headers()).json()
    q_stats = {q["questionId"]: q for q in an["questionStats"]}
    assert q_stats["q1"]["attemptCount"] == 2
    assert q_stats["q1"]["correctCount"] == 1
    assert q_stats["q1"]["correctRate"] == 50.0
    assert q_stats["q2"]["attemptCount"] == 1
    assert q_stats["q2"]["correctCount"] == 1
    assert q_stats["q2"]["correctRate"] == 100.0
    assert q_stats["q3"]["attemptCount"] == 1
    assert q_stats["q3"]["correctCount"] == 1
    assert q_stats["q3"]["correctRate"] == 100.0


def test_w11_attempt_result_in_chosen_track_and_out_of_track_essay(tmp_path: Path) -> None:
    exam = _matrix_inferred_exam()
    h = _build_harness(tmp_path, exams_by_owner={"teacher-a": {exam["id"]: exam}})
    client = h["client"]
    room = _create_room(
        client,
        {
            "examId": exam["id"],
            "resultPolicy": "full_explanation",
            "shuffleQuestions": False,
            "shuffleOptions": False,
        },
    )
    j1 = client.post(
        f"/api/rooms/public/{room['roomCode']}/join",
        json={"studentName": "An Binh", "studentCode": "01"},
    ).json()
    sub = client.post(
        f"/api/rooms/public/attempts/{j1['attemptId']}/submit",
        headers=_student_headers(j1["attemptToken"]),
        json={"answers": {"q1": 0, "q2": 1}},
    ).json()
    assert sub["gradingStatus"] == "auto_graded"

    res = client.get(
        f"/api/rooms/public/attempts/{j1['attemptId']}/result",
        headers=_student_headers(j1["attemptToken"]),
    ).json()
    assert res["ungradedEssayCount"] == 0
    by_id = {q["questionId"]: q for q in res["questions"]}
    assert by_id["q1"]["inChosenTrack"] is True
    assert by_id["q2"]["inChosenTrack"] is True
    assert by_id["q3"]["inChosenTrack"] is False
    assert by_id["q4"]["inChosenTrack"] is False


def test_w11_short_confirmed_zero_vs_unconfirmed_legacy_zero(tmp_path: Path) -> None:
    legacy_zero = {"id": "qs-leg", "type": "short", "answer": 0}
    assert _extract_short_key(legacy_zero) is None
    assert grade_question_response(legacy_zero, "0", 100) == (1, 0)

    confirmed_zero = {"id": "qs-conf", "type": "short", "answer": 0, "answerKnown": True}
    assert _extract_short_key(confirmed_zero) == "0"
    assert grade_question_response(confirmed_zero, "0", 100) == (1, 100)

    text_zero = {"id": "qs-txt", "type": "short", "answerText": "0"}
    assert _extract_short_key(text_zero) == "0"
    assert grade_question_response(text_zero, "0.0", 100) == (1, 100)

    exam_draft = {
        "id": "exam-short-draft",
        "title": "Short Legacy Draft",
        "subject": "Toán",
        "grade": "12",
        "minutes": 30,
        "questions": [
            {
                "id": "q-leg",
                "type": "short",
                "points": 1.0,
                "stem": "Câu 0 chưa xác nhận",
                "answer": 0,
            },
            {
                "id": "q-ok0",
                "type": "short",
                "points": 1.0,
                "stem": "Câu 0 xác nhận",
                "answer": 0,
                "answerKnown": True,
            },
        ],
    }
    exam_open = {
        "id": "exam-short-ok0",
        "title": "Short Confirmed 0",
        "subject": "Toán",
        "grade": "12",
        "minutes": 30,
        "questions": [deepcopy(exam_draft["questions"][1])],
    }
    h = _build_harness(
        tmp_path,
        exams_by_owner={"teacher-a": {"exam-short-draft": exam_draft, "exam-short-ok0": exam_open}},
    )
    client = h["client"]
    room_draft = _create_room(client, {"examId": "exam-short-draft", "status": "draft"})
    detail = client.get(f"/api/rooms/{room_draft['id']}", headers=_teacher_headers()).json()
    keys_by_id = {k["questionId"]: k for k in detail["answerKeys"]}
    assert keys_by_id["q-leg"]["answerText"] == ""
    assert keys_by_id["q-ok0"]["answerText"] == "0"

    room_ok = _create_room(client, {"examId": "exam-short-ok0", "resultPolicy": "full_explanation"})
    j = client.post(
        f"/api/rooms/public/{room_ok['roomCode']}/join",
        json={"studentName": "HS Zero"},
    ).json()
    client.post(
        f"/api/rooms/public/attempts/{j['attemptId']}/submit",
        headers=_student_headers(j["attemptToken"]),
        json={"answers": {"q-ok0": "0"}},
    )
    res = client.get(
        f"/api/rooms/public/attempts/{j['attemptId']}/result",
        headers=_student_headers(j["attemptToken"]),
    ).json()
    assert res["questions"][0]["correctAnswer"] == "0"
    assert res["questions"][0]["earnedPointsP100"] == 100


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


def test_w11_short_blocks_nan_and_inf_everywhere(tmp_path: Path) -> None:
    for bad in ("NaN", "nan", "Infinity", "-inf", "inf", float("nan"), float("inf")):
        assert _parse_short_decimal(str(bad)) is None
        assert _extract_short_key({"type": "short", "answerText": bad}) is None
        assert _short_matches(bad, bad) is False

    exam = {
        "id": "exam-nan",
        "title": "NaN Check",
        "subject": "Toán",
        "grade": "12",
        "minutes": 20,
        "questions": [
            {
                "id": "q-s1",
                "type": "short",
                "points": 1.0,
                "stem": "Nhập số",
                "answerText": "2",
                "answerKnown": True,
            }
        ],
    }
    h = _build_harness(tmp_path, exams_by_owner={"teacher-a": {exam["id"]: exam}})
    client = h["client"]
    room = _create_room(client, {"examId": exam["id"]})
    j = client.post(
        f"/api/rooms/public/{room['roomCode']}/join", json={"studentName": "Test NaN"}
    ).json()

    r_ans = client.put(
        f"/api/rooms/public/attempts/{j['attemptId']}/answers",
        headers=_student_headers(j["attemptToken"]),
        json={"answers": {"q-s1": "Infinity"}},
    )
    assert r_ans.status_code == 422

    r_nan = client.put(
        f"/api/rooms/public/attempts/{j['attemptId']}/answers",
        headers=_student_headers(j["attemptToken"]),
        json={"answers": {"q-s1": "NaN"}},
    )
    assert r_nan.status_code == 422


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


def test_w11_attempt_result_returns_rich_option_docs_by_opt_order_and_explanation_doc(
    tmp_path: Path,
) -> None:
    exam = {
        "id": "exam-docs",
        "title": "Rich Docs Result",
        "subject": "Toán",
        "grade": "12",
        "minutes": 30,
        "questions": [
            _mcq(
                "q-doc-1",
                "Chọn phương án đúng",
                points=2.0,
                options=["Phương án 0", "Phương án 1", "Phương án 2", "Phương án 3"],
                answer=1,
                richDoc={
                    "type": "doc",
                    "content": [
                        {"type": "paragraph", "content": [{"type": "text", "text": "Stem Doc"}]}
                    ],
                },
                optionDocs=[
                    {
                        "type": "doc",
                        "content": [
                            {
                                "type": "paragraph",
                                "content": [{"type": "text", "text": f"Doc-{idx}"}],
                            }
                        ],
                    }
                    for idx in range(4)
                ],
                explanation="Giải thích chi tiết",
                explanationDoc={
                    "type": "doc",
                    "content": [
                        {"type": "paragraph", "content": [{"type": "text", "text": "Exp-Doc"}]}
                    ],
                },
            )
        ],
    }
    h = _build_harness(tmp_path, exams_by_owner={"teacher-a": {exam["id"]: exam}})
    client = h["client"]

    room_full = _create_room(
        client,
        {
            "examId": exam["id"],
            "resultPolicy": "full_explanation",
            "shuffleOptions": True,
            "shuffleQuestions": False,
        },
    )
    j = client.post(
        f"/api/rooms/public/{room_full['roomCode']}/join",
        json={"studentName": "Docs HS"},
    ).json()
    q_deliv = j["exam"]["questions"][0]
    client.post(
        f"/api/rooms/public/attempts/{j['attemptId']}/submit",
        headers=_student_headers(j["attemptToken"]),
        json={"answers": {"q-doc-1": 0}},
    )
    res = client.get(
        f"/api/rooms/public/attempts/{j['attemptId']}/result",
        headers=_student_headers(j["attemptToken"]),
    ).json()
    rq = res["questions"][0]
    assert rq["richDoc"]["content"][0]["content"][0]["text"] == "Stem Doc"
    assert rq["explanationDoc"]["content"][0]["content"][0]["text"] == "Exp-Doc"
    expected_doc_texts = [f"Doc-{opt.split()[-1]}" for opt in q_deliv["options"]]
    actual_doc_texts = [doc["content"][0]["content"][0]["text"] for doc in rq["optionDocs"]]
    assert actual_doc_texts == expected_doc_texts

    room_no_exp = _create_room(client, {"examId": exam["id"], "resultPolicy": "score_and_answers"})
    j2 = client.post(
        f"/api/rooms/public/{room_no_exp['roomCode']}/join",
        json={"studentName": "Docs HS 2"},
    ).json()
    client.post(
        f"/api/rooms/public/attempts/{j2['attemptId']}/submit",
        headers=_student_headers(j2["attemptToken"]),
        json={"answers": {"q-doc-1": 0}},
    )
    res2 = client.get(
        f"/api/rooms/public/attempts/{j2['attemptId']}/result",
        headers=_student_headers(j2["attemptToken"]),
    ).json()
    assert "explanationDoc" not in res2["questions"][0]


def test_w11_passage_audio_dict_and_list_end_to_end(tmp_path: Path) -> None:
    wav_bytes = b"RIFF\x24\x00\x00\x00WAVEfmt "
    data_uri = f"data:audio/wav;base64,{base64.b64encode(wav_bytes).decode('ascii')}"
    exam = {
        "id": "exam-paud",
        "title": "Passage Audio Exam",
        "subject": "Tiếng Anh",
        "grade": "12",
        "minutes": 30,
        "questions": [
            _mcq(
                "q-pa1",
                "Nghe đoạn 1",
                answer=0,
                passageAudio={
                    "fileId": "pa-inline-1",
                    "filename": "part1.wav",
                    "maxPlays": 2,
                    "dataUri": data_uri,
                },
            ),
            _mcq(
                "q-pa2",
                "Nghe đoạn 2",
                answer=1,
                passageAudio=[{"fileId": "pa-store-2", "filename": "part2a.mp3", "maxPlays": 1}],
            ),
        ],
    }
    h = _build_harness(
        tmp_path,
        exams_by_owner={"teacher-a": {exam["id"]: exam}},
        file_store={"pa-store-2": (b"ID3FAKE", "audio/mpeg")},
    )
    client = h["client"]
    room = _create_room(client, {"examId": exam["id"]})
    j = client.post(
        f"/api/rooms/public/{room['roomCode']}/join",
        json={"studentName": "Listener"},
    ).json()

    qs = {q["id"]: q for q in j["exam"]["questions"]}
    pa1 = qs["q-pa1"]["passageAudio"]
    pa2 = qs["q-pa2"]["passageAudio"][0]
    assert "dataUri" not in pa1
    assert pa1["playsRemaining"] == 2
    assert pa2["playsRemaining"] == 1

    aud_file = client.get(
        pa1["url"],
        params={"lease": "true"},
        headers=_student_headers(j["attemptToken"]),
    )
    assert aud_file.status_code == 200
    assert aud_file.content == wav_bytes
    lease_id = aud_file.headers["X-Audio-Lease-Id"]
    assert lease_id

    ack = client.post(
        f"/api/rooms/public/attempts/{j['attemptId']}/audio/pa-inline-1/ack",
        headers=_student_headers(j["attemptToken"]),
        json={"leaseId": lease_id},
    )
    assert ack.status_code == 200
    assert ack.json()["playsRemaining"] == 1

    resumed = client.get(
        f"/api/rooms/public/attempts/{j['attemptId']}",
        headers=_student_headers(j["attemptToken"]),
    ).json()
    rqs = {q["id"]: q for q in resumed["exam"]["questions"]}
    assert rqs["q-pa1"]["passageAudio"]["playsUsed"] == 1
    assert rqs["q-pa1"]["passageAudio"]["playsRemaining"] == 1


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


def test_w11_sqlite_readonly_zero_ddl_all_get_routes_and_missing_tables(tmp_path: Path) -> None:
    empty_db = tmp_path / "empty_ro.sqlite3"
    sqlite3.connect(empty_db).close()
    h_empty = _build_harness(tmp_path, readonly=True, db_path_override=empty_db)
    r_list = h_empty["client"].get("/api/rooms", headers=_teacher_headers())
    assert r_list.status_code == 200
    assert r_list.json() == {"rooms": []}
    r_det = h_empty["client"].get("/api/rooms/missing-id", headers=_teacher_headers())
    assert r_det.status_code == 404

    exam = {
        "id": "exam-ro-1",
        "title": "Readonly Room",
        "subject": "Toán",
        "grade": "12",
        "minutes": 30,
        "questions": [
            _mcq("q1", "1+1=?", points=5.0, answer=1),
            _essay("q2", "Trình bày chứng minh", points=5.0),
        ],
    }
    ro_db = tmp_path / "seeded_ro.sqlite3"
    hw = _build_harness(
        tmp_path, exams_by_owner={"teacher-a": {exam["id"]: exam}}, db_path_override=ro_db
    )
    wc = hw["client"]
    room = _create_room(wc, {"examId": exam["id"], "resultPolicy": "full_explanation"})
    j = wc.post(f"/api/rooms/public/{room['roomCode']}/join", json={"studentName": "RO HS"}).json()
    wc.post(
        f"/api/rooms/public/attempts/{j['attemptId']}/submit",
        headers=_student_headers(j["attemptToken"]),
        json={"answers": {"q1": 1, "q2": "Lời giải"}},
    )

    hr = _build_harness(
        tmp_path,
        exams_by_owner={"teacher-a": {exam["id"]: exam}},
        readonly=True,
        db_path_override=ro_db,
    )
    rc = hr["client"]
    assert rc.get("/api/rooms", headers=_teacher_headers()).status_code == 200
    assert rc.get(f"/api/rooms/{room['id']}", headers=_teacher_headers()).status_code == 200
    assert (
        rc.get(f"/api/rooms/{room['id']}/grading-queue", headers=_teacher_headers()).status_code
        == 200
    )
    assert (
        rc.get(f"/api/rooms/{room['id']}/analytics", headers=_teacher_headers()).status_code == 200
    )
    assert (
        rc.get(f"/api/rooms/{room['id']}/export.xlsx", headers=_teacher_headers()).status_code
        == 200
    )
    assert rc.get(f"/api/rooms/public/{room['roomCode']}").status_code == 200
    assert (
        rc.get(
            f"/api/rooms/public/attempts/{j['attemptId']}/result",
            headers=_student_headers(j["attemptToken"]),
        ).status_code
        == 200
    )


def test_w11_analytics_and_xlsx_auto_sync_overdue_in_progress(tmp_path: Path) -> None:
    exam = {
        "id": "exam-overdue",
        "title": "Overdue Room",
        "subject": "Toán",
        "grade": "12",
        "minutes": 10,
        "questions": [_mcq("q1", "2+2=?", points=10.0, answer=1)],
    }
    h = _build_harness(tmp_path, exams_by_owner={"teacher-a": {exam["id"]: exam}})
    client = h["client"]
    room = _create_room(
        client,
        {
            "examId": exam["id"],
            "durationMinutes": 10,
            "shuffleQuestions": False,
            "shuffleOptions": False,
        },
    )
    j = client.post(
        f"/api/rooms/public/{room['roomCode']}/join", json={"studentName": "Tre Gio"}
    ).json()
    client.put(
        f"/api/rooms/public/attempts/{j['attemptId']}/answers",
        headers=_student_headers(j["attemptToken"]),
        json={"answers": {"q1": 1}},
    )
    h["clock"]["now"] += 700.0
    an = client.get(f"/api/rooms/{room['id']}/analytics", headers=_teacher_headers()).json()
    assert an["submittedCount"] == 1
    assert an["avgScoreP100"] == 1000
    xlsx = client.get(f"/api/rooms/{room['id']}/export.xlsx", headers=_teacher_headers())
    assert xlsx.status_code == 200


def test_w11_middleware_body_size_limits_content_length_chunked_and_499(tmp_path: Path) -> None:
    exam = {
        "id": "exam-lim",
        "title": "Size Limit",
        "subject": "Toán",
        "grade": "12",
        "minutes": 20,
        "questions": [_essay("q1", "Viết bài", points=10.0)],
    }
    h = _build_harness(
        tmp_path, exams_by_owner={"teacher-a": {exam["id"]: exam}}, with_app_ref=True
    )
    client = h["client"]
    room = _create_room(client, {"examId": exam["id"]})

    big_16k = json.dumps({"studentName": "A" * 17000}).encode("utf-8")
    r_join_big = client.post(
        f"/api/rooms/public/{room['roomCode']}/join",
        content=big_16k,
        headers={"Content-Type": "application/json"},
    )
    assert r_join_big.status_code == 413

    def _chunked_over_16k():
        yield b'{"studentName":"' + (b"B" * 4096)
        for _ in range(5):
            yield b"B" * 4096
        yield b'"}'

    r_chunk = client.post(
        f"/api/rooms/public/{room['roomCode']}/join",
        content=_chunked_over_16k(),
        headers={"Content-Type": "application/json"},
    )
    assert r_chunk.status_code == 413

    j = client.post(
        f"/api/rooms/public/{room['roomCode']}/join", json={"studentName": "Valid"}
    ).json()
    huge_2mb = json.dumps({"answers": {"q1": "X" * (2 * 1024 * 1024 + 512)}}).encode("utf-8")
    r_ans_big = client.put(
        f"/api/rooms/public/attempts/{j['attemptId']}/answers",
        content=huge_2mb,
        headers={**_student_headers(j["attemptToken"]), "Content-Type": "application/json"},
    )
    assert r_ans_big.status_code == 413

    async def _run_disconnect() -> int:
        app = h["app"]
        status_holder: list[int] = []
        calls = 0

        async def receive() -> dict[str, Any]:
            nonlocal calls
            calls += 1
            if calls == 1:
                return {"type": "http.request", "body": b'{"studentName":', "more_body": True}
            return {"type": "http.disconnect"}

        async def send(msg: dict[str, Any]) -> None:
            if msg["type"] == "http.response.start":
                status_holder.append(int(msg["status"]))

        scope = {
            "type": "http",
            "asgi": {"version": "3.0"},
            "http_version": "1.1",
            "method": "POST",
            "scheme": "http",
            "path": f"/api/rooms/public/{room['roomCode']}/join",
            "raw_path": f"/api/rooms/public/{room['roomCode']}/join".encode(),
            "query_string": b"",
            "headers": [(b"content-type", b"application/json")],
            "client": ("127.0.0.1", 12345),
            "server": ("testserver", 80),
        }
        await app(scope, receive, send)
        return status_holder[0] if status_holder else 0

    assert asyncio.run(_run_disconnect()) == 499


def test_w11_record_attempt_event_valid_json_truncation_submitted_noop_and_500_cap(
    tmp_path: Path,
) -> None:
    long_detail = {"msg": "Tiếng Việt có dấu " * 300, "extra": list(range(100))}
    truncated = _truncate_event_detail_json(long_detail, 2000)
    assert len(truncated) <= 2000
    assert isinstance(json.loads(truncated), dict)

    exam = {
        "id": "exam-ev",
        "title": "Events Hardening",
        "subject": "Toán",
        "grade": "12",
        "minutes": 30,
        "questions": [_mcq("q1", "1+1=?", points=10.0, answer=1)],
    }
    h = _build_harness(tmp_path, exams_by_owner={"teacher-a": {exam["id"]: exam}})
    client = h["client"]
    room = _create_room(client, {"examId": exam["id"], "maxTabSwitches": 0})
    j = client.post(
        f"/api/rooms/public/{room['roomCode']}/join", json={"studentName": "Event HS"}
    ).json()
    att_id = j["attemptId"]

    with sqlite3.connect(h["db_path"]) as conn:
        conn.executemany(
            "INSERT INTO attempt_events (attempt_id, event_type, detail_json, created_at) "
            "VALUES (?, 'reconnect', '{}', ?)",
            [(att_id, 1_740_000_000_000 + i) for i in range(499)],
        )
        conn.commit()

    ev500 = client.post(
        f"/api/rooms/public/attempts/{att_id}/events",
        headers=_student_headers(j["attemptToken"]),
        json={"eventType": "tab_hidden", "detail": long_detail},
    )
    assert ev500.status_code == 200

    ev501 = client.post(
        f"/api/rooms/public/attempts/{att_id}/events",
        headers=_student_headers(j["attemptToken"]),
        json={"eventType": "tab_hidden", "detail": {"n": 501}},
    )
    assert ev501.status_code == 200
    assert ev501.json()["tabSwitchCount"] == 2

    with sqlite3.connect(h["db_path"]) as conn:
        rows = conn.execute(
            "SELECT detail_json FROM attempt_events WHERE attempt_id = ?", (att_id,)
        ).fetchall()
    assert len(rows) == MAX_EVENTS_PER_ATTEMPT
    assert json.loads(rows[-1][0])

    client.post(
        f"/api/rooms/public/attempts/{att_id}/submit",
        headers=_student_headers(j["attemptToken"]),
        json={"answers": {"q1": 1}},
    )
    with sqlite3.connect(h["db_path"]) as conn:
        before_cnt = conn.execute(
            "SELECT COUNT(*) FROM attempt_events WHERE attempt_id = ?", (att_id,)
        ).fetchone()[0]

    after_sub = client.post(
        f"/api/rooms/public/attempts/{att_id}/events",
        headers=_student_headers(j["attemptToken"]),
        json={"eventType": "tab_hidden", "detail": {"after": True}},
    )
    assert after_sub.status_code == 200
    assert after_sub.json()["tabSwitchCount"] == 2
    with sqlite3.connect(h["db_path"]) as conn:
        after_cnt = conn.execute(
            "SELECT COUNT(*) FROM attempt_events WHERE attempt_id = ?", (att_id,)
        ).fetchone()[0]
    assert after_cnt == before_cnt


def test_w11_join_room_max_attempts_casefold_nfc_whitespace(tmp_path: Path) -> None:
    exam = {
        "id": "exam-case",
        "title": "Max Attempts Identity",
        "subject": "Toán",
        "grade": "12",
        "minutes": 30,
        "questions": [_mcq("q1", "1+1=?", points=10.0, answer=1)],
    }
    h = _build_harness(tmp_path, exams_by_owner={"teacher-a": {exam["id"]: exam}})
    client = h["client"]
    room = _create_room(client, {"examId": exam["id"], "maxAttempts": 1})

    j1 = client.post(
        f"/api/rooms/public/{room['roomCode']}/join",
        json={"studentName": "  NGUYỄN   VĂN   AN ", "studentClass": " 12A1 "},
    )
    assert j1.status_code == 201

    j2 = client.post(
        f"/api/rooms/public/{room['roomCode']}/join",
        json={"studentName": "nguye\u0302\u0303n văn\tan", "studentClass": "12a1"},
    )
    assert j2.status_code == 403


def test_w11_submit_after_room_closed_preserves_saved_answers(tmp_path: Path) -> None:
    exam = {
        "id": "exam-close-lock",
        "title": "Close Room Lock",
        "subject": "Toán",
        "grade": "12",
        "minutes": 30,
        "questions": [_mcq("q1", "1+1=?", points=10.0, answer=1)],
    }
    h = _build_harness(tmp_path, exams_by_owner={"teacher-a": {exam["id"]: exam}})
    client = h["client"]
    room = _create_room(
        client,
        {
            "examId": exam["id"],
            "shuffleQuestions": False,
            "shuffleOptions": False,
            "resultPolicy": "score_and_answers",
        },
    )
    j = client.post(
        f"/api/rooms/public/{room['roomCode']}/join", json={"studentName": "Closed Sub"}
    ).json()
    client.put(
        f"/api/rooms/public/attempts/{j['attemptId']}/answers",
        headers=_student_headers(j["attemptToken"]),
        json={"answers": {"q1": 0}},
    )

    patch = client.patch(
        f"/api/rooms/{room['id']}",
        headers=_teacher_headers(),
        json={"status": "closed"},
    )
    assert patch.status_code == 200

    sub = client.post(
        f"/api/rooms/public/attempts/{j['attemptId']}/submit",
        headers=_student_headers(j["attemptToken"]),
        json={"answers": {"q1": 1}},
    )
    assert sub.status_code == 200
    assert sub.json()["status"] == "auto_submitted"
    res = client.get(
        f"/api/rooms/public/attempts/{j['attemptId']}/result",
        headers=_student_headers(j["attemptToken"]),
    ).json()
    assert res["totalScoreP100"] == 0


def test_w11_qr_svg_urlsplit_rejects_malicious_base_urls_and_allows_clean(
    tmp_path: Path,
) -> None:
    exam = {
        "id": "exam-qr",
        "title": "QR Test",
        "subject": "Toán",
        "grade": "12",
        "minutes": 30,
        "questions": [_mcq("q1", "1+1=?", points=10.0, answer=1)],
    }
    h = _build_harness(tmp_path, exams_by_owner={"teacher-a": {exam["id"]: exam}})
    client = h["client"]
    room = _create_room(client, {"examId": exam["id"]})

    default_svg = client.get(f"/api/rooms/{room['id']}/qr.svg", headers=_teacher_headers()).text
    bad_urls = [
        "javascript:alert(1)",
        "ftp://example.com",
        "http://user:pass@example.com",
        "https://example.com/custom-path",
        "https://example.com?evil=1",
        "https://example.com#frag",
        "//evil.com",
    ]
    for bad in bad_urls:
        assert _validate_qr_base_url(bad) is None, f"Phải từ chối baseUrl độc hại: {bad}"
        r_bad = client.get(
            f"/api/rooms/{room['id']}/qr.svg",
            params={"baseUrl": bad},
            headers=_teacher_headers(),
        )
        assert r_bad.status_code == 200
        assert r_bad.text == default_svg

    for good in ("http://localhost:8000", "https://phongthi.school.edu.vn/"):
        assert _validate_qr_base_url(good) is not None
        r_ok = client.get(
            f"/api/rooms/{room['id']}/qr.svg",
            params={"baseUrl": good},
            headers=_teacher_headers(),
        )
        assert r_ok.status_code == 200
        assert r_ok.text != default_svg
        root = ET.fromstring(r_ok.text)
        assert root.tag.endswith("svg")


def test_w11_two_track_picks_higher_scoring_track_when_both_touched(tmp_path: Path) -> None:
    exam = _matrix_inferred_exam()
    h = _build_harness(tmp_path, exams_by_owner={"teacher-a": {exam["id"]: exam}})
    client = h["client"]
    room = _create_room(
        client,
        {
            "examId": exam["id"],
            "shuffleQuestions": False,
            "shuffleOptions": False,
            "resultPolicy": "score_and_answers",
        },
    )
    j = client.post(
        f"/api/rooms/public/{room['roomCode']}/join", json={"studentName": "Both Tracks"}
    ).json()
    client.post(
        f"/api/rooms/public/attempts/{j['attemptId']}/submit",
        headers=_student_headers(j["attemptToken"]),
        json={"answers": {"q1": 0, "q2": 0, "q3": 0}},
    )
    res = client.get(
        f"/api/rooms/public/attempts/{j['attemptId']}/result",
        headers=_student_headers(j["attemptToken"]),
    ).json()
    assert res["chosenTrack"] == "Nhánh B"
    assert res["totalScoreP100"] == 700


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


def test_w11_regrade_preserves_short_key_when_answer_text_omitted(tmp_path: Path) -> None:
    exam = {
        "id": "exam-regrade-keep",
        "title": "Regrade Short Preserve",
        "subject": "Toán",
        "grade": "12",
        "minutes": 20,
        "questions": [
            {
                "id": "q-s",
                "type": "short",
                "points": 1.0,
                "stem": "Nhập 1,5",
                "answerText": "1,5",
                "answerKnown": True,
            }
        ],
    }
    h = _build_harness(tmp_path, exams_by_owner={"teacher-a": {exam["id"]: exam}})
    client = h["client"]
    room = _create_room(client, {"examId": exam["id"]})
    j = client.post(
        f"/api/rooms/public/{room['roomCode']}/join", json={"studentName": "Regrade HS"}
    ).json()
    client.post(
        f"/api/rooms/public/attempts/{j['attemptId']}/submit",
        headers=_student_headers(j["attemptToken"]),
        json={"answers": {"q-s": "1.5"}},
    )
    rg = client.post(
        f"/api/rooms/{room['id']}/regrade",
        headers=_teacher_headers(),
        json={"questions": [{"questionId": "q-s", "points": 2.0}]},
    )
    assert rg.status_code == 200
    detail = client.get(f"/api/rooms/{room['id']}", headers=_teacher_headers()).json()
    assert detail["answerKeys"][0]["answerText"] == "1,5"
    assert detail["attempts"][0]["totalScoreP100"] == 200


def test_w11_regrade_rejects_negative_points(tmp_path: Path) -> None:
    exam = {
        "id": "exam-rg-bad",
        "title": "Bad Regrade",
        "subject": "Toán",
        "grade": "12",
        "minutes": 20,
        "questions": [_mcq("q1", "1+1=?", points=1.0, answer=1)],
    }
    h = _build_harness(tmp_path, exams_by_owner={"teacher-a": {exam["id"]: exam}})
    client = h["client"]
    room = _create_room(client, {"examId": exam["id"]})
    bad = client.post(
        f"/api/rooms/{room['id']}/regrade",
        headers=_teacher_headers(),
        json={"questions": [{"questionId": "q1", "points": -1}]},
    )
    assert bad.status_code == 422


def test_w11_grading_queue_chosen_track_essay_updates_manual_count(tmp_path: Path) -> None:
    exam = _matrix_inferred_exam()
    h = _build_harness(tmp_path, exams_by_owner={"teacher-a": {exam["id"]: exam}})
    client = h["client"]
    room = _create_room(
        client,
        {"examId": exam["id"], "shuffleQuestions": False, "shuffleOptions": False},
    )
    j = client.post(
        f"/api/rooms/public/{room['roomCode']}/join", json={"studentName": "Essay Track B"}
    ).json()
    sub = client.post(
        f"/api/rooms/public/attempts/{j['attemptId']}/submit",
        headers=_student_headers(j["attemptToken"]),
        json={"answers": {"q1": 0, "q3": 0, "q4": "Bài làm tự luận"}},
    ).json()
    assert sub["gradingStatus"] == "needs_manual"
    q_res = client.get(
        f"/api/rooms/{room['id']}/grading-queue?includeGraded=true",
        headers=_teacher_headers(),
    ).json()
    assert q_res["pendingCount"] == 1
    assert q_res["items"][0]["questionId"] == "q4"

    grade = client.put(
        f"/api/rooms/{room['id']}/attempts/{j['attemptId']}/grades/q4",
        headers=_teacher_headers(),
        json={"earnedPointsP100": 250, "graderNote": "Tốt"},
    )
    assert grade.status_code == 200
    detail = client.get(f"/api/rooms/{room['id']}", headers=_teacher_headers()).json()
    assert detail["attempts"][0]["totalScoreP100"] == 950
    assert detail["room"]["needsManualCount"] == 0


def test_w11_passage_audio_on_passages_collection_delivered_safely(tmp_path: Path) -> None:
    exam = {
        "id": "exam-p-coll",
        "title": "Passage Audio Collection",
        "subject": "Tiếng Anh",
        "grade": "12",
        "minutes": 20,
        "passages": [
            {
                "id": "p1",
                "title": "Listening Passage",
                "text": "Listen carefully.",
                "passageAudio": {"fileId": "aud-p1", "filename": "p1.mp3", "maxPlays": 3},
            }
        ],
        "questions": [_mcq("q1", "Question 1", points=10.0, passageId="p1", answer=0)],
    }
    h = _build_harness(
        tmp_path,
        exams_by_owner={"teacher-a": {exam["id"]: exam}},
        file_store={"aud-p1": (b"ID3P1", "audio/mpeg")},
    )
    client = h["client"]
    room = _create_room(client, {"examId": exam["id"]})
    j = client.post(
        f"/api/rooms/public/{room['roomCode']}/join", json={"studentName": "P-Aud"}
    ).json()
    assert j["exam"]["passages"][0]["passageAudio"]["fileId"] == "aud-p1"
    assert j["exam"]["passages"][0]["passageAudio"]["playsRemaining"] == 3


def test_w11_rich_doc_only_stem_populated_in_room_detail_and_analytics(tmp_path: Path) -> None:
    exam = {
        "id": "exam-rich-stem",
        "title": "Rich Stem Only",
        "subject": "Toán",
        "grade": "12",
        "minutes": 20,
        "questions": [
            _mcq(
                "q-rich",
                "",
                points=10.0,
                answer=0,
                richDoc={
                    "type": "doc",
                    "content": [
                        {
                            "type": "paragraph",
                            "content": [{"type": "text", "text": "Đề bài trích từ richDoc"}],
                        }
                    ],
                },
            )
        ],
    }
    h = _build_harness(tmp_path, exams_by_owner={"teacher-a": {exam["id"]: exam}})
    client = h["client"]
    room = _create_room(client, {"examId": exam["id"]})
    detail = client.get(f"/api/rooms/{room['id']}", headers=_teacher_headers()).json()
    assert "richDoc" in detail["answerKeys"][0]["stem"]
    an = client.get(f"/api/rooms/{room['id']}/analytics", headers=_teacher_headers()).json()
    assert "richDoc" in an["questionStats"][0]["stem"]


def test_w11_sqlite_authorizer_proves_zero_ddl_and_zero_writes_on_get(tmp_path: Path) -> None:
    exam = {
        "id": "exam-authz",
        "title": "Authorizer Check",
        "subject": "Toán",
        "grade": "12",
        "minutes": 20,
        "questions": [_mcq("q1", "1+1=?", points=10.0, answer=1)],
    }
    db_path = tmp_path / "authz.sqlite3"
    hw = _build_harness(
        tmp_path, exams_by_owner={"teacher-a": {exam["id"]: exam}}, db_path_override=db_path
    )
    room = _create_room(hw["client"], {"examId": exam["id"]})

    blocked_ops: list[tuple[int, str | None]] = []

    @contextmanager
    def strict_ro_connect():
        conn = sqlite3.connect(f"{db_path.as_uri()}?mode=ro", uri=True, timeout=5)

        def authorizer(
            action: int, p1: str | None, p2: str | None, _db: str | None, _v: str | None
        ) -> int:
            forbidden = {
                sqlite3.SQLITE_CREATE_TABLE,
                sqlite3.SQLITE_CREATE_INDEX,
                sqlite3.SQLITE_ALTER_TABLE,
                sqlite3.SQLITE_DROP_TABLE,
                sqlite3.SQLITE_INSERT,
                sqlite3.SQLITE_UPDATE,
                sqlite3.SQLITE_DELETE,
            }
            if action in forbidden or (action == sqlite3.SQLITE_PRAGMA and p1 == "journal_mode"):
                blocked_ops.append((action, p1))
                return sqlite3.SQLITE_DENY
            return sqlite3.SQLITE_OK

        conn.set_authorizer(authorizer)
        try:
            yield conn
        finally:
            conn.close()

    app = FastAPI()
    install_exam_rooms(
        app,
        strict_ro_connect,
        lambda req: req.headers.get("X-Test-Owner", ""),
        lambda _req, _eid: deepcopy(exam),
    )
    c = TestClient(app)
    assert c.get("/api/rooms", headers=_teacher_headers()).status_code == 200
    assert c.get(f"/api/rooms/{room['id']}", headers=_teacher_headers()).status_code == 200
    assert (
        c.get(f"/api/rooms/{room['id']}/analytics", headers=_teacher_headers()).status_code == 200
    )
    assert (
        c.get(f"/api/rooms/{room['id']}/export.xlsx", headers=_teacher_headers()).status_code == 200
    )
    assert blocked_ops == []


def test_w11_middleware_small_16kb_limit_on_ack_lock_grades_adjustment(tmp_path: Path) -> None:
    exam = {
        "id": "exam-small-lim",
        "title": "Small Limits",
        "subject": "Toán",
        "grade": "12",
        "minutes": 20,
        "questions": [_essay("q1", "Viết", points=10.0)],
    }
    h = _build_harness(tmp_path, exams_by_owner={"teacher-a": {exam["id"]: exam}})
    client = h["client"]
    room = _create_room(client, {"examId": exam["id"]})
    j = client.post(
        f"/api/rooms/public/{room['roomCode']}/join", json={"studentName": "Lim"}
    ).json()
    big = json.dumps({"note": "Z" * 17000}).encode("utf-8")
    hdr_s = {**_student_headers(j["attemptToken"]), "Content-Type": "application/json"}
    hdr_t = {**_teacher_headers(), "Content-Type": "application/json"}

    r_ack = client.post(
        f"/api/rooms/public/attempts/{j['attemptId']}/audio/f1/ack", content=big, headers=hdr_s
    )
    r_lock = client.post(
        f"/api/rooms/{room['id']}/attempts/{j['attemptId']}/lock", content=big, headers=hdr_t
    )
    r_grade = client.put(
        f"/api/rooms/{room['id']}/attempts/{j['attemptId']}/grades/q1",
        content=big,
        headers=hdr_t,
    )
    r_adj = client.put(
        f"/api/rooms/{room['id']}/attempts/{j['attemptId']}/adjustment",
        content=big,
        headers=hdr_t,
    )
    assert r_ack.status_code == 413
    assert r_lock.status_code == 413
    assert r_grade.status_code == 413
    assert r_adj.status_code == 413


def test_w11_middleware_allows_100kb_payload_on_answers_2mb_limit(tmp_path: Path) -> None:
    exam = {
        "id": "exam-2mb-ok",
        "title": "2MB Allow",
        "subject": "Ngữ văn",
        "grade": "12",
        "minutes": 45,
        "questions": [_essay(f"q{i}", f"Nghị luận {i}", points=2.0) for i in range(1, 6)],
    }
    h = _build_harness(tmp_path, exams_by_owner={"teacher-a": {exam["id"]: exam}})
    client = h["client"]
    room = _create_room(client, {"examId": exam["id"]})
    j = client.post(
        f"/api/rooms/public/{room['roomCode']}/join", json={"studentName": "Van Essay"}
    ).json()
    ok_payload = json.dumps(
        {"answers": {f"q{i}": "Nội dung bài văn dài " * 500 for i in range(1, 6)}}
    ).encode("utf-8")
    assert len(ok_payload) > 32 * 1024
    r = client.put(
        f"/api/rooms/public/attempts/{j['attemptId']}/answers",
        content=ok_payload,
        headers={**_student_headers(j["attemptToken"]), "Content-Type": "application/json"},
    )
    assert r.status_code == 200


def test_w11_join_room_max_attempts_student_code_casefold(tmp_path: Path) -> None:
    exam = {
        "id": "exam-code-cf",
        "title": "Code Casefold",
        "subject": "Toán",
        "grade": "12",
        "minutes": 20,
        "questions": [_mcq("q1", "1+1=?", points=10.0, answer=1)],
    }
    h = _build_harness(tmp_path, exams_by_owner={"teacher-a": {exam["id"]: exam}})
    client = h["client"]
    room = _create_room(client, {"examId": exam["id"], "maxAttempts": 1})
    assert (
        client.post(
            f"/api/rooms/public/{room['roomCode']}/join",
            json={"studentName": "Tên Một", "studentCode": "  SBD-09A "},
        ).status_code
        == 201
    )
    assert (
        client.post(
            f"/api/rooms/public/{room['roomCode']}/join",
            json={"studentName": "Tên Khác", "studentCode": "sbd-09a"},
        ).status_code
        == 403
    )


def test_w11_join_room_same_name_different_class_allowed_without_code(tmp_path: Path) -> None:
    exam = {
        "id": "exam-diff-cls",
        "title": "Different Class",
        "subject": "Toán",
        "grade": "12",
        "minutes": 20,
        "questions": [_mcq("q1", "1+1=?", points=10.0, answer=1)],
    }
    h = _build_harness(tmp_path, exams_by_owner={"teacher-a": {exam["id"]: exam}})
    client = h["client"]
    room = _create_room(client, {"examId": exam["id"], "maxAttempts": 1})
    assert (
        client.post(
            f"/api/rooms/public/{room['roomCode']}/join",
            json={"studentName": "Nguyễn An", "studentClass": "12A1"},
        ).status_code
        == 201
    )
    assert (
        client.post(
            f"/api/rooms/public/{room['roomCode']}/join",
            json={"studentName": "Nguyễn An", "studentClass": "12A2"},
        ).status_code
        == 201
    )


def test_w11_submit_expired_timer_locks_answers_to_saved_only(tmp_path: Path) -> None:
    exam = {
        "id": "exam-exp-lock",
        "title": "Expired Lock",
        "subject": "Toán",
        "grade": "12",
        "minutes": 5,
        "questions": [_mcq("q1", "1+1=?", points=10.0, answer=1)],
    }
    h = _build_harness(tmp_path, exams_by_owner={"teacher-a": {exam["id"]: exam}})
    client = h["client"]
    room = _create_room(
        client,
        {
            "examId": exam["id"],
            "durationMinutes": 5,
            "shuffleQuestions": False,
            "shuffleOptions": False,
        },
    )
    j = client.post(
        f"/api/rooms/public/{room['roomCode']}/join", json={"studentName": "Exp HS"}
    ).json()
    client.put(
        f"/api/rooms/public/attempts/{j['attemptId']}/answers",
        headers=_student_headers(j["attemptToken"]),
        json={"answers": {"q1": 0}},
    )
    h["clock"]["now"] += 360.0
    sub = client.post(
        f"/api/rooms/public/attempts/{j['attemptId']}/submit",
        headers=_student_headers(j["attemptToken"]),
        json={"answers": {"q1": 1}},
    ).json()
    assert sub["status"] == "auto_submitted"
    res = client.get(
        f"/api/rooms/public/attempts/{j['attemptId']}/result",
        headers=_student_headers(j["attemptToken"]),
    ).json()
    assert res["totalScoreP100"] == 0


def test_w11_room_detail_stem_truncation_keeps_balanced_math(tmp_path: Path) -> None:
    long_stem = "Tính biểu thức $a^2 + b^2 = c^2$ " + ("trong không gian ba chiều " * 12)
    exam = {
        "id": "exam-math-trunc",
        "title": "Math Trunc",
        "subject": "Toán",
        "grade": "12",
        "minutes": 20,
        "questions": [_mcq("q1", long_stem, points=10.0, answer=0)],
    }
    h = _build_harness(tmp_path, exams_by_owner={"teacher-a": {exam["id"]: exam}})
    client = h["client"]
    room = _create_room(client, {"examId": exam["id"]})
    detail = client.get(f"/api/rooms/{room['id']}", headers=_teacher_headers()).json()
    stem = detail["answerKeys"][0]["stem"]
    assert "$a^2 + b^2 = c^2$" in stem
    assert stem.count("$") % 2 == 0
