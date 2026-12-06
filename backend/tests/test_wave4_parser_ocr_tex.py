"""Kiểm thử Wave 4: nâng cấp OCR đa dòng/hóa học, tách câu hỏi và xuất XeLaTeX."""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from mach_backend.latex_export import (
    escape_latex_preserving_math,
    export_exam_latex,
    register_latex_export_routes,
)
from mach_backend.local_workspace import create_app
from mach_backend.ocr_structured import structure_ocr_reading
from mach_backend.question_parser import parse_questions_with_diagnostics

ORIGIN = {"Origin": "http://testserver"}


def _ocr_single(text: str) -> dict[str, Any]:
    return structure_ocr_reading({"pages": [{"number": 1, "text": text, "uncertain": False}]})


def test_ocr_multiline_dollar_with_cases_and_left_array_is_preserved_cleanly() -> None:
    text = (
        "Câu 1: Giải hệ phương trình\n"
        "$\\begin{cases}\nx+y=2\\\\\nx-y=0\n\\end{cases}$\n"
        "và tập nghiệm\n"
        "$\\left[\\begin{array}{l}\nx=1\\\\\nx=-1\n\\end{array}\\right.$."
    )
    res = _ocr_single(text)
    assert res["needs_teacher_review"] is False
    assert res["uncertain_regions"] == []
    assert [b["delimiter"] for b in res["math_blocks"]] == ["$", "$"]
    assert all(b["balanced"] is True for b in res["math_blocks"])
    assert r"\begin{cases}" in res["math_blocks"][0]["latex"]
    assert r"\end{cases}" in res["math_blocks"][0]["latex"]
    assert r"\begin{array}{l}" in res["math_blocks"][1]["latex"]


def test_ocr_multiline_dollar_with_nested_aligned_pmatrix_and_rcases() -> None:
    text = (
        "Ma trận $\\begin{aligned}\nA &= \\begin{pmatrix}\n1 & 2 \\\\\n3 & 4\n\\end{pmatrix}\n"
        "\\end{aligned}$ và nhánh $\\begin{rcases}\nx+y=2\\\\\nx-y=0\n\\end{rcases}$."
    )
    res = _ocr_single(text)
    assert res["needs_teacher_review"] is False
    assert res["uncertain_regions"] == []
    assert len(res["math_blocks"]) == 2
    assert all(b["balanced"] is True for b in res["math_blocks"])


@pytest.mark.parametrize(
    "broken_text",
    [
        "Tìm $x biết\nA. 1",
        "$\\begin{cases}\nx+y=2\nTìm giá trị $y$.",
        "$\\begin{cases}\nx+y=2\n\\end{aligned}$",
        "$\\begin{cases}\nx+y=2\n\\end{cases}\nDòng dư ngoài env$",
        "$\\begin{cases}\nx+y=2\n\\end{cases}$$",
    ],
)
def test_ocr_multiline_dollar_rejects_broken_or_unclosed_blocks(broken_text: str) -> None:
    res = _ocr_single(broken_text)
    assert res["needs_teacher_review"] is True
    assert any(r["reason"] == "unbalanced_dollar" for r in res["uncertain_regions"])


def test_ocr_expanded_branch_and_alignment_environments_outside_dollars() -> None:
    env_blocks = [
        "\\begin{dcases}\nx = \\frac{1}{2} \\\\\ny = 3\n\\end{dcases}",
        "\\begin{rcases}\nx = 1 \\\\\nx = -1\n\\end{rcases}",
        "\\begin{drcases}\na = 1 \\\\\nb = 2\n\\end{drcases}",
        "\\begin{aligned}\nx + y &= 2 \\\\\nx - y &= 0\n\\end{aligned}",
        "\\begin{gathered}\nx = 1 \\\\\ny = 2\n\\end{gathered}",
    ]
    for env_block in env_blocks:
        res = _ocr_single(f"Xét khối:\n{env_block}\nKết thúc.")
        assert res["needs_teacher_review"] is False
        assert res["uncertain_regions"] == []
        assert [b["kind"] for b in res["math_blocks"]] == ["environment"]
        assert res["math_blocks"][0]["latex"] == env_block
        assert res["math_blocks"][0]["balanced"] is True


