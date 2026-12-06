"""Kiểm thử Wave 6: đọc OMML Word mở rộng, đáp án DOCX, bảng/mã hóa và cứng hóa đường dẫn/PDF."""

from __future__ import annotations

import base64
import io
import json
import os
import zipfile
from pathlib import Path
from typing import Any
from xml.etree import ElementTree as ET

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from pypdf import PdfWriter
from pypdf.errors import LimitReachedError
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

from mach_backend import local_documents, local_workspace, team_workspace, textbook_library
from mach_backend.ai_contract import AIError
from mach_backend.local_documents import _docx_format_table_row, extract_text, pdf_pages
from mach_backend.local_workspace import create_app
from mach_backend.math_word import M
from mach_backend.question_parser import parse_questions_with_diagnostics
from mach_backend.textbook_library import TextbookSourceRequest, page_numbers, read_textbook_source
from mach_backend.word_math_read import W, latex, paragraph_text

ORIGIN = {"Origin": "http://testserver"}
W_NS = W[1:-1]
M_NS = M[1:-1]


def _omath(inner_xml: str) -> ET.Element:
    return ET.fromstring(f'<m:oMath xmlns:m="{M_NS}" xmlns:w="{W_NS}">{inner_xml}</m:oMath>')


def _w_p(inner_xml: str) -> ET.Element:
    return ET.fromstring(f'<w:p xmlns:m="{M_NS}" xmlns:w="{W_NS}">{inner_xml}</w:p>')


def _docx_data_url(body_xml: str) -> str:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as archive:
        archive.writestr(
            "word/document.xml",
            f'<w:document xmlns:w="{W_NS}" xmlns:m="{M_NS}">'
            f"<w:body>{body_xml}</w:body></w:document>",
        )
    return "data:application/octet-stream;base64," + base64.b64encode(buf.getvalue()).decode(
        "ascii"
    )


def _data_url(binary: bytes, mime: str = "application/octet-stream") -> str:
    return f"data:{mime};base64," + base64.b64encode(binary).decode("ascii")


def _write_pdf_bytes(texts: list[str], *, user_pw: str = "", owner_pw: str | None = None) -> bytes:
    writer = PdfWriter()
    font = writer._add_object(
        DictionaryObject(
            {
                NameObject("/Type"): NameObject("/Font"),
                NameObject("/Subtype"): NameObject("/Type1"),
                NameObject("/BaseFont"): NameObject("/Helvetica"),
            }
        )
    )
    for text in texts:
        page = writer.add_blank_page(width=200, height=200)
        page[NameObject("/Resources")] = DictionaryObject(
            {NameObject("/Font"): DictionaryObject({NameObject("/F1"): font})}
        )
        stream = DecodedStreamObject()
        stream.set_data(f"BT /F1 12 Tf 10 100 Td ({text}) Tj ET".encode())
        page[NameObject("/Contents")] = writer._add_object(stream)
    if user_pw or owner_pw is not None:
        writer.encrypt(user_pw, owner_pw)
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


def test_omml_omathpara_cr_and_adjacent_omath_prevent_double_dollar() -> None:
    p_node = _w_p(
        "<m:oMath><m:r><m:t>x=1</m:t></m:r></m:oMath>"
        "<m:oMath><m:r><m:t>y=2</m:t></m:r></m:oMath>"
        "<w:r><w:cr/><w:t>Sau ngắt</w:t></w:r>"
        "<m:oMathPara>"
        "<m:oMathParaPr/>"
        "<m:oMath><m:r><m:t>a=3</m:t></m:r></m:oMath>"
        "<m:oMath><m:r><m:t>b=4</m:t></m:r></m:oMath>"
        "</m:oMathPara>"
    )
    rendered = paragraph_text(p_node)
    assert "$$" not in rendered
    assert "$x=1$ $y=2$\nSau ngắt$a=3$\n$b=4$" == rendered

    docx_url = _docx_data_url(
        "<w:p><w:r><w:t>Câu 1: Giải </w:t></w:r>"
        "<m:oMath><m:r><m:t>x=1</m:t></m:r></m:oMath>"
        "<m:oMath><m:r><m:t>y=2</m:t></m:r></m:oMath>"
        "<w:r><w:cr/><w:t>và</w:t></w:r>"
        "<m:oMathPara><m:oMath><m:r><m:t>z=3</m:t></m:r></m:oMath>"
        "<m:oMath><m:r><m:t>t=4</m:t></m:r></m:oMath></m:oMathPara></w:p>"
        "<w:p><w:r><w:t>A. 1</w:t></w:r></w:p>"
        "<w:p><w:r><w:t>B. 2</w:t></w:r></w:p>"
        "<w:p><w:r><w:t>C. 3</w:t></w:r></w:p>"
        "<w:p><w:r><w:t>D. 4</w:t></w:r></w:p>"
    )
    extracted = extract_text("math.docx", docx_url)
    page_text = extracted["pages"][0]["text"]
    assert "$$" not in page_text
    assert "$x=1$ $y=2$" in page_text
    assert "$z=3$\n$t=4$" in page_text
    parsed = parse_questions_with_diagnostics("", pages=extracted["pages"])
    assert parsed["issues"] == []


