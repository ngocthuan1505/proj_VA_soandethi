from __future__ import annotations

import asyncio
import json
import sqlite3
import unicodedata
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError

from mach_backend.ai_questions import MAX_MATRIX_QUESTIONS, AIError
from mach_backend.cognitive_rubrics import (
    _to_p100,
    adjust_essay_rubric,
    assess_cognitive_level,
    resolve_subject_key,
    validate_open_essay_rubric,
)
from mach_backend.exam_planning import (
    PlanRequest,
    _infer_question_type,
    deterministic_exam_blueprint,
    infer_question_types,
    propose_structure,
    reverse_matrix,
)
from mach_backend.export_preflight import (
    _audit_linked_data_question,
    _audit_question_evidence_staleness,
    _validate_question_math,
    audit_export_preflight,
    data_snapshot_hash,
    install_export_preflight,
)
from mach_backend.matrix_agent import DraftBatch
from mach_backend.matrix_row_details import MatrixRowDetails
from mach_backend.matrix_templates import (
    MatrixTemplateCreate,
    MatrixTemplateRow,
    _compute_totals,
    _exact_total_points_from_rows,
    install_matrix_templates,
)
from mach_backend.mixed_questions import MixedDraftBatch, decode_answer


def _nfd(text: str) -> str:
    return unicodedata.normalize("NFD", text)


def _mcq_question(
    qid: str,
    *,
    points: float = 0.25,
    stem: str = "Câu hỏi trắc nghiệm chuẩn.",
    choice_group: str | None = None,
    qtype: Any = "mcq",
) -> dict[str, Any]:
    q: dict[str, Any] = {
        "id": qid,
        "type": qtype,
        "stem": stem,
        "options": ["Phương án A", "Phương án B", "Phương án C", "Phương án D"],
        "answer": 0,
        "points": points,
    }
    if choice_group is not None:
        q["choiceGroup"] = choice_group
    return q


def _img_doc(src: str = "https://cdn.example/img.png", alt: str = "Hình 1") -> dict[str, Any]:
    return {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "content": [
                    {"type": "image", "attrs": {"src": src, "alt": alt}},
                ],
            }
        ],
    }


def _issue_codes(report: dict[str, Any]) -> set[str]:
    return {issue["code"] for issue in report["blockingIssues"]}


def _warning_codes(report: dict[str, Any]) -> set[str]:
    return {warn["code"] for warn in report["warnings"]}


# ---------------------------------------------------------------------------
# 1. export_preflight.py
# ---------------------------------------------------------------------------


def test_preflight_two_track_choice_group_from_matrix_and_nfd() -> None:
    # Core 7.0 points + 2 optional choice tracks inferred from matrix rows (3.0 points each)
    questions = [
        _mcq_question(f"c{i}", points=1.0, stem=f"Phần chung {i}") for i in range(1, 8)
    ] + [
        _mcq_question(
            "t1_1",
            points=1.5,
            stem="Tự chọn 1 câu 1",
            choice_group=_nfd("Phần riêng A"),
        ),
        _mcq_question(
            "t1_2",
            points=1.5,
            stem="Tự chọn 1 câu 2",
            choice_group=unicodedata.normalize("NFC", "phần riêng a"),
        ),
        _mcq_question(
            "t2_1",
            points=1.5,
            stem="Tự chọn 2 câu 1",
            choice_group=_nfd("Phần riêng B"),
        ),
        _mcq_question(
            "t2_2",
            points=1.5,
            stem="Tự chọn 2 câu 2",
            choice_group=unicodedata.normalize("NFC", "PHẦN RIÊNG B"),
        ),
    ]
    exam = {
        "id": "ex-2track",
        "title": "Đề 2 phân ban",
        "questions": questions,
        "matrix": {
            "totalPoints": 10.0,
            "rows": [
                {"topic": "Phần chung", "type": "mcq", "count": 7, "points": 7.0},
                {
                    "topic": _nfd("Phần riêng A"),
                    "type": "mcq",
                    "count": 2,
                    "points": 3.0,
                    "choiceGroup": _nfd("Phần riêng A"),
                },
                {
                    "topic": _nfd("Phần riêng B"),
                    "type": "mcq",
                    "count": 2,
                    "points": 3.0,
                    "choiceGroup": unicodedata.normalize("NFC", "Phần riêng B"),
                },
            ],
        },
    }
    report = audit_export_preflight(exam)
    codes = _issue_codes(report)
    assert "points_mismatch" not in codes
    assert report["summary"]["totalPoints"] == pytest.approx(10.0)
    # 7 core + 2 questions in the first choice group = 9 effective questions
    assert report["summary"]["effectiveQuestions"] == 9
    assert report["ready"] is True

    # Verify HTTP endpoint matches
    app = FastAPI()
    install_export_preflight(app)
    client = TestClient(app)
    resp = client.post("/api/exports/preflight", json={"exam": exam})
    assert resp.status_code == 200
    assert resp.json()["summary"]["totalPoints"] == pytest.approx(10.0)


