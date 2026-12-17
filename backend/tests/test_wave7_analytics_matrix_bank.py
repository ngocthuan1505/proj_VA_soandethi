"""Kiểm thử Wave 7 cho analytics, tài liệu, xuất, ngân hàng câu hỏi, ma trận và chiến dịch."""

from __future__ import annotations

import asyncio
import base64
import io
import json
import logging
import sqlite3
import unicodedata
import zipfile
from pathlib import Path
from typing import Any
from xml.sax.saxutils import escape

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image

from mach_backend import campaigns as campaigns_mod
from mach_backend import exam_analytics, export_assets, local_documents, matrix_import, pdf_matrix
from mach_backend import teaching_matrix_export as tme
from mach_backend.ai_contract import AIError
from mach_backend.exam_rooms import _build_student_delivery
from mach_backend.local_workspace import create_app
from mach_backend.question_bank import clone_bank_question

FIXTURES_DIR = Path(__file__).resolve().parents[2] / "tests" / "fixtures" / "school-corpus"
LOCAL_ORIGIN = {"Origin": "http://testserver"}


def _data_url(data: bytes, mime: str = "application/octet-stream") -> str:
    return f"data:{mime};base64,{base64.b64encode(data).decode('ascii')}"


def _docx_bytes_from_tables(*table_xmls: str) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr(
            "word/document.xml",
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            f"<w:body>{''.join(table_xmls)}</w:body></w:document>",
        )
    return buf.getvalue()


def _docx_cell(text: str, *, colspan: int = 1, vmerge: str | None = None) -> str:
    tc_pr_parts: list[str] = []
    if colspan > 1:
        tc_pr_parts.append(f'<w:gridSpan w:val="{colspan}"/>')
    if vmerge == "restart":
        tc_pr_parts.append('<w:vMerge w:val="restart"/>')
    elif vmerge == "continue":
        tc_pr_parts.append("<w:vMerge/>")
    tc_pr = f"<w:tcPr>{''.join(tc_pr_parts)}</w:tcPr>" if tc_pr_parts else ""
    p = f"<w:p><w:r><w:t>{escape(text)}</w:t></w:r></w:p>" if text else "<w:p/>"
    return f"<w:tc>{tc_pr}{p}</w:tc>"


def _full_exam_entry(exam_id: str, title: str = "Đề 1") -> dict[str, Any]:
    return {
        "id": exam_id,
        "title": title,
        "questions": [],
        "docs": [],
        "matrix": [],
        "history": [],
        "undo": [],
        "redo": [],
        "chat": [],
        "data": [],
        "quote": {"versions": []},
    }


# ==================== 1. EXAM ANALYTICS, VARIANTS, ROOMS, ASSETS ====================


def test_exam_choice_groups_explicit_and_track_fallback():
    questions = [
        {"id": "q1", "type": "mcq", "topic": "Hàm số", "stem": "C1"},
        {"id": "q2", "type": "mcq", "topic": "Chuyên đề", "choiceGroup": "KHMT", "stem": "C2"},
        {"id": "q3", "type": "mcq", "topic": "Chuyên đề", "track": "THUD", "stem": "C3"},
    ]
    assert exam_analytics.exam_choice_groups(questions) == ["", "KHMT", "THUD"]
    assert exam_analytics.exam_choice_groups(questions, None) == ["", "KHMT", "THUD"]


def test_exam_choice_groups_nfc_clean_topic_and_sequential_quota():
    matrix = [
        {"topic": "Hàm số", "type": "mcq", "targets": [1, 0, 0, 0]},
        {
            "topic": "Chuyên đề (1,0 đ)",
            "type": "mcq",
            "choiceGroup": "KHMT",
            "targets": [2, 0, 0, 0],
        },
        {
            "topic": "Chuyên đề (1,0 đ)",
            "type": "mcq",
            "choiceGroup": "THUD",
            "targets": [2, 0, 0, 0],
        },
    ]
    questions = [
        {"id": "q1", "type": "mcq", "topic": "Hàm số", "level": 0, "stem": "C1"},
        {
            "id": "q2",
            "type": "mcq",
            "topic": unicodedata.normalize("NFD", "Chuyên đề"),
            "level": 0,
            "choiceGroup": "THUD",
            "stem": "C2",
        },
        {
            "id": "q3",
            "type": "mcq",
            "topic": unicodedata.normalize("NFD", "Chuyên đề (1,0 đ)"),
            "level": 0,
            "stem": "C3",
        },
        {"id": "q4", "type": "mcq", "chapter": "Chuyên đề", "level": 0, "stem": "C4"},
        {
            "id": "q5",
            "type": "mcq",
            "topic": "Chuyên đề",
            "level": 0,
            "track": "THUD",
            "stem": "C5",
        },
    ]
    groups = exam_analytics.exam_choice_groups(questions, matrix)
    assert groups == ["", "THUD", "KHMT", "KHMT", "THUD"]


def test_exam_choice_groups_pair_and_topic_unique_fallback():
    matrix = [
        {"topic": "Đồ thị", "type": "essay", "choiceGroup": "KHMT", "targets": [0, 0, 1, 0]},
        {"topic": "CSDL", "type": "short", "choiceGroup": "THUD", "targets": [1, 0, 0, 0]},
    ]
    questions = [
        # Sai level -> fallback (topic, qtype)
        {"id": "q1", "type": "essay", "topic": "Đồ thị", "level": 0, "stem": "E1"},
        # Sai level & qtype -> fallback topic duy nhất
        {"id": "q2", "type": "mcq", "topic": "CSDL", "level": 2, "stem": "S1"},
    ]
    assert exam_analytics.exam_choice_groups(questions, matrix) == ["KHMT", "THUD"]


def test_exam_choice_groups_matches_sc09_without_inline_labels():
    sc09 = json.loads((FIXTURES_DIR / "SC-09.json").read_text(encoding="utf-8"))
    stripped_questions = []
    for q in sc09["questions"]:
        copied = dict(q)
        copied.pop("choiceGroup", None)
        copied.pop("track", None)
        stripped_questions.append(copied)
    groups = exam_analytics.exam_choice_groups(stripped_questions, sc09["matrix"])
    assert groups.count("KHMT") == 4
    assert groups.count("THUD") == 4
    assert len([g for g in groups if not g]) == 24


