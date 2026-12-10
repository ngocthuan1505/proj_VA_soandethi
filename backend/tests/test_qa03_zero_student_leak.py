"""Kiểm thử QA03: chặn tuyệt đối rò đáp án và ghi chú giáo viên trên mọi đầu ra học sinh.

Bẫy bằng các chuỗi canary duy nhất trong toàn bộ trường nhạy cảm (đáp án, lời giải,
explanationDoc, solutionSteps, barem, independentCheck, comments/teacherNote/graderNote,
draftWarnings, chat/history/apiKey/answerKey...) và kiểm chứng:
- Bản giáo viên giữ đầy đủ nội dung chấm/đối chiếu theo thiết kế;
- Bản học sinh đạt 0 rò rỉ trên tất cả kênh đầu ra:
  1. redact_exam_for_student / _scrub_student_exam / export_student_exam_html / answer-key 403
  2. HTML (exam_html)
  3. DOCX (export_docx & export_file — quét mọi XML trong gói .docx)
  4. PDF (export_file format="pdf" — trích xuất văn bản thật bằng pypdf.PdfReader)
  5. TEX (export_exam_latex & POST /api/export/latex)
  6. ZIP bộ mã đề (export_variant_pack: HOC_SINH/* tách sạch khỏi GIAO_VIEN/*)
  7. Phiếu OMR / QR trống học sinh (render_omr_sheet_html & export_omr_sheet HTML/PDF)
  8. Chia sẻ snapshot JSON/HTML (snapshot & /api/share -> /s/{token}, /api/share/read/{token})
  9. Giao đề phòng thi học sinh (_build_student_delivery)
"""

from __future__ import annotations

import io
import json
import zipfile
from copy import deepcopy
from pathlib import Path
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from pypdf import PdfReader

from mach_backend.ai_contract import AIError
from mach_backend.exam_rooms import _build_student_delivery, _scrub_student_exam
from mach_backend.exam_spec_export import (
    export_student_exam_html,
    redact_exam_for_student,
    validate_and_normalize_answer_key,
)
from mach_backend.latex_export import (
    _sanitize_exam_for_student as latex_sanitize_student,
)
from mach_backend.latex_export import (
    export_exam_latex,
)
from mach_backend.local_documents import (
    _sanitize_exam_for_student as local_sanitize_student,
)
from mach_backend.local_documents import (
    chrome_path,
    exam_html,
    export_file,
    export_variant_pack,
)
from mach_backend.local_workspace import create_app
from mach_backend.omr_sheet import (
    OmrSheetRequest,
    export_omr_sheet,
    render_omr_sheet_html,
)
from mach_backend.share_snapshot import snapshot
from mach_backend.word_export import (
    _sanitize_exam_for_student as word_sanitize_student,
)
from mach_backend.word_export import (
    export_docx,
)

ORIGIN = {"Origin": "http://testserver"}


def _tiptap_paragraph(text: str) -> dict[str, Any]:
    return {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "content": [{"type": "text", "text": text}],
            }
        ],
    }


