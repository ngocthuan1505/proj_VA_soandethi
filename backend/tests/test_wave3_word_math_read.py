"""Kiểm thử Wave 3: đọc ngược OMML Word Equation Editor sang LaTeX và roundtrip DOCX."""

from __future__ import annotations

import base64
import io
import zipfile
from xml.etree import ElementTree as ET

import pytest
from docx import Document
from docx.oxml import parse_xml

from mach_backend.ai_contract import AIError
from mach_backend.exam_spec_export import (
    export_answer_key_rubric_docx,
    export_matrix_specification_docx,
    latex_to_mathml,
)
from mach_backend.local_documents import export_file, extract_text
from mach_backend.math_word import M, omml
from mach_backend.word_math_read import latex, paragraph_text

W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
M_NS = M[1:-1]


def _omath(inner_xml: str) -> ET.Element:
    return ET.fromstring(f'<m:oMath xmlns:m="{M_NS}" xmlns:w="{W_NS}">{inner_xml}</m:oMath>')


def _to_data_url(binary: bytes) -> str:
    return "data:application/octet-stream;base64," + base64.b64encode(binary).decode("ascii")


def test_word_omml_nary_integrals_sums_and_hidden_limits() -> None:
    int_node = _omath(
        "<m:nary>"
        '<m:naryPr><m:chr m:val="∫"/></m:naryPr>'
        "<m:sub><m:r><m:t>0</m:t></m:r></m:sub>"
        "<m:sup><m:r><m:t>1</m:t></m:r></m:sup>"
        "<m:e><m:r><m:t>x</m:t></m:r></m:e>"
        "</m:nary>"
    )
    assert latex(int_node) == r"\int_{0}^{1} x"

    sum_node = _omath(
        "<m:nary>"
        '<m:naryPr><m:chr m:val="∑"/></m:naryPr>'
        "<m:sub><m:r><m:t>k=1</m:t></m:r></m:sub>"
        "<m:sup><m:r><m:t>n</m:t></m:r></m:sup>"
        "<m:e><m:sSub><m:e><m:r><m:t>a</m:t></m:r></m:e>"
        "<m:sub><m:r><m:t>k</m:t></m:r></m:sub></m:sSub></m:e>"
        "</m:nary>"
    )
    assert latex(sum_node) == r"\sum_{k=1}^{n} {a}_{k}"

    # OOXML mặc định m:nary không m:chr là tích phân ∫
    default_nary = _omath(
        "<m:nary>"
        "<m:naryPr/>"
        "<m:sub><m:r><m:t>a</m:t></m:r></m:sub>"
        "<m:sup><m:r><m:t>b</m:t></m:r></m:sup>"
        "<m:e><m:r><m:t>f(x)</m:t></m:r></m:e>"
        "</m:nary>"
    )
    assert latex(default_nary) == r"\int_{a}^{b} f(x)"

    # subHide / supHide ẩn cận dưới & trên (kể cả khi XML có placeholder)
    for hide_val in ('m:val="1"', 'm:val="on"', 'm:val="true"', ""):
        hidden_both = _omath(
            "<m:nary>"
            "<m:naryPr>"
            f"<m:subHide {hide_val}/>"
            f"<m:supHide {hide_val}/>"
            "</m:naryPr>"
            "<m:sub><m:r><m:t>0</m:t></m:r></m:sub>"
            "<m:sup><m:r><m:t>1</m:t></m:r></m:sup>"
            "<m:e><m:r><m:t>f(x)</m:t></m:r></m:e>"
            "</m:nary>"
        )
        assert latex(hidden_both) == r"\int f(x)"

    # Các ký hiệu nary khác + fallback ký hiệu lạ
    for symbol, expected in (
        ("∏", r"\prod_{i=1}^{m} {x}_{i}"),
        ("∮", r"\oint_{C}^{} F"),
        ("⋃", r"\bigcup_{i=1}^{n} {A}_{i}"),
        ("⋂", r"\bigcap_{i=1}^{n} {B}_{i}"),
        ("∬", "∬_{D} f"),
    ):
        if symbol == "∮":
            node = _omath(
                f'<m:nary><m:naryPr><m:chr m:val="{symbol}"/><m:supHide m:val="1"/></m:naryPr>'
                "<m:sub><m:r><m:t>C</m:t></m:r></m:sub><m:sup/><m:e><m:r><m:t>F</m:t></m:r></m:e></m:nary>"
            )
            assert latex(node) == r"\oint_{C} F"
        elif symbol == "∬":
            node = _omath(
                f'<m:nary><m:naryPr><m:chr m:val="{symbol}"/></m:naryPr>'
                "<m:sub><m:r><m:t>D</m:t></m:r></m:sub><m:sup/><m:e><m:r><m:t>f</m:t></m:r></m:e></m:nary>"
            )
            assert latex(node) == expected
        else:
            body_var = "x" if symbol == "∏" else ("A" if symbol == "⋃" else "B")
            idx_var = "i"
            lim_low = "i=1"
            lim_upp = "m" if symbol == "∏" else "n"
            node = _omath(
                f'<m:nary><m:naryPr><m:chr m:val="{symbol}"/></m:naryPr>'
                f"<m:sub><m:r><m:t>{lim_low}</m:t></m:r></m:sub>"
                f"<m:sup><m:r><m:t>{lim_upp}</m:t></m:r></m:sup>"
                f"<m:e><m:sSub><m:e><m:r><m:t>{body_var}</m:t></m:r></m:e>"
                f"<m:sub><m:r><m:t>{idx_var}</m:t></m:r></m:sub></m:sSub></m:e></m:nary>"
            )
            assert latex(node) == expected


