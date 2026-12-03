"""Kiểm thử BE08: đối chiếu xuất Word (.docx), PDF (Chrome) và XeLaTeX (.tex) + sửa lỗi L06."""

from __future__ import annotations

import base64
import io
import os
import shutil
import subprocess
import zipfile
from copy import deepcopy
from pathlib import Path
from xml.etree import ElementTree as ET

import pytest
from PIL import Image
from pypdf import PdfReader

from mach_backend.export_assets import render_assets
from mach_backend.latex_export import escape_latex_preserving_math, export_exam_latex
from mach_backend.local_documents import chrome_path, exam_html, export_file
from mach_backend.math_word import M, omml
from mach_backend.word_export import export_docx

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
XELATEX_DEFAULT = Path(r"C:\AppDownload\MiKTeX\miktex\bin\x64\xelatex.exe")


def _find_xelatex() -> str | None:
    if XELATEX_DEFAULT.is_file():
        return str(XELATEX_DEFAULT)
    return shutil.which("xelatex")


def _png_data_url(color: str = "teal", size: tuple[int, int] = (96, 64)) -> str:
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def _build_comprehensive_exam(cell_img: str) -> dict:
    return {
        "id": "exam-be08-parity-01",
        "revision": 4,
        "title": "Đề kiểm tra tổng hợp Khoa học Tự nhiên & Toán",
        "department": "SỞ GD&ĐT MẪU BE08",
        "school": "TRƯỜNG THPT CHUYÊN LÊ QUÝ ĐÔN",
        "subject": "Khoa học Tự nhiên",
        "grade": "12",
        "minutes": 50,
        "variantCode": "108",
        "curriculumMode": "custom_source",
        "instructions": "Thí sinh làm đủ 4 phần. Không dùng tài liệu.",
        "dataTitle": "Bảng 1. Lưu lượng nước qua trạm đo",
        "dataChartTitle": "Biểu đồ lưu lượng nước theo trạm",
        "dataHeaders": ["Trạm đo", "Lưu lượng (m³/s)"],
        "data": [
            {"label": "Trạm A", "value": 120},
            {"label": "Trạm B", "value": 240},
        ],
        "passages": [
            {
                "id": "p-be08",
                "title": "Ngữ liệu đọc hiểu (dùng cho Câu 1)",
                "text": (
                    r"Xét phản ứng phân rã hạt nhân "
                    r"$\ce{^{14}_{6}C -> ^{14}_{7}N + ^{0}_{-1}e}$."
                ),
            }
        ],
        "questions": [
            {
                "id": "q-mcq-1",
                "v": 1,
                "type": "mcq",
                "passageId": "p-be08",
                "dataLinked": True,
                "points": 2.5,
                "stem": (
                    r"Số khối của đồng vị $\ce{^{14}_{6}C}$ "
                    r"và giá trị $\widetilde{AB} + \overline{CD}$?"
                ),
                "options": ["14", "6", "8", "20"],
                "answer": 0,
                "answerKnown": True,
                "explanation": (
                    "**Nhận xét:** Số khối ghi ở chỉ số trên là **14**, "
                    r"kèm *lưu ý* kiểm tra $\cancel{x}$."
                ),
                "solutionSteps": [
                    "**Bước đọc:** Đồng vị $\\ce{^{14}_{6}C}$ có $A = 14$, $Z = 6$.",
                    "*Kết luận:* Chọn phương án A.",
                ],
                "independentCheck": {
                    "provider": "agy_orchestrator",
                    "model": "gemini-4-hydrogen-medium",
                    "modelFamily": "gemini",
                    "verdict": "matched",
                    "matched": True,
                    "uncertain": False,
                    "answer": 0,
                    "solution": "**SECRET_IND_SOL_MCQ:** Số khối là 14.",
                    "reason": "SECRET_IND_REASON_MCQ: Khớp hoàn toàn với dữ kiện hạt nhân.",
                    "optionVerdicts": ["correct", "incorrect", "incorrect", "incorrect"],
                },
            },
            {
                "id": "q-tf-2",
                "v": 1,
                "type": "truefalse",
                "points": 2.5,
                "stem": "Xét các nhận định về bảng số liệu trạm đo:",
                "options": [
                    "Trạm B lớn hơn Trạm A",
                    "Tổng lưu lượng bằng 100",
                    "Tỉ số Trạm B / Trạm A bằng 2",
                    "Trạm A bằng 0",
                ],
                "truthValues": [True, False, True, False],
                "answerKnown": True,
                "explanation": "SECRET_EXPL_TF: **Trạm B** đạt 240, gấp đôi Trạm A (120).",
                "independentCheck": {
                    "provider": "deepseek",
                    "model": "deepseek-chat",
                    "modelFamily": "deepseek",
                    "verdict": "mismatch",
                    "matched": False,
                    "uncertain": False,
                    "answer": [True, False, True, False],
                    "solution": "SECRET_IND_SOL_TF: Kiểm chứng lại tỉ số.",
                    "reason": "SECRET_IND_REASON_TF: Cần kiểm chứng đơn vị đo.",
                    "optionVerdicts": ["correct", "incorrect", "correct", "incorrect"],
                },
            },
            {
                "id": "q-short-3",
                "v": 1,
                "type": "short",
                "points": 2.5,
                "stem": r"Quan sát bảng thí nghiệm kèm ảnh và tính $\frac{x+1}{2}$ khi $x = 83$:",
                "tables": [
                    {
                        "caption": "Bảng đo mẫu thí nghiệm số 2",
                        "headers": ["Mẫu", "Ảnh chụp mẫu", "Chỉ số $k$"],
                        "rows": [
                            ["M1", {"data": cell_img, "caption": "Ảnh trong ô bảng"}, "83"],
                        ],
                    }
                ],
                "answerText": "42",
                "answerKnown": True,
                "explanation": "SECRET_EXPL_SHORT: Thay $x=83$ được **42**.",
            },
            {
                "id": "q-essay-4",
                "v": 1,
                "type": "essay",
                "points": 2.5,
                "stem": r"Giải thích cơ chế cân bằng $\frac{x+1}{2} = 3$ và nêu kết luận.",
                "explanation": "SECRET_EXPL_ESSAY: Quy đồng **hai vế** thu được *nghiệm* $x = 5$.",
                "solutionSteps": [
                    "SECRET_STEP_ESSAY_1: Nhân hai vế với 2 được $x + 1 = 6$.",
                    "SECRET_STEP_ESSAY_2: Suy ra $x = 5$.",
                ],
                "rubric": [
                    {"text": "SECRET_RUBRIC_1: Quy đồng đúng $x + 1 = 6$.", "points": 1.25},
                    {"text": "SECRET_RUBRIC_2: Kết luận $x = 5$.", "points": 1.25},
                ],
                "independentCheck": {
                    "provider": "agy_orchestrator",
                    "model": "gemini-4-hydrogen-medium",
                    "modelFamily": "gemini",
                    "verdict": "inconclusive",
                    "matched": None,
                    "uncertain": True,
                    "answer": None,
                    "solution": "SECRET_IND_SOL_ESSAY: Giải ra $x = 5$.",
                    "reason": (
                        "SECRET_IND_REASON_ESSAY: Tự luận cần giáo viên đối chiếu theo barem."
                    ),
                },
            },
        ],
    }