def _canary_exam_and_tokens() -> tuple[dict[str, Any], list[str], dict[str, str]]:
    """Tạo đề đầy đủ 4 dạng câu hỏi gắn chuỗi canary vào toàn bộ trường nhạy cảm."""
    c: dict[str, str] = {
        # Top-level secrets
        "top_chat": "QA03CANARYTOPCHAT9001",
        "top_history": "QA03CANARYTOPHIST9002",
        "top_undo": "QA03CANARYTOPUNDO9003",
        "top_redo": "QA03CANARYTOPREDO9004",
        "top_aiconfig": "QA03CANARYTOPAICFG9005",
        "top_apikey": "QA03CANARYTOPKEY9006",
        "top_secret": "QA03CANARYTOPSEC9007",
        "top_token": "QA03CANARYTOPTOK9008",
        "top_notes": "QA03CANARYTOPNOTE9009",
        "top_comments": "QA03CANARYTOPCMTS9010",
        "top_comment": "QA03CANARYTOPCMT9011",
        "top_teacher_note": "QA03CANARYTOPTCHR9012",
        "top_review_notes": "QA03CANARYTOPREV9013",
        "top_grader_note": "QA03CANARYTOPGRD9014",
        "top_draft_warn": "QA03CANARYTOPWARN9015",
        "top_ai_notes": "QA03CANARYTOPAIN9016",
        "top_ai_pending_patch": "QA03CANARYTOPPATCH9019",
        "top_ai_plan": "QA03CANARYTOPPLAN9020",
        "top_ai_clarification": "QA03CANARYTOPCLAR9021",
        "top_active_ai_job": "QA03CANARYTOPJOB9022",
        "top_marking": "QA03CANARYTOPMARK9017",
        "top_answer_key": "QA03CANARYTOPANSK9018",
        # MCQ 1 secrets
        "mcq1_expl": "QA03CANARYMCQ1EXPL9101",
        "mcq1_step": "QA03CANARYMCQ1STEP9102",
        "mcq1_steps_doc": "QA03CANARYMCQ1SDOC9120",
        "mcq1_sol_doc": "QA03CANARYMCQ1SOLDOC9121",
        "mcq1_sol": "QA03CANARYMCQ1SOL9103",
        "mcq1_rubric": "QA03CANARYMCQ1RUB9104",
        "mcq1_ind_sol": "QA03CANARYMCQ1INDSOL9105",
        "mcq1_ind_reason": "QA03CANARYMCQ1INDREA9106",
        "mcq1_ind_verdict": "QA03CANARYMCQ1INDVRD9107",
        "mcq1_evidence": "QA03CANARYMCQ1EVID9108",
        "mcq1_check": "QA03CANARYMCQ1CHK9109",
        "mcq1_approval": "QA03CANARYMCQ1APP9110",
        "mcq1_comments": "QA03CANARYMCQ1CMTS9111",
        "mcq1_comment": "QA03CANARYMCQ1CMT9112",
        "mcq1_teacher_note": "QA03CANARYMCQ1TCHR9113",
        "mcq1_review_notes": "QA03CANARYMCQ1REV9114",
        "mcq1_grader_note": "QA03CANARYMCQ1GRD9115",
        "mcq1_draft_warn": "QA03CANARYMCQ1WARN9116",
        "mcq1_ai_notes": "QA03CANARYMCQ1AIN9117",
        "mcq1_verification": "QA03CANARYMCQ1VER9118",
        "mcq1_underscore": "QA03_CANARY_UNDER_9119",
        # MCQ 2 secrets
        "mcq2_expl": "QA03CANARYMCQ2EXPL9201",
        "mcq2_ind_reason": "QA03CANARYMCQ2INDREA9202",
        # True/False secrets
        "tf_expl": "QA03CANARYTFEXPL9301",
        "tf_step": "QA03CANARYTFSTEP9302",
        "tf_ind_sol": "QA03CANARYTFINDSOL9303",
        "tf_ind_reason": "QA03CANARYTFINDREA9304",
        "tf_ind_verdict": "QA03CANARYTFINDVRD9305",
        "tf_teacher_note": "QA03CANARYTFTCHR9306",
        # Short answer secrets
        "short_ans": "QA03CANARYSHORTANS9401",
        "short_expl": "QA03CANARYSHORTEXPL9402",
        "short_ind_ans": "QA03CANARYSHORTINDA9403",
        "short_ind_sol": "QA03CANARYSHORTINDS9404",
        "short_grader_note": "QA03CANARYSHORTGRD9405",
        # Essay secrets
        "essay_expl": "QA03CANARYESSAYEXPL9501",
        "essay_rubric_1": "QA03CANARYESSAYRUB19502",
        "essay_rubric_2": "QA03CANARYESSAYRUB29503",
        "essay_sol": "QA03CANARYESSAYSOL9504",
        "essay_step": "QA03CANARYESSAYSTEP9505",
        "essay_ind_sol": "QA03CANARYESSAYINDS9506",
        "essay_ind_reason": "QA03CANARYESSAYINDR9507",
        "essay_comments": "QA03CANARYESSAYCMT9508",
    }

    q1_id = str(uuid4())
    q2_id = str(uuid4())
    q3_id = str(uuid4())
    q4_id = str(uuid4())
    q5_id = str(uuid4())

    exam: dict[str, Any] = {
        "id": str(uuid4()),
        "revision": 3,
        "title": "Đề kiểm tra giữa kì I — Kiểm định bảo mật học sinh",
        "school": "Trường THPT Chu Văn An",
        "subject": "Toán",
        "grade": "10",
        "minutes": 45,
        # Top-level secrets
        "chat": [{"role": "user", "text": c["top_chat"]}],
        "history": [{"note": c["top_history"]}],
        "undo": [{"note": c["top_undo"]}],
        "redo": [{"note": c["top_redo"]}],
        "aiConfig": {"note": c["top_aiconfig"]},
        "apiKey": c["top_apikey"],
        "secret": c["top_secret"],
        "token": c["top_token"],
        "notes": c["top_notes"],
        "comments": [c["top_comments"]],
        "comment": c["top_comment"],
        "teacherNote": c["top_teacher_note"],
        "reviewNotes": [c["top_review_notes"]],
        "graderNote": c["top_grader_note"],
        "isDraft": True,
        "draftWarnings": [
            {
                "code": "manual_review",
                "message": c["top_draft_warn"],
                "questionIndex": 1,
            }
        ],
        "aiNotes": c["top_ai_notes"],
        "aiPendingPatch": {"proposedExplanation": c["top_ai_pending_patch"]},
        "aiPlan": {"steps": [c["top_ai_plan"]]},
        "aiClarification": {"prompt": c["top_ai_clarification"]},
        "activeAIJob": {"jobId": c["top_active_ai_job"]},
        "markingGuidance": c["top_marking"],
        "answerKey": {"summary": c["top_answer_key"]},
        "questions": [
            {
                "id": q1_id,
                "v": 2,
                "type": "mcq",
                "level": "Nhận biết",
                "topic": "Mệnh đề và tập hợp",
                "points": 2.0,
                "stem": "Giá trị của biểu thức $2x + 1$ tại $x = 3$ là bao nhiêu?",
                "options": ["5", "6", "7", "8"],
                "answer": 2,
                "answerKnown": True,
                "explanation": f"{c['mcq1_expl']} {c['mcq1_underscore']}",
                "explanationDoc": _tiptap_paragraph(f"{c['mcq1_expl']} {c['mcq1_underscore']}"),
                "solution": c["mcq1_sol"],
                "solutionDoc": _tiptap_paragraph(c["mcq1_sol_doc"]),
                "solutionSteps": [c["mcq1_step"]],
                "solutionStepsDoc": _tiptap_paragraph(c["mcq1_steps_doc"]),
                "rubric": [{"text": c["mcq1_rubric"], "points": 2.0}],
                "independentCheck": {
                    "verdict": "match",
                    "model": "gemini-independent-audit",
                    "answer": 2,
                    "solution": c["mcq1_ind_sol"],
                    "reason": c["mcq1_ind_reason"],
                    "optionVerdicts": [
                        f"Sai {c['mcq1_ind_verdict']}",
                        "Sai",
                        "Đúng",
                        "Sai",
                    ],
                },
                "evidence": [{"quote": c["mcq1_evidence"]}],
                "check": {"notes": c["mcq1_check"], "status": "approved", "version": 2},
                "approval": {"status": "approved", "version": 2, "name": c["mcq1_approval"]},
                "comments": [c["mcq1_comments"]],
                "comment": c["mcq1_comment"],
                "teacherNote": c["mcq1_teacher_note"],
                "reviewNotes": [c["mcq1_review_notes"]],
                "graderNote": c["mcq1_grader_note"],
                "draftWarnings": [{"code": "q_warn", "message": c["mcq1_draft_warn"]}],
                "isDraft": True,
                "aiNotes": c["mcq1_ai_notes"],
                "verification": {"note": c["mcq1_verification"]},
            },
            {
                "id": q2_id,
                "v": 1,
                "type": "mcq",
                "level": "Thông hiểu",
                "topic": "Mệnh đề và tập hợp",
                "points": 2.0,
                "stem": "Nghiệm của phương trình $x - 4 = 0$ là gì?",
                "options": ["1", "2", "3", "4"],
                "answer": 3,
                "answerKnown": True,
                "explanation": c["mcq2_expl"],
                "explanationDoc": _tiptap_paragraph(c["mcq2_expl"]),
                "independentCheck": {
                    "verdict": "match",
                    "answer": 3,
                    "reason": c["mcq2_ind_reason"],
                },
            },
            {
                "id": q3_id,
                "v": 1,
                "type": "truefalse",
                "level": "Thông hiểu",
                "topic": "Bất phương trình",
                "points": 2.0,
                "stem": "Xét tính đúng sai của bốn mệnh đề sau:",
                "options": [
                    "Số 2 là số nguyên tố.",
                    "Số 9 là số nguyên tố.",
                    "Tổng các góc trong tam giác bằng 180 độ.",
                    "Hình vuông có năm cạnh.",
                ],
                "truthValues": [True, False, True, False],
                "answerKnown": True,
                "explanation": c["tf_expl"],
                "explanationDoc": _tiptap_paragraph(c["tf_expl"]),
                "solutionSteps": [c["tf_step"]],
                "independentCheck": {
                    "verdict": "match",
                    "answer": [True, False, True, False],
                    "solution": c["tf_ind_sol"],
                    "reason": c["tf_ind_reason"],
                    "optionVerdicts": [c["tf_ind_verdict"], "Sai", "Đúng", "Sai"],
                },
                "teacherNote": c["tf_teacher_note"],
            },
            {
                "id": q4_id,
                "v": 1,
                "type": "short",
                "level": "Vận dụng",
                "topic": "Hàm số",
                "points": 1.5,
                "stem": "Điền kết quả rút gọn của biểu thức vào ô trả lời ngắn.",
                "answerText": c["short_ans"],
                "answerKnown": True,
                "explanation": c["short_expl"],
                "explanationDoc": _tiptap_paragraph(c["short_expl"]),
                "independentCheck": {
                    "verdict": "match",
                    "answer": c["short_ind_ans"],
                    "solution": c["short_ind_sol"],
                },
                "graderNote": c["short_grader_note"],
            },
            {
                "id": q5_id,
                "v": 1,
                "type": "essay",
                "level": "Vận dụng cao",
                "topic": "Tự luận tổng hợp",
                "points": 2.5,
                "stem": "Trình bày lời giải chi tiết bài toán tối ưu khoảng cách.",
                "explanation": c["essay_expl"],
                "explanationDoc": _tiptap_paragraph(c["essay_expl"]),
                "solution": c["essay_sol"],
                "solutionSteps": [c["essay_step"]],
                "rubric": [
                    {"text": c["essay_rubric_1"], "points": 1.25},
                    {"text": c["essay_rubric_2"], "points": 1.25},
                ],
                "independentCheck": {
                    "verdict": "match",
                    "solution": c["essay_ind_sol"],
                    "reason": c["essay_ind_reason"],
                },
                "comments": [c["essay_comments"]],
            },
        ],
    }

    return exam, list(c.values()), c