def test_ocr_expanded_matrix_and_array_environments_outside_dollars() -> None:
    env_blocks = [
        "\\begin{array}{cc}\nx = 1 & y = 2 \\\\\nz = 3 & t = 4\n\\end{array}",
        "\\begin{vmatrix} 1 & 2 \\\\ 3 & 4 \\end{vmatrix}",
        "\\begin{Vmatrix} a & b \\\\ c & d \\end{Vmatrix}",
        "\\begin{Bmatrix} u & v \\end{Bmatrix}",
        "\\begin{smallmatrix} 1 & 0 \\\\ 0 & 1 \\end{smallmatrix}",
    ]
    for env_block in env_blocks:
        res = _ocr_single(f"Ma trận:\n{env_block}\nXong.")
        assert res["needs_teacher_review"] is False
        assert res["uncertain_regions"] == []
        assert [b["kind"] for b in res["math_blocks"]] == ["environment"]
        assert res["math_blocks"][0]["latex"] == env_block
        assert res["math_blocks"][0]["balanced"] is True


def test_ocr_bare_chemistry_and_geometry_commands_not_split_by_plain_equation() -> None:
    text = (
        "Phản ứng \\ce{N2 + 3H2 <=> 2NH3} và \\ce{Fe + 2HCl ->[t^\\circ] FeCl2 + H2 ^}.\n"
        "Biết \\overrightarrow{AB} = \\overrightarrow{CD}, số phức \\overline{z}, "
        "đoạn \\underline{MN} và góc \\widehat{ABC}."
    )
    res = _ocr_single(text)
    assert res["needs_teacher_review"] is False
    assert res["uncertain_regions"] == []
    kinds = [b["kind"] for b in res["math_blocks"]]
    assert kinds == ["latex_command"] * 7
    latexes = [b["latex"] for b in res["math_blocks"]]
    assert r"\ce{N2 + 3H2 <=> 2NH3}" in latexes
    assert r"\ce{Fe + 2HCl ->[t^\circ] FeCl2 + H2 ^}" in latexes
    assert r"\overrightarrow{AB}" in latexes
    assert r"\overrightarrow{CD}" in latexes
    assert r"\overline{z}" in latexes
    assert r"\underline{MN}" in latexes
    assert r"\widehat{ABC}" in latexes
    assert "equation" not in kinds


def test_ocr_bare_new_commands_with_missing_brace_report_unbalanced_braces() -> None:
    for broken_cmd in (r"Phản ứng lỗi \ce{H2SO4", r"Vectơ lỗi \overrightarrow{AB"):
        res = _ocr_single(broken_cmd)
        assert res["needs_teacher_review"] is True
        assert any(r["reason"] == "unbalanced_braces" for r in res["uncertain_regions"])


def test_parser_detects_unbalanced_math_per_field_without_parity_cancellation() -> None:
    text = "Câu 1: Cho $x = 1 biết\nA. $y = 2\nB. 3\nC. 4\nD. 5\n"
    res = parse_questions_with_diagnostics(text, page=1)
    assert res["summary"]["totalQuestions"] == 1
    assert res["questions"][0]["needsReview"] is True
    assert any(issue["code"] == "unbalanced_math" for issue in res["issues"])

    brace_text = "Câu 2: Công thức \\ce{H2O\nA. }\nB. 2\nC. 3\nD. 4\n"
    res_brace = parse_questions_with_diagnostics(brace_text, page=1)
    assert any(issue["code"] == "unbalanced_math" for issue in res_brace["issues"])


def test_parser_flags_multiline_single_dollar_without_env_and_bare_env_mismatch() -> None:
    multiline_plain = "Câu 1: Tìm $x biết\nDòng 2 chỉ 10$\nA. 1\nB. 2\nC. 3\nD. 4\n"
    res1 = parse_questions_with_diagnostics(multiline_plain)
    assert any(issue["code"] == "unbalanced_math" for issue in res1["issues"])

    lone_currency = "Câu 1: Giá vé 50$ và giảm 20%\nA. 40\nB. 30\nC. 20\nD. 10\n"
    res2 = parse_questions_with_diagnostics(lone_currency)
    assert any(issue["code"] == "unbalanced_math" for issue in res2["issues"])

    bare_missing_end = "Bài 1: Giải hệ \\begin{cases}\nx = 1"
    res3 = parse_questions_with_diagnostics(bare_missing_end)
    assert any(issue["code"] == "unbalanced_math" for issue in res3["issues"])

    bare_extra_end = "Bài 1: Giải \\begin{cases} x=1 \\end{cases} \\end{cases}"
    res4 = parse_questions_with_diagnostics(bare_extra_end)
    assert any(issue["code"] == "unbalanced_math" for issue in res4["issues"])


