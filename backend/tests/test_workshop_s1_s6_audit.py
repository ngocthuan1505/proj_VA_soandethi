"""Kiểm định độc lập Nhóm C: S1–S6, Đợt 5 và chứng cứ kỹ thuật trên nền 947f9a0 + 863f9f2."""

from __future__ import annotations

import base64
import io
import json
import os
import re
import shutil
import subprocess
import tempfile
import zipfile
from copy import deepcopy
from pathlib import Path
from typing import Any
from xml.etree import ElementTree as ET

import pytest
from docx import Document
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw
from pypdf import PdfReader

from mach_backend.exam_paper_format import resolve_exam_paper_config
from mach_backend.exam_spec_export import (
    export_matrix_specification_docx,
    export_matrix_specification_html,
)
from mach_backend.export_preflight import audit_export_preflight
from mach_backend.latex_export import export_exam_latex
from mach_backend.local_documents import (
    chrome_path,
    exam_html,
    exam_variant,
    export_file,
    export_variant_pack,
    preview_exam_variant,
)
from mach_backend.local_workspace import create_app
from mach_backend.page_geometry import page_geometry
from mach_backend.rich_patch import project
from mach_backend.teaching_matrix_export import MatrixExportRequest, MatrixTemplate, export_template
from mach_backend.word_export import export_docx

ORIGIN = {"Origin": "http://testserver"}
W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
pytestmark = pytest.mark.skipif(
    not chrome_path(),
    reason="Cần Chrome/Edge cục bộ để kiểm định xuất PDF S1–S6.",
)


def _audit_root() -> Path:
    custom = os.environ.get("MACH_AUDIT_OUT_DIR", "").strip()
    root = Path(custom) if custom else Path(tempfile.gettempdir()) / "mach-s1-s6-audit"
    root.mkdir(parents=True, exist_ok=True)
    return root


def _find_exe(env_var: str, cmd_name: str) -> str | None:
    custom = os.environ.get(env_var, "").strip()
    if custom and Path(custom).is_file():
        return custom
    return shutil.which(cmd_name)


def _record_json(rel_path: str, payload: Any) -> Path:
    target = _audit_root() / rel_path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return target