def _assert_zero_canaries(content: str, canaries: list[str], *, channel: str) -> None:
    """Khẳng định 0 chuỗi canary (kể cả dạng escape LaTeX \\_) xuất hiện trong đầu ra."""
    leaked: list[str] = []
    for token in canaries:
        if token in content or token.replace("_", r"\_") in content:
            leaked.append(token)
    assert not leaked, f"Phát hiện rò rỉ canary tại kênh [{channel}]: {leaked}"


def _read_all_docx_xml(docx_bytes: bytes) -> str:
    """Đọc toàn bộ tệp XML/text bên trong gói .docx để đảm bảo không rò ở bất kỳ part nào."""
    parts: list[str] = []
    with zipfile.ZipFile(io.BytesIO(docx_bytes)) as zf:
        for name in zf.namelist():
            if name.endswith((".xml", ".rels")):
                parts.append(zf.read(name).decode("utf-8", errors="ignore"))
    return "\n".join(parts)


def _extract_pdf_text(pdf_bytes: bytes) -> str:
    reader = PdfReader(io.BytesIO(pdf_bytes))
    assert len(reader.pages) >= 1
    return "\n".join((page.extract_text() or "") for page in reader.pages)


def test_qa03_redaction_helpers_student_html_and_answer_key_guard():
    exam, canaries, _ = _canary_exam_and_tokens()
    snapshot_before = deepcopy(exam)

    # 1) redact_exam_for_student không đột biến đề gốc và xóa sạch toàn bộ trường bí mật
    redacted = redact_exam_for_student(exam)
    assert exam == snapshot_before
    raw_redacted = json.dumps(redacted, ensure_ascii=False)
    _assert_zero_canaries(raw_redacted, canaries, channel="redact_exam_for_student")
    for forbidden_top in (
        "chat",
        "history",
        "undo",
        "redo",
        "aiConfig",
        "apiKey",
        "secret",
        "token",
        "notes",
        "comments",
        "comment",
        "teacherNote",
        "reviewNotes",
        "graderNote",
        "draftWarnings",
        "isDraft",
        "aiNotes",
        "aiPendingPatch",
        "aiPlan",
        "aiClarification",
        "activeAIJob",
        "markingGuidance",
        "answerKey",
    ):
        assert forbidden_top not in redacted
    for q in redacted["questions"]:
        assert q["answer"] is None
        assert q["answerKnown"] is False
        for forbidden_q in (
            "answerText",
            "truthValues",
            "explanation",
            "explanationDoc",
            "solution",
            "solutionDoc",
            "solutionSteps",
            "solutionStepsDoc",
            "rubric",
            "independentCheck",
            "evidence",
            "check",
            "approval",
            "comments",
            "comment",
            "teacherNote",
            "reviewNotes",
            "graderNote",
            "draftWarnings",
            "isDraft",
            "aiNotes",
            "verification",
        ):
            assert forbidden_q not in q

    # 2) _scrub_student_exam gọi độc lập vẫn xóa sạch 100% canary
    standalone = deepcopy(exam)
    _scrub_student_exam(standalone)
    _assert_zero_canaries(
        json.dumps(standalone, ensure_ascii=False),
        canaries,
        channel="_scrub_student_exam",
    )
    for q in standalone["questions"]:
        assert q["answer"] is None
        assert q["answerKnown"] is False

    # 2b) Các hàm sanitize nội bộ của local_documents / word_export / latex_export cũng đạt 0 canary
    for name, fn in (
        ("local_documents._sanitize_exam_for_student", local_sanitize_student),
        ("word_export._sanitize_exam_for_student", word_sanitize_student),
        ("latex_export._sanitize_exam_for_student", latex_sanitize_student),
    ):
        cleaned_copy = fn(exam)
        _assert_zero_canaries(
            json.dumps(cleaned_copy, ensure_ascii=False),
            canaries,
            channel=name,
        )

    # 3) export_student_exam_html không rò bất kỳ canary nào nhưng giữ đủ câu hỏi
    student_spec_html = export_student_exam_html(exam)
    _assert_zero_canaries(student_spec_html, canaries, channel="export_student_exam_html")
    assert "Nghiệm của phương trình" in student_spec_html
    assert "Trình bày lời giải chi tiết bài toán tối ưu khoảng cách" in student_spec_html

    # 4) validate_and_normalize_answer_key từ chối teacher=False bằng 403 teacher_only
    with pytest.raises(AIError) as exc_info:
        validate_and_normalize_answer_key(exam, teacher=False)
    assert exc_info.value.code == "teacher_only"
    assert exc_info.value.http_status == 403

    # 5) _build_student_delivery cho phòng thi online xóa sạch 100% canary
    delivered, delivery_map, variant_code = _build_student_delivery(
        exam,
        shuffle_questions=True,
        shuffle_options=True,
        variant_offset=1,
        variant_config={},
    )
    assert variant_code == "102"
    assert len(delivery_map["questionOrder"]) == 5
    _assert_zero_canaries(
        json.dumps(delivered, ensure_ascii=False),
        canaries,
        channel="exam_rooms._build_student_delivery",
    )