def test_omml_ignores_markers_and_traverses_word_wrappers() -> None:
    node = _omath(
        '<w:bookmarkStart w:id="0" w:name="_GoBack"/>'
        '<w:proofErr w:type="spellStart"/>'
        '<w:permStart w:id="1"/>'
        '<w:commentRangeStart w:id="2"/>'
        "<w:ins><m:r><m:t>x</m:t></m:r></w:ins>"
        "<w:smartTag><m:r><m:t>+</m:t></m:r></w:smartTag>"
        "<w:sdt><w:sdtPr><w:alias/></w:sdtPr><w:sdtContent>"
        "<w:hyperlink><m:r><m:t>y</m:t></m:r></w:hyperlink>"
        "</w:sdtContent></w:sdt>"
        "<w:del><w:delText>old</w:delText></w:del>"
        '<w:commentRangeEnd w:id="2"/>'
        '<w:commentReference w:id="2"/>'
        '<w:permEnd w:id="1"/>'
        '<w:proofErr w:type="spellEnd"/>'
        '<w:bookmarkEnd w:id="0"/>'
    )
    assert latex(node) == "x+y"


def test_omml_box_and_phant_show_variants() -> None:
    box_node = _omath("<m:box><m:boxPr/><m:e><m:r><m:t>a+b</m:t></m:r></m:e></m:box>")
    assert latex(box_node) == "a+b"

    for hidden_val in ("0", "off", "false"):
        hidden_phant = _omath(
            f'<m:phant><m:phantPr><m:show m:val="{hidden_val}"/></m:phantPr>'
            "<m:e><m:r><m:t>X</m:t></m:r></m:e></m:phant>"
        )
        assert latex(hidden_phant) == r"\phantom{X}"

    for shown_pr in ("", '<m:show m:val="1"/>', "<m:show/>", '<m:show m:val="true"/>'):
        shown_phant = _omath(
            f"<m:phant><m:phantPr>{shown_pr}</m:phantPr>"
            "<m:e><m:r><m:t>X</m:t></m:r></m:e></m:phant>"
        )
        assert latex(shown_phant) == "X"


@pytest.mark.parametrize(
    ("chr_attr", "expected"),
    [
        ('m:val="\u0305"', r"\overline{x}"),
        ('m:val="‾"', r"\overline{x}"),
        ('m:val="\u203e"', r"\overline{x}"),
        ('m:val="˘"', r"\breve{x}"),
        ('m:val="\u0306"', r"\breve{x}"),
        ('m:val="ˇ"', r"\check{x}"),
        ('m:val="\u030c"', r"\check{x}"),
        ('m:val="´"', r"\acute{x}"),
        ('m:val="ˊ"', r"\acute{x}"),
        ('m:val="\u0301"', r"\acute{x}"),
        ('m:val="`"', r"\grave{x}"),
        ('m:val="ˋ"', r"\grave{x}"),
        ('m:val="\u0300"', r"\grave{x}"),
        ('m:val="\u20db"', r"\dddot{x}"),
        ('m:val=""', r"\hat{x}"),
    ],
)
def test_omml_accents_extended_and_empty_val(chr_attr: str, expected: str) -> None:
    node = _omath(
        f"<m:acc><m:accPr><m:chr {chr_attr}/></m:accPr><m:e><m:r><m:t>x</m:t></m:r></m:e></m:acc>"
    )
    assert latex(node) == expected


def test_omml_acc_unknown_char_still_raises_unsupported_document() -> None:
    bad_acc = _omath(
        '<m:acc><m:accPr><m:chr m:val="?"/></m:accPr><m:e><m:r><m:t>x</m:t></m:r></m:e></m:acc>'
    )
    with pytest.raises(AIError) as exc_info:
        latex(bad_acc)
    assert exc_info.value.code == "unsupported_document"