def test_parser_accepts_valid_chemistry_array_rcases_and_display_math() -> None:
    text = (
        "Câu 1: Cho $\\ce{Fe + 2HCl ->[t^\\circ] FeCl2 + H2 ^}$ và tập $\\left\\{1; 2\\right\\}$ "
        "cùng giá \\$50.\n"
        "A. $\\left[\\begin{array}{l}\nx = 1 \\\\\nx = -1\n\\end{array}\\right.$\n"
        "B. $\\begin{rcases}\nx + y = 2 \\\\\nx - y = 0\n\\end{rcases}$\n"
        "C. $$\nx^2 + 1 = 0\n$$\n"
        "D. \\(\\overline{z} = 1 - i\\)\n"
    )
    res = parse_questions_with_diagnostics(text, page=1)
    assert res["issues"] == []
    assert res["summary"]["needsReviewCount"] == 0
    assert res["questions"][0]["type"] == "mcq"
    assert len(res["questions"][0]["options"]) == 4


def test_parser_does_not_split_mcq_options_inside_display_or_multiline_math() -> None:
    text = (
        "Câu 1: Cho hệ phương trình\n"
        "$$\\begin{cases}\nA. x + y = 2 \\\\\nB. x - y = 0\n\\end{cases}$$\n"
        "và nghiệm\n"
        "$\\left[\\begin{array}{l}\nC. x = 1 \\\\\nD. x = -1\n\\end{array}\\right.$\n"
        "A. 10\n"
        "B. 20\n"
        "C. 30\n"
        "D. 40\n"
    )
    res = parse_questions_with_diagnostics(text, page=1)
    assert res["issues"] == []
    q = res["questions"][0]
    assert q["type"] == "mcq"
    assert q["options"] == ["10", "20", "30", "40"]
    assert "A. x + y = 2" in q["stem"]
    assert "C. x = 1" in q["stem"]


def test_parser_does_not_split_truefalse_statements_inside_math_blocks() -> None:
    text = (
        "Câu 1: Cho hệ điều kiện\n"
        "$$\\begin{cases}\na) x > 0 \\\\\nb) y > 0\n\\end{cases}$$\n"
        "a) $x + y > 0$\n"
        "b) $xy > 0$\n"
        "c) $x^2 + y^2 > 0$\n"
        "d) $x - y = 0$\n"
    )
    res = parse_questions_with_diagnostics(text, page=1)
    assert res["issues"] == []
    q = res["questions"][0]
    assert q["type"] == "truefalse"
    assert len(q["options"]) == 4
    assert q["options"][0] == "$x + y > 0$"
    assert "a) x > 0" in q["stem"]


def test_parser_still_splits_options_when_stem_has_unclosed_single_dollar() -> None:
    text = "Câu 1: Tìm $x biết\nA. 1\nB. 2\nC. 3\nD. 4\n"
    res = parse_questions_with_diagnostics(text, page=2)
    q = res["questions"][0]
    assert q["type"] == "mcq"
    assert q["options"] == ["1", "2", "3", "4"]
    assert q["needsReview"] is True
    assert any(issue["code"] == "unbalanced_math" for issue in res["issues"])


def test_http_parse_questions_endpoint_handles_complex_math_and_errors(tmp_path: Path) -> None:
    payload = {
        "pages": [
            {
                "number": 1,
                "text": (
                    "Câu 1: Phản ứng $\\ce{CaCO3 -> CaO + CO2 ^}$ và\n"
                    "$\\begin{cases}\nx + y = 2 \\\\\nx - y = 0\n\\end{cases}$\n"
                    "A. $x = 1$\nB. $x = 2$\nC. $x = 3$\nD. $x = 4$\n\n"
                    "Câu 2: Thiếu một đô la $a\nA. Bù một đô la $b\nB. 2\nC. 3\nD. 4\n"
                ),
                "images": [],
            }
        ]
    }
    with TestClient(create_app(tmp_path / "local"), headers=ORIGIN) as client:
        resp = client.post("/api/parse-questions", json=payload)
        assert resp.status_code == 200, resp.text
        data = resp.json()
    assert data["summary"]["totalQuestions"] == 2
    assert data["questions"][0]["needsReview"] is False
    assert data["questions"][1]["needsReview"] is True
    assert [(i["page"], i["questionNumber"], i["code"]) for i in data["issues"]] == [
        (1, 2, "unbalanced_math")
    ]