def test_preflight_keeps_five_point_sub_exam_without_mismatch() -> None:
    questions = [_mcq_question(f"q{i}", points=1.0) for i in range(1, 6)]
    report = audit_export_preflight({"id": "ex-5pt", "questions": questions})
    assert "points_mismatch" not in _issue_codes(report)
    assert report["summary"]["totalPoints"] == pytest.approx(5.0)
    assert report["ready"] is True


_TF_EXTRA: dict[str, Any] = {
    "options": ["A", "B", "C", "D"],
    "truthValues": [True, False, True, False],
    "answer": [True, False, True, False],
}


@pytest.mark.parametrize(
    ("raw_type", "extra"),
    [
        ("choice", {}),
        ("multichoice", {}),
        ("multiple-choice", {}),
        (None, {}),
        ("", {}),
        ("true-false", _TF_EXTRA),
        ("tf", _TF_EXTRA),
        ("Đúng–sai", _TF_EXTRA),
        ("short-answer", {"options": [], "answer": "42", "answerText": "42"}),
        ("shortanswer", {"options": [], "answer": "42", "answerText": "42"}),
        ("tu_luan", {"options": [], "rubric": [{"step": "Ý 1", "points": 1.0}]}),
    ],
)
def test_preflight_normalizes_question_type_aliases(raw_type: Any, extra: dict[str, Any]) -> None:
    q = _mcq_question("q1", points=1.0, qtype=raw_type)
    q.update(extra)
    report = audit_export_preflight({"id": "ex-alias", "questions": [q]})
    codes = _issue_codes(report)
    assert "invalid_question" not in codes
    assert "missing_options" not in codes
    assert "missing_answer" not in codes
    assert "missing_rubric" not in codes


@pytest.mark.parametrize("bad_type", ["fill", 123, ["mcq"]])
def test_preflight_unknown_type_emits_only_invalid_question(bad_type: Any) -> None:
    q = {
        "id": "q-bad",
        "type": bad_type,
        "stem": "Câu có loại không hợp lệ.",
        "options": [],
        "points": 1.0,
    }
    report = audit_export_preflight({"id": "ex-bad-type", "questions": [q]})
    codes = _issue_codes(report)
    assert "invalid_question" in codes
    assert "missing_options" not in codes
    assert "missing_answer" not in codes
    assert "missing_rubric" not in codes