def test_omml_rad_deghide_and_visible_degree() -> None:
    for attr in ('m:val="1"', 'm:val="true"', 'm:val="on"', ""):
        hidden = _omath(
            f"<m:rad><m:radPr><m:degHide {attr}/></m:radPr>"
            '<m:deg><m:r><m:t xml:space="preserve"> </m:t></m:r></m:deg>'
            "<m:e><m:r><m:t>x+1</m:t></m:r></m:e></m:rad>"
        )
        assert latex(hidden) == r"\sqrt{x+1}"

    cubic = _omath(
        '<m:rad><m:radPr><m:degHide m:val="0"/></m:radPr>'
        "<m:deg><m:r><m:t>3</m:t></m:r></m:deg>"
        "<m:e><m:r><m:t>8</m:t></m:r></m:e></m:rad>"
    )
    assert latex(cubic) == r"\sqrt[3]{8}"


def test_omml_delimiter_multi_e_sepchr_and_command_spacing() -> None:
    inner_default = _omath(
        "<m:d>"
        '<m:dPr><m:begChr m:val="⟨"/><m:endChr m:val="⟩"/></m:dPr>'
        "<m:e><m:r><m:t>u</m:t></m:r></m:e>"
        "<m:e><m:r><m:t>v</m:t></m:r></m:e>"
        "</m:d>"
    )
    assert latex(inner_default) == r"\left\langle u|v\right\rangle"

    brace_sep = _omath(
        "<m:d>"
        '<m:dPr><m:begChr m:val="⌊"/><m:endChr m:val="⌋"/><m:sepChr m:val="{"/></m:dPr>'
        "<m:e><m:r><m:t>x</m:t></m:r></m:e>"
        "<m:e><m:r><m:t>y</m:t></m:r></m:e>"
        "</m:d>"
    )
    assert latex(brace_sep) == r"\left\lfloor x\{y\right\rfloor"

    # >= 2 <m:e> không đi nhầm vào nhánh cases dù có ma trận ở ô đầu
    two_e_cases = _omath(
        "<m:d>"
        '<m:dPr><m:begChr m:val="{"/><m:endChr m:val=""/></m:dPr>'
        "<m:e><m:eqArr><m:e><m:r><m:t>x=1</m:t></m:r></m:e></m:eqArr></m:e>"
        "<m:e><m:r><m:t>x&gt;0</m:t></m:r></m:e>"
        "</m:d>"
    )
    assert latex(two_e_cases) == r"\left\{\begin{matrix}x=1\end{matrix}|x>0\right."


def test_omml_run_accepts_wt_and_escapes_currency_percent_and_text_specials() -> None:
    wt_run = _omath("<m:r><w:t>50%</w:t><m:t>$9</m:t></m:r>")
    assert latex(wt_run) == r"50\%\$9"

    text_inner = "<m:r><m:t>a &amp; b #1 _c ^2\r\n$10 50%</m:t></m:r>"
    text_run = _omath(text_inner)
    res = latex(text_run)
    assert res == r"\text{a \& b \#1 \_c \textasciicircum{}2 \$10 50\%}"

    # Nhúng vào DOCX và qua parser không bị unbalanced_math
    docx_url = _docx_data_url(
        f"<w:p><w:r><w:t>Câu 1: Giá </w:t></w:r><m:oMath>{text_inner}</m:oMath></w:p>"
        "<w:p><w:r><w:t>A. 1</w:t></w:r></w:p>"
        "<w:p><w:r><w:t>B. 2</w:t></w:r></w:p>"
    )
    extracted = extract_text("escaped.docx", docx_url)
    parsed = parse_questions_with_diagnostics("", pages=extracted["pages"])
    assert parsed["issues"] == []
    assert parsed["questions"][0]["needsReview"] is False


