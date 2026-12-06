"""Kiểm thử Wave 2: chuyển đổi Hóa học \\ce{...} và đa nhánh sang MathML → OMML DOCX."""

from __future__ import annotations

import io
import json
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

import pytest
from docx import Document

from mach_backend.exam_spec_export import (
    MATHML_NS,
    export_answer_key_rubric_docx,
    export_matrix_specification_docx,
    latex_to_mathml,
)
from mach_backend.math_word import M, omml

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
ROOT_DIR = Path(__file__).resolve().parents[2]


def _omml_from(latex: str) -> ET.Element:
    return omml(latex_to_mathml(latex))


def _mml_root(latex: str) -> ET.Element:
    return ET.fromstring(latex_to_mathml(latex))


def _text(node: ET.Element) -> str:
    return "".join(node.itertext())


def _docx_doc_xml(binary: bytes) -> ET.Element:
    with zipfile.ZipFile(io.BytesIO(binary)) as zf:
        assert zf.testzip() is None
        root = ET.fromstring(zf.read("word/document.xml"))
    doc = Document(io.BytesIO(binary))
    assert len(doc.tables) >= 1
    return root


@pytest.mark.parametrize(
    "latex,expected_arrow,expected_above,expected_below",
    [
        (r"\ce{2H2 + O2 -> 2H2O}", "→", None, None),
        (r"\ce{N2(g) + 3H2(g) <=> 2NH3(g)}", "⇌", None, None),
        (r"\ce{CH3COOH + C2H5OH <-> CH3COOC2H5 + H2O}", "⇌", None, None),
        (r"\ce{2H2 + O2 ->[nhiệt] 2H2O}", "→", "nhiệt", None),
        (r"\ce{C3H4 + 2H2 ->[Ni, t^o] C3H8}", "→", "Ni, to", None),
        (r"\ce{2KClO3 ->[MnO2][t^o] 2KCl + 3O2 ^}", "→", "MnO2", "to"),
        (r"\ce{N2 + 3H2 <=>[t^o, p][xt] 2NH3}", "⇌", "to, p", "xt"),
        (r"\ce{CH3COOH + C2H5OH <->[H2SO4 đặc][t^o] CH3COOC2H5 + H2O}", "⇌", "H2SO4 đặc", "to"),
    ],
)
def test_chemistry_arrows_and_reaction_conditions_to_omml(
    latex: str,
    expected_arrow: str,
    expected_above: str | None,
    expected_below: str | None,
) -> None:
    mml = _mml_root(latex)
    om = _omml_from(latex)
    full_text = _text(om)

    assert expected_arrow in full_text
    assert "<=>" not in full_text
    assert "<->" not in full_text
    assert "->" not in full_text

    if expected_above is not None and expected_below is not None:
        assert mml.find(f".//{{{MATHML_NS}}}munderover") is not None
        lim_upp = om.find(f".//{M}limUpp")
        lim_low = om.find(f".//{M}limLow")
        assert lim_upp is not None and lim_low is not None
        assert expected_arrow in _text(lim_low.find(f"./{M}e"))
        assert expected_above in _text(lim_upp.find(f"./{M}lim"))
        assert expected_below in _text(lim_low.find(f"./{M}lim"))
    elif expected_above is not None:
        assert mml.find(f".//{{{MATHML_NS}}}mover") is not None
        lim_upp = om.find(f".//{M}limUpp")
        assert lim_upp is not None
        assert expected_arrow in _text(lim_upp.find(f"./{M}e"))
        assert expected_above in _text(lim_upp.find(f"./{M}lim"))