def test_preflight_short_unconfirmed_zero_nan_inf_and_answer_math() -> None:
    unconfirmed_zero = {
        "id": "s1",
        "type": "short",
        "stem": "Tính x.",
        "answer": 0,
        "points": 1.0,
    }
    confirmed_zero = {
        "id": "s2",
        "type": "short",
        "stem": "Tính y.",
        "answer": 0,
        "answerKnown": True,
        "points": 1.0,
    }
    nan_answer = {
        "id": "s3",
        "type": "short",
        "stem": "Tính z.",
        "answer": float("nan"),
        "points": 1.0,
    }
    inf_answer = {
        "id": "s4",
        "type": "short",
        "stem": "Tính t.",
        "answer": float("inf"),
        "points": 1.0,
    }
    bad_math_answer = {
        "id": "s5",
        "type": "short",
        "stem": "Tính phân số.",
        "answer": r"$\frac{1}{2",
        "answerText": r"$\frac{1}{2",
        "points": 1.0,
    }

    r_zero = audit_export_preflight({"id": "e1", "questions": [unconfirmed_zero]})
    assert "missing_answer" in _issue_codes(r_zero)

    r_ok_zero = audit_export_preflight({"id": "e2", "questions": [confirmed_zero]})
    assert not (_issue_codes(r_ok_zero) & {"missing_answer", "invalid_answer"})

    r_nan = audit_export_preflight({"id": "e3", "questions": [nan_answer]})
    assert "invalid_answer" in _issue_codes(r_nan)

    r_inf = audit_export_preflight({"id": "e4", "questions": [inf_answer]})
    assert "invalid_answer" in _issue_codes(r_inf)

    r_math = audit_export_preflight({"id": "e5", "questions": [bad_math_answer]})
    math_issues = [i for i in r_math["blockingIssues"] if i["code"] == "invalid_math"]
    assert math_issues
    assert any(i.get("actionTarget") == "answer" and "đáp án" in i["message"] for i in math_issues)


def test_preflight_richdoc_media_non_empty_option_image_dedup_and_height() -> None:
    stem_only_img = {
        "id": "img1",
        "type": "mcq",
        "stem": "",
        "richDoc": _img_doc("https://cdn.example/stem.png", "Đề hình"),
        "options": ["", "", "", ""],
        "optionDocs": [
            _img_doc("https://cdn.example/a.png", "Đáp án A"),
            _img_doc("https://cdn.example/b.png", "Đáp án B"),
            _img_doc("https://cdn.example/c.png", "Đáp án C"),
            _img_doc("https://cdn.example/d.png", "Đáp án D"),
        ],
        "answer": 0,
        "points": 1.0,
    }
    report_distinct = audit_export_preflight({"id": "e-img-ok", "questions": [stem_only_img]})
    codes_ok = _issue_codes(report_distinct)
    assert "empty_stem" not in codes_ok
    assert "missing_options" not in codes_ok
    assert "duplicate_options" not in codes_ok
    assert report_distinct["summary"]["estimatedA4PageCount"] >= 1

    # Duplicate two option images (same src & alt) -> must flag duplicate_options
    dup_img = dict(stem_only_img)
    dup_img["optionDocs"] = [
        _img_doc("https://cdn.example/same.png", "Giống nhau"),
        _img_doc("https://cdn.example/same.png", "Giống nhau"),
        _img_doc("https://cdn.example/c.png", "Khác C"),
        _img_doc("https://cdn.example/d.png", "Khác D"),
    ]
    report_dup = audit_export_preflight({"id": "e-img-dup", "questions": [dup_img]})
    assert "duplicate_options" in _warning_codes(report_dup)

    # Height increases with richDoc + optionDocs inline images compared to short plain text
    plain = _mcq_question("plain1", points=1.0, stem="Ngắn")
    r_plain = audit_export_preflight({"id": "e-plain", "questions": [plain] * 6})
    many_imgs = [dict(stem_only_img, id=f"img{i}") for i in range(6)]
    r_imgs = audit_export_preflight({"id": "e-imgs", "questions": many_imgs})
    assert r_imgs["summary"]["estimatedA4PageCount"] > r_plain["summary"]["estimatedA4PageCount"]


