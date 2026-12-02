"""Kiểm thử xuất mã nguồn XeLaTeX (.tex), bảo mật vai trò và cứng hóa Word/Preflight."""

from __future__ import annotations

import io
import zipfile
from copy import deepcopy
from pathlib import Path
from typing import Any
from xml.etree import ElementTree as ET

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from mach_backend.export_preflight import audit_export_preflight, install_export_preflight
from mach_backend.latex_export import (
    escape_latex_preserving_math,
    export_exam_latex,
    register_latex_export_routes,
)
from mach_backend.word_export import export_docx
from mach_backend.workspace_store import WorkspaceStore

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
M = "{http://schemas.openxmlformats.org/officeDocument/2006/math}"
SAMPLE_MATHML = (
    '<math xmlns="http://www.w3.org/1998/Math/MathML">'
    "<mfrac><mrow><mi>x</mi><mo>+</mo><mn>1</mn></mrow><mn>2</mn></mfrac>"
    "</math>"
)


def _sample_rich_latex_exam() -> dict[str, Any]:
    return {
        "id": "exam-latex-01",
        "revision": 3,
        "title": "Đề kiểm tra giữa kì I",
        "department": "SỞ GIÁO DỤC VÀ ĐÀO TẠO MẪU",
        "school": "TRƯỜNG THPT CHUẨN",
        "subject": "Toán",
        "grade": "10",
        "minutes": 45,
        "curriculumMode": "custom_source",
        "instructions": "Làm đủ 4 phần; giữ nguyên phần trăm 100% độ chính xác.",
        "questions": [
            {
                "id": "q-mcq-1",
                "v": 1,
                "type": "mcq",
                "points": 2.5,
                "stem": r"Tính 50% của biểu thức $\frac{x+1}{2}$ tại $x = 3$ (mã #1 & biến a_b).",
                "options": ["1", "2", "3", "4"],
                "answer": 0,
                "explanation": r"BI_MAT_GIAI_MCQ: Thay $x=3$ được $\frac{4}{2}=2$, 50% là 1.",
                "solutionSteps": [
                    r"BI_MAT_BUOC_1: Tính $\frac{3+1}{2} = 2$.",
                    "BI_MAT_BUOC_2: Lấy 50% của 2 thu được 1.",
                ],
                "independentCheck": {
                    "provider": "agy",
                    "model": "gemini-4-hydrogen-medium",
                    "answer": 0,
                    "solution": (
                        r"BI_MAT_DOC_LAP_MCQ: Tính độc lập ra $\frac{4}{2} \cdot 0{,}5 = 1$."
                    ),
                    "matched": True,
                    "uncertain": False,
                },
                "approval": {"version": 1, "status": "approved"},
            },
            {
                "id": "q-tf-2",
                "v": 1,
                "type": "truefalse",
                "points": 2.5,
                "stem": r"Xét các mệnh đề với $y = x^2 - 4$:",
                "options": [
                    r"$y(2) = 0$",
                    r"$y(0) = 4$",
                    r"$y(-2) = 0$",
                    r"$y(1) = 3$",
                ],
                "truthValues": [True, False, True, False],
                "explanation": "BI_MAT_GIAI_TF: Thay từng giá trị vào $x^2 - 4$.",
                "independentCheck": {
                    "provider": "agy",
                    "model": "gemini-4-hydrogen-medium",
                    "answer": [True, False, True, False],
                    "solution": "BI_MAT_DOC_LAP_TF: Đúng tại $x = \\pm 2$.",
                    "matched": True,
                    "uncertain": False,
                },
                "approval": {"version": 1, "status": "approved"},
            },
            {
                "id": "q-short-3",
                "v": 1,
                "type": "short",
                "points": 2.0,
                "stem": r"Cho bảng số liệu sau, tìm giá trị $S$ khi tăng 20%:",
                "tables": [
                    {
                        "caption": "Bảng thống kê #2 & tỉ lệ",
                        "headers": ["Chỉ số a_1", "Giá trị %"],
                        "rows": [[r"$x_1 + x_2$", "35"], ["Hệ số #k", "20%"]],
                    }
                ],
                "answerText": "42",
                "explanation": "BI_MAT_GIAI_SHORT: $35 \\times 1{,}2 = 42$.",
                "solutionSteps": ["BI_MAT_BUOC_SHORT: Nhân 35 với 1,2 được 42."],
                "independentCheck": {
                    "provider": "deepseek",
                    "model": "deepseek-chat",
                    "answer": "42",
                    "solution": "BI_MAT_DOC_LAP_SHORT: $35 + 7 = 42$.",
                    "matched": True,
                    "uncertain": False,
                },
                "approval": {"version": 1, "status": "approved"},
            },
            {
                "id": "q-essay-4",
                "v": 1,
                "type": "essay",
                "points": 3.0,
                "stem": r"Giải phương trình $\sqrt{x^2 + 1} = \sqrt{5}$.",
                "explanation": "BI_MAT_GIAI_ESSAY: Bình phương hai vế thu được $x = \\pm 2$.",
                "solutionSteps": [
                    "BI_MAT_BUOC_ESSAY_1: Bình phương hai vế không âm.",
                    "BI_MAT_BUOC_ESSAY_2: Kết luận $x = 2$ hoặc $x = -2$.",
                ],
                "rubric": [
                    {"text": "BI_MAT_BAREM_1: Bình phương đúng $x^2 + 1 = 5$.", "points": 1.5},
                    {"text": "BI_MAT_BAREM_2: Tìm đủ hai nghiệm $x = \\pm 2$.", "points": 1.5},
                ],
                "independentCheck": {
                    "provider": "agy",
                    "model": "gemini-4-hydrogen-medium",
                    "answer": None,
                    "solution": "BI_MAT_DOC_LAP_ESSAY: Nghiệm là $x = \\pm 2$.",
                    "matched": True,
                    "uncertain": False,
                },
                "approval": {"version": 1, "status": "approved"},
            },
        ],
    }