def test_plan_variant_units_and_exam_variant_with_matrix_tracks():
    matrix = [
        {"topic": "Chung", "type": "mcq", "targets": [2, 0, 0, 0]},
        {"topic": "Chuyên đề", "type": "mcq", "choiceGroup": "KHMT", "targets": [2, 0, 0, 0]},
        {"topic": "Chuyên đề", "type": "mcq", "choiceGroup": "THUD", "targets": [2, 0, 0, 0]},
    ]
    questions = [
        {
            "id": qid,
            "type": "mcq",
            "topic": topic,
            "level": 0,
            "stem": qid.upper(),
            "options": ["A", "B", "C", "D"],
            "answer": idx % 4,
        }
        for idx, (qid, topic) in enumerate(
            [
                ("c1", "Chung"),
                ("c2", "Chung"),
                ("k1", "Chuyên đề"),
                ("k2", "Chuyên đề"),
                ("t1", "Chuyên đề"),
                ("t2", "Chuyên đề"),
            ]
        )
    ]
    ids = [q["id"] for q in questions]
    units_no_matrix = local_documents._plan_variant_units(questions, ids)
    assert len(units_no_matrix["units"]) == 6

    counts_with_matrix = local_documents.variant_section_unit_counts(
        questions,
        [
            {"id": "s1", "questionIds": ["c1", "c2"]},
            {"id": "s2", "questionIds": ["k1", "k2"]},
            {"id": "s3", "questionIds": ["t1", "t2"]},
        ],
        matrix=matrix,
    )
    assert counts_with_matrix == [2, 2, 2]

    variant = local_documents.exam_variant(
        {"title": "Đề Tin", "questions": questions, "matrix": matrix},
        {
            "sections": [
                {"id": "s1", "questionIds": ["c1", "c2"]},
                {"id": "s2", "questionIds": ["k1", "k2"]},
                {"id": "s3", "questionIds": ["t1", "t2"]},
            ],
            "offset": 2,
        },
    )
    ordered_ids = [q["id"] for q in variant["questions"]]
    assert set(ordered_ids[:2]) == {"c1", "c2"}
    assert set(ordered_ids[2:4]) == {"k1", "k2"}
    assert set(ordered_ids[4:6]) == {"t1", "t2"}


def test_exam_rooms_student_delivery_uses_matrix_choice_groups_when_shuffled():
    matrix = [
        {"topic": "Chung", "type": "mcq", "targets": [2, 0, 0, 0]},
        {"topic": "Chuyên đề", "type": "mcq", "choiceGroup": "KHMT", "targets": [2, 0, 0, 0]},
        {"topic": "Chuyên đề", "type": "mcq", "choiceGroup": "THUD", "targets": [2, 0, 0, 0]},
    ]
    questions = [
        {
            "id": qid,
            "type": "mcq",
            "topic": topic,
            "level": 0,
            "stem": qid.upper(),
            "options": ["A", "B", "C", "D"],
            "answer": 0,
        }
        for qid, topic in [
            ("c1", "Chung"),
            ("c2", "Chung"),
            ("k1", "Chuyên đề"),
            ("k2", "Chuyên đề"),
            ("t1", "Chuyên đề"),
            ("t2", "Chuyên đề"),
        ]
    ]
    delivery, _delivery_map, _variant_code = _build_student_delivery(
        {"title": "Đề Tin", "questions": questions, "matrix": matrix},
        shuffle_questions=True,
        shuffle_options=False,
        variant_offset=0,
        variant_config={},
    )
    room_ids = [q["id"] for q in delivery["questions"]]
    assert set(room_ids[:2]) == {"c1", "c2"}
    assert set(room_ids[2:4]) == {"k1", "k2"}
    assert set(room_ids[4:6]) == {"t1", "t2"}


def test_pdf_whitespace_filter_only_suppresses_object_header_warning():
    flt = local_documents._PdfWhitespaceFilter()
    benign = logging.LogRecord(
        "pypdf._reader",
        logging.WARNING,
        "reader.py",
        1,
        "Superfluous whitespace found in object header b'4' b'0'",
        (),
        None,
    )
    serious = logging.LogRecord(
        "pypdf._reader",
        logging.WARNING,
        "reader.py",
        2,
        "Ignoring wrong pointing object 6 0 (offset 0)",
        (),
        None,
    )
    assert flt.filter(benign) is False
    assert flt.filter(serious) is True


@pytest.mark.parametrize("use_cache", [True, False])
def test_export_assets_rejects_empty_math_svg(monkeypatch, tmp_path, use_cache):
    export_assets._MATH_CACHE.clear()
    export_assets._FIGURE_CACHE.clear()

    def fake_run(
        cmd,
        input=None,
        capture_output=False,
        text=False,
        encoding=None,
        timeout=None,
        env=None,
        check=False,
        creationflags=0,
    ):
        class Proc:
            returncode = 0
            stdout = (
                f'<html><body><pre id="result">{json.dumps({"math": {"x": ""}, "figures": []})}'
                "</pre></body></html>"
            )
            stderr = ""

        return Proc()

    monkeypatch.setattr(export_assets.subprocess, "run", fake_run)
    if use_cache:
        monkeypatch.setattr(export_assets, "_DEFAULT_SUBPROCESS_RUN", fake_run)
    chrome_exe = tmp_path / "chrome.exe"
    chrome_exe.write_bytes(b"")

    with pytest.raises(AIError) as exc:
        export_assets.render_assets(["x"], [], str(chrome_exe))
    assert exc.value.code == "export_render_failed"
    assert exc.value.http_status == 502
    assert len(export_assets._MATH_CACHE) == 0


@pytest.mark.parametrize(
    ("raw_type", "expected"),
    [
        ("multiple_choice", "mcq"),
        ("true_false", "truefalse"),
        ("short_answer", "short"),
        ("essay", "essay"),
        ("unknown_custom", "mcq"),
        ("", "mcq"),
    ],
)
def test_exam_analytics_normalize_qtype_delegation(raw_type, expected):
    assert exam_analytics._normalize_qtype({"type": raw_type}) == expected