def test_preflight_uc8_uc9_nfc_and_quote_corpus_plus_math_scan() -> None:
    label_nfc = "Đỉnh núi Fansipan"
    label_nfd = _nfd(label_nfc)
    dataset_rows = [
        {"name": "Fansipan", "height": 3143},
        {"name": "Pu Si Lung", "height": 3083},
    ]
    q_uc8 = {
        "id": "q-uc8",
        "type": "mcq",
        "stem": f"Theo bảng số liệu, {label_nfd} cao nhất bao nhiêu?",
        "options": ["3143", "3083", "3000", "2900"],
        "answer": 0,
        "points": 1.0,
        "explanation": "Đỉnh cao nhất là 3143 m.",
        "linkedDataAudit": {
            "rule": "max",
            "label": label_nfc,
            "dataSnapshotHash": data_snapshot_hash(dataset_rows),
        },
    }
    exam_uc8 = {"id": "e-uc8", "questions": [q_uc8], "tables": [{"rows": dataset_rows}]}
    assert _audit_linked_data_question(q_uc8, 1, "q-uc8", exam_uc8) == []

    # UC9: quote corpus from exam["quote"].richDoc + exam["passages"] + q["passageRichDoc"]
    quote_nfc = "Đất nước đứng lên trong nắng mới."
    quote_id_nfc = "trích_đoạn_1"
    q_uc9 = {
        "id": "q-uc9",
        "type": "mcq",
        "stem": "Phân tích hình ảnh.",
        "options": ["A", "B", "C", "D"],
        "answer": 0,
        "points": 1.0,
        "passageText": _nfd("Mở đầu đoạn trích."),
        "passageRichDoc": {
            "type": "doc",
            "content": [
                {"type": "paragraph", "content": [{"type": "text", "text": _nfd(quote_nfc)}]}
            ],
        },
        "sourceRef": {
            "quoteId": _nfd(quote_id_nfc),
            "expectedQuote": _nfd(quote_nfc),
            "expectedVersion": _nfd("bản_2"),
            "currentVersion": "bản_2",
        },
    }
    exam_uc9 = {
        "id": "e-uc9",
        "questions": [q_uc9],
        "quote": {
            "id": quote_id_nfc,
            "version": "bản_2",
            "text": "",
            "richDoc": {
                "type": "doc",
                "content": [
                    {"type": "paragraph", "content": [{"type": "text", "text": quote_nfc}]}
                ],
            },
        },
        "passages": [{"text": "Ngữ liệu phụ."}],
    }
    assert _audit_question_evidence_staleness(q_uc9, 1, "q-uc9", exam_uc9) is None
    full_uc9 = audit_export_preflight(exam_uc9)
    assert not any(w["code"] == "stale_quote_evidence" for w in full_uc9["warnings"])

    # Math scan: codeBlock & code mark ignored; normal paragraph text scanned
    q_code_ok = {
        "id": "q-code-ok",
        "type": "mcq",
        "stem": "Đọc đoạn mã sau:",
        "richDoc": {
            "type": "doc",
            "content": [
                {"type": "codeBlock", "content": [{"type": "text", "text": r"$\frac{1}{2"}]},
                {
                    "type": "paragraph",
                    "content": [
                        {"type": "text", "text": r"$a+b$", "marks": [{"type": "code"}]},
                        {"type": "text", "text": r"$\unbalanced{"},
                    ],
                },
            ],
        },
        "options": ["A", "B", "C", "D"],
        "answer": 0,
        "points": 1.0,
    }
    math_errors, _, _, _ = _validate_question_math(q_code_ok, 1, "q-code-ok", q_type="mcq")
    assert math_errors

    q_only_code = {
        "id": "q-only-code",
        "type": "mcq",
        "stem": "Kiểm tra code block:",
        "richDoc": {
            "type": "doc",
            "content": [
                {"type": "codeBlock", "content": [{"type": "text", "text": r"$\frac{1}{2"}]},
                {
                    "type": "paragraph",
                    "content": [
                        {
                            "type": "text",
                            "text": r"echo $HOME; $\frac{",
                            "marks": [{"type": "code"}],
                        },
                    ],
                },
            ],
        },
        "options": ["A", "B", "C", "D"],
        "answer": 0,
        "points": 1.0,
    }
    only_code_errors, _, _, _ = _validate_question_math(q_only_code, 1, "q-only-code", q_type="mcq")
    assert only_code_errors == []

    # passageText, passageRichDoc, optionDocs, and tables[*].rows doc scanned in preflight
    bad_cell_doc = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "content": [{"type": "mathInline", "attrs": {"latex": r"\frac{1}{"}}],
            }
        ],
    }
    bad_passage_exam = {
        "id": "e-bad-passage",
        "questions": [
            {
                "id": "qp1",
                "type": "mcq",
                "stem": "Câu hỏi đọc hiểu.",
                "passageText": r"Biểu thức lỗi $\frac{1}{2",
                "passageRichDoc": bad_cell_doc,
                "tables": [{"rows": [[{"doc": bad_cell_doc}]]}],
                "options": ["A", "B", "C", "D"],
                "optionDocs": [bad_cell_doc, None, None, None],
                "answer": 0,
                "points": 1.0,
            }
        ],
    }
    r_bad_passage = audit_export_preflight(bad_passage_exam)
    math_issues = [i for i in r_bad_passage["blockingIssues"] if i["code"] == "invalid_math"]
    assert len(math_issues) >= 4