def _pdf_info(pdf_path: Path) -> dict[str, Any]:
    reader = PdfReader(str(pdf_path))
    pages_text = [p.extract_text() or "" for p in reader.pages]
    page_sizes_pt: list[tuple[float, float]] = []
    for p in reader.pages:
        box = p.mediabox
        page_sizes_pt.append((round(float(box.width), 2), round(float(box.height), 2)))
    info: dict[str, Any] = {
        "path": str(pdf_path),
        "pages": len(reader.pages),
        "page_sizes_pt": page_sizes_pt,
        "images_per_page": [len(list(p.images)) for p in reader.pages],
        "pages_text": pages_text,
    }
    pdfinfo_exe = _find_exe("MACH_PDFINFO", "pdfinfo")
    if pdfinfo_exe:
        proc = subprocess.run(
            [pdfinfo_exe, str(pdf_path)],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=30,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        info["pdfinfo_raw"] = proc.stdout
    return info


def _render_pdf_to_pngs(
    pdf_path: Path, out_dir: Path, prefix: str, *, dpi: int = 150
) -> list[Path]:
    pdftoppm_exe = _find_exe("MACH_PDFTOPPM", "pdftoppm")
    if not pdftoppm_exe:
        return []
    out_dir.mkdir(parents=True, exist_ok=True)
    for old in out_dir.glob(f"{prefix}-*.png"):
        old.unlink(missing_ok=True)
    subprocess.run(
        [pdftoppm_exe, "-png", "-r", str(dpi), str(pdf_path), str(out_dir / prefix)],
        check=True,
        capture_output=True,
        timeout=90,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    return sorted(out_dir.glob(f"{prefix}-*.png"))


def _chrome_html_to_pdf(html_content: str, target_pdf: Path) -> Path:
    chrome = chrome_path()
    if not chrome:
        pytest.skip("Cần Chrome/Edge cục bộ.")
    target_pdf.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="audit-chrome-", ignore_cleanup_errors=True) as tmp:
        html_file = Path(tmp) / "page.html"
        html_file.write_text(html_content, encoding="utf-8")
        subprocess.run(
            [
                chrome,
                "--headless",
                "--disable-gpu",
                "--no-pdf-header-footer",
                "--allow-file-access-from-files",
                "--user-data-dir=" + str(Path(tmp) / "profile"),
                "--print-to-pdf=" + str(target_pdf.resolve()),
                "--virtual-time-budget=4000",
                html_file.resolve().as_uri(),
            ],
            check=True,
            capture_output=True,
            timeout=90,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
    assert target_pdf.is_file() and target_pdf.read_bytes().startswith(b"%PDF-")
    return target_pdf


def _compile_xelatex(tex_source: str, work_dir: Path, name: str) -> tuple[Path, list[str]]:
    xelatex = _find_exe("MACH_XELATEX", "xelatex")
    assert xelatex, "Cần xelatex trên PATH hoặc MACH_XELATEX"
    work_dir.mkdir(parents=True, exist_ok=True)
    tex_path = work_dir / f"{name}.tex"
    tex_path.write_text(tex_source, encoding="utf-8")
    env = {**os.environ, "MIKTEX_ENABLE_INSTALLER": "f"}
    cmd = [xelatex]
    if "miktex" in xelatex.lower():
        cmd.append("--disable-installer")
    cmd.extend(["-interaction=nonstopmode", "-halt-on-error", tex_path.name])
    for _ in (1, 2):
        proc = subprocess.run(
            cmd,
            cwd=work_dir,
            env=env,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=90,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        assert proc.returncode == 0, f"XeLaTeX lỗi: {proc.stdout[-800:]}"
    pdf_path = work_dir / f"{name}.pdf"
    assert pdf_path.is_file()
    reader = PdfReader(str(pdf_path))
    return pdf_path, [p.extract_text() or "" for p in reader.pages]


def _make_corner_marker_image(
    width: int = 1400, height: int = 500, *, fmt: str = "PNG"
) -> tuple[bytes, str]:
    img = Image.new("RGB", (width, height), (245, 248, 250))
    draw = ImageDraw.Draw(img)
    draw.rectangle([0, 0, width - 1, height - 1], outline=(20, 20, 20), width=6)
    corners = [
        ((0, 0, 220, 120), (200, 30, 30), "TL", (55, 32)),
        ((width - 220, 0, width, 120), (20, 80, 200), "TR", (width - 165, 32)),
        ((0, height - 120, 220, height), (20, 150, 60), "BL", (55, height - 88)),
        (
            (width - 220, height - 120, width, height),
            (130, 30, 170),
            "BR",
            (width - 165, height - 88),
        ),
    ]
    for box, fill, label, text_pos in corners:
        draw.rectangle(box, fill=fill)
        draw.text(text_pos, label, fill=(255, 255, 255), font_size=48)
    draw.text(
        (width // 2 - 220, height // 2 - 26),
        f"{width}x{height} AUDIT MARKER",
        fill=(15, 23, 42),
        font_size=40,
    )
    buf = io.BytesIO()
    img.save(buf, format=fmt)
    raw = buf.getvalue()
    mime = "image/webp" if fmt.upper() == "WEBP" else "image/png"
    return raw, f"data:{mime};base64," + base64.b64encode(raw).decode("ascii")


def _extract_docx_text(docx_bytes: bytes) -> str:
    with zipfile.ZipFile(io.BytesIO(docx_bytes)) as zf:
        root = ET.fromstring(zf.read("word/document.xml"))
    return "".join(root.itertext())


def _extract_docx_footer(docx_bytes: bytes) -> str | None:
    with zipfile.ZipFile(io.BytesIO(docx_bytes)) as zf:
        if "word/footer1.xml" not in zf.namelist():
            return None
        return zf.read("word/footer1.xml").decode("utf-8", errors="replace")


# ==============================================================================
# S1 — Bản HS/GV, Đầu đề, solutionMode, Markdown lời giải, Footer XML
# ==============================================================================


def _build_s1_exam(*, preset: str = "bgd_thpt_2025", solution_mode: str = "both") -> dict[str, Any]:
    return {
        "id": "s1-audit-exam",
        "revision": 3,
        "title": "Đề kiểm tra S1 kiểm chứng",
        "subject": "Toán",
        "grade": "12",
        "minutes": 45,
        "department": "Sở GD&ĐT Kiểm Chứng",
        "school": "Trường THPT Độc Lập",
        "examPeriod": "KIỂM TRA GIỮA HỌC KỲ I",
        "academicYear": "2025 - 2026",
        "classLabel": "12A1",
        "workflowStatus": "approved",
        "layout": {
            "examPreset": preset,
            "solutionMode": solution_mode,
            "showPageNumbers": True,
            "officialHeader": True,
        },
        "history": [{"revision": 2, "note": "SECRET_S1_HISTORY"}],
        "questions": [
            {
                "id": "s1-q1",
                "v": 1,
                "type": "mcq",
                "points": 1.5,
                "stem": "Cho $f(x) = x^2 - 4x + 5$. Giá trị nhỏ nhất của $f(x)$ là:",
                "options": ["1", "2", "3", "4"],
                "answer": 0,
                "answerKnown": True,
                "explanation": (
                    "SECRET_S1_EXPL_Q1: Ta có **đậm** và *nghiêng* cùng $(x-2)^2 + 1 \\ge 1$."
                ),
                "solutionSteps": [
                    "SECRET_S1_STEP1: Biến đổi **bình phương** $f(x) = (x-2)^2 + 1$.",
                    "SECRET_S1_STEP2: Kết luận *nhỏ nhất* bằng 1 khi $x=2$.",
                ],
                "evidence": [
                    {"quote": "SECRET_S1_EVIDENCE_Q1: Giá trị nhỏ nhất tam thức bậc hai."}
                ],
                "independentCheck": {
                    "provider": "deepseek",
                    "model": "deepseek-chat",
                    "modelFamily": "deepseek",
                    "verdict": "matched",
                    "matched": True,
                    "answer": 0,
                    "solution": "SECRET_S1_IND_SOL_Q1: Đỉnh parabol tại x = 2.",
                    "reason": "SECRET_S1_IND_REASON_Q1",
                    "optionVerdicts": ["correct", "incorrect", "incorrect", "incorrect"],
                },
                "teacherNote": "SECRET_S1_TEACHER_NOTE",
                "comments": [{"text": "SECRET_S1_COMMENT"}],
            },
            {
                "id": "s1-q1b",
                "v": 1,
                "type": "mcq",
                "points": 1.0,
                "stem": "Giá trị của $\\log_2 8$ bằng:",
                "options": ["2", "3", "4", "8"],
                "answer": 1,
                "answerKnown": True,
                "explanation": "SECRET_S1_EXPL_Q1B: Vì $2^3 = 8$.",
                "solutionSteps": ["SECRET_S1_STEP_Q1B: Viết $8 = 2^3$."],
            },
            {
                "id": "s1-q2",
                "v": 1,
                "type": "truefalse",
                "points": 2.5,
                "stem": "Xét hàm số $y = 2x + 1$:",
                "options": [
                    "Hàm số đồng biến trên $\\mathbb{R}$",
                    "Đồ thị đi qua $(0; 0)$",
                    "Hệ số góc bằng 2",
                    "$y(1) = 4$",
                ],
                "truthValues": [True, False, True, False],
                "answerKnown": True,
                "explanation": "SECRET_S1_EXPL_Q2: Hệ số góc dương.",
                "solutionSteps": [
                    "SECRET_S1_TF_STEP1: Kiểm tra $a=2>0$.",
                    "SECRET_S1_TF_STEP2: Thay $x=0, x=1$.",
                ],
            },
            {
                "id": "s1-q3",
                "v": 1,
                "type": "essay",
                "points": 5.0,
                "stem": "Giải phương trình $2x - 6 = 0$.",
                "explanation": "SECRET_S1_EXPL_Q3: Phương trình có **nghiệm** *duy nhất* $x = 3$.",
                "solutionSteps": [
                    "SECRET_S1_ESSAY_STEP1: Chuyển vế $2x = 6$.",
                    "SECRET_S1_ESSAY_STEP2: Chia hai vế cho 2 được $x = 3$.",
                ],
                "rubric": [
                    {"text": "SECRET_S1_RUBRIC_1: Chuyển vế đúng.", "points": 2.5},
                    {"text": "SECRET_S1_RUBRIC_2: Kết luận đúng $x=3$.", "points": 2.5},
                ],
            },
        ],
    }


def test_s1_headers_roles_solution_mode_and_word_footer(tmp_path: Path) -> None:
    out_dir = _audit_root() / "s1"
    out_dir.mkdir(parents=True, exist_ok=True)
    app = create_app(tmp_path / "ws")
    exam = _build_s1_exam(preset="bgd_thpt_2025", solution_mode="both")
    header_cfg = {
        "officialHeader": True,
        "department": "Sở GD&ĐT Kiểm Chứng",
        "school": "Trường THPT Độc Lập",
        "examPeriod": "KIỂM TRA GIỮA HỌC KỲ I",
        "academicYear": "2025 - 2026",
        "classLabel": "12A1",
    }

    student_secrets = (
        "SECRET_S1_EXPL_Q1",
        "SECRET_S1_STEP1",
        "SECRET_S1_STEP2",
        "SECRET_S1_EVIDENCE_Q1",
        "SECRET_S1_IND_SOL_Q1",
        "SECRET_S1_IND_REASON_Q1",
        "SECRET_S1_TEACHER_NOTE",
        "SECRET_S1_COMMENT",
        "SECRET_S1_HISTORY",
        "SECRET_S1_EXPL_Q2",
        "SECRET_S1_TF_STEP1",
        "SECRET_S1_EXPL_Q3",
        "SECRET_S1_ESSAY_STEP1",
        "SECRET_S1_RUBRIC_1",
        "SECRET_S1_RUBRIC_2",
        "Đáp án A",
        "Giải từng bước",
        "Hướng dẫn chấm",
        "Đối chiếu giải độc lập",
    )

    with TestClient(app, headers=ORIGIN) as client:
        # 1. Xuất bản Học sinh & Giáo viên qua /api/save-export (HTML, PDF, DOCX)
        exported_artifacts: dict[str, Path] = {}
        for role_name, is_teacher in (("student", False), ("teacher", True)):
            for fmt in ("html", "pdf", "docx"):
                res = client.post(
                    "/api/save-export",
                    json={
                        "type": "exam",
                        "exam": exam,
                        "format": fmt,
                        "teacher": is_teacher,
                        "classLabel": "12A1",
                        "headerConfig": header_cfg,
                    },
                )
                assert res.status_code == 200, res.text
                raw = client.get(res.json()["url"]).content
                saved = out_dir / f"s1_{role_name}_official.{fmt}"
                saved.write_bytes(raw)
                exported_artifacts[f"{role_name}_{fmt}"] = saved

        # ZIP variant-pack (chọn 2 câu MCQ cùng phần, cùng dạng)
        res_zip = client.post(
            "/api/save-export",
            json={
                "type": "variant-pack",
                "exam": exam,
                "format": "pdf",
                "questionIds": ["s1-q1", "s1-q1b"],
                "classLabel": "12A1",
                "headerConfig": header_cfg,
            },
        )
        assert res_zip.status_code == 200, res_zip.text
        zip_path = out_dir / "s1_pack_official.zip"
        zip_path.write_bytes(client.get(res_zip.json()["url"]).content)

        # Kiểm bản tắt officialHeader=False
        for fmt in ("html", "pdf", "docx"):
            res_off = client.post(
                "/api/save-export",
                json={
                    "type": "exam",
                    "exam": exam,
                    "format": fmt,
                    "teacher": False,
                    "classLabel": "12A1",
                    "officialHeader": False,
                },
            )
            assert res_off.status_code == 200, res_off.text
            (out_dir / f"s1_student_no_official.{fmt}").write_bytes(
                client.get(res_off.json()["url"]).content
            )

        res_zip_off = client.post(
            "/api/save-export",
            json={
                "type": "variant-pack",
                "exam": exam,
                "format": "pdf",
                "questionIds": ["s1-q1", "s1-q1b"],
                "classLabel": "12A1",
                "officialHeader": False,
            },
        )
        assert res_zip_off.status_code == 200, res_zip_off.text
        (out_dir / "s1_pack_no_official.zip").write_bytes(
            client.get(res_zip_off.json()["url"]).content
        )

    # Render PDF S1 sang PNG
    _render_pdf_to_pngs(exported_artifacts["student_pdf"], out_dir, "s1_student_official")
    _render_pdf_to_pngs(exported_artifacts["teacher_pdf"], out_dir, "s1_teacher_official")
    _render_pdf_to_pngs(out_dir / "s1_student_no_official.pdf", out_dir, "s1_student_no_official")

    # Kiểm bản HS sạch 100% và đủ đầu đề
    stu_html = exported_artifacts["student_html"].read_text(encoding="utf-8")
    stu_pdf_text = "\n".join(_pdf_info(exported_artifacts["student_pdf"])["pages_text"])
    stu_docx_text = _extract_docx_text(exported_artifacts["student_docx"].read_bytes())

    for label, text in (("HTML", stu_html), ("PDF", stu_pdf_text), ("DOCX", stu_docx_text)):
        for secret in student_secrets:
            assert secret not in text, f"Bản HS {label} rò rỉ {secret}"
        upper_text = text.upper()
        assert "SỞ GD&ĐT KIỂM CHỨNG" in upper_text or "SỞ GD&AMP;ĐT KIỂM CHỨNG" in upper_text, label
        assert "TRƯỜNG THPT ĐỘC LẬP" in upper_text, label
        assert "KIỂM TRA GIỮA HỌC KỲ I" in upper_text, label
        assert "2025 - 2026" in text, label
        assert "12A1" in text, label

    with zipfile.ZipFile(zip_path) as zf:
        for member in zf.namelist():
            if member.startswith("HOC_SINH/") and member.endswith(".pdf"):
                z_pdf = out_dir / Path(member).name
                z_pdf.write_bytes(zf.read(member))
                z_text = "\n".join(_pdf_info(z_pdf)["pages_text"])
                for secret in student_secrets:
                    assert secret not in z_text, f"ZIP {member} rò rỉ {secret}"
                assert "SỞ GD&ĐT KIỂM CHỨNG" in z_text.upper()
                assert "TRƯỜNG THPT ĐỘC LẬP" in z_text.upper()

    # Kiểm tắt officialHeader=False không hiện Sở/Trường
    no_off_html = (out_dir / "s1_student_no_official.html").read_text(encoding="utf-8")
    no_off_pdf = "\n".join(_pdf_info(out_dir / "s1_student_no_official.pdf")["pages_text"])
    no_off_docx = _extract_docx_text((out_dir / "s1_student_no_official.docx").read_bytes())
    no_off_tex = export_exam_latex(exam, header_config={"officialHeader": False})
    for label, text in (
        ("HTML", no_off_html),
        ("PDF", no_off_pdf),
        ("DOCX", no_off_docx),
        ("TeX", no_off_tex),
    ):
        assert "KIỂM TRA GIỮA HỌC KỲ I" not in text.upper(), label
        assert "SỞ GD&ĐT KIỂM CHỨNG" not in text.upper(), label
        assert "TRƯỜNG THPT ĐỘC LẬP" not in text.upper(), label
        assert "Sở GD&ĐT Kiểm Chứng" not in text, label
        assert "Trường THPT Độc Lập" not in text, label

    with zipfile.ZipFile(out_dir / "s1_pack_no_official.zip") as zf:
        ma101_text = "\n".join(
            p.extract_text() or ""
            for p in PdfReader(io.BytesIO(zf.read("HOC_SINH/Ma_101.pdf"))).pages
        )
        assert "SỞ GD&ĐT KIỂM CHỨNG" not in ma101_text.upper()
        assert "TRƯỜNG THPT ĐỘC LẬP" not in ma101_text.upper()

    # Kiểm solutionMode: both / short / steps (HTML, PDF, DOCX)
    for mode, expect_expl, expect_steps in (
        ("both", True, True),
        ("short", True, False),
        ("steps", False, True),
    ):
        m_exam = _build_s1_exam(preset="bgd_thpt_2025", solution_mode=mode)
        m_html = exam_html(m_exam, True, "http://127.0.0.1")
        m_docx = _extract_docx_text(export_docx(m_exam, True, chrome_path()))
        m_pdf_res = export_file(
            {"type": "exam", "exam": m_exam, "format": "pdf", "teacher": True},
            out_dir / f"sol_{mode}",
            "http://127.0.0.1",
        )
        m_pdf_text = "\n".join(
            _pdf_info(out_dir / f"sol_{mode}" / m_pdf_res["filename"])["pages_text"]
        )
        for fmt_name, content in (("HTML", m_html), ("DOCX", m_docx), ("PDF", m_pdf_text)):
            assert ("SECRET_S1_EXPL_Q1" in content) is expect_expl, f"{mode} {fmt_name} expl"
            assert ("SECRET_S1_STEP1" in content) is expect_steps, f"{mode} {fmt_name} steps"

    # Kiểm Word footer XML khi showPageNumbers=True vs False (trên cả classic và bgd_thpt_2025)
    footer_summary: dict[str, dict[str, bool]] = {}
    for preset_name in ("classic", "bgd_thpt_2025"):
        exam_pages_on = _build_s1_exam(preset=preset_name)
        exam_pages_on["layout"]["showPageNumbers"] = True
        footer_on = _extract_docx_footer(export_docx(exam_pages_on, False, chrome_path()))
        assert footer_on is not None
        assert "PAGE" in footer_on and "NUMPAGES" in footer_on

        exam_pages_off = _build_s1_exam(preset=preset_name)
        exam_pages_off["layout"]["showPageNumbers"] = False
        footer_off = _extract_docx_footer(export_docx(exam_pages_off, False, chrome_path()))
        if footer_off is not None:
            assert "PAGE" not in footer_off and "NUMPAGES" not in footer_off
        footer_summary[preset_name] = {
            "on_has_page_fields": "PAGE" in footer_on and "NUMPAGES" in footer_on,
            "off_has_footer_xml": footer_off is not None,
            "off_has_page_fields": bool(
                footer_off and ("PAGE" in footer_off or "NUMPAGES" in footer_off)
            ),
        }

    # Kiểm tắt officialHeader=False trên preset classic
    classic_no_off = _build_s1_exam(preset="classic")
    classic_no_off["layout"]["officialHeader"] = False
    classic_no_off_html = exam_html(classic_no_off, False, "http://127.0.0.1")
    classic_no_off_docx = _extract_docx_text(export_docx(classic_no_off, False, chrome_path()))
    assert "Sở GD&ĐT Kiểm Chứng" not in classic_no_off_html
    assert "Trường THPT Độc Lập" not in classic_no_off_html
    assert "Sở GD&ĐT Kiểm Chứng" not in classic_no_off_docx
    assert "Trường THPT Độc Lập" not in classic_no_off_docx

    _record_json(
        "s1/s1_findings.json",
        {
            "no_official_html_has_examPeriod": "KIỂM TRA GIỮA HỌC KỲ I" in no_off_html,
            "no_official_html_has_academicYear": "2025 - 2026" in no_off_html,
            "no_official_html_has_classLabel": "12A1" in no_off_html,
            "no_official_docx_has_examPeriod": "KIỂM TRA GIỮA HỌC KỲ I" in no_off_docx,
            "classic_no_official_has_examPeriod": "KIỂM TRA GIỮA HỌC KỲ I" in classic_no_off_html,
            "footer_summary": footer_summary,
        },
    )


def test_s1_markdown_bold_italic_in_teacher_solutions(tmp_path: Path) -> None:
    """Kiểm định: lời giải GV dùng Markdown **đậm** *nghiêng* không được lộ **/*."""
    out_dir = _audit_root() / "s1"
    exam = _build_s1_exam(preset="bgd_thpt_2025", solution_mode="both")
    html_out = exam_html(exam, True, "http://127.0.0.1")
    docx_bytes = export_docx(exam, True, chrome_path())
    docx_text = _extract_docx_text(docx_bytes)
    pdf_meta = export_file(
        {"type": "exam", "exam": exam, "format": "pdf", "teacher": True},
        out_dir / "md_check",
        "http://127.0.0.1",
    )
    pdf_path = out_dir / "md_check" / pdf_meta["filename"]
    pdf_text = "\n".join(_pdf_info(pdf_path)["pages_text"])
    tex_out = export_exam_latex(exam, teacher=True)

    bugs: list[str] = []
    if "**đậm**" in html_out or "*nghiêng*" in html_out:
        bugs.append(
            "HTML lời giải GV lộ nguyên văn Markdown **đậm** / *nghiêng* (không tạo <strong>/<em>)"
        )
    if "**đậm**" in pdf_text or "*nghiêng*" in pdf_text:
        bugs.append(f"PDF lời giải GV lộ nguyên văn Markdown **đậm** / *nghiêng* ({pdf_path})")
    if "**đậm**" in docx_text or "*nghiêng*" in docx_text:
        bugs.append(
            "DOCX lời giải GV lộ nguyên văn Markdown **đậm** / *nghiêng* (không chuyển w:b/w:i)"
        )
    assert r"\textbf{đậm}" in tex_out and r"\textit{nghiêng}" in tex_out

    _record_json("s1/s1_markdown_findings.json", {"bugs": bugs})
    if bugs:
        pytest.fail(" | ".join(bugs))


# ==============================================================================
# S2 — Công thức: xuống dòng, \begin{cases}, $$...$$ vs $...$, bảng, chú thích, trích dẫn, đáp án
# ==============================================================================


def _build_s2_exam() -> dict[str, Any]:
    _, marker_uri = _make_corner_marker_image(480, 200)
    return {
        "id": "s2-math-audit",
        "revision": 1,
        "title": "Đề kiểm định công thức S2",
        "subject": "Toán",
        "grade": "12",
        "minutes": 45,
        "workflowStatus": "approved",
        "quote": {
            "text": (
                r"Trích dẫn đề: $\sum_{i=1}^{n} i = \frac{n(n+1)}{2}$ "
                r"với $n \in \mathbb{N}^*$."
            ),
        },
        "layout": {"examPreset": "bgd_thpt_2025", "solutionMode": "both"},
        "questions": [
            {
                "id": "s2-q1",
                "v": 1,
                "type": "mcq",
                "points": 2.0,
                "stem": (
                    "Công thức xuống dòng nội dòng $\\alpha\nx$ và khối "
                    "$$\\alpha\n+ x$$ cùng $$\\alpha\nx$$."
                ),
                "options": ["$x = 1$", "$x = 2$", "$x = 3$", "$x = 4$"],
                "answer": 0,
                "answerKnown": True,
                "explanation": "Lời giải chứa $\\alpha + x$.",
            },
            {
                "id": "s2-q2",
                "v": 1,
                "type": "mcq",
                "points": 2.0,
                "stem": (
                    "Giải hệ $\\begin{cases} x + y = 3 \\\\ x - y = 1 \\end{cases}$ "
                    "và xét khối $$\\begin{cases} \\alpha x + y = 5 \\\\ x - y = 1 \\end{cases}$$"
                ),
                "formulas": [{"latex": r"\int_0^1 \frac{x^2}{x+1}\,dx", "display": True}],
                "options": ["$(2;1)$", "$(1;2)$", "$(3;0)$", "$(0;3)$"],
                "answer": 0,
                "answerKnown": True,
                "explanation": "Hệ nghiệm duy nhất $(2;1)$.",
                "evidence": [
                    {"quote": (r"Trích dẫn câu: Phương trình có nghiệm $\alpha = \frac{-b}{2a}$.")}
                ],
            },
            {
                "id": "s2-q4",
                "v": 1,
                "type": "mcq",
                "points": 1.0,
                "stem": (
                    "Công thức riêng dòng $$\\sum_{k=1}^n k^2$$ so với nội dòng $a^2 + b^2 = c^2$."
                ),
                "options": ["Đúng", "Sai", "Khác", "Không rõ"],
                "answer": 0,
                "answerKnown": True,
            },
            {
                "id": "s2-q3",
                "v": 1,
                "type": "short",
                "points": 2.0,
                "stem": "Quan sát bảng số liệu và chú thích ảnh để tìm $S$:",
                "tables": [
                    {
                        "caption": r"Bảng đo giá trị $\alpha_1 + \beta_2$",
                        "headers": [r"Biến $x_i$", r"Giá trị $\frac{x_i}{2}$"],
                        "rows": [[r"$\sqrt{x^2 + 1}$", r"$\frac{3}{2}$"]],
                    }
                ],
                "images": [
                    {
                        "data": marker_uri,
                        "caption": r"Chú thích ảnh: Đồ thị hàm $y = \frac{\alpha}{x}$",
                    }
                ],
                "figure": {
                    "points": {
                        "A": {"x": 0, "y": 3},
                        "B": {"x": 0, "y": 0},
                        "C": {"x": 4, "y": 0},
                    },
                    "objects": [
                        {"type": "segment", "points": ["A", "B"]},
                        {"type": "segment", "points": ["B", "C"]},
                        {"type": "segment", "points": ["A", "C"]},
                        {"type": "rightAngle", "points": ["A", "B", "C"]},
                    ],
                    "labels": ["A", "B", "C"],
                    "caption": r"Hình vẽ tam giác $\Delta ABC$ có $\widehat{B} = 90^\circ$",
                },
                "answerText": r"$\frac{1}{2}$",
                "answerKnown": True,
                "explanation": r"Giá trị $S = \frac{1}{2}$.",
            },
            {
                "id": "s2-q3b",
                "v": 1,
                "type": "short",
                "points": 1.0,
                "stem": "Độ dài đường chéo hình vuông cạnh 1 là:",
                "answerText": r"$\sqrt{2}$",
                "answerKnown": True,
                "explanation": r"Đường chéo bằng $\sqrt{2}$.",
            },
        ],
    }


def test_s2_math_pdf_render_and_visual_pngs(tmp_path: Path) -> None:
    out_dir = _audit_root() / "s2"
    out_dir.mkdir(parents=True, exist_ok=True)
    app = create_app(tmp_path / "ws")
    exam = _build_s2_exam()

    # Tách phần hợp lệ chuẩn (không có $\alpha\nx$ bị preflight chặn) để test luồng chuẩn,
    # và chạy bản đầy đủ (allowDraft=True) để test cả $\alpha\nx$ và $$\alpha\nx$$ trong Chrome PDF.
    clean_exam = deepcopy(exam)
    clean_exam["questions"][0]["stem"] = (
        "Khối xuống dòng $$\\alpha\n+ x$$ và nội dòng $\\alpha + x$."
    )

    preflight_bad = audit_export_preflight(exam)
    preflight_clean = audit_export_preflight(clean_exam)

    with TestClient(app, headers=ORIGIN) as client:
        r_tea = client.post(
            "/api/save-export",
            json={
                "type": "exam",
                "exam": exam,
                "format": "pdf",
                "teacher": True,
                "allowDraft": True,
            },
        )
        assert r_tea.status_code == 200, r_tea.text
        pdf_tea = out_dir / "s2_full_teacher.pdf"
        pdf_tea.write_bytes(client.get(r_tea.json()["url"]).content)

        r_clean = client.post(
            "/api/save-export",
            json={
                "type": "exam",
                "exam": clean_exam,
                "format": "pdf",
                "teacher": True,
            },
        )
        assert r_clean.status_code == 200, r_clean.text
        pdf_clean = out_dir / "s2_clean_teacher.pdf"
        pdf_clean.write_bytes(client.get(r_clean.json()["url"]).content)

        r_stu = client.post(
            "/api/save-export",
            json={
                "type": "exam",
                "exam": exam,
                "format": "pdf",
                "teacher": False,
                "allowDraft": True,
            },
        )
        assert r_stu.status_code == 200, r_stu.text
        pdf_stu = out_dir / "s2_full_student.pdf"
        pdf_stu.write_bytes(client.get(r_stu.json()["url"]).content)

        r_html = client.post(
            "/api/save-export",
            json={
                "type": "exam",
                "exam": exam,
                "format": "html",
                "teacher": True,
                "allowDraft": True,
            },
        )
        assert r_html.status_code == 200, r_html.text
        html_tea = out_dir / "s2_full_teacher.html"
        html_tea.write_bytes(client.get(r_html.json()["url"]).content)

        r_zip = client.post(
            "/api/save-export",
            json={
                "type": "variant-pack",
                "exam": exam,
                "format": "pdf",
                "questionIds": ["s2-q1", "s2-q2", "s2-q4"],
                "shuffleOptions": True,
                "allowDraft": True,
            },
        )
        assert r_zip.status_code == 200, r_zip.text
        zip_path = out_dir / "s2_pack.zip"
        zip_path.write_bytes(client.get(r_zip.json()["url"]).content)

        r_short_zip = client.post(
            "/api/save-export",
            json={
                "type": "variant-pack",
                "exam": clean_exam,
                "format": "pdf",
                "questionIds": ["s2-q3", "s2-q3b"],
                "shuffleOptions": False,
            },
        )
        assert r_short_zip.status_code == 200, r_short_zip.text
        short_zip_path = out_dir / "s2_short_pack.zip"
        short_zip_path.write_bytes(client.get(r_short_zip.json()["url"]).content)

    tea_pngs = _render_pdf_to_pngs(pdf_tea, out_dir, "s2_teacher")
    clean_pngs = _render_pdf_to_pngs(pdf_clean, out_dir, "s2_clean_teacher")
    stu_pngs = _render_pdf_to_pngs(pdf_stu, out_dir, "s2_student")
    if _find_exe("MACH_PDFTOPPM", "pdftoppm") is not None:
        assert tea_pngs and clean_pngs and stu_pngs

    tea_pdf_text = "\n".join(_pdf_info(pdf_tea)["pages_text"])
    tea_html_text = html_tea.read_text(encoding="utf-8")

    with zipfile.ZipFile(short_zip_path) as zf:
        doi_chieu_html = zf.read("GIAO_VIEN/Doi_chieu_dap_an.html").decode("utf-8")
        (out_dir / "Doi_chieu_dap_an.html").write_text(doi_chieu_html, encoding="utf-8")

    # Kiểm phần phải xanh: \begin{cases}, $$\alpha\n+ x$$, bảng, quote đề
    assert r"\begin{cases}" not in tea_pdf_text
    assert r"\int_0^1" not in tea_pdf_text
    assert r"\sum_{i=1}" not in tea_pdf_text
    assert '<span class="punctuated-math">' in tea_html_text
    if pdftotext := _find_exe("MACH_PDFTOTEXT", "pdftotext"):
        for pdf in (pdf_tea, pdf_stu):
            layout_text = subprocess.check_output(
                [pdftotext, "-layout", "-enc", "UTF-8", str(pdf), "-"], encoding="utf-8"
            )
            assert any(line.split() in (["αx."], ["αx", "."]) for line in layout_text.splitlines())

    bugs: list[str] = []
    # 1. $\alpha\nx$ và $$\alpha\nx$$ trong PDF (mất <br> khi đọc textContent -> \alphax)
    if (
        "$\\alpha" in tea_pdf_text
        or "\\alphax" in tea_pdf_text
        or "αx" not in tea_pdf_text.replace(" ", "")
    ):
        bugs.append(
            "S2.1 Công thức xuống dòng giữa \\alpha và x bị vỡ ($\\alpha\\nx$ lộ raw "
            f"hoặc $$\\alpha\\nx$$ thành \\alphax trong Chrome PDF): "
            f"{tea_pngs[0] if tea_pngs else pdf_tea}"
        )
    # 2. Chú thích ảnh / hình có $...$ bị gọi plain() thay vì inline_html() -> lộ raw LaTeX
    if r"\frac{\alpha}{x}" in tea_pdf_text or r"\Delta ABC" in tea_pdf_text:
        bugs.append(
            "S2.2 Chú thích ảnh/hình lộ raw LaTeX ($...$) do _image_html/figure "
            f"dùng plain() thay vì inline_html(): {tea_pngs}"
        )
    # 3. Trích dẫn evidence.quote dùng plain() ở local_documents.py:1839 -> lộ raw LaTeX
    if r"\frac{-b}{2a}" in tea_pdf_text:
        bugs.append(
            "S2.3 Trích dẫn evidence.quote trong <blockquote> bản GV lộ raw LaTeX ($...$) "
            f"do dùng plain(): {tea_pngs}"
        )
    # 4. Bảng đáp án nhanh bản GV & Doi_chieu_dap_an.html không render KaTeX cho đáp án LaTeX
    if r"$\frac{1}{2}$" in tea_pdf_text:
        bugs.append(
            "S2.4 Bảng đáp án nhanh (_teacher_answer_summary_html) lộ raw $\\frac{1}{2}$ "
            f"do dùng plain(): {tea_pngs}"
        )
    if r"$\frac{1}{2}$" in doi_chieu_html and "katex" not in doi_chieu_html.lower():
        bugs.append(
            "S2.5 Doi_chieu_dap_an.html không nạp KaTeX/MathML nên đáp án $\\frac{1}{2}$ "
            f"hiển thị thô: {out_dir / 'Doi_chieu_dap_an.html'}"
        )
    # 5. Công thức $$...$$ trong văn bản thường bị bọc <span class="math"> thiếu data-display
    if (
        'data-display="true"' not in tea_html_text.split("s2-q4")[0]
        and r"\sum_{k=1}^n" in tea_html_text
    ):
        q4_slice = tea_html_text[tea_html_text.find("Công thức riêng dòng") :]
        if 'data-display="true"' not in q4_slice.split("</section>")[0]:
            bugs.append(
                "S2.6 Công thức $$\\sum_{k=1}^n k^2$$ trong văn bản thường không có "
                "data-display='true' (inline_html dùng math_parts bỏ qua cờ is_display)"
            )

    _record_json(
        "s2/s2_findings.json",
        {
            "preflight_inline_newline_blocking": [
                b["message"] for b in preflight_bad["blockingIssues"]
            ],
            "preflight_clean_ready": preflight_clean["ready"],
            "tea_pngs": [str(p) for p in tea_pngs],
            "stu_pngs": [str(p) for p in stu_pngs],
            "bugs": bugs,
        },
    )
    if bugs:
        pytest.fail("\n".join(bugs))


# ==============================================================================
# S3 — Ảnh 1400×500 (richDoc, lời giải thường, bước 2), Bảng 8 cột, Code dài (A4 & A5)
# ==============================================================================


def _build_s3_exam(paper_size: str) -> tuple[dict[str, Any], bytes]:
    png_bytes, data_uri = _make_corner_marker_image(1400, 500, fmt="PNG")
    step1_doc = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "content": [{"type": "text", "text": "Bước 1: Đọc dữ kiện từ hình richDoc."}],
            }
        ],
    }
    step2_doc = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "content": [
                    {
                        "type": "text",
                        "text": "STEP2_IMAGE_MARKER: Quan sát hình 1400x500 ở bước 2:",
                    }
                ],
            },
            {
                "type": "image",
                "attrs": {"src": data_uri, "alt": "Hình ở bước 2 lời giải"},
            },
        ],
    }
    stem_doc = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "content": [
                    {
                        "type": "text",
                        "text": "RICHDOC_IMAGE_MARKER: Ảnh 1400x500 trong richDoc:",
                    }
                ],
            },
            {
                "type": "image",
                "attrs": {"src": data_uri, "alt": "Hình 1400x500 richDoc"},
            },
        ],
    }
    expl_doc = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "content": [
                    {
                        "type": "text",
                        "text": "EXPLDOC_IMAGE_MARKER: Ảnh 1400x500 trong lời giải thường:",
                    }
                ],
            },
            {
                "type": "image",
                "attrs": {"src": data_uri, "alt": "Hình lời giải thường"},
            },
        ],
    }
    long_code_lines = [
        f"def compute_step_{idx:02d}(value_{idx:02d}): return value_{idx:02d} * 2 + {idx}"
        for idx in range(1, 56)
    ]
    long_code_lines.append(
        "LONG_UNBROKEN_TOKEN_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_"
        "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
    )
    long_code_lines.append("# CODE_END_MARKER_99")
    code_doc = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "content": [{"type": "text", "text": "Đọc đoạn mã nguồn dài sau:"}],
            },
            {
                "type": "codeBlock",
                "content": [{"type": "text", "text": "\n".join(long_code_lines)}],
            },
        ],
    }

    exam = {
        "id": f"s3-exam-{paper_size}",
        "revision": 1,
        "title": f"Đề kiểm định S3 ({paper_size})",
        "subject": "Tin học",
        "grade": "12",
        "minutes": 45,
        "workflowStatus": "approved",
        "layout": {
            "examPreset": "bgd_thpt_2025",
            "paperSize": paper_size,
            "solutionMode": "both",
        },
        "questions": [
            {
                "id": "s3-q1-images",
                "v": 1,
                "type": "mcq",
                "points": 4.0,
                "stem": project(stem_doc, []),
                "richDoc": stem_doc,
                "images": [{"data": data_uri, "caption": "Hình 1400x500 trong q.images"}],
                "options": ["Phương án A", "Phương án B", "Phương án C", "Phương án D"],
                "answer": 0,
                "answerKnown": True,
                "explanation": project(expl_doc, []),
                "explanationDoc": expl_doc,
                "solutionSteps": [
                    project(step1_doc, []),
                    project(step2_doc, []),
                ],
                "solutionStepsDoc": [step1_doc, step2_doc],
            },
            {
                "id": "s3-q2-table8",
                "v": 1,
                "type": "short",
                "points": 3.0,
                "stem": "Bảng 8 cột chuỗi dài không dấu cách:",
                "tables": [
                    {
                        "caption": "Bảng 8 cột kiểm tràn lề",
                        "headers": [f"C{i}" for i in range(1, 9)],
                        "rows": [
                            [
                                "COT1_KHONGDAUCACH_ABCDEFGH123456",
                                "COT2_KHONGDAUCACH_ABCDEFGH123456",
                                "COT3_KHONGDAUCACH_ABCDEFGH123456",
                                "COT4_KHONGDAUCACH_ABCDEFGH123456",
                                "COT5_KHONGDAUCACH_ABCDEFGH123456",
                                "COT6_KHONGDAUCACH_ABCDEFGH123456",
                                "COT7_KHONGDAUCACH_ABCDEFGH123456",
                                "COL8_CUOI_BANG",
                            ]
                        ],
                    }
                ],
                "answerText": "8",
                "answerKnown": True,
                "explanation": "Cột cuối là COL8_CUOI_BANG.",
            },
            {
                "id": "s3-q3-code",
                "v": 1,
                "type": "essay",
                "points": 3.0,
                "stem": project(code_doc, []),
                "richDoc": code_doc,
                "explanation": "Mã kết thúc ở CODE_END_MARKER_99.",
                "rubric": [{"text": "Nêu đúng CODE_END_MARKER_99.", "points": 3.0}],
            },
        ],
    }
    return exam, png_bytes