@pytest.mark.parametrize(
    "fname,sty_xml,expected_prefix",
    [
        ("sin", '<m:rPr><m:sty m:val="p"/></m:rPr>', r"\sin"),
        ("sin", "", r"\sin"),
        ("cos", "", r"\cos"),
        ("tan", "", r"\tan"),
        ("cot", "", r"\cot"),
        ("arcsin", '<m:rPr><m:sty m:val="p"/></m:rPr>', r"\arcsin"),
        ("arccos", "", r"\arccos"),
        ("arctan", "", r"\arctan"),
        ("sinh", "", r"\sinh"),
        ("cosh", "", r"\cosh"),
        ("tanh", "", r"\tanh"),
        ("log", "", r"\log"),
        ("ln", "", r"\ln"),
        ("lg", "", r"\lg"),
        ("lim", "", r"\lim"),
        ("max", "", r"\max"),
        ("min", "", r"\min"),
        ("sup", "", r"\sup"),
        ("inf", "", r"\inf"),
        ("det", "", r"\det"),
        ("gcd", "", r"\gcd"),
    ],
)
def test_word_omml_func_normalizes_and_reparses(
    fname: str, sty_xml: str, expected_prefix: str
) -> None:
    node = _omath(
        "<m:func>"
        f"<m:fName><m:r>{sty_xml}<m:t>{fname}</m:t></m:r></m:fName>"
        "<m:e><m:r><m:t>x</m:t></m:r></m:e>"
        "</m:func>"
    )
    rendered = latex(node)
    assert rendered == f"{expected_prefix}{{x}}"
    reparsed = latex(omml(latex_to_mathml(rendered)))
    if fname in {"sin", "cos", "tan", "cot", "log", "ln", "lim", "max", "min", "det"}:
        assert expected_prefix in reparsed
    assert fname in reparsed and "x" in reparsed


