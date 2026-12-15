"""Xuất đề thi ra mã nguồn XeLaTeX/Overleaf (.tex) chuẩn tiếng Việt và an toàn vai trò."""

from __future__ import annotations

import io
import math
import re
import unicodedata
import zlib
from typing import Any

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, Response
from PIL import Image
from pydantic import BaseModel, ConfigDict, ValidationError

from mach_backend.ai_contract import AIError, strip_option_label_prefix
from mach_backend.ai_questions import resolve_independent_verdict, saved_answer_label
from mach_backend.exam_paper_format import (
    build_exam_parts_plan,
    build_teacher_answer_summary,
    effective_page_geometry,
    essay_blank_line_count,
    question_points_value,
    resolve_exam_paper_config,
    student_identity_lines,
)
from mach_backend.page_geometry import page_geometry
from mach_backend.rich_patch import project
from mach_backend.word_export import (
    build_choice_track_plan,
    build_passages_catalog,
    format_option_verdict_text,
    format_points_vi,
    header_font_sizes,
    image_bytes,
    resolve_linked_data_labels,
    resolve_question_passage,
    solution_step_fields,
    uppercase_outside_math,
    uses_table,
)

_LATEX_MATH_RE = re.compile(
    r"\$\$(.+?)\$\$"
    r"|(?<!\\)(?<!\$)\$(?!\$)(?=.*\$)(?:\\[^\n]|[^$\n\\])*?"
    r"\\begin\{(?P<menv>[A-Za-z*]+)\}(?:\\[\s\S]|[^$\\])*?\\end\{(?P=menv)\}"
    r"(?:\\[^\n]|[^$\n\\])*?\$(?!\$)"
    r"|(?<!\\)(?<!\$)\$(?!\$)((?:\\[^\n]|[^$\n\\])+?)\$(?!\$)"
    r"|\\\[(.+?)\\\]|\\\((.+?)\\\)"
    r"|\\begin\{(?P<senv>equation\*?|align\*?|gather\*?|cases|rcases|dcases|drcases"
    r"|matrix|pmatrix|bmatrix|vmatrix|Vmatrix)\}(?:\\[\s\S]|[^\\])*?\\end\{(?P=senv)\}",
    re.S,
)
_LATEX_SPECIAL_RE = re.compile(r"(\\\$|\\|\{|\}|%|&|#|_|\$|~|\^)")
_LATEX_REPLACEMENTS: dict[str, str] = {
    r"\$": r"\$",
    "\\": r"\textbackslash{}",
    "{": r"\{",
    "}": r"\}",
    "%": r"\%",
    "&": r"\&",
    "#": r"\#",
    "_": r"\_",
    "$": r"\$",
    "~": r"\textasciitilde{}",
    "^": r"\textasciicircum{}",
}
_LEADING_Q_NUM_RE = re.compile(
    r"^(?:Câu|Bài)\s+\d+(?:\s*\([^()\n]* · [^()\n]*\))?\s*[:.]\s+",
    re.IGNORECASE,
)
_STUDENT_TOP_SECRET_KEYS: tuple[str, ...] = (
    "draftWarnings",
    "isDraft",
    "markingGuidance",
    "chat",
    "history",
    "undo",
    "redo",
    "notes",
    "comments",
    "comment",
    "teacherNote",
    "reviewNotes",
    "graderNote",
    "aiNotes",
    "aiPendingPatch",
    "aiPlan",
    "aiClarification",
    "activeAIJob",
    "aiConfig",
    "apiKey",
    "secret",
    "token",
    "answerKey",
    "studio",
    "studioArtifacts",
    "draftQuiz",
)
_STUDENT_SECRET_KEYS: tuple[str, ...] = (
    "answer",
    "answerText",
    "truthValues",
    "answerKnown",
    "explanation",
    "explanationDoc",
    "solution",
    "solutionDoc",
    "solutionSteps",
    "solutionStepsDoc",
    "rubric",
    "evidence",
    "check",
    "approval",
    "independentCheck",
    "comments",
    "comment",
    "teacherNote",
    "reviewNotes",
    "graderNote",
    "draftWarnings",
    "isDraft",
    "aiNotes",
    "verification",
)


class LatexExportRequest(BaseModel):
    """Dữ liệu đầu vào cho tuyến `POST /api/export/latex`."""

    model_config = ConfigDict(extra="ignore")

    exam: dict[str, Any] | None = None
    examId: str | None = None
    teacher: bool = False
    headerConfig: dict[str, Any] | None = None
    header_config: dict[str, Any] | None = None
    officialHeader: bool | None = None
    format: str = "tex"
    classLabel: str | None = None
    class_label: str | None = None


def escape_latex_text(text: Any) -> str:
    """Escape ký tự LaTeX đặc biệt trong văn bản thuần ngoài vùng toán."""
    raw = str(text or "")
    if not raw:
        return ""
    return _LATEX_SPECIAL_RE.sub(lambda m: _LATEX_REPLACEMENTS[m.group(0)], raw)


def _render_markdown_range(
    text: str,
    start: int,
    end: int,
    math_spans: list[tuple[int, int]],
    *,
    inline_breaks: bool = False,
) -> str:
    span_by_start = {s: e for s, e in math_spans if start <= s and e <= end}
    out: list[str] = []
    i = start

    def _next_math_or_end(pos: int) -> tuple[int, int] | None:
        for ms, me in math_spans:
            if ms >= pos and me <= end:
                return ms, me
        return None

    def _find_closing_bold(from_idx: int) -> int:
        pos = from_idx
        while pos + 1 < end:
            if pos in span_by_start:
                pos = span_by_start[pos]
                continue
            if text[pos : pos + 2] == "\n\n":
                return -1
            if text[pos : pos + 2] == "**" and not text[pos - 1].isspace():
                return pos
            pos += 1
        return -1

    def _find_closing_italic(from_idx: int) -> int:
        pos = from_idx
        while pos < end:
            if pos in span_by_start:
                pos = span_by_start[pos]
                continue
            if text[pos] == "\n":
                return -1
            if (
                text[pos] == "*"
                and text[pos + 1 : pos + 2] != "*"
                and text[pos - 1] != "*"
                and not text[pos - 1].isspace()
            ):
                return pos
            pos += 1
        return -1

    plain_start = start
    while i < end:
        if i in span_by_start:
            if i > plain_start:
                out.append(_escape_plain_chunk(text[plain_start:i], inline_breaks=inline_breaks))
            me = span_by_start[i]
            out.append(text[i:me])
            i = me
            plain_start = i
            continue
        if text[i : i + 2] == "**" and i + 2 < end and not text[i + 2].isspace():
            close_idx = _find_closing_bold(i + 2)
            if close_idx > i + 2:
                if i > plain_start:
                    out.append(
                        _escape_plain_chunk(text[plain_start:i], inline_breaks=inline_breaks)
                    )
                inner = _render_markdown_range(
                    text, i + 2, close_idx, math_spans, inline_breaks=inline_breaks
                )
                out.append(f"\\textbf{{{inner}}}")
                i = close_idx + 2
                plain_start = i
                continue
        if (
            text[i] == "*"
            and (i == start or text[i - 1] != "*")
            and i + 1 < end
            and text[i + 1] != "*"
            and not text[i + 1].isspace()
        ):
            close_idx = _find_closing_italic(i + 1)
            if close_idx > i + 1:
                if i > plain_start:
                    out.append(
                        _escape_plain_chunk(text[plain_start:i], inline_breaks=inline_breaks)
                    )
                inner = _render_markdown_range(
                    text, i + 1, close_idx, math_spans, inline_breaks=inline_breaks
                )
                out.append(f"\\textit{{{inner}}}")
                i = close_idx + 1
                plain_start = i
                continue
        nxt = _next_math_or_end(i + 1)
        if text[i] == "*":
            i += 1
            continue
        next_star = text.find("*", i, nxt[0] if nxt else end)
        if next_star != -1:
            i = next_star
        elif nxt:
            i = nxt[0]
        else:
            i = end
    if plain_start < end:
        out.append(_escape_plain_chunk(text[plain_start:end], inline_breaks=inline_breaks))
    return "".join(out)