def test_qa03_html_export_teacher_vs_student():
    exam, canaries, c = _canary_exam_and_tokens()
    draft_warnings = [{"code": "manual_review", "message": c["top_draft_warn"], "questionIndex": 1}]

    teacher_html = exam_html(
        exam,
        True,
        "http://testserver",
        is_draft=True,
        draft_warnings=draft_warnings,
    )
    for expected in (
        c["mcq1_expl"],
        c["mcq1_step"],
        c["mcq1_steps_doc"],
        c["mcq1_ind_sol"],
        c["mcq1_ind_reason"],
        c["mcq1_ind_verdict"],
        c["short_ans"],
        c["essay_rubric_1"],
        c["essay_rubric_2"],
        c["top_draft_warn"],
    ):
        assert expected in teacher_html, f"Bản giáo viên HTML thiếu {expected}"

    student_html = exam_html(
        exam,
        False,
        "http://testserver",
        is_draft=True,
        draft_warnings=draft_warnings,
    )
    _assert_zero_canaries(student_html, canaries, channel="exam_html(teacher=False)")
    assert 'class="answer"' not in student_html
    assert 'class="independent-check' not in student_html
    assert 'class="draft-banner"' not in student_html
    assert 'class="question-draft-note"' not in student_html
    assert "Giá trị của biểu thức" in student_html
    assert "Trình bày lời giải chi tiết bài toán tối ưu khoảng cách" in student_html