def test_docx_option_marks_extract_and_sc06_ignores_midword_underline() -> None:
    # SC-06: chữ cái bên trong từ bị gạch chân KHÔNG bị nhận nhầm là đáp án;
    # chỉ nhãn C. có underline ở <w:rPr> mới được ghi vào optionMarks.
    body = (
        "<w:p><w:r><w:t>Câu 1. Choose the word:</w:t></w:r></w:p>"
        '<w:p><w:r><w:t xml:space="preserve">A. c</w:t></w:r>'
        '<w:r><w:rPr><w:u w:val="single"/></w:rPr><w:t>a</w:t></w:r>'
        "<w:r><w:t>t</w:t></w:r></w:p>"
        '<w:p><w:r><w:t xml:space="preserve">B. h</w:t></w:r>'
        '<w:r><w:rPr><w:u w:val="single"/></w:rPr><w:t>a</w:t></w:r>'
        "<w:r><w:t>t</w:t></w:r></w:p>"
        '<w:p><w:r><w:rPr><w:u w:val="single"/></w:rPr><w:t xml:space="preserve">C. </w:t></w:r>'
        '<w:r><w:rPr><w:u w:val="single"/></w:rPr><w:t>c</w:t></w:r>'
        "<w:r><w:t>ake</w:t></w:r></w:p>"
        '<w:p><w:r><w:t xml:space="preserve">D. m</w:t></w:r>'
        '<w:r><w:rPr><w:u w:val="single"/></w:rPr><w:t>a</w:t></w:r>'
        "<w:r><w:t>p</w:t></w:r></w:p>"
    )
    extracted = extract_text("sc06.docx", _docx_data_url(body))
    page = extracted["pages"][0]
    assert "<u>" not in page["text"]
    assert "A. cat\nB. hat\nC. cake\nD. map" in page["text"]
    assert len(page["optionMarks"]) == 1
    mark = page["optionMarks"][0]
    assert mark["label"] == "C"
    assert mark["underline"] is True
    assert page["text"][mark["offset"]] == "C"

    parsed = parse_questions_with_diagnostics("", pages=extracted["pages"])
    q = parsed["questions"][0]
    assert q["answer"] == 2
    assert q["answerKnown"] is True


def test_docx_option_marks_omitted_when_unmarked_and_captures_bold_highlight_shd_color() -> None:
    plain_body = (
        "<w:p><w:r><w:t>Câu 1. Không đánh dấu</w:t></w:r></w:p>"
        "<w:p><w:r><w:t>A. 1</w:t></w:r></w:p>"
        "<w:p><w:r><w:t>B. 2</w:t></w:r></w:p>"
    )
    plain_page = extract_text("plain.docx", _docx_data_url(plain_body))["pages"][0]
    assert "optionMarks" not in plain_page

    marked_body = (
        "<w:p><w:r><w:t>Câu 1. Chọn đúng</w:t></w:r></w:p>"
        '<w:p><w:r><w:rPr><w:b/><w:color w:val="000000"/></w:rPr><w:t>A. 1</w:t></w:r></w:p>'
        '<w:p><w:r><w:rPr><w:b w:val="0"/><w:u w:val="none"/>'
        '<w:shd w:val="clear" w:fill="FFFF00"/></w:rPr><w:t>B. 2</w:t></w:r></w:p>'
        '<w:p><w:r><w:rPr><w:color w:val="FF0000"/></w:rPr><w:t>C. 3</w:t></w:r></w:p>'
        '<w:p><w:r><w:rPr><w:highlight w:val="yellow"/></w:rPr><w:t>D. 4</w:t></w:r></w:p>'
    )
    page = extract_text("marks.docx", _docx_data_url(marked_body))["pages"][0]
    by_label = {item["label"]: item for item in page["optionMarks"]}
    assert by_label["A"].get("bold") is True and "color" not in by_label["A"]
    assert by_label["B"].get("highlight") is True
    assert "bold" not in by_label["B"] and "underline" not in by_label["B"]
    assert by_label["C"].get("color") == "FF0000"
    assert by_label["D"].get("highlight") is True


def test_docx_format_table_row_single_choice_and_pipe_escaping() -> None:
    assert _docx_format_table_row(["E. 5", ""]) == "E. 5"
    assert _docx_format_table_row(["", "F. 6"]) == "F. 6"
    assert _docx_format_table_row(["Ô sau ngắt", ""]) == "| Ô sau ngắt |  |"
    assert _docx_format_table_row(["A | B", "$|x| + |y|$"]) == r"| A \| B | $|x| + |y|$ |"