def test_analyze_exam_forwards_qtype_to_assess_cognitive_level(monkeypatch):
    seen: list[tuple[Any, int]] = []
    orig = exam_analytics.assess_cognitive_level

    def spy_assess(q: dict[str, Any], **kwargs: Any):
        seen.append((q.get("type"), kwargs.get("declared_level", -1)))
        return orig(q, **kwargs)

    monkeypatch.setattr(exam_analytics, "assess_cognitive_level", spy_assess)
    report = exam_analytics.analyze_exam(
        {
            "questions": [
                {
                    "id": "e1",
                    "type": "essay",
                    "level": 2,
                    "stem": "Phân tích và chứng minh định lý sau đây dựa trên dữ kiện.",
                    "answerText": "Lời giải mẫu",
                }
            ]
        }
    )
    assert seen == [("essay", 2)]
    assert report["totalQuestions"] == 1


@pytest.mark.parametrize(
    ("question", "qtype", "expected_ok"),
    [
        ({"answerText": 0}, "short", True),
        ({"answerText": -3.5}, "short", True),
        ({"answerText": True}, "short", False),
        ({"answerText": float("nan")}, "short", False),
        ({"answer": 0}, "short", False),
        ({"answer": 0, "answerKnown": True}, "short", True),
        ({"truthValues": (True, False, True, False)}, "truefalse", True),
        ({"truthValues": (True, False, True)}, "truefalse", False),
    ],
)
def test_has_valid_answer_edge_cases(question, qtype, expected_ok):
    ok, _ = exam_analytics._has_valid_answer(question, qtype)
    assert ok is expected_ok


def test_unicode_minus_canonical_options_and_skeleton_decimal_comma():
    assert exam_analytics._parse_canonical_option_number("−5") == -5.0
    assert exam_analytics._parse_canonical_option_number("-5") == -5.0
    assert exam_analytics._template_skeleton_tokens(
        "Tính 3{,}5 − x khi x = 1"
    ) == exam_analytics._template_skeleton_tokens("Tính 3.5 - x khi x = 1")

    report = exam_analytics.analyze_exam(
        {
            "questions": [
                {
                    "id": "q1",
                    "type": "mcq",
                    "stem": "Tìm x",
                    "options": ["−5", "-5", "1", "2"],
                    "answer": 0,
                }
            ]
        }
    )
    assert any(i["code"] == "multiple_valid_options" for i in report["issues"])


def test_walk_rich_text_display_and_code_block_without_math():
    rich_display = {
        "type": "doc",
        "content": [{"type": "mathInline", "attrs": {"latex": "x^2", "display": True}}],
    }
    assert exam_analytics._walk_rich_text(rich_display) == ["$$x^2$$"]

    q_code = {
        "type": "mcq",
        "stem": "Đọc đoạn CSS sau:",
        "codeBlock": ".box { color: red;",
        "options": ["A", "B", "C", "D"],
        "answer": 0,
    }
    assert exam_analytics._question_math_error(q_code) is None


@pytest.mark.parametrize(
    ("question", "should_error"),
    [
        (
            {
                "type": "mcq",
                "stem": "Câu 1",
                "richDoc": {
                    "type": "doc",
                    "content": [{"type": "text", "text": r"$\frac{1}{2$"}],
                },
                "options": ["1", "2", "3", "4"],
                "answer": 0,
            },
            True,
        ),
        (
            {
                "type": "mcq",
                "stem": "Câu 1",
                "explanationDoc": {
                    "type": "doc",
                    "content": [{"type": "text", "text": "$a + b"}],
                },
                "options": ["1", "2", "3", "4"],
                "answer": 0,
            },
            True,
        ),
        (
            {
                "type": "mcq",
                "stem": "Câu 1",
                "passageRichDoc": {
                    "type": "doc",
                    "content": [{"type": "text", "text": r"\sqrt{x"}],
                },
                "options": ["1", "2", "3", "4"],
                "answer": 0,
            },
            True,
        ),
        (
            {
                "type": "mcq",
                "stem": "Câu 1",
                "options": ["A", "B", "C", "D"],
                "optionDocs": [{"type": "doc", "content": [{"type": "text", "text": "$x + 1"}]}],
                "answer": 0,
            },
            True,
        ),
        ({"type": "short", "stem": "Tính", "answer": r"\sqrt{x"}, True),
        ({"type": "essay", "stem": r"\begin{align} x=1 \end{cases}", "answerText": "ok"}, True),
        (
            {
                "type": "mcq",
                "stem": "Tính $a +\nb$",
                "options": ["1", "2", "3", "4"],
                "answer": 0,
            },
            True,
        ),
        (
            {
                "type": "mcq",
                "stem": "Hệ $\\begin{cases} x=1 \\\\ y=2 \\end{cases}$",
                "options": ["1", "2", "3", "4"],
                "answer": 0,
            },
            False,
        ),
    ],
)
def test_question_math_error_docs_envs_and_multiline_dollars(question, should_error):
    err = exam_analytics._question_math_error(question)
    assert (err is not None) is should_error


def test_exam_analytics_audio_and_passage_rich_doc_prevent_missing_premise():
    raw_exam = {
        "type": "exam-listening",
        "audio": [{"fileId": "f1", "name": "track.mp3"}],
        "questions": [
            {
                "id": "l1",
                "type": "mcq",
                "stem": "Dựa vào đoạn hội thoại trên, chọn đáp án đúng.",
                "options": ["A", "B", "C", "D"],
                "answer": 0,
            }
        ],
    }
    model = exam_analytics.ExamAnalyticsInput.model_validate(raw_exam)
    assert model.audio == [{"fileId": "f1", "name": "track.mp3"}]
    assert exam_analytics._exam_has_passages(raw_exam) is True
    rep_audio = exam_analytics.analyze_exam(raw_exam)
    assert not any(i["code"] == "missing_premise" for i in rep_audio["issues"])

    for extra_q in (
        {"passageAudio": {"fileId": "f2"}},
        {"audio": {"fileId": "f3"}},
        {
            "passageRichDoc": {
                "type": "doc",
                "content": [{"type": "text", "text": "Ngữ liệu đọc hiểu đầy đủ."}],
            }
        },
    ):
        report = exam_analytics.analyze_exam(
            {
                "questions": [
                    {
                        "id": "p1",
                        "type": "mcq",
                        "stem": "Theo ngữ liệu trên, chọn đáp án đúng.",
                        "options": ["A", "B", "C", "D"],
                        "answer": 0,
                        **extra_q,
                    }
                ]
            }
        )
        assert not any(i["code"] == "missing_premise" for i in report["issues"])


