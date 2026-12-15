"""Xuất đề thi ra định dạng Moodle XML (<quiz>) chuẩn dành riêng cho giáo viên.

Hỗ trợ đầy đủ 4 dạng câu hỏi THPT/THCS:
- `mcq` -> `multichoice` (một đáp án đúng `fraction="100"`, các phương án nhiễu `fraction="0"`)
- `truefalse` -> ghép cặp nếu chia đều điểm, chọn tổ hợp bốn ý nếu chấm theo bậc
- `short` -> `shortanswer` (tách biến thể `;` / `|`, hỗ trợ dấu thập phân `,` và `.`)
- `essay` -> `essay` (kèm `<graderinfo>` chứa bảng barem chấm và lời giải tham khảo)

Khóa cứng kênh học sinh (`teacher=False` hoặc `audience != "teacher"` trả `403 teacher_only`)
để tuyệt đối không rò khóa chấm điểm.
"""

from __future__ import annotations

import html
import math
import re
import unicodedata
from itertools import product
from typing import Any

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, ConfigDict, ValidationError

from mach_backend.ai_contract import AIError, normalize_question_type, strip_option_label_prefix
from mach_backend.ai_questions import short_answer_options
from mach_backend.exam_analytics import exam_choice_groups
from mach_backend.rich_patch import project
from mach_backend.word_export import (
    MATH,
    _strip_empty_text_nodes,
    build_passages_catalog,
    format_points_vi,
    math_tokens,
    node_attrs,
    normalize_text_mark_attrs,
    resolve_linked_data_labels,
    resolve_question_passage,
    uses_table,
)

_LATEX_MATH_RE = MATH
_XML_ILLEGAL_CTRL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_NUMERIC_COMMA_RE = re.compile(r"^[+-]?\d+,\d+$")
_NUMERIC_DOT_RE = re.compile(r"^[+-]?\d+\.\d+$")
_SHORT_NUMERIC_INNER_RE = re.compile(r"^(?:[+-]?\d+(?:[.,]\d+)?%?|[+-]?\d+\s*/\s*[+-]?\d+)$")
_MD_PIPE_ROW_RE = re.compile(r"^\s*\|(?:[^|\n]*\|)+\s*$")
_MD_PIPE_SEP_CELL_RE = re.compile(r"^:?-{2,}:?$")
_SAFE_DATA_IMAGE_RE = re.compile(
    r"^data:image/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$",
    re.I,
)
_AST_BLOCK_MARKUP_TYPES = frozenset(
    {"table", "bulletList", "orderedList", "blockquote", "heading", "codeBlock", "image"}
)
_INLINE_MARK_TAGS: dict[str, str] = {
    "bold": "strong",
    "italic": "em",
    "underline": "u",
    "strike": "s",
    "subscript": "sub",
    "sub": "sub",
    "superscript": "sup",
    "sup": "sup",
    "code": "code",
}
_LEVEL_TAGS_VI: dict[str, str] = {
    "0": "Nhận biết",
    "1": "Thông hiểu",
    "2": "Vận dụng",
    "3": "Vận dụng cao",
}
_LEADING_Q_NUM_RE = re.compile(
    r"^(?:Câu|Bài)\s+\d+(?:\s*\([^()\n]* · [^()\n]*\))?\s*[:.]\s+",
    re.IGNORECASE,
)


class MoodleExportRequest(BaseModel):
    """Dữ liệu đầu vào cho tuyến `POST /api/export/moodle`."""

    model_config = ConfigDict(extra="ignore")

    exam: dict[str, Any] | None = None
    examId: str | None = None
    teacher: bool = True
    audience: str = "teacher"
    format: str = "xml"
    category: str | None = None
    classLabel: str | None = None
    class_label: str | None = None


def _strip_illegal_xml_chars(text: Any) -> str:
    return unicodedata.normalize("NFC", _XML_ILLEGAL_CTRL_RE.sub("", str(text or "")))


def _xml_escape(text: Any) -> str:
    cleaned = _strip_illegal_xml_chars(text)
    return html.escape(cleaned, quote=True)


def _cdata(html_fragment: str) -> str:
    cleaned = _strip_illegal_xml_chars(html_fragment)
    safe = cleaned.replace("]]>", "]]]]><![CDATA[>")
    return f"<![CDATA[{safe}]]>"


def _ascii_slug(value: Any, *, max_len: int = 32) -> str:
    raw = str(value or "").strip()
    if not raw:
        return ""
    nfd = unicodedata.normalize("NFD", raw)
    no_marks = "".join(ch for ch in nfd if unicodedata.category(ch) != "Mn")
    ascii_text = no_marks.replace("đ", "d").replace("Đ", "D")
    cleaned = re.sub(r"[^A-Za-z0-9]+", "_", ascii_text).strip("_")
    return cleaned[:max_len].strip("_")


def build_moodle_filename(
    exam: dict[str, Any] | None,
    *,
    class_label: str = "",
) -> str:
    """Tạo tên tệp `.xml` ASCII an toàn cho header `Content-Disposition`."""
    if not isinstance(exam, dict):
        return "De_thi_Moodle_GV.xml"
    subj = _ascii_slug(exam.get("subject"), max_len=24)
    grade = _ascii_slug(exam.get("grade"), max_len=12)
    title_slug = _ascii_slug(exam.get("title"), max_len=24)
    subj_grade = "_".join(part for part in (subj, grade) if part) or title_slug or "De_thi"
    class_slug = _ascii_slug(class_label, max_len=20)
    rev = exam.get("revision")
    rev_part = f"v{rev}" if type(rev) is int and rev >= 1 else ""
    parts = ["Moodle", subj_grade]
    if class_slug:
        parts.append(class_slug)
    if rev_part:
        parts.append(rev_part)
    parts.append("GV")
    return "_".join(parts) + ".xml"


def _escape_math_body(expr: str) -> str:
    """Thoát `&`, `<`, `>` trong biểu thức LaTeX để an toàn trong HTML/MathJax."""
    return html.escape(_strip_illegal_xml_chars(expr).strip(), quote=False)


def _format_plain_with_math_inline(text: Any) -> str:
    """Chuyển văn bản + công thức sang HTML MathJax chuẩn Moodle (`\\(...\\)` và `$$...$$`)."""
    raw = _strip_illegal_xml_chars(text).replace("\r\n", "\n").replace("\r", "\n")
    if not raw:
        return ""
    parts: list[str] = []
    for is_math, is_display, val in math_tokens(raw):
        if not is_math:
            chunk = html.escape(val, quote=False)
            parts.append(chunk.replace("\n", "<br/>"))
        elif is_display:
            parts.append(f"$${_escape_math_body(val)}$$")
        else:
            parts.append(rf"\({_escape_math_body(val)}\)")
    return "".join(parts)