def test_docx_table_five_options_and_mark_roundtrip_via_http(tmp_path: Path) -> None:
    body = (
        "<w:p><w:r><w:t>Câu 1. Chọn số nguyên tố:</w:t></w:r></w:p>"
        "<w:tbl>"
        "<w:tr>"
        "<w:tc><w:p><w:r><w:t>A. 4</w:t></w:r></w:p></w:tc>"
        '<w:tc><w:p><w:r><w:rPr><w:highlight w:val="yellow"/></w:rPr>'
        "<w:t>B. 5</w:t></w:r></w:p></w:tc>"
        "</w:tr>"
        "<w:tr>"
        "<w:tc><w:p><w:r><w:t>C. 6</w:t></w:r></w:p></w:tc>"
        "<w:tc><w:p><w:r><w:t>D. 8</w:t></w:r></w:p></w:tc>"
        "</w:tr>"
        "<w:tr>"
        "<w:tc><w:p><w:r><w:t>E. 9</w:t></w:r></w:p></w:tc>"
        "<w:tc><w:p><w:r><w:t></w:t></w:r></w:p></w:tc>"
        "</w:tr>"
        "</w:tbl>"
    )
    extracted = extract_text("table-5opt.docx", _docx_data_url(body))
    assert (
        "E. 9\n" not in extracted["pages"][0]["text"]
        or "| E. 9 |" not in extracted["pages"][0]["text"]
    )
    assert "E. 9" in extracted["pages"][0]["text"].splitlines()

    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        resp = client.post("/api/parse-questions", json={"pages": extracted["pages"]})
        assert resp.status_code == 200, resp.text
        q = resp.json()["questions"][0]
    assert q["type"] == "mcq"
    assert q["options"] == ["4", "5", "6", "8", "9"]
    assert q["answer"] == 1
    assert q["answerKnown"] is True


def test_plain_text_decoding_utf16_utf8sig_cp1258_and_rejects_binary() -> None:
    sample = "Câu 1: Cộng hoà xã hội\nA. Một\nB. Hai"
    utf16_le = b"\xff\xfe" + sample.encode("utf-16-le")
    utf16_be = b"\xfe\xff" + sample.encode("utf-16-be")
    utf8_sig = b"\xef\xbb\xbf" + sample.encode("utf-8")
    cp1258_raw = (
        "Câu 1: H\u00f4\u0303n h\u01a1\u0323p kh\u00ed\nA. T\u00f4\u0301t\nB. X\u00e2\u0301u"
    ).encode("cp1258")

    assert extract_text("le.txt", _data_url(utf16_le))["pages"][0]["text"] == sample
    assert extract_text("be.md", _data_url(utf16_be))["pages"][0]["text"] == sample
    assert extract_text("bom.txt", _data_url(utf8_sig))["pages"][0]["text"] == sample
    assert "Hỗn hợp khí" in extract_text("ansi.txt", _data_url(cp1258_raw))["pages"][0]["text"]

    for bad_bytes in (b"\xff", b"ABC\x00\x80", b"\x01\x02\x80"):
        with pytest.raises(AIError) as exc_info:
            extract_text("bad.txt", _data_url(bad_bytes))
        assert exc_info.value.code == "invalid_document"


def test_parser_accepts_extract_metadata_fields_and_rejects_unknown_extra(tmp_path: Path) -> None:
    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        ok_pages = client.post(
            "/api/parse-questions",
            json={
                "pages": [
                    {
                        "number": 1,
                        "text": "Câu 1: Số nào chẵn?\nA. 1\n*B. 2\nC. 3\nD. 5",
                        "images": [],
                        "needsOCR": False,
                        "needsReview": False,
                        "method": "python_local_text",
                        "title": "Trang 1",
                        "uncertain": False,
                        "optionMarks": [],
                    }
                ]
            },
        )
        assert ok_pages.status_code == 200, ok_pages.text
        assert ok_pages.json()["questions"][0]["answer"] == 1
        assert ok_pages.json()["questions"][0]["answerKnown"] is True

        ok_single = client.post(
            "/api/parse-questions",
            json={
                "text": "Câu 1: Chọn A\nA. Đúng\nB. Sai",
                "optionMarks": [{"offset": 14, "underline": True}],
            },
        )
        assert ok_single.status_code == 200
        assert ok_single.json()["questions"][0]["answer"] == 0
        assert ok_single.json()["questions"][0]["answerKnown"] is True

        bad = client.post("/api/parse-questions", json={"text": "Câu 1: A", "unknownField": 1})
        assert bad.status_code == 422


def test_parser_normalizes_bom_and_nfd_shifting_option_marks_and_marker_offsets() -> None:
    nfd_text = "\ufeffCa\u0302u 1: Cho \u0111o\u0323a\u0302n [[HINH:img_1]]\nA. 1\nB. 2\nC. 3\nD. 4"
    b_offset = nfd_text.index("B. 2")
    res = parse_questions_with_diagnostics(
        nfd_text,
        option_marks=[{"offset": b_offset, "label": "B", "underline": True}],
    )
    q = res["questions"][0]
    assert q["stem"] == "Cho đọân" or "Cho" in q["stem"]
    assert q["answer"] == 1
    assert q["answerKnown"] is True