def escape_latex_preserving_math(
    text: Any, *, inline_breaks: bool = False, markdown: bool = False
) -> str:
    """Escape ký tự LaTeX ngoài các vùng toán `$...$`, `$$...$$`, `\\(...\\)`, `\\[...\\]`."""
    raw = str(text or "")
    if not raw:
        return ""
    if markdown:
        normalized = raw.replace("\r\n", "\n").replace("\r", "\n")
        math_spans = [m.span() for m in _LATEX_MATH_RE.finditer(normalized)]
        return _render_markdown_range(
            normalized, 0, len(normalized), math_spans, inline_breaks=inline_breaks
        )
    parts: list[str] = []
    at = 0
    for match in _LATEX_MATH_RE.finditer(raw):
        if match.start() > at:
            parts.append(_escape_plain_chunk(raw[at : match.start()], inline_breaks=inline_breaks))
        parts.append(match.group(0))
        at = match.end()
    if at < len(raw):
        parts.append(_escape_plain_chunk(raw[at:], inline_breaks=inline_breaks))
    return "".join(parts)


def _escape_plain_chunk(chunk: str, *, inline_breaks: bool = False) -> str:
    if "\n" not in chunk and "\r" not in chunk:
        return escape_latex_text(chunk)
    normalized = chunk.replace("\r\n", "\n").replace("\r", "\n")
    lines = normalized.split("\n")
    escaped_lines = [escape_latex_text(line) for line in lines]
    if inline_breaks:
        return " ".join(part for part in escaped_lines if part)
    out: list[str] = []
    for idx, line in enumerate(escaped_lines):
        if idx > 0:
            prev_nonempty = bool(escaped_lines[idx - 1].strip())
            curr_nonempty = bool(line.strip())
            if prev_nonempty and curr_nonempty:
                out.append(" \\newline ")
            elif not curr_nonempty and prev_nonempty:
                out.append("\n\n")
            elif curr_nonempty:
                out.append("\n")
        out.append(line)
    return "".join(out)


def _ascii_slug(value: Any, *, max_len: int = 24) -> str:
    nfd = unicodedata.normalize("NFD", str(value or ""))
    no_marks = "".join(ch for ch in nfd if unicodedata.category(ch) != "Mn")
    ascii_text = no_marks.replace("đ", "d").replace("Đ", "D")
    cleaned = re.sub(r"[^A-Za-z0-9]+", "_", ascii_text).strip("_")
    return cleaned[:max_len].strip("_")


def build_latex_filename(
    exam: dict[str, Any] | None,
    *,
    teacher: bool = False,
    class_label: str = "",
) -> str:
    """Tạo tên tệp `.tex` ASCII an toàn cho header `Content-Disposition`."""
    if not isinstance(exam, dict):
        return f"De_thi_{'GV' if teacher else 'HS'}.tex"
    subj = _ascii_slug(exam.get("subject"), max_len=24)
    grade = _ascii_slug(exam.get("grade"), max_len=12)
    title_slug = _ascii_slug(exam.get("title"), max_len=24)
    subj_grade = "_".join(part for part in (subj, grade) if part) or title_slug or "De_thi"
    class_slug = _ascii_slug(class_label, max_len=20)
    rev = exam.get("revision")
    rev_part = f"v{rev}" if type(rev) is int and rev >= 1 else ""
    aud_part = "GV" if teacher else "HS"
    parts = ["De_thi", subj_grade]
    if class_slug:
        parts.append(class_slug)
    if rev_part:
        parts.append(rev_part)
    parts.append(aud_part)
    stem = "_".join(parts)[:110].strip("_")
    safe_stem = re.sub(r"[^A-Za-z0-9_-]+", "_", stem).strip("_") or "De_thi"
    return f"{safe_stem}.tex"


def _sanitize_exam_for_student(exam: dict[str, Any]) -> dict[str, Any]:
    copied = dict(exam)
    for top_secret in _STUDENT_TOP_SECRET_KEYS:
        copied.pop(top_secret, None)
    sanitized_questions: list[Any] = []
    for item in exam.get("questions") or []:
        if not isinstance(item, dict):
            sanitized_questions.append(item)
            continue
        q_copy = dict(item)
        for key in _STUDENT_SECRET_KEYS:
            q_copy.pop(key, None)
        sanitized_questions.append(q_copy)
    copied["questions"] = sanitized_questions
    return copied


def _resolve_header_settings(
    exam: dict[str, Any], header_config: dict[str, Any] | None
) -> tuple[bool, str, str]:
    raw_layout = exam.get("layout")
    layout: dict[str, Any] = raw_layout if isinstance(raw_layout, dict) else {}
    raw_layout_hc = layout.get("headerConfig")
    layout_hc: dict[str, Any] = raw_layout_hc if isinstance(raw_layout_hc, dict) else {}
    cfg: dict[str, Any] = {
        **layout_hc,
        **(header_config if isinstance(header_config, dict) else {}),
    }

    if "officialHeader" in cfg and cfg["officialHeader"] is not None:
        official = bool(cfg["officialHeader"])
    elif "officialHeader" in layout and layout["officialHeader"] is not None:
        official = bool(layout["officialHeader"])
    elif isinstance(header_config, dict) and (
        str(header_config.get("department") or "").strip()
        or str(header_config.get("school") or "").strip()
    ):
        official = True
    else:
        official = False

    if not official:
        return False, "", ""

    dept_raw = cfg.get("department") if "department" in cfg else exam.get("department")
    school_raw = cfg.get("school") if "school" in cfg else exam.get("school")
    department = str(dept_raw or "").strip()
    school = str(school_raw or "").strip()
    return True, department, school


def _format_marks(text: str, marks: list[dict[str, Any]]) -> str:
    rendered = text
    for mark in marks:
        if not isinstance(mark, dict):
            continue
        kind = mark.get("type")
        if kind == "bold":
            rendered = f"\\textbf{{{rendered}}}"
        elif kind == "italic":
            rendered = f"\\textit{{{rendered}}}"
        elif kind == "underline":
            rendered = f"\\underline{{{rendered}}}"
    return rendered