def test_latex_export_student_mode_has_valid_xelatex_and_zero_leaks() -> None:
    exam = _sample_rich_latex_exam()
    before = deepcopy(exam)

    tex = export_exam_latex(exam, teacher=False)

    assert exam == before
    assert r"\documentclass[12pt,a4paper]{article}" in tex
    assert r"\usepackage{fontspec}" in tex
    assert r"\usepackage{amsmath,amssymb}" in tex
    assert r"\usepackage{enumitem}" in tex
    assert r"\begin{document}" in tex and r"\end{document}" in tex
    assert "Đề kiểm tra giữa kì I" in tex
    assert "Toán" in tex and "10" in tex and "45" in tex

    # Bảo toàn vùng toán và escape ngoài vùng toán + bảng
    assert r"$\frac{x+1}{2}$" in tex
    assert r"$x_1 + x_2$" in tex
    assert r"50\%" in tex
    assert r"\#1" in tex
    assert r"\&" in tex
    assert r"a\_b" in tex
    assert r"\begin{tabular}" in tex

    # Bảo mật 0% rò rỉ đáp án, lời giải, barem, independentCheck và tiêu đề giáo viên
    forbidden = (
        "BI_MAT_GIAI_MCQ",
        "BI_MAT_BUOC_1",
        "BI_MAT_BUOC_2",
        "BI_MAT_DOC_LAP_MCQ",
        "BI_MAT_GIAI_TF",
        "BI_MAT_DOC_LAP_TF",
        "BI_MAT_GIAI_SHORT",
        "BI_MAT_BUOC_SHORT",
        "BI_MAT_DOC_LAP_SHORT",
        "BI_MAT_GIAI_ESSAY",
        "BI_MAT_BUOC_ESSAY_1",
        "BI_MAT_BAREM_1",
        "BI_MAT_BAREM_2",
        "BI_MAT_DOC_LAP_ESSAY",
        "answerText",
        "truthValues",
        "solutionSteps",
        "independentCheck",
        "Đáp án",
        "Lời giải",
        "Hướng dẫn chấm",
        "Đối chiếu",
        "gemini-4-hydrogen-medium",
        "deepseek-chat",
    )
    for token in forbidden:
        assert token not in tex, f"Phát hiện rò rỉ bản học sinh: {token}"


def test_latex_export_teacher_mode_renders_answers_steps_rubric_and_independent_check() -> None:
    exam = _sample_rich_latex_exam()

    tex = export_exam_latex(exam, teacher=True)

    assert "BẢN GIÁO VIÊN" in tex
    assert r"\textbf{Đáp án:} A" in tex
    assert "a) Đúng; b) Sai; c) Đúng; d) Sai" in tex
    assert r"\textbf{Đáp án:} 42" in tex
    assert r"\textbf{Lời giải tham khảo:}" in tex
    assert "BI_MAT_GIAI_MCQ" in tex or r"BI\_MAT\_GIAI\_MCQ" in tex
    assert "Giải từng bước:" in tex
    assert "Hướng dẫn chấm:" in tex
    assert "Đối chiếu giải độc lập" in tex
    assert "gemini-4-hydrogen-medium" in tex
    assert "deepseek / deepseek-chat" in tex
    assert "Khớp đáp án" in tex
    assert r"\frac{4}{2} \cdot 0{,}5 = 1" in tex
    assert "1,5" in tex