def _split_pipe_row(line: str) -> list[str]:
    stripped = line.strip()
    if stripped.startswith("|"):
        stripped = stripped[1:]
    if stripped.endswith("|"):
        stripped = stripped[:-1]
    return [cell.strip() for cell in stripped.split("|")]


def _render_pipe_table_lines(lines: list[str], restore_fn: Any = None) -> str:
    parsed = [_split_pipe_row(line) for line in lines]
    if not parsed:
        return ""
    if restore_fn is not None:
        parsed = [[restore_fn(cell) for cell in row] for row in parsed]
    if (
        len(parsed) >= 2
        and parsed[1]
        and all(_MD_PIPE_SEP_CELL_RE.fullmatch(cell) for cell in parsed[1])
    ):
        headers = parsed[0]
        rows = [
            row
            for row in parsed[2:]
            if not (row and all(_MD_PIPE_SEP_CELL_RE.fullmatch(cell) for cell in row))
        ]
    else:
        headers = []
        rows = parsed
    return _render_table_html({"headers": headers, "rows": rows})


def _text_to_moodle_html(text: Any) -> str:
    """Chuyển chuỗi nhiều đoạn (và bảng Markdown pipe >= 2 dòng) sang HTML chuẩn Moodle."""
    raw = _strip_illegal_xml_chars(text).replace("\r\n", "\n").replace("\r", "\n").strip()
    if not raw:
        return ""
    math_spans: list[str] = []

    def _protect_math(match: re.Match[str]) -> str:
        token = f"\x00M{len(math_spans)}\x00"
        math_spans.append(match.group(0))
        return token

    def _restore_math(chunk: str) -> str:
        return re.sub(r"\x00M(\d+)\x00", lambda m: math_spans[int(m.group(1))], chunk)

    protected = _LATEX_MATH_RE.sub(_protect_math, raw)
    paragraphs = [p.strip() for p in re.split(r"\n{2,}", protected) if p.strip()]
    if not paragraphs:
        return ""
    html_parts: list[str] = []
    for para in paragraphs:
        lines = para.split("\n")
        text_buf: list[str] = []
        idx = 0
        while idx < len(lines):
            if _MD_PIPE_ROW_RE.match(lines[idx]):
                run_end = idx
                while run_end < len(lines) and _MD_PIPE_ROW_RE.match(lines[run_end]):
                    run_end += 1
                if run_end - idx >= 2:
                    if text_buf:
                        restored = _restore_math("\n".join(text_buf))
                        html_parts.append(f"<p>{_format_plain_with_math_inline(restored)}</p>")
                        text_buf.clear()
                    tbl_html = _render_pipe_table_lines(lines[idx:run_end], _restore_math)
                    if tbl_html:
                        html_parts.append(tbl_html)
                    idx = run_end
                    continue
            text_buf.append(lines[idx])
            idx += 1
        if text_buf:
            restored = _restore_math("\n".join(text_buf))
            html_parts.append(f"<p>{_format_plain_with_math_inline(restored)}</p>")
    return "".join(html_parts)


def _pick_doc(obj: dict[str, Any], *doc_fields: str) -> dict[str, Any] | None:
    for field in doc_fields:
        candidate = obj.get(field)
        if isinstance(candidate, dict) and candidate:
            return candidate
    return None


def _question_text(question: dict[str, Any], field: str, *doc_fields: str) -> str:
    raw = str(question.get(field) or "").strip()
    if raw:
        return raw
    doc = _pick_doc(question, *doc_fields)
    if doc is not None:
        try:
            projected = str(project(_strip_empty_text_nodes(doc), []) or "").strip()
            if projected:
                return projected
        except Exception:
            pass
    return ""


def _parse_points(value: Any, default: float = 1.0) -> float:
    if isinstance(value, bool):
        return default
    if isinstance(value, (int, float)):
        pts = float(value)
        return pts if math.isfinite(pts) and pts > 0 else default
    if isinstance(value, str):
        cleaned = value.strip().replace(",", ".")
        try:
            pts = float(cleaned)
            return pts if math.isfinite(pts) and pts > 0 else default
        except ValueError:
            return default
    return default


def _resolve_obj_points(obj: dict[str, Any], default: float) -> float:
    pts = _parse_points(obj.get("points"), default=-1.0)
    if pts > 0:
        return pts
    raw_q4 = obj.get("pointsQ4")
    if (
        isinstance(raw_q4, (int, float))
        and not isinstance(raw_q4, bool)
        and math.isfinite(float(raw_q4))
        and raw_q4 > 0
    ):
        return float(raw_q4) * 0.25
    return default


def _format_grade(value: float) -> str:
    text = f"{value:.4f}".rstrip("0").rstrip(".")
    return text or "1"


def _normalize_qtype(raw_type: Any) -> str:
    norm = normalize_question_type(raw_type)
    if norm in {"mcq", "truefalse", "short", "essay"}:
        return norm
    raise AIError(
        "unsupported_question_type",
        f"Dạng câu hỏi '{norm}' chưa được hỗ trợ khi xuất Moodle XML.",
        http_status=422,
    )


def _render_table_cell_html(cell: Any) -> str:
    if isinstance(cell, dict):
        if cell.get("data") or cell.get("src"):
            return _render_ast_image(
                {
                    "type": "image",
                    "attrs": {
                        "src": cell.get("data") or cell.get("src"),
                        "alt": cell.get("alt") or cell.get("caption") or "",
                    },
                }
            )
        if cell.get("type") == "doc":
            cleaned_doc = _strip_empty_text_nodes(cell)
            children = cleaned_doc.get("content") if isinstance(cleaned_doc, dict) else None
            if isinstance(children, list) and children:
                rendered = _render_ast_children_or_unwrapped_p(children, 0)
                if rendered:
                    return rendered
        cell_text = str(cell.get("text") or cell.get("alt") or "").strip()
        return _format_plain_with_math_inline(cell_text)
    return _format_plain_with_math_inline(cell if cell is not None else "")


def _render_table_html(table: dict[str, Any]) -> str:
    headers = table.get("headers") if isinstance(table.get("headers"), list) else []
    rows = table.get("rows") if isinstance(table.get("rows"), list) else []
    if not headers and not rows:
        return ""
    caption = str(table.get("caption") or table.get("title") or "").strip()
    parts: list[str] = ['<table border="1" cellpadding="4" cellspacing="0">']
    if caption:
        parts.append(
            f"<caption><strong>{_format_plain_with_math_inline(caption)}</strong></caption>"
        )
    if headers:
        th_cells = "".join(f"<th>{_format_plain_with_math_inline(h)}</th>" for h in headers)
        parts.append(f"<thead><tr>{th_cells}</tr></thead>")
    if rows:
        body_rows: list[str] = []
        for row in rows:
            if not isinstance(row, list):
                continue
            tds = [f"<td>{_render_table_cell_html(cell)}</td>" for cell in row]
            if tds:
                body_rows.append(f"<tr>{''.join(tds)}</tr>")
        if body_rows:
            parts.append(f"<tbody>{''.join(body_rows)}</tbody>")
    parts.append("</table>")
    return "".join(parts)