def test_qa03_docx_export_teacher_vs_student(tmp_path: Path):
    exam, canaries, c = _canary_exam_and_tokens()
    draft_warnings = [{"code": "manual_review", "message": c["top_draft_warn"], "questionIndex": 1}]

    teacher_docx_bytes = export_docx(
        exam,
        True,
        chrome_path(),
        is_draft=True,
        draft_warnings=draft_warnings,
    )
    student_docx_bytes = export_docx(
        exam,
        False,
        chrome_path(),
        is_draft=True,
        draft_warnings=draft_warnings,
    )

    teacher_xml = _read_all_docx_xml(teacher_docx_bytes)
    for expected in (
        c["mcq1_expl"],
        c["mcq1_step"],
        c["mcq1_steps_doc"],
        c["mcq1_ind_sol"],
        c["mcq1_ind_reason"],
        c["short_ans"],
        c["essay_rubric_1"],
        c["top_draft_warn"],
    ):
        assert expected in teacher_xml, f"Bản giáo viên DOCX thiếu {expected}"

    student_xml = _read_all_docx_xml(student_docx_bytes)
    _assert_zero_canaries(student_xml, canaries, channel="export_docx(teacher=False)")
    assert "Trình bày lời giải chi tiết bài toán tối ưu khoảng cách" in student_xml

    # Kiểm tra qua export_file(..., format="docx")
    exported_student = export_file(
        {
            "type": "exam",
            "exam": exam,
            "format": "docx",
            "teacher": False,
            "isDraft": True,
            "draftWarnings": draft_warnings,
        },
        tmp_path / "via_export_file",
        "http://testserver",
    )
    student_file_xml = _read_all_docx_xml(
        (tmp_path / "via_export_file" / exported_student["filename"]).read_bytes()
    )
    _assert_zero_canaries(student_file_xml, canaries, channel="export_file(docx, teacher=False)")