def test_escape_latex_preserving_math_handles_all_math_delimiters_and_special_chars() -> None:
    source = (
        r"Tăng 25% #mã_1 & \$100 ngoài: $\frac{x_1}{y_2}$ + $$\int_0^1 x^2\,dx$$ + "
        r"\(a_1 # b_2\) + \[ \sum_{i=1}^n i \] và {nhóm} ~ ^."
    )
    escaped = escape_latex_preserving_math(source)

    assert r"25\%" in escaped
    assert r"\#mã\_1" in escaped
    assert r"\&" in escaped
    assert r"\$100" in escaped
    assert r"$\frac{x_1}{y_2}$" in escaped
    assert r"$$\int_0^1 x^2\,dx$$" in escaped
    assert r"\(a_1 # b_2\)" in escaped
    assert r"\[ \sum_{i=1}^n i \]" in escaped
    assert r"\{nhóm\}" in escaped
    assert r"\textasciitilde{}" in escaped
    assert r"\textasciicircum{}" in escaped

    lone_dollar = escape_latex_preserving_math("Giá vé 50$ và giảm 20%")
    assert lone_dollar == r"Giá vé 50\$ và giảm 20\%"


def test_latex_export_header_config_only_emits_admin_header_when_enabled_or_customized() -> None:
    exam = _sample_rich_latex_exam()

    # Mặc định khi chưa bật/tùy chỉnh: không in department/school cứng
    default_tex = export_exam_latex(exam, teacher=False)
    assert "SỞ GIÁO DỤC VÀ ĐÀO TẠO MẪU" not in default_tex
    assert "TRƯỜNG THPT CHUẨN" not in default_tex

    # Khi bật qua header_config với nội dung tùy chỉnh
    custom_tex = export_exam_latex(
        exam,
        teacher=False,
        header_config={
            "officialHeader": True,
            "department": "PHÒNG GD&ĐT QUẬN 1",
            "school": "THCS NGUYỄN DU",
        },
    )
    assert r"PHÒNG GD\&ĐT QUẬN 1" in custom_tex
    assert "THCS NGUYỄN DU" in custom_tex

    # Khi layout bật sẵn nhưng header_config chủ động tắt -> phải ẩn
    exam_with_layout = {**exam, "layout": {"officialHeader": True}}
    disabled_tex = export_exam_latex(
        exam_with_layout,
        teacher=False,
        header_config={"officialHeader": False},
    )
    assert "SỞ GIÁO DỤC VÀ ĐÀO TẠO MẪU" not in disabled_tex
    assert "TRƯỜNG THPT CHUẨN" not in disabled_tex


def test_fastapi_latex_export_route_supports_tex_json_and_store_lookup(tmp_path: Path) -> None:
    exam = _sample_rich_latex_exam()
    store = WorkspaceStore(tmp_path)
    store.put("state", {"exams": [exam], "prefs": []})

    app = FastAPI()
    register_latex_export_routes(app, store)

    with TestClient(app) as client:
        # 1. Mặc định trả file .tex ASCII filename, bản học sinh 0% rò rỉ
        resp_tex = client.post(
            "/api/export/latex",
            json={
                "exam": exam,
                "teacher": False,
                "officialHeader": False,
            },
        )
        assert resp_tex.status_code == 200
        assert resp_tex.headers["content-type"].startswith("text/x-tex")
        disp = resp_tex.headers["content-disposition"]
        assert disp.startswith('attachment; filename="') and disp.endswith('.tex"')
        disp.encode("ascii")
        assert "BI_MAT_DOC_LAP_MCQ" not in resp_tex.text
        assert "Đối chiếu" not in resp_tex.text

        # 2. format="json" dùng examId lấy từ store + teacher=True + headerConfig tùy chỉnh
        resp_json = client.post(
            "/api/export/latex",
            json={
                "examId": "exam-latex-01",
                "teacher": True,
                "officialHeader": True,
                "headerConfig": {
                    "department": "SỞ GD&ĐT TP.HCM",
                    "school": "THPT CHUYÊN MẪU",
                },
                "format": "json",
            },
        )
        assert resp_json.status_code == 200
        payload = resp_json.json()
        assert payload["filename"].endswith(".tex")
        payload["filename"].encode("ascii")
        assert r"SỞ GD\&ĐT TP.HCM" in payload["latex"]
        assert "THPT CHUYÊN MẪU" in payload["latex"]
        assert "Đối chiếu giải độc lập" in payload["latex"]

        # 3. examId không tồn tại -> 404
        resp_missing = client.post("/api/export/latex", json={"examId": "khong-ton-tai"})
        assert resp_missing.status_code == 404