def _compile_xelatex_pdf(
    tex_source: str, work_dir: Path, name: str = "exam"
) -> tuple[Path, list[str]]:
    xelatex = _find_xelatex()
    assert xelatex is not None
    work_dir.mkdir(parents=True, exist_ok=True)
    tex_file = work_dir / f"{name}.tex"
    tex_file.write_text(tex_source, encoding="utf-8")
    env = {
        **os.environ,
        "MIKTEX_ENABLE_INSTALLER": "f",
    }
    cmd = [
        xelatex,
        "--disable-installer",
        "-interaction=nonstopmode",
        "-halt-on-error",
        tex_file.name,
    ]
    for pass_no in (1, 2):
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
        log_path = work_dir / f"{name}.log"
        log_tail = (
            log_path.read_text(encoding="utf-8", errors="replace")[-1200:]
            if log_path.is_file()
            else ""
        )
        assert proc.returncode == 0, (
            f"XeLaTeX lỗi ở lượt {pass_no} (rc={proc.returncode}):\n"
            f"STDOUT:\n{proc.stdout[-800:]}\nLOG:\n{log_tail}"
        )
    pdf_file = work_dir / f"{name}.pdf"
    assert pdf_file.is_file()
    reader = PdfReader(str(pdf_file))
    pages = [(page.extract_text() or "") for page in reader.pages]
    return pdf_file, pages