def _render_linked_data_html(exam: dict[str, Any]) -> str:
    data = exam.get("data")
    if not isinstance(data, list) or not data:
        return ""
    table_label, _, _ = resolve_linked_data_labels(exam)
    headers = [str(item.get("label") or "") for item in data if isinstance(item, dict)]
    values = [
        str(item.get("value") if item.get("value") is not None else "")
        for item in data
        if isinstance(item, dict)
    ]
    if not headers:
        return ""
    return _render_table_html(
        {
            "caption": table_label,
            "headers": headers,
            "rows": [values],
        }
    )


def _norm_ws(text: str) -> str:
    return unicodedata.normalize("NFC", " ".join(str(text or "").split()))


def _doc_has_block_markup(node: Any, depth: int = 0) -> bool:
    if not isinstance(node, dict) or depth > 64:
        return False
    if node.get("type") in _AST_BLOCK_MARKUP_TYPES:
        return True
    children = node.get("content")
    if not isinstance(children, list):
        return False
    return any(_doc_has_block_markup(child, depth + 1) for child in children)


def _apply_moodle_inline_marks(html_text: str, marks: Any) -> str:
    if not isinstance(marks, list):
        return html_text
    out = html_text
    for mark in marks:
        if not isinstance(mark, dict):
            continue
        m_type = mark.get("type")
        if m_type in _INLINE_MARK_TAGS:
            tag = _INLINE_MARK_TAGS[str(m_type)]
            out = f"<{tag}>{out}</{tag}>"
            continue
        norm = normalize_text_mark_attrs(mark)
        if m_type in {"textStyle", "highlight"}:
            styles: list[str] = []
            if norm["color"]:
                styles.append(
                    ("background-color:" if m_type == "highlight" else "color:") + norm["color"]
                )
            if norm["fontFamily"]:
                styles.append("font-family:" + norm["fontFamily"])
            if norm["fontSize"]:
                styles.append("font-size:" + norm["fontSize"])
            if styles:
                out = f'<span style="{html.escape(";".join(styles), quote=True)}">{out}</span>'
        elif m_type == "link":
            href = norm["href"]
            if re.match(r"^https?://", href, re.I):
                out = f'<a href="{html.escape(href, quote=True)}">{out}</a>'
    return out


def _render_ast_image(node: dict[str, Any]) -> str:
    attrs = node_attrs(node)
    src = _strip_illegal_xml_chars(attrs.get("src") or attrs.get("data") or "").strip()
    if not _SAFE_DATA_IMAGE_RE.fullmatch(src):
        raise AIError(
            "invalid_image",
            "Hình trong câu hỏi dùng URI chưa hợp lệ hoặc không an toàn khi xuất Moodle XML.",
            http_status=422,
        )
    alt_raw = _strip_illegal_xml_chars(attrs.get("alt") or attrs.get("caption") or "").strip()
    alt = html.escape(alt_raw, quote=True)
    return f'<img src="{html.escape(src, quote=True)}" alt="{alt}"/>'


def _render_ast_inline(node: Any, depth: int = 0) -> str:
    if not isinstance(node, dict) or depth > 64:
        return ""
    kind = node.get("type")
    if kind == "hardBreak":
        return "<br/>"
    if kind == "mathInline":
        attrs = node_attrs(node)
        latex = _strip_illegal_xml_chars(attrs.get("latex") or "").strip()
        if not latex:
            return ""
        expr = _escape_math_body(latex)
        return f"$${expr}$$" if attrs.get("display") else rf"\({expr}\)"
    if kind == "text":
        raw_text = node.get("text")
        formatted = _format_plain_with_math_inline(raw_text if raw_text is not None else "")
        return _apply_moodle_inline_marks(formatted, node.get("marks"))
    if kind == "image":
        return _render_ast_image(node)
    return ""


def _render_ast_children_or_unwrapped_p(children: list[Any], depth: int) -> str:
    if (
        len(children) == 1
        and isinstance(children[0], dict)
        and children[0].get("type") == "paragraph"
    ):
        p_children = children[0].get("content") or []
        if isinstance(p_children, list):
            return "".join(_render_ast_inline(c, depth + 1) for c in p_children)
    return "".join(_render_ast_block(c, depth + 1) for c in children)


def _render_ast_block(node: Any, depth: int = 0) -> str:
    if not isinstance(node, dict) or depth > 64:
        return ""
    kind = node.get("type")
    raw_children = node.get("content")
    children = raw_children if isinstance(raw_children, list) else []
    if kind == "doc":
        return "".join(_render_ast_block(c, depth + 1) for c in children)
    if kind == "paragraph":
        inner = "".join(_render_ast_inline(c, depth + 1) for c in children)
        return f"<p>{inner}</p>" if inner else ""
    if kind == "heading":
        raw_level = node_attrs(node).get("level")
        level = min(6, max(1, raw_level)) if type(raw_level) is int else 2
        inner = "".join(_render_ast_inline(c, depth + 1) for c in children)
        return f"<h{level}>{inner}</h{level}>" if inner else ""
    if kind == "blockquote":
        inner = "".join(_render_ast_block(c, depth + 1) for c in children)
        return f"<blockquote>{inner}</blockquote>" if inner else ""
    if kind == "bulletList":
        inner = "".join(_render_ast_block(c, depth + 1) for c in children)
        return f"<ul>{inner}</ul>" if inner else ""
    if kind == "orderedList":
        raw_start = node_attrs(node).get("start")
        start = raw_start if type(raw_start) is int and 1 <= raw_start <= 10000 else 1
        inner = "".join(_render_ast_block(c, depth + 1) for c in children)
        if not inner:
            return ""
        start_attr = f' start="{start}"' if start != 1 else ""
        return f"<ol{start_attr}>{inner}</ol>"
    if kind == "listItem":
        inner = _render_ast_children_or_unwrapped_p(children, depth)
        return f"<li>{inner}</li>" if inner else ""
    if kind == "codeBlock":
        code_parts: list[str] = []
        for c in children:
            if isinstance(c, dict) and c.get("type") == "hardBreak":
                code_parts.append("<br/>")
            elif isinstance(c, dict):
                code_parts.append(
                    html.escape(_strip_illegal_xml_chars(c.get("text") or ""), quote=False)
                )
        return f"<pre><code>{''.join(code_parts)}</code></pre>"
    if kind == "horizontalRule":
        return "<hr/>"
    if kind == "image":
        return _render_ast_image(node)
    if kind == "table":
        rows_html = "".join(_render_ast_block(c, depth + 1) for c in children)
        return (
            f'<table border="1" cellpadding="4" cellspacing="0"><tbody>{rows_html}</tbody></table>'
            if rows_html
            else ""
        )
    if kind == "tableRow":
        cells_html = "".join(_render_ast_block(c, depth + 1) for c in children)
        return f"<tr>{cells_html}</tr>" if cells_html else ""
    if kind in {"tableHeader", "tableCell"}:
        tag = "th" if kind == "tableHeader" else "td"
        attrs = node_attrs(node)
        span_attrs = ""
        for key in ("colspan", "rowspan"):
            val = attrs.get(key)
            if type(val) is int and val > 1:
                span_attrs += f' {key}="{val}"'
        inner = _render_ast_children_or_unwrapped_p(children, depth)
        return f"<{tag}{span_attrs}>{inner}</{tag}>"
    return _render_ast_inline(node, depth)