def test_exam_analytics_catches_short_math_exact_duplicates():
    report = exam_analytics.analyze_exam(
        {
            "questions": [
                {
                    "id": "dup1",
                    "type": "short",
                    "stem": "$x^2 = 9$?",
                    "answer": "3",
                },
                {
                    "id": "dup2",
                    "type": "short",
                    "stem": "$x^2 = 9$?",
                    "answer": "3",
                },
            ]
        }
    )
    dup_issues = [i for i in report["issues"] if i["code"] == "duplicate_question"]
    assert len(dup_issues) == 1
    assert dup_issues[0].get("matchType") == "exact" or "trùng" in dup_issues[0]["message"].lower()


# ==================== 2. QUESTION BANK & WORKSPACE BACKUP ====================


def test_question_bank_qtype_aliases_points_q4_and_bool_rejected(tmp_path):
    app = create_app(tmp_path)
    with TestClient(app, headers=LOCAL_ORIGIN) as client:
        created = client.post(
            "/api/question-bank",
            json={
                "subject": "Toán",
                "grade": "12",
                "topic": "Hàm số",
                "qtype": "multiple_choice",
                "question": {
                    "id": "orig-q1",
                    "type": "multiple_choice",
                    "stem": "Câu hỏi chuẩn",
                    "options": ["A", "B", "C", "D"],
                    "answer": 0,
                    "pointsQ4": 8,
                    "points": 0.25,
                },
            },
        )
        assert created.status_code == 201, created.text
        item = created.json()["item"]
        assert item["qtype"] == "mcq"
        assert item["question"]["type"] == "mcq"
        assert item["points_q4"] == 8

        # bool / ngoài miền pointsQ4 bị bỏ qua để fallback sang points
        bool_pts = client.post(
            "/api/question-bank",
            json={
                "subject": "Tin",
                "grade": "12",
                "topic": "SQL",
                "qtype": "short_answer",
                "question": {
                    "type": "short_answer",
                    "stem": "Viết khóa chính",
                    "answer": "PRIMARY_KEY",
                    "pointsQ4": True,
                    "points": 0.5,
                },
            },
        )
        assert bool_pts.status_code == 201
        assert bool_pts.json()["item"]["qtype"] == "short"
        assert bool_pts.json()["item"]["points_q4"] == 2

        assert len(client.get("/api/question-bank?qtype=short_answer").json()["items"]) == 1
        assert len(client.get("/api/question-bank?qtype=multiple_choice").json()["items"]) == 1

        patched_q = dict(item["question"])
        patched_q.pop("pointsQ4", None)
        patched_q.update(
            {
                "type": "true_false",
                "truthValues": [True, False, True, False],
                "points_q4": 12,
            }
        )
        patched = client.patch(
            f"/api/question-bank/{item['id']}",
            json={"qtype": "true_false", "question": patched_q},
        )
        assert patched.status_code == 200
        assert patched.json()["item"]["qtype"] == "truefalse"
        assert patched.json()["item"]["question"]["type"] == "truefalse"
        assert patched.json()["item"]["points_q4"] == 12


@pytest.mark.parametrize(
    "search_term",
    [
        "Đoạn dẫn riêng",
        "Lời dẫn passageLead",
        "Nội dung passageText",
        "Nhóm groupTitle",
        "Dẫn nhóm groupLead",
        "KHMT",
        "integral_token",
        "SHORT_ANS_TOKEN",
        "alpha_rich",
        "Từ khóa optDoc",
    ],
)
def test_question_bank_search_text_covers_extended_fields(tmp_path, search_term):
    app = create_app(tmp_path)
    with TestClient(app, headers=LOCAL_ORIGIN) as client:
        res = client.post(
            "/api/question-bank",
            json={
                "subject": "Tin",
                "grade": "12",
                "topic": "Tổng hợp",
                "qtype": "short",
                "question": {
                    "type": "short",
                    "stem": "Câu hỏi gốc",
                    "passageTitle": "Đoạn dẫn riêng",
                    "passageLead": "Lời dẫn passageLead",
                    "passageText": "Nội dung passageText",
                    "groupTitle": "Nhóm groupTitle",
                    "groupLead": "Dẫn nhóm groupLead",
                    "choiceGroup": "KHMT",
                    "formulas": [{"id": "fm1", "latex": "integral_token"}],
                    "answer": "SHORT_ANS_TOKEN",
                    "passageRichDoc": {
                        "type": "doc",
                        "content": [
                            {
                                "type": "mathInline",
                                "attrs": {"id": "pdoc-m1", "latex": "alpha_rich"},
                            }
                        ],
                    },
                    "optionDocs": [
                        {"type": "doc", "content": [{"type": "text", "text": "Từ khóa optDoc"}]}
                    ],
                },
            },
        )
        assert res.status_code == 201
        items = client.get("/api/question-bank", params={"q": search_term}).json()["items"]
        assert len(items) == 1


def test_clone_bank_question_remaps_all_nested_doc_and_table_ids():
    orig = {
        "id": "orig-q1",
        "type": "mcq",
        "stem": "Câu gốc",
        "formulas": [{"id": "fm1", "latex": "x"}],
        "passageRichDoc": {
            "type": "doc",
            "content": [{"type": "mathInline", "attrs": {"id": "pdoc-m1", "latex": "alpha"}}],
        },
        "stemDoc": {
            "type": "doc",
            "content": [{"type": "paragraph", "attrs": {"id": "stem-n1"}, "content": []}],
        },
        "solutionDoc": {
            "type": "doc",
            "content": [{"type": "paragraph", "attrs": {"id": "sol-n1"}, "content": []}],
        },
        "solutionStepsDoc": {
            "type": "doc",
            "content": [{"type": "paragraph", "attrs": {"id": "step-n1"}, "content": []}],
        },
        "tables": [
            {
                "id": "tbl-1",
                "rows": [
                    [
                        {
                            "id": "cell-1",
                            "doc": {
                                "type": "doc",
                                "content": [
                                    {
                                        "type": "mathInline",
                                        "attrs": {"id": "tbl-doc-m1", "latex": "beta"},
                                    }
                                ],
                            },
                        }
                    ]
                ],
            }
        ],
    }
    cloned = clone_bank_question(orig)
    assert cloned["id"] != "orig-q1"
    assert cloned["formulas"][0]["id"] != "fm1"
    assert cloned["passageRichDoc"]["content"][0]["attrs"]["id"] != "pdoc-m1"
    assert cloned["stemDoc"]["content"][0]["attrs"]["id"] != "stem-n1"
    assert cloned["solutionDoc"]["content"][0]["attrs"]["id"] != "sol-n1"
    assert cloned["solutionStepsDoc"]["content"][0]["attrs"]["id"] != "step-n1"
    assert cloned["tables"][0]["rows"][0][0]["doc"]["content"][0]["attrs"]["id"] != "tbl-doc-m1"