# ---------------------------------------------------------------------------
# 2. cognitive_rubrics.py
# ---------------------------------------------------------------------------


def test_cognitive_rubrics_to_p100_decimal_q4_subjects_and_stem_level() -> None:
    assert _to_p100("0,25") == 25
    assert _to_p100("0.33") == 33

    for bad_val in ("NaN", "Inf", "-inf", float("nan"), float("inf")):
        with pytest.raises(AIError) as exc_info:
            _to_p100(bad_val)
        assert exc_info.value.code == "invalid_rubric"

    # Decimal pointsQ4 (1.6 Q4 = 0.40 pt; 1.32 Q4 = 0.33 pt) & step/content fields
    q_essay = {
        "id": "es1",
        "type": "tu_luan",
        "stem": "Trình bày khái niệm.",
        "pointsQ4": 3.0,  # 0.75 pt
        "rubric": [
            {"step": "Ý thứ nhất", "pointsQ4": 1.6},  # 0.40 pt
            {"content": "Ý thứ hai", "pointsQ4": 1.4},  # 0.35 pt
        ],
    }
    val = validate_open_essay_rubric(q_essay)
    assert val["ok"] is True
    assert val["rubricTotalPoints"] == pytest.approx(0.75)

    adjusted_q, summary = adjust_essay_rubric(
        q_essay,
        rubric_items=[
            {"step": "Bước 1", "pointsQ4": 1.32},  # 0.33 pt
            {"content": "Bước 2", "pointsQ4": 1.68},  # 0.42 pt
        ],
    )
    assert summary["ok"] is True
    assert summary["expectedPoints"] == pytest.approx(0.75)
    assert summary["rubricTotalPoints"] == pytest.approx(0.75)
    assert adjusted_q["pointsQ4"] == pytest.approx(3.0)

    # Subject resolution priority & word boundaries
    assert resolve_subject_key("Khoa học máy tính") == "tin_hoc"
    assert resolve_subject_key("Khoa học tự nhiên") == "khtn"
    assert resolve_subject_key("Thanh nhạc") == "chung"
    assert resolve_subject_key("An") == "chung"

    # Cognitive level: Nhận biết stem with connectives & multi-step explanation stays level 0
    q_recall = {
        "id": "rec1",
        "type": "tu_luan",
        "stem": "Nêu định nghĩa động lượng.",
        "explanation": "Nhắc lại công thức p = mv, sau đó ghi đơn vị, từ đó suy ra ý nghĩa vật lý.",
        "solutionSteps": [
            "Bước 1: Nêu phát biểu.",
            "Bước 2: Sau đó viết biểu thức p = mv.",
            "Bước 3: Từ đó suy ra đơn vị kg.m/s.",
        ],
    }
    cog = assess_cognitive_level(q_recall, subject="Vật lí", declared_level=0)
    assert cog["aligned"] is True
    assert cog["code"] == "ok"
    assert cog["suggestedLevel"] == 0