def _should_use_rich_doc(plain_text: str, doc: dict[str, Any]) -> bool:
    if not isinstance(doc, dict) or not doc:
        return False
    if not plain_text.strip() or _doc_has_block_markup(doc):
        return True
    try:
        projected = str(project(_strip_empty_text_nodes(doc), []) or "")
        return _norm_ws(projected) == _norm_ws(plain_text)
    except Exception:
        return False


def _render_field_or_doc_html(plain_text: str, doc: dict[str, Any] | None) -> str:
    if doc is not None and _should_use_rich_doc(plain_text, doc):
        rich_html = _render_ast_block(doc)
        if rich_html:
            return rich_html
    return _text_to_moodle_html(plain_text)


def _render_moodle_field_html(obj: dict[str, Any], text_field: str, *doc_fields: str) -> str:
    plain_text = str(obj.get(text_field) or "").strip()
    doc = _pick_doc(obj, *doc_fields)
    return _render_field_or_doc_html(plain_text, doc)


def _render_question_context_html(
    exam: dict[str, Any],
    question: dict[str, Any],
    passages_catalog: dict[str, dict[str, Any]],
) -> str:
    blocks: list[str] = []
    passage = resolve_question_passage(question, passages_catalog, set())
    if isinstance(passage, dict):
        p_title = str(passage.get("title") or passage.get("passageTitle") or "").strip()
        p_lead = str(passage.get("lead") or passage.get("passageLead") or "").strip()
        p_text = str(passage.get("text") or passage.get("passageText") or "").strip()
        if not p_text and p_lead:
            p_text = p_lead
            p_lead = ""
        p_doc = _pick_doc(passage, "richDoc", "passageRichDoc")
        p_body_html = _render_field_or_doc_html(p_text, p_doc)
        if p_title or p_lead or p_body_html:
            inner = ""
            if p_title:
                inner += f"<p><strong>{_format_plain_with_math_inline(p_title)}</strong></p>"
            if p_lead and p_lead != p_title and p_lead != p_text:
                inner += f"<p><em>{_format_plain_with_math_inline(p_lead)}</em></p>"
            inner += p_body_html
            blocks.append(f"<blockquote>{inner}</blockquote>")
    if uses_table(question):
        linked_html = _render_linked_data_html(exam)
        if linked_html:
            blocks.append(linked_html)
    return "".join(blocks)


def _render_question_extras_html(question: dict[str, Any]) -> str:
    """Dựng khối công thức, bảng và ảnh minh họa đính kèm trên từng câu hỏi."""
    parts: list[str] = []
    for formula in question.get("formulas") or []:
        raw_latex = formula.get("latex") if isinstance(formula, dict) else formula
        latex = _strip_illegal_xml_chars(raw_latex or "").strip()
        if latex:
            parts.append(f"<p>$${_escape_math_body(latex)}$$</p>")
    raw_tables = question.get("tables")
    tables_list: list[Any] = raw_tables if isinstance(raw_tables, list) else []
    rendered_table = False
    for tbl in tables_list:
        if isinstance(tbl, dict):
            tbl_html = _render_table_html(tbl)
            if tbl_html:
                parts.append(tbl_html)
                rendered_table = True
    if not rendered_table and isinstance(question.get("table"), dict):
        tbl_html = _render_table_html(question["table"])
        if tbl_html:
            parts.append(tbl_html)
    for image in question.get("images") or []:
        if not isinstance(image, dict):
            continue
        raw_src = image.get("data") or image.get("src") or ""
        if not str(raw_src).strip():
            continue
        alt_text = _strip_illegal_xml_chars(image.get("caption") or image.get("alt") or "").strip()
        img_tag = _render_ast_image({"type": "image", "attrs": {"src": raw_src, "alt": alt_text}})
        if alt_text:
            parts.append(
                f"<figure>{img_tag}<figcaption>{_format_plain_with_math_inline(alt_text)}"
                "</figcaption></figure>"
            )
        else:
            parts.append(f"<p>{img_tag}</p>")
    return "".join(parts)


def _render_general_feedback_html(question: dict[str, Any]) -> str:
    parts: list[str] = []
    explanation_html = _render_moodle_field_html(question, "explanation", "explanationDoc")
    if explanation_html:
        parts.append(explanation_html)
    steps = question.get("solutionSteps")
    if isinstance(steps, list):
        clean_steps = [str(s).strip() for s in steps if s is not None and str(s).strip()]
        if clean_steps:
            items = "".join(
                f"<li>{_format_plain_with_math_inline(step)}</li>" for step in clean_steps
            )
            parts.append(f"<p><strong>Các bước giải:</strong></p><ol>{items}</ol>")
    return "".join(parts)


def _render_tags_xml(question: dict[str, Any], *, choice_group: str = "") -> str:
    tags: list[str] = []
    topic_val = unicodedata.normalize(
        "NFC", str(question.get("topic") or question.get("chapter") or "")
    ).strip()
    if topic_val:
        tags.append(topic_val)
    raw_level = question.get("level")
    if raw_level is not None and not isinstance(raw_level, bool):
        level_key = unicodedata.normalize("NFC", str(raw_level)).strip()
        level_val = _LEVEL_TAGS_VI.get(level_key, level_key)
        if level_val and level_val not in tags:
            tags.append(level_val)
    grp_val = unicodedata.normalize("NFC", str(choice_group or "")).strip()
    if grp_val and grp_val not in tags:
        tags.append(grp_val)
    if not tags:
        return ""
    tag_nodes = "".join(f"      <tag><text>{_xml_escape(t)}</text></tag>\n" for t in tags)
    return f"    <tags>\n{tag_nodes}    </tags>\n"


def _build_question_name(idx: int, stem: str) -> str:
    cleaned = _LEADING_Q_NUM_RE.sub("", stem).strip()
    one_line = " ".join(cleaned.split())
    preview = one_line[:60] + ("..." if len(one_line) > 60 else "")
    return f"Câu {idx} - {preview}" if preview else f"Câu {idx}"