def test_workspace_backup_question_bank_file_refs_and_missing_check(tmp_path):
    png = (
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
        b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc```\x00\x00\x00\x04\x00\x01"
        b"\xf6\x178U\x00\x00\x00\x00IEND\xaeB`\x82"
    )
    app = create_app(tmp_path)
    with TestClient(app, headers=LOCAL_ORIGIN) as client:
        full_backup = {
            "format": "tro-ly-soan-de",
            "version": 1,
            "state": {
                "current": "ex-1",
                "prefs": [],
                "exams": [_full_exam_entry("ex-1")],
            },
            "files": {"bank-img": _data_url(png)},
            "questionBank": [
                {
                    "id": "11111111-1111-4111-8111-111111111111",
                    "subject": "Toán",
                    "grade": "10",
                    "topic": "Hàm số",
                    "qtype": "mcq",
                    "points_q4": 1,
                    "created_at": 1_760_000_000_000,
                    "updated_at": 1_760_000_000_000,
                    "question": {
                        "id": "q-1",
                        "type": "mcq",
                        "stem": "Xem hình",
                        "images": [{"fileId": "bank-img", "name": "hinh.png"}],
                        "options": ["A", "B", "C", "D"],
                        "answer": 0,
                    },
                }
            ],
        }
        prev_full = client.post("/api/workspace/restore/preview", json=full_backup)
        assert prev_full.status_code == 200, prev_full.text
        rest_full = client.post(
            "/api/workspace/restore",
            json=full_backup,
            headers={"If-Match": str(prev_full.json()["revision"])},
        )
        assert rest_full.status_code == 200, rest_full.text

        bad_backup = json.loads(json.dumps(full_backup))
        bad_backup["files"] = {}
        assert client.post("/api/workspace/restore/preview", json=bad_backup).status_code == 409


def _png_bytes(color: tuple[int, int, int]) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (2, 2), color).save(buf, format="PNG")
    return buf.getvalue()


def test_workspace_backup_batch_remaps_bank_files_campaigns_and_reminders(tmp_path):
    png = _png_bytes((255, 0, 0))
    alt_png = _png_bytes((0, 0, 255))
    app = create_app(tmp_path)
    with TestClient(app, headers=LOCAL_ORIGIN) as client:
        base_backup = {
            "format": "tro-ly-soan-de",
            "version": 1,
            "state": {
                "current": "ex-1",
                "prefs": [],
                "exams": [_full_exam_entry("ex-1", "Đề gốc")],
            },
            "files": {"bank-img": _data_url(png, "image/png")},
        }
        p0 = client.post("/api/workspace/restore/preview", json=base_backup).json()
        assert (
            client.post(
                "/api/workspace/restore",
                json=base_backup,
                headers={"If-Match": str(p0["revision"])},
            ).status_code
            == 200
        )

        # 1) Batch trùng ID + skipColliding=False -> remap fileId, examIds, targetId
        now_ms = 1_760_000_000_000
        batch_remap = {
            "format": "tro-ly-soan-de-batch",
            "version": 1,
            "exams": [
                {
                    "id": "ex-1",
                    "title": "Đề 1 bản mới",
                    "questions": [
                        {
                            "id": "q-new",
                            "type": "mcq",
                            "stem": "S",
                            "level": 0,
                            "options": ["A", "B", "C", "D"],
                            "answer": 0,
                        }
                    ],
                }
            ],
            "files": {"bank-img": _data_url(alt_png)},
            "questionBank": [
                {
                    "id": "22222222-2222-4222-8222-222222222222",
                    "subject": "Toán",
                    "grade": "11",
                    "topic": "Giới hạn",
                    "qtype": "mcq",
                    "points_q4": 1,
                    "created_at": now_ms,
                    "updated_at": now_ms,
                    "question": {
                        "id": "q-2",
                        "type": "mcq",
                        "stem": "Hình bản mới",
                        "images": [{"fileId": "bank-img", "name": "hinh2.png"}],
                        "options": ["A", "B", "C", "D"],
                        "answer": 0,
                    },
                }
            ],
            "examCampaigns": [
                {
                    "id": "camp-1",
                    "title": "Chiến dịch remapped",
                    "targetCount": 2,
                    "examIds": ["ex-1"],
                    "dueAt": now_ms + 3_600_000,
                }
            ],
            "teacherReminders": [
                {
                    "id": "rem-1",
                    "title": "Duyệt đề remapped",
                    "kind": "review",
                    "targetType": "exam",
                    "targetId": "ex-1",
                    "remindAt": now_ms + 3_600_000,
                }
            ],
        }
        prev_batch = client.post("/api/workspace/restore/preview", json=batch_remap)
        assert prev_batch.status_code == 200, prev_batch.text
        rest_batch = client.post(
            "/api/workspace/restore",
            json=batch_remap,
            headers={"If-Match": str(prev_batch.json()["revision"])},
        )
        assert rest_batch.status_code == 200, rest_batch.text
        file_remap = rest_batch.json()["fileRemap"]
        assert "bank-img" in file_remap
        new_file_id = file_remap["bank-img"]
        new_exam_ids = [
            ex["id"] for ex in rest_batch.json()["state"]["exams"] if ex["title"] == "Đề 1 bản mới"
        ]
        assert len(new_exam_ids) == 1 and new_exam_ids[0] != "ex-1"
        remapped_eid = new_exam_ids[0]

        qb_items = {it["id"]: it for it in client.get("/api/question-bank").json()["items"]}
        assert (
            qb_items["22222222-2222-4222-8222-222222222222"]["question"]["images"][0]["fileId"]
            == new_file_id
        )
        assert client.get("/api/campaigns").status_code == 410
        with sqlite3.connect(tmp_path / "workspace.sqlite") as db:
            restored_campaigns = campaigns_mod.list_owner_campaigns(db, "local")
        assert restored_campaigns[0]["examIds"] == [remapped_eid]
        assert client.get("/api/reminders").json()["reminders"][0]["targetId"] == remapped_eid

        # 2) Batch skipColliding=True bỏ qua ex-1 trùng -> loại khỏi campaign và reminder
        batch_skip = {
            "format": "tro-ly-soan-de-batch",
            "version": 1,
            "onCollision": "skip",
            "exams": [{"id": "ex-1", "title": "Trùng bị bỏ qua", "questions": []}],
            "files": {},
            "examCampaigns": [
                {
                    "id": "camp-skip",
                    "title": "Chiến dịch giữ lại",
                    "targetCount": 1,
                    "examIds": ["ex-1"],
                }
            ],
            "teacherReminders": [
                {
                    "id": "rem-skip-exam",
                    "title": "Bỏ qua theo đề",
                    "kind": "review",
                    "targetType": "exam",
                    "targetId": "ex-1",
                },
                {
                    "id": "rem-keep-general",
                    "title": "Nhắc chung giữ lại",
                    "kind": "general",
                    "targetType": "",
                    "targetId": "",
                },
            ],
        }
        prev_skip = client.post("/api/workspace/restore/preview", json=batch_skip)
        assert prev_skip.status_code == 200
        assert prev_skip.json()["teacherReminders"] == 1
        rest_skip = client.post(
            "/api/workspace/restore",
            json=batch_skip,
            headers={"If-Match": str(prev_skip.json()["revision"])},
        )
        assert rest_skip.status_code == 200
        with sqlite3.connect(tmp_path / "workspace.sqlite") as db:
            all_camps = {c["id"]: c for c in campaigns_mod.list_owner_campaigns(db, "local")}
        assert all_camps["camp-skip"]["examIds"] == []
        all_rems = {r["id"]: r for r in client.get("/api/reminders").json()["reminders"]}
        assert "rem-skip-exam" not in all_rems
        assert "rem-keep-general" in all_rems