def test_word_export_hardened_strips_independent_check_for_student_and_keeps_nd30_teacher(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    render_calls: list[tuple[list[str], list[Any]]] = []

    def fake_render(formulas: list[str], figures: list[Any], _chrome: Any) -> dict[str, Any]:
        render_calls.append((list(formulas), list(figures)))
        return {"math": {latex: SAMPLE_MATHML for latex in formulas}, "figures": []}

    monkeypatch.setattr("mach_backend.word_export.render_assets", fake_render)

    exam = _sample_rich_latex_exam()
    exam["layout"] = {"officialHeader": True}
    # Dùng văn bản thuần cho stem/options/rubric để kiểm riêng công thức trong independentCheck
    exam["questions"][0]["stem"] = "Giá trị 2 + 3 là bao nhiêu?"
    exam["questions"][0]["explanation"] = "BI_MAT_WORD_GIAI"
    exam["questions"][0]["solutionSteps"] = ["BI_MAT_WORD_BUOC"]
    exam["questions"][0]["independentCheck"]["solution"] = r"BI_MAT_WORD_IND $\frac{x+1}{2}$"
    exam["questions"] = [exam["questions"][0]]

    before = deepcopy(exam)
    student_docx = export_docx(
        exam,
        False,
        None,
        header_config={"officialHeader": False},
    )
    assert exam == before
    assert render_calls[-1][0] == []

    with zipfile.ZipFile(io.BytesIO(student_docx)) as zf:
        student_xml = ET.fromstring(zf.read("word/document.xml"))
    student_text = "".join(student_xml.itertext())
    assert "BI_MAT_WORD_GIAI" not in student_text
    assert "BI_MAT_WORD_BUOC" not in student_text
    assert "BI_MAT_WORD_IND" not in student_text
    assert "SỞ GIÁO DỤC VÀ ĐÀO TẠO MẪU" not in student_text
    assert "TRƯỜNG THPT CHUẨN" not in student_text

    teacher_docx = export_docx(exam, True, None)
    assert r"\frac{x+1}{2}" in render_calls[-1][0]
    with zipfile.ZipFile(io.BytesIO(teacher_docx)) as zf:
        teacher_xml = ET.fromstring(zf.read("word/document.xml"))
    teacher_text = "".join(teacher_xml.itertext())
    assert "SỞ GIÁO DỤC VÀ ĐÀO TẠO MẪU" in teacher_text
    assert "Đối chiếu giải độc lập" in teacher_text
    assert "BI_MAT_WORD_IND" in teacher_text
    assert teacher_xml.find(f".//{M}f") is not None
    pg_mar = teacher_xml.find(f".//{W}pgMar")
    assert pg_mar is not None
    assert abs(int(pg_mar.get(W + "left", "0")) - round(28.0 / 25.4 * 1440)) <= 3


def test_export_preflight_tolerates_independent_check_curriculum_mode_and_header_config() -> None:
    exam = _sample_rich_latex_exam()
    exam["strictTeacherOnly"] = True
    exam["questions"][0]["curriculumMode"] = "custom_source"
    exam["questions"][2].pop("tables", None)

    clean_report = audit_export_preflight(
        exam,
        header_config={"officialHeader": True, "department": "SỞ GD", "school": "THPT A"},
    )
    assert clean_report["ready"] is True
    assert clean_report["warnings"] == []
    assert clean_report["pageBreakAlignment"]["officialHeader"] is True

    # Khi independentCheck báo lệch (matched=False): không chặn xuất, chỉ cảnh báo nhẹ
    mismatch_exam = deepcopy(exam)
    mismatch_exam["questions"][0]["independentCheck"]["matched"] = False
    mismatch_report = audit_export_preflight(
        mismatch_exam,
        header_config={"officialHeader": False},
    )
    assert mismatch_report["ready"] is True
    assert mismatch_report["pageBreakAlignment"]["officialHeader"] is False
    assert any(w["code"] == "independent_check_mismatch" for w in mismatch_report["warnings"])

    # Kiểm qua FastAPI endpoint với headerConfig & officialHeader
    app = FastAPI()
    install_export_preflight(app)
    with TestClient(app) as client:
        res = client.post(
            "/api/exports/preflight",
            json={
                "exam": exam,
                "officialHeader": False,
                "headerConfig": {"department": "SỞ B", "school": "THPT B"},
            },
        )
        assert res.status_code == 200
        body = res.json()
        assert body["ready"] is True
        assert body["pageBreakAlignment"]["officialHeader"] is False