def test_s3_1400x500_images_step2_8col_table_and_long_code_a4_a5(tmp_path: Path) -> None:
    out_dir = _audit_root() / "s3"
    out_dir.mkdir(parents=True, exist_ok=True)
    app = create_app(tmp_path / "ws")

    results: dict[str, Any] = {}
    bugs: list[str] = []

    with TestClient(app, headers=ORIGIN) as client:
        for paper_size in ("A4", "A5"):
            exam, _ = _build_s3_exam(paper_size)
            for role, is_teacher in (("teacher", True), ("student", False)):
                res = client.post(
                    "/api/save-export",
                    json={
                        "type": "exam",
                        "exam": exam,
                        "format": "pdf",
                        "teacher": is_teacher,
                    },
                )
                assert res.status_code == 200, res.text
                pdf_path = out_dir / f"s3_{paper_size.lower()}_{role}.pdf"
                pdf_path.write_bytes(client.get(res.json()["url"]).content)
                pngs = _render_pdf_to_pngs(pdf_path, out_dir, f"s3_{paper_size.lower()}_{role}")
                pinfo = _pdf_info(pdf_path)
                full_text = "\n".join(pinfo["pages_text"])
                total_images = sum(pinfo["images_per_page"])

                # Xuất HTML & DOCX để đối chiếu cấu trúc thật
                html_str = exam_html(exam, is_teacher, "http://127.0.0.1")
                (out_dir / f"s3_{paper_size.lower()}_{role}.html").write_text(
                    html_str, encoding="utf-8"
                )
                docx_bytes = export_docx(exam, is_teacher, chrome_path())
                docx_path = out_dir / f"s3_{paper_size.lower()}_{role}.docx"
                docx_path.write_bytes(docx_bytes)

                with zipfile.ZipFile(io.BytesIO(docx_bytes)) as zf:
                    media_files = [n for n in zf.namelist() if n.startswith("word/media/")]
                    doc_xml = zf.read("word/document.xml").decode("utf-8")

                docx_text = _extract_docx_text(docx_bytes)
                # Trên A5 các ô có thể xuống dòng. So cả hàng để lời giải GV
                # nhắc lại cột cuối không che việc mất dữ liệu trong bảng.
                row_tokens = exam["questions"][1]["tables"][0]["rows"][0]
                has_printed_row = "".join(row_tokens) in "".join(full_text.split())
                results[f"{paper_size}_{role}"] = {
                    "pdf_pages": pinfo["pages"],
                    "page_sizes_pt": pinfo["page_sizes_pt"],
                    "images_per_page": pinfo["images_per_page"],
                    "total_pdf_images": total_images,
                    "has_col8_text": has_printed_row,
                    "has_col8_docx": "COL8_CUOI_BANG" in docx_text,
                    "has_code_end_text": "CODE_END_MARKER_99" in full_text,
                    "has_code_end_docx": "CODE_END_MARKER_99" in docx_text,
                    "docx_media_count": len(media_files),
                    "pngs": [str(p) for p in pngs],
                }

                if not has_printed_row:
                    bugs.append(
                        f"S3 ({paper_size} {role} PDF): Bảng 8 cột chuỗi dài không dấu cách "
                        "bị tràn cắt ngang mép phải trang in, mất cột cuối (COL8_CUOI_BANG "
                        f"không có trong PDF text): {pngs}"
                    )
                if "CODE_END_MARKER_99" not in full_text:
                    bugs.append(
                        f"S3 ({paper_size} {role} PDF): Khối mã nguồn dài bị thiếu dấu kết thúc "
                        f"CODE_END_MARKER_99: {pngs}"
                    )

                if is_teacher:
                    # Bước 2 (solutionStepsDoc[1]): kỳ vọng >= 4 ảnh
                    step2_img_in_html = (
                        html_str.count("<img ") >= 4 and "Hình ở bước 2 lời giải" in html_str
                    )
                    if not step2_img_in_html:
                        bugs.append(
                            f"S3 ({paper_size} GV): Bước 2 lời giải (solutionStepsDoc[1]) "
                            f"KHÔNG được render ảnh trong HTML/PDF "
                            f"(chỉ có {html_str.count('<img ')} <img>; bỏ qua solutionStepsDoc)."
                        )
                    blip_count = len(re.findall(r"<a:blip\b", doc_xml))
                    has_step2_descr = "Hình ở bước 2 lời giải" in doc_xml
                    if not media_files or blip_count < 4 or not has_step2_descr:
                        bugs.append(
                            f"S3 ({paper_size} GV DOCX): Bước 2 lời giải "
                            "(solutionStepsDoc[1]) KHÔNG nhúng đủ ảnh vào Word "
                            f"(chỉ có {blip_count} <a:blip>, word/media có {len(media_files)} tệp)."
                        )

                # Kiểm hình trong richDoc không có max-width:100% ở CSS -> tràn mép phải A5
                rich_img_tag = re.search(
                    r'<img src="data:image/png;base64,[^"]+" alt="Hình 1400x500 richDoc">',
                    html_str,
                )
                has_global_img_rule = bool(
                    re.search(r"(?:^|\})img\{[^}]*max-width\s*:\s*100%", html_str)
                )
                if rich_img_tag and not has_global_img_rule:
                    bugs.append(
                        f"S3 ({paper_size} {role}): Ảnh 1400x500 trong richDoc dùng "
                        "_image_html(in_cell=True) không có CSS max-width:100% cho img "
                        f"ngoài <td>/<figure>, gây tràn cắt góc phải TR/BR: {pngs}"
                    )

                # Kiểm DOCX A5 độ rộng ảnh q.images vượt trang (6.85in = 174mm > 148mm A5)
                if paper_size == "A5":
                    extents = [
                        int(m.group(1))
                        for m in re.finditer(r'<wp:extent cx="(\d+)" cy="(\d+)"', doc_xml)
                    ]
                    max_emu = max(extents, default=0)
                    if max_emu > 5_328_000:
                        bugs.append(
                            f"S3 (A5 {role} DOCX): WordWriter.picture() gắn cứng "
                            f"max_w=6.85in ({max_emu} EMU ≈ {max_emu / 36000:.1f}mm) "
                            "vượt cả khổ giấy A5 148mm!"
                        )

    _record_json("s3/s3_findings.json", {"results": results, "bugs": bugs})
    if bugs:
        pytest.fail("\n".join(bugs))