# ==================== 3. TEACHING MATRIX, IMPORT, PDF MATRIX, CAMPAIGNS ====================


def test_teaching_matrix_export_sc09_effective_totals():
    sc09 = json.loads((FIXTURES_DIR / "SC-09.json").read_text(encoding="utf-8"))
    template = tme.MatrixTemplate.model_validate(
        {"title": sc09.get("title", "Ma trận Tin 12"), "rows": sc09["matrix"]}
    )
    _, matrix_rows, _, spec_rows = tme.export_tables(template)
    total_row = matrix_rows[-1]
    assert total_row[0] == "Tổng"
    assert total_row[7] == "28"
    assert total_row[8] == "10"
    assert any("KHMT" in row[0] for row in matrix_rows[:-1])
    assert any("THUD" in row[0] for row in spec_rows)


def test_teaching_matrix_export_decimal_padding_types_and_level_points():
    req = tme.MatrixExportRequest.model_validate(
        {
            "matrix": {
                "title": "T",
                "rows": [
                    {
                        "chapter": "C1",
                        "topic": "Chủ đề 1",
                        "type": "multiple_choice",
                        "choiceGroup": "Nhánh 1",
                        "targets": [1, 2, 0],
                        "pointsByLevel": [0.1, 0.1, None],
                    },
                    {
                        "chapter": "C2",
                        "topic": "Chủ đề 2",
                        "type": "essay",
                        "choiceGroup": "Nhánh 1",
                        "targets": [0, 0, 1, 0],
                        "pointsByLevelQ4": [None, None, 38, None],
                    },
                ],
            }
        }
    )
    _, rows_out, _, _ = tme.export_tables(req.matrix)
    assert rows_out[0][3:7] == ["1", "2", "0", "0"]
    assert rows_out[0][8] == "0.3"
    assert rows_out[1][8] == "9.5"
    assert rows_out[-1][7] == "4"
    assert rows_out[-1][8] == "9.8"

    with pytest.raises(ValueError):
        tme.MatrixRow.model_validate({"topic": "X", "targets": [1, 0, 0, 0], "pointsQ4": True})


def _slot_p100(slot: Any) -> int:
    return slot.pointsQ4 * 25 if slot.pointsQ4 else round(slot.points * 100)


def test_matrix_slots_multi_track_with_fixed_and_auto_tracks():
    # Case 1: Có track chỉ dùng điểm cố định (track_auto == 0) cùng common_auto > 0
    slots_fixed_track = matrix_import.matrix_slots(
        [
            {"topic": "Chung", "type": "mcq", "targets": [4, 0, 0, 0]},
            {
                "topic": "Nhánh A",
                "type": "essay",
                "choiceGroup": "A",
                "targets": [0, 0, 1, 0],
                "points": 2.0,
            },
            {"topic": "Nhánh B", "type": "short", "choiceGroup": "B", "targets": [4, 0, 0, 0]},
        ]
    )
    c1 = sum(_slot_p100(s) for s in slots_fixed_track if not s.choiceGroup)
    a1 = sum(_slot_p100(s) for s in slots_fixed_track if s.choiceGroup == "A")
    b1 = sum(_slot_p100(s) for s in slots_fixed_track if s.choiceGroup == "B")
    assert c1 + a1 == 1000
    assert c1 + b1 == 1000

    # Case 2: Mọi nhánh đều tự động điểm cùng common_auto > 0 (bất đối xứng)
    slots_auto_tracks = matrix_import.matrix_slots(
        [
            {"topic": "Chung", "type": "mcq", "targets": [4, 0, 0, 0]},
            {"topic": "Nhánh A", "type": "mcq", "choiceGroup": "A", "targets": [4, 0, 0, 0]},
            {"topic": "Nhánh B", "type": "essay", "choiceGroup": "B", "targets": [0, 0, 2, 0]},
        ]
    )
    c2 = sum(_slot_p100(s) for s in slots_auto_tracks if not s.choiceGroup)
    a2 = sum(_slot_p100(s) for s in slots_auto_tracks if s.choiceGroup == "A")
    b2 = sum(_slot_p100(s) for s in slots_auto_tracks if s.choiceGroup == "B")
    assert c2 + a2 == 1000
    assert c2 + b2 == 1000