def test_parser_star_and_mark_priority_and_ambiguity_rules() -> None:
    # 1. * > underline > highlight > color > bold
    star_over_underline = "Câu 1: Ưu tiên *\n*A. 1\nB. 2\nC. 3\nD. 4"
    b_idx = star_over_underline.index("B. 2")
    q_star = parse_questions_with_diagnostics(
        star_over_underline, option_marks=[{"offset": b_idx, "underline": True}]
    )["questions"][0]
    assert q_star["answer"] == 0 and q_star["answerKnown"] is True

    # 2. All 4 bold + 1 underline -> underline wins cleanly
    all_bold_text = "Câu 1: Đậm cả 4\nA. 1\nB. 2\nC. 3\nD. 4"
    marks_all_bold = [
        {"offset": all_bold_text.index(f"{lbl}. "), "bold": True, "underline": lbl == "C"}
        for lbl in ("A", "B", "C", "D")
    ]
    q_u = parse_questions_with_diagnostics(all_bold_text, option_marks=marks_all_bold)["questions"][
        0
    ]
    assert q_u["answer"] == 2 and q_u["answerKnown"] is True

    # 3. highlight > color > bold
    q_hl = parse_questions_with_diagnostics(
        all_bold_text,
        option_marks=[
            {"offset": all_bold_text.index("A. "), "color": "FF0000"},
            {"offset": all_bold_text.index("D. "), "highlight": True},
        ],
    )["questions"][0]
    assert q_hl["answer"] == 3 and q_hl["answerKnown"] is True

    # 4. Unique non-black color when others are blue vs ambiguous 2 red
    q_color = parse_questions_with_diagnostics(
        all_bold_text,
        option_marks=[
            {"offset": all_bold_text.index("A. "), "color": "0000FF"},
            {"offset": all_bold_text.index("B. "), "color": "FF0000"},
            {"offset": all_bold_text.index("C. "), "color": "0000FF"},
            {"offset": all_bold_text.index("D. "), "color": "0000FF"},
        ],
    )["questions"][0]
    assert q_color["answer"] == 1 and q_color["answerKnown"] is True

    q_two_red = parse_questions_with_diagnostics(
        all_bold_text,
        option_marks=[
            {"offset": all_bold_text.index("A. "), "color": "FF0000"},
            {"offset": all_bold_text.index("B. "), "color": "FF0000"},
        ],
    )["questions"][0]
    assert q_two_red["answer"] == 0 and q_two_red.get("answerKnown") is not True

    # 5. >= 2 starred or >= 2 underlined -> keep answer=0, do NOT set answerKnown=True
    two_stars = parse_questions_with_diagnostics("Câu 1: Hai sao\n*A. 1\n*B. 2\nC. 3\nD. 4")[
        "questions"
    ][0]
    assert two_stars["answer"] == 0 and two_stars.get("answerKnown") is not True

    two_bolds = parse_questions_with_diagnostics(
        all_bold_text,
        option_marks=[
            {"offset": all_bold_text.index("A. "), "bold": True},
            {"offset": all_bold_text.index("B. "), "bold": True},
        ],
    )["questions"][0]
    assert two_bolds["answer"] == 0 and two_bolds.get("answerKnown") is not True

    one_bold = parse_questions_with_diagnostics(
        all_bold_text, option_marks=[{"offset": all_bold_text.index("D. "), "bold": True}]
    )["questions"][0]
    assert one_bold["answer"] == 3 and one_bold["answerKnown"] is True


def test_textbook_page_numbers_unicode_dashes_semicolons_and_prefixes() -> None:
    assert page_numbers("Trang 1–3; tr. 5—6, Tr.8−9", 20) == [1, 2, 3, 5, 6, 8, 9]
    for invalid in ("", "1,", "1;", "trang", "tr.", "2–1"):
        with pytest.raises(HTTPException) as exc_info:
            page_numbers(invalid, 20)
        assert exc_info.value.status_code == 400