def _tex_picture(source: Any, caption: Any, *, in_cell: bool = False) -> str:
    """Nhúng điểm ảnh vào chính tệp XeLaTeX để giáo viên chỉ cần tải một tệp."""
    png, _, _ = image_bytes(source)
    with Image.open(io.BytesIO(png)) as original:
        rgba = original.convert("RGBA")
    # In trên giấy trắng, kể cả khi ảnh gốc có nền trong suốt.
    pixels = Image.new("RGB", rgba.size, "white")
    pixels.paste(rgba, mask=rgba.getchannel("A"))
    width, height = pixels.size
    scale = min(0.75, (96 if in_cell else 320) / width, (96 if in_cell else 260) / height)
    width_bp = width * scale
    height_bp = height * scale
    parts = [rf"\leavevmode\hbox{{\rule{{0bp}}{{{height_bp:.4f}bp}}%"]
    # Chia theo dải ngang để XeTeX đọc được cả ảnh chụp lớn. Mỗi dải có
    # tọa độ tính từ đáy ảnh và dùng cùng tỉ lệ với khung TeX dành sẵn.
    band_rows = max(1, 48000 // (width * 3))
    for top in range(0, height, band_rows):
        bottom = min(top + band_rows, height)
        band = pixels.crop((0, top, width, bottom))
        encoded = zlib.compress(band.tobytes()).hex()
        lines = "\n".join(encoded[i : i + 256] for i in range(0, len(encoded), 256))
        parts.append(
            rf"\special{{pdf:content q {width_bp:.4f} 0 0 {(bottom - top) * scale:.4f}"
            rf" 0 {(height - bottom) * scale:.4f} cm BI /W {width} /H {bottom - top}"
            rf" /BPC 8 /CS /RGB /F [/AHx /Fl] ID {lines}> EI Q}}%"
        )
    parts.append(rf"\hspace{{{width_bp:.4f}bp}}}}")
    picture = "\n".join(parts)
    label = escape_latex_preserving_math(caption, inline_breaks=True)
    return rf"\shortstack{{{picture}\\\textit{{{label}}}}}" if label else picture


def _render_inline_nodes(nodes: list[Any], *, inline_breaks: bool = False) -> str:
    out: list[str] = []
    for node in nodes:
        if not isinstance(node, dict):
            continue
        kind = node.get("type")
        if kind == "text":
            escaped = escape_latex_preserving_math(
                node.get("text", ""), inline_breaks=inline_breaks
            )
            marks = node.get("marks")
            if isinstance(marks, list) and marks:
                escaped = _format_marks(escaped, marks)
            out.append(escaped)
        elif kind == "mathInline":
            attrs = node.get("attrs") if isinstance(node.get("attrs"), dict) else {}
            latex = str(attrs.get("latex") or "").strip()
            if latex:
                if attrs.get("display"):
                    out.append(f"\\[{latex}\\]")
                else:
                    out.append(f"${latex}$")
        elif kind == "image":
            attrs = node.get("attrs") if isinstance(node.get("attrs"), dict) else {}
            caption = str(attrs.get("alt") or attrs.get("caption") or "").strip()
            out.append(
                _tex_picture(
                    attrs.get("src") or attrs.get("data"),
                    caption,
                    in_cell=inline_breaks,
                )
            )
        elif kind == "hardBreak":
            if inline_breaks:
                out.append(" ")
            elif out and not out[-1].endswith("\n"):
                out.append(" \\newline ")
    return "".join(out)


def _render_rich_doc_to_latex(
    doc: dict[str, Any], *, prefix: str = "", depth: int = 0, inline_only: bool = False
) -> str:
    if depth > 64 or not isinstance(doc, dict):
        return escape_latex_preserving_math(prefix)
    nodes = doc.get("content")
    if not isinstance(nodes, list):
        return escape_latex_preserving_math(prefix)

    blocks_out: list[str] = []
    first = True
    for node in nodes:
        if not isinstance(node, dict):
            continue
        kind = node.get("type")
        attrs = node.get("attrs") if isinstance(node.get("attrs"), dict) else {}
        content = node.get("content") if isinstance(node.get("content"), list) else []
        if kind in {"paragraph", "heading"}:
            body = _render_inline_nodes(content, inline_breaks=inline_only)
            line = f"{prefix}{body}" if first and prefix else body
            if kind == "heading" and line.strip():
                line = f"\\textbf{{{line}}}"
            align = attrs.get("textAlign")
            if not inline_only and align == "center" and line.strip():
                line = f"\\begin{{center}}\n{line}\n\\end{{center}}"
            elif not inline_only and align == "right" and line.strip():
                line = f"\\begin{{flushright}}\n{line}\n\\end{{flushright}}"
            if line:
                blocks_out.append(line)
        elif kind == "bulletList":
            if first and prefix:
                blocks_out.append(prefix)
            items = _render_list_items(content, depth=depth + 1)
            blocks_out.append(f"\\begin{{itemize}}[leftmargin=*,nosep]\n{items}\n\\end{{itemize}}")
        elif kind == "orderedList":
            if first and prefix:
                blocks_out.append(prefix)
            start = attrs.get("start", 1)
            start_opt = (
                f",start={int(start)}"
                if isinstance(start, int) and not isinstance(start, bool) and start != 1
                else ""
            )
            items = _render_list_items(content, depth=depth + 1)
            blocks_out.append(
                f"\\begin{{enumerate}}[leftmargin=*,nosep{start_opt}]\n{items}\n\\end{{enumerate}}"
            )
        elif kind == "blockquote":
            inner = _render_rich_doc_to_latex(
                {"content": content}, prefix=prefix if first else "", depth=depth + 1
            )
            blocks_out.append(f"\\begin{{quote}}\n{inner}\n\\end{{quote}}")
        elif kind == "codeBlock":
            code_text = "".join(
                "\n" if c.get("type") == "hardBreak" else str(c.get("text", ""))
                for c in content
                if isinstance(c, dict)
            )
            escaped_code = _escape_plain_chunk(code_text, inline_breaks=False)
            blocks_out.append(f"{{\\ttfamily\\small {escaped_code}}}")
        elif kind == "table":
            if first and prefix:
                blocks_out.append(prefix)
            blocks_out.append(_render_rich_table(content, depth=depth + 1))
        elif kind == "image":
            caption = str(attrs.get("alt") or attrs.get("caption") or "").strip()
            blocks_out.append(
                _tex_picture(attrs.get("src") or attrs.get("data"), caption, in_cell=inline_only)
            )
        elif kind == "horizontalRule":
            blocks_out.append(r"\par\noindent\rule{\linewidth}{0.4pt}\par")
        first = False
    separator = " " if inline_only else "\n\n"
    return separator.join(part for part in blocks_out if part)


def _render_list_items(items: list[Any], *, depth: int) -> str:
    rendered_items: list[str] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        inner = _render_rich_doc_to_latex({"content": item.get("content", [])}, depth=depth + 1)
        rendered_items.append(f"  \\item {inner}")
    return "\n".join(rendered_items)


def _render_rich_table(rows: list[Any], *, depth: int) -> str:
    parsed_rows: list[list[str]] = []
    max_cols = 0
    for row in rows:
        if not isinstance(row, dict):
            continue
        cells_out: list[str] = []
        for cell in row.get("content") or []:
            if not isinstance(cell, dict):
                continue
            cell_text = _render_rich_doc_to_latex(
                {"content": cell.get("content", [])}, depth=depth + 1, inline_only=True
            )
            if cell.get("type") == "tableHeader" and cell_text:
                cell_text = f"\\textbf{{{cell_text}}}"
            cells_out.append(cell_text)
        if cells_out:
            max_cols = max(max_cols, len(cells_out))
            parsed_rows.append(cells_out)
    if not parsed_rows or max_cols == 0:
        return ""
    return _format_latex_tabular(parsed_rows, max_cols)


def _format_latex_tabular(
    rows: list[list[str]],
    col_count: int,
    *,
    col_widths: list[str] | None = None,
) -> str:
    if col_widths and len(col_widths) == col_count:
        spec = "|" + "|".join(f"p{{{w}}}" for w in col_widths) + "|"
    else:
        spec = "|" + "|".join(["l"] * col_count) + "|"
    lines = [r"\begin{center}", f"\\begin{{tabular}}{{{spec}}}", r"\hline"]
    for row in rows:
        padded = [*row, *[""] * (col_count - len(row))]
        lines.append(" & ".join(padded[:col_count]) + r" \\ \hline")
    lines.extend([r"\end{tabular}", r"\end{center}"])
    return "\n".join(lines)


def _render_field(
    text: Any,
    doc: Any = None,
    *,
    prefix: str = "",
    inline_only: bool = False,
    markdown: bool = False,
) -> str:
    plain = str(text or "")
    if isinstance(doc, dict) and doc.get("type") == "doc":
        try:
            projected = project(doc, [])
        except (AIError, KeyError, TypeError, ValueError):
            projected = None
        if not plain.strip() or projected == plain:
            return _render_rich_doc_to_latex(doc, prefix=prefix, inline_only=inline_only)
    body = escape_latex_preserving_math(plain, inline_breaks=inline_only, markdown=markdown)
    return f"{prefix}{body}" if prefix else body


def _render_question_table(table: dict[str, Any]) -> str:
    caption = str(table.get("caption") or table.get("title") or "").strip()
    headers = table.get("headers") if isinstance(table.get("headers"), list) else None
    raw_rows_val = table.get("rows")
    raw_rows: list[Any] = raw_rows_val if isinstance(raw_rows_val, list) else []
    formatted_rows: list[list[str]] = []
    max_cols = 0

    if headers:
        hdr_cells = [
            f"\\textbf{{{escape_latex_preserving_math(h, inline_breaks=True)}}}" for h in headers
        ]
        max_cols = max(max_cols, len(hdr_cells))
        formatted_rows.append(hdr_cells)

    for row in raw_rows:
        if not isinstance(row, list):
            continue
        cells: list[str] = []
        for cell in row:
            if isinstance(cell, dict) and cell.get("type") == "doc":
                cells.append(_render_rich_doc_to_latex(cell, inline_only=True))
            elif isinstance(cell, dict) and (cell.get("data") or cell.get("src")):
                cells.append(
                    _tex_picture(
                        cell.get("data") or cell.get("src"), cell.get("caption"), in_cell=True
                    )
                )
            else:
                cells.append(escape_latex_preserving_math(cell, inline_breaks=True))
        if cells:
            max_cols = max(max_cols, len(cells))
            formatted_rows.append(cells)

    if not formatted_rows or max_cols == 0:
        return ""
    parts: list[str] = []
    if parts_cap := caption:
        parts.append(
            f"\\begin{{center}}\\textbf{{{escape_latex_preserving_math(parts_cap)}}}\\end{{center}}"
        )
    parts.append(_format_latex_tabular(formatted_rows, max_cols))
    return "\n".join(parts)


def _format_score_vi(points: Any) -> str:
    if points is None or isinstance(points, bool):
        return ""
    return str(points).replace(".", ",")


def _format_truefalse_tuple(values: list[Any] | tuple[Any, ...]) -> str:
    labels: list[str] = []
    for idx, val in enumerate(values[:4]):
        letter = chr(97 + idx)
        if isinstance(val, bool):
            truth = "Đúng" if val else "Sai"
        else:
            s = str(val).strip()
            truth = "Đúng" if s.casefold() in {"đ", "đúng", "true", "1"} else "Sai"
        labels.append(f"{letter}) {truth}")
    return "; ".join(labels)


def _format_question_answer_text(question: dict[str, Any]) -> str:
    q_type = str(question.get("type") or "mcq").strip().lower()
    if q_type == "essay":
        return ""
    if q_type == "truefalse":
        tf_raw = question.get("truthValues")
        if tf_raw is None:
            tf_raw = question.get("answer")
        if isinstance(tf_raw, (list, tuple)) and tf_raw:
            return _format_truefalse_tuple(tf_raw)
    if q_type == "short":
        raw_short = question.get("answerText")
        if raw_short is None:
            raw_short = question.get("answer")
        if raw_short is not None and str(raw_short).strip():
            return escape_latex_preserving_math(str(raw_short).strip())
    try:
        label = saved_answer_label(question)
    except AIError:
        raw_ans = question.get("answer")
        label = str(raw_ans) if raw_ans is not None else "Chưa nhập đáp án"
    return escape_latex_preserving_math(label)


def _format_independent_answer(q_type: str, raw_answer: Any) -> str:
    if raw_answer is None:
        return ""
    if q_type == "mcq" and type(raw_answer) is int and 0 <= raw_answer < 8:
        return chr(65 + raw_answer)
    if q_type == "truefalse" and isinstance(raw_answer, (list, tuple)):
        return _format_truefalse_tuple(raw_answer)
    return escape_latex_preserving_math(str(raw_answer))


def _format_option_verdict(idx: int, verdict: Any, *, q_type: str = "mcq") -> str:
    summary = format_option_verdict_text(idx, verdict, q_type=q_type)
    return escape_latex_preserving_math(summary, inline_breaks=True) if summary else ""


def _render_framed_box(lines: list[str]) -> str:
    body = "\n\n".join(part for part in lines if part.strip())
    return (
        "\\par\\smallskip\\noindent\n"
        "\\fbox{\\begin{minipage}{\\dimexpr\\linewidth-2\\fboxsep-2\\fboxrule\\relax}\n"
        f"{body}\n"
        "\\end{minipage}}\\par\\smallskip"
    )


def _render_audio_notice_tex(
    audio: Any, *, label: str, skip_fids: set[str] | None = None
) -> tuple[list[str], list[str]]:
    items = audio if isinstance(audio, list) else [audio]
    lines: list[str] = []
    fids: list[str] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        fid = str(item.get("fileId") or "").strip()
        if fid and skip_fids and fid in skip_fids:
            continue
        title = str(item.get("title") or item.get("filename") or "").strip()
        url = str(item.get("url") or "").strip()
        if not (title or fid or url):
            continue
        display_title = title or "Bài nghe"
        max_plays = item.get("maxPlays")
        plays_note = (
            f" · Tối đa {int(max_plays)} lượt nghe"
            if isinstance(max_plays, (int, float))
            and not isinstance(max_plays, bool)
            and math.isfinite(max_plays)
            else ""
        )
        msg = f"[Nghe — {label}: {display_title}{plays_note}]"
        lines.append(f"\\noindent\\textit{{{escape_latex_preserving_math(msg)}}}\\par\\smallskip")
        if fid:
            fids.append(fid)
    return lines, fids


def _build_geometry_option(layout: dict[str, Any], paper_cfg: dict[str, Any] | None = None) -> str:
    width, height, margins, _ = effective_page_geometry(layout, paper_cfg, page_geometry)
    top, right, bottom, left = margins
    paper_size = str(layout.get("paperSize") or "A4")
    parts: list[str] = []
    if paper_size == "A4":
        parts.append("a4paper")
    else:
        parts.append(f"paperwidth={width:g}mm")
        parts.append(f"paperheight={height:g}mm")
    if width > height:
        parts.append("landscape")
    parts.extend(
        [
            f"top={top:g}mm",
            f"right={right:g}mm",
            f"bottom={bottom:g}mm",
            f"left={left:g}mm",
        ]
    )
    return ",".join(parts)


def export_exam_latex(
    exam: dict[str, Any],
    *,
    teacher: bool = False,
    header_config: dict[str, Any] | None = None,
) -> str:
    """Sinh mã nguồn XeLaTeX/Overleaf (.tex) chuẩn tiếng Việt và bảo mật vai trò 100%."""
    if not isinstance(exam, dict) or not isinstance(exam.get("questions"), list):
        raise AIError("invalid_exam", "Đề thi cần trường questions dạng danh sách để xuất LaTeX.")

    working_exam = exam if teacher else _sanitize_exam_for_student(exam)
    raw_layout = working_exam.get("layout")
    layout: dict[str, Any] = raw_layout if isinstance(raw_layout, dict) else {}
    paper_cfg = resolve_exam_paper_config(working_exam, header_config)
    is_school_preset = paper_cfg["preset"] != "classic"
    clean_teacher = bool(teacher and paper_cfg["teacher_clean_rubric"])
    if is_school_preset:
        official_header = bool(paper_cfg["official"])
    elif paper_cfg.get("explicit_official") is not None:
        official_header = bool(paper_cfg["explicit_official"])
    elif isinstance(header_config, dict) and (
        str(header_config.get("department") or "").strip()
        or str(header_config.get("school") or "").strip()
    ):
        official_header = True
    else:
        official_header = False
    department = str(paper_cfg["department"]) if official_header else ""
    school = str(paper_cfg["school"]) if official_header else ""

    title = str(working_exam.get("title") or "Đề kiểm tra").strip()
    subject = str(working_exam.get("subject") or "").strip()
    grade = str(working_exam.get("grade") or "").strip()
    class_label = str(paper_cfg["class_label"] or "").strip()
    minutes = str(working_exam.get("minutes") or "").strip()
    variant_code = str(paper_cfg["variant_code"] or "").strip()
    geometry_opts = _build_geometry_option(layout, paper_cfg)
    title_size, meta_size, role_size = header_font_sizes(paper_cfg["font_size"])

    body_pt = float(paper_cfg["font_size"])
    doc_cls = r"\documentclass[12pt,a4paper]{article}"
    left_foot = (
        f"\\fancyfoot[L]{{\\small\\textit{{Mã đề {escape_latex_preserving_math(variant_code)}}}}}"
        if is_school_preset and variant_code
        else ""
    )
    page_chrome = []
    for key, command in (("headerText", r"\fancyhead[R]"), ("footerText", r"\fancyfoot[C]")):
        label = " ".join(str(layout.get(key) or "").split())
        if label:
            page_chrome.append(command + r"{\small " + escape_latex_text(label) + "}")
    watermark = " ".join(str(layout.get("watermarkText") or "").split())[:80]
    if watermark:
        page_chrome.append(
            r"\AddToHook{shipout/background}{\put(.5\paperwidth,-.5\paperheight)"
            r"{\makebox[0pt]{\rotatebox{35}{\textcolor{black!12}{\Large\bfseries "
            + escape_latex_text(watermark)
            + "}}}}}"
        )
    sections: list[str] = [
        doc_cls,
        r"\usepackage{fontspec}",
        (
            r"\IfFontExistsTF{Times New Roman}{\setmainfont{Times New Roman}}"
            r"{\IfFontExistsTF{DejaVu Serif}{\setmainfont{DejaVu Serif}}{}}"
        ),
        r"\usepackage{amsmath,amssymb}",
        (
            r"\IfFileExists{mathtools.sty}{\usepackage{mathtools}}"
            r"{\newenvironment{dcases}{\left\{\begin{array}{@{}l@{\quad}l@{}}}{\end{array}\right.}"
            r"\newenvironment{rcases}{\left.\begin{array}{@{}l@{\quad}l@{}}}{\end{array}\right\}}"
            r"\newenvironment{drcases}{\left.\begin{array}{@{}l@{\quad}l@{}}}{\end{array}\right\}}}"
        ),
        r"\IfFileExists{mhchem.sty}{\IfFileExists{chemgreek.sty}{\usepackage[version=4]{mhchem}}{}}{}",
        r"\providecommand{\ce}[1]{\ensuremath{\mathrm{#1{}}}}",
        r"\IfFileExists{cancel.sty}{\usepackage{cancel}}{}",
        r"\providecommand{\cancel}[1]{#1}",
        r"\usepackage{graphicx}",
        r"\usepackage{enumitem}",
        f"\\usepackage[{geometry_opts}]{{geometry}}",
        r"\usepackage{array}",
        r"\usepackage{booktabs}",
        r"\usepackage{xcolor}",
        r"\usepackage{fancyhdr}",
        r"\IfFileExists{lastpage.sty}{\usepackage{lastpage}}{\AtEndDocument{\label{LastPage}}}",
        r"\pagestyle{fancy}",
        r"\fancyhf{}",
        r"\renewcommand{\headrulewidth}{0pt}",
        left_foot,
        *page_chrome,
        r"\fancyfoot[R]{\small Trang \thepage{} / \pageref{LastPage}}",
        "",
        r"\begin{document}",
    ]
    if is_school_preset:
        sections.append(f"\\fontsize{{{body_pt:g}}}{{{body_pt * 1.2:g}}}\\selectfont")

    grade_item = (
        f"Lớp: {escape_latex_preserving_math(grade)}"
        if grade
        else (
            f"Khối/Lớp: {escape_latex_preserving_math(class_label)}"
            if is_school_preset and class_label
            else ""
        )
    )
    meta_items = [
        f"Môn: {escape_latex_preserving_math(subject)}" if subject else "",
        grade_item,
    ]
    meta_line = r" \quad $\cdot$ \quad ".join(item for item in meta_items if item)
    time_line = (
        (
            f"Thời gian làm bài: {escape_latex_preserving_math(minutes)} phút "
            "(không kể thời gian phát đề)"
            if is_school_preset
            else f"Thời gian làm bài: {escape_latex_preserving_math(minutes)} phút"
        )
        if minutes
        else ""
    )

    if official_header:
        left_lines: list[str] = []
        if department:
            left_lines.append(escape_latex_preserving_math(uppercase_outside_math(department)))
        if school:
            left_lines.append(
                f"\\textbf{{{escape_latex_preserving_math(uppercase_outside_math(school))}}}"
            )
        if is_school_preset and paper_cfg["teacher_team"]:
            left_lines.append(
                "\\textbf{"
                + escape_latex_preserving_math(uppercase_outside_math(paper_cfg["teacher_team"]))
                + "}"
            )
        if department or school or (is_school_preset and paper_cfg["teacher_team"]):
            left_lines.append(r"\rule{3cm}{0.4pt}")
        if is_school_preset and paper_cfg["official_label"]:
            left_lines.append(
                "\\textbf{"
                + escape_latex_preserving_math(uppercase_outside_math(paper_cfg["official_label"]))
                + "}"
            )
        if paper_cfg["show_page_count"] and (not teacher or is_school_preset):
            left_lines.append(r"\textit{(Đề thi có \pageref{LastPage} trang)}")

        right_lines: list[str] = []
        if is_school_preset and paper_cfg["exam_period"]:
            right_lines.append(
                "\\textbf{"
                + escape_latex_preserving_math(uppercase_outside_math(paper_cfg["exam_period"]))
                + "}"
            )
        right_lines.append(
            f"{{\\fontsize{{{title_size:g}}}{{{title_size * 1.2:g}}}\\selectfont"
            f"\\bfseries {escape_latex_preserving_math(uppercase_outside_math(title))}}}"
        )
        if is_school_preset and paper_cfg["academic_year"]:
            yr = paper_cfg["academic_year"]
            yr_text = yr if yr.upper().startswith("NĂM HỌC") else f"NĂM HỌC {yr}"
            right_lines.append(
                f"\\textbf{{{escape_latex_preserving_math(uppercase_outside_math(yr_text))}}}"
            )
        if meta_line:
            right_lines.append(meta_line)
        if time_line:
            right_lines.append(f"\\textit{{{time_line}}}")
        if variant_code:
            right_lines.append(
                f"\\fbox{{\\textbf{{Mã đề {escape_latex_preserving_math(variant_code)}}}}}"
            )

        left_body = " \\\\[3pt]\n".join(left_lines) if left_lines else "~"
        right_body = " \\\\[3pt]\n".join(right_lines)
        sections.append(
            "\\noindent\n"
            "\\begin{minipage}[t]{0.40\\textwidth}\\vspace{0pt}\\centering\n"
            f"\\fontsize{{{meta_size:g}}}{{{meta_size * 1.2:g}}}\\selectfont\n"
            f"{left_body}\n"
            "\\end{minipage}\\hfill\n"
            "\\begin{minipage}[t]{0.56\\textwidth}\\vspace{0pt}\\centering\n"
            f"\\fontsize{{{meta_size:g}}}{{{meta_size * 1.2:g}}}\\selectfont\n"
            f"{right_body}\n"
            "\\end{minipage}\n\\par\\vspace{8pt}"
        )
    else:
        center_lines = [
            f"{{\\fontsize{{{title_size:g}}}{{{title_size * 1.2:g}}}\\selectfont"
            f"\\bfseries {escape_latex_preserving_math(title)}}}"
        ]
        compact_meta = [item for item in (meta_line, time_line) if item]
        if compact_meta:
            center_lines.append(r" \quad $\cdot$ \quad ".join(compact_meta))
        if variant_code:
            center_lines.append(
                f"\\fbox{{\\textbf{{Mã đề {escape_latex_preserving_math(variant_code)}}}}}"
            )
        sections.append("\\begin{center}\n" + " \\\\[4pt]\n".join(center_lines) + "\n\\end{center}")

    if teacher:
        sections.append(
            f"{{\\centering\\fontsize{{{role_size:g}}}{{{role_size * 1.2:g}}}\\selectfont"
            "\\bfseries BẢN GIÁO VIÊN --- ĐÁP ÁN VÀ HƯỚNG DẪN CHẤM\\par}\\vspace{6pt}"
        )
    elif not is_school_preset:
        sections.append(
            r"\noindent\textbf{Họ và tên:} \dotfill \quad "
            r"\textbf{Lớp:} \makebox[3cm]{\dotfill}\par\vspace{6pt}"
        )
    else:
        for id_line in student_identity_lines(paper_cfg):
            sections.append(
                f"\\noindent {escape_latex_preserving_math(id_line)}\\par\\vspace{{4pt}}"
            )
        if paper_cfg["show_score_box"]:
            comment_title = (
                "NHẬN XÉT CỦA GIÁO VIÊN"
                if paper_cfg["preset"] == "primary_tt27"
                else "LỜI PHÊ CỦA THẦY, CÔ GIÁO"
            )
            sections.append(
                _format_latex_tabular(
                    [
                        [r"\textbf{ĐIỂM}", f"\\textbf{{{comment_title}}}"],
                        [r"\vspace{1.2cm}~", r"\vspace{1.2cm}~"],
                    ],
                    2,
                    col_widths=["3.8cm", "11.6cm"],
                )
            )

    instructions = str(working_exam.get("instructions") or "").strip()
    if instructions:
        sections.append(f"\\noindent\\textit{{{escape_latex_preserving_math(instructions)}}}\\par")

    quote_obj = working_exam.get("quote")
    if isinstance(quote_obj, dict) and str(quote_obj.get("text") or "").strip():
        quote_text = escape_latex_preserving_math(quote_obj["text"])
        sections.append(f"\\begin{{quote}}\n{quote_text}\n\\end{{quote}}")

    questions = working_exam["questions"]
    if any(isinstance(q, dict) and uses_table(q) for q in questions):
        data_rows = working_exam.get("data")
        if isinstance(data_rows, list) and data_rows:
            table_title, _chart_caption, col_headers = resolve_linked_data_labels(working_exam)
            h0 = escape_latex_preserving_math(col_headers[0], inline_breaks=True)
            h1 = escape_latex_preserving_math(col_headers[1], inline_breaks=True)
            tbl_rows: list[list[str]] = [[f"\\textbf{{{h0}}}", f"\\textbf{{{h1}}}"]]
            for row in data_rows:
                if isinstance(row, dict):
                    tbl_rows.append(
                        [
                            escape_latex_preserving_math(row.get("label", ""), inline_breaks=True),
                            escape_latex_preserving_math(row.get("value", ""), inline_breaks=True),
                        ]
                    )
            title_tex = escape_latex_preserving_math(table_title, inline_breaks=True)
            sections.append(f"\\noindent\\textbf{{{title_tex}}}")
            sections.append(_format_latex_tabular(tbl_rows, 2))

    passages_catalog = build_passages_catalog(working_exam)
    top_audio = working_exam.get("audio")
    if not top_audio and isinstance(passages_catalog.get("exam-listening"), dict):
        top_audio = passages_catalog["exam-listening"].get("audio")
    top_audio_fids: set[str] = set()
    if top_audio:
        top_audio_lines, top_fids = _render_audio_notice_tex(top_audio, label="Audio đề thi")
        sections.extend(top_audio_lines)
        top_audio_fids.update(top_fids)
    rendered_passages: set[str] = set()
    dict_questions = [q for q in questions if isinstance(q, dict)]
    track_plan = build_choice_track_plan(dict_questions, matrix=working_exam.get("matrix"))
    part_plan = build_exam_parts_plan(
        dict_questions,
        part_grouping=paper_cfg["part_grouping"],
        part_numbering=paper_cfg["part_numbering"],
        write_on_paper=paper_cfg["write_on_paper"],
        preset=paper_cfg["preset"],
        has_track_plan=track_plan is not None,
    )
    if teacher and paper_cfg["show_answer_summary"]:
        summary = build_teacher_answer_summary(dict_questions, part_plan=part_plan)
        if summary["mcq"] or summary["truefalse"] or summary["short"]:
            sections.append(r"\subsection*{BẢNG ĐÁP ÁN NHANH}")
            if summary["mcq"]:
                for start in range(0, len(summary["mcq"]), 10):
                    chunk = summary["mcq"][start : start + 10]
                    q_row = [r"\textbf{Câu}", *[f"\\textbf{{{it['num']}}}" for it in chunk]]
                    a_row = [r"\textbf{Đáp án}", *[escape_latex_text(it["answer"]) for it in chunk]]
                    sections.append(_format_latex_tabular([q_row, a_row], len(q_row)))
            if summary["truefalse"]:
                tf_tbl = [
                    [
                        r"\textbf{Câu}",
                        r"\textbf{a)}",
                        r"\textbf{b)}",
                        r"\textbf{c)}",
                        r"\textbf{d)}",
                    ],
                    *[
                        [str(it["num"]), *[escape_latex_text(c) for c in it["cells"]]]
                        for it in summary["truefalse"]
                    ],
                ]
                sections.append(_format_latex_tabular(tf_tbl, 5))
            if summary["short"]:
                sh_tbl = [
                    [r"\textbf{Câu}", r"\textbf{Đáp án / Đáp số}"],
                    *[
                        [str(it["num"]), escape_latex_preserving_math(it["answer"])]
                        for it in summary["short"]
                    ],
                ]
                sections.append(_format_latex_tabular(sh_tbl, 2))
    rendered_common = False
    in_common_block = False
    rendered_elective_box = False
    current_track_key: str | None = None

    for idx, q in enumerate(dict_questions, 1):
        if q.get("pageBreak"):
            sections.append(r"\newpage")
        if part_plan is not None and (idx - 1) in part_plan["headers_by_index"]:
            p_info = part_plan["headers_by_index"][idx - 1]
            sections.append(
                f"\\subsection*{{{escape_latex_text(p_info['heading'])}}}\n"
                + (
                    f"\\noindent\\textit{{{escape_latex_text(p_info['instruction'])}}}\\par\\smallskip"
                    if p_info.get("instruction")
                    else ""
                )
            )

        if track_plan is not None:
            groups = track_plan.get("question_groups") or ()
            grp = unicodedata.normalize(
                "NFC",
                str(
                    groups[idx - 1]
                    if idx - 1 < len(groups)
                    else (q.get("choiceGroup") or q.get("track") or "")
                ),
            ).strip()
            grp_key = grp.casefold() if grp else ""
            if not grp_key:
                current_track_key = None
                if not in_common_block:
                    in_common_block = True
                    if not rendered_common:
                        rendered_common = True
                        pts_suffix = (
                            f" ({format_points_vi(track_plan['common_p100'])})"
                            if track_plan["common_p100"] > 0
                            else ""
                        )
                        sections.append(
                            f"\\subsection*{{PHẦN CHUNG{escape_latex_text(pts_suffix)}}}"
                        )
                    else:
                        sections.append(r"\subsection*{PHẦN CHUNG (tiếp)}")
            else:
                in_common_block = False
                if not rendered_elective_box:
                    rendered_elective_box = True
                    track_labels = " / ".join(
                        f"Hướng {t_idx}: {name}"
                        for t_idx, (_, name) in enumerate(track_plan["tracks"], 1)
                    )
                    prompt_msg = f"Thí sinh chỉ chọn làm MỘT trong các hướng sau ({track_labels})."
                    sections.append(
                        _render_framed_box(
                            [
                                "\\textbf{PHẦN RIÊNG --- } "
                                + escape_latex_preserving_math(prompt_msg)
                            ]
                        )
                    )
                if grp_key != current_track_key:
                    current_track_key = grp_key
                    t_idx = track_plan["track_index"][grp_key]
                    t_name = track_plan["track_names"][grp_key]
                    pts = track_plan["track_p100"].get(grp_key, 0)
                    pts_suffix = f" ({format_points_vi(pts)})" if pts > 0 else ""
                    sections.append(
                        "\\subsection*{"
                        + escape_latex_preserving_math(f"Hướng {t_idx}: {t_name}{pts_suffix}")
                        + "}"
                    )

        passage = resolve_question_passage(q, passages_catalog, rendered_passages)
        if passage is not None:
            p_lines: list[str] = []
            if passage.get("title"):
                p_lines.append(f"\\textbf{{{escape_latex_preserving_math(passage['title'])}}}")
            if passage.get("lead"):
                p_lines.append(f"\\textit{{{escape_latex_preserving_math(passage['lead'])}}}")
            if passage.get("text") or passage.get("richDoc") is not None:
                p_lines.append(_render_field(passage.get("text") or "", passage.get("richDoc")))
            if passage.get("audio"):
                p_audio_lines, _ = _render_audio_notice_tex(
                    passage["audio"], label="Audio ngữ liệu", skip_fids=top_audio_fids
                )
                p_lines.extend(p_audio_lines)
            sections.append(_render_framed_box(p_lines))

        q_type = str(q.get("type") or "mcq").strip().lower()
        q_label = "Bài" if q_type == "essay" else "Câu"
        display_num = (
            part_plan["display_numbers"][idx - 1]
            if part_plan is not None and idx - 1 < len(part_plan["display_numbers"])
            else idx
        )
        score_text = _format_score_vi(question_points_value(q))
        score_suffix = f" ({score_text} điểm)" if score_text else ""
        stem_raw = str(q.get("stem") or "")
        if not q.get("richDoc") and not q.get("runs"):
            stem_raw = _LEADING_Q_NUM_RE.sub("", stem_raw)
        prefix = f"\\noindent\\textbf{{{q_label} {display_num}{escape_latex_text(score_suffix)}.}} "
        sections.append(_render_field(stem_raw, q.get("richDoc"), prefix=prefix))
        if q.get("audio"):
            q_audio_lines, _ = _render_audio_notice_tex(
                q["audio"], label=f"Audio câu {display_num}"
            )
            sections.extend(q_audio_lines)

        for formula in q.get("formulas") or []:
            if not isinstance(formula, dict):
                continue
            latex = str(formula.get("latex") or "").strip()
            if not latex:
                continue
            if formula.get("display") is False:
                sections.append(f"${latex}$")
            else:
                sections.append(f"\\[{latex}\\]")

        for tbl in q.get("tables") or []:
            if isinstance(tbl, dict):
                tbl_tex = _render_question_table(tbl)
                if tbl_tex:
                    sections.append(tbl_tex)

        for img in q.get("images") or []:
            if isinstance(img, dict):
                cap = str(img.get("caption") or "").strip()
                picture = _tex_picture(img.get("data") or img.get("src"), cap)
                sections.append(f"\\begin{{center}}{picture}\\end{{center}}")

        figure = q.get("figure")
        if isinstance(figure, dict):
            cap = str(figure.get("caption") or "").strip()
            label = (
                f"Hình vẽ: {escape_latex_preserving_math(cap, inline_breaks=True)}"
                if cap
                else "Hình vẽ"
            )
            sections.append(f"\\begin{{center}}\\textit{{[{label}]}}\\end{{center}}")

        options = q.get("options") if isinstance(q.get("options"), list) else []
        option_docs = q.get("optionDocs") if isinstance(q.get("optionDocs"), list) else []
        if options:
            if q_type == "truefalse":
                opt_label = r"\textbf{\alph*)}"
            else:
                opt_label = r"\textbf{\Alph*.}"
            opt_items: list[str] = []
            for j, opt in enumerate(options):
                opt_doc = option_docs[j] if j < len(option_docs) else None
                clean_opt, clean_doc = strip_option_label_prefix(
                    opt,
                    opt_doc,
                    q_type=q_type,
                )
                opt_tex = _render_field(clean_opt, clean_doc, inline_only=True)
                opt_items.append(f"  \\item {opt_tex}")
            sections.append(
                f"\\begin{{enumerate}}[label={opt_label},leftmargin=*,nosep]\n"
                + "\n".join(opt_items)
                + "\n\\end{enumerate}"
            )
        elif q_type == "short" and not teacher:
            sections.append(r"\noindent\textit{Trả lời:} \dotfill\par")
        elif q_type == "essay" and not teacher and paper_cfg["write_on_paper"]:
            blank_lines = "\n".join(
                r"\noindent\dotfill\par\vspace{4pt}" for _ in range(essay_blank_line_count(q))
            )
            sections.append(r"\noindent\textit{Bài làm:}\par" + "\n" + blank_lines)

        if teacher:
            teacher_lines: list[str] = []
            if q_type == "essay":
                teacher_lines.append(r"\textbf{Lời giải tham khảo:}")
            else:
                ans_tex = _format_question_answer_text(q)
                teacher_lines.append(f"\\textbf{{Đáp án:}} {ans_tex}")

            exp_text = str(q.get("explanation") or "").strip()
            exp_doc = q.get("explanationDoc")
            if exp_text or isinstance(exp_doc, dict):
                teacher_lines.append(
                    _render_field(exp_text, exp_doc, prefix=r"\textbf{Lời giải:} ", markdown=True)
                )

            raw_steps = solution_step_fields(q)
            if raw_steps:
                step_items = "\n".join(
                    f"  \\item {_render_field(step, doc, markdown=True)}" for step, doc in raw_steps
                )
                teacher_lines.append(
                    "\\textbf{Giải từng bước:}\n"
                    "\\begin{enumerate}[label=\\textbf{Bước \\arabic*.},leftmargin=*,nosep]\n"
                    f"{step_items}\n"
                    "\\end{enumerate}"
                )

            rubric = q.get("rubric")
            if isinstance(rubric, list) and rubric:
                rubric_rows: list[list[str]] = [
                    [r"\textbf{Bước}", r"\textbf{Nội dung / tiêu chí}", r"\textbf{Điểm}"]
                ]
                for r_idx, step in enumerate(rubric, 1):
                    if not isinstance(step, dict):
                        continue
                    step_raw = (
                        step.get("text")
                        or step.get("criterion")
                        or step.get("content")
                        or step.get("step")
                        or ""
                    )
                    step_tex = _render_field(step_raw, step.get("richDoc"), inline_only=True)
                    pts_tex = escape_latex_text(_format_score_vi(question_points_value(step)))
                    rubric_rows.append([str(r_idx), step_tex, pts_tex])
                if len(rubric_rows) > 1:
                    teacher_lines.append(
                        r"\textbf{Hướng dẫn chấm:}"
                        + "\n"
                        + _format_latex_tabular(
                            rubric_rows,
                            3,
                            col_widths=["1.4cm", "9.6cm", "2.0cm"],
                        )
                    )

            ind = q.get("independentCheck")
            if not clean_teacher and isinstance(ind, dict) and ind:
                ind_lines: list[str] = []
                provider = str(ind.get("provider") or "").strip()
                model = str(ind.get("model") or "").strip()
                model_family = str(ind.get("modelFamily") or "").strip()
                source_parts = [p for p in (provider, model) if p]
                if (
                    model_family
                    and model_family.casefold()
                    not in {"unknown", "local_verifier", "local_arithmetic"}
                    and all(model_family.casefold() not in p.casefold() for p in source_parts)
                ):
                    source_parts.append(f"họ {model_family}")
                source_model = " / ".join(source_parts)
                ind_verdict = resolve_independent_verdict(ind)
                if ind_verdict == "matched":
                    status_lbl = "Khớp đáp án"
                elif ind_verdict == "mismatch":
                    status_lbl = "Lệch đáp án"
                else:
                    status_lbl = "Chưa đủ căn cứ (cần giáo viên đối chiếu)"
                head = "\\textbf{Đối chiếu giải độc lập}"
                if source_model:
                    head += f" ({escape_latex_preserving_math(source_model)})"
                head += f" --- \\textit{{{escape_latex_text(status_lbl)}}}"
                ind_lines.append(head)

                ind_ans = _format_independent_answer(q_type, ind.get("answer"))
                if ind_ans:
                    ind_lines.append(f"\\textbf{{Kết quả đối chiếu:}} {ind_ans}")

                ind_sol = str(ind.get("solution") or ind.get("explanation") or "").strip()
                if ind_sol:
                    ind_lines.append(
                        "\\textbf{Lời giải đối chiếu:} "
                        + escape_latex_preserving_math(ind_sol, markdown=True)
                    )

                ind_reason = str(ind.get("reason") or "").strip()
                if ind_reason and ind_reason not in ind_sol:
                    ind_lines.append(
                        "\\textbf{Ghi chú đối chiếu:} "
                        + escape_latex_preserving_math(ind_reason, markdown=True)
                    )

                verdicts = ind.get("optionVerdicts")
                if isinstance(verdicts, list) and verdicts:
                    verdict_str = "; ".join(
                        part
                        for v_idx, v in enumerate(verdicts)
                        if v is not None
                        and str(v).strip()
                        and (part := _format_option_verdict(v_idx, v, q_type=q_type))
                    )
                    if verdict_str:
                        ind_lines.append(f"\\textbf{{Nhận định phương án:}} {verdict_str}")

                teacher_lines.append(_render_framed_box(ind_lines))

            if teacher_lines:
                sections.append("\n\n".join(teacher_lines))

        sections.append(r"\vspace{6pt}")

    sections.append(r"\begin{center}\textbf{--- HẾT ---}\end{center}")
    if official_header and not teacher:
        sections.append(
            r"\begin{center}\textit{(Thí sinh không được sử dụng tài liệu. "
            r"Cán bộ coi thi không giải thích gì thêm.)}\end{center}"
        )
    sections.append(r"\end{document}")
    return "\n\n".join(part for part in sections if part != "") + "\n"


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


def register_latex_export_routes(app: FastAPI, store: Any = None) -> None:
    """Đăng ký tuyến `POST /api/export/latex` trả tệp `.tex` hoặc JSON."""

    @app.post("/api/export/latex")
    async def export_latex_endpoint(request: Request) -> Response:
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
                {"code": "invalid_request", "error": "Dữ liệu xuất LaTeX phải là đối tượng JSON."},
                status_code=400,
                headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
            )

        try:
            body = LatexExportRequest.model_validate(raw_body)
        except ValidationError as exc:
            return JSONResponse(
                {
                    "code": "invalid_request",
                    "error": "Tham số xuất LaTeX chưa hợp lệ.",
                    "detail": exc.errors(),
                },
                status_code=422,
                headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
            )
        fmt = str(body.format or "tex").strip().lower()
        if fmt not in {"tex", "latex", "json"}:
            return JSONResponse(
                {
                    "code": "unsupported_export",
                    "error": "Định dạng xuất LaTeX chỉ hỗ trợ 'tex' hoặc 'json'.",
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
                if exam_id and store is not None:
                    stored = _load_exam_from_store(store, exam_id)
                    if stored is not None:
                        if isinstance(exam_data, dict):
                            merged = {**stored, **exam_data}
                            if not isinstance(exam_data.get("questions"), list):
                                merged["questions"] = stored.get("questions", [])
                            exam_data = merged
                        else:
                            exam_data = stored

            if not isinstance(exam_data, dict) or not isinstance(exam_data.get("questions"), list):
                raise AIError(
                    "invalid_exam",
                    "Thiếu dữ liệu đề thi hợp lệ (exam hoặc examId).",
                    http_status=422,
                )

            merged_hc: dict[str, Any] = {}
            raw_hc = (
                body.headerConfig if isinstance(body.headerConfig, dict) else body.header_config
            )
            if isinstance(raw_hc, dict):
                merged_hc.update(raw_hc)
            if body.officialHeader is not None:
                merged_hc["officialHeader"] = bool(body.officialHeader)

            latex_source = export_exam_latex(
                exam_data,
                teacher=bool(body.teacher),
                header_config=merged_hc if merged_hc else None,
            )
            class_label = str(body.classLabel or body.class_label or "")
            filename = build_latex_filename(
                exam_data,
                teacher=bool(body.teacher),
                class_label=class_label,
            )
        except AIError as err:
            status = err.http_status or (404 if err.code == "exam_not_found" else 422)
            return JSONResponse(
                {"code": err.code, "error": str(err)},
                status_code=status,
                headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
            )

        if fmt == "json":
            return JSONResponse(
                {"filename": filename, "latex": latex_source},
                status_code=200,
                headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
            )

        return Response(
            content=latex_source.encode("utf-8"),
            media_type="text/x-tex; charset=utf-8",
            headers={
                "Content-Disposition": f'attachment; filename="{filename}"',
                "Cache-Control": "no-store",
                "X-Content-Type-Options": "nosniff",
            },
        )