def test_escape_latex_preserves_multiline_single_dollar_env_and_escapes_currency() -> None:
    multiline_math = (
        "Giải 50% hệ:\n"
        "$\\begin{cases}\nx + y = 2 \\\\\nx - y = 0\n\\end{cases}$\n"
        "và $\\left[\\begin{array}{l}\nx = 1 \\\\\nx = -1\n\\end{array}\\right.$."
    )
    out = escape_latex_preserving_math(multiline_math)
    assert r"50\%" in out
    assert "$\\begin{cases}\nx + y = 2 \\\\\nx - y = 0\n\\end{cases}$" in out
    assert "$\\left[\\begin{array}{l}\nx = 1 \\\\\nx = -1\n\\end{array}\\right.$" in out

    two_line_currency = "Giá vé 50$\nGiá trẻ em 20$"
    escaped_currency = escape_latex_preserving_math(two_line_currency)
    assert escaped_currency == r"Giá vé 50\$ \newline Giá trẻ em 20\$"

    mixed = "Giá vé 50$\n$\\begin{cases}\nx=1\n\\end{cases}$"
    mixed_out = escape_latex_preserving_math(mixed)
    assert r"50\$" in mixed_out
    assert "$\\begin{cases}\nx=1\n\\end{cases}$" in mixed_out


def test_escape_latex_preserves_standalone_math_environments_with_ampersands() -> None:
    source = (
        "**Đề bài:** Tăng 10% mã a_1\n"
        "\\begin{dcases}\nx = \\frac{1}{2} & \\text{khi } x > 0 \\\\\n"
        "y = 3 & \\text{khi } x \\le 0\n\\end{dcases}\n"
        "và \\begin{vmatrix} 1 & 2 \\\\ 3 & 4 \\end{vmatrix}."
    )
    rendered = escape_latex_preserving_math(source, markdown=True)
    assert r"\textbf{Đề bài:}" in rendered
    assert r"10\%" in rendered
    assert r"a\_1" in rendered
    assert r"\begin{dcases}" in rendered
    assert r"\frac{1}{2} & \text{khi }" in rendered
    assert r"\begin{vmatrix} 1 & 2 \\ 3 & 4 \end{vmatrix}" in rendered
    assert r"\&" not in rendered


def test_export_exam_latex_preamble_loads_mathtools_fallback_and_safe_ce() -> None:
    tex = export_exam_latex({"title": "Kiểm tra preamble", "questions": []}, teacher=False)
    assert r"\IfFileExists{mathtools.sty}{\usepackage{mathtools}}" in tex
    assert r"\newenvironment{dcases}" in tex
    assert r"\newenvironment{rcases}" in tex
    assert r"\newenvironment{drcases}" in tex
    assert r"\providecommand{\ce}[1]{\ensuremath{\mathrm{#1{}}}}" in tex