# ==============================================================================
# S4 & Đợt 5 — Khổ giấy, Phân trang, Preflight vs Thật, Audio, Watermark, Lề, LaTeX
# ==============================================================================


def test_s4_paper_sizes_and_matrix_spec_orientations(tmp_path: Path) -> None:
    out_dir = _audit_root() / "s4" / "sizes"
    out_dir.mkdir(parents=True, exist_ok=True)
    app = create_app(tmp_path / "ws")

    base_exam = _build_s1_exam(preset="bgd_thpt_2025")
    base_exam["matrix"] = [
        {
            "chapter": "Chương I",
            "topic": "Hàm số và đồ thị",
            "type": "mcq",
            "targets": [1, 0, 0, 0],
            "points": 2.5,
            "requirements": ["Nhận biết cực trị"],
        },
        {
            "chapter": "Chương II",
            "topic": "Mũ và logarit",
            "type": "truefalse",
            "targets": [0, 1, 0, 0],
            "points": 2.5,
            "requirements": ["", "Hiểu tính chất"],
        },
    ]

    recorded: dict[str, Any] = {}
    with TestClient(app, headers=ORIGIN) as client:
        for label, paper_size, orientation in (
            ("a4_portrait", "A4", "portrait"),
            ("a5_portrait", "A5", "portrait"),
            ("a4_landscape", "A4", "landscape"),
        ):
            ex = deepcopy(base_exam)
            ex["layout"]["paperSize"] = paper_size
            ex["layout"]["orientation"] = orientation
            res = client.post(
                "/api/save-export",
                json={"type": "exam", "exam": ex, "format": "pdf", "teacher": False},
            )
            assert res.status_code == 200, res.text
            pdf_p = out_dir / f"exam_{label}.pdf"
            pdf_p.write_bytes(client.get(res.json()["url"]).content)
            pinfo = _pdf_info(pdf_p)
            _render_pdf_to_pngs(pdf_p, out_dir, f"exam_{label}")
            w_pt, h_pt = pinfo["page_sizes_pt"][0]
            recorded[f"exam_{label}"] = {"w_pt": w_pt, "h_pt": h_pt, "pages": pinfo["pages"]}
            if label == "a4_portrait":
                assert 590 <= w_pt <= 600 and 838 <= h_pt <= 846
            elif label == "a5_portrait":
                assert 415 <= w_pt <= 425 and 590 <= h_pt <= 600
            else:
                assert 838 <= w_pt <= 846 and 590 <= h_pt <= 600

            # Kiểm DOCX cũng khớp khổ giấy
            docx_bytes = export_docx(ex, False, chrome_path())
            doc = Document(io.BytesIO(docx_bytes))
            sec = doc.sections[0]
            w_mm = round(sec.page_width.mm, 1)
            h_mm = round(sec.page_height.mm, 1)
            recorded[f"docx_{label}"] = {"w_mm": w_mm, "h_mm": h_mm}
            if label == "a4_portrait":
                assert abs(w_mm - 210.0) < 0.5 and abs(h_mm - 297.0) < 0.5
            elif label == "a5_portrait":
                assert abs(w_mm - 148.0) < 0.5 and abs(h_mm - 210.0) < 0.5
            else:
                assert abs(w_mm - 297.0) < 0.5 and abs(h_mm - 210.0) < 0.5

        # Ma trận & Đặc tả: portrait vs landscape (HTML -> Chrome PDF + DOCX)
        for orient in ("portrait", "landscape"):
            spec_html = export_matrix_specification_html(base_exam, orientation=orient)
            spec_pdf = _chrome_html_to_pdf(spec_html, out_dir / f"spec_{orient}.pdf")
            _render_pdf_to_pngs(spec_pdf, out_dir, f"spec_{orient}")
            sw, sh = _pdf_info(spec_pdf)["page_sizes_pt"][0]
            recorded[f"spec_{orient}_pdf"] = {"w_pt": sw, "h_pt": sh}
            if orient == "portrait":
                assert sw < sh
            else:
                assert sw > sh
            spec_docx = export_matrix_specification_docx(base_exam, orientation=orient)
            s_doc = Document(io.BytesIO(spec_docx))
            recorded[f"spec_{orient}_docx"] = {
                "w_mm": round(s_doc.sections[0].page_width.mm, 1),
                "h_mm": round(s_doc.sections[0].page_height.mm, 1),
            }

        # Teaching matrix A4 landscape (HTML -> Chrome PDF + DOCX)
        tm_req = MatrixExportRequest(
            matrix=MatrixTemplate(
                title="Ma trận S4",
                subject="Toán",
                grade="12",
                rows=base_exam["matrix"],
            ),
            format="html",
            section="all",
        )
        tm_html = export_template(tm_req)
        assert isinstance(tm_html, str)
        tm_pdf = _chrome_html_to_pdf(tm_html, out_dir / "teaching_matrix_landscape.pdf")
        tm_w, tm_h = _pdf_info(tm_pdf)["page_sizes_pt"][0]
        assert tm_w > tm_h
        tm_docx = export_template(
            MatrixExportRequest(matrix=tm_req.matrix, format="docx", section="all")
        )
        assert isinstance(tm_docx, bytes)
        tm_doc = Document(io.BytesIO(tm_docx))
        assert tm_doc.sections[0].page_width.mm > tm_doc.sections[0].page_height.mm
        recorded["teaching_matrix"] = {"pdf_pt": (tm_w, tm_h)}

    _record_json("s4/sizes/paper_sizes_report.json", recorded)