# ---------------------------------------------------------------------------
# 3. exam_planning.py
# ---------------------------------------------------------------------------


def test_exam_planning_nfc_types_and_two_track_reverse_matrix() -> None:
    assert infer_question_types(_nfd("Chỉ tự luận")) == ["essay"]
    assert infer_question_types(_nfd("10 câu trả lời ngắn")) == ["short"]
    assert infer_question_types(_nfd("Toàn bộ câu đúng–sai")) == ["truefalse"]
    assert infer_question_types(_nfd("Chỉ trắc nghiệm")) == ["mcq"]

    # Deterministic blueprint preserves NFC & truncates long topic <= 160
    long_topic = _nfd("Chủ đề kiểm tra học kì tổng hợp kiến thức trọng tâm " * 5)
    req = PlanRequest(
        request=long_topic,
        subject=_nfd("Vật lí"),
        grade=12,
        term=_nfd("Học kì 1"),
        consent=True,
    )
    bp = deterministic_exam_blueprint(req)
    assert len(bp["matrix"]) >= 1
    assert all(len(row["topic"]) <= 160 for row in bp["matrix"])
    assert all(unicodedata.is_normalized("NFC", row["topic"]) for row in bp["matrix"])

    # propose_structure normalizes NFD input & returns valid blueprint
    async def _fake_call(_system: str, _payload: dict[str, Any]) -> dict[str, Any]:
        slots = [{"topic": _nfd("Động lực học"), "type": "mcq", "level": i % 4} for i in range(4)]
        return {"content": json.dumps({"slots": slots, "notes": _nfd("Gợi ý"), "minutes": 45})}

    proposed = asyncio.run(propose_structure(req, _fake_call))
    assert unicodedata.is_normalized("NFC", proposed["metadata"]["title"])
    assert all(unicodedata.is_normalized("NFC", row["topic"]) for row in proposed["matrix"])

    # _infer_question_type: aliases + 4-bool list/tuple
    assert _infer_question_type(
        {"type": "choice", "options": ["A", "B", "C", "D"], "answer": 0}
    ) == ("mcq", False)
    assert _infer_question_type({"truthValues": (True, False, True, False)}) == (
        "truefalse",
        True,
    )
    assert _infer_question_type({"answer": [True, True, False, False]}) == (
        "truefalse",
        True,
    )

    # reverse_matrix: 2-track exam with choiceGroup inferred from matrix + NFD
    questions = [_mcq_question(f"m{i}", points=1.0, stem=f"Câu chung {i}") for i in range(1, 7)] + [
        _mcq_question(
            "a1",
            points=2.0,
            stem="Phân ban A câu 1",
            choice_group=_nfd("Phân ban A"),
        ),
        _mcq_question(
            "a2",
            points=2.0,
            stem="Phân ban A câu 2",
            choice_group=unicodedata.normalize("NFC", "phân ban a"),
        ),
        _mcq_question(
            "b1",
            points=2.0,
            stem="Phân ban B câu 1",
            choice_group=_nfd("Phân ban B"),
        ),
        _mcq_question(
            "b2",
            points=2.0,
            stem="Phân ban B câu 2",
            choice_group=unicodedata.normalize("NFC", "PHÂN BAN B"),
        ),
    ]
    rev = reverse_matrix(
        {
            "title": _nfd("Đề phân ban"),
            "questions": questions,
            "matrix": {
                "rows": [
                    {"topic": _nfd("Chung"), "type": "mcq", "count": 6, "points": 6.0},
                    {
                        "topic": _nfd("Phân ban A"),
                        "type": "mcq",
                        "count": 2,
                        "points": 4.0,
                        "choiceGroup": _nfd("Phân ban A"),
                    },
                    {
                        "topic": _nfd("Phân ban B"),
                        "type": "mcq",
                        "count": 2,
                        "points": 4.0,
                        "choiceGroup": _nfd("Phân ban B"),
                    },
                ]
            },
        }
    )
    assert rev["totalPoints"] == pytest.approx(10.0)
    assert rev["countedQuestions"] == 8