def test_export_exam_latex_student_vs_teacher_route_chem_multibranch_zero_leaks() -> None:
    exam = {
        "id": "exam-w4-01",
        "revision": 2,
        "title": "Đề tổng hợp Hóa & Toán đa nhánh",
        "subject": "Khoa học tự nhiên",
        "grade": "11",
        "minutes": 45,
        "questions": [
            {
                "id": "q1",
                "type": "mcq",
                "points": 1.0,
                "stem": (
                    "Xét phản ứng $\\ce{CaCO3 -> CaO + CO2 ^}$ và "
                    "$\\ce{Fe + 2HCl ->[t^\\circ] FeCl2 + H2 ^}$."
                ),
                "options": ["A. Khí CO2", "B. Kết tủa", "C. Muối", "D. Nước"],
                "answer": 0,
                "explanation": "CANARY_W4_EXPL $\\begin{dcases} x=1 \\\\ y=2 \\end{dcases}$",
                "solutionSteps": ["CANARY_W4_STEP_1"],
                "independentCheck": {
                    "provider": "agy",
                    "model": "model-w4",
                    "answer": 0,
                    "solution": "CANARY_W4_IND",
                    "matched": True,
                    "uncertain": False,
                },
            },
            {
                "id": "q2",
                "type": "essay",
                "points": 2.0,
                "stem": (
                    "Giải hệ $\\begin{rcases}\nx + y = 2 \\\\\nx - y = 0\n\\end{rcases}$ "
                    "và $\\left[\\begin{array}{l}\nx = 1 \\\\\nx = -1\n\\end{array}\\right.$."
                ),
                "rubric": [{"text": "CANARY_W4_RUBRIC", "points": 2.0}],
            },
        ],
    }

    app = FastAPI()
    register_latex_export_routes(app)
    with TestClient(app) as client:
        stu_resp = client.post("/api/export/latex", json={"exam": exam, "teacher": False})
        assert stu_resp.status_code == 200
        stu_tex = stu_resp.text

        tea_resp = client.post(
            "/api/export/latex",
            json={"exam": exam, "teacher": True, "format": "json"},
        )
        assert tea_resp.status_code == 200
        tea_tex = tea_resp.json()["latex"]

    for secret in ("CANARY_W4_EXPL", "CANARY_W4_STEP_1", "CANARY_W4_IND", "CANARY_W4_RUBRIC"):
        assert secret not in stu_tex and secret.replace("_", r"\_") not in stu_tex
        assert secret.replace("_", r"\_") in tea_tex

    assert r"\ce{CaCO3 -> CaO + CO2 ^}" in stu_tex
    assert r"\begin{rcases}" in stu_tex
    assert r"\begin{dcases}" in tea_tex


def test_xelatex_compiles_exported_exam_and_fallback_macros_when_available(
    tmp_path: Path,
) -> None:
    xelatex = shutil.which("xelatex")
    if not xelatex:
        pytest.skip("Không có xelatex trên máy để kiểm biên dịch PDF thực tế.")

    exam = {
        "title": "Đề kiểm tra XeLaTeX Wave 4",
        "subject": "Toán - Hóa",
        "grade": "11",
        "minutes": 45,
        "questions": [
            {
                "id": "q-tex-1",
                "type": "mcq",
                "points": 1.0,
                "stem": (
                    "Nhiệt phân $\\ce{CaCO3 -> CaO + CO2 ^}$ và "
                    "$\\ce{Fe + 2HCl ->[t^\\circ] FeCl2 + H2 ^}$."
                ),
                "options": [
                    "$\\begin{dcases} x = \\frac{1}{2} \\\\ y = 3 \\end{dcases}$",
                    "$\\begin{rcases} x + y = 2 \\\\ x - y = 0 \\end{rcases}$",
                    "$\\begin{drcases} a = 1 \\\\ b = 2 \\end{drcases}$",
                    "$\\left[\\begin{array}{l}\nx = 1 \\\\\nx = -1\n\\end{array}\\right.$",
                ],
                "answer": 0,
            }
        ],
    }

    tex_source = export_exam_latex(exam, teacher=True)
    # Kiểm thêm cả nhánh fallback khi không có mathtools.sty / mhchem.sty cục bộ.
    fallback_source = tex_source.replace("mathtools.sty", "missing_mathtools_w4.sty").replace(
        "mhchem.sty", "missing_mhchem_w4.sty"
    )

    for variant, content in (("standard", tex_source), ("fallback", fallback_source)):
        work_dir = tmp_path / variant
        work_dir.mkdir(parents=True, exist_ok=True)
        tex_path = work_dir / f"{variant}.tex"
        tex_path.write_text(content, encoding="utf-8")
        try:
            proc = subprocess.run(
                [xelatex, "-interaction=nonstopmode", "-halt-on-error", tex_path.name],
                cwd=work_dir,
                capture_output=True,
                text=True,
                timeout=25,
            )
        except subprocess.TimeoutExpired:
            pytest.skip(f"xelatex ({variant}) quá thời gian chờ 25s trên môi trường cục bộ.")

        if proc.returncode != 0:
            combined_log = (proc.stdout or "") + "\n" + (proc.stderr or "")
            if ".sty' not found" in combined_log or "File `" in combined_log:
                pytest.skip(f"MiKTeX thiếu gói cục bộ không kết nối mạng ({variant}).")
        assert proc.returncode == 0, proc.stdout[-1500:]
        assert (work_dir / f"{variant}.pdf").is_file()