def test_s4_orphan_headings_variant_pagebreak_2col_and_truefalse(tmp_path: Path) -> None:
    out_dir = _audit_root() / "s4" / "pagination"
    out_dir.mkdir(parents=True, exist_ok=True)

    # 1. Tạo đề ép tiêu đề PHẦN II rơi sát cuối trang 1 để kiểm đi cùng Câu 1
    filler_mcqs = [
        {
            "id": f"f-{i}",
            "v": 1,
            "type": "mcq",
            "points": 0.25,
            "stem": (
                f"Câu trắc nghiệm đệm số {i}: Cho hàm số $y = x^{i % 3 + 1} + {i}$. "
                "Chọn khẳng định đúng:"
            ),
            "options": ["A", "B", "C", "D"],
            "answer": 0,
            "answerKnown": True,
        }
        for i in range(1, 13)
    ]
    orphan_exam = {
        "id": "s4-orphan-test",
        "revision": 1,
        "title": "Kiểm tra tiêu đề Phần đi cùng Câu 1 & nhãn A/C 2 cột",
        "subject": "Toán",
        "grade": "12",
        "minutes": 45,
        "layout": {
            "examPreset": "bgd_thpt_2025",
            "mcqColumns": 2,
            "mcqLayout": "fixed",
        },
        "questions": [
            *filler_mcqs,
            {
                "id": "tf-after-part",
                "v": 1,
                "type": "truefalse",
                "points": 1.0,
                "stem": "Xét tính đúng sai của các mệnh đề sau (câu đầu PHẦN II):",
                "options": [
                    "Mệnh đề đầu tiên",
                    "Mệnh đề thứ hai",
                    "Mệnh đề thứ ba",
                    "Mệnh đề thứ tư",
                ],
                "truthValues": [True, False, True, False],
                "answerKnown": True,
            },
        ],
    }
    res_part = export_file(
        {"type": "exam", "exam": orphan_exam, "format": "pdf", "teacher": False},
        out_dir,
        "http://127.0.0.1",
    )
    pdf_part = out_dir / res_part["filename"]
    pngs_part = _render_pdf_to_pngs(pdf_part, out_dir, "orphan_part")
    pinfo_part = _pdf_info(pdf_part)
    # Tìm trang chứa "PHẦN II" và trang chứa câu đầu Phần II ("Xét tính đúng sai")
    p_part2 = next(idx for idx, txt in enumerate(pinfo_part["pages_text"]) if "PHẦN II" in txt)
    p_tf = next(
        idx
        for idx, txt in enumerate(pinfo_part["pages_text"])
        if "Xét tính đúng sai của các mệnh đề sau" in txt
    )
    assert p_part2 == p_tf, (
        f"Tiêu đề PHẦN II bị mồ côi ở trang {p_part2 + 1}, câu đầu nằm ở trang {p_tf + 1}"
    )

    # 2. Kiểm tra track_plan (PHẦN CHUNG / Hướng 1) khi Câu đầu Hướng có pageBreak=True
    track_exam = {
        "id": "s4-track-pb",
        "revision": 1,
        "title": "Đề 2 hướng có pageBreak ở câu đầu Hướng 1",
        "subject": "Tin học",
        "grade": "12",
        "minutes": 45,
        "layout": {"examPreset": "classic"},
        "questions": [
            {
                "id": "tq1",
                "v": 1,
                "type": "mcq",
                "stem": "Câu phần chung 1.",
                "options": ["1", "2", "3", "4"],
                "answer": 0,
                "answerKnown": True,
            },
            {
                "id": "tq2",
                "v": 1,
                "type": "mcq",
                "choiceGroup": "KHMT",
                "pageBreak": True,
                "stem": "Câu đầu hướng KHMT.",
                "options": ["1", "2", "3", "4"],
                "answer": 0,
                "answerKnown": True,
            },
            {
                "id": "tq3",
                "v": 1,
                "type": "mcq",
                "choiceGroup": "UD",
                "stem": "Câu đầu hướng Ứng dụng.",
                "options": ["1", "2", "3", "4"],
                "answer": 0,
                "answerKnown": True,
            },
        ],
    }
    res_track = export_file(
        {"type": "exam", "exam": track_exam, "format": "pdf", "teacher": False},
        out_dir,
        "http://127.0.0.1",
    )
    pdf_track = out_dir / res_track["filename"]
    pngs_track = _render_pdf_to_pngs(pdf_track, out_dir, "track_pb")
    pinfo_track = _pdf_info(pdf_track)

    # 3. Kiểm tra pageBreak giữ đúng vị trí sau đảo mã (exam_variant)
    var_exam = exam_variant(
        orphan_exam,
        {"questionIds": ["f-1", "f-2", "f-3", "f-4"], "offset": 1, "shuffleOptions": True},
    )
    var_exam["questions"][2]["pageBreak"] = True
    res_var_pb = export_file(
        {"type": "exam", "exam": var_exam, "format": "pdf", "teacher": False},
        out_dir,
        "http://127.0.0.1",
    )
    pinfo_var_pb = _pdf_info(out_dir / res_var_pb["filename"])
    assert pinfo_var_pb["pages"] >= 2

    # 4. Kiểm tra 2 cột A/C + truefalse a) b) c) d) trên classic vs bgd_thpt_2025
    classic_2col = deepcopy(orphan_exam)
    classic_2col["layout"] = {"examPreset": "classic", "mcqColumns": 2, "mcqLayout": "fixed"}
    classic_html = exam_html(classic_2col, False, "http://127.0.0.1")
    bgd_html = exam_html(orphan_exam, False, "http://127.0.0.1")
    res_c2 = export_file(
        {"type": "exam", "exam": classic_2col, "format": "pdf", "teacher": False},
        out_dir,
        "http://127.0.0.1",
    )
    pngs_c2 = _render_pdf_to_pngs(out_dir / res_c2["filename"], out_dir, "classic_2col")

    bugs: list[str] = []
    # Bug A: track_plan heading bị mồ côi trang 1 khi câu đầu Hướng có pageBreak=True
    p_track_hdr = next(
        (i for i, t in enumerate(pinfo_track["pages_text"]) if "Hướng 1: KHMT" in t), -1
    )
    p_track_q = next(
        (i for i, t in enumerate(pinfo_track["pages_text"]) if "Câu đầu hướng KHMT" in t), -1
    )
    if p_track_hdr != p_track_q:
        bugs.append(
            f"S4 (Mồ côi tiêu đề Hướng): 'PHẦN RIÊNG / Hướng 1: KHMT' nằm ở trang "
            f"{p_track_hdr + 1}, tách khỏi câu đầu tiên nằm ở trang {p_track_q + 1} "
            f"(HTML đặt page-break trên <section> sau tiêu đề hướng): {pngs_track}"
        )

    # Ghi nhận sai khác classic vs bgd ở truefalse a. vs a)
    c2_pdf_text = "\n".join(_pdf_info(out_dir / res_c2["filename"])["pages_text"])
    if "a)" not in c2_pdf_text and "a." in c2_pdf_text:
        bugs.append(
            "S4 (Đúng/Sai classic): preset 'classic' dùng <ol type='a'> mặc định "
            f"trình duyệt in thành 'a. b. c. d.' thay vì 'a) b) c) d)': {pngs_c2}"
        )

    _record_json(
        "s4/pagination/pagination_report.json",
        {
            "part2_page": p_part2 + 1,
            "part2_first_q_page": p_tf + 1,
            "track_header_page": p_track_hdr + 1,
            "track_q_page": p_track_q + 1,
            "classic_has_counter_css": "counter(tf_c" in classic_html,
            "bgd_has_counter_css": "counter(tf_c" in bgd_html,
            "pngs_part": [str(p) for p in pngs_part],
            "pngs_track": [str(p) for p in pngs_track],
            "pngs_c2": [str(p) for p in pngs_c2],
            "bugs": bugs,
        },
    )
    if bugs:
        pytest.fail("\n".join(bugs))


def test_s4_preflight_estimate_vs_real_pdf_25_questions(tmp_path: Path) -> None:
    """Đo số trang preflight vs số trang PDF thật HS & GV trên đề 25 câu."""
    out_dir = _audit_root() / "s4" / "preflight_25q"
    out_dir.mkdir(parents=True, exist_ok=True)

    questions: list[dict[str, Any]] = []
    # 14 MCQ + 4 Đúng/Sai + 4 Trả lời ngắn + 3 Tự luận = 25 câu có lời giải chi tiết
    for i in range(1, 15):
        questions.append(
            {
                "id": f"p25-mcq-{i}",
                "v": 1,
                "type": "mcq",
                "points": 0.25,
                "stem": (
                    f"Cho hàm số $f_{i}(x) = x^3 - {i + 1}x^2 + {2 * i}x - 1$. "
                    f"Xác định khoảng đồng biến và giá trị cực đại của hàm số trên $[0; 5]$."
                ),
                "options": [
                    f"Khoảng $(0; {i})$",
                    f"Khoảng $({i}; +\\infty)$",
                    f"Khoảng $(-\\infty; {i})$",
                    "Không có cực trị",
                ],
                "answer": 0,
                "answerKnown": True,
                "explanation": (
                    f"Tính đạo hàm $f'_{i}(x) = 3x^2 - {2 * (i + 1)}x + {2 * i}$. "
                    f"Lập bảng biến thiên suy ra hàm đồng biến trên $(0; {i})$."
                ),
                "solutionSteps": [
                    f"Bước tính đạo hàm: $f'_{i}(x) = 3x^2 - {2 * (i + 1)}x + {2 * i}$.",
                    "Giải phương trình $f'(x) = 0$ tìm các điểm cực trị.",
                    "Kết luận khoảng đồng biến và chọn đáp án A.",
                ],
                "independentCheck": {
                    "provider": "deepseek",
                    "model": "deepseek-chat",
                    "modelFamily": "deepseek",
                    "verdict": "matched",
                    "matched": True,
                    "answer": 0,
                    "solution": f"Kiểm chứng độc lập: $f'_{i}(x) > 0$ trên $(0; {i})$.",
                    "reason": "Khớp nghiệm đạo hàm và dấu tam thức.",
                    "optionVerdicts": ["correct", "incorrect", "incorrect", "incorrect"],
                },
            }
        )
    for i in range(1, 5):
        questions.append(
            {
                "id": f"p25-tf-{i}",
                "v": 1,
                "type": "truefalse",
                "points": 1.0,
                "stem": f"Xét mô hình tăng trưởng số {i} theo công thức $N(t) = 100e^{{0.2t}}$:",
                "options": [
                    "Số lượng ban đầu tại $t = 0$ là $100$.",
                    "Hàm số nghịch biến theo thời gian $t \\ge 0$.",
                    "Tốc độ tăng trưởng tức thời tỉ lệ thuận với $N(t)$.",
                    "Sau $t = 5$ đơn vị thời gian, $N(5) = 100e$.",
                ],
                "truthValues": [True, False, True, True],
                "answerKnown": True,
                "explanation": (
                    "Kiểm tra lần lượt tại $t=0$, đạo hàm $N'(t)=20e^{0.2t}>0$ và $t=5$."
                ),
                "solutionSteps": [
                    "Thay $t=0$ vào $N(t)$ được $100$.",
                    "Tính đạo hàm $N'(t) = 0.2 N(t) > 0$.",
                    "Kiểm tra giá trị $N(5) = 100e$.",
                ],
            }
        )
    for i in range(1, 5):
        questions.append(
            {
                "id": f"p25-sh-{i}",
                "v": 1,
                "type": "short",
                "points": 0.5,
                "stem": (
                    f"Tính tích phân $I_{i} = \\int_0^{{{i}}} (2x + 1)\\,dx$ "
                    "và làm tròn đến hàng phần trăm."
                ),
                "answerText": str(i * i + i),
                "answerKnown": True,
                "explanation": (
                    f"Nguyên hàm là $x^2 + x$, thay cận từ $0$ đến ${i}$ được {i * i + i}."
                ),
                "solutionSteps": [
                    "Tìm nguyên hàm $F(x) = x^2 + x$.",
                    f"Tính $F({i}) - F(0) = {i * i + i}$.",
                ],
            }
        )
    for i in range(1, 4):
        questions.append(
            {
                "id": f"p25-es-{i}",
                "v": 1,
                "type": "essay",
                "points": 0.5,
                "stem": (
                    f"Chứng minh bất đẳng thức $x^2 + y^2 + {i} \\ge 2xy + {i}$ "
                    "với mọi số thực $x, y$."
                ),
                "explanation": "Biến đổi tương đương $(x - y)^2 \\ge 0$ luôn đúng.",
                "solutionSteps": [
                    "Chuyển toàn bộ các hạng tử sang vế trái.",
                    "Nhóm hằng đẳng thức $(x-y)^2 \\ge 0$ và kết luận dấu bằng.",
                ],
                "rubric": [
                    {"text": "Chuyển vế và thu gọn đúng về $(x-y)^2 \\ge 0$.", "points": 0.25},
                    {"text": "Nêu đúng điều kiện xảy ra dấu bằng $x = y$.", "points": 0.25},
                ],
            }
        )

    measurements: dict[str, Any] = {}
    for preset, paper_size in (
        ("classic", "A4"),
        ("bgd_thpt_2025", "A4"),
        ("classic", "A5"),
    ):
        exam = {
            "id": f"p25-{preset}-{paper_size}",
            "revision": 1,
            "title": f"Đề kiểm tra 25 câu ({preset} {paper_size})",
            "subject": "Toán",
            "grade": "12",
            "minutes": 90,
            "department": "Sở GD&ĐT Kiểm Chứng",
            "school": "Trường THPT Độc Lập",
            "workflowStatus": "approved",
            "layout": {"examPreset": preset, "paperSize": paper_size, "solutionMode": "both"},
            "questions": questions,
        }
        preflight = audit_export_preflight(exam)
        est_pages = preflight["summary"]["estimatedA4PageCount"]
        est_stu = preflight["summary"]["estimatedStudentPageCount"]
        est_tea = preflight["summary"]["estimatedTeacherPageCount"]

        stu_meta = export_file(
            {"type": "exam", "exam": exam, "format": "pdf", "teacher": False},
            out_dir / f"{preset}_{paper_size}_stu",
            "http://127.0.0.1",
        )
        tea_meta = export_file(
            {"type": "exam", "exam": exam, "format": "pdf", "teacher": True},
            out_dir / f"{preset}_{paper_size}_tea",
            "http://127.0.0.1",
        )
        stu_pdf = out_dir / f"{preset}_{paper_size}_stu" / stu_meta["filename"]
        tea_pdf = out_dir / f"{preset}_{paper_size}_tea" / tea_meta["filename"]
        stu_pages = _pdf_info(stu_pdf)["pages"]
        tea_pages = _pdf_info(tea_pdf)["pages"]
        if preset == "bgd_thpt_2025" and paper_size == "A4":
            _render_pdf_to_pngs(stu_pdf, out_dir, "25q_bgd_a4_stu")
            _render_pdf_to_pngs(tea_pdf, out_dir, "25q_bgd_a4_tea")
        measurements[f"{preset}_{paper_size}"] = {
            "preflight_estimated_pages": est_pages,
            "estimated_student_pages": est_stu,
            "estimated_teacher_pages": est_tea,
            "actual_student_pdf_pages": stu_pages,
            "actual_teacher_pdf_pages": tea_pages,
            "student_diff": stu_pages - est_stu,
            "teacher_diff": tea_pages - est_tea,
        }

    _record_json("s4/preflight_25q/measurements.json", measurements)
    # Giữ ngưỡng tái hiện cũ trên đúng số ước tính dành cho GV.
    bgd_a4 = measurements["bgd_thpt_2025_A4"]
    assert bgd_a4["actual_student_pdf_pages"] >= 1
    assert bgd_a4["actual_teacher_pdf_pages"] > bgd_a4["actual_student_pdf_pages"]
    assert bgd_a4["teacher_diff"] < 3, bgd_a4