def test_qa03_pdf_export_teacher_vs_student(tmp_path: Path):
    if not chrome_path():
        pytest.skip("Máy không có Chrome/Edge để xuất PDF thật.")

    exam, canaries, c = _canary_exam_and_tokens()
    draft_warnings = [{"code": "manual_review", "message": c["top_draft_warn"], "questionIndex": 1}]

    teacher_res = export_file(
        {
            "type": "exam",
            "exam": exam,
            "format": "pdf",
            "teacher": True,
            "isDraft": True,
            "draftWarnings": draft_warnings,
        },
        tmp_path / "pdf_teacher",
        "http://testserver",
    )
    student_res = export_file(
        {
            "type": "exam",
            "exam": exam,
            "format": "pdf",
            "teacher": False,
            "isDraft": True,
            "draftWarnings": draft_warnings,
        },
        tmp_path / "pdf_student",
        "http://testserver",
    )

    teacher_pdf_text = _extract_pdf_text(
        (tmp_path / "pdf_teacher" / teacher_res["filename"]).read_bytes()
    )
    for expected in (
        c["mcq1_expl"],
        c["mcq1_step"],
        c["mcq1_steps_doc"],
        c["short_ans"],
        c["essay_rubric_1"],
        c["top_draft_warn"],
    ):
        assert expected in teacher_pdf_text, f"Bản giáo viên PDF thiếu {expected}"

    student_pdf_text = _extract_pdf_text(
        (tmp_path / "pdf_student" / student_res["filename"]).read_bytes()
    )
    _assert_zero_canaries(student_pdf_text, canaries, channel="export_file(pdf, teacher=False)")
    assert "Nghiệm của phương trình" in student_pdf_text