def test_chemistry_gas_and_precipitate_markers_and_isotopes() -> None:
    gas_om = _omml_from(r"\ce{NH4+ + OH- -> NH3 ^ + H2O}")
    assert "↑" in _text(gas_om)
    assert "^" not in _text(gas_om)

    gas_end_om = _omml_from(r"\ce{CaCO3 ->[t^o] CaO + CO2 ^}")
    assert "↑" in _text(gas_end_om)

    ppt_end_om = _omml_from(r"\ce{Ba^2+ + SO4^2- -> BaSO4 v}")
    assert "↓" in _text(ppt_end_om)
    assert "v" not in _text(ppt_end_om)

    ppt_plus_om = _omml_from(r"\ce{Ag+ + Cl- -> AgCl v + NO3-}")
    assert "↓" in _text(ppt_plus_om)

    ppt_punct_om = _omml_from(r"\ce{AgCl v, BaSO4 v->}")
    assert _text(ppt_punct_om).count("↓") == 2

    # Đồng vị ^{14}_{7}N đứng sau khoảng trắng vẫn là prescript, không biến thành khí ↑
    iso_om = _omml_from(r"\ce{^{14}_{6}C -> ^{14}_{7}N + ^{0}_{-1}e}")
    assert "↑" not in _text(iso_om)
    s_pres = iso_om.findall(f".//{M}sPre")
    assert len(s_pres) == 3


@pytest.mark.parametrize(
    "latex,outer_tag,beg_chr,end_chr,expected_script",
    [
        (r"\ce{Cu(NO3)2}", "sSub", "(", ")", "2"),
        (r"\ce{Ca(OH)2}", "sSub", "(", ")", "2"),
        (r"\ce{(NH4)2SO4}", "sSub", "(", ")", "2"),
        (r"\ce{[Ag(NH3)2]+}", "sSup", "[", "]", "+"),
        (r"\ce{(C6H10O5)_n}", "sSub", "(", ")", "n"),
        (r"\ce{CH2=CH2 ->[t^o, xt, p] (-CH2-CH2-)_n}", "sSub", "(", ")", "n"),
    ],
)
def test_chemistry_parentheses_and_brackets_keep_fence_mrow_base(
    latex: str,
    outer_tag: str,
    beg_chr: str,
    end_chr: str,
    expected_script: str,
) -> None:
    om = _omml_from(latex)
    wrappers = om.findall(f".//{M}{outer_tag}")
    matched = False
    for wrapper in wrappers:
        delim = wrapper.find(f"./{M}e/{M}d")
        if delim is None:
            continue
        beg = delim.find(f"./{M}dPr/{M}begChr")
        end = delim.find(f"./{M}dPr/{M}endChr")
        script_el = wrapper.find(f"./{M}sub" if outer_tag == "sSub" else f"./{M}sup")
        if (
            beg is not None
            and end is not None
            and beg.get(f"{M}val") == beg_chr
            and end.get(f"{M}val") == end_chr
            and script_el is not None
            and _text(script_el) == expected_script
        ):
            matched = True
            break
    assert matched, ET.tostring(om, encoding="unicode")


def test_chemistry_explicit_scripts_and_combined_ion_msubsup() -> None:
    # C_nH_{2n+2}: chỉ số tường minh _n và _{2n+2}
    alkane_om = _omml_from(r"\ce{C_nH_{2n+2}}")
    subs = alkane_om.findall(f".//{M}sSub")
    assert len(subs) == 2
    assert _text(subs[0].find(f"./{M}e")) == "C"
    assert _text(subs[0].find(f"./{M}sub")) == "n"
    assert _text(subs[1].find(f"./{M}e")) == "H"
    assert _text(subs[1].find(f"./{M}sub")) == "2n+2"

    # Ion có cả chỉ số lượng và điện tích gộp thành <msubsup> / <m:sSubSup>, không lồng <msup><msub>
    for ion_latex, elem_sym, sub_txt, sup_txt in (
        (r"\ce{CO3^2-}", "O", "3", "2-"),
        (r"\ce{SO4^{2-}}", "O", "4", "2-"),
        (r"\ce{NH4+}", "H", "4", "+"),
    ):
        mml = _mml_root(ion_latex)
        assert mml.find(f".//{{{MATHML_NS}}}msup/{{{MATHML_NS}}}msub") is None
        assert mml.find(f".//{{{MATHML_NS}}}msubsup") is not None
        om = _omml_from(ion_latex)
        sub_sup = om.find(f".//{M}sSubSup")
        assert sub_sup is not None
        assert _text(sub_sup.find(f"./{M}e")) == elem_sym
        assert _text(sub_sup.find(f"./{M}sub")) == sub_txt
        assert _text(sub_sup.find(f"./{M}sup")) == sup_txt

    # Ion không có chỉ số lượng: Zn^2+, Fe^{3+}, H+, OH-
    for ion_latex, elem_sym, sup_txt in (
        (r"\ce{Zn^2+}", "Zn", "2+"),
        (r"\ce{Fe^{3+}}", "Fe", "3+"),
        (r"\ce{H+}", "H", "+"),
        (r"\ce{OH-}", "H", "-"),
    ):
        om = _omml_from(ion_latex)
        s_sup = om.find(f".//{M}sSup")
        assert s_sup is not None
        assert _text(s_sup.find(f"./{M}e")) == elem_sym
        assert _text(s_sup.find(f"./{M}sup")) == sup_txt
    assert _text(_omml_from(r"\ce{OH-}")) == "OH-"