def test_be08_math_word_supports_menclose_mmultiscripts_mhchem_and_accents():
    # 1. menclose các kiểu gạch xóa / đóng khung không ném unsupported_math
    for notation, expected_tag in (
        ("updiagonalstrike", "strikeBLTR"),
        ("downdiagonalstrike", "strikeTLBR"),
        ("updiagonalstrike downdiagonalstrike", "strikeBLTR"),
        ("horizontalstrike", "strikeH"),
        ("verticalstrike", "strikeV"),
        ("box", None),
        ("circle", None),
    ):
        source = (
            '<math xmlns="http://www.w3.org/1998/Math/MathML">'
            f'<menclose notation="{notation}"><mi>x</mi></menclose></math>'
        )
        root = omml(source)
        box = root.find(".//" + M + "borderBox")
        assert box is not None
        if expected_tag is not None:
            assert box.find(f"./{M}borderBoxPr/{M}{expected_tag}") is not None

    # 2. mmultiscripts cho đồng vị ^{14}_{6}C
    iso_src = (
        '<math xmlns="http://www.w3.org/1998/Math/MathML">'
        "<mmultiscripts><mi>C</mi><mprescripts/><mn>6</mn><mn>14</mn></mmultiscripts>"
        "</math>"
    )
    iso_root = omml(iso_src)
    s_pre = iso_root.find(".//" + M + "sPre")
    assert s_pre is not None
    assert "".join(s_pre.find(M + "sub").itertext()) == "6"
    assert "".join(s_pre.find(M + "sup").itertext()) == "14"
    assert "".join(s_pre.find(M + "e").itertext()) == "C"

    # 3. Kiểu MathML thực tế từ KaTeX mhchem cho \ce{^{14}_{6}C} (msubsup + mphantom + C)
    katex_ce = (
        '<math xmlns="http://www.w3.org/1998/Math/MathML"><semantics><mrow>'
        '<msubsup><mpadded width="0px"><mphantom><mi>X</mi></mphantom></mpadded>'
        "<mpadded><mphantom><mn>6</mn></mphantom></mpadded>"
        "<mpadded><mphantom><mn>14</mn></mphantom></mpadded></msubsup>"
        '<msubsup><mpadded width="0px"><mphantom><mi>X</mi></mphantom></mpadded>'
        "<mrow><mn>6</mn></mrow><mrow><mn>14</mn></mrow></msubsup>"
        '<mi mathvariant="normal">C</mi></mrow></semantics></math>'
    )
    ce_root = omml(katex_ce)
    ce_pre = ce_root.find(".//" + M + "sPre")
    assert ce_pre is not None
    assert "".join(ce_pre.find(M + "sub").itertext()) == "6"
    assert "".join(ce_pre.find(M + "sup").itertext()) == "14"
    assert "".join(ce_pre.find(M + "e").itertext()) == "C"
    assert "X" not in "".join(ce_root.itertext())

    # 4. Dấu \widetilde (~), \overline (‾), \bar (ˉ)
    tilde_root = omml(
        '<math><mover accent="true"><mrow><mi>A</mi><mi>B</mi></mrow>'
        '<mo stretchy="true">~</mo></mover></math>'
    )
    acc_chr = tilde_root.find(f".//{M}acc/{M}accPr/{M}chr")
    assert acc_chr is not None and acc_chr.get(M + "val") == "~"

    overline_root = omml(
        '<math><mover accent="true"><mrow><mi>A</mi><mi>B</mi></mrow>'
        '<mo stretchy="true">‾</mo></mover></math>'
    )
    bar_pos = overline_root.find(f".//{M}bar/{M}barPr/{M}pos")
    assert bar_pos is not None and bar_pos.get(M + "val") == "top"

    bar_single_root = omml('<math><mover accent="true"><mi>x</mi><mo>ˉ</mo></mover></math>')
    bar_chr = bar_single_root.find(f".//{M}acc/{M}accPr/{M}chr")
    assert bar_chr is not None and bar_chr.get(M + "val") == "¯"

    # Nếu máy có Chrome/Edge thật: chạy KaTeX render_assets thật -> omml()
    chrome = chrome_path()
    if chrome:
        rendered = render_assets(
            [r"\cancel{x}", r"\ce{^{14}_{6}C}", r"\widetilde{AB}", r"\overline{AB}"],
            [],
            chrome,
        )
        for latex_expr, mathml in rendered["math"].items():
            node = omml(mathml)
            assert node.tag == M + "oMath", f"OMML không hợp lệ cho {latex_expr}"