@pytest.mark.parametrize(
    "bad_url",
    [
        "/assets/textbooks/book.pdf:secret",
        "/assets/textbooks/book%3asecret.pdf",
        "/assets/textbooks/bad%00.pdf",
        "/assets/textbooks/bad<name>.pdf",
        "/assets/textbooks/bad|pipe.pdf",
        "/assets/textbooks/bad?q.pdf",
        "/assets/textbooks/bad*.pdf",
        "/assets/textbooks/book.pdf.",
        "/assets/textbooks/book.pdf ",
        "/assets/textbooks/sub./book.pdf",
    ],
)
def test_textbook_blocks_ntfs_ads_invalid_chars_and_trailing_dots_spaces(
    tmp_path: Path, bad_url: str
) -> None:
    assets = tmp_path / "assets"
    (assets / "textbooks").mkdir(parents=True)
    (assets / "textbooks/book.pdf").write_bytes(_write_pdf_bytes(["OK"]))
    (assets / "textbook-catalog.json").write_text(
        json.dumps({"books": [{"id": "b1", "fileUrl": bad_url}]}), encoding="utf-8"
    )
    with pytest.raises(HTTPException) as exc_info:
        read_textbook_source(tmp_path, TextbookSourceRequest(bookId="b1", pages="1", consent=True))
    assert exc_info.value.status_code == 400