def test_multibranch_array_rcases_cases_and_aligned_to_omml() -> None:
    # 1. array với {l} không được rò chữ 'l' vào ô dòng 1 cột 1
    arr_left = _omml_from(r"\left[\begin{array}{l} x = 1 \\ x = -2 \end{array}\right.")
    delim = arr_left.find(f"./{M}d")
    assert delim is not None
    assert delim.find(f"./{M}dPr/{M}begChr").get(f"{M}val") == "["
    assert delim.find(f"./{M}dPr/{M}endChr").get(f"{M}val") == ""
    matrix = delim.find(f"./{M}e/{M}m")
    assert matrix is not None
    rows = matrix.findall(f"./{M}mr")
    assert len(rows) == 2
    assert _text(rows[0].find(f"./{M}e")) == "x=1"
    assert _text(rows[1].find(f"./{M}e")) == "x=-2"
    assert "l" not in _text(arr_left)

    # 2. array với {cc} và {|l|r|}
    arr_cc = _omml_from(r"\begin{array}{cc} 1 & 2 \\ 3 & 4 \end{array}")
    cc_rows = arr_cc.findall(f"./{M}m/{M}mr")
    assert [[_text(c) for c in r.findall(f"./{M}e")] for r in cc_rows] == [["1", "2"], ["3", "4"]]

    arr_bars = _omml_from(r"\begin{array}{|l|r|} a & b \\ c & d \end{array}")
    bar_rows = arr_bars.findall(f"./{M}m/{M}mr")
    assert [[_text(c) for c in r.findall(f"./{M}e")] for r in bar_rows] == [["a", "b"], ["c", "d"]]

    # 3. rcases: ("", "}")
    rcases_om = _omml_from(r"\begin{rcases} x = 1 \\ x = -2 \end{rcases}")
    r_delim = rcases_om.find(f"./{M}d")
    assert r_delim is not None
    assert r_delim.find(f"./{M}dPr/{M}begChr").get(f"{M}val") == ""
    assert r_delim.find(f"./{M}dPr/{M}endChr").get(f"{M}val") == "}"
    r_rows = r_delim.findall(f"./{M}e/{M}m/{M}mr")
    assert [_text(r.find(f"./{M}e")) for r in r_rows] == ["x=1", "x=-2"]

    # 4. cases: ("{", "")
    cases_om = _omml_from(r"\begin{cases} x + y = 5 \\ x - y = 1 \end{cases}")
    c_delim = cases_om.find(f"./{M}d")
    assert c_delim is not None
    assert c_delim.find(f"./{M}dPr/{M}begChr").get(f"{M}val") == "{"
    assert c_delim.find(f"./{M}dPr/{M}endChr").get(f"{M}val") == ""
    assert len(c_delim.findall(f"./{M}e/{M}m/{M}mr")) == 2

    # 5. aligned + lồng pmatrix
    aligned_om = _omml_from(r"\begin{aligned} x + y &= 3 \\ 2x - y &= 0 \end{aligned}")
    al_rows = aligned_om.findall(f"./{M}m/{M}mr")
    assert [[_text(c) for c in r.findall(f"./{M}e")] for r in al_rows] == [
        ["x+y", "=3"],
        ["2x-y", "=0"],
    ]

    nested_om = _omml_from(
        r"\begin{aligned} A &= \begin{pmatrix} 1 & 2 \\ 3 & 4 \end{pmatrix} \end{aligned}"
    )
    outer_rows = nested_om.findall(f"./{M}m/{M}mr")
    assert len(outer_rows) == 1
    assert outer_rows[0].findall(f"./{M}e")[1].find(f".//{M}d/{M}e/{M}m") is not None