def test_s4_invalid_print_config_audio_watermarks_margins_and_xelatex(tmp_path: Path) -> None:
    out_dir = _audit_root() / "s4" / "dot5"
    out_dir.mkdir(parents=True, exist_ok=True)
    app = create_app(tmp_path / "ws")

    _, wm_png_uri = _make_corner_marker_image(300, 120, fmt="PNG")
    _, wm_webp_uri = _make_corner_marker_image(300, 120, fmt="WEBP")
    _, q_png_uri = _make_corner_marker_image(900, 320, fmt="PNG")

    base_exam = {
        "id": "s4-dot5-exam",
        "revision": 1,
        "title": "Đề kiểm định Đợt 5",
        "subject": "Tiếng Anh",
        "grade": "12",
        "minutes": 45,
        "workflowStatus": "approved",
        "dataTitle": "Bảng 1. Số liệu khu vực",
        "dataChartTitle": "Biểu đồ thống kê khu vực",
        "dataHeaders": ["Khu vực", "Tỉ lệ (%)"],
        "data": [
            {"label": "Khu vực Đông Nam Bộ", "value": 45},
            {"label": "Đồng bằng sông Cửu Long dài", "value": 30},
            {"label": "$x_1$ Bắc", "value": 25},
        ],
        "audio": {"fileId": "aud-exam", "title": "Bài nghe tổng hợp", "maxPlays": 2},
        "passages": [
            {
                "id": "p-listen",
                "title": "Ngữ liệu nghe",
                "text": "Listen to the conversation.",
                "audio": {"fileId": "aud-pass", "title": "Track 02", "maxPlays": 1},
            }
        ],
        "questions": [
            {
                "id": "d5-q1",
                "v": 1,
                "type": "mcq",
                "points": 5.0,
                "passageId": "p-listen",
                "dataLinked": True,
                "stem": "Nghe đoạn hội thoại và xem biểu đồ:",
                "audio": {"fileId": "aud-q1", "title": "Câu 1 Audio", "maxPlays": 3},
                "images": [{"data": q_png_uri, "caption": "Ảnh câu hỏi"}],
                "options": ["A1", "B1", "C1", "D1"],
                "answer": 0,
                "answerKnown": True,
                "explanation": "Giải thích nghe.",
            },
            {
                "id": "d5-q2",
                "v": 1,
                "type": "essay",
                "points": 5.0,
                "stem": "Viết đoạn văn ngắn giải thích biểu đồ $\\frac{x+1}{2}$.",
                "explanation": "Gợi ý viết **mạch lạc** và *rõ ràng*.",
                "rubric": [{"text": "Đủ ý chính.", "points": 5.0}],
            },
        ],
    }

    report: dict[str, Any] = {}
    bugs: list[str] = []

    # 1. Cấu hình in không hợp lệ (fontSize="abc", 99, marginLeft=-5, paperSize="INVALID")
    invalid_exam = deepcopy(base_exam)
    invalid_exam["layout"] = {
        "fontSize": "abc",
        "marginLeft": -5,
        "paperSize": "INVALID",
    }
    inv_preflight = audit_export_preflight(invalid_exam)
    inv_cfg_abc = resolve_exam_paper_config(invalid_exam)
    invalid_99 = deepcopy(base_exam)
    invalid_99["layout"] = {"fontSize": 99, "marginLeft": -5, "paperSize": "INVALID"}
    inv_cfg_99 = resolve_exam_paper_config(invalid_99)
    inv_pdf = export_file(
        {"type": "exam", "exam": invalid_exam, "format": "pdf", "teacher": False},
        out_dir / "invalid_cfg",
        "http://127.0.0.1",
    )
    inv_docx = export_docx(invalid_exam, False, chrome_path())
    inv_tex = export_exam_latex(invalid_exam, teacher=False)
    report["invalid_config"] = {
        "preflight_ready": inv_preflight["ready"],
        "fontSize_abc_resolved": inv_cfg_abc["font_size"],
        "fontSize_99_resolved": inv_cfg_99["font_size"],
        "geometry_resolved": page_geometry(invalid_exam["layout"]),
        "pdf_ok": (out_dir / "invalid_cfg" / inv_pdf["filename"]).is_file(),
        "docx_ok": len(inv_docx) > 1000,
        "tex_ok": "\\documentclass" in inv_tex,
    }
    assert inv_cfg_abc["font_size"] == 15.0
    assert inv_cfg_99["font_size"] == 22.0
    assert page_geometry(invalid_exam["layout"])[2][3] == 5.0

    # 2. Nhãn biểu đồ & Audio trên giấy (có audioUrls vs không có audioUrls)
    html_no_urls = exam_html(base_exam, False, "http://127.0.0.1", [{"svg": "<svg></svg>"}])
    res_audio_pdf = export_file(
        {
            "type": "exam",
            "exam": base_exam,
            "format": "pdf",
            "teacher": False,
            "audioUrls": {
                "aud-exam": "data:audio/wav;base64,UklGRg==",
                "aud-pass": "data:audio/wav;base64,UklGRg==",
                "aud-q1": "data:audio/wav;base64,UklGRg==",
            },
        },
        out_dir / "audio_paper",
        "http://127.0.0.1",
    )
    audio_pdf_path = out_dir / "audio_paper" / res_audio_pdf["filename"]
    audio_pngs = _render_pdf_to_pngs(audio_pdf_path, out_dir / "audio_paper", "audio_paper")
    audio_pdf_text = "\n".join(_pdf_info(audio_pdf_path)["pages_text"])
    docx_audio_text = _extract_docx_text(export_docx(base_exam, False, chrome_path()))
    tex_audio = export_exam_latex(base_exam, teacher=False)

    report["audio_and_chart"] = {
        "html_without_audioUrls_has_audio": "Bài nghe tổng hợp" in html_no_urls,
        "pdf_with_audioUrls_has_title": "Bài nghe tổng hợp" in audio_pdf_text,
        "docx_has_audio_title": "Bài nghe tổng hợp" in docx_audio_text,
        "tex_has_audio_title": "Bài nghe tổng hợp" in tex_audio,
        "pdf_chart_text_snippet": [
            line
            for line in audio_pdf_text.splitlines()
            if "KV" in line
            or "Cửu" in line
            or "x_1" in line
            or "Bắc" in line
            or "Đồng bằng" in line
        ],
        "audio_pngs": [str(p) for p in audio_pngs],
    }
    if "Bài nghe tổng hợp" not in html_no_urls:
        bugs.append(
            "S4 (Audio trên giấy HTML/PDF khi không truyền audioUrls): _audio_html() "
            "bỏ qua hoàn toàn khối audio thay vì in dòng chỉ dẫn tệp nghe trên đề giấy."
        )
    if "Bài nghe tổng hợp" not in docx_audio_text or "Bài nghe tổng hợp" not in tex_audio:
        bugs.append(
            "S4 (Audio trên giấy DOCX/LaTeX): word_export.py và latex_export.py "
            "KHÔNG in bất kỳ thông tin audio/passageAudio nào lên đề thi."
        )
    if "$x_1$" in audio_pdf_text or "Đồng bằng s…" in audio_pdf_text:
        bugs.append(
            "S4 (Nhãn biểu đồ): Nhãn cột biểu đồ SVG dataChartSVG không render LaTeX "
            f"$x_1$ và cắt ngắn >11 ký tự ('Đồng bằng s…'/'KV Đông Nam…'): {audio_pngs}"
        )

    # 3. HeaderText / FooterText / WatermarkText / WatermarkImage (PNG vs WebP)
    chrome_ex = deepcopy(base_exam)
    chrome_ex["layout"] = {
        "examPreset": "classic",
        "headerText": "HEADER_TUY_CHINH_S4",
        "footerText": "FOOTER_TUY_CHINH_S4",
        "watermarkText": "BAN_NHAP_WM_S4",
        "watermarkImage": wm_png_uri,
        "showPageNumbers": True,
    }
    wm_html = exam_html(chrome_ex, False, "http://127.0.0.1", [{"svg": "<svg></svg>"}])
    wm_pdf_res = export_file(
        {"type": "exam", "exam": chrome_ex, "format": "pdf", "teacher": False},
        out_dir / "wm_png",
        "http://127.0.0.1",
    )
    wm_pdf_path = out_dir / "wm_png" / wm_pdf_res["filename"]
    wm_pngs = _render_pdf_to_pngs(wm_pdf_path, out_dir / "wm_png", "wm_png")
    wm_pdf_text = "\n".join(_pdf_info(wm_pdf_path)["pages_text"])
    if pdftohtml := _find_exe("MACH_PDFTOHTML", "pdftohtml"):
        placement = wm_pdf_path.with_name("placement.xml")
        subprocess.run([pdftohtml, "-xml", "-hidden", str(wm_pdf_path), str(placement)], check=True)
        for page in ET.parse(placement).getroot().findall("page"):
            label = next(
                t for t in page.findall("text") if "BAN_NHAP_WM_S4" in "".join(t.itertext())
            )
            # Nhận diện dấu ảnh 300 x 120 giữa các hình nội dung khác trên trang.
            logo = next(
                im
                for im in page.findall("image")
                if abs(int(im.attrib["width"]) / int(im.attrib["height"]) - 2.5) < 0.02
            )
            assert int(label.attrib["top"]) + int(label.attrib["height"]) < int(logo.attrib["top"])
    wm_docx_bytes = export_docx(chrome_ex, False, chrome_path())
    with zipfile.ZipFile(io.BytesIO(wm_docx_bytes)) as zf:
        docx_hdr_xml = (
            zf.read("word/header1.xml").decode("utf-8")
            if "word/header1.xml" in zf.namelist()
            else ""
        )
        docx_ftr_xml = (
            zf.read("word/footer1.xml").decode("utf-8")
            if "word/footer1.xml" in zf.namelist()
            else ""
        )
    wm_tex = export_exam_latex(chrome_ex, teacher=False)
    assert '<div class="watermark-pair">' in wm_html
    for field in ("headerText", "footerText", "watermarkText"):
        assert chrome_ex["layout"][field].replace("_", r"\_") in wm_tex
    if _find_exe("MACH_XELATEX", "xelatex"):
        _, wm_pages = _compile_xelatex(wm_tex, out_dir / "xelatex_watermark", "thong_tin_in")
        for page in wm_pages:
            for field in ("headerText", "footerText", "watermarkText"):
                assert chrome_ex["layout"][field] in page.replace(" ", "")

    # Kiểm WebP watermark trực tiếp vào backend
    webp_ex = deepcopy(base_exam)
    webp_ex["layout"] = {"watermarkImage": wm_webp_uri}
    webp_html_err = None
    webp_docx_err = None
    try:
        exam_html(webp_ex, False, "http://127.0.0.1", [{"svg": "<svg></svg>"}])
    except Exception as exc:
        webp_html_err = f"{type(exc).__name__}: {exc}"
    try:
        export_docx(webp_ex, False, chrome_path())
    except Exception as exc:
        webp_docx_err = f"{type(exc).__name__}: {exc}"

    report["chrome_and_watermarks"] = {
        "docx_has_headerText": "HEADER_TUY_CHINH_S4" in docx_hdr_xml,
        "docx_has_footerText": "FOOTER_TUY_CHINH_S4" in docx_ftr_xml,
        "docx_has_watermarkText": "BAN_NHAP_WM_S4" in docx_hdr_xml,
        "html_has_headerText": "HEADER_TUY_CHINH_S4" in wm_html,
        "html_has_footerText": "FOOTER_TUY_CHINH_S4" in wm_html,
        "html_has_watermarkText": "BAN_NHAP_WM_S4" in wm_html,
        "html_has_watermarkImage": "watermark-img" in wm_html,
        "pdf_has_headerText": "HEADER_TUY_CHINH_S4" in wm_pdf_text,
        "pdf_has_footerText": "FOOTER_TUY_CHINH_S4" in wm_pdf_text,
        "pdf_has_watermarkText": "BAN_NHAP_WM_S4" in wm_pdf_text,
        "tex_has_headerText": r"HEADER\_TUY\_CHINH\_S4" in wm_tex,
        "tex_has_watermarkText": r"BAN\_NHAP\_WM\_S4" in wm_tex,
        "webp_html_error": webp_html_err,
        "webp_docx_error": webp_docx_err,
        "wm_pngs": [str(p) for p in wm_pngs],
    }
    if "HEADER_TUY_CHINH_S4" not in wm_html or "FOOTER_TUY_CHINH_S4" not in wm_html:
        bugs.append(
            "S4 (Đầu/chân trang HTML & PDF): local_documents.exam_html bỏ qua hoàn toàn "
            "layout.headerText và layout.footerText (trong khi word_export hỗ trợ cả hai)."
        )
    if "BAN_NHAP_WM_S4" not in wm_html:
        bugs.append(
            "S4 (Hình mờ chữ HTML & PDF): local_documents.exam_html bỏ qua hoàn toàn "
            "layout.watermarkText (chỉ Word có VML watermarkText)."
        )
    if webp_html_err or webp_docx_err:
        bugs.append(
            "S4 (Hình mờ WebP): UI mvp.js accept='.png,.jpg,.jpeg,.webp' cho phép chọn WebP, "
            f"nhưng backend watermark_image_bytes() chỉ nhận PNG/JPEG và ném lỗi -> "
            f"HTML={webp_html_err}, DOCX={webp_docx_err}"
        )

    # 3b. Kiểm câu dùng pointsQ4=8 (2 điểm) không có trường points
    q4_exam = {
        "id": "s4-pointsq4-test",
        "revision": 1,
        "title": "Kiểm pointsQ4",
        "layout": {"examPreset": "bgd_thpt_2025"},
        "questions": [
            {
                "id": "q4-only",
                "v": 1,
                "type": "essay",
                "pointsQ4": 8,
                "stem": "Câu tự luận chỉ có pointsQ4=8.",
                "explanation": "Tổng 2 điểm.",
                "rubric": [{"text": "Ý 1", "pointsQ4": 8}],
            }
        ],
    }
    q4_html = exam_html(q4_exam, True, "http://127.0.0.1")
    q4_docx = _extract_docx_text(export_docx(q4_exam, True, chrome_path()))
    q4_tex = export_exam_latex(q4_exam, teacher=True)
    report["pointsQ4_check"] = {
        "html_shows_2_diem": "2 điểm" in q4_html or "2,0 điểm" in q4_html,
        "docx_shows_2_diem": "2 điểm" in q4_docx or "2,0 điểm" in q4_docx,
        "tex_shows_2_diem": "2 điểm" in q4_tex or "2,0 điểm" in q4_tex,
    }
    if not report["pointsQ4_check"]["html_shows_2_diem"]:
        bugs.append(
            "S4 (pointsQ4 trong HTML/PDF): local_documents.py:1703 chỉ đọc q.get('points'), "
            "bỏ qua pointsQ4 (trong khi word_export & latex_export chuyển đổi được sang điểm)."
        )

    # 4. Tái hiện sai khác của lề mặc định (classic vs preset vs preflight vs partial margin)
    ex_classic = {"title": "Margin Classic", "layout": {"examPreset": "classic"}, "questions": []}
    ex_bgd = {"title": "Margin BGD", "layout": {"examPreset": "bgd_thpt_2025"}, "questions": []}
    ex_tt27 = {"title": "Margin TT27", "layout": {"examPreset": "primary_tt27"}, "questions": []}
    ex_bgd_one_side = {
        "title": "Margin BGD partial",
        "layout": {"examPreset": "bgd_thpt_2025", "marginLeft": 25},
        "questions": [],
    }
    html_bgd = exam_html(ex_bgd, False, "http://127.0.0.1")
    at_page_m = re.search(r"@page\{size:[^;]+;margin:([^;}]+)", html_bgd)
    docx_bgd = Document(io.BytesIO(export_docx(ex_bgd, False, None)))
    docx_bgd_margins = [
        round(docx_bgd.sections[0].top_margin.mm, 1),
        round(docx_bgd.sections[0].right_margin.mm, 1),
        round(docx_bgd.sections[0].bottom_margin.mm, 1),
        round(docx_bgd.sections[0].left_margin.mm, 1),
    ]
    docx_partial = Document(io.BytesIO(export_docx(ex_bgd_one_side, False, None)))
    docx_partial_margins = [
        round(docx_partial.sections[0].top_margin.mm, 1),
        round(docx_partial.sections[0].right_margin.mm, 1),
        round(docx_partial.sections[0].bottom_margin.mm, 1),
        round(docx_partial.sections[0].left_margin.mm, 1),
    ]
    tex_bgd = export_exam_latex(ex_bgd, teacher=False)
    tex_geom = re.search(r"\\usepackage\[([^\]]+)\]\{geometry\}", tex_bgd)

    # Preflight dùng page_geometry trực tiếp (20/18/20/28) thay vì effective_page_geometry
    preflight_geom_bgd = page_geometry(ex_bgd["layout"])[2]

    margin_matrix = {
        "page_geometry_classic_default_mm": page_geometry(ex_classic["layout"])[2],
        "bgd_preset_html_at_page_margin": at_page_m.group(1) if at_page_m else "",
        "bgd_preset_docx_margins_mm": docx_bgd_margins,
        "bgd_preset_latex_geometry": tex_geom.group(1) if tex_geom else "",
        "bgd_preset_preflight_margins_mm": preflight_geom_bgd,
        "bgd_partial_marginLeft_25_docx_margins_mm": docx_partial_margins,
        "tt27_preset_default_margins_mm": resolve_exam_paper_config(ex_tt27)["default_margins_mm"],
        "ui_mvp_studio_default_note_mm": 18.0,
    }
    report["default_margin_discrepancies"] = margin_matrix
    if docx_bgd_margins != preflight_geom_bgd:
        bugs.append(
            f"S4 (Sai khác lề mặc định): Preflight dùng page_geometry() = {preflight_geom_bgd} mm "
            f"ngay cả khi chọn preset bgd_thpt_2025 (Word/PDF/LaTeX dùng {docx_bgd_margins} mm); "
            "ngoài ra đặt 1 cạnh marginLeft=25 làm 3 cạnh kia rơi từ (18,15,18) về nd30 "
            f"(20,18,20): {docx_partial_margins}; UI bàn soạn lại ghi/mặc định 18mm."
        )

    # 5. Đường in dự phòng: LaTeX .tex biên dịch thật bằng XeLaTeX + HTML in tự chứa
    with TestClient(app, headers=ORIGIN) as client:
        r_tex_stu = client.post(
            "/api/export/latex",
            json={"exam": base_exam, "teacher": False, "officialHeader": True},
        )
        assert r_tex_stu.status_code == 200
        tex_stu = r_tex_stu.text
        r_tex_tea = client.post(
            "/api/export/latex",
            json={"exam": base_exam, "teacher": True, "officialHeader": True},
        )
        assert r_tex_tea.status_code == 200
        tex_tea = r_tex_tea.text

    if _find_exe("MACH_XELATEX", "xelatex"):
        xelatex_stu_pdf, xelatex_stu_pages = _compile_xelatex(
            tex_stu, out_dir / "xelatex_stu", "de_hs"
        )
        xelatex_tea_pdf, xelatex_tea_pages = _compile_xelatex(
            tex_tea, out_dir / "xelatex_tea", "de_gv"
        )
        _render_pdf_to_pngs(xelatex_stu_pdf, out_dir / "xelatex_stu", "xelatex_stu")
        _render_pdf_to_pngs(xelatex_tea_pdf, out_dir / "xelatex_tea", "xelatex_tea")
        assert len(xelatex_stu_pages) >= 1 and len(xelatex_tea_pages) >= 1
        assert "Gợi ý viết" not in " ".join(xelatex_stu_pages)
        assert "Gợi ý viết" in " ".join(xelatex_tea_pages)
        report["xelatex_fallback"] = {
            "student_pdf": str(xelatex_stu_pdf),
            "student_pages": len(xelatex_stu_pages),
            "teacher_pdf": str(xelatex_tea_pdf),
            "teacher_pages": len(xelatex_tea_pages),
        }
    else:
        report["xelatex_fallback"] = {
            "skipped": "Không tìm thấy xelatex trên PATH hoặc MACH_XELATEX"
        }

    # HTML in dự phòng
    printable_html = export_file(
        {"type": "exam", "exam": base_exam, "format": "html", "teacher": False},
        out_dir / "html_fallback",
        "http://127.0.0.1",
    )
    printable_text = (out_dir / "html_fallback" / printable_html["filename"]).read_text(
        encoding="utf-8"
    )
    assert "<math " in printable_text and "@media print" in printable_text

    _record_json("s4/dot5/dot5_findings.json", {"report": report, "bugs": bugs})
    if bugs:
        pytest.fail("\n".join(bugs))