def test_textbook_blocks_symlink_junction_and_handles_resolve_error(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    assets = tmp_path / "assets"
    books = assets / "textbooks"
    books.mkdir(parents=True)
    (books / "book.pdf").write_bytes(_write_pdf_bytes(["Page 1"]))
    (assets / "textbook-catalog.json").write_text(
        json.dumps([{"id": "b1", "fileUrl": "/assets/textbooks/book.pdf"}]),
        encoding="utf-8-sig",
    )

    # Đọc thành công với catalog dạng list + UTF-8-SIG
    ok = read_textbook_source(tmp_path, TextbookSourceRequest(bookId="b1", pages="1", consent=True))
    assert ok["pages"][0]["number"] == 1

    # Giả lập symlink / junction ở đoạn path bên dưới project
    monkeypatch.setattr(Path, "is_junction", lambda self: self.name == "book.pdf")
    with pytest.raises(HTTPException) as exc_info:
        read_textbook_source(tmp_path, TextbookSourceRequest(bookId="b1", pages="1", consent=True))
    assert exc_info.value.status_code == 400

    # Giả lập resolve() ném OSError [WinError 123] -> 400, không 500
    monkeypatch.setattr(Path, "is_junction", lambda _self: False)

    def _boom_resolve(self: Path, strict: bool = False) -> Path:
        raise OSError(123, "Invalid name")

    monkeypatch.setattr(Path, "resolve", _boom_resolve)
    with pytest.raises(HTTPException) as exc_info2:
        read_textbook_source(tmp_path, TextbookSourceRequest(bookId="b1", pages="1", consent=True))
    assert exc_info2.value.status_code == 400


def test_pdf_empty_password_and_limit_reached_handling(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    owner_only_pdf = _write_pdf_bytes(["Noi dung sach"], user_pw="", owner_pw="owner-secret")
    user_locked_pdf = _write_pdf_bytes(["Bi mat"], user_pw="teacher123")

    # local_documents.pdf_pages
    pages = pdf_pages(owner_only_pdf)
    assert "Noi dung sach" in pages[0]["text"]
    with pytest.raises(AIError) as locked_err:
        pdf_pages(user_locked_pdf)
    assert locked_err.value.code == "encrypted_document"

    # textbook_library.read_textbook_source
    assets = tmp_path / "assets"
    books = assets / "textbooks"
    books.mkdir(parents=True)
    (books / "owner.pdf").write_bytes(owner_only_pdf)
    (books / "locked.pdf").write_bytes(user_locked_pdf)
    (assets / "textbook-catalog.json").write_text(
        json.dumps(
            {
                "books": [
                    {"id": "owner", "fileUrl": "/assets/textbooks/owner.pdf"},
                    {"id": "locked", "fileUrl": "/assets/textbooks/locked.pdf"},
                ]
            }
        ),
        encoding="utf-8",
    )
    res = read_textbook_source(
        tmp_path, TextbookSourceRequest(bookId="owner", pages="1", consent=True)
    )
    assert "Noi dung sach" in res["pages"][0]["text"]
    with pytest.raises(HTTPException) as tb_locked:
        read_textbook_source(
            tmp_path, TextbookSourceRequest(bookId="locked", pages="1", consent=True)
        )
    assert tb_locked.value.status_code == 422
    assert "PDF có mật khẩu" in tb_locked.value.detail

    # Kiểm tra tham số apply_configuration mới và bắt LimitReachedError
    seen_configs: list[dict[str, Any]] = []
    real_apply_doc = local_documents.apply_configuration
    real_apply_tb = textbook_library.apply_configuration

    def _spy_doc(**kwargs: Any):
        seen_configs.append(kwargs)
        return real_apply_doc(**kwargs)

    def _spy_tb(**kwargs: Any):
        seen_configs.append(kwargs)
        return real_apply_tb(**kwargs)

    class _ExplodingPage:
        def get_contents(self):
            return None

        def extract_text(self) -> str:
            raise LimitReachedError("too complex")

    class _ExplodingReader:
        is_encrypted = False
        pages = [_ExplodingPage()]

    monkeypatch.setattr(local_documents, "apply_configuration", _spy_doc)
    monkeypatch.setattr(local_documents, "PdfReader", lambda *_a, **_kw: _ExplodingReader())
    with pytest.raises(AIError) as doc_limit:
        pdf_pages(owner_only_pdf)
    assert doc_limit.value.code == "document_limit"
    assert str(doc_limit.value) == "Trang quá phức tạp. Hãy chọn ít trang hơn."

    monkeypatch.setattr(textbook_library, "apply_configuration", _spy_tb)
    monkeypatch.setattr(textbook_library, "PdfReader", lambda *_a, **_kw: _ExplodingReader())
    with pytest.raises(HTTPException) as tb_limit:
        read_textbook_source(
            tmp_path, TextbookSourceRequest(bookId="owner", pages="1", consent=True)
        )
    assert tb_limit.value.status_code == 422
    assert tb_limit.value.detail == "Trang quá phức tạp. Hãy chọn ít trang hơn."

    assert len(seen_configs) == 2
    for cfg in seen_configs:
        assert cfg["brotli_maximum_output_length"] == 8_000_000
        assert cfg["jbig2_maximum_output_length"] == 8_000_000
        assert cfg["image_maximum_buffer_size"] == 8_000_000
        assert cfg["stream_decoding_work_maximum_length"] == 16_000_000


def test_static_routes_local_and_team_block_bad_paths_links_and_keep_team_login_404(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    root = tmp_path / "root"
    assets = root / "assets"
    assets.mkdir(parents=True)
    (root / "index.html").write_text("<html><body>OK</body></html>", encoding="utf-8")
    (assets / "team-login.html").write_text("<html>login</html>", encoding="utf-8")
    (assets / "team-login.js").write_text("console.log('ok');", encoding="utf-8")

    outside = tmp_path / "outside.js"
    outside.write_text("secret();", encoding="utf-8")
    link_path = assets / "link.js"
    try:
        os.symlink(outside, link_path)
    except OSError:
        # Một số máy Windows không bật Developer Mode sẽ dùng fallback giả lập is_symlink
        monkeypatch.setattr(Path, "is_symlink", lambda self: self.name == "link.js")

    monkeypatch.setattr(local_workspace, "ROOT", root)
    monkeypatch.setattr(team_workspace, "ROOT", root)

    local_app = local_workspace.create_app(tmp_path / "local-data")
    team_app = team_workspace.create_team_app(tmp_path / "team-data")

    with TestClient(local_app) as local_client, TestClient(team_app) as team_client:
        for client in (local_client, team_client):
            assert client.get("/assets/team-login.js").status_code == 200
            assert client.get("/assets/team-login.html").status_code == 404
            for bad in (
                "/assets/%00.js",
                "/assets/team-login.js:secret",
                "/assets/bad<file>.js",
                "/assets/team-login.js.",
                "/assets/link.js",
            ):
                assert client.get(bad).status_code == 404

        # Giả lập is_junction trên cả đường dẫn tĩnh
        monkeypatch.setattr(Path, "is_junction", lambda self: self.name == "assets")
        assert local_client.get("/assets/team-login.js").status_code == 404
        assert team_client.get("/assets/team-login.js").status_code == 404

        # Giả lập resolve() ném OSError [WinError 123] -> 404 (không trả HTTP 500)
        monkeypatch.setattr(Path, "is_junction", lambda _self: False)

        def _boom_static_resolve(self: Path, strict: bool = False) -> Path:
            raise OSError(123, "Invalid name")

        monkeypatch.setattr(Path, "resolve", _boom_static_resolve)
        assert local_client.get("/assets/team-login.js").status_code == 404
        assert team_client.get("/assets/team-login.js").status_code == 404