def test_word_omml_func_with_limit_and_custom_name() -> None:
    lim_func = _omath(
        "<m:func>"
        "<m:fName><m:limLow>"
        '<m:e><m:r><m:rPr><m:sty m:val="p"/></m:rPr><m:t>lim</m:t></m:r></m:e>'
        "<m:lim><m:r><m:t>x→0</m:t></m:r></m:lim>"
        "</m:limLow></m:fName>"
        "<m:e><m:r><m:t>f(x)</m:t></m:r></m:e>"
        "</m:func>"
    )
    rendered = latex(lim_func)
    assert rendered == r"{\lim }_{x→0}{f(x)}"
    assert "lim" in latex(omml(latex_to_mathml(rendered)))

    custom_fn = _omath(
        "<m:func>"
        "<m:fName><m:r><m:t>f</m:t></m:r></m:fName>"
        "<m:e><m:r><m:t>x</m:t></m:r></m:e>"
        "</m:func>"
    )
    assert latex(custom_fn) == "f{x}"


def test_word_omml_eqarr_cases_rcases_bar_spre_and_acc() -> None:
    eq_arr = _omath(
        "<m:eqArr>"
        "<m:e><m:r><m:t>x+y=5</m:t></m:r></m:e>"
        "<m:e><m:r><m:t>x-y=1</m:t></m:r></m:e>"
        "</m:eqArr>"
    )
    assert latex(eq_arr) == r"\begin{matrix}x+y=5\\x-y=1\end{matrix}"

    cases_eqarr = _omath(
        "<m:d>"
        '<m:dPr><m:begChr m:val="{"/><m:endChr m:val=""/></m:dPr>'
        "<m:e><m:eqArr>"
        "<m:e><m:r><m:t>x+y=5</m:t></m:r></m:e>"
        "<m:e><m:r><m:t>x-y=1</m:t></m:r></m:e>"
        "</m:eqArr></m:e>"
        "</m:d>"
    )
    assert latex(cases_eqarr) == r"\begin{cases}x+y=5\\x-y=1\end{cases}"

    rcases_eqarr = _omath(
        "<m:d>"
        '<m:dPr><m:begChr m:val=""/><m:endChr m:val="}"/></m:dPr>'
        "<m:e><m:eqArr>"
        "<m:e><m:r><m:t>x=1</m:t></m:r></m:e>"
        "<m:e><m:r><m:t>x=-2</m:t></m:r></m:e>"
        "</m:eqArr></m:e>"
        "</m:d>"
    )
    assert latex(rcases_eqarr) == r"\begin{rcases}x=1\\x=-2\end{rcases}"

    multi_matrix_delim = _omath(
        "<m:d>"
        '<m:dPr><m:begChr m:val="{"/><m:endChr m:val=""/></m:dPr>'
        "<m:e>"
        "<m:m><m:mr><m:e><m:r><m:t>a</m:t></m:r></m:e></m:mr></m:m>"
        "<m:r><m:t>+</m:t></m:r>"
        "<m:m><m:mr><m:e><m:r><m:t>b</m:t></m:r></m:e></m:mr></m:m>"
        "</m:e>"
        "</m:d>"
    )
    assert (
        latex(multi_matrix_delim)
        == r"\left\{\begin{matrix}a\end{matrix}+\begin{matrix}b\end{matrix}\right."
    )

    rcases_matrix = _omath(
        "<m:d>"
        '<m:dPr><m:begChr m:val=""/><m:endChr m:val="}"/></m:dPr>'
        "<m:e><m:m>"
        "<m:mr><m:e><m:r><m:t>x=1</m:t></m:r></m:e></m:mr>"
        "<m:mr><m:e><m:r><m:t>x=-2</m:t></m:r></m:e></m:mr>"
        "</m:m></m:e>"
        "</m:d>"
    )
    assert latex(rcases_matrix) == r"\begin{rcases}x=1\\x=-2\end{rcases}"

    bar_top = _omath(
        '<m:bar><m:barPr><m:pos m:val="top"/></m:barPr><m:e><m:r><m:t>AB</m:t></m:r></m:e></m:bar>'
    )
    bar_default = _omath("<m:bar><m:e><m:r><m:t>CD</m:t></m:r></m:e></m:bar>")
    bar_bot = _omath(
        '<m:bar><m:barPr><m:pos m:val="bot"/></m:barPr><m:e><m:r><m:t>EF</m:t></m:r></m:e></m:bar>'
    )
    assert latex(bar_top) == r"\overline{AB}"
    assert latex(bar_default) == r"\overline{CD}"
    assert latex(bar_bot) == r"\underline{EF}"

    spre_both = _omath(
        "<m:sPre>"
        "<m:sub><m:r><m:t>7</m:t></m:r></m:sub>"
        "<m:sup><m:r><m:t>14</m:t></m:r></m:sup>"
        "<m:e><m:r><m:t>N</m:t></m:r></m:e>"
        "</m:sPre>"
    )
    spre_sup_only = _omath(
        "<m:sPre>"
        "<m:sub/>"
        "<m:sup><m:r><m:t>14</m:t></m:r></m:sup>"
        "<m:e><m:r><m:t>C</m:t></m:r></m:e>"
        "</m:sPre>"
    )
    spre_sub_only = _omath(
        "<m:sPre><m:sub><m:r><m:t>6</m:t></m:r></m:sub><m:e><m:r><m:t>C</m:t></m:r></m:e></m:sPre>"
    )
    spre_roman = _omath(
        "<m:sPre>"
        "<m:sub><m:r><m:t>7</m:t></m:r></m:sub>"
        "<m:sup><m:r><m:t>14</m:t></m:r></m:sup>"
        '<m:e><m:r><m:rPr><m:sty m:val="p"/></m:rPr><m:t>N</m:t></m:r></m:e>'
        "</m:sPre>"
    )
    assert latex(spre_both) == r"{}_{7}^{14}{N}"
    assert latex(spre_sup_only) == r"{}^{14}{C}"
    assert latex(spre_sub_only) == r"{}_{6}{C}"
    assert latex(spre_roman) == r"{}_{7}^{14}{\mathrm{N}}"

    for chr_val, expected in (
        ("~", r"\tilde{x}"),
        ("˜", r"\tilde{x}"),
        ("\u0303", r"\tilde{x}"),
        ("ˉ", r"\bar{x}"),
        ("¯", r"\bar{x}"),
        ("←", r"\overleftarrow{x}"),
        ("↔", r"\overleftrightarrow{x}"),
    ):
        acc_node = _omath(
            f'<m:acc><m:accPr><m:chr m:val="{chr_val}"/></m:accPr>'
            "<m:e><m:r><m:t>x</m:t></m:r></m:e></m:acc>"
        )
        assert latex(acc_node) == expected

    bad_acc = _omath(
        '<m:acc><m:accPr><m:chr m:val="?"/></m:accPr><m:e><m:r><m:t>x</m:t></m:r></m:e></m:acc>'
    )
    with pytest.raises(AIError) as exc_info:
        latex(bad_acc)
    assert exc_info.value.code == "unsupported_document"