# ---------------------------------------------------------------------------
# 4. matrix_templates.py & matrix_row_details.py
# ---------------------------------------------------------------------------


def test_matrix_templates_decimal_aliases_padding_auto_totals_and_row_details(
    tmp_path: Path,
) -> None:
    # _strict_decimal_points allows 0.33 & 0.34, rejects 0.03; pads 3->4 when targets[3] == 0
    row_33 = MatrixTemplateRow(
        topic="Hàm số",
        type="choice",
        targets=[1, 1, 1, 0],
        pointsByLevel=[0.33, 0.33, 0.34],
    )
    assert row_33.type == "mcq"
    assert len(row_33.pointsByLevel or []) == 4
    assert row_33.pointsByLevel is not None and row_33.pointsByLevel[3] is None

    row_pt33 = MatrixTemplateRow(
        topic="Số học",
        type="mcq",
        targets=[1, 0, 0, 0],
        points=0.33,
    )
    assert row_pt33.points == pytest.approx(0.33)

    with pytest.raises(ValidationError):
        MatrixTemplateRow(topic="Sai điểm", type="mcq", targets=[1, 0, 0, 0], points=0.03)

    with pytest.raises(ValidationError):
        MatrixTemplateRow(topic="Sai loại", type="fill", targets=[1, 0, 0, 0], points=1.0)

    # 3-element pointsByLevelQ4 padded with [None] when 4-level targets end in 0
    row_q4 = MatrixTemplateRow(
        topic="Hình học",
        type="true-false",
        targets=[1, 1, 0, 0],
        pointsByLevelQ4=[4, 4, None],
    )
    assert row_q4.type == "truefalse"
    assert row_q4.pointsByLevelQ4 == [4, 4, None, None]

    # Single-track and multi-track with auto cell (cell_p100 is None) must reach 10.00 / 40 Q4
    single_auto = [
        MatrixTemplateRow(
            topic="Phần chung đơn",
            type="mcq",
            targets=[2, 2, 0, 0],
            pointsByLevel=[1.0, None, None, None],
        )
    ]
    assert _compute_totals(single_auto) == (4, 40)
    assert _exact_total_points_from_rows(
        [r.model_dump(exclude_none=True) for r in single_auto], 0
    ) == pytest.approx(10.0)

    tpl = MatrixTemplateCreate(
        name="Ma trận 10 điểm có ô tự chia",
        subject="Vật lí",
        grade="12",
        rows=[
            MatrixTemplateRow(
                topic="Phần chung",
                type="mcq",
                targets=[3, 3, 0, 0],
                pointsByLevel=[1.0, None, None, None],
            ),
            MatrixTemplateRow(
                topic="Tự chọn 1",
                type="essay",
                targets=[1, 1, 0, 0],
                pointsByLevel=[1.0, None, None, None],
                choiceGroup="Nhánh 1",
            ),
            MatrixTemplateRow(
                topic="Tự chọn 2",
                type="tu_luan",
                targets=[1, 1, 0, 0],
                pointsByLevel=[1.0, None, None, None],
                choiceGroup="Nhánh 2",
            ),
        ],
    )
    assert _compute_totals(tpl.rows) == (8, 40)
    assert _exact_total_points_from_rows(
        [r.model_dump(exclude_none=True) for r in tpl.rows], 0
    ) == pytest.approx(10.0)

    # Endpoint check rejecting 0.03 with 422 and accepting 0.33/0.34
    db_file = tmp_path / "tpl.db"
    app = FastAPI()
    install_matrix_templates(app, lambda: sqlite3.connect(str(db_file)))
    client = TestClient(app)
    bad_resp = client.post(
        "/api/matrix-templates",
        json={
            "name": "Bad 0.03",
            "subject": "Toán",
            "grade": "12",
            "rows": [{"topic": "X", "type": "mcq", "targets": [1, 0, 0, 0], "points": 0.03}],
        },
    )
    assert bad_resp.status_code == 422
    ok_resp = client.post(
        "/api/matrix-templates",
        json={
            "name": "Hợp lệ 0.33/0.34",
            "subject": "Toán",
            "grade": "12",
            "rows": [
                {
                    "topic": "Hàm số",
                    "type": "choice",
                    "targets": [1, 1, 1, 0],
                    "pointsByLevel": [0.33, 0.33, 0.34],
                }
            ],
        },
    )
    assert ok_resp.status_code == 201
    assert ok_resp.json()["total_points"] == pytest.approx(1.0)

    # MatrixRowDetails NFC & recursive list/tuple subLevels
    details = MatrixRowDetails(
        chapter=_nfd("Chương 1: Động học"),
        requirements=[_nfd("Trình bày chuyển động thẳng.")],
        subLevels=[[1, 1, 0, 0], (0, 1, 1, 0)],
    )
    assert unicodedata.is_normalized("NFC", details.chapter)
    assert unicodedata.is_normalized("NFC", details.requirements[0])
    assert details.subLevels == ((1, 1, 0, 0), (0, 1, 1, 0))

    with pytest.raises(ValidationError):
        MatrixRowDetails(subLevels=[[0, 1, 1, 2], 1])  # type: ignore[list-item]