def test_be08_word_unit_fixes_header_blank_school_meta_truefalse_tables_passage_l06(monkeypatch):
    monkeypatch.setattr(
        "mach_backend.word_export.render_assets",
        lambda math, figures, _chrome: {
            "math": {
                expr: '<math xmlns="http://www.w3.org/1998/Math/MathML"><mi>x</mi></math>'
                for expr in math
            },
            "figures": [{"svg": "<svg></svg>", "png": _png_data_url()} for _ in figures],
        },
    )
    monkeypatch.setattr(
        "mach_backend.local_documents.render_assets",
        lambda math, figures, _chrome: {
            "math": {
                expr: '<math xmlns="http://www.w3.org/1998/Math/MathML"><mi>x</mi></math>'
                for expr in math
            },
            "figures": [{"svg": "<svg></svg>", "png": _png_data_url()} for _ in figures],
        },
    )

    # 1. header_config.variantCode hợp lệ; school/meta trống không dư 'TRƯỜNG HỌC' hay '·'
    minimal_exam = {
        "title": "Đề tối giản kiểm L06",
        "school": "",
        "subject": "",
        "grade": "",
        "minutes": "",
        "data": [{"label": "Nhóm 1", "value": 10}],
        "passages": [{"id": "p1", "title": "Ngữ liệu A", "text": "Đoạn văn ngắn."}],
        "questions": [
            {
                "id": "q1",
                "type": "truefalse",
                "passageId": "p1",
                "dataLinked": True,
                "stem": "Xét các mệnh đề:",
                "options": ["Ý 1", "Ý 2", "Ý 3", "Ý 4"],
                "truthValues": [True, False, True, False],
                "tables": [
                    {
                        "caption": "Bảng thống kê 2026",
                        "headers": ["Cột A", "Cột B"],
                        "rows": [["Giá trị 1", "Giá trị 2"]],
                    }
                ],
                "independentCheck": {
                    "provider": "deepseek",
                    "model": "deepseek-chat",
                    "verdict": "matched",
                    "matched": True,
                    "answer": [True, False, True, False],
                    "solution": "Giải ngắn.",
                    "reason": "Lý do độc lập chi tiết",
                    "optionVerdicts": ["correct", "incorrect", "correct", "incorrect"],
                },
            }
        ],
    }

    docx_official = export_docx(
        minimal_exam,
        True,
        None,
        header_config={"officialHeader": True, "variantCode": "205", "school": ""},
    )
    with zipfile.ZipFile(io.BytesIO(docx_official)) as zf:
        root = ET.fromstring(zf.read("word/document.xml"))
    text = "".join(root.itertext())
    assert "Mã đề 205" in text
    assert "TRƯỜNG HỌC" not in text
    assert "Môn" not in text and "phút" not in text
    assert "Dữ kiện liên kết" not in text
    assert "Biểu đồ dữ kiện Bảng 1" not in text
    assert "Bảng 1. Bảng số liệu" in text
    assert "Biểu đồ số liệu" in text
    assert "a) Ý 1" in text and "b) Ý 2" in text and "c) Ý 3" in text and "d) Ý 4" in text
    assert "Bảng thống kê 2026" in text and "Cột A" in text and "Cột B" in text
    assert "Lý do độc lập chi tiết" in text
    assert "a: " not in text and "a) Đúng" in text

    # Kiểm tra keepNext gắn vào các đoạn của hộp ngữ liệu
    passage_paras = [
        p
        for p in root.findall(f".//{W}p")
        if "Ngữ liệu A" in "".join(p.itertext()) or "Đoạn văn ngắn." in "".join(p.itertext())
    ]
    assert len(passage_paras) >= 2
    for p_el in passage_paras:
        assert p_el.find(f"./{W}pPr/{W}keepNext") is not None

    # Kiểm tra non-official header không dư 'Môn · Lớp · phút'
    docx_plain = export_docx(minimal_exam, False, None, header_config={"officialHeader": False})
    with zipfile.ZipFile(io.BytesIO(docx_plain)) as zf:
        plain_text = "".join(ET.fromstring(zf.read("word/document.xml")).itertext())
    assert "Môn" not in plain_text and " · " not in plain_text and "phút" not in plain_text
    assert "Họ và tên:" in plain_text and "Lớp: " in plain_text
    assert "Dữ kiện liên kết" not in plain_text

    # Kiểm tra L06 trong HTML và LaTeX cũng không còn chuỗi cứng
    html_out = exam_html(minimal_exam, True, "http://127.0.0.1", [{"svg": "<svg></svg>"}])
    assert "Dữ kiện liên kết" not in html_out
    assert "Biểu đồ dữ kiện Bảng 1" not in html_out
    assert '<ol type="a">' in html_out
    assert "Lý do độc lập chi tiết" in html_out

    tex_out = export_exam_latex(minimal_exam, teacher=True)
    assert "Dữ kiện liên kết" not in tex_out
    assert "Lý do độc lập chi tiết" in tex_out
    assert "TRƯỜNG HỌC" not in tex_out

    # Kiểm tra chuyển đổi Markdown bold/italic trong lời giải, giữ nguyên toán và snake_case
    md_converted = escape_latex_preserving_math(
        r"**Bước 1:** Tính $2 * x * 3$ và *chú ý* mã BI_MAT_1",
        markdown=True,
    )
    assert r"\textbf{Bước 1:}" in md_converted
    assert r"$2 * x * 3$" in md_converted
    assert r"\textit{chú ý}" in md_converted
    assert r"BI\_MAT\_1" in md_converted