def test_real_docx_exports_preserve_chemistry_and_multibranch_omml() -> None:
    exam = {
        "title": "Đề kiểm tra Hóa học & Toán đa nhánh Wave 2",
        "school": "TRƯỜNG THPT MẪU WAVE 2",
        "subject": "Hóa học",
        "grade": "11",
        "minutes": 45,
        "questions": [
            {
                "id": "q-chem-mcq",
                "type": "mcq",
                "topic": r"Cân bằng $\ce{N2(g) + 3H2(g) <=> 2NH3(g)}$",
                "lesson": r"Phản ứng $\ce{CH3COOH + C2H5OH <->[H2SO4 đặc][t^o] CH3COOC2H5 + H2O}$",
                "level": 1,
                "points": 1.0,
                "stem": r"Xét phản ứng $\ce{Cu + 4HNO3 ->[t^o] Cu(NO3)2 + 2NO2 ^ + 2H2O}$.",
                "options": [
                    r"$\ce{Ba^2+ + SO4^2- -> BaSO4 v}$",
                    r"$\ce{NH4+ + OH- -> NH3 ^ + H2O}$",
                    r"$\ce{Ca(OH)2}$",
                    r"$\ce{(NH4)2SO4}$",
                ],
                "answer": 0,
                "explanation": (
                    r"Ion $\ce{CO3^2-}$, $\ce{SO4^{2-}}$, $\ce{Zn^2+}$, $\ce{Fe^{3+}}$, "
                    r"$\ce{H+}$, $\ce{OH-}$, phức $\ce{[Ag(NH3)2]+}$, $\ce{(C6H10O5)_n}$, "
                    r"kết tủa $\ce{Ba^2+ + SO4^2- -> BaSO4 v}$ và khí $\ce{NH3 ^}$."
                ),
                "competency": (
                    r"Cân bằng $\ce{C_nH_{2n+2}}$, $\ce{2KClO3 ->[MnO2][t^o] 2KCl + 3O2 ^}$ "
                    r"và kết tủa $\ce{Ag+ + Cl- -> AgCl v}$"
                ),
            },
            {
                "id": "q-short-array",
                "type": "short",
                "topic": r"Hệ $\begin{cases} x + y = 5 \\ x - y = 1 \end{cases}$",
                "lesson": r"Nhánh $\begin{rcases} x = 1 \\ x = -2 \end{rcases}$",
                "level": 2,
                "points": 1.5,
                "stem": r"Giải $\left[\begin{array}{l} x = 1 \\ x = -2 \end{array}\right.$.",
                "answerText": r"$\left[\begin{array}{l} x = 1 \\ x = -2 \end{array}\right.$",
                "explanation": (
                    r"Biến đổi $\begin{aligned} x + y &= 3 \\ 2x - y &= 0 \end{aligned}$."
                ),
                "competency": (
                    r"Giải $\left[\begin{array}{l} x = 1 \\ x = -2 \end{array}\right.$ "
                    r"và $\ce{CO3^2-}$ / $\ce{Fe^{3+}}$ / $\ce{Cu(NO3)2}$"
                ),
            },
            {
                "id": "q-essay-chem-math",
                "type": "essay",
                "topic": r"Tổng hợp $\ce{C_nH_{2n+2}}$",
                "lesson": r"Bài $\ce{Cu(NO3)2}$",
                "level": 3,
                "points": 2.5,
                "stem": (
                    r"Viết phương trình $\ce{2KClO3 ->[MnO2][t^o] 2KCl + 3O2 ^}$ "
                    r"và giải $\begin{rcases} x = 1 \\ x = -2 \end{rcases}$."
                ),
                "explanation": r"Dùng $\ce{N2 + 3H2 <=>[t^o, p][xt] 2NH3}$ và $\ce{Ca(OH)2}$.",
                "rubric": [
                    {
                        "text": r"Lập $\ce{C_nH_{2n+2}}$, $\ce{Cu(NO3)2}$, $\ce{[Ag(NH3)2]+}$",
                        "points": 1.25,
                    },
                    {
                        "text": (
                            r"Giải $\begin{cases} x+y=5 \\ x-y=1 \end{cases}$ "
                            r"và $\left[\begin{array}{l} x = 1 \\ x = -2 \end{array}\right.$"
                        ),
                        "points": 1.25,
                    },
                ],
                "competency": r"Vận dụng $\begin{aligned} x &= 1 \\ y &= 2 \end{aligned}$",
            },
        ],
    }

    rubric_xml = _docx_doc_xml(export_answer_key_rubric_docx(exam, teacher=True))
    spec_xml = _docx_doc_xml(export_matrix_specification_docx(exam, orientation="landscape"))

    for doc_xml in (rubric_xml, spec_xml):
        omaths = doc_xml.findall(f".//{M}oMath")
        assert len(omaths) >= 5
        assert doc_xml.find(f".//{M}sSub") is not None
        assert doc_xml.find(f".//{M}sSup") is not None
        assert doc_xml.find(f".//{M}sSubSup") is not None
        assert doc_xml.find(f".//{M}limUpp") is not None
        assert doc_xml.find(f".//{M}d") is not None
        assert doc_xml.find(f".//{M}m") is not None

        math_text = "".join(_text(el) for el in omaths)
        assert "⇌" in math_text
        assert "↓" in math_text
        assert "{l}" not in math_text
        assert "<=>" not in math_text
        assert "<->" not in math_text
        assert "->" not in math_text

    # Xác nhận riêng các cấu trúc đặc trưng trong DOCX đáp án & barem
    rubric_math_text = "".join(_text(el) for el in rubric_xml.findall(f".//{M}oMath"))
    assert "→" in rubric_math_text
    assert "↑" in rubric_math_text
    assert rubric_xml.find(f".//{M}limLow") is not None
    rubric_delims = [
        (
            d.find(f"./{M}dPr/{M}begChr").get(f"{M}val"),
            d.find(f"./{M}dPr/{M}endChr").get(f"{M}val"),
        )
        for d in rubric_xml.findall(f".//{M}d")
    ]
    assert ("[", "") in rubric_delims
    assert ("", "}") in rubric_delims
    assert ("{", "") in rubric_delims
    assert ("[", "]") in rubric_delims
    assert ("(", ")") in rubric_delims

    # Kiểm tra trực tiếp không rò 'l' từ \begin{array}{l} trong oMath chứa [x=1, x=-2]
    array_texts = [
        _text(d)
        for d in rubric_xml.findall(f".//{M}d")
        if d.find(f"./{M}dPr/{M}begChr").get(f"{M}val") == "["
        and d.find(f"./{M}dPr/{M}endChr").get(f"{M}val") == ""
    ]
    assert array_texts and all("x=1" in t and "x=-2" in t and "l" not in t for t in array_texts)

    # Kiểm tra cả corpus thật SC-05 (Hóa học 11) xuất DOCX không rò mũi tên thô
    sc05 = json.loads(
        (ROOT_DIR / "tests" / "fixtures" / "school-corpus" / "SC-05.json").read_text(
            encoding="utf-8"
        )
    )
    sc05_rubric = _docx_doc_xml(export_answer_key_rubric_docx(sc05, teacher=True))
    sc05_spec = _docx_doc_xml(export_matrix_specification_docx(sc05))
    assert len(sc05_spec.findall(f".//{W}tbl")) == 2
    sc05_omaths = sc05_rubric.findall(f".//{M}oMath")
    assert len(sc05_omaths) >= 5
    sc05_joined = "".join(_text(el) for el in sc05_omaths)
    assert "→" in sc05_joined and "↑" in sc05_joined and "≡" in sc05_joined
    assert "<=>" not in sc05_joined
    assert "<->" not in sc05_joined
    assert "->" not in sc05_joined

    # Xác nhận các câu MCQ có <=> trong stem của SC-05 cũng chuyển sạch sang OMML
    from mach_backend.word_export import math_parts

    eq_omaths = [
        _omml_from(chunk)
        for q in sc05["questions"]
        for is_math, chunk in math_parts(q.get("stem", ""))
        if is_math and "<=>" in chunk
    ]
    assert eq_omaths and all("⇌" in _text(el) and "<=>" not in _text(el) for el in eq_omaths)