def test_qa03_tex_export_teacher_vs_student_and_http_route(tmp_path: Path):
    exam, canaries, c = _canary_exam_and_tokens()

    teacher_tex = export_exam_latex(exam, teacher=True)
    for expected in (
        c["mcq1_expl"],
        c["mcq1_step"],
        c["mcq1_steps_doc"],
        c["mcq1_ind_sol"],
        c["mcq1_ind_reason"],
        c["short_ans"],
        c["essay_rubric_1"],
        c["essay_rubric_2"],
    ):
        assert expected in teacher_tex, f"Bản giáo viên TEX thiếu {expected}"

    student_tex = export_exam_latex(exam, teacher=False)
    _assert_zero_canaries(student_tex, canaries, channel="export_exam_latex(teacher=False)")
    assert "Trình bày lời giải chi tiết bài toán tối ưu khoảng cách" in student_tex

    # Kiểm tra qua tuyến HTTP thật
    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        res_tex = client.post(
            "/api/export/latex",
            json={"exam": exam, "teacher": False, "format": "tex"},
        )
        assert res_tex.status_code == 200, res_tex.text
        _assert_zero_canaries(res_tex.text, canaries, channel="POST /api/export/latex (tex)")

        res_json = client.post(
            "/api/export/latex",
            json={"exam": exam, "teacher": False, "format": "json"},
        )
        assert res_json.status_code == 200, res_json.text
        _assert_zero_canaries(
            res_json.json()["latex"], canaries, channel="POST /api/export/latex (json)"
        )

        # Tuyến đáp án/barem phải chặn học sinh bằng 403
        res_denied = client.post(
            "/api/exports/answer-key-rubric",
            json={"exam": exam, "teacher": False, "audience": "student", "format": "html"},
        )
        assert res_denied.status_code == 403
        denied_body = res_denied.json()
        denied_code = denied_body.get("code") or (denied_body.get("detail") or {}).get("code")
        assert denied_code == "teacher_only"


def test_qa03_variant_pack_zip_separates_student_and_teacher(tmp_path: Path):
    exam, canaries, c = _canary_exam_and_tokens()
    mcq_ids = [exam["questions"][0]["id"], exam["questions"][1]["id"]]
    draft_warnings = [{"code": "manual_review", "message": c["top_draft_warn"], "questionIndex": 1}]

    formats_to_test = ["html", "docx"]
    if chrome_path():
        formats_to_test.append("pdf")

    for fmt in formats_to_test:
        out_dir = tmp_path / f"pack_{fmt}"
        result = export_variant_pack(
            {
                "exam": exam,
                "questionIds": mcq_ids,
                "shuffleOptions": True,
                "format": fmt,
                "draftWarnings": draft_warnings,
            },
            out_dir,
            "http://testserver",
        )
        zip_path = out_dir / result["filename"]
        with zipfile.ZipFile(zip_path) as zf:
            names = zf.namelist()
            student_entries = [n for n in names if n.startswith("HOC_SINH/")]
            teacher_entries = [n for n in names if n.startswith("GIAO_VIEN/")]
            assert len(student_entries) >= 2
            assert teacher_entries == ["GIAO_VIEN/Doi_chieu_dap_an.html"]
            assert set(names) == set(student_entries) | set(teacher_entries)

            for entry in student_entries:
                raw = zf.read(entry)
                if fmt == "html":
                    content = raw.decode("utf-8")
                elif fmt == "docx":
                    content = _read_all_docx_xml(raw)
                else:
                    content = _extract_pdf_text(raw)
                _assert_zero_canaries(content, canaries, channel=f"variant_pack:{fmt}:{entry}")

            teacher_key_html = zf.read("GIAO_VIEN/Doi_chieu_dap_an.html").decode("utf-8")
            assert c["short_ans"] in teacher_key_html
            assert c["top_draft_warn"] in teacher_key_html