def _resolve_mcq_answer_index(question: dict[str, Any], options: list[str], idx: int) -> int:
    if question.get("answerKnown") is False:
        raise AIError(
            "missing_answer_key",
            f"Câu {idx} chưa chốt đáp án; không thể xuất Moodle XML thiếu khóa chấm.",
            http_status=422,
        )
    raw_ans = question.get("answer")
    ans_idx: int | None = None
    if type(raw_ans) is int:
        ans_idx = raw_ans
    elif isinstance(raw_ans, str):
        token = raw_ans.strip().upper()
        if len(token) == 1 and "A" <= token <= "H":
            ans_idx = ord(token) - ord("A")
        elif token.isdigit():
            ans_idx = int(token)
    if ans_idx is None or not (0 <= ans_idx < len(options)):
        raise AIError(
            "missing_answer_key",
            f"Câu {idx} (trắc nghiệm) chưa có chỉ số đáp án hợp lệ.",
            http_status=422,
        )
    return ans_idx


def _resolve_truefalse_truths(question: dict[str, Any], count: int, idx: int) -> list[bool]:
    if question.get("answerKnown") is False:
        raise AIError(
            "missing_answer_key",
            f"Câu {idx} (Đúng/Sai) chưa chốt đáp án; không thể xuất Moodle XML.",
            http_status=422,
        )
    raw = question.get("truthValues")
    if raw is None:
        raw = question.get("answer")
    if not isinstance(raw, (list, tuple)) or len(raw) < count:
        raise AIError(
            "missing_answer_key",
            f"Câu {idx} (Đúng/Sai) cần đủ {count} giá trị Đúng/Sai cho các tiểu mục.",
            http_status=422,
        )
    result: list[bool] = []
    for item in raw[:count]:
        if isinstance(item, bool):
            result.append(item)
        elif isinstance(item, str):
            low = unicodedata.normalize("NFC", item).strip().lower()
            if low in {"true", "1", "đúng", "dung", "đ", "d", "t"}:
                result.append(True)
            elif low in {"false", "0", "sai", "s", "f"}:
                result.append(False)
            else:
                raise AIError(
                    "missing_answer_key",
                    f"Câu {idx} (Đúng/Sai) có giá trị đáp án không hợp lệ: '{item}'.",
                    http_status=422,
                )
        else:
            raise AIError(
                "missing_answer_key",
                f"Câu {idx} (Đúng/Sai) có giá trị đáp án chưa xác nhận.",
                http_status=422,
            )
    return result


_SHORT_FRAC_RE = re.compile(r"^([+-]?)\s*\\(?:frac|dfrac|tfrac)\{([^{}]+)\}\{([^{}]+)\}\s*(%?)$")


def _unwrap_short_math_token(token: str) -> str:
    """Bóc bọc toán và chuẩn hóa dấu trừ Unicode / phân số / phần trăm cho đáp án ngắn."""
    cleaned = token.replace("\u2212", "-").replace("\u2013", "-").replace("\u2014", "-").strip()
    inner: str | None = None
    if cleaned.startswith("$$") and cleaned.endswith("$$") and len(cleaned) > 4:
        inner = cleaned[2:-2].strip()
    elif (
        cleaned.startswith("$")
        and cleaned.endswith("$")
        and len(cleaned) > 2
        and "$" not in cleaned[1:-1]
    ):
        inner = cleaned[1:-1].strip()
    elif cleaned.startswith(r"\(") and cleaned.endswith(r"\)") and len(cleaned) > 4:
        inner = cleaned[2:-2].strip()
    elif cleaned.startswith(r"\[") and cleaned.endswith(r"\]") and len(cleaned) > 4:
        inner = cleaned[2:-2].strip()
    candidate = inner if inner is not None else cleaned
    plain = candidate.replace("{,}", ",").replace(r"\%", "%").strip()
    if frac_match := _SHORT_FRAC_RE.fullmatch(plain):
        sign, num, den, pct = frac_match.groups()
        frac_str = f"{sign}{num.strip()}/{den.strip()}{pct}"
        if re.fullmatch(r"[+-]?[^{}\s]+/[^{}\s]+%?", frac_str):
            return frac_str
    if inner is not None:
        if re.fullmatch(
            r"(?:[+-]?\d+(?:[.,]\d+)?%?|[+-]?\d+\s*/\s*[+-]?\d+%?)",
            plain,
        ):
            return re.sub(r"\s*/\s*", "/", plain)
        return cleaned
    return plain if ("{,}" in cleaned or r"\%" in cleaned) else cleaned


def _extract_short_variants(question: dict[str, Any], idx: int) -> list[str]:
    if question.get("answerKnown") is False:
        raise AIError(
            "missing_answer_key",
            f"Câu {idx} (Trả lời ngắn) chưa chốt đáp án; không thể xuất Moodle XML.",
            http_status=422,
        )
    raw = question.get("answerText")
    from_answer_field = False
    if not isinstance(raw, str) or not raw.strip():
        raw = question.get("answer")
        from_answer_field = True
    if isinstance(raw, bool) or (isinstance(raw, float) and not math.isfinite(raw)):
        raw = None
    elif (
        from_answer_field
        and type(raw) is int
        and raw == 0
        and question.get("answerKnown") is not True
    ):
        raw = None
    raw_str = unicodedata.normalize("NFC", str(raw if raw is not None else "")).strip()
    if not raw_str:
        raise AIError(
            "missing_answer_key",
            f"Câu {idx} (Trả lời ngắn) chưa có đáp án.",
            http_status=422,
        )
    variants: list[str] = []
    for part in short_answer_options(raw_str):
        token = _unwrap_short_math_token(part)
        if not token:
            continue
        # Moodle hiểu dấu sao trần là ký tự đại diện, kể cả giữa hai thừa số.
        token = token.replace("*", r"\*")
        if token not in variants:
            variants.append(token)
        if _NUMERIC_COMMA_RE.fullmatch(token):
            dot_variant = token.replace(",", ".")
            if dot_variant not in variants:
                variants.append(dot_variant)
        elif _NUMERIC_DOT_RE.fullmatch(token):
            comma_variant = token.replace(".", ",")
            if comma_variant not in variants:
                variants.append(comma_variant)
    if not variants:
        raise AIError(
            "missing_answer_key",
            f"Câu {idx} (Trả lời ngắn) chưa có đáp án hợp lệ.",
            http_status=422,
        )
    return variants


def _render_option_html(
    opt_text: str,
    doc: Any = None,
    *,
    q_type: str = "mcq",
    inline: bool = False,
) -> str:
    clean_opt, clean_doc = strip_option_label_prefix(opt_text, doc, q_type=q_type)
    if isinstance(clean_doc, dict):
        cleaned_doc = _strip_empty_text_nodes(clean_doc)
        if _should_use_rich_doc(clean_opt, cleaned_doc):
            if inline:
                children = cleaned_doc.get("content") if isinstance(cleaned_doc, dict) else None
                if isinstance(children, list) and children:
                    rendered_inline = _render_ast_children_or_unwrapped_p(children, 0)
                    if rendered_inline:
                        return rendered_inline
            rich_html = _render_ast_block(cleaned_doc)
            if rich_html:
                return rich_html
    if inline:
        return _format_plain_with_math_inline(clean_opt)
    return _text_to_moodle_html(clean_opt) or f"<p>{_format_plain_with_math_inline(clean_opt)}</p>"