def test_matrix_import_effective_totals_and_tong_so_cau():
    # Single table dùng "Tổng số câu" & "Tổng câu" theo tổng hiệu lực Common + 1 track
    rows = [
        ["Chủ đề", "Loại câu", "Điểm/câu", "Nhánh", "Nhận biết", "Thông hiểu", "Vận dụng"],
        ["Chung", "Trắc nghiệm", "0,40", "", "10", "5", "5"],
        ["Chuyên đề", "Tự luận", "1,00", "KHMT", "1", "1", "0"],
        ["Chuyên đề", "Tự luận", "1,00", "THUD", "1", "1", "0"],
        ["Tổng số câu", "", "", "", "11", "6", "5"],
        ["Tổng số điểm", "", "", "", "", "", "10,00"],
    ]
    parsed = matrix_import.parse_table(rows)
    assert parsed is not None
    assert len(parsed["matrix"]) == 3

    # Grouped-type table dùng tổng hiệu lực cho cả Tổng số câu lẫn Tổng số điểm (10,00đ)
    grouped = [
        [
            "Chủ đề",
            "Nhánh",
            "Nhiều lựa chọn",
            "Nhiều lựa chọn",
            "Nhiều lựa chọn",
            "Tự luận",
            "Tự luận",
            "Tự luận",
        ],
        ["", "", "NB", "TH", "VD", "NB", "TH", "VD"],
        ["Chung", "", "16", "8", "0", "0", "0", "0"],
        ["Chuyên đề", "KHMT", "0", "0", "0", "1", "1", "0"],
        ["Chuyên đề", "THUD", "0", "0", "0", "1", "1", "0"],
        ["Tổng số câu", "", "16", "8", "0", "1", "1", "0"],
        ["Tổng số điểm", "", "4,00", "2,00", "", "2,00", "2,00", ""],
    ]
    parsed_g = matrix_import.parse_table(grouped)
    assert parsed_g is not None
    assert len(parsed_g["matrix"]) == 3


def test_matrix_import_docx_horizontal_banner_merges_and_branch_context():
    khmt_banner = "PHẦN II. RIÊNG - ĐỊNH HƯỚNG KHOA HỌC MÁY TÍNH (KHMT)"
    tbl = (
        "<w:tbl>"
        f"<w:tr>{_docx_cell('Chủ đề')}{_docx_cell('Loại câu')}{_docx_cell('Điểm/câu')}"
        f"{_docx_cell('Nhận biết')}{_docx_cell('Thông hiểu')}{_docx_cell('Vận dụng')}</w:tr>"
        f"<w:tr>{_docx_cell('PHẦN I. CHUNG', colspan=6)}</w:tr>"
        f"<w:tr>{_docx_cell('Mạng máy tính')}{_docx_cell('Trắc nghiệm')}{_docx_cell('0,50')}"
        f"{_docx_cell('8')}{_docx_cell('4')}{_docx_cell('4')}</w:tr>"
        f"<w:tr>{_docx_cell(khmt_banner, colspan=6)}</w:tr>"
        f"<w:tr>{_docx_cell('Chuyên đề')}{_docx_cell('Tự luận')}{_docx_cell('1,00')}"
        f"{_docx_cell('1')}{_docx_cell('1')}{_docx_cell('0')}</w:tr>"
        f"<w:tr>{_docx_cell('PHẦN III. RIÊNG - ĐỊNH HƯỚNG THUD', colspan=6)}</w:tr>"
        f"<w:tr>{_docx_cell('Chuyên đề')}{_docx_cell('Tự luận')}{_docx_cell('1,00')}"
        f"{_docx_cell('1')}{_docx_cell('1')}{_docx_cell('0')}</w:tr>"
        f"<w:tr>{_docx_cell('Tổng câu', colspan=3)}"
        f"{_docx_cell('9')}{_docx_cell('5')}{_docx_cell('4')}</w:tr>"
        "</w:tbl>"
    )
    rows, _, _ = matrix_import.decode_file("banner.docx", _data_url(_docx_bytes_from_tables(tbl)))
    parsed = matrix_import.parse_table(rows)
    assert parsed is not None
    assert [r.get("choiceGroup") for r in parsed["matrix"]] == [None, "KHMT", "THUD"]

    # Gộp ngang các cột mức độ ở dòng dữ liệu vẫn phải bị từ chối
    unsafe_tbl = (
        "<w:tbl>"
        f"<w:tr>{_docx_cell('Chủ đề')}{_docx_cell('NB')}{_docx_cell('TH')}{_docx_cell('VD')}</w:tr>"
        f"<w:tr>{_docx_cell('Hàm số')}{_docx_cell('2', colspan=2)}{_docx_cell('1')}</w:tr>"
        "</w:tbl>"
    )
    u_rows, _, _ = matrix_import.decode_file(
        "bad.docx", _data_url(_docx_bytes_from_tables(unsafe_tbl))
    )
    assert matrix_import.parse_table(u_rows) is None


@pytest.mark.parametrize("encoding", ["utf-16-le", "utf-16-be"])
def test_matrix_import_utf16_bom_header_delimiter_and_nfc(encoding):
    nfd_csv = unicodedata.normalize(
        "NFD",
        "MA TRẬN ĐỀ KIỂM TRA HỌC KỲ\n"
        "Chủ đề;Loại câu;Điểm/câu;Nhận biết;Thông hiểu;Vận dụng\n"
        "Hàm số;Trắc nghiệm;0,50 điểm;10;5;5\n"
        "Tổng câu;;;10;5;5\n",
    )
    bom = b"\xff\xfe" if encoding == "utf-16-le" else b"\xfe\xff"
    raw_bytes = bom + nfd_csv.encode(encoding)
    rows, text, _ = matrix_import.decode_file("matran.csv", _data_url(raw_bytes))
    assert unicodedata.is_normalized("NFC", text)
    parsed = matrix_import.parse_table(rows)
    assert parsed is not None
    assert parsed["matrix"][0]["topic"] == "Hàm số"
    assert unicodedata.is_normalized("NFC", parsed["matrix"][0]["topic"])
    assert parsed["matrix"][0]["pointsQ4"] == 2