# ==============================================================================
# S5 — Nhiều mã đề: mã gốc 108, passageId, independentCheck, optionVerdicts, history
# ==============================================================================


def _build_s5_exam() -> dict[str, Any]:
    return {
        "id": "s5-multi-variant",
        "revision": 5,
        "variantCode": "108",
        "examCode": "108",
        "title": "Đề kiểm chứng · Mã đề 108",
        "department": "Sở GD&ĐT Kiểm Chứng",
        "school": "Trường THPT Độc Lập",
        "subject": "Toán",
        "grade": "12",
        "minutes": 45,
        "workflowStatus": "approved",
        "history": [{"revision": 1, "note": "Lịch sử đề gốc 108"}],
        "passages": [
            {
                "id": "p-s5",
                "title": "Ngữ liệu S5 (dùng cho từ câu 1 đến câu 2)",
                "text": "Xét hàm số $y = x^2 - 2x + 3$ dùng cho từ câu 1 đến câu 2.",
            }
        ],
        "questions": [
            {
                "id": "s5-q1",
                "v": 2,
                "type": "mcq",
                "passageId": "p-s5",
                "points": 2.5,
                "stem": "Hoành độ đỉnh của parabol là:",
                "options": ["x = 1", "x = 2", "x = -1", "x = 0"],
                "answer": 0,
                "answerKnown": True,
                "explanation": "Đỉnh tại $x = -b/(2a) = 1$.",
                "independentCheck": {
                    "provider": "deepseek",
                    "model": "deepseek-chat",
                    "modelFamily": "deepseek",
                    "verdict": "matched",
                    "matched": True,
                    "answer": 0,
                    "solution": "Đỉnh parabol $x = 1$.",
                    "optionVerdicts": [
                        {"option": "A", "verdict": "correct"},
                        {"option": "B", "verdict": "incorrect"},
                        "incorrect",
                        "incorrect",
                    ],
                },
            },
            {
                "id": "s5-q2",
                "v": 2,
                "type": "mcq",
                "passageId": "p-s5",
                "points": 2.5,
                "stem": "Tung độ đỉnh của parabol là:",
                "options": ["y = 1", "y = 2", "y = 3", "y = 4"],
                "answer": 1,
                "answerKnown": True,
                "explanation": "Thay $x=1$ được $y=2$ (B).",
                "independentCheck": {
                    "provider": "agy",
                    "model": "gemini-4-hydrogen-medium",
                    "modelFamily": "gemini",
                    "verdict": "matched",
                    "matched": True,
                    "answer": "B",
                    "solution": "Tung độ bằng 2.",
                    "optionVerdicts": [
                        {"option": "A", "verdict": "incorrect"},
                        {"option": "B", "verdict": "correct"},
                        {"option": "C", "verdict": "incorrect"},
                        {"option": "D", "verdict": "incorrect"},
                    ],
                },
            },
            {
                "id": "s5-q3",
                "v": 1,
                "type": "mcq",
                "points": 2.5,
                "stem": "Giá trị của $2^3$ là:",
                "options": ["6", "8", "9", "16"],
                "answer": 1,
                "answerKnown": True,
                "explanation": "2^3 = 8.",
                "independentCheck": {
                    "provider": "deepseek",
                    "model": "deepseek-chat",
                    "modelFamily": "deepseek",
                    "verdict": "matched",
                    "matched": True,
                    "answer": 1,
                    "optionVerdicts": [
                        {"option": "A", "verdict": "incorrect"},
                        {"option": "B", "verdict": "correct"},
                        {"option": "C", "verdict": "incorrect"},
                        {"option": "D", "verdict": "incorrect"},
                    ],
                },
            },
            {
                "id": "s5-q4",
                "v": 1,
                "type": "mcq",
                "points": 2.5,
                "stem": "Giá trị của $\\sqrt{49}$ là:",
                "options": ["5", "6", "7", "8"],
                "answer": 2,
                "answerKnown": True,
                "explanation": "7^2 = 49.",
                "independentCheck": {
                    "provider": "deepseek",
                    "model": "deepseek-chat",
                    "modelFamily": "deepseek",
                    "verdict": "matched",
                    "matched": True,
                    "answer": 2,
                    "optionVerdicts": ["incorrect", "incorrect", "correct", "incorrect"],
                },
            },
        ],
    }