def _render_mcq_question(
    idx: int,
    question: dict[str, Any],
    context_html: str,
    stem: str,
    stem_html: str,
    points: float,
    feedback_html: str,
    tags_xml: str,
) -> str:
    raw_options = question.get("options")
    options = [str(opt) for opt in raw_options] if isinstance(raw_options, list) else []
    if len(options) < 2:
        raise AIError(
            "invalid_question",
            f"Câu {idx} (trắc nghiệm) cần ít nhất 2 phương án.",
            http_status=422,
        )
    ans_idx = _resolve_mcq_answer_index(question, options, idx)
    q_html = context_html + stem_html
    raw_docs = question.get("optionDocs")
    docs: list[Any] = raw_docs if isinstance(raw_docs, list) else []
    choices = [(opt, 100 if i == ans_idx else 0) for i, opt in enumerate(options)]
    return _single_choice_xml(
        idx,
        stem,
        q_html,
        points,
        feedback_html,
        tags_xml,
        choices,
        choice_docs=docs,
        q_type="mcq",
    )


def _single_choice_xml(
    idx: int,
    stem: str,
    q_html: str,
    points: float,
    feedback_html: str,
    tags_xml: str,
    choices: list[tuple[str, int]],
    *,
    shuffle: bool = True,
    choice_docs: list[Any] | None = None,
    q_type: str = "mcq",
) -> str:
    answer_nodes: list[str] = []
    docs = choice_docs or []
    for opt_idx, (opt_text, fraction) in enumerate(choices):
        opt_doc = docs[opt_idx] if opt_idx < len(docs) else None
        opt_html = _render_option_html(opt_text, opt_doc, q_type=q_type, inline=False)
        answer_nodes.append(
            f'    <answer fraction="{fraction}" format="html">\n'
            f"      <text>{_cdata(opt_html)}</text>\n"
            f'      <feedback format="html"><text></text></feedback>\n'
            f"    </answer>"
        )
    answers_block = "\n".join(answer_nodes)
    return (
        '  <question type="multichoice">\n'
        f"    <name><text>{_xml_escape(_build_question_name(idx, stem))}</text></name>\n"
        f'    <questiontext format="html"><text>{_cdata(q_html)}</text></questiontext>\n'
        f'    <generalfeedback format="html">'
        f"<text>{_cdata(feedback_html)}</text></generalfeedback>\n"
        f"    <defaultgrade>{_format_grade(points)}</defaultgrade>\n"
        "    <penalty>0.3333333</penalty>\n"
        "    <hidden>0</hidden>\n"
        "    <single>true</single>\n"
        f"    <shuffleanswers>{str(shuffle).lower()}</shuffleanswers>\n"
        f"    <answernumbering>{'ABCD' if shuffle else 'none'}</answernumbering>\n"
        f"{answers_block}\n"
        f"{tags_xml}"
        "  </question>"
    )


def _render_truefalse_question(
    idx: int,
    question: dict[str, Any],
    context_html: str,
    stem: str,
    stem_html: str,
    points: float,
    feedback_html: str,
    tags_xml: str,
) -> str:
    raw_options = question.get("options")
    options = [str(opt) for opt in raw_options] if isinstance(raw_options, list) else []
    if len(options) != 4:
        raise AIError(
            "invalid_question",
            f"Câu {idx} (Đúng/Sai) cần đúng 4 tiểu mục a, b, c, d để xuất Moodle.",
            http_status=422,
        )
    truths = _resolve_truefalse_truths(question, len(options), idx)
    raw_docs = question.get("optionDocs")
    docs: list[Any] = raw_docs if isinstance(raw_docs, list) else []
    q_html = context_html + stem_html
    if question.get("scoringMode") == "cv7991_graduated":
        statements = "".join(
            "<li>"
            + _render_option_html(
                option,
                docs[o_idx] if o_idx < len(docs) else None,
                q_type="truefalse",
                inline=True,
            )
            + "</li>"
            for o_idx, option in enumerate(options)
        )
        q_html += f'<ol type="a">{statements}</ol><p>Chọn kết quả theo thứ tự a, b, c, d.</p>'
        fractions = (0, 10, 25, 50, 100)
        choices = []
        for response in product((True, False), repeat=4):
            correct_count = sum(actual == key for actual, key in zip(response, truths, strict=True))
            label = " · ".join("Đúng" if value else "Sai" for value in response)
            choices.append((label, fractions[correct_count]))
        return _single_choice_xml(
            idx, stem, q_html, points, feedback_html, tags_xml, choices, shuffle=False
        )
    sub_items: list[str] = []
    for sub_idx, (opt_text, is_true) in enumerate(zip(options, truths, strict=True)):
        letter = chr(ord("a") + sub_idx)
        opt_doc = docs[sub_idx] if sub_idx < len(docs) else None
        rendered_opt = _render_option_html(opt_text, opt_doc, q_type="truefalse", inline=True)
        label = f"<strong>{letter})</strong> {rendered_opt}"
        answer = "Đúng" if is_true else "Sai"
        sub_items.append(
            f'    <subquestion format="html"><text>{_cdata(label)}</text>'
            f"<answer><text>{answer}</text></answer></subquestion>\n"
        )
    if len(set(truths)) == 1:
        # Moodle cho phép thêm phương án nhiễu bằng một dòng không có mệnh đề.
        distractor = "Sai" if truths[0] else "Đúng"
        sub_items.append(
            f'    <subquestion format="html"><text></text>'
            f"<answer><text>{distractor}</text></answer></subquestion>\n"
        )
    return (
        '  <question type="matching">\n'
        f"    <name><text>{_xml_escape(_build_question_name(idx, stem))}</text></name>\n"
        f'    <questiontext format="html"><text>{_cdata(q_html)}</text></questiontext>\n'
        f'    <generalfeedback format="html">'
        f"<text>{_cdata(feedback_html)}</text></generalfeedback>\n"
        f"    <defaultgrade>{_format_grade(points)}</defaultgrade>\n"
        "    <penalty>0.3333333</penalty>\n"
        "    <hidden>0</hidden>\n"
        "    <shuffleanswers>false</shuffleanswers>\n"
        f"{''.join(sub_items)}"
        f"{tags_xml}"
        "  </question>"
    )