def test_roundtrip_latex_to_mathml_to_omml_to_latex() -> None:
    overline_res = latex(omml(latex_to_mathml(r"\overline{AB}")))
    assert overline_res == r"\bar{AB}"

    katex_overline_omml = omml(
        "<math><mover><mrow><mi>A</mi><mi>B</mi></mrow><mo>‾</mo></mover></math>"
    )
    assert latex(katex_overline_omml) == r"\overline{AB}"

    tilde_res = latex(omml(latex_to_mathml(r"\tilde{x}")))
    assert "x" in tilde_res
    katex_tilde_omml = omml('<math><mover accent="true"><mi>x</mi><mo>~</mo></mover></math>')
    assert latex(katex_tilde_omml) == r"\tilde{x}"

    isotope_res = latex(omml(latex_to_mathml(r"\ce{^{14}_{7}N}")))
    assert isotope_res == r"{}_{7}^{14}{\mathrm{N}}"

    cases_res = latex(omml(latex_to_mathml(r"\begin{cases} x + y = 5 \\ x - y = 1 \end{cases}")))
    assert cases_res == r"\begin{cases}x+y=5\\x-y=1\end{cases}"

    rcases_res = latex(omml(latex_to_mathml(r"\begin{rcases} x = 1 \\ x = -2 \end{rcases}")))
    assert rcases_res == r"\begin{rcases}x=1\\x=-2\end{rcases}"


