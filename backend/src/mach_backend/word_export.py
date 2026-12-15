"""Xuất rich document bằng Python; Word sửa được công thức/bảng/chữ, hình nhúng tại máy."""

import base64
import binascii
import io
import json
import math
import re
import unicodedata
from typing import Any
from xml.etree import ElementTree as ET
from xml.sax.saxutils import escape as xml_escape

from docx import Document
from docx.enum.section import WD_ORIENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.opc.constants import RELATIONSHIP_TYPE as RT
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import qn
from docx.shared import Inches, Mm, Pt, RGBColor
from PIL import Image, ImageOps

from mach_backend.ai_contract import AIError, normalize_question_type, strip_option_label_prefix
from mach_backend.ai_questions import resolve_independent_verdict, saved_answer_label
from mach_backend.exam_analytics import exam_choice_groups
from mach_backend.exam_paper_format import (
    _short_answer_display,
    build_exam_parts_plan,
    build_teacher_answer_summary,
    effective_page_geometry,
    essay_blank_line_count,
    question_points_value,
    resolve_exam_paper_config,
    student_identity_lines,
)
from mach_backend.export_assets import render_assets
from mach_backend.math_word import omml
from mach_backend.page_geometry import page_geometry
from mach_backend.rich_patch import project

_MATH_DISPLAY_ENVS = (
    r"cases|rcases|dcases|drcases|aligned|gathered|array|"
    r"pmatrix|bmatrix|vmatrix|Vmatrix|Bmatrix|matrix|"
    r"align\*?|gather\*?|equation\*?|split"
)
_MATH_NESTED_BRACES = r"(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*"
MATH = re.compile(
    rf"\$\$(?P<d_dollar>.+?)\$\$"
    rf"|\\\[(?P<d_bracket>.+?)\\\]"
    rf"|(?<!\\)(?<!\$)\$(?!\$)(?P<i_dollar_env>[^$]*?\\begin\{{(?P<_env1>{_MATH_DISPLAY_ENVS})\}}[^$]*?\\end\{{(?P=_env1)\}}[^$]*?)(?<!\\)(?<!\$)\$"
    rf"|(?<!\\)(?<!\$)\$(?!\$)(?P<i_dollar>[^$\n]+?)(?<!\\)(?<!\$)\$"
    rf"|(?<!\\)(?<!\$)\$(?!\$)(?P<i_dollar_nl>(?:[^$\n]|(?:\n(?!\s*\n)))*?\\[A-Za-z]+(?:[^$\n]|(?:\n(?!\s*\n)))*?)(?<!\\)(?<!\$)\$"
    rf"|\\\((?P<i_paren>.+?)\\\)"
    rf"|(?P<d_env>\\begin\{{(?P<_env2>{_MATH_DISPLAY_ENVS})\}}[\s\S]*?\\end\{{(?P=_env2)\}})"
    rf"|(?<!\\)(?P<i_ce>\\ce\{{{_MATH_NESTED_BRACES}\}})",
    re.S,
)
INLINE_CODE = re.compile(r"(`[^`\n]+`)")
FONTS = {
    "Times New Roman",
    "Arial",
    "Calibri",
    "Cambria",
    "Georgia",
    "Verdana",
    "Tahoma",
    "Trebuchet MS",
    "Arial Narrow",
    "Courier New",
    "Garamond",
    "Palatino Linotype",
}


def inline_code_parts(text: str) -> list[tuple[bool, str]]:
    """Tách đoạn mã nội dòng `...` (cặp backtick cùng dòng) khỏi văn bản thường."""
    if not text:
        return [(False, "")]
    parts: list[tuple[bool, str]] = []
    for idx, chunk in enumerate(INLINE_CODE.split(text)):
        if not chunk:
            continue
        is_code = idx % 2 == 1 and len(chunk) >= 2 and chunk.startswith("`") and chunk.endswith("`")
        parts.append((is_code, chunk[1:-1] if is_code else chunk))
    return parts or [(False, "")]


def node_attrs(node: Any) -> dict[str, Any]:
    """Lấy dict `attrs` của node/mark TipTap, trả `{}` khi thiếu hoặc là `None`."""
    raw = node.get("attrs") if isinstance(node, dict) else None
    return raw if isinstance(raw, dict) else {}


def heading_level(attrs: dict[str, Any]) -> int:
    """Chuẩn hóa cấp tiêu đề 1..6; mặc định 2 khi thiếu hoặc `None`."""
    raw = attrs.get("level")
    level = 2 if raw is None else raw
    if type(level) is not int or not 1 <= level <= 6:
        raise AIError("invalid_document", "Cấp tiêu đề chưa hợp lệ.")
    return level


def ordered_list_start(attrs: dict[str, Any]) -> int:
    """Chuẩn hóa số bắt đầu danh sách 1..10000; mặc định 1 khi thiếu hoặc `None`."""
    raw = attrs.get("start")
    start = 1 if raw is None else raw
    if type(start) is not int or not 1 <= start <= 10000:
        raise AIError("invalid_document", "Số bắt đầu danh sách chưa hợp lệ.")
    return start


def cell_span_value(attrs: dict[str, Any], key: str, max_val: int = 200) -> int:
    """Lấy giá trị `colspan`/`rowspan` hợp lệ; mặc định 1 khi thiếu hoặc `None`."""
    raw = attrs.get(key)
    value = 1 if raw is None else raw
    if type(value) is not int or not 1 <= value <= max_val:
        raise AIError("invalid_table", "Ô gộp hoặc kích thước bảng chưa hợp lệ.")
    return value


def normalize_text_mark_attrs(mark: dict[str, Any]) -> dict[str, str]:
    """Chuẩn hóa thuộc tính mark TipTap; bỏ qua giá trị None/sai kiểu ở dữ liệu cũ."""
    attrs = node_attrs(mark)
    color = str(attrs.get("color") or "").strip()
    font_family = attrs.get("fontFamily")
    font_size = str(attrs.get("fontSize") or "").strip()
    href = str(attrs.get("href") or "").strip()
    return {
        "color": color if re.fullmatch(r"#[0-9a-fA-F]{6}", color) else "",
        "fontFamily": font_family if isinstance(font_family, str) and font_family in FONTS else "",
        "fontSize": font_size if re.fullmatch(r"\d{1,2}(?:\.\d)?(?:pt|px)", font_size) else "",
        "href": href,
    }


def _apply_run_marks(p: Any, run: Any, marks: list[dict[str, Any]], bold: bool) -> None:
    """Áp định dạng văn bản, màu sắc, tô sáng và liên kết lên một run Word."""
    if bold:
        run.bold = True
    for mark in marks:
        t = mark["type"]
        if t in {"bold", "italic", "underline", "strike"}:
            setattr(run.font, t, True)
            continue
        if t == "code":
            run.font.name = "Consolas"
            continue
        norm = normalize_text_mark_attrs(mark)
        if t == "textStyle":
            if norm["color"]:
                run.font.color.rgb = RGBColor.from_string(norm["color"][1:])
            if norm["fontFamily"]:
                run.font.name = norm["fontFamily"]
            if match := re.fullmatch(r"(\d{1,2}(?:\.\d)?)(pt|px)", norm["fontSize"]):
                run.font.size = Pt(
                    min(72, max(6, float(match[1]) * (0.75 if match[2] == "px" else 1)))
                )
        elif t == "highlight":
            if norm["color"]:
                shade = OxmlElement("w:shd")
                shade.set(qn("w:val"), "clear")
                shade.set(qn("w:fill"), norm["color"][1:])
                run._r.get_or_add_rPr().append(shade)
        elif t == "link":
            href = norm["href"]
            if not re.match(r"^https?://", href, re.I):
                raise AIError("invalid_link", "Liên kết trong đề chưa hợp lệ.")
            link = OxmlElement("w:hyperlink")
            link.set(qn("r:id"), p.part.relate_to(href, RT.HYPERLINK, is_external=True))
            link.append(run._r)
            p._p.append(link)
        else:
            raise AIError("unsupported_document", "Định dạng chưa hỗ trợ: " + str(t))


ALIGN = {
    "left": WD_ALIGN_PARAGRAPH.LEFT,
    "center": WD_ALIGN_PARAGRAPH.CENTER,
    "right": WD_ALIGN_PARAGRAPH.RIGHT,
    "justify": WD_ALIGN_PARAGRAPH.JUSTIFY,
}
DRAFT_BANNER_TITLE = "BẢN NHÁP — CẦN RÀ SOÁT TRƯỚC KHI PHÁT"
DRAFT_WARNING_CODE_LABELS: dict[str, str] = {
    "linked_data_explanation_stale": "Số liệu lời giải liên kết Bảng 1 cần cập nhật",
    "linked_data_mismatch": "Đáp án hoặc phương án lệch dữ kiện Bảng 1",
    "stale_quote_evidence": "Trích dẫn nguồn cần rà lại",
}


def normalize_draft_warnings(
    draft_warnings: list[dict[str, Any]] | None,
) -> list[dict[str, Any]]:
    if not isinstance(draft_warnings, list):
        return []
    return [dict(item) for item in draft_warnings if isinstance(item, dict)]


def format_draft_warning(item: dict[str, Any]) -> str:
    code = str(item.get("code") or "").strip()
    label = DRAFT_WARNING_CODE_LABELS.get(code, "")
    raw_msg = str(item.get("message") or "").strip()
    ordinal = item.get("ordinal")
    prefix = f"Câu {ordinal}: " if type(ordinal) is int and ordinal >= 1 else ""
    if raw_msg:
        return f"{label} — {raw_msg}" if label else raw_msg
    if label:
        return f"{prefix}{label}."
    return f"{prefix}Cần rà soát nội dung trước khi phát."