def test_be08_comprehensive_exam_word_pdf_tex_parity_and_xelatex_compile(tmp_path):
    chrome = chrome_path()
    if not chrome:
        pytest.skip("Cần Chrome/Edge để chạy kiểm định xuất PDF/Word thật cho BE08")
    xelatex = _find_xelatex()
    if not xelatex:
        pytest.skip("Cần xelatex.exe để kiểm định biên dịch PDF từ .tex cho BE08")

    exam = _build_comprehensive_exam(_png_data_url("navy", (110, 72)))
    before = deepcopy(exam)

    # 1. Tùy chọn ẩn vs hiện tiêu đề trường khi xuất trên cả DOCX, PDF, TEX
    disabled_hc = {"officialHeader": False}
    enabled_hc = {
        "officialHeader": True,
        "department": "SỞ GD&ĐT MẪU BE08",
        "school": "TRƯỜNG THPT CHUYÊN LÊ QUÝ ĐÔN",
        "variantCode": "108",
    }

    docx_no_hdr = export_docx(exam, False, chrome, header_config=disabled_hc)
    with zipfile.ZipFile(io.BytesIO(docx_no_hdr)) as zf:
        text_no_hdr = "".join(ET.fromstring(zf.read("word/document.xml")).itertext())
    assert "SỞ GD&ĐT MẪU BE08" not in text_no_hdr
    assert "TRƯỜNG THPT CHUYÊN LÊ QUÝ ĐÔN" not in text_no_hdr

    tex_no_hdr = export_exam_latex(exam, teacher=False, header_config=disabled_hc)
    assert "SỞ GD" not in tex_no_hdr
    assert "TRƯỜNG THPT CHUYÊN LÊ QUÝ ĐÔN" not in tex_no_hdr

    pdf_no_hdr_meta = export_file(
        {"type": "exam", "exam": exam, "format": "pdf", "teacher": False, **disabled_hc},
        tmp_path / "pdf-no-hdr",
        "http://127.0.0.1",
    )
    pdf_no_hdr_text = "\n".join(
        p.extract_text() or ""
        for p in PdfReader(str((tmp_path / "pdf-no-hdr") / pdf_no_hdr_meta["filename"])).pages
    )
    assert "SỞ GD&ĐT MẪU BE08" not in pdf_no_hdr_text
    assert "TRƯỜNG THPT CHUYÊN LÊ QUÝ ĐÔN" not in pdf_no_hdr_text

    # 2. Xuất bản Học sinh & bản Giáo viên đủ cả 3 định dạng (.docx, Chrome PDF, .tex + XeLaTeX PDF)
    student_secrets = (
        "SECRET_EXPL_TF",
        "SECRET_EXPL_SHORT",
        "SECRET_EXPL_ESSAY",
        "SECRET_STEP_ESSAY_1",
        "SECRET_STEP_ESSAY_2",
        "SECRET_RUBRIC_1",
        "SECRET_RUBRIC_2",
        "SECRET_IND_SOL_MCQ",
        "SECRET_IND_REASON_MCQ",
        "SECRET_IND_SOL_TF",
        "SECRET_IND_REASON_TF",
        "SECRET_IND_SOL_ESSAY",
        "SECRET_IND_REASON_ESSAY",
        "Hướng dẫn chấm",
        "Đối chiếu giải độc lập",
        "Giải từng bước",
    )

    # 2a. DOCX Học sinh & Giáo viên
    docx_student = export_docx(exam, False, chrome, header_config=enabled_hc)
    docx_teacher = export_docx(exam, True, chrome, header_config=enabled_hc)
    with zipfile.ZipFile(io.BytesIO(docx_student)) as zf:
        assert zf.testzip() is None
        stu_xml_bytes = zf.read("word/document.xml")
        stu_root = ET.fromstring(stu_xml_bytes)
        stu_footer = zf.read("word/footer1.xml").decode("utf-8")
    stu_word_text = "".join(stu_root.itertext())
    for secret in student_secrets:
        assert secret not in stu_word_text, f"DOCX học sinh rò rỉ: {secret}"
    assert "SỞ GD&ĐT MẪU BE08" in stu_word_text
    assert "TRƯỜNG THPT CHUYÊN LÊ QUÝ ĐÔN" in stu_word_text
    assert "Mã đề 108" in stu_word_text
    assert "Bảng 1. Lưu lượng nước qua trạm đo" in stu_word_text
    assert "Biểu đồ lưu lượng nước theo trạm" in stu_word_text
    assert "Bảng đo mẫu thí nghiệm số 2" in stu_word_text
    assert "a) Trạm B lớn hơn Trạm A" in stu_word_text
    assert len(stu_root.findall(f".//{W}tbl//{W}tc//{W}drawing")) >= 1
    assert stu_root.find(f".//{M}oMath") is not None
    assert "PAGE" in stu_footer and "NUMPAGES" in stu_footer

    with zipfile.ZipFile(io.BytesIO(docx_teacher)) as zf:
        assert zf.testzip() is None
        tea_root = ET.fromstring(zf.read("word/document.xml"))
    tea_word_text = "".join(tea_root.itertext())
    assert "SECRET_EXPL_ESSAY" in tea_word_text
    assert "SECRET_RUBRIC_1" in tea_word_text
    assert "SECRET_IND_REASON_MCQ" in tea_word_text
    assert "Nhận định phương án:" in tea_word_text
    assert "Ghi chú đối chiếu:" in tea_word_text

    # 2b. PDF qua Chrome Học sinh & Giáo viên
    pdf_stu_dir = tmp_path / "chrome-pdf-stu"
    pdf_tea_dir = tmp_path / "chrome-pdf-tea"
    pdf_stu_res = export_file(
        {
            "type": "exam",
            "exam": exam,
            "format": "pdf",
            "teacher": False,
            "headerConfig": enabled_hc,
        },
        pdf_stu_dir,
        "http://127.0.0.1",
    )
    pdf_tea_res = export_file(
        {
            "type": "exam",
            "exam": exam,
            "format": "pdf",
            "teacher": True,
            "headerConfig": enabled_hc,
        },
        pdf_tea_dir,
        "http://127.0.0.1",
    )
    stu_pdf_reader = PdfReader(str(pdf_stu_dir / pdf_stu_res["filename"]))
    stu_pdf_text = "\n".join(p.extract_text() or "" for p in stu_pdf_reader.pages)
    assert len(stu_pdf_reader.pages) >= 1
    assert sum(len(p.images) for p in stu_pdf_reader.pages) >= 1
    assert "TRƯỜNG THPT CHUYÊN LÊ QUÝ ĐÔN" in stu_pdf_text
    assert "Mã đề 108" in stu_pdf_text
    assert "Bảng 1. Lưu lượng nước qua trạm đo" in stu_pdf_text
    assert "Bảng đo mẫu thí nghiệm số 2" in stu_pdf_text
    for secret in student_secrets:
        assert secret not in stu_pdf_text, f"PDF Chrome học sinh rò rỉ: {secret}"

    tea_pdf_reader = PdfReader(str(pdf_tea_dir / pdf_tea_res["filename"]))
    tea_pdf_text = "\n".join(p.extract_text() or "" for p in tea_pdf_reader.pages)
    assert "SECRET_EXPL_ESSAY" in tea_pdf_text
    assert "SECRET_RUBRIC_1" in tea_pdf_text
    assert "SECRET_IND_REASON_MCQ" in tea_pdf_text
    assert "Nhận định phương án:" in tea_pdf_text

    # 2c. Mã nguồn .tex + biên dịch THẬT bằng XeLaTeX (cả Học sinh và Giáo viên)
    tex_stu = export_exam_latex(exam, teacher=False, header_config=enabled_hc)
    tex_tea = export_exam_latex(exam, teacher=True, header_config=enabled_hc)
    assert r"\usepackage[version=4]{mhchem}" in tex_stu
    assert r"\usepackage{graphicx}" in tex_stu
    assert r"\usepackage{lastpage}" in tex_stu
    assert r"\pageref{LastPage}" in tex_stu
    assert r"\begin{minipage}" in tex_stu
    assert r"\textbf{Nhận xét:}" in tex_tea and r"\textit{lưu ý}" in tex_tea
    assert "SECRET_IND_REASON_MCQ" in tex_tea.replace(r"\_", "_")
    for secret in student_secrets:
        assert secret not in tex_stu and secret.replace("_", r"\_") not in tex_stu

    stu_file, xelatex_stu_pages = _compile_xelatex_pdf(tex_stu, tmp_path / "xelatex-stu", "de_hs")
    tea_file, xelatex_tea_pages = _compile_xelatex_pdf(tex_tea, tmp_path / "xelatex-tea", "de_gv")
    for pdf_file in (stu_file, tea_file):
        table_pages = [
            page for page in PdfReader(pdf_file).pages if "Ảnh trong ô bảng" in page.extract_text()
        ]
        assert len(table_pages) == 1
        assert any(
            item.image.size == (110, 72) and item.image.getpixel((55, 36)) == (0, 0, 128)
            for item in table_pages[0].images
        ), "Thiếu điểm ảnh của ảnh gốc trên trang chứa bảng"
        labels = {}
        images = []

        def record_text(text, cm, tm, _font, _size, *, labels=labels):
            if text.strip() in {"M1", "Ảnh trong ô bảng", "83"}:
                labels[text.strip()] = (cm[4] + tm[4], cm[5] + tm[5])

        def record_image(operator, _operands, cm, _tm, *, images=images):
            if operator == b"INLINE IMAGE":
                images.append((cm[4], cm[5], cm[4] + cm[0]))

        table_pages[0].extract_text(visitor_text=record_text, visitor_operand_before=record_image)
        left, baseline = labels["M1"]
        right, right_baseline = labels["83"]
        assert abs(baseline - right_baseline) < 1
        assert any(
            left < x0 < x1 < right and baseline < bottom < baseline + 20
            for x0, bottom, x1 in images
        ), "Ảnh phải nằm giữa M1 và 83, ngay trên chú thích cùng hàng"

    assert len(xelatex_stu_pages) >= 1
    assert len(xelatex_tea_pages) >= len(xelatex_stu_pages)
    stu_x_text = " ".join("\n".join(xelatex_stu_pages).split())
    tea_x_text = " ".join("\n".join(xelatex_tea_pages).split())
    assert f"Trang 1 / {len(xelatex_stu_pages)}" in stu_x_text
    assert f"Trang {len(xelatex_tea_pages)} / {len(xelatex_tea_pages)}" in tea_x_text
    assert "??" not in stu_x_text and "??" not in tea_x_text
    assert "SỞ GD&ĐT MẪU BE08" in stu_x_text
    assert "TRƯỜNG THPT CHUYÊN LÊ QUÝ ĐÔN" in stu_x_text
    assert "Mã đề 108" in stu_x_text
    assert "Bảng 1. Lưu lượng nước qua trạm đo" in stu_x_text
    assert "Bảng đo mẫu thí nghiệm số 2" in stu_x_text
    assert "a) Trạm B lớn hơn Trạm A" in stu_x_text
    for secret in student_secrets:
        assert secret not in stu_x_text, f"XeLaTeX PDF học sinh rò rỉ: {secret}"

    assert "BẢN GIÁO VIÊN" in tea_x_text
    assert "SECRET_EXPL_ESSAY" in tea_x_text
    assert "SECRET_RUBRIC_1" in tea_x_text
    assert "SECRET_IND_REASON_MCQ" in tea_x_text
    assert "Ghi chú đối chiếu:" in tea_x_text
    assert "Nhận định phương án:" in tea_x_text
    assert exam == before