def _render_short_question(
    idx: int,
    question: dict[str, Any],
    context_html: str,
    stem: str,
    stem_html: str,
    points: float,
    feedback_html: str,
    tags_xml: str,
) -> str:
    variants = _extract_short_variants(question, idx)
    q_html = context_html + stem_html
    answer_nodes = [
        (
            '    <answer fraction="100" format="moodle_auto_format">\n'
            f"      <text>{_xml_escape(variant)}</text>\n"
            '      <feedback format="html"><text></text></feedback>\n'
            "    </answer>"
        )
        for variant in variants
    ]
    return (
        '  <question type="shortanswer">\n'
        f"    <name><text>{_xml_escape(_build_question_name(idx, stem))}</text></name>\n"
        f'    <questiontext format="html"><text>{_cdata(q_html)}</text></questiontext>\n'
        f'    <generalfeedback format="html">'
        f"<text>{_cdata(feedback_html)}</text></generalfeedback>\n"
        f"    <defaultgrade>{_format_grade(points)}</defaultgrade>\n"
        "    <penalty>0.3333333</penalty>\n"
        "    <hidden>0</hidden>\n"
        "    <usecase>0</usecase>\n"
        f"{chr(10).join(answer_nodes)}\n"
        f"{tags_xml}"
        "  </question>"
    )


def _render_essay_graderinfo_html(question: dict[str, Any], points: float) -> str:
    parts: list[str] = []
    rubric = question.get("rubric")
    if isinstance(rubric, list) and rubric:
        rows: list[str] = []
        for item in rubric:
            if not isinstance(item, dict):
                continue
            step_text = str(item.get("text") or item.get("criterion") or "").strip()
            step_doc = _pick_doc(item, "richDoc")
            if step_doc is not None and _should_use_rich_doc(step_text, step_doc):
                step_html = _render_ast_block(step_doc)
                if step_html.startswith("<p>") and step_html.endswith("</p>"):
                    inner_p = step_html[3:-4]
                    if "</p>" not in inner_p:
                        step_html = inner_p
                if not step_html:
                    step_html = _format_plain_with_math_inline(step_text)
            else:
                step_html = _format_plain_with_math_inline(step_text)
            step_pts = _resolve_obj_points(item, 0.0)
            pts_label = format_points_vi(round(step_pts * 100)) if step_pts > 0 else ""
            if step_html or pts_label:
                rows.append(f"<tr><td>{step_html}</td><td>{html.escape(pts_label)}</td></tr>")
        if rows:
            parts.append(
                "<p><strong>Hướng dẫn chấm và barem điểm "
                f"({html.escape(format_points_vi(round(points * 100)))}):</strong></p>"
                '<table border="1" cellpadding="4" cellspacing="0">'
                "<thead><tr><th>Nội dung / Tiêu chí chấm</th><th>Điểm</th></tr></thead>"
                f"<tbody>{''.join(rows)}</tbody></table>"
            )
    feedback = _render_general_feedback_html(question)
    if feedback:
        parts.append(f"<p><strong>Lời giải tham khảo:</strong></p>{feedback}")
    return "".join(parts)


def _render_essay_question(
    idx: int,
    question: dict[str, Any],
    context_html: str,
    stem: str,
    stem_html: str,
    points: float,
    feedback_html: str,
    tags_xml: str,
) -> str:
    q_html = context_html + stem_html
    grader_html = _render_essay_graderinfo_html(question, points)
    return (
        '  <question type="essay">\n'
        f"    <name><text>{_xml_escape(_build_question_name(idx, stem))}</text></name>\n"
        f'    <questiontext format="html"><text>{_cdata(q_html)}</text></questiontext>\n'
        f'    <generalfeedback format="html">'
        f"<text>{_cdata(feedback_html)}</text></generalfeedback>\n"
        f"    <defaultgrade>{_format_grade(points)}</defaultgrade>\n"
        "    <penalty>0</penalty>\n"
        "    <hidden>0</hidden>\n"
        "    <responseformat>editor</responseformat>\n"
        "    <responserequired>1</responserequired>\n"
        "    <responsefieldlines>15</responsefieldlines>\n"
        "    <attachments>0</attachments>\n"
        "    <attachmentsrequired>0</attachmentsrequired>\n"
        f'    <graderinfo format="html"><text>{_cdata(grader_html)}</text></graderinfo>\n'
        '    <responsetemplate format="html"><text></text></responsetemplate>\n'
        f"{tags_xml}"
        "  </question>"
    )


def export_exam_moodle_xml(
    exam: dict[str, Any],
    *,
    teacher: bool = True,
    audience: str = "teacher",
    category: str | None = None,
) -> str:
    """Chuyển đề thi sang tài liệu Moodle XML (`<quiz>`) dành riêng cho giáo viên."""
    if not teacher or str(audience or "").strip().lower() != "teacher":
        raise AIError(
            "teacher_only",
            "Xuất Moodle XML chứa khóa chấm điểm chỉ dành cho giáo viên; bản học sinh bị từ chối.",
            http_status=403,
        )
    if not isinstance(exam, dict):
        raise AIError("invalid_exam", "Dữ liệu đề thi không hợp lệ.", http_status=422)
    questions = exam.get("questions")
    if not isinstance(questions, list) or not questions:
        raise AIError(
            "invalid_exam",
            "Đề thi cần có ít nhất 1 câu hỏi để xuất Moodle XML.",
            http_status=422,
        )

    cat_parts = [
        str(category or "").strip(),
    ]
    if not cat_parts[0]:
        raw_grade = unicodedata.normalize("NFC", str(exam.get("grade") or "")).strip()
        clean_grade = re.sub(r"^(?:lớp|khối)\s*", "", raw_grade, flags=re.IGNORECASE).strip()
        meta = " / ".join(
            part
            for part in (
                unicodedata.normalize("NFC", str(exam.get("subject") or "")).strip(),
                f"Lớp {clean_grade}" if clean_grade else "",
                unicodedata.normalize("NFC", str(exam.get("title") or "Đề thi")).strip(),
            )
            if part
        )
        cat_name = meta or "Đề thi"
    else:
        cat_name = unicodedata.normalize("NFC", cat_parts[0])

    passages_catalog = build_passages_catalog(exam)
    choice_groups = exam_choice_groups(questions, exam.get("matrix"))
    has_choice_tracks = any(str(grp or "").strip() for grp in choice_groups)
    blocks: list[str] = [
        '  <question type="category">\n'
        f"    <category><text>$course$/top/{_xml_escape(cat_name)}</text></category>\n"
        '    <info format="moodle_auto_format"><text></text></info>\n'
        "  </question>"
    ]
    current_subcat: str | None = None

    for idx, (raw_q, grp) in enumerate(zip(questions, choice_groups, strict=True), 1):
        if not isinstance(raw_q, dict):
            raise AIError(
                "invalid_question",
                f"Câu {idx} không phải đối tượng hợp lệ.",
                http_status=422,
            )
        grp_clean = unicodedata.normalize("NFC", str(grp or "")).strip()
        if has_choice_tracks:
            subcat = grp_clean or "Phần chung"
            if subcat != current_subcat:
                current_subcat = subcat
                subcat_path = f"$course$/top/{_xml_escape(cat_name)}/{_xml_escape(subcat)}"
                blocks.append(
                    '  <question type="category">\n'
                    f"    <category><text>{subcat_path}</text></category>\n"
                    '    <info format="moodle_auto_format"><text></text></info>\n'
                    "  </question>"
                )
        q_type = _normalize_qtype(raw_q.get("type"))
        stem = _question_text(raw_q, "stem", "richDoc", "stemDoc")
        stem_html = _render_moodle_field_html(raw_q, "stem", "richDoc", "stemDoc")
        if not stem and not stem_html:
            raise AIError(
                "invalid_question",
                f"Câu {idx} bị trống nội dung câu hỏi.",
                http_status=422,
            )
        stem_and_media_html = stem_html + _render_question_extras_html(raw_q)
        points = _resolve_obj_points(raw_q, 1.0)
        context_html = _render_question_context_html(exam, raw_q, passages_catalog)
        feedback_html = _render_general_feedback_html(raw_q)
        tags_xml = _render_tags_xml(
            raw_q,
            choice_group=(grp_clean or ("Phần chung" if has_choice_tracks else "")),
        )

        if q_type == "mcq":
            blocks.append(
                _render_mcq_question(
                    idx,
                    raw_q,
                    context_html,
                    stem,
                    stem_and_media_html,
                    points,
                    feedback_html,
                    tags_xml,
                )
            )
        elif q_type == "truefalse":
            blocks.append(
                _render_truefalse_question(
                    idx,
                    raw_q,
                    context_html,
                    stem,
                    stem_and_media_html,
                    points,
                    feedback_html,
                    tags_xml,
                )
            )
        elif q_type == "short":
            blocks.append(
                _render_short_question(
                    idx,
                    raw_q,
                    context_html,
                    stem,
                    stem_and_media_html,
                    points,
                    feedback_html,
                    tags_xml,
                )
            )
        else:
            blocks.append(
                _render_essay_question(
                    idx,
                    raw_q,
                    context_html,
                    stem,
                    stem_and_media_html,
                    points,
                    feedback_html,
                    tags_xml,
                )
            )

    body = "\n".join(blocks)
    return f'<?xml version="1.0" encoding="UTF-8"?>\n<quiz>\n{body}\n</quiz>\n'