def match_question_warnings(
    question: dict[str, Any],
    ordinal: int,
    draft_warnings: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    qid = str(question.get("id") or "").strip()
    matched: list[dict[str, Any]] = []
    for item in draft_warnings:
        w_qid = str(item.get("questionId") or "").strip()
        w_ord = item.get("ordinal")
        if qid and w_qid:
            if w_qid == qid:
                matched.append(item)
        elif type(w_ord) is int and w_ord == ordinal:
            matched.append(item)
    return matched


def recipient_line(teacher):
    if teacher:
        return "BẢN GIÁO VIÊN · ĐÁP ÁN VÀ HƯỚNG DẪN CHẤM"
    return "Họ và tên: ........................................ Lớp: .................."


def math_tokens(text: str) -> list[tuple[bool, bool, str]]:
    """Tách văn bản thành các phần `(is_math, is_display, value)`, hỗ trợ môi trường nhiều dòng."""
    if not text:
        return []
    tokens: list[tuple[bool, bool, str]] = []
    at = 0
    for match in MATH.finditer(text):
        if match.start() > at:
            tokens.append((False, False, text[at : match.start()]))
        if match.group("d_dollar") is not None:
            is_display, value = True, match.group("d_dollar")
        elif match.group("d_bracket") is not None:
            is_display, value = True, match.group("d_bracket")
        elif match.group("d_env") is not None:
            is_display, value = True, match.group("d_env")
        elif match.group("i_dollar_env") is not None:
            value = match.group("i_dollar_env")
            is_display = "\n" in value or bool(
                re.search(r"\\begin\{(?:align|gather|equation)\*?\}", value)
            )
        elif match.group("i_dollar") is not None:
            is_display, value = False, match.group("i_dollar")
        elif match.group("i_dollar_nl") is not None:
            is_display, value = False, match.group("i_dollar_nl")
        elif match.group("i_paren") is not None:
            is_display, value = False, match.group("i_paren")
        else:
            is_display, value = False, match.group("i_ce") or ""
        tokens.append((True, is_display, value))
        at = match.end()
    if at < len(text):
        tokens.append((False, False, text[at:]))
    return tokens


def math_parts(text):
    for is_math, _is_display, value in math_tokens(str(text or "")):
        yield is_math, value


def uppercase_outside_math(text: Any) -> str:
    """In hoa phần chữ ngoài vùng toán `$...$`, `$$...$$`, `\\(...\\)`, `\\[...\\]`."""
    raw = str(text or "")
    if not raw:
        return ""
    parts: list[str] = []
    at = 0
    for match in MATH.finditer(raw):
        if match.start() > at:
            parts.append(raw[at : match.start()].upper())
        parts.append(match.group(0))
        at = match.end()
    if at < len(raw):
        parts.append(raw[at:].upper())
    return "".join(parts)


def _strip_empty_text_nodes(node: Any, depth: int = 0) -> Any:
    """Loại bỏ các nút `{"type": "text", "text": ""}` rỗng mà `rich_patch.project` từ chối."""
    if not isinstance(node, dict) or depth > 64:
        return node
    children = node.get("content")
    if not isinstance(children, list):
        return node
    cleaned_children = [
        _strip_empty_text_nodes(child, depth + 1)
        for child in children
        if not (isinstance(child, dict) and child.get("type") == "text" and child.get("text") == "")
    ]
    return {**node, "content": cleaned_children}


def field_document(text, doc=None, runs=None):
    text = str(text or "")
    if doc:
        cleaned_doc = _strip_empty_text_nodes(doc)
        if project(cleaned_doc, []) != text:
            raise AIError(
                "stale_document", "Văn bản và rich document chưa khớp; lưu lại câu trước khi xuất."
            )
        return cleaned_doc
    if runs:
        if "".join(r["text"] for r in runs) != text:
            raise AIError("stale_document", "Các đoạn định dạng chưa khớp thân câu.")
        content = []
        for r in runs:
            marks: list[dict[str, Any]] = [
                {"type": k} for k in ("bold", "italic", "underline") if r.get(k)
            ]
            if r.get("color"):
                marks.append({"type": "textStyle", "attrs": {"color": r["color"]}})
            if r.get("highlight"):
                marks.append({"type": "highlight", "attrs": {"color": r["highlight"]}})
            if r["text"]:
                content.append({"type": "text", "text": r["text"], "marks": marks})
        return {"type": "doc", "content": [{"type": "paragraph", "content": content}]}
    return {
        "type": "doc",
        "content": [
            {"type": "paragraph", "content": [{"type": "text", "text": text}] if text else []}
        ],
    }


def solution_document(text, doc=None):
    if doc:
        return field_document(text, doc)
    nodes = []
    for is_math, display, value in math_tokens(str(text or "")):
        if is_math:
            nodes.append({"type": "mathInline", "attrs": {"latex": value, "display": display}})
            continue
        for is_code, chunk in inline_code_parts(value):
            if is_code:
                nodes.append({"type": "text", "text": chunk, "marks": [{"type": "code"}]})
                continue
            start = 0
            for m in re.finditer(
                r"(?<!\w)(__)(?=\S)(.+?)\1(?!\w)|(\*\*|\*)(?=\S)(.+?)\3|(?<!\w)(_)(?=\S)(.+?)\5(?!\w)",
                chunk,
            ):
                if m.start() > start:
                    nodes.append({"type": "text", "text": chunk[start : m.start()]})
                marker = m[1] or m[3] or m[5]
                nodes.append(
                    {
                        "type": "text",
                        "text": m[2] or m[4] or m[6],
                        "marks": [{"type": "bold" if len(marker) == 2 else "italic"}],
                    }
                )
                start = m.end()
            if start < len(chunk):
                nodes.append({"type": "text", "text": chunk[start:]})
    return {"type": "doc", "content": [{"type": "paragraph", "content": nodes}]}


def solution_step_fields(question):
    texts = question.get("solutionSteps")
    texts = texts if isinstance(texts, list) else []
    docs = question.get("solutionStepsDoc")
    if isinstance(docs, dict) and docs.get("content"):
        blocks = docs["content"]
        if len(blocks) == 1 and blocks[0].get("type") == "orderedList":
            docs = [
                {"type": "doc", "content": item.get("content", [])}
                for item in blocks[0].get("content", [])
            ]
        else:
            docs = [{"type": "doc", "content": [block]} for block in blocks]
        result: list[tuple[str, Any]] = [
            (project(_strip_empty_text_nodes(doc), []), doc) for doc in docs
        ]
        rendered_steps = {text.strip() for text, _ in result}
        for text in texts:
            if (
                isinstance(text, str)
                and text.strip()
                and (project(solution_document(text), []).strip() not in rendered_steps)
            ):
                result.append((text, None))
        return result
    docs = docs if isinstance(docs, list) else []
    result = []
    for i in range(max(len(texts), len(docs))):
        doc = docs[i] if i < len(docs) else None
        text = texts[i] if i < len(texts) and isinstance(texts[i], str) else ""
        if isinstance(doc, dict):
            clean_doc = _strip_empty_text_nodes(doc)
            projected = project(clean_doc, [])
            result.append((projected, clean_doc))
            if text.strip() and project(solution_document(text), []).strip() != projected.strip():
                result.append((text, None))
        elif doc or text.strip():
            result.append((text, doc))
    return result


def build_passages_catalog(exam: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """Chuẩn hóa danh mục ngữ liệu từ exam['passages'] và gom thêm ngữ liệu inline trên câu."""
    catalog: dict[str, dict[str, Any]] = {}
    raw = exam.get("passages")
    if isinstance(raw, list):
        for item in raw:
            if isinstance(item, dict) and item.get("id") is not None:
                pid = str(item["id"]).strip()
                if pid:
                    catalog[pid] = dict(item)
    elif isinstance(raw, dict):
        for key, item in raw.items():
            key_id = str(key).strip()
            if isinstance(item, dict):
                copied = dict(item)
                pid = str(item["id"]).strip() if item.get("id") is not None else key_id
                if pid:
                    catalog[pid] = copied
                if key_id and key_id not in catalog:
                    catalog[key_id] = copied
            elif isinstance(item, str) and key_id:
                catalog[key_id] = {"id": key_id, "text": item}

    for q in exam.get("questions") or []:
        if not isinstance(q, dict):
            continue
        raw_pid = q.get("passageId")
        pid = str(raw_pid).strip() if raw_pid is not None and str(raw_pid).strip() else ""
        if not pid:
            continue
        inline_entry: dict[str, Any] = {"id": pid}
        title = q.get("passageTitle") or q.get("groupTitle")
        lead = q.get("passageLead") or q.get("groupLead") or q.get("lead")
        text = q.get("passageText")
        rich_doc = q.get("passageRichDoc")
        audio = q.get("passageAudio")
        if isinstance(title, str) and title.strip():
            inline_entry["title"] = title
        if isinstance(lead, str) and lead.strip():
            inline_entry["lead"] = lead
        if isinstance(text, str) and text.strip():
            inline_entry["text"] = text
        if isinstance(rich_doc, dict):
            inline_entry["richDoc"] = rich_doc
        if isinstance(audio, (dict, list)) and audio:
            inline_entry["audio"] = audio
        if len(inline_entry) == 1:
            continue
        if pid not in catalog:
            catalog[pid] = inline_entry
        else:
            existing = catalog[pid]
            for field, val in inline_entry.items():
                if field == "id":
                    continue
                if not existing.get(field):
                    existing[field] = val
    return catalog


def resolve_question_passage(
    question: dict[str, Any],
    passages_catalog: dict[str, dict[str, Any]],
    rendered_passages: set[str],
) -> dict[str, Any] | None:
    """Lấy khối ngữ liệu trước câu đầu tiên của từng nhóm, không lặp ở các câu sau."""
    raw_pid = question.get("passageId")
    passage_id = str(raw_pid).strip() if raw_pid is not None and str(raw_pid).strip() else None
    raw_gid = question.get("groupId")
    group_id = str(raw_gid).strip() if raw_gid is not None and str(raw_gid).strip() else None
    dedup_key = f"p:{passage_id}" if passage_id else (f"g:{group_id}" if group_id else None)
    if dedup_key is not None and dedup_key in rendered_passages:
        return None

    p_title = question.get("passageTitle") or question.get("groupTitle")
    p_lead = question.get("passageLead") or question.get("groupLead") or question.get("lead")
    p_text = question.get("passageText")
    q_doc = question.get("passageRichDoc")
    p_doc: dict[str, Any] | None = (
        _strip_empty_text_nodes(q_doc) if isinstance(q_doc, dict) else None
    )
    q_audio = question.get("passageAudio")
    p_audio: dict[str, Any] | list[Any] | None = (
        q_audio if isinstance(q_audio, (dict, list)) and q_audio else None
    )

    if passage_id and passage_id in passages_catalog:
        p_cat = passages_catalog[passage_id]
        if not (isinstance(p_title, str) and p_title.strip()):
            p_title = p_cat.get("title") or p_cat.get("passageTitle")
        if not (isinstance(p_lead, str) and p_lead.strip()):
            p_lead = p_cat.get("lead") or p_cat.get("passageLead") or p_cat.get("groupLead")
        if not (isinstance(p_text, str) and p_text.strip()):
            p_text = p_cat.get("text") or p_cat.get("passageText") or p_cat.get("description")
        if p_audio is None and isinstance(p_cat.get("audio"), (dict, list)) and p_cat.get("audio"):
            p_audio = p_cat.get("audio")
        raw_doc = p_doc or p_cat.get("richDoc") or p_cat.get("passageRichDoc")
        if isinstance(raw_doc, dict):
            cleaned_doc = _strip_empty_text_nodes(raw_doc)
            plain_doc = project(cleaned_doc, [])
            norm_doc = unicodedata.normalize("NFC", plain_doc)
            norm_text = unicodedata.normalize("NFC", str(p_text or ""))
            if (
                not (isinstance(p_text, str) and p_text.strip())
                or norm_doc == norm_text
                or norm_doc.strip() == norm_text.strip()
            ):
                p_doc = cleaned_doc
                p_text = plain_doc
            elif p_doc is raw_doc:
                p_doc = None
    elif p_doc is not None:
        plain_doc = project(p_doc, [])
        norm_doc = unicodedata.normalize("NFC", plain_doc)
        norm_text = unicodedata.normalize("NFC", str(p_text or ""))
        if (
            isinstance(p_text, str)
            and p_text.strip()
            and norm_doc != norm_text
            and norm_doc.strip() != norm_text.strip()
        ):
            p_doc = None
        else:
            p_text = plain_doc

    clean_title = p_title.strip() if isinstance(p_title, str) and p_title.strip() else None
    clean_lead = p_lead.strip() if isinstance(p_lead, str) and p_lead.strip() else None
    clean_text = p_text if isinstance(p_text, str) and p_text.strip() else None
    if clean_lead:
        norm_lead = unicodedata.normalize("NFC", clean_lead)
        if (clean_title and norm_lead == unicodedata.normalize("NFC", clean_title)) or (
            clean_text and norm_lead == unicodedata.normalize("NFC", clean_text.strip())
        ):
            clean_lead = None
    if passage_id == "exam-listening" and not (
        clean_title or clean_lead or clean_text or p_doc is not None
    ):
        return None
    if not (clean_title or clean_lead or clean_text or p_doc is not None or p_audio is not None):
        return None
    if dedup_key is not None:
        rendered_passages.add(dedup_key)
    return {
        "title": clean_title,
        "lead": clean_lead,
        "text": clean_text,
        "richDoc": p_doc,
        "audio": p_audio,
    }


def format_points_vi(p100: int) -> str:
    if p100 % 100 == 0:
        return f"{p100 // 100} điểm"
    text = f"{p100 / 100:.2f}".rstrip("0").rstrip(".")
    return text.replace(".", ",") + " điểm"


def question_points_p100(question: dict[str, Any]) -> int:
    raw_pts = question.get("points")
    if raw_pts is not None and not isinstance(raw_pts, bool):
        try:
            val = float(raw_pts)
            if math.isfinite(val) and val > 0:
                return round(val * 100)
        except (TypeError, ValueError):
            pass
    raw_q4 = question.get("pointsQ4")
    if isinstance(raw_q4, (int, float)) and not isinstance(raw_q4, bool) and raw_q4 > 0:
        return round(float(raw_q4) * 25)
    return 0


def build_choice_track_plan(
    questions: list[dict[str, Any]], matrix: Any = None
) -> dict[str, Any] | None:
    resolved_groups = exam_choice_groups(questions, matrix)
    tracks: list[tuple[str, str]] = []
    seen_tracks: dict[str, str] = {}
    track_p100: dict[str, int] = {}
    common_p100 = 0
    has_common = False
    for q, grp_val in zip(questions, resolved_groups, strict=True):
        grp = unicodedata.normalize("NFC", str(grp_val or "")).strip()
        p100 = question_points_p100(q)
        if grp:
            key = grp.casefold()
            if key not in seen_tracks:
                seen_tracks[key] = grp
                tracks.append((key, grp))
            track_p100[key] = track_p100.get(key, 0) + p100
        else:
            has_common = True
            common_p100 += p100
    if not tracks:
        return None
    return {
        "has_common": has_common,
        "common_p100": common_p100,
        "tracks": tracks,
        "track_index": {key: idx for idx, (key, _) in enumerate(tracks, 1)},
        "track_names": seen_tracks,
        "track_p100": track_p100,
        "question_groups": resolved_groups,
    }


def resolve_linked_data_labels(exam: dict[str, Any]) -> tuple[str, str, tuple[str, str]]:
    """Lấy tiêu đề bảng và biểu đồ số liệu từ đề thi; tránh nhãn cứng gây hiểu nhầm."""
    raw_meta = exam.get("dataMeta")
    meta: dict[str, Any] = raw_meta if isinstance(raw_meta, dict) else {}
    raw_title = (
        exam.get("dataTitle")
        or exam.get("dataCaption")
        or exam.get("linkedDataTitle")
        or exam.get("tableTitle")
        or meta.get("title")
    )
    custom_title = str(raw_title or "").strip()
    table_title = custom_title or "Bảng 1. Bảng số liệu"
    raw_chart = (
        exam.get("dataChartTitle")
        or exam.get("dataFigureCaption")
        or exam.get("chartCaption")
        or meta.get("chartCaption")
    )
    chart_caption = str(raw_chart or "").strip()
    if not chart_caption:
        chart_caption = f"Biểu đồ minh họa ({custom_title})" if custom_title else "Biểu đồ số liệu"
    raw_headers = exam.get("dataHeaders") or meta.get("headers")
    if isinstance(raw_headers, (list, tuple)) and len(raw_headers) >= 2:
        col_headers = (
            str(raw_headers[0] or "Mục").strip() or "Mục",
            str(raw_headers[1] or "Giá trị").strip() or "Giá trị",
        )
    else:
        col_headers = ("Mục", "Giá trị")
    return table_title, chart_caption, col_headers


def format_option_verdict_text(idx: int, verdict: Any, *, q_type: str = "mcq") -> str:
    """Chuẩn hóa nhãn nhận định từng phương án/ý để hiển thị thống nhất trên Word/HTML/LaTeX."""
    norm_type = normalize_question_type(q_type)
    prefix = f"{chr(97 + idx)})" if norm_type == "truefalse" else f"{chr(65 + idx)}:"
    state_labels = {"correct": "Đúng", "incorrect": "Sai", "unknown": "Chưa rõ"}
    if isinstance(verdict, dict):
        opt = str(verdict.get("option") or verdict.get("label") or chr(65 + idx)).strip()
        raw_text = str(
            verdict.get("verdict")
            or verdict.get("reason")
            or verdict.get("note")
            or ("Đúng" if verdict.get("correct") is True else "")
        ).strip()
        mapped = state_labels.get(raw_text.casefold(), raw_text)
        return f"{opt}: {mapped}" if mapped else opt
    if isinstance(verdict, bool):
        return f"{chr(97 + idx)}) {'Đúng' if verdict else 'Sai'}"
    text = str(verdict or "").strip()
    mapped = state_labels.get(text.casefold())
    if mapped:
        return f"{prefix} {mapped}"
    return text


def field_inputs(exam, teacher):
    header_keys = (
        "title",
        "school",
        "instructions",
        "subject",
        "grade",
        "department",
        "teacherTeam",
        "teacher_team",
        "examPeriod",
        "exam_period",
        "academicYear",
        "academic_year",
        "officialLabel",
        "official_label",
    )
    yield from ((str(exam.get(k) or ""), None, None) for k in header_keys if exam.get(k))
    layout = exam.get("layout")
    if isinstance(layout, dict):
        for lk in ("officialLabel", "official_label", "headerText", "footerText"):
            if layout.get(lk):
                yield str(layout.get(lk)), None, None
    yield exam.get("quote", {}).get("text", ""), None, None
    if any(uses_table(q) for q in exam["questions"]):
        table_title, chart_caption, col_headers = resolve_linked_data_labels(exam)
        yield chart_caption, None, None
        yield table_title, None, None
        yield col_headers[0], None, None
        yield col_headers[1], None, None
        raw_data = exam.get("data")
        if isinstance(raw_data, list):
            for row in raw_data:
                if isinstance(row, dict):
                    label = row.get("label", "")
                    if isinstance(label, str) and label:
                        yield label, None, None
                    elif label is not None and not isinstance(label, str):
                        yield str(label), None, None
    passages_catalog = build_passages_catalog(exam)
    rendered_passages: set[str] = set()
    for q in exam["questions"]:
        passage = resolve_question_passage(q, passages_catalog, rendered_passages)
        if passage is not None:
            if passage["title"]:
                yield passage["title"], None, None
            if passage["lead"]:
                yield passage["lead"], None, None
            if passage["text"] or passage["richDoc"] is not None:
                yield passage["text"] or "", passage["richDoc"], None
        yield q.get("stem", ""), q.get("richDoc"), q.get("runs")
        q_type = normalize_question_type(q.get("type"))
        for i, text in enumerate(q.get("options", [])):
            docs = q.get("optionDocs") or []
            clean_opt, clean_doc = strip_option_label_prefix(
                text, docs[i] if i < len(docs) else None, q_type=q_type
            )
            yield clean_opt, clean_doc, None
        for image in [*(q.get("images") or []), q.get("figure")]:
            if isinstance(image, dict):
                yield image.get("caption") or "", None, None
        for table in q.get("tables", []):
            cap = str(table.get("caption") or table.get("title") or "").strip()
            if cap:
                yield cap, None, None
            headers = table.get("headers")
            if isinstance(headers, list):
                for h in headers:
                    yield str(h or ""), None, None
            for row in table["rows"]:
                for cell in row:
                    if isinstance(cell, dict):
                        if cell.get("caption"):
                            yield cell["caption"], None, None
                        if cell.get("type") == "doc":
                            clean_cell = _strip_empty_text_nodes(cell)
                            yield project(clean_cell, []), clean_cell, None
                    else:
                        yield cell, None, None
        if teacher:
            yield saved_answer_label(q), None, None
            if q_type == "short":
                yield _short_answer_display(q), None, None
            yield q.get("explanation", ""), q.get("explanationDoc"), None
            for step_text, step_doc in solution_step_fields(q):
                yield step_text, step_doc, None
            yield from ((r.get("text", ""), r.get("richDoc"), None) for r in q.get("rubric", []))
            for ev in q.get("evidence") or ():
                if isinstance(ev, dict):
                    quote = ev.get("quote")
                    if isinstance(quote, str) and quote.strip():
                        yield quote, None, None
            ind_check = q.get("independentCheck")
            if isinstance(ind_check, dict):
                ind_ans = ind_check.get("answer")
                if isinstance(ind_ans, str) and ind_ans.strip():
                    yield ind_ans, None, None
                ind_sol = ind_check.get("solution") or ind_check.get("explanation")
                if isinstance(ind_sol, str) and ind_sol.strip():
                    yield ind_sol, None, None
                ind_reason = ind_check.get("reason")
                if isinstance(ind_reason, str) and ind_reason.strip():
                    yield ind_reason, None, None
                verdicts = ind_check.get("optionVerdicts")
                if isinstance(verdicts, list):
                    q_type = normalize_question_type(q.get("type"))
                    for v_idx, v in enumerate(verdicts):
                        if v is not None and str(v).strip():
                            yield format_option_verdict_text(v_idx, v, q_type=q_type), None, None


def uses_table(question):
    return question.get("dataLinked") is True or question.get("rule") in {"max", "difference"}


def data_chart(exam):
    data = exam.get("data")
    if not isinstance(data, list) or not 1 <= len(data) <= 100:
        raise AIError("missing_data", "Câu liên kết Bảng 1 cần từ 1 đến 100 dòng dữ kiện.")
    for row in data:
        if (
            not isinstance(row, dict)
            or not isinstance(row.get("label"), str)
            or type(row.get("value")) not in {int, float}
            or not 0 <= row["value"] <= 1e12
            or not math.isfinite(row["value"])
        ):
            raise AIError("invalid_table", "Nhãn hoặc số liệu Bảng 1 chưa hợp lệ.")
    return {"dataChart": [{"label": r["label"], "value": r["value"]} for r in data]}


def normalize_image_transform(
    attrs: dict[str, Any] | None,
) -> tuple[float, float, float, float, int]:
    """Chuẩn hóa thông số che hình (crop 0..85%) và góc xoay (0..359°) khớp trình duyệt."""
    a = attrs if isinstance(attrs, dict) else {}

    def _clamp_pct(val: Any) -> float:
        if isinstance(val, bool) or not isinstance(val, (int, float)):
            return 0.0
        f = float(val)
        if not math.isfinite(f):
            return 0.0
        return round(max(0.0, min(85.0, f)), 1)

    ct = _clamp_pct(a.get("cropTop"))
    cr = _clamp_pct(a.get("cropRight"))
    cb = _clamp_pct(a.get("cropBottom"))
    cl = _clamp_pct(a.get("cropLeft"))
    if cl + cr > 85.0:
        cr = max(0.0, round(85.0 - cl, 1))
        if cl + cr > 85.0:
            cl = max(0.0, round(85.0 - cr, 1))
    if ct + cb > 85.0:
        cb = max(0.0, round(85.0 - ct, 1))
        if ct + cb > 85.0:
            ct = max(0.0, round(85.0 - cb, 1))
    raw_rot = a.get("rotate")
    if (
        isinstance(raw_rot, (int, float))
        and not isinstance(raw_rot, bool)
        and math.isfinite(float(raw_rot))
    ):
        rot = int(round(float(raw_rot))) % 360
    else:
        rot = 0
    return ct, cr, cb, cl, rot


def image_bytes_transformed(
    data: Any,
    attrs: dict[str, Any] | None = None,
    width_px: Any = None,
) -> tuple[bytes, int, int, float | None]:
    """Giải mã ảnh nhúng và áp dụng cắt (che hình) + xoay bằng Pillow cho bản xuất Word/PDF."""
    if (
        not isinstance(data, str)
        or len(data) > 20 * 1024 * 1024
        or not re.fullmatch(r"data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+", data)
    ):
        raise AIError("invalid_image", "Chỉ xuất ảnh PNG/JPEG/WebP nhúng trong đề, tối đa 15 MB.")
    ct, cr, cb, cl, rot = normalize_image_transform(attrs)
    try:
        raw = base64.b64decode(data.split(",", 1)[1], validate=True)
        if len(raw) > 15 * 1024 * 1024:
            raise ValueError
        with Image.open(io.BytesIO(raw), formats=("PNG", "JPEG", "WEBP")) as image:
            if image.width * image.height > 20_000_000 or getattr(image, "n_frames", 1) != 1:
                raise ValueError
            image = ImageOps.exif_transpose(image)
            image.thumbnail((2560, 2560))
            if ct or cr or cb or cl:
                w0, h0 = image.size
                x0 = int(round(w0 * cl / 100.0))
                y0 = int(round(h0 * ct / 100.0))
                x1 = max(x0 + 1, min(w0, int(round(w0 * (100.0 - cr) / 100.0))))
                y1 = max(y0 + 1, min(h0, int(round(h0 * (100.0 - cb) / 100.0))))
                image = image.crop((x0, y0, x1, y1))
            pre_w, pre_h = image.size
            eff_w: float | None = None
            if (
                isinstance(width_px, (int, float))
                and not isinstance(width_px, bool)
                and math.isfinite(float(width_px))
                and 48 <= float(width_px) <= 680
            ):
                fw = float(width_px)
                if rot:
                    fh = fw * (pre_h / max(1, pre_w))
                    rad = math.radians(rot)
                    eff_w = min(680.0, fw * abs(math.cos(rad)) + fh * abs(math.sin(rad)))
                else:
                    eff_w = fw
            if rot:
                rgba = image.convert("RGBA")
                image = rgba.rotate(
                    -rot,
                    expand=True,
                    resample=Image.Resampling.BICUBIC,
                    fillcolor=(255, 255, 255, 0),
                )
            elif image.mode not in {"RGB", "RGBA"}:
                image = image.convert("RGBA")
            out = io.BytesIO()
            image.save(out, format="PNG")
            return out.getvalue(), image.width, image.height, eff_w
    except (ValueError, OSError, binascii.Error, Image.DecompressionBombError):
        raise AIError(
            "invalid_image", "Ảnh hỏng, ảnh động hoặc vượt 20 triệu pixel; chưa xuất tệp."
        ) from None


def image_bytes(data):
    binary, width, height, _ = image_bytes_transformed(data)
    return binary, width, height


def watermark_image_bytes(data: Any, *, fade_alpha: float = 0.16) -> tuple[bytes, int, int]:
    """Xác thực ảnh hình mờ PNG/JPEG/WebP qua Pillow và tạo bản PNG an toàn."""
    if (
        not isinstance(data, str)
        or len(data) > 20 * 1024 * 1024
        or not re.fullmatch(r"data:image/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+", data)
    ):
        raise AIError(
            "invalid_image",
            "Chỉ hỗ trợ ảnh hình mờ định dạng PNG hoặc JPEG (hoặc WebP) hợp lệ.",
        )
    try:
        raw = base64.b64decode(data.split(",", 1)[1], validate=True)
        if len(raw) > 15 * 1024 * 1024:
            raise ValueError
        with Image.open(io.BytesIO(raw), formats=("PNG", "JPEG", "WEBP")) as image:
            if image.width * image.height > 20_000_000 or getattr(image, "n_frames", 1) != 1:
                raise ValueError
            image = ImageOps.exif_transpose(image)
            image.thumbnail((1200, 1200))
            rgba = image.convert("RGBA")
            if 0.0 < fade_alpha < 1.0:
                alpha = rgba.getchannel("A").point(lambda px: int(px * fade_alpha))
                rgba.putalpha(alpha)
            out = io.BytesIO()
            rgba.save(out, format="PNG")
            return out.getvalue(), rgba.width, rgba.height
    except (ValueError, OSError, binascii.Error, Image.DecompressionBombError):
        raise AIError(
            "invalid_image", "Ảnh hình mờ PNG/JPEG/WebP bị hỏng hoặc vượt giới hạn cho phép."
        ) from None


def export_inputs(exam, teacher):
    if len(exam["questions"]) > 300 or len(json.dumps(exam, ensure_ascii=False)) > 25_000_000:
        raise AIError("export_limit", "Đề vượt giới hạn 300 câu hoặc 25 MB.")
    formulas = []
    node_count = 0

    def collect(n, depth=0):
        nonlocal node_count
        node_count += 1
        if node_count > 50000 or depth > 64:
            raise AIError("export_limit", "Rich document lồng quá sâu.")
        if n.get("type") == "mathInline":
            latex = node_attrs(n).get("latex")
            if isinstance(latex, str) and latex.strip():
                formulas.append(latex)
        elif n.get("type") == "image":
            attrs = node_attrs(n)
            formulas.extend(
                v for is_math, v in math_parts(attrs.get("alt") or attrs.get("caption")) if is_math
            )
        elif n.get("type") == "text":
            formulas.extend(value for is_math, value in math_parts(n.get("text") or "") if is_math)
        for child in n.get("content") or []:
            collect(child, depth + 1)

    for text, doc, runs in field_inputs(exam, teacher):
        collect(field_document(text, doc, runs))
    for q in exam["questions"]:
        formulas.extend(f["latex"] for f in q.get("formulas", []))
    figures = [data_chart(exam)] if any(uses_table(q) for q in exam["questions"]) else []
    for q in exam["questions"]:
        if isinstance(q.get("figure"), dict):
            figures.append(q["figure"])
        raw_figs = q.get("figures")
        if isinstance(raw_figs, list):
            figures.extend(fig for fig in raw_figs if isinstance(fig, dict))
    return formulas, figures


_STUDENT_TOP_STRIP_KEYS: tuple[str, ...] = (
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
_STUDENT_STRIP_KEYS: tuple[str, ...] = (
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
    "variantOptionNote",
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


def _sanitize_exam_for_student(exam: dict[str, Any]) -> dict[str, Any]:
    """Tạo bản sao đề thi đã xóa sạch đáp án, lời giải, ghi chú, barem và `independentCheck`."""
    copied = dict(exam)
    for top_key in _STUDENT_TOP_STRIP_KEYS:
        copied.pop(top_key, None)
    sanitized_questions: list[Any] = []
    for item in exam.get("questions") or []:
        if not isinstance(item, dict):
            sanitized_questions.append(item)
            continue
        q_copy = dict(item)
        for key in _STUDENT_STRIP_KEYS:
            q_copy.pop(key, None)
        sanitized_questions.append(q_copy)
    copied["questions"] = sanitized_questions
    return copied


def _resolve_header_config(
    exam: dict[str, Any], header_config: dict[str, Any] | None
) -> dict[str, Any]:
    raw_layout = exam.get("layout")
    layout: dict[str, Any] = raw_layout if isinstance(raw_layout, dict) else {}
    raw_layout_hc = layout.get("headerConfig")
    layout_hc: dict[str, Any] = raw_layout_hc if isinstance(raw_layout_hc, dict) else {}
    return {
        **layout_hc,
        **(header_config if isinstance(header_config, dict) else {}),
    }


def exam_header_settings(
    exam: dict[str, Any], header_config: dict[str, Any] | None = None
) -> tuple[bool, bool, str, str, str]:
    """Dùng chung quy tắc đầu đề cho Word, PDF và HTML; không tự chèn tên trường mặc định."""
    cfg = resolve_exam_paper_config(exam, header_config)
    return (
        cfg["official"],
        cfg["suppress_admin"],
        cfg["department"],
        cfg["school"],
        cfg["variant_code"],
    )


def header_font_sizes(body_size: Any = 15) -> tuple[float, float, float]:
    """Cỡ chữ đầu đề (tiêu đề, metadata, đối tượng nhận) tỷ lệ theo cỡ chữ văn bản."""
    try:
        size = float(body_size)
    except (TypeError, ValueError):
        size = 15.0
    if not math.isfinite(size):
        size = 15.0
    size = min(22.0, max(10.0, size))
    return max(16.0, size + 1), max(11.0, size - 2), max(11.0, size - 3)


_OPT_FRAC_RE = re.compile(r"\\(?:d|t)?frac\{([^{}]*)\}\{([^{}]*)\}")
_OPT_SQRT_RE = re.compile(r"\\sqrt(?:\[[^\[\]]*\])?\{([^{}]*)\}")
_OPT_SYMBOL_RE = re.compile(
    r"\\(?:infty|alpha|beta|gamma|delta|epsilon|varepsilon|theta|lambda|mu|pi|sigma|varphi|phi|psi|omega|"
    r"Delta|Gamma|Theta|Lambda|Sigma|Phi|Psi|Omega|le|leq|ge|geq|ne|neq|pm|mp|times|cdot|div|approx|"
    r"equiv|in|notin|subset|subseteq|supset|supseteq|cup|cap|emptyset|varnothing|forall|exists|to|"
    r"rightarrow|leftarrow|leftrightarrow|Rightarrow|Leftarrow|Leftrightarrow|implies|iff|perp|parallel|"
    r"angle|triangle|prime)\b"
)
_OPT_WRAP_CMD_RE = re.compile(
    r"\\(?:left|right|big|Big|bigg|Bigg|mathrm|mathbf|mathit|mathbb|mathsf|text|operatorname|displaystyle)\b"
)


def estimate_option_visual_length(text: Any) -> int:
    """Ước lượng độ rộng hiển thị của phương án toán để chia 4/2/1 cột chính xác hơn."""
    raw = str(text or "").strip()
    if not raw:
        return 0
    vis = raw.replace("$$", "").replace("$", "")
    vis = vis.replace(r"\(", "").replace(r"\)", "").replace(r"\[", "").replace(r"\]", "")
    for _ in range(3):
        next_vis = _OPT_FRAC_RE.sub(
            lambda m: "x" * max(len(m.group(1).strip()), len(m.group(2).strip()), 1) + "/",
            vis,
        )
        next_vis = _OPT_SQRT_RE.sub(lambda m: "√" + m.group(1).strip(), next_vis)
        if next_vis == vis:
            break
        vis = next_vis
    vis = _OPT_SYMBOL_RE.sub("x", vis)
    vis = _OPT_WRAP_CMD_RE.sub("", vis)
    vis = re.sub(r"\\[,;:!\s]", "", vis)
    vis = vis.replace("{", "").replace("}", "")
    vis = re.sub(r"\s+", " ", vis).strip()
    return len(vis)


def choose_mcq_columns(
    options: list[str] | Any,
    docs: list[Any] | Any = None,
    *,
    mcq_layout: str = "auto",
    mcq_columns: int = 1,
) -> int:
    """Chọn số cột dàn phương án trắc nghiệm (4, 2 hoặc 1) bảo toàn độ dễ đọc."""
    if not isinstance(options, list) or len(options) != 4:
        return 1
    if mcq_layout == "fixed":
        return 4 if mcq_columns == 4 else (2 if mcq_columns == 2 else 1)
    if mcq_layout != "auto":
        return 1
    docs_list = docs if isinstance(docs, list) else []
    stripped_options = [strip_option_label_prefix(opt, q_type="mcq")[0] for opt in options]
    for idx, opt in enumerate(stripped_options):
        text = opt.strip()
        if "\n" in text:
            return 1
        doc = docs_list[idx] if idx < len(docs_list) else None
        if isinstance(doc, dict):
            if len(doc.get("content") or []) > 1:
                return 1
            raw_json = json.dumps(doc, ensure_ascii=False)
            if '"table"' in raw_json or '"image"' in raw_json or '"codeBlock"' in raw_json:
                return 1
    max_len = max((estimate_option_visual_length(opt) for opt in stripped_options), default=0)
    if max_len <= 15:
        return 4
    if max_len <= 38:
        return 2
    return 1


class WordWriter:
    def __init__(
        self,
        exam,
        teacher,
        chrome,
        is_draft: bool = False,
        draft_warnings: list[dict[str, Any]] | None = None,
        *,
        header_config: dict[str, Any] | None = None,
        rendered_assets: dict[str, Any] | None = None,
    ):
        self.teacher = bool(teacher)
        self.exam = exam if self.teacher else _sanitize_exam_for_student(exam)
        self.is_draft = bool(is_draft) if self.teacher else False
        self.draft_warnings = normalize_draft_warnings(draft_warnings) if self.teacher else []
        formulas, figures = export_inputs(self.exam, self.teacher)
        self.assets = (
            rendered_assets
            if rendered_assets is not None
            else render_assets(formulas, figures, chrome)
        )
        self.figure_at = 0
        self.doc = Document()
        zoom = self.doc.settings.element.find(qn("w:zoom"))
        if zoom is not None:
            zoom.set(qn("w:percent"), "100")
        section = self.doc.sections[0]
        layout = self.exam.get("layout") or {}
        self.header_config = _resolve_header_config(self.exam, header_config)
        self.paper_cfg = resolve_exam_paper_config(self.exam, header_config)
        width, height, margins, page_color = effective_page_geometry(
            layout, self.paper_cfg, page_geometry
        )
        section.orientation = WD_ORIENT.LANDSCAPE if width > height else WD_ORIENT.PORTRAIT
        section.page_width, section.page_height = Mm(width), Mm(height)
        section.top_margin, section.right_margin, section.bottom_margin, section.left_margin = map(
            Mm, margins
        )
        if page_color.lower() != "#ffffff":
            background = OxmlElement("w:background")
            background.set(qn("w:color"), page_color[1:])
            self.doc._element.insert(0, background)
            self.doc.settings.element.append(OxmlElement("w:displayBackgroundShape"))
        font = layout.get("font") if layout.get("font") in FONTS else "Times New Roman"
        size = float(self.paper_cfg["font_size"])
        line_height: float | None = self.paper_cfg["line_height"]
        self.font_name = font
        self.font_size = size
        self.content_width_mm = max(100.0, float(width) - float(margins[1]) - float(margins[3]))
        self.official_header = bool(self.paper_cfg["official"])
        self.suppress_admin_header = bool(self.paper_cfg["suppress_admin"])
        self.header_department = str(self.paper_cfg["department"])
        self.header_school = str(self.paper_cfg["school"])
        self.variant_code = str(self.paper_cfg["variant_code"])
        self.header_variant = self.variant_code
        self.header_title_size, self.header_meta_size, self.header_role_size = header_font_sizes(
            size
        )
        self.mcq_columns = (
            4 if layout.get("mcqColumns") == 4 else (2 if layout.get("mcqColumns") == 2 else 1)
        )
        raw_mcq_layout = str(layout.get("mcqLayout") or "").strip().lower()
        self.mcq_layout = raw_mcq_layout or ("fixed" if self.mcq_columns > 1 else "single")
        raw_sol_mode = str(layout.get("solutionMode") or "both").strip().lower()
        self.solution_mode = raw_sol_mode if raw_sol_mode in {"short", "steps", "both"} else "both"
        self._apply_page_chrome(section, layout)
        for name in (
            "Normal",
            "Title",
            "Heading 1",
            "Heading 2",
            "Heading 3",
            "List Bullet",
            "List Number",
        ):
            style = self.doc.styles[name]
            style.font.name, style.font.size = (
                font,
                Pt(size if name not in {"Title", "Heading 1"} else size + 2),
            )
            style.font.color.rgb = RGBColor(0, 0, 0)
            style.paragraph_format.space_before = Pt(0)
            style.paragraph_format.space_after = Pt(
                2 if self.paper_cfg["preset"] != "classic" else 3
            )
            if line_height is not None and name in {"Normal", "List Bullet", "List Number"}:
                style.paragraph_format.line_spacing = line_height
        for border in self.doc.styles.element.findall(".//" + qn("w:pBdr")):
            border.getparent().remove(border)
        self.num_id = (
            max(
                int(n.get(qn("w:numId")))
                for n in self.doc.part.numbering_part.element.findall(qn("w:num"))
            )
            + 1
        )

    @staticmethod
    def _append_field(paragraph, field_name: str) -> None:
        for kind, text in (("begin", None), ("instr", f" {field_name} "), ("separate", None)):
            r = paragraph.add_run()
            if kind == "instr":
                instr = OxmlElement("w:instrText")
                instr.set(qn("xml:space"), "preserve")
                instr.text = text
                r._r.append(instr)
            else:
                fc = OxmlElement("w:fldChar")
                fc.set(qn("w:fldCharType"), kind)
                r._r.append(fc)
        paragraph.add_run("1")
        r_end = paragraph.add_run()
        fc_end = OxmlElement("w:fldChar")
        fc_end.set(qn("w:fldCharType"), "end")
        r_end._r.append(fc_end)

    def _apply_page_chrome(self, section, layout: dict[str, Any]) -> None:
        header_text = str(layout.get("headerText") or "").strip()
        footer_text = str(layout.get("footerText") or "").strip()
        show_pages = layout.get("showPageNumbers") is not False
        if not footer_text and self.paper_cfg.get("show_running_footer") and self.variant_code:
            footer_text = f"Mã đề {self.variant_code}"
        watermark = str(layout.get("watermarkText") or "").strip()
        watermark_image = layout.get("watermarkImage")
        has_wm_image = isinstance(watermark_image, str) and bool(watermark_image.strip())

        if header_text or watermark or has_wm_image:
            section.header.is_linked_to_previous = False
            hp = section.header.paragraphs[0]
            used_first = False
            if header_text:
                hp.alignment = WD_ALIGN_PARAGRAPH.RIGHT
                hp.add_run(header_text).font.size = Pt(10)
                used_first = True
            if watermark:
                wp = section.header.add_paragraph() if used_first else hp
                used_first = True
                wp.alignment = WD_ALIGN_PARAGRAPH.CENTER
                escaped_wm = xml_escape(watermark[:80], {'"': "&quot;", "'": "&apos;"})
                pict_xml = (
                    '<w:pict xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
                    ' xmlns:v="urn:schemas-microsoft-com:vml"'
                    ' xmlns:o="urn:schemas-microsoft-com:office:office">'
                    '<v:shape id="MachWatermark" o:spid="_x0000_s2049" '
                    'style="position:absolute;margin-left:0;margin-top:0;width:468pt;height:140pt;'
                    "rotation:315;z-index:-251654144;mso-position-horizontal:center;"
                    "mso-position-horizontal-relative:margin;mso-position-vertical:center;"
                    'mso-position-vertical-relative:margin" '
                    'fillcolor="#d8d8d8" stroked="f">'
                    f'<v:textpath style="font-family:&quot;Times New Roman&quot;;font-size:1pt" '
                    f'string="{escaped_wm}"/>'
                    "</v:shape></w:pict>"
                )
                r = wp.add_run()
                r._r.append(parse_xml(pict_xml))
            if has_wm_image:
                wm_bytes, wm_w, wm_h = watermark_image_bytes(watermark_image, fade_alpha=0.16)
                wp_img = section.header.add_paragraph() if used_first else hp
                wp_img.alignment = WD_ALIGN_PARAGRAPH.CENTER
                scale = min(3.4 / max(1, wm_w), 1.6 / max(1, wm_h), 1 / 96)
                shape = wp_img.add_run().add_picture(
                    io.BytesIO(wm_bytes),
                    width=Inches(max(0.4, wm_w * scale)),
                    height=Inches(max(0.4, wm_h * scale)),
                )
                shape._inline.docPr.set("descr", "Hình mờ đề thi")

        if footer_text or show_pages:
            section.footer.is_linked_to_previous = False
            fp = section.footer.paragraphs[0]
            fp.alignment = (
                WD_ALIGN_PARAGRAPH.RIGHT
                if show_pages and not footer_text
                else (WD_ALIGN_PARAGRAPH.CENTER)
            )
            if footer_text:
                fr = fp.add_run(footer_text + ("   |   " if show_pages else ""))
                fr.font.size = Pt(10)
            if show_pages:
                fp.add_run("Trang ").font.size = Pt(10)
                self._append_field(fp, "PAGE")
                fp.add_run(" / ").font.size = Pt(10)
                self._append_field(fp, "NUMPAGES")

    def inline(self, p, node, bold=False):
        kind = node["type"]
        if kind == "hardBreak":
            p.add_run().add_break()
            return
        if kind == "mathInline":
            latex = node_attrs(node).get("latex")
            if isinstance(latex, str) and latex.strip():
                p._p.append(parse_xml(ET.tostring(omml(self.assets["math"][latex]))))
            return
        if kind == "image":
            attrs = node_attrs(node)
            src = attrs.get("src") or attrs.get("data")
            caption = str(attrs.get("alt") or attrs.get("caption") or "").strip()
            binary, width, height, eff_w = image_bytes_transformed(
                src, attrs=attrs, width_px=attrs.get("width")
            )
            p_el = getattr(p, "_p", None)
            parent_el = p_el.getparent() if p_el is not None else None
            in_cell = parent_el is not None and parent_el.tag == qn("w:tc")
            if in_cell:
                parent_w = getattr(getattr(p, "_parent", None), "width", None)
                max_w = (
                    min(2.4, max(0.8, parent_w / 914400.0 - 0.15))
                    if isinstance(parent_w, int) and parent_w > 0
                    else 2.4
                )
            else:
                max_w = min(6.85, self.content_width_mm / 25.4)
            if eff_w is not None:
                target_w = min(max_w, eff_w / 96.0)
                scale = min(target_w / max(1, width), 4.5 / max(1, height))
            else:
                scale = min(max_w / max(1, width), 3.2 / max(1, height), 1 / 96)
            shape = p.add_run().add_picture(
                io.BytesIO(binary),
                width=Inches(max(0.05, width * scale)),
                height=Inches(max(0.05, height * scale)),
            )
            shape._inline.docPr.set("descr", caption or "Hình câu hỏi")
            return
        if kind != "text":
            raise AIError("unsupported_document", "Nút trong dòng chưa xuất được: " + str(kind))
        marks = node.get("marks") or []
        for is_math, value in math_parts(node.get("text") or ""):
            if is_math:
                p._p.append(parse_xml(ET.tostring(omml(self.assets["math"][value]))))
                continue
            for is_code, chunk_text in inline_code_parts(value.replace(r"\$", "$")):
                run = p.add_run(chunk_text)
                if is_code:
                    run.font.name = "Consolas"
                _apply_run_marks(p, run, marks, bold)

    def numbered(self, start, bullet):
        root = self.doc.part.numbering_part.element
        number = self.num_id
        self.num_id += 1
        abstract = OxmlElement("w:abstractNum")
        abstract.set(qn("w:abstractNumId"), str(number + 100))
        lvl = OxmlElement("w:lvl")
        lvl.set(qn("w:ilvl"), "0")
        for name, value in (
            ("start", start),
            ("numFmt", "bullet" if bullet else "decimal"),
            ("lvlText", "•" if bullet else "%1."),
        ):
            prop = OxmlElement("w:" + name)
            prop.set(qn("w:val"), str(value))
            lvl.append(prop)
        abstract.append(lvl)
        first_num = root.find(qn("w:num"))
        root.insert(root.index(first_num) if first_num is not None else len(root), abstract)
        num = OxmlElement("w:num")
        num.set(qn("w:numId"), str(number))
        aid = OxmlElement("w:abstractNumId")
        aid.set(qn("w:val"), str(number + 100))
        num.append(aid)
        root.append(num)
        return number

    def blocks(
        self, container, nodes, prefix="", bold=False, list_id=None, indent=0, justify=False
    ):
        first = True
        for node in nodes:
            kind, attrs = node["type"], node_attrs(node)
            if kind in {"paragraph", "heading"}:
                p = (
                    container.add_paragraph(style="Heading " + str(heading_level(attrs)))
                    if kind == "heading"
                    else container.add_paragraph()
                )
                raw_align = attrs.get("textAlign")
                default_align = (
                    WD_ALIGN_PARAGRAPH.JUSTIFY
                    if justify and not indent and container is self.doc
                    else WD_ALIGN_PARAGRAPH.LEFT
                )
                p.alignment = ALIGN.get(
                    raw_align if isinstance(raw_align, str) else "", default_align
                )
                if indent:
                    p.paragraph_format.left_indent = Mm(7 * indent)
                for key, prop in (
                    ("indentLeft", "left_indent"),
                    ("indentRight", "right_indent"),
                    ("firstLine", "first_line_indent"),
                ):
                    value = attrs.get(key)
                    if (
                        isinstance(value, (int, float))
                        and not isinstance(value, bool)
                        and math.isfinite(value)
                    ):
                        setattr(p.paragraph_format, prop, Pt(max(-120, min(240, value)) * 0.75))
                for key, prop in (("spaceBefore", "space_before"), ("spaceAfter", "space_after")):
                    value = attrs.get(key)
                    if (
                        isinstance(value, (int, float))
                        and not isinstance(value, bool)
                        and math.isfinite(value)
                    ):
                        setattr(p.paragraph_format, prop, Pt(max(0, min(96, value)) * 0.75))
                value = attrs.get("lineHeight")
                if (
                    isinstance(value, (int, float))
                    and not isinstance(value, bool)
                    and math.isfinite(value)
                ):
                    p.paragraph_format.line_spacing = max(1, min(3, value))
                for key, prop in (
                    ("keepNext", "keep_with_next"),
                    ("keepLines", "keep_together"),
                    ("widowControl", "widow_control"),
                    ("breakBefore", "page_break_before"),
                ):
                    if attrs.get(key) is not None:
                        setattr(p.paragraph_format, prop, bool(attrs[key]))
                if first and prefix:
                    p.add_run(prefix).bold = True
                if list_id is not None and first:
                    num = p._p.get_or_add_pPr().get_or_add_numPr()
                    num.get_or_add_ilvl().val = 0
                    num.get_or_add_numId().val = list_id
                for child in node.get("content") or []:
                    self.inline(p, child, bold)
            elif kind == "table":
                if first and prefix:
                    container.add_paragraph(prefix)
                self.table(container, node.get("content") or [])
            elif kind in {"bulletList", "orderedList"}:
                if first and prefix:
                    container.add_paragraph(prefix)
                start_val = 1 if kind == "bulletList" else ordered_list_start(attrs)
                number = self.numbered(start_val, kind == "bulletList")
                for item in node.get("content") or []:
                    self.blocks(
                        container,
                        item.get("content") or [],
                        bold=bold,
                        list_id=number,
                        indent=indent + 1,
                    )
            elif kind in {"blockquote", "listItem"}:
                self.blocks(
                    container,
                    node.get("content") or [],
                    prefix if first else "",
                    bold,
                    indent=indent + 1,
                )
            elif kind == "codeBlock":
                p = container.add_paragraph()
                p.paragraph_format.left_indent = Mm(7 * (indent + 1))
                shade = OxmlElement("w:shd")
                shade.set(qn("w:val"), "clear")
                shade.set(qn("w:fill"), "f4f6f5")
                p._p.get_or_add_pPr().append(shade)
                code_size = Pt(max(9, self.font_size - 2))
                for child in node.get("content") or []:
                    if child.get("type") == "hardBreak":
                        p.add_run().add_break()
                    else:
                        run = p.add_run(str(child.get("text") or ""))
                        run.font.name = "Consolas"
                        run.font.size = code_size
            elif kind == "image":
                src = attrs.get("src") or attrs.get("data")
                caption = attrs.get("alt") or attrs.get("caption") or ""
                align = attrs.get("align") or "center"
                self.picture(
                    src,
                    caption,
                    align,
                    container=container,
                    width_px=attrs.get("width"),
                    attrs=attrs,
                )
            elif kind == "horizontalRule":
                p = container.add_paragraph()
                borders = OxmlElement("w:pBdr")
                border = OxmlElement("w:bottom")
                border.set(qn("w:val"), "single")
                border.set(qn("w:sz"), "4")
                borders.append(border)
                p._p.get_or_add_pPr().append(borders)
            else:
                raise AIError("unsupported_document", "Cấu trúc chưa xuất được: " + str(kind))
            first = False

    def table(self, container, rows):
        if not rows or len(rows) > 200:
            raise AIError("invalid_table", "Bảng cần1–200hàng.")
        positions, occupied, columns = [], set(), 0
        for r, row in enumerate(rows):
            col = 0
            for cell in row.get("content") or []:
                while (r, col) in occupied:
                    col += 1
                attrs = node_attrs(cell)
                width = cell_span_value(attrs, "colspan", 20)
                height = cell_span_value(attrs, "rowspan", 200)
                if r + height > len(rows) or col + width > 20:
                    raise AIError("invalid_table", "Ô gộp hoặc kích thước bảng chưa hợp lệ.")
                points = {(y, x) for y in range(r, r + height) for x in range(col, col + width)}
                if points & occupied:
                    raise AIError("invalid_table", "Các ô gộp trong bảng bị chồng.")
                occupied |= points
                positions.append((r, col, height, width, cell))
                columns = max(columns, col + width)
                col += width
        if not columns:
            raise AIError("invalid_table", "Bảng chưa có ô.")
        table = container.add_table(rows=len(rows), cols=columns)
        table.style = "Table Grid"
        table.autofit = False
        available = getattr(container, "width", None) or Mm(self.content_width_mm)
        col_mm = (available / 36000.0) / columns
        self._apply_table_layout(table, [col_mm] * columns)
        for r, c, height, width, node in positions:
            cell = table.cell(r, c)
            if height > 1 or width > 1:
                cell = cell.merge(table.cell(r + height - 1, c + width - 1))
            cell._tc.clear_content()
            self.blocks(cell, node.get("content", []), bold=node["type"] == "tableHeader")
            if len(cell._tc) == 0 or cell._tc[-1].tag != qn("w:p"):
                cell.add_paragraph()
        return table

    def field(self, text, document=None, runs=None, prefix="", container=None, justify=False):
        self.blocks(
            container if container is not None else self.doc,
            field_document(text, document, runs).get("content", []),
            prefix,
            justify=justify,
        )

    def picture(self, data, caption="", align="center", container=None, width_px=None, attrs=None):
        binary, width, height, eff_w = image_bytes_transformed(data, attrs=attrs, width_px=width_px)
        in_cell = container is not None and container is not self.doc
        available = getattr(container, "width", None) or Mm(self.content_width_mm)
        max_w = min(6.85, max(0.1, available / 914400.0 - 0.12))
        max_h = 3.2 if in_cell else 6.0
        if eff_w is not None:
            target_w = min(max_w, eff_w / 96.0)
            scale = min(target_w / max(1, width), max_h / max(1, height))
        else:
            scale = min(max_w / max(1, width), 3.2 / max(1, height), 1 / 96)
        target = container if container is not None else self.doc
        resolved_align = ALIGN.get(
            align if isinstance(align, str) else "", WD_ALIGN_PARAGRAPH.CENTER
        )
        p = target.add_paragraph()
        p.alignment = resolved_align
        shape = p.add_run().add_picture(
            io.BytesIO(binary),
            width=Inches(max(0.05, width * scale)),
            height=Inches(max(0.05, height * scale)),
        )
        shape._inline.docPr.set("descr", caption or "Hình câu hỏi")
        if caption:
            p = target.add_paragraph()
            self.inline(p, {"type": "text", "text": caption})
            p.alignment = resolved_align
            for run in p.runs:
                run.italic = True

    @staticmethod
    def _apply_table_layout(tbl: Any, col_widths_mm: list[float]) -> None:
        """Gắn tblGrid rõ ràng và cantSplit cho mọi hàng bảng để chống tách dòng khi in."""
        tbl_el = tbl._tbl
        old_grid = tbl_el.find(qn("w:tblGrid"))
        if old_grid is not None:
            tbl_el.remove(old_grid)
        grid = OxmlElement("w:tblGrid")
        for w_mm in col_widths_mm:
            grid_col = OxmlElement("w:gridCol")
            grid_col.set(qn("w:w"), str(max(240, int(round(w_mm / 25.4 * 1440)))))
            grid.append(grid_col)
        tbl_pr = tbl_el.find(qn("w:tblPr"))
        insert_pos = list(tbl_el).index(tbl_pr) + 1 if tbl_pr is not None else 0
        tbl_el.insert(insert_pos, grid)
        for col, w_mm in zip(tbl.columns, col_widths_mm, strict=False):
            col.width = Mm(w_mm)
        for row in tbl.rows:
            tr_pr = row._tr.get_or_add_trPr()
            if tr_pr.find(qn("w:cantSplit")) is None:
                tr_pr.append(OxmlElement("w:cantSplit"))
            for cell, w_mm in zip(row.cells, col_widths_mm, strict=False):
                cell.width = Mm(w_mm)

    @staticmethod
    def _set_borderless_table(tbl: Any) -> None:
        tbl_pr = tbl._tbl.tblPr
        borders = OxmlElement("w:tblBorders")
        for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
            el = OxmlElement(f"w:{edge}")
            el.set(qn("w:val"), "none")
            borders.append(el)
        tbl_pr.append(borders)

    def _choose_mcq_columns(self, options: list[str], docs: list[Any]) -> int:
        return choose_mcq_columns(
            options,
            docs,
            mcq_layout=self.mcq_layout,
            mcq_columns=self.mcq_columns,
        )

    def _write_mcq_grid(self, options: list[str], docs: list[Any], cols: int) -> None:
        rows = 1 if cols == 4 else 2
        tbl = self.doc.add_table(rows=rows, cols=cols)
        tbl.autofit = False
        self._set_borderless_table(tbl)
        col_mm = self.content_width_mm / cols
        self._apply_table_layout(tbl, [col_mm] * cols)
        for j, option in enumerate(options[:4]):
            cell = tbl.cell(j // cols, j % cols)
            cell._tc.clear_content()
            clean_opt, clean_doc = strip_option_label_prefix(
                option, docs[j] if j < len(docs) else None, q_type="mcq"
            )
            p_start = len(cell.paragraphs)
            self.field(
                clean_opt,
                clean_doc,
                prefix=f"{chr(65 + j)}. ",
                container=cell,
            )
            if len(cell._tc) == 0 or cell._tc[-1].tag != qn("w:p"):
                cell.add_paragraph()
            for p_obj in cell.paragraphs[p_start:]:
                p_obj.paragraph_format.space_before = Pt(0)
                p_obj.paragraph_format.space_after = Pt(1.5)

    def _header_paragraph(self, text, *, container=None, title=False, role=False, bold=False):
        container = self.doc if container is None else container
        p = container.add_paragraph(style="Title" if title else None)
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        fmt = p.paragraph_format
        fmt.space_before, fmt.space_after = Pt(0), Pt(4)
        fmt.line_spacing = 1.2 if title else 1.15
        if title and container is self.doc:
            fmt.left_indent = fmt.right_indent = Mm(self.content_width_mm * 0.10)
        fmt.keep_with_next = True
        fmt.keep_together = True
        font_pt = (
            self.header_title_size
            if title
            else self.header_role_size
            if role
            else self.header_meta_size
        )
        math_assets = self.assets.get("math") if isinstance(self.assets, dict) else None
        for is_math, value in math_parts(str(text)):
            if is_math and isinstance(math_assets, dict) and value in math_assets:
                p._p.append(parse_xml(ET.tostring(omml(math_assets[value]))))
                continue
            run = p.add_run(value)
            run.font.name = self.font_name
            run.font.size = Pt(font_pt)
            run.bold = title or bold
            run.italic = False
        return p

    def _write_official_header(self, e: dict[str, Any]) -> None:
        """Tiêu đề hành chính 2 cột chuẩn Nghị định 30/2020/NĐ-CP & Bộ GD&ĐT."""
        cfg = self.paper_cfg
        is_school_preset = cfg["preset"] != "classic"
        left_w = round(self.content_width_mm * 0.41, 1)
        right_w = round(self.content_width_mm - left_w, 1)
        tbl = self.doc.add_table(rows=1, cols=2)
        tbl.autofit = False
        self._set_borderless_table(tbl)
        self._apply_table_layout(tbl, [left_w, right_w])

        left_cell, right_cell = tbl.cell(0, 0), tbl.cell(0, 1)
        left_cell._tc.clear_content()
        right_cell._tc.clear_content()

        dept, school = self.header_department, self.header_school
        teacher_team = cfg["teacher_team"]
        if dept:
            p_dept = left_cell.add_paragraph()
            p_dept.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p_dept.paragraph_format.space_after = Pt(1)
            r_dept = p_dept.add_run(uppercase_outside_math(dept))
            r_dept.font.size = Pt(max(10, self.font_size - 2))
        if school:
            p_school = left_cell.add_paragraph()
            p_school.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p_school.paragraph_format.space_after = Pt(1.5)
            r_school = p_school.add_run(uppercase_outside_math(school))
            r_school.bold = True
            r_school.font.size = Pt(max(11, self.font_size - 1))
        if teacher_team:
            p_team = left_cell.add_paragraph()
            p_team.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p_team.paragraph_format.space_after = Pt(1.5)
            r_team = p_team.add_run(uppercase_outside_math(teacher_team))
            r_team.bold = True
            r_team.font.size = Pt(max(10, self.font_size - 2))
        if dept or school or teacher_team:
            p_rule = left_cell.add_paragraph()
            p_rule.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p_rule.paragraph_format.space_after = Pt(2)
            p_rule.add_run("—————").font.size = Pt(10)
        if is_school_preset and cfg["official_label"]:
            p_lbl = left_cell.add_paragraph()
            p_lbl.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p_lbl.paragraph_format.space_after = Pt(1)
            r_lbl = p_lbl.add_run(uppercase_outside_math(cfg["official_label"]))
            r_lbl.bold = True
            r_lbl.font.size = Pt(max(10.5, self.font_size - 1.5))
        if cfg["show_page_count"] and (not self.teacher or is_school_preset):
            p_pg = left_cell.add_paragraph()
            p_pg.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p_pg.paragraph_format.space_after = Pt(2)
            r_pre = p_pg.add_run("(Đề thi có ")
            r_pre.italic = True
            r_pre.font.size = Pt(max(10, self.font_size - 2))
            self._append_field(p_pg, "NUMPAGES")
            r_suf = p_pg.add_run(" trang)")
            r_suf.italic = True
            r_suf.font.size = Pt(max(10, self.font_size - 2))
        if len(left_cell._tc) == 0 or left_cell._tc[-1].tag != qn("w:p"):
            left_cell.add_paragraph()

        if cfg["exam_period"]:
            p_per = right_cell.add_paragraph()
            p_per.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p_per.paragraph_format.space_after = Pt(1.5)
            r_per = p_per.add_run(uppercase_outside_math(cfg["exam_period"]))
            r_per.bold = True
            r_per.font.size = Pt(max(11, self.font_size))

        self._header_paragraph(
            uppercase_outside_math(str(e.get("title") or "ĐỀ KIỂM TRA")),
            container=right_cell,
            title=True,
        )

        academic_year = cfg["academic_year"]
        if academic_year:
            yr_text = (
                academic_year
                if academic_year.upper().startswith("NĂM HỌC")
                else f"NĂM HỌC {academic_year}"
            )
            p_yr = right_cell.add_paragraph()
            p_yr.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p_yr.paragraph_format.space_after = Pt(1.5)
            r_yr = p_yr.add_run(uppercase_outside_math(yr_text))
            r_yr.bold = True
            r_yr.font.size = Pt(max(10.5, self.font_size - 1.5))

        subject = str(e.get("subject", "") or "").strip()
        grade = str(e.get("grade", "") or "").strip()
        class_lbl = cfg["class_label"]
        minutes = str(e.get("minutes", "") or "").strip()
        grade_part = f"Lớp {grade}" if grade else (f"Khối/Lớp {class_lbl}" if class_lbl else "")
        meta_parts = [
            part
            for part in (
                f"Môn: {subject}" if subject else "",
                grade_part,
            )
            if part
        ]
        if meta_parts:
            p_meta = right_cell.add_paragraph()
            p_meta.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p_meta.paragraph_format.space_after = Pt(1)
            r_meta = p_meta.add_run(" · ".join(meta_parts))
            r_meta.bold = True
            r_meta.font.size = Pt(self.header_meta_size)

        if minutes:
            p_time = right_cell.add_paragraph()
            p_time.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p_time.paragraph_format.space_after = Pt(2)
            r_time = p_time.add_run(
                f"Thời gian làm bài: {minutes} phút (không kể thời gian phát đề)"
            )
            r_time.italic = True
            r_time.font.size = Pt(max(10, self.font_size - 2))

        variant_code = self.variant_code
        if variant_code:
            p_code = right_cell.add_paragraph()
            p_code.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p_code.paragraph_format.space_before = Pt(3)
            p_code.paragraph_format.space_after = Pt(2)
            border_xml = (
                '<w:pBdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
                '<w:top w:val="single" w:sz="8" w:space="3" w:color="111111"/>'
                '<w:left w:val="single" w:sz="8" w:space="6" w:color="111111"/>'
                '<w:bottom w:val="single" w:sz="8" w:space="3" w:color="111111"/>'
                '<w:right w:val="single" w:sz="8" w:space="6" w:color="111111"/>'
                "</w:pBdr>"
            )
            self._apply_box_style(p_code._p, border_xml, "FFFFFF")
            r_code = p_code.add_run(f"Mã đề {variant_code}")
            r_code.bold = True
            r_code.font.size = Pt(max(11, self.font_size - 1))

        for cell in (left_cell, right_cell):
            for paragraph in cell.paragraphs:
                paragraph.paragraph_format.keep_together = True
                paragraph.paragraph_format.keep_with_next = True
                paragraph.paragraph_format.line_spacing = 1.15
        cant_split = OxmlElement("w:cantSplit")
        tbl.rows[0]._tr.get_or_add_trPr().append(cant_split)

        if self.teacher:
            role_text = (
                "ĐÁP ÁN VÀ HƯỚNG DẪN CHẤM" if is_school_preset else recipient_line(self.teacher)
            )
            p_rec = self._header_paragraph(role_text, role=True, bold=True)
            p_rec.paragraph_format.space_before = Pt(6)
        elif not is_school_preset:
            p_rec = self._header_paragraph(recipient_line(False), role=True, bold=False)
            p_rec.paragraph_format.space_before = Pt(6)
            p_rec.alignment = WD_ALIGN_PARAGRAPH.LEFT
        else:
            for idx_line, id_line in enumerate(student_identity_lines(cfg)):
                p_id = self.doc.add_paragraph()
                p_id.paragraph_format.space_before = Pt(5 if idx_line == 0 else 1)
                p_id.paragraph_format.space_after = Pt(3)
                p_id.paragraph_format.keep_with_next = True
                r_id = p_id.add_run(id_line)
                r_id.font.size = Pt(self.font_size)
            if cfg["show_score_box"]:
                self._write_score_comment_box()

    def _write_score_comment_box(self) -> None:
        """Tạo khung Điểm và Lời phê của giáo viên cho đề kiểm tra tại trường."""
        score_w = round(self.content_width_mm * 0.28, 1)
        comment_w = round(self.content_width_mm - score_w, 1)
        tbl = self.doc.add_table(rows=2, cols=2)
        tbl.style = "Table Grid"
        tbl.autofit = False
        self._apply_table_layout(tbl, [score_w, comment_w])
        comment_title = (
            "NHẬN XÉT CỦA GIÁO VIÊN"
            if self.paper_cfg["preset"] == "primary_tt27"
            else "LỜI PHÊ CỦA THẦY, CÔ GIÁO"
        )
        for col_idx, heading in enumerate(("ĐIỂM", comment_title)):
            cell = tbl.cell(0, col_idx)
            cell._tc.clear_content()
            p = cell.add_paragraph()
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p.paragraph_format.space_before = Pt(2)
            p.paragraph_format.space_after = Pt(2)
            r = p.add_run(heading)
            r.bold = True
            r.font.size = Pt(max(10.5, self.font_size - 1))
        tr_pr = tbl.rows[1]._tr.get_or_add_trPr()
        tr_h = OxmlElement("w:trHeight")
        tr_h.set(qn("w:val"), "1100")
        tr_h.set(qn("w:hRule"), "atLeast")
        tr_pr.append(tr_h)
        for col_idx in range(2):
            c_body = tbl.cell(1, col_idx)
            c_body._tc.clear_content()
            c_body.add_paragraph()
        p_sp = self.doc.add_paragraph()
        p_sp.paragraph_format.space_before = Pt(0)
        p_sp.paragraph_format.space_after = Pt(3)

    def _write_part_heading(self, part_info: dict[str, Any]) -> None:
        """Viết tiêu đề Phần (PHẦN I, II, III, IV) kèm câu dẫn chuẩn Bộ GD&ĐT."""
        p = self.doc.add_paragraph()
        p.paragraph_format.keep_with_next = True
        p.paragraph_format.space_before = Pt(8)
        p.paragraph_format.space_after = Pt(2)
        run = p.add_run(str(part_info["heading"]))
        run.bold = True
        run.font.size = Pt(self.font_size)
        run.font.color.rgb = RGBColor(0, 0, 0)
        instr = str(part_info.get("instruction") or "").strip()
        if instr:
            p_instr = self.doc.add_paragraph()
            p_instr.paragraph_format.keep_with_next = True
            p_instr.paragraph_format.space_before = Pt(0)
            p_instr.paragraph_format.space_after = Pt(4)
            r_instr = p_instr.add_run(instr)
            r_instr.italic = True
            r_instr.font.size = Pt(max(10.5, self.font_size - 0.5))

    def _write_teacher_answer_summary(self, part_plan: dict[str, Any] | None) -> None:
        """Viết Bảng Đáp án nhanh tổng hợp ở đầu Bản Giáo viên."""
        summary = build_teacher_answer_summary(self.exam["questions"], part_plan=part_plan)
        if not (summary["mcq"] or summary["truefalse"] or summary["short"]):
            return
        p_head = self.doc.add_paragraph()
        p_head.paragraph_format.keep_with_next = True
        p_head.paragraph_format.space_before = Pt(6)
        p_head.paragraph_format.space_after = Pt(3)
        r_head = p_head.add_run("BẢNG ĐÁP ÁN NHANH")
        r_head.bold = True
        r_head.font.size = Pt(self.font_size)

        if summary["mcq"]:
            chunk_size = 10
            items = summary["mcq"]
            for start in range(0, len(items), chunk_size):
                chunk = items[start : start + chunk_size]
                cols = len(chunk) + 1
                tbl = self.doc.add_table(rows=2, cols=cols)
                tbl.style = "Table Grid"
                tbl.autofit = False
                label_w = min(24.0, round(self.content_width_mm * 0.16, 1))
                cell_w = round((self.content_width_mm - label_w) / max(1, len(chunk)), 1)
                self._apply_table_layout(tbl, [label_w] + [cell_w] * len(chunk))
                headers = ["Câu", *[it["num"] for it in chunk]]
                answers = ["Đáp án", *[it["answer"] for it in chunk]]
                for r_idx, row_vals in enumerate((headers, answers)):
                    for c_idx, val in enumerate(row_vals):
                        cell = tbl.cell(r_idx, c_idx)
                        cell._tc.clear_content()
                        p = cell.add_paragraph()
                        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
                        p.paragraph_format.space_before = Pt(1)
                        p.paragraph_format.space_after = Pt(1)
                        r = p.add_run(val)
                        r.font.size = Pt(max(10, self.font_size - 1))
                        if r_idx == 0 or c_idx == 0:
                            r.bold = True
            sp = self.doc.add_paragraph()
            sp.paragraph_format.space_after = Pt(2)

        if summary["truefalse"]:
            tbl = self.doc.add_table(rows=len(summary["truefalse"]) + 1, cols=5)
            tbl.style = "Table Grid"
            tbl.autofit = False
            q_w = round(self.content_width_mm * 0.20, 1)
            sub_w = round((self.content_width_mm - q_w) / 4, 1)
            self._apply_table_layout(tbl, [q_w, sub_w, sub_w, sub_w, sub_w])
            for c_idx, h_txt in enumerate(("Câu (Đ/S)", "Ý a)", "Ý b)", "Ý c)", "Ý d)")):
                c = tbl.cell(0, c_idx)
                c._tc.clear_content()
                p = c.add_paragraph()
                p.alignment = WD_ALIGN_PARAGRAPH.CENTER
                p.paragraph_format.space_after = Pt(1)
                r = p.add_run(h_txt)
                r.bold = True
                r.font.size = Pt(max(10, self.font_size - 1))
            for r_idx, item in enumerate(summary["truefalse"], 1):
                for c_idx, txt in enumerate((item["num"], *item["cells"])):
                    c = tbl.cell(r_idx, c_idx)
                    c._tc.clear_content()
                    p = c.add_paragraph()
                    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
                    p.paragraph_format.space_after = Pt(1)
                    r = p.add_run(txt)
                    r.font.size = Pt(max(10, self.font_size - 1))
                    if c_idx == 0:
                        r.bold = True
            sp = self.doc.add_paragraph()
            sp.paragraph_format.space_after = Pt(2)

        if summary["short"]:
            tbl = self.doc.add_table(rows=len(summary["short"]) + 1, cols=2)
            tbl.style = "Table Grid"
            tbl.autofit = False
            q_w = round(self.content_width_mm * 0.25, 1)
            ans_w = round(self.content_width_mm - q_w, 1)
            self._apply_table_layout(tbl, [q_w, ans_w])
            for c_idx, h_txt in enumerate(("Câu (TL ngắn)", "Đáp án / Đáp số")):
                c = tbl.cell(0, c_idx)
                c._tc.clear_content()
                p = c.add_paragraph()
                p.alignment = WD_ALIGN_PARAGRAPH.CENTER
                p.paragraph_format.space_after = Pt(1)
                r = p.add_run(h_txt)
                r.bold = True
                r.font.size = Pt(max(10, self.font_size - 1))
            for r_idx, item in enumerate(summary["short"], 1):
                for c_idx, txt in enumerate((item["num"], item["answer"])):
                    c = tbl.cell(r_idx, c_idx)
                    c._tc.clear_content()
                    p = c.add_paragraph()
                    p.alignment = (
                        WD_ALIGN_PARAGRAPH.CENTER if c_idx == 0 else WD_ALIGN_PARAGRAPH.LEFT
                    )
                    p.paragraph_format.space_after = Pt(1)
                    if c_idx == 0:
                        r = p.add_run(txt)
                        r.font.size = Pt(max(10, self.font_size - 1))
                        r.bold = True
                    else:
                        self.inline(p, {"type": "text", "text": txt})
                        for r in p.runs:
                            r.font.size = Pt(max(10, self.font_size - 1))

    def _write_answer_lines(self, q: dict[str, Any], q_type: str) -> None:
        """Chèn dòng trả lời / dòng chấm làm bài cho bản Học sinh khi bật làm trên đề."""
        if q_type == "short":
            p = self.doc.add_paragraph()
            p.paragraph_format.space_before = Pt(2)
            p.paragraph_format.space_after = Pt(4)
            r_lbl = p.add_run("Trả lời / Đáp số: ")
            r_lbl.italic = True
            p.add_run("........................................................................")
        elif q_type == "essay":
            p_lbl = self.doc.add_paragraph()
            p_lbl.paragraph_format.space_before = Pt(3)
            p_lbl.paragraph_format.space_after = Pt(1)
            p_lbl.paragraph_format.keep_with_next = True
            p_lbl.add_run("Bài làm:").italic = True
            dots = "." * 94
            count = essay_blank_line_count(q)
            for _ in range(count):
                p_line = self.doc.add_paragraph()
                p_line.paragraph_format.space_before = Pt(0)
                p_line.paragraph_format.space_after = Pt(2)
                p_line.add_run(dots)

    def _write_signature_block(self) -> None:
        """Khối chữ ký Giáo viên ra đề / Tổ chuyên môn duyệt (tùy chọn)."""
        half_w = round(self.content_width_mm * 0.5, 1)
        tbl = self.doc.add_table(rows=1, cols=2)
        tbl.autofit = False
        self._set_borderless_table(tbl)
        self._apply_table_layout(tbl, [half_w, half_w])
        specs = (
            ("DUYỆT CỦA TỔ CHUYÊN MÔN", self.paper_cfg["head_teacher"]),
            ("GIÁO VIÊN RA ĐỀ", self.paper_cfg["author_teacher"]),
        )
        for col_idx, (heading, name) in enumerate(specs):
            cell = tbl.cell(0, col_idx)
            cell._tc.clear_content()
            p = cell.add_paragraph()
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p.paragraph_format.space_before = Pt(8)
            p.paragraph_format.space_after = Pt(2)
            p.add_run(heading).bold = True
            p_sub = cell.add_paragraph()
            p_sub.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p_sub.paragraph_format.space_after = Pt(24)
            p_sub.add_run("(Ký và ghi rõ họ tên)").italic = True
            if name:
                p_nm = cell.add_paragraph()
                p_nm.alignment = WD_ALIGN_PARAGRAPH.CENTER
                p_nm.add_run(name).bold = True

    @staticmethod
    def _apply_box_style(p_el: Any, border_xml: str, fill_hex: str) -> None:
        p_pr = p_el.find(qn("w:pPr"))
        if p_pr is None:
            p_pr = OxmlElement("w:pPr")
            p_el.insert(0, p_pr)
        p_bdr = parse_xml(border_xml)
        shd = parse_xml(
            '<w:shd xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
            f'w:val="clear" w:color="auto" w:fill="{fill_hex}"/>'
        )
        insert_at = len(p_pr)
        for idx, child in enumerate(list(p_pr)):
            if child.tag in {qn("w:spacing"), qn("w:ind"), qn("w:jc")}:
                insert_at = idx
                break
        p_pr.insert(insert_at, p_bdr)
        p_pr.insert(insert_at + 1, shd)
        if p_pr.find(qn("w:ind")) is None:
            ind = OxmlElement("w:ind")
            ind.set(qn("w:left"), "140")
            ind.set(qn("w:right"), "140")
            p_pr.append(ind)

    def _add_draft_paragraph(self, prefix: str, body: str = "") -> None:
        p = self.doc.add_paragraph()
        p_pr = p._p.get_or_add_pPr()
        p_bdr = parse_xml(
            '<w:pBdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            '<w:left w:val="single" w:sz="18" w:space="6" w:color="D97706"/>'
            "</w:pBdr>"
        )
        shd = parse_xml(
            '<w:shd xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
            'w:val="clear" w:color="auto" w:fill="FFFBEB"/>'
        )
        p_pr.append(p_bdr)
        p_pr.append(shd)
        r_head = p.add_run(prefix)
        r_head.bold = True
        r_head.font.color.rgb = RGBColor(146, 64, 14)
        if body:
            r_body = p.add_run(body)
            r_body.font.color.rgb = RGBColor(120, 53, 15)

    def _add_section_heading(self, text: str) -> None:
        p = self.doc.add_paragraph()
        p.paragraph_format.keep_with_next = True
        p.paragraph_format.space_before = Pt(10)
        p.paragraph_format.space_after = Pt(4)
        run = p.add_run(text)
        run.bold = True
        run.font.size = Pt(self.font_size + 1)
        run.font.color.rgb = RGBColor(15, 76, 129)

    def _add_choice_instruction_box(self, body: str) -> None:
        p = self.doc.add_paragraph()
        p.paragraph_format.keep_with_next = True
        p.paragraph_format.space_before = Pt(8)
        p.paragraph_format.space_after = Pt(6)
        border_xml = (
            '<w:pBdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            '<w:top w:val="single" w:sz="10" w:space="6" w:color="0F4C81"/>'
            '<w:left w:val="single" w:sz="18" w:space="8" w:color="0F4C81"/>'
            '<w:bottom w:val="single" w:sz="10" w:space="6" w:color="0F4C81"/>'
            '<w:right w:val="single" w:sz="10" w:space="6" w:color="0F4C81"/>'
            "</w:pBdr>"
        )
        self._apply_box_style(p._p, border_xml, "EFF6FF")
        r_head = p.add_run("PHẦN RIÊNG — ")
        r_head.bold = True
        r_head.font.color.rgb = RGBColor(15, 76, 129)
        r_body = p.add_run(body)
        r_body.bold = True
        r_body.font.color.rgb = RGBColor(15, 23, 42)

    def _add_audio_notice(
        self,
        audio: Any,
        *,
        label: str,
        skip_fids: set[str] | None = None,
    ) -> list[str]:
        """In thông tin tệp nghe và số lượt lên bản Word để thí sinh và giám thị theo dõi."""
        items = audio if isinstance(audio, list) else [audio]
        rendered_fids: list[str] = []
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
            p = self.doc.add_paragraph()
            p.paragraph_format.space_before = Pt(2)
            p.paragraph_format.space_after = Pt(3)
            p.paragraph_format.keep_with_next = True
            r_lbl = p.add_run(f"Audio ({label}): ")
            r_lbl.bold = True
            r_lbl.font.size = Pt(max(10, self.font_size - 1))
            r_txt = p.add_run(f"{display_title}{plays_note}")
            r_txt.italic = True
            r_txt.font.size = Pt(max(10, self.font_size - 1))
            if fid:
                rendered_fids.append(fid)
        return rendered_fids

    def _add_passage_box(
        self, passage: dict[str, Any], *, skip_fids: set[str] | None = None
    ) -> None:
        start_idx = len(self.doc.paragraphs)
        if passage.get("title"):
            self.blocks(self.doc, field_document(passage["title"]).get("content", []), bold=True)
        if passage.get("lead"):
            self.field(passage["lead"])
        if passage.get("text") or passage.get("richDoc") is not None:
            self.field(passage.get("text") or "", passage.get("richDoc"))
        if passage.get("audio"):
            self._add_audio_notice(passage["audio"], label="Audio ngữ liệu", skip_fids=skip_fids)
        border_xml = (
            '<w:pBdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            '<w:top w:val="single" w:sz="6" w:space="6" w:color="CBD5E1"/>'
            '<w:left w:val="single" w:sz="18" w:space="8" w:color="0F4C81"/>'
            '<w:bottom w:val="single" w:sz="6" w:space="6" w:color="CBD5E1"/>'
            '<w:right w:val="single" w:sz="6" w:space="6" w:color="CBD5E1"/>'
            "</w:pBdr>"
        )
        added_paras = self.doc.paragraphs[start_idx:]
        for idx, p_obj in enumerate(added_paras):
            p_obj.paragraph_format.keep_with_next = True
            p_el = p_obj._p
            self._apply_box_style(p_el, border_xml, "F8FAFC")
            if idx == len(added_paras) - 1:
                p_pr = p_el.find(qn("w:pPr"))
                if p_pr is not None and p_pr.find(qn("w:spacing")) is None:
                    spacing = OxmlElement("w:spacing")
                    spacing.set(qn("w:after"), "140")
                    ind = p_pr.find(qn("w:ind"))
                    if ind is not None:
                        p_pr.insert(list(p_pr).index(ind), spacing)
                    else:
                        p_pr.append(spacing)

    def _add_independent_check_box(self, question: dict[str, Any], ind: dict[str, Any]) -> None:
        start_idx = len(self.doc.paragraphs)
        provider = str(ind.get("provider") or "").strip()
        model = str(ind.get("model") or "").strip()
        model_family = str(ind.get("modelFamily") or "").strip()
        source_parts = [p for p in (provider, model) if p]
        if (
            model_family
            and model_family.casefold() not in {"unknown", "local_verifier", "local_arithmetic"}
            and all(model_family.casefold() not in p.casefold() for p in source_parts)
        ):
            source_parts.append(f"họ {model_family}")
        source_model = " · ".join(source_parts)
        ind_verdict = resolve_independent_verdict(ind)
        status_label = (
            "Khớp đáp án"
            if ind_verdict == "matched"
            else (
                "Lệch đáp án"
                if ind_verdict == "mismatch"
                else "Chưa đủ căn cứ (cần giáo viên đối chiếu)"
            )
        )

        p_head = self.doc.add_paragraph()
        p_head.paragraph_format.keep_with_next = True
        p_head.paragraph_format.space_before = Pt(4)
        p_head.paragraph_format.space_after = Pt(2)
        r_head = p_head.add_run(
            "Đối chiếu giải độc lập" + (f" ({source_model})" if source_model else "") + ": "
        )
        r_head.bold = True
        r_head.font.color.rgb = RGBColor(15, 76, 129)
        r_status = p_head.add_run(status_label)
        r_status.italic = True
        if ind_verdict == "mismatch":
            r_status.font.color.rgb = RGBColor(180, 83, 9)
        elif ind_verdict == "inconclusive":
            r_status.font.color.rgb = RGBColor(100, 116, 139)

        raw_ans = ind.get("answer")
        if raw_ans is not None:
            q_type = normalize_question_type(question.get("type"))
            if q_type == "mcq" and type(raw_ans) is int and 0 <= raw_ans < 8:
                ans_text = chr(65 + raw_ans)
            elif q_type == "truefalse" and isinstance(raw_ans, (list, tuple)):
                ans_text = " · ".join(
                    f"{chr(97 + idx)}) {'Đúng' if val else 'Sai'}"
                    for idx, val in enumerate(raw_ans[:4])
                )
            else:
                ans_text = str(raw_ans)
            if ans_text.strip():
                self.field(ans_text, prefix="Kết quả đối chiếu: ")

        ind_sol = str(ind.get("solution") or ind.get("explanation") or "").strip()
        if ind_sol:
            self.field(ind_sol, prefix="Lời giải đối chiếu: ")

        ind_reason = str(ind.get("reason") or "").strip()
        if ind_reason and ind_reason not in ind_sol:
            self.field(ind_reason, prefix="Ghi chú đối chiếu: ")

        verdicts = ind.get("optionVerdicts")
        if isinstance(verdicts, list) and verdicts:
            q_type_norm = normalize_question_type(question.get("type"))
            verdict_parts = [
                format_option_verdict_text(v_idx, v, q_type=q_type_norm)
                for v_idx, v in enumerate(verdicts)
                if v is not None and str(v).strip()
            ]
            verdict_str = "; ".join(part for part in verdict_parts if part)
            if verdict_str:
                self.field(verdict_str, prefix="Nhận định phương án: ")

        border_xml = (
            '<w:pBdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            '<w:top w:val="single" w:sz="6" w:space="4" w:color="CBD5E1"/>'
            '<w:left w:val="single" w:sz="16" w:space="6" w:color="0F4C81"/>'
            '<w:bottom w:val="single" w:sz="6" w:space="4" w:color="CBD5E1"/>'
            '<w:right w:val="single" w:sz="6" w:space="4" w:color="CBD5E1"/>'
            "</w:pBdr>"
        )
        added_paras = [p_obj._p for p_obj in self.doc.paragraphs[start_idx:]]
        for p_el in added_paras:
            self._apply_box_style(p_el, border_xml, "F8FAFC")

    def write(self):
        e = self.exam
        cfg = self.paper_cfg
        clean_teacher = bool(self.teacher and cfg["teacher_clean_rubric"])
        if bool(self.teacher) and not clean_teacher and (self.is_draft or self.draft_warnings):
            self._add_draft_paragraph(DRAFT_BANNER_TITLE)
            if self.draft_warnings:
                self._add_draft_paragraph(
                    f"Tóm tắt cảnh báo ({len(self.draft_warnings)} mục):",
                    " rà soát trước khi phát cho học sinh.",
                )
                for item in self.draft_warnings:
                    self._add_draft_paragraph("• ", format_draft_warning(item))
            else:
                self._add_draft_paragraph(
                    "Ghi chú: ",
                    "Đề thi đang ở trạng thái bản nháp; cần kiểm tra lại trước khi phát.",
                )
        if self.official_header:
            self._write_official_header(e)
        else:
            if not self.suppress_admin_header and self.header_school:
                self._header_paragraph(self.header_school)
            self._header_paragraph(str(e.get("title") or "Đề thi"), title=True)
            subject = str(e.get("subject", "") or "").strip()
            grade = str(e.get("grade", "") or "").strip()
            minutes = str(e.get("minutes", "") or "").strip()
            meta_parts = [
                part
                for part in (
                    f"Môn: {subject}" if subject else "",
                    f"Lớp {grade}" if grade else "",
                )
                if part
            ]
            if meta_parts:
                self._header_paragraph(" · ".join(meta_parts))
            if minutes:
                self._header_paragraph(f"Thời gian làm bài: {minutes} phút")
            if self.variant_code:
                self._header_paragraph(f"Mã đề {self.variant_code}", bold=True)
            recipient = self._header_paragraph(
                recipient_line(self.teacher), role=True, bold=self.teacher
            )
            recipient.paragraph_format.space_before = Pt(6)
            if not self.teacher:
                recipient.alignment = WD_ALIGN_PARAGRAPH.LEFT
        self.field(e.get("instructions", ""))
        if e.get("quote", {}).get("text"):
            self.field(e["quote"]["text"], justify=bool(cfg["justify_text"]))
        if any(uses_table(q) for q in e["questions"]):
            data = e["data"]
            table_title, chart_caption, col_headers = resolve_linked_data_labels(e)
            self.blocks(self.doc, field_document(table_title).get("content", []), bold=True)
            self.table(
                self.doc,
                [
                    {
                        "content": [
                            {"type": "tableHeader", "content": field_document(text)["content"]}
                            for text in col_headers
                        ]
                    },
                    *[
                        {
                            "content": [
                                {
                                    "type": "tableCell",
                                    "content": field_document(str(value))["content"],
                                }
                                for value in (row["label"], row["value"])
                            ]
                        }
                        for row in data
                    ],
                ],
            )
            self.picture(self.assets["figures"][self.figure_at]["png"], chart_caption)
            self.figure_at += 1
        passages_catalog = build_passages_catalog(e)
        top_audio = e.get("audio")
        if not top_audio and isinstance(passages_catalog.get("exam-listening"), dict):
            top_audio = passages_catalog["exam-listening"].get("audio")
        top_audio_fids: set[str] = set()
        if top_audio:
            top_audio_fids.update(self._add_audio_notice(top_audio, label="Audio đề thi"))
        rendered_passages: set[str] = set()
        track_plan = build_choice_track_plan(e["questions"], matrix=e.get("matrix"))
        part_plan = build_exam_parts_plan(
            e["questions"],
            part_grouping=cfg["part_grouping"],
            part_numbering=cfg["part_numbering"],
            write_on_paper=cfg["write_on_paper"],
            preset=cfg["preset"],
            has_track_plan=track_plan is not None,
        )
        if self.teacher and cfg["show_answer_summary"]:
            self._write_teacher_answer_summary(part_plan)
        rendered_common = False
        in_common_block = False
        rendered_elective_box = False
        current_track_key: str | None = None
        for i, q in enumerate(e["questions"], 1):
            if i > 1 and q.get("pageBreak"):
                self.doc.add_page_break()
            if part_plan is not None and (i - 1) in part_plan["headers_by_index"]:
                self._write_part_heading(part_plan["headers_by_index"][i - 1])
            q_type = normalize_question_type(q.get("type"))
            if track_plan is not None:
                groups = track_plan.get("question_groups") or ()
                grp = unicodedata.normalize(
                    "NFC",
                    str(
                        groups[i - 1]
                        if i - 1 < len(groups)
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
                            self._add_section_heading(f"PHẦN CHUNG{pts_suffix}")
                        else:
                            self._add_section_heading("PHẦN CHUNG (tiếp)")
                else:
                    in_common_block = False
                    if not rendered_elective_box:
                        rendered_elective_box = True
                        track_labels = " / ".join(
                            f"Hướng {idx}: {name}"
                            for idx, (_, name) in enumerate(track_plan["tracks"], 1)
                        )
                        self._add_choice_instruction_box(
                            f"Thí sinh chỉ chọn làm MỘT trong các hướng sau ({track_labels})."
                        )
                    if grp_key != current_track_key:
                        current_track_key = grp_key
                        idx = track_plan["track_index"][grp_key]
                        name = track_plan["track_names"][grp_key]
                        pts = track_plan["track_p100"].get(grp_key, 0)
                        pts_suffix = f" ({format_points_vi(pts)})" if pts > 0 else ""
                        self._add_section_heading(f"Hướng {idx}: {name}{pts_suffix}")
            passage = resolve_question_passage(q, passages_catalog, rendered_passages)
            if passage is not None:
                self._add_passage_box(passage, skip_fids=top_audio_fids)
            resolved_q_pts = (
                str(q["points"]).replace(".", ",")
                if q.get("points") is not None
                else (
                    f"{int(val)}"
                    if (val := question_points_value(q)) is not None
                    and abs(val - round(val)) < 0.001
                    else (
                        f"{val:.2f}".rstrip("0").rstrip(".").replace(".", ",")
                        if val is not None
                        else ""
                    )
                )
            )
            score = f" ({resolved_q_pts} điểm)" if resolved_q_pts else ""
            stem = str(q.get("stem") or "")
            if not q.get("richDoc") and not q.get("runs"):
                stem = re.sub(
                    r"^(?:Câu|Bài)\s+\d+(?:\s*\([^()\n]* · [^()\n]*\))?\s*[:.]\s+",
                    "",
                    stem,
                    flags=re.IGNORECASE,
                )
            display_num = part_plan["display_numbers"][i - 1] if part_plan is not None else i
            stem_start_idx = len(self.doc.paragraphs)
            self.field(
                stem,
                q.get("richDoc"),
                q.get("runs"),
                prefix=f"{'Bài' if q_type == 'essay' else 'Câu'} {display_num}{score}. ",
                justify=bool(cfg["justify_text"]),
            )
            if q.get("audio"):
                self._add_audio_notice(q["audio"], label=f"Audio câu {display_num}")
            if q.get("options") and len(self.doc.paragraphs) > stem_start_idx:
                for sp in self.doc.paragraphs[stem_start_idx:]:
                    sp.paragraph_format.keep_together = True
                self.doc.paragraphs[-1].paragraph_format.keep_with_next = True
            for f in q.get("formulas", []):
                self.inline(self.doc.add_paragraph(), {"type": "mathInline", "attrs": f})
            for table in q.get("tables", []):
                table_caption = str(table.get("caption") or table.get("title") or "").strip()
                if table_caption:
                    cap_start = len(self.doc.paragraphs)
                    self.blocks(
                        self.doc, field_document(table_caption).get("content", []), bold=True
                    )
                    for cp in self.doc.paragraphs[cap_start:]:
                        cp.alignment = WD_ALIGN_PARAGRAPH.CENTER
                        cp.paragraph_format.keep_with_next = True
                table_rows_doc: list[dict[str, Any]] = []
                headers = table.get("headers")
                if isinstance(headers, list) and headers:
                    table_rows_doc.append(
                        {
                            "content": [
                                {
                                    "type": "tableHeader",
                                    "content": field_document(str(h or ""))["content"],
                                }
                                for h in headers
                            ]
                        }
                    )
                for row in table.get("rows", []):
                    table_rows_doc.append(
                        {
                            "content": [
                                (
                                    {
                                        "type": "tableCell",
                                        "content": [
                                            {
                                                "type": "image",
                                                "attrs": {
                                                    "src": cell.get("data") or cell.get("src"),
                                                    "caption": cell.get("caption", ""),
                                                },
                                            }
                                        ],
                                    }
                                    if isinstance(cell, dict)
                                    and (cell.get("data") or cell.get("src"))
                                    else {
                                        "type": "tableCell",
                                        "content": (
                                            _strip_empty_text_nodes(cell)["content"]
                                            if isinstance(cell, dict) and cell.get("type") == "doc"
                                            else field_document(cell)["content"]
                                        ),
                                    }
                                )
                                for cell in row
                            ]
                        }
                    )
                if table_rows_doc:
                    self.table(self.doc, table_rows_doc)
            for image in q.get("images", []):
                self.picture(
                    image["data"],
                    image.get("caption", ""),
                    image.get("align") or "center",
                    width_px=image.get("width"),
                )
            q_figs: list[dict[str, Any]] = []
            if isinstance(q.get("figure"), dict):
                q_figs.append(q["figure"])
            if isinstance(q.get("figures"), list):
                q_figs.extend(fig for fig in q["figures"] if isinstance(fig, dict))
            for fig in q_figs:
                self.picture(
                    self.assets["figures"][self.figure_at]["png"],
                    fig.get("caption", ""),
                    fig.get("align", "center"),
                )
                self.figure_at += 1
            options = q.get("options", [])
            docs = q.get("optionDocs") or []
            q_type = normalize_question_type(q.get("type"))
            mcq_cols = (
                self._choose_mcq_columns(options, docs)
                if q_type == "mcq" and isinstance(options, list) and len(options) == 4
                else 1
            )
            if mcq_cols in {2, 4}:
                self._write_mcq_grid(options, docs, mcq_cols)
            else:
                for j, option in enumerate(options):
                    opt_start = len(self.doc.paragraphs)
                    if q_type == "truefalse":
                        box_pre = (
                            "[  ] " if not self.teacher and cfg["preset"] == "primary_tt27" else ""
                        )
                        opt_prefix = f"{box_pre}{chr(97 + j)}) "
                    else:
                        opt_prefix = f"{chr(65 + j)}. "
                    clean_opt, clean_doc = strip_option_label_prefix(
                        option,
                        docs[j] if j < len(docs) else None,
                        q_type=q_type,
                    )
                    self.field(
                        clean_opt,
                        clean_doc,
                        prefix=opt_prefix,
                    )
                    for op in self.doc.paragraphs[opt_start:]:
                        op.paragraph_format.keep_together = True
            if not self.teacher and cfg["write_on_paper"]:
                self._write_answer_lines(q, q_type)
            if self.teacher:
                answer = saved_answer_label(q)
                if q.get("variantOptionNote"):
                    self.field(q["variantOptionNote"])
                self.field("Lời giải tham khảo" if q_type == "essay" else "Đáp án " + answer)
                raw_steps = solution_step_fields(q)
                if self.solution_mode != "steps" or not raw_steps:
                    self.blocks(
                        self.doc,
                        solution_document(q.get("explanation"), q.get("explanationDoc"))["content"],
                    )
                if self.solution_mode in {"both", "steps"} and raw_steps:
                    p_steps_head = self.doc.add_paragraph()
                    p_steps_head.paragraph_format.keep_with_next = True
                    p_steps_head.paragraph_format.space_before = Pt(3)
                    p_steps_head.paragraph_format.space_after = Pt(2)
                    r_sh = p_steps_head.add_run("Giải từng bước:")
                    r_sh.bold = True
                    r_sh.font.color.rgb = RGBColor(15, 76, 129)
                    for step_idx, (text, doc) in enumerate(raw_steps, 1):
                        self.blocks(
                            self.doc,
                            solution_document(text, doc)["content"],
                            prefix=f"Bước {step_idx}. ",
                        )
                if q.get("rubric"):
                    self.doc.add_heading("Hướng dẫn chấm", level=2)
                    rows = [
                        {
                            "content": [
                                {"type": "tableHeader", "content": field_document(x)["content"]}
                                for x in ("Bước", "Nội dung / lời giải", "Điểm")
                            ]
                        }
                    ]
                    for j, step in enumerate(q["rubric"], 1):
                        rows.append(
                            {
                                "content": [
                                    {
                                        "type": "tableCell",
                                        "content": field_document(str(j))["content"],
                                    },
                                    {
                                        "type": "tableCell",
                                        "content": field_document(
                                            step.get("text", ""), step.get("richDoc")
                                        )["content"],
                                    },
                                    {
                                        "type": "tableCell",
                                        "content": field_document(
                                            str(step["points"]).replace(".", ",")
                                            if step.get("points") is not None
                                            else (
                                                f"{int(r_val)}"
                                                if (r_val := question_points_value(step))
                                                is not None
                                                and abs(r_val - round(r_val)) < 0.001
                                                else (
                                                    f"{r_val:.2f}".rstrip("0")
                                                    .rstrip(".")
                                                    .replace(".", ",")
                                                    if r_val is not None
                                                    else ""
                                                )
                                            )
                                        )["content"],
                                    },
                                ]
                            }
                        )
                    step_w = max(14.0, round(self.content_width_mm * 0.095, 1))
                    pts_w = max(20.0, round(self.content_width_mm * 0.15, 1))
                    content_w = max(40.0, round(self.content_width_mm - step_w - pts_w, 1))
                    marking_widths = (step_w, content_w, pts_w)
                    marking = self.table(self.doc, rows)
                    for column, width in zip(marking.columns, marking_widths, strict=True):
                        column.width = Mm(width)
                    for row in marking.rows:
                        for cell, width in zip(row.cells, marking_widths, strict=True):
                            cell.width = Mm(width)
                if not clean_teacher:
                    for evidence in q.get("evidence") or []:
                        if isinstance(evidence, dict) and isinstance(evidence.get("quote"), str):
                            self.field(evidence["quote"])
                    ind_check = q.get("independentCheck")
                    if isinstance(ind_check, dict) and ind_check:
                        self._add_independent_check_box(q, ind_check)
                    for warn in match_question_warnings(q, i, self.draft_warnings):
                        self._add_draft_paragraph("Lưu ý rà soát: ", format_draft_warning(warn))
        p_end = self.doc.add_paragraph()
        p_end.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p_end.paragraph_format.space_before = Pt(10)
        p_end.add_run("——— HẾT ———").bold = True
        if (self.official_header or cfg["show_exam_rule_note"]) and not self.teacher:
            note_txt = cfg["rule_note"] or (
                "(Thí sinh không được sử dụng tài liệu. Cán bộ coi thi không giải thích gì thêm.)"
            )
            if note_txt and (cfg["preset"] == "classic" or cfg["show_exam_rule_note"]):
                p_note = self.doc.add_paragraph()
                p_note.alignment = WD_ALIGN_PARAGRAPH.CENTER
                r_note = p_note.add_run(note_txt)
                r_note.italic = True
                r_note.font.size = Pt(max(10, self.font_size - 2))
        if cfg["show_signature_block"]:
            self._write_signature_block()
        output = io.BytesIO()
        self.doc.save(output)
        if output.tell() > 30 * 1024 * 1024:
            raise AIError("export_limit", "Tệp Word vượt 30 MB; tách bớt nội dung.")
        return output.getvalue()


def export_docx(
    exam,
    teacher,
    chrome,
    is_draft: bool = False,
    draft_warnings: list[dict[str, Any]] | None = None,
    *,
    header_config: dict[str, Any] | None = None,
    rendered_assets: dict[str, Any] | None = None,
):
    try:
        return WordWriter(
            exam,
            teacher,
            chrome,
            is_draft=is_draft,
            draft_warnings=draft_warnings,
            header_config=header_config,
            rendered_assets=rendered_assets,
        ).write()
    except AIError:
        raise
    except (ValueError, TypeError, KeyError, IndexError):
        raise AIError(
            "invalid_document", "Nội dung rich/bảng/hình chưa hợp lệ; chưa xuất Word."
        ) from None