# ---------------------------------------------------------------------------
# 5. mixed_questions.py & matrix_agent.py
# ---------------------------------------------------------------------------


def test_mixed_and_matrix_batches_capacity_and_decode_answer() -> None:
    max_items = MAX_MATRIX_QUESTIONS * 2
    assert max_items == 120

    draft_items = tuple(
        {
            "stem": f"Câu hỏi số {i}",
            "options": ("A", "B", "C", "D"),
            "answer": 0,
            "explanation": "Giải thích chi tiết cho đáp án đúng.",
            "solutionSteps": [
                "Xác định dữ kiện và yêu cầu trong đề bài mẫu.",
                "Đối chiếu dữ kiện, tính toán và kết luận.",
            ],
            "evidenceIds": (0,),
        }
        for i in range(max_items)
    )
    mixed_items = tuple(
        {
            "stem": f"Câu hỏi hỗn hợp số {i}",
            "options": ("A", "B", "C", "D"),
            "answer": "0",
            "explanation": "Giải thích chi tiết cho đáp án đúng.",
            "solutionSteps": [
                "Xác định dữ kiện và yêu cầu trong đề bài mẫu.",
                "Đối chiếu dữ kiện, tính toán và kết luận.",
            ],
            "rubric": ({"text": "Chọn đúng đáp án.", "points": 0.25},),
            "evidenceIds": (0,),
        }
        for i in range(max_items)
    )
    assert len(DraftBatch(questions=draft_items).questions) == max_items
    assert len(MixedDraftBatch(questions=mixed_items).questions) == max_items

    with pytest.raises(ValidationError):
        DraftBatch(questions=draft_items + (draft_items[0],))
    with pytest.raises(ValidationError):
        MixedDraftBatch(questions=mixed_items + (mixed_items[0],))

    # decode_answer normalizes aliases
    assert decode_answer("choice", "1") == 1
    assert decode_answer("true-false", "1010") == (True, False, True, False)
    assert decode_answer("shortanswer", "42") == "42"
    assert decode_answer("tu_luan", "") is None

    # Unknown kind raises AIError("invalid_answer"), not KeyError
    for unknown_kind in ("fill", 123):
        with pytest.raises(AIError) as exc_info:
            decode_answer(unknown_kind, "x")
        assert exc_info.value.code == "invalid_answer"

    # uncertain + blank or unsure text returns None
    assert decode_answer("mcq", "   ", uncertain=True) is None
    assert decode_answer("short", "không rõ", uncertain=True) is None
    assert decode_answer("truefalse", "", uncertain=True) is None
    # uncertain + concrete valid answer still parses cleanly
    assert decode_answer("mcq", "2", uncertain=True) == 2