def _load_exam_from_store(store: Any, exam_id: str) -> dict[str, Any] | None:
    if store is None or not exam_id:
        return None
    if hasattr(store, "read_single_exam") and callable(store.read_single_exam):
        res = store.read_single_exam(exam_id)
        if isinstance(res, dict):
            return res
    if hasattr(store, "exam") and callable(store.exam):
        res = store.exam(exam_id)
        if isinstance(res, tuple) and len(res) == 2 and isinstance(res[1], dict):
            return res[1]
        if isinstance(res, dict):
            return res
    if hasattr(store, "get") and callable(store.get):
        snap = store.get("state")
        state = snap.get("value") if isinstance(snap, dict) and "value" in snap else snap
        if isinstance(state, dict):
            exams = state.get("exams")
            if isinstance(exams, list):
                for item in exams:
                    if isinstance(item, dict) and str(item.get("id") or "") == exam_id:
                        return item
        raise AIError("exam_not_found", "Không tìm thấy đề thi theo examId.", http_status=404)
    return None


def register_moodle_export_routes(app: FastAPI, store: Any = None) -> None:
    """Đăng ký tuyến `POST /api/export/moodle` trả tệp `.xml` hoặc JSON (chỉ giáo viên)."""

    @app.post("/api/export/moodle")
    async def export_moodle_endpoint(request: Request) -> Response:
        try:
            raw_body = await request.json()
        except Exception:
            return JSONResponse(
                {"code": "invalid_request", "error": "Nội dung JSON không hợp lệ."},
                status_code=400,
                headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
            )
        if not isinstance(raw_body, dict):
            return JSONResponse(
                {"code": "invalid_request", "error": "Dữ liệu xuất Moodle phải là đối tượng JSON."},
                status_code=400,
                headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
            )

        try:
            body = MoodleExportRequest.model_validate(raw_body)
        except ValidationError as exc:
            return JSONResponse(
                {
                    "code": "invalid_request",
                    "error": "Tham số xuất Moodle XML chưa hợp lệ.",
                    "detail": exc.errors(),
                },
                status_code=422,
                headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
            )

        if not body.teacher or str(body.audience or "").strip().lower() != "teacher":
            return JSONResponse(
                {
                    "code": "teacher_only",
                    "error": (
                        "Xuất Moodle XML chứa khóa chấm điểm chỉ dành cho giáo viên; "
                        "bản học sinh bị từ chối."
                    ),
                },
                status_code=403,
                headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
            )

        fmt = str(body.format or "xml").strip().lower()
        if fmt not in {"xml", "moodle", "json"}:
            return JSONResponse(
                {
                    "code": "unsupported_export",
                    "error": "Định dạng xuất Moodle chỉ hỗ trợ 'xml' hoặc 'json'.",
                },
                status_code=422,
                headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
            )

        exam_data = body.exam if isinstance(body.exam, dict) else None
        exam_id = str(
            body.examId or (exam_data.get("id") if isinstance(exam_data, dict) else "") or ""
        ).strip()
        try:
            if exam_data is None or not isinstance(exam_data.get("questions"), list):
                if exam_id:
                    stored = _load_exam_from_store(store, exam_id)
                    if stored is not None:
                        if isinstance(exam_data, dict):
                            merged = dict(stored)
                            for k, v in exam_data.items():
                                if v is not None:
                                    merged[k] = v
                            exam_data = merged
                        else:
                            exam_data = stored

            if not isinstance(exam_data, dict) or not isinstance(exam_data.get("questions"), list):
                raise AIError(
                    "invalid_exam",
                    "Thiếu dữ liệu đề thi hợp lệ (exam hoặc examId).",
                    http_status=422,
                )

            xml_source = export_exam_moodle_xml(
                exam_data,
                teacher=body.teacher,
                audience=body.audience,
                category=body.category,
            )
            class_label = str(body.classLabel or body.class_label or "")
            filename = build_moodle_filename(exam_data, class_label=class_label)
            q_count = len(exam_data.get("questions") or [])
        except AIError as err:
            status = err.http_status or (404 if err.code == "exam_not_found" else 422)
            return JSONResponse(
                {"code": err.code, "error": str(err)},
                status_code=status,
                headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
            )

        if fmt == "json":
            return JSONResponse(
                {"filename": filename, "xml": xml_source, "questionCount": q_count},
                status_code=200,
                headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
            )

        return Response(
            content=xml_source.encode("utf-8"),
            media_type="application/xml; charset=utf-8",
            headers={
                "Content-Disposition": f'attachment; filename="{filename}"',
                "Cache-Control": "no-store",
                "X-Content-Type-Options": "nosniff",
            },
        )