def test_matrix_import_markdown_pipe_and_nfd_matrix_row():
    md_text = (
        "# Ma trận Toán 10\n"
        "| Chủ đề | Loại câu | Điểm/câu | Nhận biết | Thông hiểu | Vận dụng |\n"
        "| :--- | --- | ---: | :---: | :---: | :---: |\n"
        "| Mệnh đề | Trắc nghiệm | 0,50 | 10 | 6 | 4 |\n"
        "| Tổng | | | 10 | 6 | 4 |\n"
    )
    res_md = asyncio.run(matrix_import.read_matrix({"text": md_text}, lambda *_: None))
    assert res_md["method"] == "python_table"
    assert res_md["matrix"][0]["topic"] == "Mệnh đề"

    md_rows, _, _ = matrix_import.decode_file("matran.md", _data_url(md_text.encode("utf-8")))
    assert matrix_import.parse_table(md_rows) is not None

    nfd_row = matrix_import.MatrixRow.model_validate(
        {
            "topic": unicodedata.normalize("NFD", "Hàm số bậc nhất"),
            "chapter": unicodedata.normalize("NFD", "Chương I"),
            "choiceGroup": unicodedata.normalize("NFD", "Định hướng"),
            "requirements": (unicodedata.normalize("NFD", "Nhận biết khái niệm"),),
            "targets": (1, 0, 0, 0),
        }
    )
    assert unicodedata.is_normalized("NFC", nfd_row.topic)
    assert unicodedata.is_normalized("NFC", nfd_row.chapter)
    assert unicodedata.is_normalized("NFC", nfd_row.choiceGroup or "")
    assert unicodedata.is_normalized("NFC", nfd_row.requirements[0])


def test_pdf_matrix_nfd_layout_preserves_columns(monkeypatch):
    def line_at(*items: tuple[int, str]) -> str:
        buf = [" "] * 160
        for pos, txt in sorted(items):
            for idx, ch in enumerate(txt):
                if pos + idx < len(buf):
                    buf[pos + idx] = ch
        return "".join(buf).rstrip()

    nfd = lambda s: unicodedata.normalize("NFD", s)  # noqa: E731
    layout_lines = [
        line_at(
            (10, nfd("Nội dung/Đơn vị kiến thức")),
            (70, nfd("Nhận biết")),
            (95, nfd("Thông hiểu")),
            (120, nfd("Vận dụng")),
        ),
        line_at((10, nfd("Phần I. Trắc nghiệm nhiều lựa chọn"))),
        line_at((10, nfd("Chủ đề 1: Hàm số")), (72, nfd("4 câu")), (97, nfd("4 câu"))),
        line_at((70, nfd("(2,00 điểm)")), (95, nfd("(2,00 điểm)"))),
        line_at((10, nfd("Phần IV. Tự luận"))),
        line_at((10, nfd("Chủ đề 2: Phương trình")), (122, nfd("2 câu"))),
        line_at((120, nfd("(6,00 điểm)"))),
        line_at((10, nfd("Tổng")), (72, nfd("4 câu")), (97, nfd("4 câu")), (122, nfd("2 câu"))),
        line_at((10, nfd("II. ĐẶC TẢ ĐỀ KIỂM TRA"))),
    ]
    layout_text = "\n".join(layout_lines)

    class FakePage:
        def extract_text(self, extraction_mode="layout"):
            return layout_text

    class FakeReader:
        def __init__(self, *_a, **_kw):
            self.pages = [FakePage()]

    monkeypatch.setattr(
        pdf_matrix,
        "pdf_pages",
        lambda _data: [
            {
                "number": 1,
                "text": nfd("KỲ THI TUYỂN SINH LỚP 10\nMÔN TOÁN\nThời gian làm bài: 90 phút"),
            }
        ],
    )
    monkeypatch.setattr(pdf_matrix, "PdfReader", FakeReader)
    parsed = pdf_matrix.read_pdf_matrix(b"%PDF-1.4 dummy")
    assert parsed is not None
    assert parsed["count"] == 10
    assert parsed["metadata"]["minutes"] == 90
    assert parsed["metadata"]["subject"] == "Toán"
    assert unicodedata.is_normalized("NFC", parsed["matrix"][0]["topic"])


@pytest.mark.parametrize(
    ("question", "expected"),
    [
        ({"id": "q1", "v": 1, "approval": {"status": "approved", "version": 1}}, True),
        ({"id": "q1", "check": {"status": "approved", "version": 1}}, True),
        ({"id": "q1", "approvalStatus": "approved"}, True),
        (
            {
                "id": "q1",
                "v": 2,
                "approval": {"status": "approved", "version": 1},
                "approvedAt": 1700000000,
            },
            False,
        ),
        ({"id": "q1", "v": 2, "approvedAt": 1700000000}, False),
        ({"id": "q1", "v": 1, "approvalStatus": "draft", "approved": True}, False),
    ],
)
def test_campaigns_is_question_approved_versioned(question, expected):
    assert campaigns_mod._is_question_approved(question) is expected


def test_campaigns_strict_int_whitespace_and_snooze_reset(tmp_path):
    db_path = tmp_path / "campaigns.sqlite"
    app = FastAPI()

    def connect():
        return sqlite3.connect(db_path)

    campaigns_mod.install_campaign_routes(
        app,
        connect,
        lambda req: {"exams": [], "trash": []},
        lambda req: "owner-1",
    )
    with TestClient(app) as client:
        assert client.post("/api/campaigns", json={"title": "   "}).status_code == 404
        assert client.post("/api/reminders", json={"title": "   "}).status_code == 422

        now_ms = 1_760_000_000_000
        assert client.post("/api/campaigns", json={"title": "C1", "dueAt": True}).status_code == 404
        assert (
            client.post("/api/reminders", json={"title": "R1", "remindAt": True}).status_code == 422
        )
        assert client.post("/api/reminders", json={"title": "R1", "dueAt": True}).status_code == 422
        assert (
            client.post("/api/reminders", json={"title": "R1", "snoozedUntil": True}).status_code
            == 422
        )

        rem = client.post(
            "/api/reminders",
            json={"title": "  Nhắc chấm  ", "remindAt": now_ms + 3_600_000},
        )
        assert rem.status_code == 201
        rid = rem.json()["reminder"]["id"]
        assert rem.json()["reminder"]["title"] == "Nhắc chấm"

        assert client.patch(f"/api/reminders/{rid}", json={"snoozeHours": True}).status_code == 422
        assert client.patch(f"/api/reminders/{rid}", json={"snoozedUntil": True}).status_code == 422

        snoozed = client.patch(f"/api/reminders/{rid}", json={"snoozeHours": 4})
        assert snoozed.status_code == 200
        assert snoozed.json()["reminder"]["snoozedUntil"] is not None

        rescheduled = client.patch(f"/api/reminders/{rid}", json={"remindAt": now_ms + 7_200_000})
        assert rescheduled.status_code == 200
        assert rescheduled.json()["reminder"]["snoozedUntil"] is None
        assert rescheduled.json()["reminder"]["remindAt"] == now_ms + 7_200_000