def test_docx_exports_and_word_equation_xml_roundtrip_via_local_documents(
    tmp_path, monkeypatch
) -> None:
    exam = {
        "title": "Đề kiểm tra Roundtrip OMML Wave 3",
        "school": "TRƯỜNG THPT MẪU WAVE 3",
        "subject": "Toán - Hóa",
        "grade": "12",
        "minutes": 45,
        "questions": [
            {
                "id": "q-wave3-1",
                "type": "mcq",
                "topic": r"Đoạn $\overline{AB}$ và $\tilde{x}$",
                "lesson": r"Đồng vị $\ce{^{14}_{7}N}$",
                "level": 1,
                "points": 1.0,
                "stem": (
                    r"Cho đoạn $\overline{AB}$, biến $\tilde{x}$, nguyên tử $\ce{^{14}_{7}N}$, "
                    r"hệ $\begin{cases} x + y = 5 \\ x - y = 1 \end{cases}$ và "
                    r"nhánh $\begin{rcases} x = 1 \\ x = -2 \end{rcases}$."
                ),
                "options": [
                    r"$\overline{AB}$",
                    r"$\tilde{x}$",
                    r"$\ce{^{14}_{7}N}$",
                    r"$\begin{rcases} x = 1 \\ x = -2 \end{rcases}$",
                ],
                "answer": 0,
                "explanation": r"Kiểm tra $\overline{AB}$, $\tilde{x}$ và $\ce{^{14}_{7}N}$.",
                "competency": r"Đọc OMML $\begin{cases} x+y=5 \\ x-y=1 \end{cases}$",
            },
            {
                "id": "q-wave3-2",
                "type": "essay",
                "topic": r"Hệ $\begin{rcases} x = 1 \\ x = -2 \end{rcases}$",
                "lesson": r"$\overline{AB}$",
                "level": 2,
                "points": 2.0,
                "stem": r"Giải $\begin{cases} x+y=5 \\ x-y=1 \end{cases}$ và $\ce{^{14}_{7}N}$.",
                "rubric": [
                    {
                        "text": (
                            r"Tính $\overline{AB}$, $\tilde{x}$ và "
                            r"$\begin{rcases} x=1 \\ x=-2 \end{rcases}$"
                        ),
                        "points": 2.0,
                    }
                ],
                "explanation": r"Đáp số $\ce{^{14}_{7}N}$.",
            },
        ],
    }

    # 1. Đọc lại DOCX sinh bởi export_answer_key_rubric_docx & export_matrix_specification_docx
    rubric_bytes = export_answer_key_rubric_docx(exam, teacher=True)
    rubric_extracted = extract_text("rubric.docx", _to_data_url(rubric_bytes))
    rubric_text = "\n".join(p["text"] for p in rubric_extracted["pages"])
    assert r"\bar{AB}" in rubric_text
    assert r"{}_{7}^{14}{\mathrm{N}}" in rubric_text
    assert r"\begin{cases}x+y=5\\x-y=1\end{cases}" in rubric_text
    assert r"\begin{rcases}x=1\\x=-2\end{rcases}" in rubric_text

    spec_bytes = export_matrix_specification_docx(exam)
    spec_extracted = extract_text("spec.docx", _to_data_url(spec_bytes))
    spec_text = "\n".join(p["text"] for p in spec_extracted["pages"])
    assert r"\begin{cases}" in spec_text
    assert r"\begin{rcases}" in spec_text
    assert r"{}_{7}^{14}{\mathrm{N}}" in spec_text

    # 2. Đọc lại DOCX sinh bởi local_documents.export_file (dùng latex_to_mathml)
    monkeypatch.setattr(
        "mach_backend.word_export.render_assets",
        lambda math, figures, _chrome: {
            "math": {expr: latex_to_mathml(expr) for expr in math},
            "figures": [],
        },
    )
    exported = export_file(
        {"type": "exam", "exam": exam, "format": "docx", "teacher": True},
        tmp_path,
        "http://localhost",
    )
    exam_docx_bytes = (tmp_path / exported["filename"]).read_bytes()
    exam_extracted = extract_text("exam.docx", _to_data_url(exam_docx_bytes))
    exam_text = "\n".join(p["text"] for p in exam_extracted["pages"])
    assert r"\bar{AB}" in exam_text
    assert r"{}_{7}^{14}{\mathrm{N}}" in exam_text
    assert r"\begin{cases}x+y=5\\x-y=1\end{cases}" in exam_text
    assert r"\begin{rcases}x=1\\x=-2\end{rcases}" in exam_text

    # 3. Đọc file DOCX chứa các thẻ Word Equation Editor gốc (nary, func, eqArr, bar, sPre, acc)
    doc = Document()
    equations = [
        _omath(
            "<m:nary><m:naryPr/>"
            "<m:sub><m:r><m:t>0</m:t></m:r></m:sub>"
            "<m:sup><m:r><m:t>1</m:t></m:r></m:sup>"
            "<m:e><m:r><m:t>x</m:t></m:r></m:e></m:nary>"
        ),
        _omath(
            "<m:func><m:fName><m:r><m:t>sin</m:t></m:r></m:fName>"
            "<m:e><m:r><m:t>x</m:t></m:r></m:e></m:func>"
        ),
        _omath(
            '<m:d><m:dPr><m:begChr m:val="{"/><m:endChr m:val=""/></m:dPr>'
            "<m:e><m:eqArr><m:e><m:r><m:t>x=1</m:t></m:r></m:e>"
            "<m:e><m:r><m:t>y=2</m:t></m:r></m:e></m:eqArr></m:e></m:d>"
        ),
        _omath(
            '<m:d><m:dPr><m:begChr m:val=""/><m:endChr m:val="}"/></m:dPr>'
            "<m:e><m:eqArr><m:e><m:r><m:t>a=3</m:t></m:r></m:e>"
            "<m:e><m:r><m:t>b=4</m:t></m:r></m:e></m:eqArr></m:e></m:d>"
        ),
        _omath(
            '<m:bar><m:barPr><m:pos m:val="bot"/></m:barPr>'
            "<m:e><m:r><m:t>AB</m:t></m:r></m:e></m:bar>"
        ),
        _omath(
            "<m:sPre><m:sub><m:r><m:t>7</m:t></m:r></m:sub>"
            "<m:sup><m:r><m:t>14</m:t></m:r></m:sup>"
            "<m:e><m:r><m:t>N</m:t></m:r></m:e></m:sPre>"
        ),
        _omath(
            '<m:acc><m:accPr><m:chr m:val="~"/></m:accPr><m:e><m:r><m:t>x</m:t></m:r></m:e></m:acc>'
        ),
    ]
    for eq in equations:
        p = doc.add_paragraph("Công thức: ")
        p._p.append(parse_xml(ET.tostring(eq, encoding="unicode")))
        assert paragraph_text(eq).startswith("$")
    buf = io.BytesIO()
    doc.save(buf)
    word_bytes = buf.getvalue()
    with zipfile.ZipFile(io.BytesIO(word_bytes)) as zf:
        assert zf.testzip() is None
    word_extracted = extract_text("word-eq.docx", _to_data_url(word_bytes))
    word_text = "\n".join(p["text"] for p in word_extracted["pages"])
    assert r"$\int_{0}^{1} x$" in word_text
    assert r"$\sin{x}$" in word_text
    assert r"$\begin{cases}x=1\\y=2\end{cases}$" in word_text
    assert r"$\begin{rcases}a=3\\b=4\end{rcases}$" in word_text
    assert r"$\underline{AB}$" in word_text
    assert r"${}_{7}^{14}{N}$" in word_text
    assert r"$\tilde{x}$" in word_text