def test_s5_multi_variant_isolation_verdicts_and_history_immutability(tmp_path: Path) -> None:
    out_dir = _audit_root() / "s5"
    out_dir.mkdir(parents=True, exist_ok=True)
    exam = _build_s5_exam()
    original_snapshot = deepcopy(exam)
    qids = ["s5-q1", "s5-q2", "s5-q3", "s5-q4"]

    v101_cfg = {"questionIds": qids, "offset": 0, "shuffleOptions": True}
    v102_cfg = {"questionIds": qids, "offset": 1, "shuffleOptions": True}

    v101 = exam_variant(exam, v101_cfg)
    v102 = exam_variant(exam, v102_cfg)
    prev101 = preview_exam_variant({"exam": exam, "variant": v101_cfg})
    prev102 = preview_exam_variant({"exam": exam, "variant": v102_cfg})

    # Kiểm đề gốc & history không bị thay đổi
    assert exam == original_snapshot
    assert exam["history"] == [{"revision": 1, "note": "Lịch sử đề gốc 108"}]

    # Đối chiếu từng questionId giữa answer, independentCheck, optionVerdicts, note
    orig_by_id = {q["id"]: q for q in exam["questions"]}
    for code, v_exam, prev in (("101", v101, prev101), ("102", v102, prev102)):
        assert v_exam["variantCode"] == code and v_exam["examCode"] == code
        p_by_id = {m["questionId"]: m for m in prev["questionMappings"]}
        assert set(p_by_id.keys()) == set(qids)
        for q_var in v_exam["questions"]:
            qid = q_var["id"]
            q_orig = orig_by_id[qid]
            ans_idx = q_var["answer"]
            assert q_var["options"][ans_idx] == q_orig["options"][q_orig["answer"]]
            ind = q_var["independentCheck"]
            expected_ind = ans_idx if isinstance(ind["answer"], int) else chr(65 + ans_idx)
            assert ind["answer"] == expected_ind
            verdict_at_ans = ind["optionVerdicts"][ans_idx]
            if isinstance(verdict_at_ans, dict):
                assert verdict_at_ans["option"] == chr(65 + ans_idx)
                assert verdict_at_ans["verdict"] == "correct"
            else:
                assert verdict_at_ans == "correct"
            note = q_var.get("variantOptionNote") or ""
            orig_letter = chr(65 + q_orig["answer"])
            new_letter = chr(65 + ans_idx)
            if p_by_id[qid]["optionsShuffled"]:
                assert f"{orig_letter}→{new_letter}" in note, (qid, orig_letter, new_letter, note)
            else:
                assert note == "", (qid, note)
            assert p_by_id[qid]["variantAnswer"] == new_letter
            assert p_by_id[qid]["originalAnswer"] == orig_letter
        if code == "102":
            # Kiểm ngữ liệu p-s5 khi sang vị trí câu 3..4 tự động cập nhật "từ câu 3 đến câu 4"
            assert "từ câu 3 đến câu 4" in v_exam["passages"][0]["text"]

    # Xuất export_file (101, 102 — HS & GV PDF/DOCX) và export_variant_pack (ZIP)
    exported_texts: dict[str, str] = {}
    for code, cfg in (("101", v101_cfg), ("102", v102_cfg)):
        for role, is_teacher in (("student", False), ("teacher", True)):
            res_pdf = export_file(
                {
                    "type": "exam",
                    "exam": exam,
                    "format": "pdf",
                    "teacher": is_teacher,
                    "variant": cfg,
                },
                out_dir / f"v{code}_{role}",
                "http://127.0.0.1",
            )
            pdf_p = out_dir / f"v{code}_{role}" / res_pdf["filename"]
            _render_pdf_to_pngs(pdf_p, out_dir, f"s5_v{code}_{role}")
            exported_texts[f"pdf_{code}_{role}"] = "\n".join(_pdf_info(pdf_p)["pages_text"])

            res_docx = export_file(
                {
                    "type": "exam",
                    "exam": exam,
                    "format": "docx",
                    "teacher": is_teacher,
                    "variant": cfg,
                },
                out_dir / f"v{code}_{role}",
                "http://127.0.0.1",
            )
            docx_p = out_dir / f"v{code}_{role}" / res_docx["filename"]
            exported_texts[f"docx_{code}_{role}"] = _extract_docx_text(docx_p.read_bytes())

    pack_res = export_variant_pack(
        {
            "type": "variant-pack",
            "exam": exam,
            "format": "pdf",
            "questionIds": qids,
            "shuffleOptions": True,
        },
        out_dir / "pack",
        "http://127.0.0.1",
    )
    pack_path = out_dir / "pack" / pack_res["filename"]
    with zipfile.ZipFile(pack_path) as zf:
        doi_chieu = zf.read("GIAO_VIEN/Doi_chieu_dap_an.html").decode("utf-8")
        (out_dir / "Doi_chieu_dap_an.html").write_text(doi_chieu, encoding="utf-8")
        for code in ("101", "102"):
            ma_pdf = out_dir / f"pack_Ma_{code}.pdf"
            ma_pdf.write_bytes(zf.read(f"HOC_SINH/Ma_{code}.pdf"))
            exported_texts[f"pack_pdf_{code}"] = "\n".join(_pdf_info(ma_pdf)["pages_text"])

    assert exam == original_snapshot

    # Đối chiếu từng hàng Doi_chieu_dap_an.html với đáp án đúng từng mã 101, 102
    row_blocks = re.findall(r"<tr>(.*?)</tr>", doi_chieu, re.DOTALL)
    assert len(row_blocks) >= 5  # 1 header + 4 câu
    for q_idx in range(len(qids)):
        q101 = v101["questions"][q_idx]
        q102 = v102["questions"][q_idx]
        row_html = next(r for r in row_blocks if f"<th scope='row'>{q_idx + 1}</th>" in r)
        cells = re.findall(r"<td>(.*?)</td>", row_html, re.DOTALL)
        assert len(cells) >= 2
        a101 = chr(65 + q101["answer"])
        a102 = chr(65 + q102["answer"])
        assert cells[0].startswith(f"{a101} "), (q_idx + 1, a101, cells[0])
        assert cells[1].startswith(f"{a102} "), (q_idx + 1, a102, cells[1])

    # Kiểm xem mỗi tệp có chỉ mang đúng 1 mã (không lẫn 108 từ title gốc)
    leaked_108: list[str] = []
    for name, txt in exported_texts.items():
        if "108" in txt:
            leaked_108.append(f"{name} vẫn chứa '108'")
    if "108" in doi_chieu:
        leaked_108.append("Doi_chieu_dap_an.html vẫn chứa '108'")

    _record_json(
        "s5/s5_findings.json",
        {
            "v101_title": v101["title"],
            "v102_title": v102["title"],
            "leaked_108": leaked_108,
            "exam_immutable": exam == original_snapshot,
        },
    )
    if leaked_108:
        pytest.fail(
            "S5 Lỗi lẫn mã đề gốc '108' vào các bản trộn 101/102: "
            "exam_variant() nối '· Mã đề 101' vào sau title gốc 'Đề kiểm chứng · Mã đề 108' "
            "thay vì thay thế hậu tố mã đề cũ -> " + "; ".join(leaked_108)
        )


# ==============================================================================
# S6 — Phiếu tô OMR 40 MCQ + 4 Đúng/Sai + 6 Trả lời ngắn
# ==============================================================================


def test_s6_omr_40_mcq_4_tf_6_short_pdf_audit(tmp_path: Path) -> None:
    out_dir = _audit_root() / "s6"
    out_dir.mkdir(parents=True, exist_ok=True)
    app = create_app(tmp_path / "ws")

    questions: list[dict[str, Any]] = []
    for i in range(1, 41):
        questions.append(
            {
                "id": f"omr-mcq-{i}",
                "v": 1,
                "type": "mcq",
                "stem": f"Câu trắc nghiệm {i}",
                "options": ["A", "B", "C", "D"],
                "answer": (i - 1) % 4,
                "answerKnown": True,
                "explanation": f"OMR_SECRET_MCQ_{i}",
            }
        )
    for i in range(1, 5):
        questions.append(
            {
                "id": f"omr-tf-{i}",
                "v": 1,
                "type": "truefalse",
                "stem": f"Câu đúng sai {i}",
                "options": ["a", "b", "c", "d"],
                "truthValues": [i % 2 == 1, i % 2 == 0, True, False],
                "answerKnown": True,
                "explanation": f"OMR_SECRET_TF_{i}",
            }
        )
    short_answers = ["-1,5", "0", "1/3", r"\dfrac{-5}{2}", "123456", "-0,25"]
    for i, ans in enumerate(short_answers, 1):
        questions.append(
            {
                "id": f"omr-sh-{i}",
                "v": 1,
                "type": "short",
                "stem": f"Câu trả lời ngắn {i}",
                "answerText": ans,
                "answerKnown": True,
                "explanation": f"OMR_SECRET_SHORT_{i}",
            }
        )

    exam = {
        "id": "s6-omr-40-4-6",
        "revision": 1,
        "title": "Đề kiểm chứng OMR 40+4+6 · Mã đề 104",
        "department": "Sở GD&ĐT Kiểm Chứng",
        "school": "Trường THPT Độc Lập",
        "examPeriod": "KỲ THI THỬ TN THPT 2025",
        "academicYear": "2025 - 2026",
        "subject": "Toán",
        "grade": "12",
        "questions": questions,
    }

    with TestClient(app, headers=ORIGIN) as client:
        stu_res = client.post(
            "/api/exports/omr-sheet",
            json={"exam": exam, "teacher": False, "variantCode": "104", "format": "pdf"},
        )
        assert stu_res.status_code == 200, stu_res.text
        stu_data = stu_res.json()
        stu_pdf = out_dir / "omr_40_4_6_student.pdf"
        stu_pdf.write_bytes(client.get(stu_data["downloadUrl"]).content)
        (out_dir / "omr_40_4_6_student.html").write_text(stu_data["html"], encoding="utf-8")

        tea_res = client.post(
            "/api/exports/omr-sheet",
            json={"exam": exam, "teacher": True, "variantCode": "104", "format": "pdf"},
        )
        assert tea_res.status_code == 200, tea_res.text
        tea_data = tea_res.json()
        tea_pdf = out_dir / "omr_40_4_6_teacher.pdf"
        tea_pdf.write_bytes(client.get(tea_data["downloadUrl"]).content)
        (out_dir / "omr_40_4_6_teacher.html").write_text(tea_data["html"], encoding="utf-8")

    stu_info = _pdf_info(stu_pdf)
    tea_info = _pdf_info(tea_pdf)
    stu_pngs = _render_pdf_to_pngs(stu_pdf, out_dir, "omr_student")
    tea_pngs = _render_pdf_to_pngs(tea_pdf, out_dir, "omr_teacher")

    assert stu_data["questionCounts"] == {
        "mcq": 40,
        "truefalse": 4,
        "short": 6,
        "essay": 0,
        "total": 50,
    }
    assert 'data-filled="true"' not in stu_data["html"]
    for secret in ("-1,5", "123456", "OMR_SECRET_MCQ_1", "OMR_SECRET_TF_1", "OMR_SECRET_SHORT_1"):
        assert secret not in stu_data["html"]
        assert secret not in "\n".join(stu_info["pages_text"])

    # Đếm bubble tô GV: mã đề (3) + 40 MCQ (40) + 4 TF*4 (16) + 6 short (23) = 82
    filled_count = tea_data["html"].count('data-filled="true"')
    assert filled_count == 3 + 40 + 16 + 23, f"Số ô tô GV={filled_count}"

    omr_report = {
        "questionCounts": stu_data["questionCounts"],
        "student_pdf_pages": stu_info["pages"],
        "student_page_sizes_pt": stu_info["page_sizes_pt"],
        "teacher_pdf_pages": tea_info["pages"],
        "teacher_page_sizes_pt": tea_info["page_sizes_pt"],
        "teacher_filled_bubbles": filled_count,
        "student_pngs": [str(p) for p in stu_pngs],
        "teacher_pngs": [str(p) for p in tea_pngs],
    }
    _record_json("s6/s6_omr_report.json", omr_report)
    if stu_info["pages"] > 1 or tea_info["pages"] > 1:
        pytest.fail(
            f"S6 OMR 40+4+6 hiện tràn khỏi 1 trang A4: Student = {stu_info['pages']} trang, "
            f"Teacher = {tea_info['pages']} trang (chi tiết ảnh PNG: {stu_pngs + tea_pngs})."
        )