def test_qa03_omr_blank_student_sheet_and_teacher_key(tmp_path: Path):
    exam, canaries, _ = _canary_exam_and_tokens()

    student_omr_html, counts = render_omr_sheet_html(exam, teacher=False, variant_code="205")
    assert counts["mcq"] == 2
    assert counts["truefalse"] == 1
    assert counts["short"] == 1
    _assert_zero_canaries(student_omr_html, canaries, channel="render_omr_sheet_html(student)")
    assert 'data-filled="true"' not in student_omr_html
    assert "omr-bubble filled" not in student_omr_html
    assert "Bản đáp án giáo viên" not in student_omr_html
    assert "KEY|V1|" not in student_omr_html
    # Câu trả lời ngắn luôn cố định 6 cột trống cho học sinh, không lộ độ dài/ký tự đáp án
    # (kèm 6 ô SBD + 3 ô Mã đề trống = 15 ô write-cell trống toàn phiếu)
    part3_section = student_omr_html.split('omr-part-3"', 1)[1]
    assert part3_section.count('<td class="write-cell"></td>') == 6
    assert student_omr_html.count('<td class="write-cell"></td>') == 15

    teacher_omr_html, _ = render_omr_sheet_html(exam, teacher=True, variant_code="205")
    assert 'data-filled="true"' in teacher_omr_html
    assert "Bản đáp án giáo viên" in teacher_omr_html

    # Kiểm tra qua export_omr_sheet (HTML và PDF thật nếu có Chrome)
    html_res = export_omr_sheet(
        OmrSheetRequest(exam=exam, format="html", teacher=False, variantCode="205"),
        tmp_path / "omr_exports",
    )
    _assert_zero_canaries(html_res["html"], canaries, channel="export_omr_sheet(html, student)")
    assert 'data-filled="true"' not in html_res["html"]

    if chrome_path():
        pdf_res = export_omr_sheet(
            OmrSheetRequest(exam=exam, format="pdf", teacher=False, variantCode="205"),
            tmp_path / "omr_exports",
        )
        omr_pdf_text = _extract_pdf_text((tmp_path / "omr_exports" / pdf_res["name"]).read_bytes())
        _assert_zero_canaries(omr_pdf_text, canaries, channel="export_omr_sheet(pdf, student)")
        assert "Bản đáp án giáo viên" not in omr_pdf_text


def test_qa03_share_snapshot_and_http_share_endpoints(tmp_path: Path):
    exam, canaries, c = _canary_exam_and_tokens()

    # 1) Hàm snapshot() trực tiếp
    student_snap = snapshot(exam, False)
    _assert_zero_canaries(
        json.dumps(student_snap, ensure_ascii=False),
        canaries,
        channel="share_snapshot.snapshot(answers=False)",
    )
    for q in student_snap["questions"]:
        assert q["answer"] is None
        assert q["answerKnown"] is False
        assert q["explanation"] == ""
        assert q["solutionSteps"] == []
        assert q["rubric"] == []

    teacher_snap = snapshot(exam, True)
    teacher_snap_raw = json.dumps(teacher_snap, ensure_ascii=False)
    assert c["mcq1_expl"] in teacher_snap_raw
    assert c["essay_rubric_1"] in teacher_snap_raw
    # Ngay cả bản chia sẻ có đáp án vẫn phải lọc sạch ghi chú nội bộ/chat/bí mật
    for private_only in (
        c["top_chat"],
        c["top_history"],
        c["top_apikey"],
        c["top_secret"],
        c["top_teacher_note"],
        c["mcq1_comments"],
        c["mcq1_grader_note"],
    ):
        assert private_only not in teacher_snap_raw

    # 2) Kiểm tra end-to-end qua FastAPI /api/share -> /s/{token} & /api/share/read/{token}
    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        client.put(
            "/api/kv",
            json={
                "key": "state",
                "value": {"exams": [exam], "prefs": [], "current": exam["id"]},
            },
        ).raise_for_status()

        share_student = client.post(
            "/api/share",
            json={
                "examId": exam["id"],
                "baseRevision": exam["revision"],
                "answers": False,
                "allowCopy": True,
            },
        )
        assert share_student.status_code == 200, share_student.text
        token_student = share_student.json()["token"]

        html_res = client.get(f"/s/{token_student}")
        assert html_res.status_code == 200
        _assert_zero_canaries(html_res.text, canaries, channel="GET /s/{token} (answers=False)")

        json_res = client.get(f"/api/share/read/{token_student}")
        assert json_res.status_code == 200
        _assert_zero_canaries(
            json_res.text, canaries, channel="GET /api/share/read/{token} (answers=False)"
        )
        for q in json_res.json()["exam"]["questions"]:
            assert q["answer"] is None
            assert q["answerKnown"] is False

        share_teacher = client.post(
            "/api/share",
            json={
                "examId": exam["id"],
                "baseRevision": exam["revision"],
                "answers": True,
                "allowCopy": True,
            },
        )
        assert share_teacher.status_code == 200, share_teacher.text
        token_teacher = share_teacher.json()["token"]
        teacher_html_res = client.get(f"/s/{token_teacher}")
        assert teacher_html_res.status_code == 200
        assert c["mcq1_expl"] in teacher_html_res.text
        assert c["essay_rubric_1"] in teacher_html_res.text
