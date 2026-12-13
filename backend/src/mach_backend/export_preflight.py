"""Đối chiếu ngắt trang theo khổ in và rà thành phần OCR trước khi xuất."""

from __future__ import annotations

import hashlib
import json
import math
import re
import unicodedata
from collections.abc import Callable
from typing import Any

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator

from mach_backend.ai_contract import (
    AIError,
    normalize_question_type,
    option_text_key,
    validate_math_markers,
    validate_math_structure,
)
from mach_backend.ai_questions import resolve_independent_verdict, saved_answer_label
from mach_backend.exam_analytics import _detect_multiple_valid_options, exam_choice_groups
from mach_backend.exam_paper_format import (
    build_exam_parts_plan,
    build_teacher_answer_summary,
    effective_page_geometry,
    resolve_exam_paper_config,
)
from mach_backend.exam_spec_export import (
    _add_q4,
    _normalize_objective_question_for_label,
    _q4_to_float,
    _question_quarter_points,
)
from mach_backend.ocr_structured import structure_ocr_reading
from mach_backend.page_geometry import SIZES, page_geometry
from mach_backend.word_export import choose_mcq_columns, solution_step_fields

type OwnerResolver = Callable[[Request], str | None]

DEFAULT_CONTENT_WIDTH_MM = SIZES["A4"][0] - 36.0
BASE_HEADER_HEIGHT_MM = 32.0
QUESTION_BASE_HEIGHT_MM = 10.0
LINE_HEIGHT_MM = 6.2
CHARS_PER_LINE = 78
OPTION_CHARS_PER_LINE = 72
RUBRIC_CHARS_PER_LINE = 68
TABLE_BASE_HEIGHT_MM = 8.0
TABLE_ROW_MIN_HEIGHT_MM = 8.5
IMAGE_HEIGHT_MM = 68.0
FIGURE_HEIGHT_MM = 62.0
DISPLAY_FORMULA_HEIGHT_MM = 14.0
INLINE_FORMULA_HEIGHT_MM = 7.5
ESSAY_EMPTY_SPACE_MM = 12.0

_LOCATION_PAGE_RE = re.compile(r"\b(?:trang|slide|page)\s*(\d+)\b", re.IGNORECASE)
_MATH_UNCERTAIN_REASONS: frozenset[str] = frozenset(
    {"unbalanced_dollar", "unbalanced_math_delimiter", "unbalanced_braces"}
)

_OCR_REASON_LABELS: dict[str, str] = {
    "page_needs_review": "trang tài liệu quét được đánh dấu cần giáo viên duyệt",
    "needs_ocr": "trang chưa được nhận dạng chữ (cần đọc lại từ tệp gốc)",
    "uncertain_tokens": "có đoạn hoặc từ chưa chắc chắn sau khi quét tài liệu",
    "page_marked_uncertain": "trang tài liệu được đánh dấu có nội dung chưa chắc chắn",
    "unknown_marker": "chứa nhãn đánh dấu phần chưa đọc rõ",
    "replacement_char": "chứa ký tự bị lỗi phông hoặc ký tự lạ không hiển thị được",
    "unbalanced_dollar": "công thức Toán học bị thiếu dấu $ mở hoặc đóng",
    "unbalanced_math_delimiter": "dấu mở và đóng công thức Toán học không khớp nhau",
    "unbalanced_braces": "ngoặc nhọn {} trong công thức Toán học chưa cân bằng",
    "invalid_math": "công thức Toán học có lỗi cú pháp",
    "unclosed_figure_tag": "khối hình minh họa bị thiếu dấu đóng hoặc mở",
    "unclosed_svg_tag": "hình vẽ minh họa có cấu trúc thẻ chưa hoàn chỉnh",
    "figure_placeholder": "chứa khung giữ chỗ hình minh họa cần chèn ảnh thật",
    "source_page_needs_review": "liên kết tới trang tài liệu nguồn cần giáo viên duyệt",
    "question_ocr_needs_review": "câu hỏi được trích từ bản quét cần giáo viên kiểm tra lại",
    "question_needs_review": "câu hỏi đang được đánh dấu cần giáo viên rà soát lại",
}


def _reject_bool_int(value: Any, *, field_name: str) -> Any:
    if isinstance(value, bool):
        label = "Số thứ tự trang" if field_name == "page" else field_name
        raise ValueError(f"{label} phải là số nguyên dương.")
    return value


class EditorPageSnapshot(BaseModel):
    """Ảnh chụp phân trang trên bàn soạn của trình duyệt để đối chiếu với bản in A4."""

    model_config = ConfigDict(extra="forbid")

    page: int = Field(ge=1, le=5000)
    questionIds: list[str] = Field(max_length=500)
    oversize: bool = False

    @field_validator("page", mode="before")
    @classmethod
    def check_page_not_bool(cls, value: Any) -> Any:
        return _reject_bool_int(value, field_name="page")


class ExportPreflightRequest(BaseModel):
    """Dữ liệu đầu vào kiểm tra tiền xuất bản in cho `POST /api/exports/preflight`."""

    model_config = ConfigDict(extra="forbid")

    exam: dict[str, Any]
    editorPages: list[EditorPageSnapshot] | None = Field(default=None, max_length=500)
    headerConfig: dict[str, Any] | None = None
    officialHeader: bool | None = None

    @field_validator("exam")
    @classmethod
    def check_exam_has_questions(cls, value: dict[str, Any]) -> dict[str, Any]:
        questions = value.get("questions")
        if not isinstance(questions, list):
            raise ValueError("Đề thi bắt buộc phải có danh sách câu hỏi hợp lệ.")
        for idx, item in enumerate(questions, 1):
            if not isinstance(item, dict):
                raise ValueError(f"Dữ liệu câu {idx} trong danh sách câu hỏi chưa đúng định dạng.")
        return value


INLINE_IMAGE_HEIGHT_MM = 48.0

_PREFLIGHT_TYPE_ALIASES: dict[str, str] = {
    "mcq": "mcq",
    "choice": "mcq",
    "multiple_choice": "mcq",
    "multiple choice": "mcq",
    "multichoice": "mcq",
    "trac_nghiem": "mcq",
    "trac nghiem": "mcq",
    "trắc nghiệm": "mcq",
    "nhiều lựa chọn": "mcq",
    "nhieu lua chon": "mcq",
    "truefalse": "truefalse",
    "true_false": "truefalse",
    "true false": "truefalse",
    "tf": "truefalse",
    "đúng sai": "truefalse",
    "dung_sai": "truefalse",
    "dungsai": "truefalse",
    "dung sai": "truefalse",
    "short": "short",
    "short_answer": "short",
    "short answer": "short",
    "shortanswer": "short",
    "trả lời ngắn": "short",
    "tra_loi_ngan": "short",
    "traloingan": "short",
    "tra loi ngan": "short",
    "essay": "essay",
    "tu_luan": "essay",
    "tuluan": "essay",
    "tu luan": "essay",
    "tự luận": "essay",
}


def _normalize_preflight_question_type(raw_type: Any, ordinal: int) -> str:
    if raw_type is None:
        return "mcq"
    if not isinstance(raw_type, str):
        raise AIError(
            "invalid_question", f"Loại câu ở câu {ordinal} không hợp lệ.", http_status=422
        )
    cleaned = unicodedata.normalize("NFC", raw_type).strip()
    if not cleaned:
        return "mcq"
    folded = " ".join(re.sub(r"[-–—−_/]+", " ", cleaned.casefold()).split())
    mapped = _PREFLIGHT_TYPE_ALIASES.get(cleaned.casefold()) or _PREFLIGHT_TYPE_ALIASES.get(folded)
    if mapped is not None:
        return mapped
    via_contract = normalize_question_type(cleaned, default="")
    if via_contract in {"mcq", "truefalse", "short", "essay"}:
        return via_contract
    raise AIError(
        "invalid_question",
        f"Loại câu '{cleaned}' ở câu {ordinal} chưa được hỗ trợ.",
        http_status=422,
    )


def _add_unique(target: list[str], item: str) -> None:
    if item not in target:
        target.append(item)


def _has_code_mark(node: dict[str, Any]) -> bool:
    marks = node.get("marks")
    return isinstance(marks, list) and any(
        isinstance(mark, dict) and mark.get("type") == "code" for mark in marks
    )


def _walk_rich_doc(node: Any, depth: int = 0) -> tuple[list[str], list[tuple[str, bool]], int]:
    """Duyệt TipTap richDoc an toàn độ sâu: trả về chữ, mathInline và số hàng bảng."""
    if not isinstance(node, dict) or depth > 64:
        return [], [], 0
    kind = node.get("type")
    if kind == "text":
        text = node.get("text")
        return ([text] if isinstance(text, str) else []), [], 0
    if kind == "mathInline":
        attrs = node.get("attrs")
        if isinstance(attrs, dict):
            latex = str(attrs.get("latex") or "")
            display = bool(attrs.get("display"))
            marker = f"$${latex}$$" if display else f"${latex}$"
            return [marker], [(latex, display)], 0
        return [], [], 0
    if kind == "hardBreak":
        return ["\n"], [], 0

    texts: list[str] = []
    maths: list[tuple[str, bool]] = []
    table_rows = 1 if kind == "tableRow" else 0
    children = node.get("content")
    if isinstance(children, list):
        for child in children:
            c_texts, c_maths, c_rows = _walk_rich_doc(child, depth + 1)
            texts.extend(c_texts)
            maths.extend(c_maths)
            table_rows += c_rows
    if kind in {"paragraph", "heading", "listItem", "blockquote"} and texts:
        texts.append("\n")
    return texts, maths, table_rows


def _collect_non_code_doc_math(node: Any) -> tuple[list[str], list[tuple[str, bool]]]:
    """Thu thập các đoạn văn bản ngoài `code`/`codeBlock` theo từng khối và các `mathInline`."""
    blocks: list[str] = []
    maths: list[tuple[str, bool]] = []

    def _flush(buf: list[str]) -> None:
        chunk = "".join(buf)
        if chunk.strip():
            blocks.append(chunk)
        buf.clear()

    def _walk(cur: Any, buf: list[str], depth: int) -> None:
        if not isinstance(cur, dict) or depth > 64:
            return
        kind = cur.get("type")
        if kind == "codeBlock":
            buf.append(" ")
            return
        if kind == "text":
            if _has_code_mark(cur):
                buf.append(" ")
            else:
                text = cur.get("text")
                if isinstance(text, str) and text:
                    buf.append(text)
            return
        if kind == "hardBreak":
            buf.append("\n")
            return
        if kind == "mathInline":
            attrs = cur.get("attrs")
            if isinstance(attrs, dict) and isinstance(attrs.get("latex"), str):
                maths.append((attrs["latex"], bool(attrs.get("display"))))
            buf.append(" ")
            return
        children = cur.get("content")
        if not isinstance(children, list):
            return
        is_block_boundary = kind in {"paragraph", "heading", "tableCell", "tableHeader"}
        if is_block_boundary:
            _flush(buf)
            sub_buf: list[str] = []
            for child in children:
                _walk(child, sub_buf, depth + 1)
            _flush(sub_buf)
            return
        for child in children:
            _walk(child, buf, depth + 1)

    root_buf: list[str] = []
    _walk(node, root_buf, 0)
    _flush(root_buf)
    return blocks, maths


def _rich_doc_has_content(node: Any, depth: int = 0) -> bool:
    if not isinstance(node, dict) or depth > 64:
        return False
    kind = node.get("type")
    if kind in {"image", "table", "mathInline"}:
        return True
    if kind == "text":
        text = node.get("text")
        return isinstance(text, str) and bool(text.strip())
    children = node.get("content")
    if isinstance(children, list):
        return any(_rich_doc_has_content(child, depth + 1) for child in children)
    return False


def _rich_doc_image_counts(node: Any, depth: int = 0) -> tuple[int, int]:
    """Đếm `(block_images, inline_images)` trong cây TipTap richDoc."""
    if not isinstance(node, dict) or depth > 64:
        return 0, 0
    if node.get("type") == "image":
        return (1, 0) if depth <= 1 else (0, 1)
    children = node.get("content")
    if not isinstance(children, list):
        return 0, 0
    blk_total = 0
    inl_total = 0
    for child in children:
        c_blk, c_inl = _rich_doc_image_counts(child, depth + 1)
        blk_total += c_blk
        inl_total += c_inl
    return blk_total, inl_total


def _rich_doc_has_image(node: Any, depth: int = 0) -> bool:
    blk, inl = _rich_doc_image_counts(node, depth)
    return (blk + inl) > 0


def _rich_doc_dedup_parts(node: Any, depth: int = 0) -> list[str]:
    if not isinstance(node, dict) or depth > 64:
        return []
    kind = node.get("type")
    if kind == "text":
        text = node.get("text")
        return [text] if isinstance(text, str) else []
    if kind == "hardBreak":
        return [" "]
    if kind == "mathInline":
        attrs = node.get("attrs")
        if isinstance(attrs, dict):
            latex = str(attrs.get("latex") or "")
            return [f"$${latex}$$" if attrs.get("display") else f"${latex}$"]
        return []
    if kind == "image":
        raw_attrs = node.get("attrs")
        attrs = raw_attrs if isinstance(raw_attrs, dict) else {}
        src = str(attrs.get("src") or attrs.get("data") or "").strip()
        alt = unicodedata.normalize(
            "NFC", str(attrs.get("alt") or attrs.get("caption") or "")
        ).strip()
        return [f" [img:{src}|{alt}] "]
    parts: list[str] = []
    children = node.get("content")
    if isinstance(children, list):
        for child in children:
            parts.extend(_rich_doc_dedup_parts(child, depth + 1))
    if kind == "table":
        return [" [table:", *parts, "] "]
    block_kinds = {
        "paragraph",
        "heading",
        "listItem",
        "blockquote",
        "tableRow",
        "tableCell",
        "tableHeader",
    }
    if kind in block_kinds and parts:
        parts.append(" ")
    return parts


def _option_slot_non_empty(options_list: list[Any], option_docs: list[Any], idx: int) -> bool:
    opt_val = options_list[idx] if idx < len(options_list) else None
    opt_doc = option_docs[idx] if idx < len(option_docs) else None
    if isinstance(opt_val, str) and opt_val.strip():
        return True
    return (opt_val is None or isinstance(opt_val, str)) and _rich_doc_has_content(opt_doc)


def _option_dedup_key(opt: Any, opt_doc: Any) -> str:
    opt_key = option_text_key(opt) if isinstance(opt, str) else ""
    doc_key = (
        option_text_key("".join(_rich_doc_dedup_parts(opt_doc)))
        if isinstance(opt_doc, dict)
        else ""
    )
    if opt_key and doc_key:
        if opt_key == doc_key or opt_key in doc_key:
            return doc_key
        return f"{opt_key} {doc_key}"
    return doc_key or opt_key


def _question_stem_text(question: dict[str, Any]) -> str:
    raw = question.get("stem")
    if isinstance(raw, str) and raw.strip():
        return raw
    rich_doc = question.get("richDoc")
    if isinstance(rich_doc, dict):
        texts, _, _ = _walk_rich_doc(rich_doc)
        return "".join(texts).strip()
    return raw if isinstance(raw, str) else ""


def _font_scale(
    exam: dict[str, Any],
    paper_cfg: dict[str, Any] | None = None,
) -> float:
    layout = exam.get("layout")
    raw_size = layout.get("fontSize") if isinstance(layout, dict) else None
    has_raw = (
        isinstance(raw_size, (int, float))
        and not isinstance(raw_size, bool)
        and math.isfinite(raw_size)
    )
    if isinstance(paper_cfg, dict):
        preset_key = str(paper_cfg.get("preset") or "classic").strip().lower()
        cfg_fs = paper_cfg.get("font_size")
        if preset_key != "classic" and isinstance(cfg_fs, (int, float)):
            clamped_cfg = min(22.0, max(10.0, float(cfg_fs)))
            return 0.88 if abs(clamped_cfg - 12.0) <= 0.05 else clamped_cfg / 13.0
    if not has_raw:
        return 1.0
    clamped = min(22.0, max(10.0, float(raw_size)))
    return clamped / 13.0


def _estimate_text_height_mm(
    text: str,
    *,
    chars_per_line: int = CHARS_PER_LINE,
    scale: float = 1.0,
    width_ratio: float = 1.0,
) -> float:
    cleaned = text.strip()
    if not cleaned:
        return LINE_HEIGHT_MM * scale
    effective_chars = max(24, int(chars_per_line * width_ratio / max(0.8, scale)))
    total_lines = 0
    for paragraph in cleaned.splitlines():
        line = paragraph.strip()
        total_lines += max(1, math.ceil(len(line) / effective_chars)) if line else 1
    height = total_lines * LINE_HEIGHT_MM * scale
    # Cộng thêm khoảng đệm cho công thức hiển thị khối hoặc phân số/căn bậc cao trong văn bản.
    display_chunks = cleaned.count("$$") // 2 + cleaned.count(r"\[")
    height += display_chunks * 8.0 * scale
    return height


def _resolve_preflight_header(
    exam: dict[str, Any], header_config: dict[str, Any] | None = None
) -> tuple[bool | None, dict[str, Any]]:
    raw_layout = exam.get("layout")
    layout: dict[str, Any] = raw_layout if isinstance(raw_layout, dict) else {}
    raw_layout_hc = layout.get("headerConfig")
    layout_hc: dict[str, Any] = raw_layout_hc if isinstance(raw_layout_hc, dict) else {}
    merged: dict[str, Any] = {
        **layout_hc,
        **(header_config if isinstance(header_config, dict) else {}),
    }
    if "officialHeader" in merged and merged["officialHeader"] is not None:
        explicit: bool | None = bool(merged["officialHeader"])
    elif "officialHeader" in layout and layout["officialHeader"] is not None:
        explicit = bool(layout["officialHeader"])
    elif isinstance(header_config, dict) and (
        str(header_config.get("department") or "").strip()
        or str(header_config.get("school") or "").strip()
    ):
        explicit = True
    else:
        explicit = None
    return explicit, merged


def _estimate_header_height_mm(
    exam: dict[str, Any],
    *,
    scale: float,
    width_ratio: float,
    official_header: bool | None = None,
) -> float:
    base_mm = 22.0 if official_header is False else BASE_HEADER_HEIGHT_MM
    height = base_mm * scale
    instructions = exam.get("instructions")
    if isinstance(instructions, str) and instructions.strip():
        height += _estimate_text_height_mm(instructions, scale=scale, width_ratio=width_ratio) + 3.0
    quote = exam.get("quote")
    if isinstance(quote, dict):
        quote_text = quote.get("text")
        if isinstance(quote_text, str) and quote_text.strip():
            height += 10.0 + _estimate_text_height_mm(
                quote_text, scale=scale, width_ratio=width_ratio
            )
    data_rows = exam.get("data")
    questions = exam.get("questions") or []
    uses_linked_table = any(
        isinstance(q, dict)
        and (q.get("dataLinked") is True or q.get("rule") in {"max", "difference"})
        for q in questions
    )
    if uses_linked_table and isinstance(data_rows, list) and data_rows:
        height += 12.0 + len(data_rows) * 7.5 + 42.0
    return height


def _estimate_rich_doc_extra_mm(
    doc: dict[str, Any],
    *,
    scale: float,
) -> float:
    extra = 0.0
    _, maths, table_rows = _walk_rich_doc(doc)
    if table_rows > 0:
        extra += TABLE_BASE_HEIGHT_MM + table_rows * TABLE_ROW_MIN_HEIGHT_MM * scale
    disp_count = sum(1 for _, is_disp in maths if is_disp)
    if disp_count > 0:
        extra += disp_count * 6.0 * scale
    blk_imgs, inl_imgs = _rich_doc_image_counts(doc)
    extra += blk_imgs * IMAGE_HEIGHT_MM + inl_imgs * INLINE_IMAGE_HEIGHT_MM
    return extra


def _estimate_option_section_height_mm(
    question: dict[str, Any],
    *,
    scale: float,
    width_ratio: float,
    mcq_layout: str = "single",
    mcq_columns: int = 1,
) -> float:
    raw_options = question.get("options")
    options = raw_options if isinstance(raw_options, list) else []
    raw_option_docs = question.get("optionDocs")
    option_docs = raw_option_docs if isinstance(raw_option_docs, list) else []
    opt_slots = max(len(options), len(option_docs))
    if opt_slots <= 0:
        return 0.0

    cols = (
        choose_mcq_columns(options, option_docs, mcq_layout=mcq_layout, mcq_columns=mcq_columns)
        if mcq_layout in {"auto", "fixed"} and opt_slots == 4
        else 1
    )
    per_slot_chars = max(14, int(OPTION_CHARS_PER_LINE / cols))
    slot_heights: list[float] = []
    for idx in range(opt_slots):
        opt_val = options[idx] if idx < len(options) else ""
        opt_doc = option_docs[idx] if idx < len(option_docs) else None
        opt_text = str(opt_val or "")
        if not opt_text.strip() and isinstance(opt_doc, dict):
            doc_texts, _, _ = _walk_rich_doc(opt_doc)
            opt_text = "".join(doc_texts).strip()
        slot_h = _estimate_text_height_mm(
            opt_text, chars_per_line=per_slot_chars, scale=scale, width_ratio=width_ratio
        )
        if isinstance(opt_doc, dict):
            _, opt_maths, opt_rows = _walk_rich_doc(opt_doc)
            if opt_rows > 0:
                slot_h += TABLE_BASE_HEIGHT_MM + opt_rows * TABLE_ROW_MIN_HEIGHT_MM * scale
            opt_disp = sum(1 for _, is_disp in opt_maths if is_disp)
            if opt_disp > 0:
                slot_h += opt_disp * 6.0 * scale
            opt_blk, opt_inl = _rich_doc_image_counts(opt_doc)
            slot_h += (opt_blk + opt_inl) * INLINE_IMAGE_HEIGHT_MM
        slot_heights.append(slot_h + 1.6 * scale)

    row_total = 0.0
    for start in range(0, len(slot_heights), cols):
        row_total += max(slot_heights[start : start + cols])
    return 4.0 * scale + row_total


def _estimate_teacher_extras_height_mm(
    question: dict[str, Any],
    *,
    scale: float,
    width_ratio: float,
    solution_mode: str = "both",
) -> float:
    extra = 0.0
    exp_doc = question.get("explanationDoc")
    exp_text = str(question.get("explanation") or "").strip()
    if isinstance(exp_doc, dict):
        e_texts, _, _ = _walk_rich_doc(exp_doc)
        extra += 4.5 * scale + _estimate_text_height_mm(
            "".join(e_texts).strip() or exp_text, scale=scale, width_ratio=width_ratio
        )
        extra += _estimate_rich_doc_extra_mm(exp_doc, scale=scale)
    elif exp_text:
        extra += 4.5 * scale + _estimate_text_height_mm(
            exp_text, scale=scale, width_ratio=width_ratio
        )

    steps = solution_step_fields(question) if solution_mode in {"both", "steps"} else []
    if steps:
        extra += 6.5 * scale
        for step_text, step_doc in steps:
            if isinstance(step_doc, dict):
                s_texts, _, _ = _walk_rich_doc(step_doc)
                txt = "".join(s_texts).strip() or str(step_text or "").strip()
                extra += _estimate_text_height_mm(txt, scale=scale, width_ratio=width_ratio)
                extra += _estimate_rich_doc_extra_mm(step_doc, scale=scale) + 2.4 * scale
            elif str(step_text or "").strip():
                extra += (
                    _estimate_text_height_mm(str(step_text), scale=scale, width_ratio=width_ratio)
                    + 2.4 * scale
                )

    indep = question.get("independentCheck")
    if isinstance(indep, dict):
        indep_parts = [
            str(indep.get(k) or "").strip()
            for k in ("status", "method", "result", "summary", "note", "reason")
            if str(indep.get(k) or "").strip()
        ]
        if indep_parts:
            extra += 6.0 * scale + _estimate_text_height_mm(
                " ".join(indep_parts), scale=scale, width_ratio=width_ratio
            )

    evidence = question.get("evidence")
    if isinstance(evidence, dict):
        ev_quote = str(evidence.get("quote") or "").strip()
        if ev_quote:
            extra += 5.5 * scale + _estimate_text_height_mm(
                ev_quote, scale=scale, width_ratio=width_ratio
            )

    return extra + (5.5 * scale if extra > 0 else 0.0)


def _estimate_question_height_mm(
    question: dict[str, Any],
    q_type: str,
    *,
    scale: float,
    width_ratio: float,
    include_teacher: bool = True,
    solution_mode: str = "both",
    mcq_layout: str = "single",
    mcq_columns: int = 1,
    write_on_paper: bool = False,
) -> float:
    height = QUESTION_BASE_HEIGHT_MM * scale

    stem_text = _question_stem_text(question)
    height += _estimate_text_height_mm(stem_text, scale=scale, width_ratio=width_ratio)

    # Nếu richDoc chứa bảng, ảnh hoặc công thức display nhúng thì tính thêm chiều cao tương ứng.
    rich_doc = question.get("richDoc")
    if isinstance(rich_doc, dict):
        _, rich_maths, rich_table_rows = _walk_rich_doc(rich_doc)
        if rich_table_rows > 0:
            height += TABLE_BASE_HEIGHT_MM + rich_table_rows * TABLE_ROW_MIN_HEIGHT_MM * scale
        display_in_rich = sum(1 for _, is_display in rich_maths if is_display)
        if display_in_rich > 0:
            height += display_in_rich * 6.0 * scale
        blk_imgs, inl_imgs = _rich_doc_image_counts(rich_doc)
        height += blk_imgs * IMAGE_HEIGHT_MM + inl_imgs * INLINE_IMAGE_HEIGHT_MM

    # Công thức tách khối ở q.formulas.
    formulas = question.get("formulas")
    if isinstance(formulas, list):
        for formula in formulas:
            if not isinstance(formula, dict):
                continue
            latex = str(formula.get("latex") or "")
            is_display = formula.get("display") is not False
            if is_display:
                extra_rows = latex.count(r"\\")
                height += (DISPLAY_FORMULA_HEIGHT_MM + extra_rows * 6.5) * scale
            else:
                height += INLINE_FORMULA_HEIGHT_MM * scale

    # Bảng dữ liệu đính kèm ở q.tables.
    tables = question.get("tables")
    if isinstance(tables, list):
        for table in tables:
            if not isinstance(table, dict):
                continue
            rows = table.get("rows")
            if not isinstance(rows, list) or not rows:
                height += TABLE_BASE_HEIGHT_MM
                continue
            height += TABLE_BASE_HEIGHT_MM
            for row in rows:
                if not isinstance(row, list) or not row:
                    height += TABLE_ROW_MIN_HEIGHT_MM * scale
                    continue
                col_width = max(12, int(CHARS_PER_LINE * width_ratio / max(1, len(row))))
                row_height = TABLE_ROW_MIN_HEIGHT_MM * scale
                for cell in row:
                    if isinstance(cell, dict):
                        if cell.get("type") == "doc":
                            c_texts, _, c_rows = _walk_rich_doc(cell)
                            cell_text = "".join(c_texts).strip()
                            cell_lines = max(1, math.ceil(len(cell_text) / col_width))
                            cell_h = (
                                max(TABLE_ROW_MIN_HEIGHT_MM, cell_lines * 5.8 + 2.8) * scale
                                + c_rows * TABLE_ROW_MIN_HEIGHT_MM * scale
                            )
                            if _rich_doc_has_image(cell):
                                cell_h = max(cell_h, 48.0)
                        elif "data" in cell or "src" in cell:
                            cap = str(cell.get("caption") or "").strip()
                            cap_h = 5.0 * scale if cap else 0.0
                            cell_h = 48.0 + cap_h
                        else:
                            cell_lines = max(1, math.ceil(len(str(cell or "").strip()) / col_width))
                            cell_h = max(TABLE_ROW_MIN_HEIGHT_MM, cell_lines * 5.8 + 2.8) * scale
                    else:
                        cell_lines = max(1, math.ceil(len(str(cell or "").strip()) / col_width))
                        cell_h = max(TABLE_ROW_MIN_HEIGHT_MM, cell_lines * 5.8 + 2.8) * scale
                    row_height = max(row_height, cell_h)
                height += row_height

    # Ảnh nhúng q.images và hình hình học q.figure.
    images = question.get("images")
    if isinstance(images, list):
        for image in images:
            if not isinstance(image, dict):
                continue
            caption = str(image.get("caption") or "").strip()
            caption_extra = (
                _estimate_text_height_mm(caption, scale=scale, width_ratio=width_ratio)
                - LINE_HEIGHT_MM * scale
                if caption
                else 0.0
            )
            height += IMAGE_HEIGHT_MM + max(0.0, caption_extra)

    if isinstance(question.get("figure"), dict):
        height += FIGURE_HEIGHT_MM

    # Các phương án A/B/C/D hoặc mệnh đề Đúng/Sai (tính cả optionDocs chứa ảnh/công thức/bảng).
    height += _estimate_option_section_height_mm(
        question,
        scale=scale,
        width_ratio=width_ratio,
        mcq_layout=mcq_layout,
        mcq_columns=mcq_columns,
    )

    # Barem chấm điểm và lời giải chi tiết (bản giáo viên / hướng dẫn chấm).
    rubric = question.get("rubric")
    if include_teacher and isinstance(rubric, list) and rubric:
        height += 8.0 * scale
        for step in rubric:
            if not isinstance(step, dict):
                continue
            step_text = str(
                step.get("text")
                or step.get("criterion")
                or step.get("content")
                or step.get("step")
                or ""
            )
            height += (
                _estimate_text_height_mm(
                    step_text,
                    chars_per_line=RUBRIC_CHARS_PER_LINE,
                    scale=scale,
                    width_ratio=width_ratio,
                )
                + 2.5 * scale
            )
    elif q_type == "essay":
        if not include_teacher and write_on_paper:
            height += ESSAY_EMPTY_SPACE_MM * 2.0 * scale
        elif not include_teacher or not (isinstance(rubric, list) and rubric):
            height += ESSAY_EMPTY_SPACE_MM * scale

    if include_teacher:
        height += _estimate_teacher_extras_height_mm(
            question,
            scale=scale,
            width_ratio=width_ratio,
            solution_mode=solution_mode,
        )

    return round(height, 2)


def _is_question_approved(question: dict[str, Any], exam: dict[str, Any] | None = None) -> bool:
    version = question.get("v")
    raw_app = question.get("approval")
    approval: dict[str, Any] = raw_app if isinstance(raw_app, dict) else {}
    raw_ver = question.get("check")
    verification: dict[str, Any] = raw_ver if isinstance(raw_ver, dict) else {}
    if approval.get("status") == "approved" and (
        version is None or approval.get("version") == version
    ):
        return True
    if verification.get("status") == "approved" and (
        version is None or verification.get("version") == version
    ):
        return True
    has_stale_approval = (
        version is not None
        and isinstance(approval.get("version"), int)
        and approval.get("version") != version
    )
    if has_stale_approval:
        return False
    q_status = str(question.get("approvalStatus") or "").strip().casefold()
    if q_status == "approved":
        return True
    if q_status == "rejected":
        return False
    if q_status != "draft" and question.get("approved") is True:
        return True
    if isinstance(exam, dict):
        exam_wf = str(exam.get("workflowStatus") or "").strip().casefold()
        exam_app = str(exam.get("approvalStatus") or "").strip().casefold()
        exam_draft = str(exam.get("draftStatus") or "").strip().casefold()
        return (
            exam_wf in {"approved", "printed"}
            or exam_app == "approved"
            or exam_draft in {"approved", "finalized"}
        )
    return False


def data_snapshot_hash(data: Any) -> str:
    """Tính mã băm chuẩn cho bảng dữ kiện liên kết (UC8)."""
    canonical = json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _normalize_nfc_obj(obj: Any, depth: int = 0) -> Any:
    if depth > 32:
        return obj
    if isinstance(obj, str):
        return unicodedata.normalize("NFC", obj)
    if isinstance(obj, list):
        return [_normalize_nfc_obj(item, depth + 1) for item in obj]
    if isinstance(obj, dict):
        return {
            (unicodedata.normalize("NFC", k) if isinstance(k, str) else k): _normalize_nfc_obj(
                v, depth + 1
            )
            for k, v in obj.items()
        }
    return obj


def _data_hash_matches(given_hash: str, data: Any) -> bool:
    for candidate in (data, _normalize_nfc_obj(data)):
        if given_hash == data_snapshot_hash(candidate):
            return True
        alt = json.dumps(candidate, ensure_ascii=False, sort_keys=True)
        if given_hash == hashlib.sha256(alt.encode("utf-8")).hexdigest():
            return True
    return False


def _extract_explanation_numbers(text: str) -> list[float]:
    if not text:
        return []
    norm_text = unicodedata.normalize("NFC", text)
    cleaned = re.sub(r"\b(?:Bảng|Câu|Bài|Hình|Mục)\s+\d+\b", " ", norm_text, flags=re.IGNORECASE)
    nums: list[float] = []
    for raw in re.findall(r"(?<![A-Za-zÀ-ỹ0-9_])(-?\d+(?:[.,]\d+)?)", cleaned):
        try:
            val = float(raw.replace(",", "."))
        except ValueError:
            continue
        if math.isfinite(val):
            nums.append(val)
    return nums


def _parse_numeric_option(option: Any) -> float | None:
    if not isinstance(option, str):
        return None
    norm_opt = unicodedata.normalize("NFC", option).replace("−", "-")
    m = re.fullmatch(
        r"\s*(-?\d+(?:[.,]\d+)?)\s*(?:[A-Za-zÀ-ỹ%/°]+(?:\s+[A-Za-zÀ-ỹ%/°]+)*)?\s*",
        norm_opt,
    )
    if not m:
        return None
    try:
        val = float(m.group(1).replace(",", "."))
    except ValueError:
        return None
    return val if math.isfinite(val) else None


def _audit_linked_data_question(
    question: dict[str, Any],
    ordinal: int,
    q_id: str,
    exam: dict[str, Any],
) -> list[dict[str, Any]]:
    """UC8: đối chiếu câu hỏi liên kết Bảng 1 về giá trị tính lại, đáp án, hash và giải thích."""
    rule = question.get("rule")
    is_linked = question.get("dataLinked") is True or rule in {"max", "difference"}
    if not is_linked:
        return []

    issues: list[dict[str, Any]] = []
    raw_data = exam.get("data")
    data_rows: list[tuple[str, float]] = []
    if isinstance(raw_data, list):
        for row in raw_data:
            if not isinstance(row, dict):
                continue
            val = row.get("value")
            if isinstance(val, (int, float)) and not isinstance(val, bool) and math.isfinite(val):
                label = unicodedata.normalize("NFC", str(row.get("label") or "")).strip()
                data_rows.append((label, float(val)))

    if not data_rows:
        issues.append(
            {
                "code": "linked_data_mismatch",
                "severity": "blocking",
                "questionId": q_id,
                "ordinal": ordinal,
                "field": "data",
                "message": f"Câu {ordinal} liên kết bảng dữ kiện nhưng bảng dữ liệu đang trống.",
            }
        )
        return issues

    snap_hash = question.get("dataSnapshotHash")
    if (
        isinstance(snap_hash, str)
        and snap_hash.strip()
        and not _data_hash_matches(snap_hash.strip(), raw_data)
    ):
        issues.append(
            {
                "code": "linked_data_mismatch",
                "severity": "blocking",
                "questionId": q_id,
                "ordinal": ordinal,
                "field": "dataSnapshotHash",
                "message": (
                    f"Bảng 1 đã thay đổi sau lần kiểm tra Câu {ordinal}. Hãy kiểm tra lại câu này."
                ),
            }
        )

    check_obj = question.get("check")
    if isinstance(check_obj, dict) and check_obj.get("status") == "review":
        issues.append(
            {
                "code": "linked_data_mismatch",
                "severity": "blocking",
                "questionId": q_id,
                "ordinal": ordinal,
                "field": "check",
                "message": (f"Câu {ordinal} cần được kiểm tra lại theo số liệu trong Bảng 1."),
            }
        )

    raw_options = question.get("options")
    options: list[Any] = raw_options if isinstance(raw_options, list) else []
    raw_option_docs = question.get("optionDocs")
    option_docs: list[Any] = raw_option_docs if isinstance(raw_option_docs, list) else []
    ans = question.get("answer")
    explanation = unicodedata.normalize("NFC", str(question.get("explanation") or ""))
    if not explanation.strip() and isinstance(question.get("explanationDoc"), dict):
        exp_texts, _, _ = _walk_rich_doc(question["explanationDoc"])
        explanation = unicodedata.normalize("NFC", "".join(exp_texts))
    exp_nums = _extract_explanation_numbers(explanation)
    valid_data_vals = [v for _, v in data_rows]

    def _in_vals(target: float, pool: list[float]) -> bool:
        return any(math.isclose(target, item, rel_tol=0.0, abs_tol=1e-6) for item in pool)

    def _option_text_nfc(idx: int) -> str:
        opt_val = options[idx] if idx < len(options) else None
        if isinstance(opt_val, str) and opt_val.strip():
            return unicodedata.normalize("NFC", opt_val).strip()
        opt_doc = option_docs[idx] if idx < len(option_docs) else None
        if isinstance(opt_doc, dict):
            doc_texts, _, _ = _walk_rich_doc(opt_doc)
            return unicodedata.normalize("NFC", "".join(doc_texts)).strip()
        return ""

    if rule == "max":
        max_val = max(valid_data_vals)
        max_indices = [
            i
            for i, (_, v) in enumerate(data_rows)
            if math.isclose(v, max_val, rel_tol=0.0, abs_tol=1e-6)
        ]
        if len(max_indices) != 1:
            issues.append(
                {
                    "code": "linked_data_mismatch",
                    "severity": "blocking",
                    "questionId": q_id,
                    "ordinal": ordinal,
                    "field": "options",
                    "message": f"Câu {ordinal}: có nhiều mục cùng giá trị lớn nhất trong Bảng 1.",
                }
            )
        else:
            expected_label = data_rows[max_indices[0]][0]
            opt_count = max(len(options), len(option_docs))
            opt_matches = [
                i
                for i in range(opt_count)
                if _option_text_nfc(i).casefold() == expected_label.casefold()
            ]
            if len(opt_matches) != 1 or (type(ans) is int and ans != opt_matches[0]):
                issues.append(
                    {
                        "code": "linked_data_mismatch",
                        "severity": "blocking",
                        "questionId": q_id,
                        "ordinal": ordinal,
                        "field": "answer",
                        "message": (
                            f"Câu {ordinal}: đáp án/phương án chưa khớp mục lớn nhất "
                            f"({expected_label}) theo Bảng 1."
                        ),
                    }
                )
        if exp_nums:
            stale = not _in_vals(max_val, exp_nums) or any(
                not _in_vals(n, valid_data_vals)
                and not math.isclose(n, len(data_rows), abs_tol=1e-6)
                for n in exp_nums
            )
            if stale:
                issues.append(
                    {
                        "code": "linked_data_explanation_stale",
                        "severity": "blocking",
                        "questionId": q_id,
                        "ordinal": ordinal,
                        "field": "explanation",
                        "message": (
                            f"Câu {ordinal}: lời giải chứa số liệu cũ chưa khớp giá trị lớn nhất "
                            f"({max_val:g}) của Bảng 1."
                        ),
                    }
                )

    elif rule == "difference":
        if len(data_rows) < 2:
            issues.append(
                {
                    "code": "linked_data_mismatch",
                    "severity": "blocking",
                    "questionId": q_id,
                    "ordinal": ordinal,
                    "field": "data",
                    "message": f"Câu {ordinal}: Bảng 1 thiếu hai dòng dữ kiện để so sánh hiệu số.",
                }
            )
        else:
            stem_cf = unicodedata.normalize("NFC", _question_stem_text(question)).casefold()
            mentioned: list[tuple[int, float]] = []
            for label, val in data_rows:
                if label and label.casefold() in stem_cf:
                    mentioned.append((stem_cf.index(label.casefold()), val))
            mentioned.sort(key=lambda pair: pair[0])
            if len(mentioned) >= 2:
                val1, val2 = mentioned[0][1], mentioned[1][1]
                expected_diff = (val2 - val1) if "ít hơn" in stem_cf else (val1 - val2)
                operands = [val1, val2]
            else:
                val_a, val_b = data_rows[0][1], data_rows[1][1]
                expected_diff = val_b - val_a
                operands = [val_a, val_b]

            if expected_diff <= 0:
                issues.append(
                    {
                        "code": "linked_data_mismatch",
                        "severity": "blocking",
                        "questionId": q_id,
                        "ordinal": ordinal,
                        "field": "data",
                        "message": (
                            f"Câu {ordinal}: hiệu số Bảng 1 không dương ({expected_diff:g})."
                        ),
                    }
                )
            else:
                opt_matches = [
                    i
                    for i, opt in enumerate(options)
                    if (num := _parse_numeric_option(opt)) is not None
                    and math.isclose(num, expected_diff, rel_tol=0.0, abs_tol=1e-6)
                ]
                if len(opt_matches) != 1 or (type(ans) is int and ans != opt_matches[0]):
                    issues.append(
                        {
                            "code": "linked_data_mismatch",
                            "severity": "blocking",
                            "questionId": q_id,
                            "ordinal": ordinal,
                            "field": "answer",
                            "message": (
                                f"Câu {ordinal}: đáp án/phương án chưa khớp hiệu số "
                                f"{expected_diff:g} từ Bảng 1."
                            ),
                        }
                    )
                if exp_nums:
                    allowed = [*operands, expected_diff, *valid_data_vals]
                    stale = not _in_vals(expected_diff, exp_nums) or any(
                        not _in_vals(n, allowed)
                        and not math.isclose(n, len(data_rows), abs_tol=1e-6)
                        for n in exp_nums
                    )
                    if stale:
                        issues.append(
                            {
                                "code": "linked_data_explanation_stale",
                                "severity": "blocking",
                                "questionId": q_id,
                                "ordinal": ordinal,
                                "field": "explanation",
                                "message": (
                                    f"Câu {ordinal}: lời giải chứa số liệu cũ chưa khớp hiệu "
                                    f"({expected_diff:g}) của Bảng 1."
                                ),
                            }
                        )
    elif explanation:
        eq_match = re.search(
            r"(-?\d+(?:[.,]\d+)?)\s*[-−+]\s*(-?\d+(?:[.,]\d+)?)\s*=\s*(-?\d+(?:[.,]\d+)?)",
            explanation,
        )
        if eq_match:
            lhs = float(eq_match.group(1).replace(",", "."))
            rhs = float(eq_match.group(2).replace(",", "."))
            if not _in_vals(lhs, valid_data_vals) or not _in_vals(rhs, valid_data_vals):
                issues.append(
                    {
                        "code": "linked_data_explanation_stale",
                        "severity": "blocking",
                        "questionId": q_id,
                        "ordinal": ordinal,
                        "field": "explanation",
                        "message": (
                            f"Câu {ordinal}: phép tính trong lời giải không khớp số liệu Bảng 1."
                        ),
                    }
                )

    return issues


def _norm_uc9_text(value: str) -> str:
    return unicodedata.normalize("NFC", " ".join(value.split()))


def _collect_question_quote_corpus(question: dict[str, Any], exam: dict[str, Any]) -> list[str]:
    corpus: list[str] = []

    def _add_str(raw: Any) -> None:
        if isinstance(raw, str):
            normed = _norm_uc9_text(raw)
            if normed:
                corpus.append(normed)

    def _add_doc(doc: Any) -> None:
        if isinstance(doc, dict):
            texts, _, _ = _walk_rich_doc(doc)
            _add_str("".join(texts))

    def _add_passage(item: Any) -> None:
        if isinstance(item, str):
            _add_str(item)
        elif isinstance(item, dict):
            for key in ("text", "content", "passageText", "title", "lead"):
                _add_str(item.get(key))
            for doc_key in ("richDoc", "passageRichDoc"):
                _add_doc(item.get(doc_key))

    exam_quote = exam.get("quote")
    if isinstance(exam_quote, str):
        _add_str(exam_quote)
    elif isinstance(exam_quote, dict):
        _add_str(exam_quote.get("text"))
        _add_doc(exam_quote.get("richDoc"))

    _add_str(question.get("passageText"))
    _add_doc(question.get("passageRichDoc"))

    raw_pid = question.get("passageId")
    pid = (
        unicodedata.normalize("NFC", str(raw_pid).strip())
        if raw_pid is not None and str(raw_pid).strip()
        else None
    )
    passages = exam.get("passages")
    if isinstance(passages, list):
        if pid is not None:
            for item in passages:
                if isinstance(item, dict):
                    item_id = unicodedata.normalize(
                        "NFC", str(item.get("id") or item.get("passageId") or "").strip()
                    )
                    if item_id == pid:
                        _add_passage(item)
        else:
            for item in passages:
                _add_passage(item)
    elif isinstance(passages, dict):
        if pid is not None:
            for key, item in passages.items():
                key_nfc = unicodedata.normalize("NFC", str(key).strip())
                item_id = (
                    unicodedata.normalize(
                        "NFC", str(item.get("id") or item.get("passageId") or "").strip()
                    )
                    if isinstance(item, dict)
                    else ""
                )
                if key_nfc == pid or item_id == pid:
                    _add_passage(item)
        else:
            for item in passages.values():
                _add_passage(item)
    return corpus


def _audit_question_evidence_staleness(
    question: dict[str, Any],
    ordinal: int,
    q_id: str,
    exam: dict[str, Any] | None = None,
) -> dict[str, Any] | None:
    """UC9: kiểm tra chứng cứ bị đánh dấu stale hoặc lệch nguồn/trang/phiên bản/ngữ liệu."""
    evidence_list = question.get("evidence")
    has_evidence = isinstance(evidence_list, list) and len(evidence_list) > 0

    has_exam_docs_list = isinstance(exam, dict) and isinstance(exam.get("docs"), list)
    docs_by_id: dict[str, dict[str, Any]] = {}
    if has_exam_docs_list:
        assert isinstance(exam, dict)
        for doc in exam["docs"]:
            if not isinstance(doc, dict):
                continue
            for id_field in ("id", "sourceId"):
                raw_id = doc.get(id_field)
                if raw_id is not None and str(raw_id).strip():
                    docs_by_id[unicodedata.normalize("NFC", str(raw_id).strip())] = doc

    src_obj = question.get("source")
    src_doc_id = (
        unicodedata.normalize("NFC", src_obj["docId"].strip())
        if isinstance(src_obj, dict)
        and isinstance(src_obj.get("docId"), str)
        and src_obj["docId"].strip()
        else None
    )
    src_obj_ver = (
        (
            src_obj.get("version")
            if src_obj.get("version") is not None
            else src_obj.get("sourceVersion")
        )
        if isinstance(src_obj, dict)
        else None
    )
    src_page: int | None = None
    if isinstance(src_obj, dict):
        for pkey in ("page", "pageNumber"):
            cand = src_obj.get(pkey)
            if type(cand) is int and cand >= 1:
                src_page = cand
                break
        if src_page is None and isinstance(src_obj.get("location"), str):
            loc_match = _LOCATION_PAGE_RE.search(src_obj["location"])
            if loc_match:
                parsed = int(loc_match.group(1))
                if parsed >= 1:
                    src_page = parsed
    if src_page is None and type(question.get("sourcePage")) is int and question["sourcePage"] >= 1:
        src_page = question["sourcePage"]

    reasons: list[str] = []

    if not has_evidence:
        if has_exam_docs_list and src_doc_id is not None:
            if src_doc_id not in docs_by_id:
                _add_unique(reasons, "tài liệu nguồn không còn trong đề (đã bị gỡ hoặc thay thế)")
            else:
                doc = docs_by_id[src_doc_id]
                doc_ver = (
                    doc.get("version")
                    if doc.get("version") is not None
                    else doc.get("sourceVersion")
                )
                if (
                    doc_ver is not None
                    and src_obj_ver is not None
                    and unicodedata.normalize("NFC", str(doc_ver))
                    != unicodedata.normalize("NFC", str(src_obj_ver))
                ):
                    _add_unique(
                        reasons,
                        f"nguồn câu hỏi thuộc phiên bản v{src_obj_ver} "
                        f"(tài liệu hiện tại v{doc_ver})",
                    )
        if not reasons:
            return None
        return {
            "code": "stale_quote_evidence",
            "severity": "warning",
            "questionId": q_id,
            "ordinal": ordinal,
            "field": "evidence",
            "requiresReverification": True,
            "message": f"Câu {ordinal} có trích dẫn nguồn cần rà lại: {'; '.join(reasons)}.",
        }

    q_version = question.get("v")
    is_quote_question = question.get("quote") is True
    quote_corpus = _collect_question_quote_corpus(question, exam) if isinstance(exam, dict) else []

    for ev in evidence_list:
        if not isinstance(ev, dict):
            continue
        if ev.get("stale") is True:
            _add_unique(reasons, "trích dẫn được đánh dấu đã cũ (stale)")
        raw_ev_doc = ev.get("sourceId") if ev.get("sourceId") is not None else ev.get("docId")
        ev_doc_id = (
            unicodedata.normalize("NFC", str(raw_ev_doc).strip())
            if raw_ev_doc is not None and str(raw_ev_doc).strip()
            else None
        )
        ev_page: int | None = None
        ev_loc = ev.get("locator")
        if isinstance(ev_loc, dict) and ev_loc.get("kind") == "page":
            idx_val = ev_loc.get("index")
            if type(idx_val) is int and idx_val >= 1:
                ev_page = idx_val
        elif type(ev.get("page")) is int and ev["page"] >= 1:
            ev_page = ev["page"]

        if ev_doc_id != src_doc_id:
            if src_doc_id is None:
                _add_unique(
                    reasons,
                    "tài liệu nguồn đã gỡ hoặc chuyển sang bản nhập tay",
                )
            else:
                _add_unique(
                    reasons,
                    f"nguồn trích dẫn ({ev_doc_id or 'không rõ'}) "
                    f"lệch với tài liệu nguồn ({src_doc_id})",
                )
        elif (
            src_doc_id is not None
            and src_page is not None
            and ev_page is not None
            and ev_page != src_page
        ):
            _add_unique(
                reasons,
                f"trang trích dẫn ({ev_page}) lệch với trang nguồn ({src_page})",
            )

        ev_src_ver = ev.get("sourceVersion")
        if (
            src_obj_ver is not None
            and ev_src_ver is not None
            and unicodedata.normalize("NFC", str(src_obj_ver))
            != unicodedata.normalize("NFC", str(ev_src_ver))
        ):
            _add_unique(
                reasons,
                f"trích dẫn thuộc phiên bản nguồn v{ev_src_ver} (nguồn câu hỏi v{src_obj_ver})",
            )

        citation_doc_id = ev_doc_id or src_doc_id
        citation_version = ev_src_ver
        if citation_version is None and citation_doc_id == src_doc_id:
            citation_version = src_obj_ver
        if has_exam_docs_list and citation_doc_id is not None:
            if citation_doc_id not in docs_by_id:
                _add_unique(reasons, "tài liệu nguồn không còn trong đề (đã bị gỡ hoặc thay thế)")
            else:
                doc = docs_by_id[citation_doc_id]
                doc_ver = (
                    doc.get("version")
                    if doc.get("version") is not None
                    else doc.get("sourceVersion")
                )
                if (
                    doc_ver is not None
                    and citation_version is not None
                    and unicodedata.normalize("NFC", str(doc_ver))
                    != unicodedata.normalize("NFC", str(citation_version))
                ):
                    _add_unique(
                        reasons,
                        f"trích dẫn thuộc phiên bản nguồn v{citation_version} "
                        f"(tài liệu hiện tại v{doc_ver})",
                    )
                doc_pages = doc.get("pages")
                if ev_page is not None and isinstance(doc_pages, list) and doc_pages:
                    doc_page_nums = {
                        p.get("number")
                        if type(p.get("number")) is int
                        else (p.get("page") if type(p.get("page")) is int else idx)
                        for idx, p in enumerate(doc_pages, 1)
                        if isinstance(p, dict)
                    }
                    if ev_page not in doc_page_nums:
                        _add_unique(
                            reasons,
                            f"trang trích dẫn ({ev_page}) không còn trong tài liệu nguồn",
                        )

        ev_q_ver = ev.get("questionVersion")
        if ev_q_ver is not None and q_version is not None and ev_q_ver != q_version:
            _add_unique(
                reasons,
                f"trích dẫn thuộc phiên bản v{ev_q_ver} (câu hiện tại v{q_version})",
            )

        if is_quote_question and isinstance(exam, dict):
            raw_ev_quote = ev.get("quote")
            norm_ev_quote = _norm_uc9_text(raw_ev_quote) if isinstance(raw_ev_quote, str) else ""
            if norm_ev_quote and (
                not quote_corpus or not any(norm_ev_quote in passage for passage in quote_corpus)
            ):
                _add_unique(
                    reasons,
                    "đoạn trích dẫn không còn xuất hiện trong ngữ liệu hiện tại của đề",
                )

    if not reasons:
        return None
    return {
        "code": "stale_quote_evidence",
        "severity": "warning",
        "questionId": q_id,
        "ordinal": ordinal,
        "field": "evidence",
        "requiresReverification": True,
        "message": f"Câu {ordinal} có trích dẫn nguồn cần rà lại: {'; '.join(reasons)}.",
    }


def _extract_source_ref(question: dict[str, Any]) -> tuple[str | None, int | None]:
    doc_id: str | None = None
    page_num: int | None = None

    source = question.get("source")
    if isinstance(source, dict):
        raw_doc_id = source.get("docId")
        if isinstance(raw_doc_id, str) and raw_doc_id.strip():
            doc_id = raw_doc_id.strip()
        for key in ("page", "pageNumber"):
            candidate = source.get(key)
            if type(candidate) is int and candidate >= 1:
                page_num = candidate
                break
        if page_num is None:
            location = source.get("location")
            if isinstance(location, str):
                match = _LOCATION_PAGE_RE.search(location)
                if match:
                    parsed = int(match.group(1))
                    if parsed >= 1:
                        page_num = parsed

    if page_num is None:
        raw_source_page = question.get("sourcePage")
        if type(raw_source_page) is int and raw_source_page >= 1:
            page_num = raw_source_page

    if doc_id is None:
        evidence = question.get("evidence")
        if isinstance(evidence, list):
            for entry in evidence:
                if not isinstance(entry, dict):
                    continue
                ev_source = entry.get("sourceId")
                if ev_source is not None and str(ev_source).strip():
                    doc_id = str(ev_source).strip()
                    locator = entry.get("locator")
                    if (
                        page_num is None
                        and isinstance(locator, dict)
                        and locator.get("kind") == "page"
                        and type(locator.get("index")) is int
                        and locator["index"] >= 1
                    ):
                        page_num = locator["index"]
                    break

    return doc_id, page_num


def _format_reasons_vi(reasons: list[str]) -> str:
    return "; ".join(_OCR_REASON_LABELS.get(code, code) for code in reasons)


def _scan_ocr_source_docs(
    exam: dict[str, Any],
) -> tuple[list[dict[str, Any]], set[tuple[str, int]], dict[str, str], set[str]]:
    """Quét `exam.docs[*].pages[*]` bằng `structure_ocr_reading` để đánh dấu trang OCR cần duyệt."""
    ocr_items: list[dict[str, Any]] = []
    flagged_pages: set[tuple[str, int]] = set()
    doc_names: dict[str, str] = {}
    flagged_single_page_docs: set[str] = set()

    raw_docs = exam.get("docs")
    if not isinstance(raw_docs, list):
        return ocr_items, flagged_pages, doc_names, flagged_single_page_docs

    for doc_idx, doc in enumerate(raw_docs, 1):
        if not isinstance(doc, dict):
            continue
        doc_id = (
            str(doc["id"]).strip()
            if isinstance(doc.get("id"), str) and doc["id"].strip()
            else f"doc-{doc_idx}"
        )
        doc_name = str(doc.get("name") or f"Tài liệu {doc_idx}").strip()
        doc_names[doc_id] = doc_name
        doc_needs_review = doc.get("needsReview") is True

        raw_pages = doc.get("pages")
        pages_list: list[dict[str, Any]] = []
        if isinstance(raw_pages, list) and raw_pages:
            pages_list = [p for p in raw_pages if isinstance(p, dict)]
        elif isinstance(doc.get("text"), str) and doc["text"]:
            pages_list = [
                {
                    "number": 1,
                    "text": doc["text"],
                    "uncertain": doc.get("uncertain", False),
                    "needsReview": doc.get("needsReview"),
                }
            ]

        for page_idx, page in enumerate(pages_list, 1):
            raw_number = page.get("number")
            if type(raw_number) is not int or raw_number < 1:
                alt_page = page.get("page")
                raw_number = alt_page if type(alt_page) is int and alt_page >= 1 else page_idx
            page_num = raw_number
            page_text = page.get("text") if isinstance(page.get("text"), str) else ""

            raw_uncertain = page.get("uncertain", False)
            uncertain_tokens_count = 0
            if isinstance(raw_uncertain, bool):
                page_uncertain_bool = raw_uncertain
            elif isinstance(raw_uncertain, list):
                page_uncertain_bool = False
                uncertain_tokens_count += len(raw_uncertain)
            else:
                page_uncertain_bool = bool(raw_uncertain)

            extra_tokens = page.get("uncertainTokens")
            if isinstance(extra_tokens, list):
                uncertain_tokens_count += len(extra_tokens)

            structured = structure_ocr_reading(
                {
                    "pages": [
                        {
                            "number": page_num,
                            "text": page_text,
                            "uncertain": page_uncertain_bool,
                        }
                    ],
                    "method": page.get("method") or doc.get("method"),
                }
            )
            sp = structured["pages"][0]
            math_blocks = sp["math_blocks"]
            figures = sp["figures"]
            uncertain_regions = sp["uncertain_regions"]
            has_placeholder_figure = any(fig.get("kind") == "placeholder" for fig in figures)

            raw_page_review = page.get("needsReview")
            page_needs_review = (
                raw_page_review if isinstance(raw_page_review, bool) else doc_needs_review
            )

            reasons: list[str] = []
            if page_needs_review:
                _add_unique(reasons, "page_needs_review")
            if page.get("needsOCR") is True:
                _add_unique(reasons, "needs_ocr")
            if uncertain_tokens_count > 0:
                _add_unique(reasons, "uncertain_tokens")
            for region in uncertain_regions:
                _add_unique(reasons, str(region["reason"]))
            if has_placeholder_figure:
                _add_unique(reasons, "figure_placeholder")

            if reasons:
                flagged_pages.add((doc_id, page_num))
                if len(pages_list) == 1:
                    flagged_single_page_docs.add(doc_id)
                ocr_items.append(
                    {
                        "kind": "source_page",
                        "docId": doc_id,
                        "docName": doc_name,
                        "page": page_num,
                        "questionId": None,
                        "ordinal": None,
                        "reasons": reasons,
                        "mathBlockCount": len(math_blocks),
                        "figureCount": len(figures),
                        "uncertainCount": len(uncertain_regions) + uncertain_tokens_count,
                        "message": (
                            f"Tài liệu “{doc_name}” (Trang {page_num}) cần duyệt OCR: "
                            f"{_format_reasons_vi(reasons)}."
                        ),
                    }
                )

    return ocr_items, flagged_pages, doc_names, flagged_single_page_docs


_ACTION_TARGETS: frozenset[str] = frozenset(
    {"answer", "stem", "options", "explanation", "rubric", "source"}
)

_SUGGESTION_BY_CODE: dict[str, str] = {
    "unapproved_question": "Rà soát lại nội dung và đáp án của câu hỏi rồi bấm duyệt câu.",
    "empty_stem": "Nhập nội dung đề bài đầy đủ cho câu hỏi này trước khi xuất bản.",
    "invalid_question": "Chọn lại dạng câu hỏi hợp lệ trước khi xuất bản.",
    "invalid_points": "Chỉnh lại điểm câu hỏi theo bước 0,01 (tối đa 2 chữ số thập phân).",
    "invalid_rubric": (
        "Kiểm tra lại điểm và nội dung từng ý trong barem chấm sao cho khớp tổng điểm câu."
    ),
    "missing_options": "Bổ sung đầy đủ nội dung các phương án trả lời cho câu hỏi này.",
    "duplicate_options": "Chỉnh lại các phương án bị trùng nội dung để tránh nhầm lẫn khi chấm.",
    "multiple_valid_options": (
        "Sửa các phương án tương đương giá trị hoặc cùng đúng để câu chỉ còn một đáp án đúng."
    ),
    "missing_answer": "Chọn hoặc nhập đáp án đúng cho câu hỏi này trước khi xuất bản.",
    "invalid_answer": "Kiểm tra và chọn lại định dạng đáp án hợp lệ cho câu hỏi.",
    "empty_selected_option": "Nhập nội dung cho phương án đang chọn làm đáp án hoặc đổi đáp án.",
    "missing_rubric": "Thêm tối thiểu một ý chấm kèm điểm thành phần vào barem tự luận.",
    "linked_data_mismatch": (
        "Đối chiếu lại Bảng số liệu trong đề và cập nhật đáp án, phương án tương ứng."
    ),
    "linked_data_explanation_stale": (
        "Cập nhật lại số liệu tính toán trong lời giải cho khớp với Bảng số liệu hiện tại."
    ),
    "stale_quote_evidence": (
        "Mở lại tài liệu nguồn và kiểm tra đoạn trích dẫn, số trang gắn với câu hỏi."
    ),
    "independent_check_mismatch": (
        "Mở chế độ Đáp án để đối chiếu lời giải người ra đề với kết quả giải độc lập."
    ),
    "independent_check_inconclusive": (
        "Xem lại kết quả đối chiếu độc lập và tự kiểm tra lời giải trước khi duyệt câu."
    ),
    "invalid_math": "Kiểm tra và đóng đủ dấu $, ngoặc nhọn {} hoặc sửa lệnh công thức Toán bị lỗi.",
    "oversize_page": "Rút gọn nội dung, thu nhỏ ảnh/bảng hoặc tách ngắt trang cho vừa khổ in.",
    "page_break_mismatch": (
        "Điều chỉnh dấu ngắt trang tay để bàn soạn khớp với trang dự kiến khi in."
    ),
}


def _field_to_action_target(field: str | None, code: str | None = None) -> str:
    if code == "stale_quote_evidence":
        return "source"
    raw = str(field or "").strip()
    if raw in {"evidence", "source", "data", "dataSnapshotHash"}:
        return "source"
    if raw == "options" or raw.startswith(("options[", "optionDocs[")):
        return "options"
    if raw in {"explanation", "explanationDoc"}:
        return "explanation"
    if raw == "rubric" or raw.startswith("rubric["):
        return "rubric"
    if raw in {"answer", "answerText", "approval", "check", "points", "independentCheck"}:
        return "answer"
    return "stem"


def _field_label_vi(field: str) -> str:
    if field in {"stem", "richDoc"}:
        return "đề bài"
    if field in {"explanation", "explanationDoc"}:
        return "lời giải"
    if field in {"answer", "answerText"}:
        return "đáp án"
    if field in {"passageText", "passageRichDoc"}:
        return "ngữ liệu"
    if field == "formulas":
        return "công thức"
    if field.startswith("options[") and field.endswith("]"):
        return f"phương án {field[8:-1]}"
    if field.startswith("optionDocs[") and field.endswith("]"):
        return f"phương án {field[11:-1]}"
    if field.startswith("rubric[") and field.endswith("]"):
        return f"barem ý {field[7:-1]}"
    if field.startswith("tables[") and field.endswith("]"):
        return f"bảng số liệu {field[7:-1]}"
    return field


def _ensure_question_issue_metadata(issue: dict[str, Any]) -> None:
    ordinal = issue.get("ordinal")
    if type(ordinal) is not int or ordinal < 1:
        q_num = issue.get("questionNumber")
        if type(q_num) is int and q_num >= 1:
            ordinal = q_num
        else:
            q_idx = issue.get("questionIndex")
            if type(q_idx) is int and q_idx >= 0:
                ordinal = q_idx + 1
    if type(ordinal) is int and ordinal >= 1:
        issue["ordinal"] = ordinal
        issue["questionNumber"] = ordinal
        issue["questionIndex"] = ordinal - 1
        target = issue.get("actionTarget")
        if target not in _ACTION_TARGETS:
            target = _field_to_action_target(issue.get("field"), issue.get("code"))
            issue["actionTarget"] = target
        if not str(issue.get("suggestion") or "").strip():
            code = str(issue.get("code") or "")
            issue["suggestion"] = _SUGGESTION_BY_CODE.get(
                code,
                "Mở câu hỏi này trên bàn soạn để kiểm tra và chỉnh sửa lại trước khi xuất bản.",
            )


def _validate_question_math(
    question: dict[str, Any],
    ordinal: int,
    q_id: str,
    *,
    q_type: str | None = None,
) -> tuple[list[dict[str, Any]], int, int, int]:
    """Kiểm tra cú pháp công thức trong văn bản, `formulas` và `mathInline` bằng `ai_contract`."""
    if q_type is None:
        try:
            resolved_q_type = _normalize_preflight_question_type(question.get("type"), ordinal)
        except AIError:
            resolved_q_type = ""
    else:
        resolved_q_type = q_type

    math_errors: list[dict[str, Any]] = []
    seen_keys: set[tuple[str, str]] = set()
    standalone_formula_count = 0
    invalid_formula_count = 0
    standalone_invalid_count = 0

    def record_error(field: str, err: AIError, *, standalone: bool = False) -> None:
        nonlocal invalid_formula_count, standalone_invalid_count
        key = (field, str(err))
        if key in seen_keys:
            return
        seen_keys.add(key)
        invalid_formula_count += 1
        if standalone:
            standalone_invalid_count += 1
        field_vi = _field_label_vi(field)
        math_errors.append(
            {
                "code": err.code,
                "severity": "blocking",
                "questionId": q_id,
                "ordinal": ordinal,
                "questionNumber": ordinal,
                "questionIndex": ordinal - 1,
                "field": field,
                "actionTarget": _field_to_action_target(field, err.code),
                "suggestion": (
                    f"Mở phần {field_vi} của Câu {ordinal} để đóng đủ dấu công thức và dấu ngoặc."
                ),
                "message": f"Câu {ordinal} ({field_vi}): {err}",
            }
        )

    def check_text_field(field: str, text: Any) -> None:
        if not isinstance(text, str) or not text:
            return
        try:
            validate_math_markers(text)
        except AIError as err:
            record_error(field, err)

    def check_rich_doc_field(field: str, doc: Any, *, standalone: bool = True) -> None:
        if not isinstance(doc, dict):
            return
        doc_blocks, doc_maths = _collect_non_code_doc_math(doc)
        for chunk in doc_blocks:
            check_text_field(field, chunk)
        for latex, _ in doc_maths:
            try:
                validate_math_structure(latex)
            except AIError as err:
                record_error(field, err, standalone=standalone)

    check_text_field("stem", question.get("stem"))
    check_text_field("explanation", question.get("explanation"))
    check_text_field("answerText", question.get("answerText"))
    if resolved_q_type == "short":
        check_text_field("answer", question.get("answer"))
    check_text_field("passageText", question.get("passageText"))
    check_rich_doc_field("passageRichDoc", question.get("passageRichDoc"))

    options = question.get("options")
    if isinstance(options, list):
        for opt_idx, opt in enumerate(options, 1):
            check_text_field(f"options[{opt_idx}]", opt)

    rubric = question.get("rubric")
    if isinstance(rubric, list):
        for step_idx, step in enumerate(rubric, 1):
            if isinstance(step, dict):
                check_text_field(
                    f"rubric[{step_idx}]",
                    step.get("text")
                    or step.get("criterion")
                    or step.get("content")
                    or step.get("step"),
                )
                check_rich_doc_field(f"rubric[{step_idx}]", step.get("richDoc"))

    tables = question.get("tables")
    if isinstance(tables, list):
        for tbl_idx, tbl in enumerate(tables, 1):
            if isinstance(tbl, dict) and isinstance(tbl.get("rows"), list):
                for row in tbl["rows"]:
                    if isinstance(row, list):
                        for cell in row:
                            if isinstance(cell, dict):
                                if isinstance(cell.get("doc"), dict):
                                    check_rich_doc_field(
                                        f"tables[{tbl_idx}]", cell["doc"], standalone=False
                                    )
                                elif cell.get("type") == "doc" or isinstance(
                                    cell.get("content"), list
                                ):
                                    check_rich_doc_field(
                                        f"tables[{tbl_idx}]", cell, standalone=False
                                    )
                                if isinstance(cell.get("text"), str):
                                    check_text_field(f"tables[{tbl_idx}]", cell["text"])
                            else:
                                check_text_field(f"tables[{tbl_idx}]", cell)

    formulas = question.get("formulas")
    if isinstance(formulas, list):
        for formula in formulas:
            if not isinstance(formula, dict):
                continue
            latex = formula.get("latex")
            if isinstance(latex, str):
                standalone_formula_count += 1
                try:
                    validate_math_structure(latex)
                except AIError as err:
                    record_error("formulas", err, standalone=True)

    for doc_field in ("richDoc", "explanationDoc"):
        check_rich_doc_field(doc_field, question.get(doc_field))

    option_docs = question.get("optionDocs")
    if isinstance(option_docs, list):
        for opt_idx, opt_doc in enumerate(option_docs, 1):
            check_rich_doc_field(f"optionDocs[{opt_idx}]", opt_doc)

    return math_errors, standalone_formula_count, invalid_formula_count, standalone_invalid_count


def _collect_question_scan_text(question: dict[str, Any], *, q_type: str | None = None) -> str:
    if q_type is None:
        try:
            resolved_q_type = _normalize_preflight_question_type(question.get("type"), 1)
        except AIError:
            resolved_q_type = ""
    else:
        resolved_q_type = q_type

    parts: list[str] = []

    def _append_doc_non_code(doc: Any) -> None:
        if isinstance(doc, dict):
            blocks, _ = _collect_non_code_doc_math(doc)
            parts.extend(blocks)

    raw_stem = question.get("stem")
    if isinstance(raw_stem, str) and raw_stem.strip():
        parts.append(raw_stem)
    _append_doc_non_code(question.get("richDoc"))

    options = question.get("options")
    if isinstance(options, list):
        parts.extend(str(opt) for opt in options if isinstance(opt, str) and opt)
    option_docs = question.get("optionDocs")
    if isinstance(option_docs, list):
        for opt_doc in option_docs:
            _append_doc_non_code(opt_doc)

    for key in ("answerText", "explanation", "passageText"):
        val = question.get(key)
        if isinstance(val, str) and val:
            parts.append(val)
    if (
        resolved_q_type == "short"
        and isinstance(question.get("answer"), str)
        and question["answer"]
    ):
        parts.append(question["answer"])
    _append_doc_non_code(question.get("explanationDoc"))
    _append_doc_non_code(question.get("passageRichDoc"))

    rubric = question.get("rubric")
    if isinstance(rubric, list):
        for step in rubric:
            if isinstance(step, dict):
                text = (
                    step.get("text")
                    or step.get("criterion")
                    or step.get("content")
                    or step.get("step")
                )
                if isinstance(text, str) and text:
                    parts.append(text)
                _append_doc_non_code(step.get("richDoc"))
    tables = question.get("tables")
    if isinstance(tables, list):
        for tbl in tables:
            if isinstance(tbl, dict) and isinstance(tbl.get("rows"), list):
                for row in tbl["rows"]:
                    if isinstance(row, list):
                        for cell in row:
                            if isinstance(cell, str) and cell:
                                parts.append(cell)
                            elif isinstance(cell, dict):
                                if isinstance(cell.get("doc"), dict):
                                    _append_doc_non_code(cell["doc"])
                                elif cell.get("type") == "doc" or isinstance(
                                    cell.get("content"), list
                                ):
                                    _append_doc_non_code(cell)
                                if isinstance(cell.get("text"), str) and cell["text"]:
                                    parts.append(cell["text"])
    images = question.get("images")
    if isinstance(images, list):
        for image in images:
            if isinstance(image, dict) and isinstance(image.get("caption"), str):
                parts.append(image["caption"])
    figure = question.get("figure")
    if isinstance(figure, dict) and isinstance(figure.get("caption"), str):
        parts.append(figure["caption"])
    return "\n".join(parts)


def _validate_editor_pages_arg(
    editor_pages: list[dict[str, Any]] | None,
) -> tuple[int | None, dict[str, int], set[int], set[str]]:
    if editor_pages is None:
        return None, {}, set(), set()
    if not isinstance(editor_pages, list):
        raise AIError(
            "invalid_editor_pages",
            "Danh sách trang trên bàn soạn chưa đúng định dạng danh sách.",
            http_status=422,
        )

    editor_page_by_qid: dict[str, int] = {}
    editor_oversize_pages: set[int] = set()
    editor_oversize_qids: set[str] = set()
    max_page = 0

    for entry in editor_pages:
        if not isinstance(entry, dict):
            raise AIError(
                "invalid_editor_pages",
                "Thông tin một trang trên bàn soạn chưa đúng định dạng.",
                http_status=422,
            )
        page_num = entry.get("page")
        if type(page_num) is not int or page_num < 1:
            raise AIError(
                "invalid_editor_pages",
                "Số thứ tự trang trên bàn soạn phải là số nguyên dương (từ 1 trở lên).",
                http_status=422,
            )
        qids = entry.get("questionIds")
        if not isinstance(qids, list) or any(not isinstance(qid, str) for qid in qids):
            raise AIError(
                "invalid_editor_pages",
                f"Danh sách câu hỏi ở trang {page_num} trên bàn soạn chưa hợp lệ.",
                http_status=422,
            )
        oversize = entry.get("oversize", False)
        if not isinstance(oversize, bool):
            raise AIError(
                "invalid_editor_pages",
                f"Trạng thái tràn trang ở trang {page_num} chưa đúng định dạng.",
                http_status=422,
            )
        max_page = max(max_page, page_num)
        if oversize:
            editor_oversize_pages.add(page_num)
        for qid in qids:
            if qid not in editor_page_by_qid:
                editor_page_by_qid[qid] = page_num
            if oversize:
                editor_oversize_qids.add(qid)

    return max_page, editor_page_by_qid, editor_oversize_pages, editor_oversize_qids


def audit_export_preflight(
    exam: dict[str, Any],
    editor_pages: list[dict[str, Any]] | None = None,
    *,
    header_config: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Kiểm tra toàn diện đề thi trước khi xuất bản in A4 mà không làm biến đổi đầu vào."""
    if not isinstance(exam, dict):
        raise AIError("invalid_exam", "Dữ liệu đề thi chưa đúng định dạng hợp lệ.", http_status=422)
    questions = exam.get("questions")
    if not isinstance(questions, list):
        raise AIError(
            "invalid_exam",
            "Đề thi bắt buộc phải có danh sách câu hỏi.",
            http_status=422,
        )
    for idx, q in enumerate(questions, 1):
        if not isinstance(q, dict):
            raise AIError(
                "invalid_question",
                f"Dữ liệu câu {idx} trong đề thi chưa đúng định dạng.",
                http_status=422,
            )

    (
        editor_page_count,
        editor_page_by_qid,
        editor_oversize_pages,
        editor_oversize_qids,
    ) = _validate_editor_pages_arg(editor_pages)

    blocking_issues: list[dict[str, Any]] = []
    warnings: list[dict[str, Any]] = []

    # 1. Quét tài liệu nguồn OCR trong exam.docs[*].pages[*].
    ocr_review_items, flagged_source_pages, doc_names, flagged_single_page_docs = (
        _scan_ocr_source_docs(exam)
    )

    # Kiểm tra công thức lỗi ở phần ngữ liệu chung (nếu có).
    def _check_exam_passage_math(
        label_field: str, prefix: str, text_val: Any, doc_val: Any
    ) -> None:
        if isinstance(text_val, str) and text_val.strip():
            try:
                validate_math_markers(text_val)
            except AIError as err:
                blocking_issues.append(
                    {
                        "code": err.code,
                        "severity": "blocking",
                        "questionId": None,
                        "ordinal": None,
                        "field": label_field,
                        "message": f"{prefix}: {err}",
                    }
                )
        if isinstance(doc_val, dict):
            doc_blocks, doc_maths = _collect_non_code_doc_math(doc_val)
            for chunk in doc_blocks:
                try:
                    validate_math_markers(chunk)
                except AIError as err:
                    blocking_issues.append(
                        {
                            "code": err.code,
                            "severity": "blocking",
                            "questionId": None,
                            "ordinal": None,
                            "field": label_field,
                            "message": f"{prefix}: {err}",
                        }
                    )
                    break
            for latex, _ in doc_maths:
                try:
                    validate_math_structure(latex)
                except AIError as err:
                    blocking_issues.append(
                        {
                            "code": err.code,
                            "severity": "blocking",
                            "questionId": None,
                            "ordinal": None,
                            "field": label_field,
                            "message": f"{prefix}: {err}",
                        }
                    )
                    break

    quote = exam.get("quote")
    if isinstance(quote, str):
        _check_exam_passage_math("quote", "Ngữ liệu chung của đề có lỗi công thức", quote, None)
    elif isinstance(quote, dict):
        _check_exam_passage_math(
            "quote",
            "Ngữ liệu chung của đề có lỗi công thức",
            quote.get("text"),
            quote.get("richDoc"),
        )

    passages = exam.get("passages")
    passage_items: list[Any] = (
        passages
        if isinstance(passages, list)
        else (list(passages.values()) if isinstance(passages, dict) else [])
    )
    for p_item in passage_items:
        if isinstance(p_item, str):
            _check_exam_passage_math(
                "passages", "Ngữ liệu đọc hiểu của đề có lỗi công thức", p_item, None
            )
        elif isinstance(p_item, dict):
            p_text = p_item.get("text") or p_item.get("content") or p_item.get("passageText")
            p_doc = p_item.get("richDoc") or p_item.get("passageRichDoc")
            _check_exam_passage_math(
                "passages", "Ngữ liệu đọc hiểu của đề có lỗi công thức", p_text, p_doc
            )

    if not questions:
        blocking_issues.append(
            {
                "code": "empty_exam",
                "severity": "blocking",
                "questionId": None,
                "ordinal": None,
                "field": "questions",
                "message": "Đề thi chưa có câu hỏi nào để xuất bản in.",
            }
        )

    # 2. Dùng cùng khổ giấy và lề với Word/PDF khi ước lượng phân trang.
    raw_layout = exam.get("layout")
    layout = raw_layout if isinstance(raw_layout, dict) else {}
    paper_cfg = resolve_exam_paper_config(exam, header_config)
    paper_size = layout.get("paperSize")
    if not isinstance(paper_size, str) or paper_size not in SIZES:
        paper_size = "A4"
    width, height, margins, _ = effective_page_geometry(
        {**layout, "paperSize": paper_size},
        paper_cfg,
        page_geometry,
    )
    top, right, bottom, left = margins
    content_height = height - top - bottom
    width_ratio = (width - left - right) / DEFAULT_CONTENT_WIDTH_MM
    orientation_label = "ngang" if width > height else "dọc"
    paper_label = f"{paper_size} {orientation_label}"
    scale = _font_scale(exam, paper_cfg)
    raw_mcq_cols = layout.get("mcqColumns")
    mcq_columns = 4 if raw_mcq_cols == 4 else (2 if raw_mcq_cols == 2 else 1)
    raw_mcq_layout = str(layout.get("mcqLayout") or "").strip().lower()
    if raw_mcq_layout in {"fixed", "auto", "single"}:
        mcq_layout_print = raw_mcq_layout
    elif raw_mcq_cols in {1, 2, 4}:
        mcq_layout_print = "fixed"
    else:
        mcq_layout_print = "auto"
    has_rich_teacher_details = any(
        bool(
            q.get("solutionSteps")
            or q.get("solutionStepsDoc")
            or q.get("independentCheck")
            or (isinstance(q.get("rubric"), list) and q.get("rubric"))
        )
        for q in questions
    )
    mcq_layout_align = (
        mcq_layout_print
        if raw_mcq_layout in {"fixed", "auto", "single"}
        or raw_mcq_cols in {1, 2, 4}
        or has_rich_teacher_details
        else "single"
    )
    solution_mode = str(layout.get("solutionMode") or "both").strip().lower()
    if solution_mode not in {"both", "steps", "short", "none"}:
        solution_mode = "both"

    explicit_official_header, merged_header_cfg = _resolve_preflight_header(exam, header_config)
    effective_official_header = (
        explicit_official_header
        if explicit_official_header is not None
        else bool(
            paper_cfg.get("official")
            or str(merged_header_cfg.get("department") or exam.get("department") or "").strip()
            or str(exam.get("variantCode") or "").strip()
        )
    )
    header_height = _estimate_header_height_mm(
        exam,
        scale=scale,
        width_ratio=width_ratio,
        official_header=effective_official_header,
    )
    current_page = 1 if questions else 0
    used_height = header_height
    while used_height > content_height and questions:
        current_page += 1
        used_height -= content_height
    page_has_questions = False
    stu_page = current_page
    stu_used_height = used_height
    stu_page_has_questions = False

    explicit_page_break_ordinals: list[int] = []
    oversize_pages_set: set[int] = set(editor_oversize_pages)
    oversize_question_ids: list[str] = []
    page_map: list[dict[str, Any]] = []
    page_mismatches: list[dict[str, Any]] = []

    approved_count = 0
    unapproved_count = 0
    raw_total_points_q4: int | float = 0
    common_points_q4: int | float = 0
    common_count = 0
    track_points_q4: dict[str, int | float] = {}
    track_counts: dict[str, int] = {}

    resolved_groups = exam_choice_groups(questions, exam.get("matrix"))
    has_track_plan = any(
        isinstance(g, str)
        and unicodedata.normalize("NFC", g).strip().casefold()
        not in {"", "chung", "phần chung", "phan chung"}
        for g in resolved_groups
    )
    part_plan = build_exam_parts_plan(
        questions,
        part_grouping=paper_cfg["part_grouping"],
        part_numbering=paper_cfg["part_numbering"],
        write_on_paper=paper_cfg["write_on_paper"],
        preset=paper_cfg["preset"],
        has_track_plan=has_track_plan,
    )
    passages_by_id: dict[str, dict[str, Any]] = {}
    for p_item in passage_items:
        if isinstance(p_item, dict) and p_item.get("id") is not None:
            passages_by_id[str(p_item["id"]).strip()] = p_item
    seen_passage_ids: set[str] = set()
    part_headers_by_idx = (
        part_plan.get("headers_by_index") or {} if isinstance(part_plan, dict) else {}
    )

    for ordinal, q in enumerate(questions, 1):
        raw_id = q.get("id")
        q_id = str(raw_id).strip() if isinstance(raw_id, str) and raw_id.strip() else f"q-{ordinal}"
        raw_group = resolved_groups[ordinal - 1]
        group_key = unicodedata.normalize("NFC", raw_group).strip().casefold() if raw_group else ""

        # 2a. Chuẩn hóa dạng câu.
        has_valid_type = True
        try:
            q_type = _normalize_preflight_question_type(q.get("type"), ordinal)
        except AIError as err:
            blocking_issues.append(
                {
                    "code": err.code,
                    "severity": "blocking",
                    "questionId": q_id,
                    "ordinal": ordinal,
                    "field": "type",
                    "message": str(err),
                }
            )
            has_valid_type = False
            q_type = "mcq"

        # 2b. Kiểm tra trạng thái duyệt giáo viên.
        if _is_question_approved(q, exam):
            approved_count += 1
        else:
            unapproved_count += 1
            warnings.append(
                {
                    "code": "unapproved_question",
                    "severity": "warning",
                    "questionId": q_id,
                    "ordinal": ordinal,
                    "field": "approval",
                    "message": f"Câu {ordinal} chưa được giáo viên duyệt bản hiện tại.",
                }
            )

        # 2c. Kiểm tra nội dung đề bài.
        stem_text = _question_stem_text(q)
        has_stem = bool(stem_text.strip()) or _rich_doc_has_content(q.get("richDoc"))
        if not has_stem:
            blocking_issues.append(
                {
                    "code": "empty_stem",
                    "severity": "blocking",
                    "questionId": q_id,
                    "ordinal": ordinal,
                    "field": "stem",
                    "message": f"Câu {ordinal} đang trống nội dung đề bài.",
                }
            )

        # 2d. Kiểm tra điểm hợp lệ (tối đa 2 chữ số thập phân) và tổng barem.
        try:
            q4 = _question_quarter_points(q, ordinal)
            raw_total_points_q4 = _add_q4(raw_total_points_q4, q4)
            if group_key:
                track_points_q4[group_key] = _add_q4(track_points_q4.get(group_key, 0), q4)
                track_counts[group_key] = track_counts.get(group_key, 0) + 1
            else:
                common_points_q4 = _add_q4(common_points_q4, q4)
                common_count += 1
        except AIError as err:
            if group_key:
                track_counts[group_key] = track_counts.get(group_key, 0) + 1
            else:
                common_count += 1
            blocking_issues.append(
                {
                    "code": err.code,
                    "severity": "blocking",
                    "questionId": q_id,
                    "ordinal": ordinal,
                    "field": "rubric" if err.code == "invalid_rubric" else "points",
                    "message": str(err),
                }
            )

        # 2e. Kiểm tra phương án / đáp án / barem theo dạng câu (bỏ qua nếu type không hợp lệ).
        if has_valid_type and q_type in {"mcq", "truefalse"}:
            raw_options = q.get("options")
            raw_option_docs = q.get("optionDocs")
            option_docs = raw_option_docs if isinstance(raw_option_docs, list) else []
            if isinstance(raw_options, list):
                options_list = raw_options
            elif raw_options is None and option_docs:
                options_list = [""] * len(option_docs)
            else:
                options_list = []

            min_opts, max_opts = (4, 8) if q_type == "mcq" else (4, 4)

            if not (min_opts <= len(options_list) <= max_opts) or any(
                not _option_slot_non_empty(options_list, option_docs, i)
                for i in range(len(options_list))
            ):
                opt_msg = (
                    f"Câu {ordinal} cần đủ 4 phương án có nội dung rõ ràng trước khi in."
                    if q_type == "truefalse"
                    else f"Câu {ordinal} cần từ 4 đến 8 phương án có nội dung rõ ràng trước khi in."
                )
                blocking_issues.append(
                    {
                        "code": "missing_options",
                        "severity": "blocking",
                        "questionId": q_id,
                        "ordinal": ordinal,
                        "field": "options",
                        "message": opt_msg,
                    }
                )
            else:
                normalized_opts = {
                    _option_dedup_key(
                        options_list[i],
                        option_docs[i] if i < len(option_docs) else None,
                    )
                    for i in range(len(options_list))
                }
                has_text_dup = len(normalized_opts) != len(options_list)
                if has_text_dup:
                    warnings.append(
                        {
                            "code": "duplicate_options",
                            "severity": "warning",
                            "questionId": q_id,
                            "ordinal": ordinal,
                            "field": "options",
                            "message": f"Câu {ordinal} có phương án bị trùng nội dung.",
                        }
                    )
                if q_type == "mcq" and not has_text_dup:
                    dup_opt_pair = _detect_multiple_valid_options(q, q_type)
                    if dup_opt_pair is not None:
                        opt_a, opt_b = dup_opt_pair
                        lbl_a = chr(65 + opt_a) if opt_a < 8 else str(opt_a + 1)
                        lbl_b = chr(65 + opt_b) if opt_b < 8 else str(opt_b + 1)
                        warnings.append(
                            {
                                "code": "multiple_valid_options",
                                "severity": "warning",
                                "questionId": q_id,
                                "ordinal": ordinal,
                                "field": "options",
                                "optionIndices": [opt_a, opt_b],
                                "message": (
                                    f"Câu {ordinal}: Phương án {lbl_a} và {lbl_b} tương đương "
                                    "giá trị hoặc cùng được nhận định đúng (nguy cơ có từ 2 đáp án "
                                    "hợp lý)."
                                ),
                            }
                        )

        if has_valid_type and q_type in {"mcq", "truefalse", "short"}:
            raw_ans_text = q.get("answerText")
            raw_ans = q.get("answer")
            if q.get("answerKnown") is False:
                blocking_issues.append(
                    {
                        "code": "missing_answer",
                        "severity": "blocking",
                        "questionId": q_id,
                        "ordinal": ordinal,
                        "field": "answer",
                        "message": f"Câu {ordinal} chưa xác nhận đáp án đúng.",
                    }
                )
            elif (
                q_type == "short"
                and raw_ans_text is None
                and type(raw_ans) is int
                and raw_ans == 0
                and q.get("answerKnown") is not True
            ):
                blocking_issues.append(
                    {
                        "code": "missing_answer",
                        "severity": "blocking",
                        "questionId": q_id,
                        "ordinal": ordinal,
                        "field": "answer",
                        "message": f"Câu {ordinal} chưa xác nhận đáp án đúng.",
                    }
                )
            elif q_type == "short" and (
                (isinstance(raw_ans_text, float) and not math.isfinite(raw_ans_text))
                or (
                    (
                        raw_ans_text is None
                        or (isinstance(raw_ans_text, str) and not raw_ans_text.strip())
                    )
                    and isinstance(raw_ans, float)
                    and not math.isfinite(raw_ans)
                )
            ):
                blocking_issues.append(
                    {
                        "code": "invalid_answer",
                        "severity": "blocking",
                        "questionId": q_id,
                        "ordinal": ordinal,
                        "field": "answer",
                        "message": f"Câu {ordinal}: Đáp án trả lời ngắn phải là số hữu hạn hợp lệ.",
                    }
                )
            else:
                try:
                    normalized_q = _normalize_objective_question_for_label(q, q_type)  # type: ignore[arg-type]
                    label = saved_answer_label(normalized_q)
                    if label == "Chưa nhập đáp án":
                        blocking_issues.append(
                            {
                                "code": "missing_answer",
                                "severity": "blocking",
                                "questionId": q_id,
                                "ordinal": ordinal,
                                "field": "answer",
                                "message": f"Câu {ordinal} đang thiếu đáp án đúng.",
                            }
                        )
                except AIError as err:
                    if err.code != "invalid_math":
                        blocking_issues.append(
                            {
                                "code": err.code,
                                "severity": "blocking",
                                "questionId": q_id,
                                "ordinal": ordinal,
                                "field": "answer",
                                "message": f"Câu {ordinal}: {err}",
                            }
                        )
        elif has_valid_type:
            raw_rubric = q.get("rubric")
            if raw_rubric is None or (isinstance(raw_rubric, list) and len(raw_rubric) == 0):
                blocking_issues.append(
                    {
                        "code": "missing_rubric",
                        "severity": "blocking",
                        "questionId": q_id,
                        "ordinal": ordinal,
                        "field": "rubric",
                        "message": f"Câu tự luận {ordinal} chưa có barem chấm điểm.",
                    }
                )
            elif isinstance(raw_rubric, list):
                for step_idx, step in enumerate(raw_rubric, 1):
                    if not isinstance(step, dict):
                        continue
                    step_text = str(
                        step.get("text")
                        or step.get("criterion")
                        or step.get("content")
                        or step.get("step")
                        or ""
                    ).strip()
                    if not step_text and not _rich_doc_has_content(step.get("richDoc")):
                        blocking_issues.append(
                            {
                                "code": "invalid_rubric",
                                "severity": "blocking",
                                "questionId": q_id,
                                "ordinal": ordinal,
                                "field": "rubric",
                                "message": (
                                    f"Ý {step_idx} trong barem câu {ordinal} chưa có nội dung."
                                ),
                            }
                        )

        # 2f. Kiểm tra cú pháp công thức bằng validate_math_markers / validate_math_structure.
        effective_qtype_for_math = q_type if has_valid_type else ""
        (
            math_errors,
            standalone_formula_count,
            invalid_formula_count,
            standalone_invalid_count,
        ) = _validate_question_math(q, ordinal, q_id, q_type=effective_qtype_for_math)
        blocking_issues.extend(math_errors)

        # 2f-bis. UC8 (dữ kiện liên kết Bảng 1) và UC9 (trích dẫn nguồn cũ/lệch trang).
        blocking_issues.extend(_audit_linked_data_question(q, ordinal, q_id, exam))
        stale_evidence_warn = _audit_question_evidence_staleness(q, ordinal, q_id, exam)
        if stale_evidence_warn is not None:
            warnings.append(stale_evidence_warn)

        ind_check = q.get("independentCheck")
        if isinstance(ind_check, dict) and ind_check:
            ind_verdict = resolve_independent_verdict(ind_check)
            if ind_verdict == "mismatch":
                warnings.append(
                    {
                        "code": "independent_check_mismatch",
                        "severity": "warning",
                        "questionId": q_id,
                        "ordinal": ordinal,
                        "field": "independentCheck",
                        "message": f"Câu {ordinal}: kết quả giải độc lập lệch với đáp án đang lưu.",
                    }
                )
            elif ind_verdict == "inconclusive":
                warnings.append(
                    {
                        "code": "independent_check_inconclusive",
                        "severity": "warning",
                        "questionId": q_id,
                        "ordinal": ordinal,
                        "field": "independentCheck",
                        "message": (
                            f"Câu {ordinal}: kết quả giải độc lập chưa đủ căn cứ "
                            "kết luận khớp/lệch; cần giáo viên đối chiếu."
                        ),
                    }
                )

        # 2g. Quét thành phần OCR cần duyệt trên câu hỏi và liên kết nguồn.
        q_scan_text = _collect_question_scan_text(q, q_type=effective_qtype_for_math)
        q_structured = structure_ocr_reading(
            {"pages": [{"number": 1, "text": q_scan_text, "uncertain": False}]}
        )
        q_sp = q_structured["pages"][0]
        q_math_blocks = q_sp["math_blocks"]
        q_figures = q_sp["figures"]
        q_uncertain_regions = q_sp["uncertain_regions"]
        q_has_placeholder = any(fig.get("kind") == "placeholder" for fig in q_figures)

        # Nếu có công thức trần lỗi ngoặc ngoài dấu $ mà validate_math_markers chưa báo, ghi chặn.
        if not math_errors:
            for region in q_uncertain_regions:
                if region["reason"] in _MATH_UNCERTAIN_REASONS:
                    blocking_issues.append(
                        {
                            "code": "invalid_math",
                            "severity": "blocking",
                            "questionId": q_id,
                            "ordinal": ordinal,
                            "field": "stem",
                            "message": f"Câu {ordinal}: {region['detail']}",
                        }
                    )
                    break

        doc_id, source_page = _extract_source_ref(q)
        doc_name = doc_names.get(doc_id) if doc_id is not None else None

        q_ocr_reasons: list[str] = []
        if doc_id is not None and (
            (source_page is not None and (doc_id, source_page) in flagged_source_pages)
            or (source_page is None and doc_id in flagged_single_page_docs)
        ):
            _add_unique(q_ocr_reasons, "source_page_needs_review")
        if q.get("ocrNeedsReview") is True:
            _add_unique(q_ocr_reasons, "question_ocr_needs_review")
        if q.get("needsReview") is True:
            _add_unique(q_ocr_reasons, "question_needs_review")
        for region in q_uncertain_regions:
            _add_unique(q_ocr_reasons, str(region["reason"]))
        if standalone_invalid_count > 0 or (
            invalid_formula_count > 0
            and not any(r in _MATH_UNCERTAIN_REASONS for r in q_ocr_reasons)
        ):
            _add_unique(q_ocr_reasons, "invalid_math")
        if q_has_placeholder:
            _add_unique(q_ocr_reasons, "figure_placeholder")

        if q_ocr_reasons:
            source_hint = ""
            if doc_name is not None and source_page is not None:
                source_hint = f" ({doc_name} · Trang {source_page})"
            elif doc_name is not None:
                source_hint = f" ({doc_name})"
            elif source_page is not None:
                source_hint = f" (Trang {source_page})"
            uncertain_total = len(q_uncertain_regions) + standalone_invalid_count
            if invalid_formula_count > 0 and uncertain_total == 0:
                uncertain_total = invalid_formula_count
            ocr_review_items.append(
                {
                    "kind": "question",
                    "docId": doc_id,
                    "docName": doc_name,
                    "page": source_page,
                    "questionId": q_id,
                    "ordinal": ordinal,
                    "questionNumber": ordinal,
                    "questionIndex": ordinal - 1,
                    "actionTarget": "source"
                    if "source_page_needs_review" in q_ocr_reasons
                    else "stem",
                    "suggestion": (
                        "Kiểm tra lại nội dung, công thức hoặc trang tài liệu nguồn của câu này "
                        "trước khi xuất bản."
                    ),
                    "reasons": q_ocr_reasons,
                    "mathBlockCount": len(q_math_blocks) + standalone_formula_count,
                    "figureCount": len(q_figures),
                    "uncertainCount": uncertain_total,
                    "message": (
                        f"Câu {ordinal}{source_hint} cần rà soát nội dung nhận dạng: "
                        f"{_format_reasons_vi(q_ocr_reasons)}."
                    ),
                }
            )

        # 2h. Ước lượng vị trí trang A4 (GV & HS) và đối chiếu với editorPages.
        explicit_break = q.get("pageBreak") is True
        if explicit_break:
            explicit_page_break_ordinals.append(ordinal)

        prefix_h = 0.0
        if (ordinal - 1) in part_headers_by_idx:
            prefix_h += 12.0 * scale

        pid = str(q.get("passageId") or "").strip()
        if pid and pid in passages_by_id and pid not in seen_passage_ids:
            seen_passage_ids.add(pid)
            p_item = passages_by_id[pid]
            p_txt = str(
                p_item.get("text") or p_item.get("content") or p_item.get("passageText") or ""
            )
            p_doc = p_item.get("richDoc") or p_item.get("passageRichDoc")
            if isinstance(p_doc, dict):
                d_txt, _, _ = _walk_rich_doc(p_doc)
                p_txt = "".join(d_txt).strip() or p_txt
                prefix_h += _estimate_rich_doc_extra_mm(p_doc, scale=scale)
            if p_txt.strip():
                prefix_h += 8.0 * scale + _estimate_text_height_mm(
                    p_txt, scale=scale, width_ratio=width_ratio
                )

        q_height = prefix_h + _estimate_question_height_mm(
            q,
            q_type,
            scale=scale,
            width_ratio=width_ratio,
            include_teacher=True,
            solution_mode=solution_mode,
            mcq_layout=mcq_layout_align,
            mcq_columns=mcq_columns,
        )
        stu_q_height = prefix_h + _estimate_question_height_mm(
            q,
            q_type,
            scale=scale,
            width_ratio=width_ratio,
            include_teacher=False,
            mcq_layout=mcq_layout_print,
            mcq_columns=mcq_columns,
            write_on_paper=paper_cfg["write_on_paper"],
        )

        if explicit_break and (stu_page_has_questions or stu_used_height > 0.0):
            stu_page += 1
            stu_used_height = 0.0
            stu_page_has_questions = False
        elif stu_page_has_questions and stu_used_height + stu_q_height > content_height:
            stu_page += 1
            stu_used_height = 0.0
            stu_page_has_questions = False
        elif (
            not stu_page_has_questions
            and stu_used_height > 0.0
            and stu_used_height + stu_q_height > content_height
            and stu_q_height <= content_height
        ):
            stu_page += 1
            stu_used_height = 0.0
            stu_page_has_questions = False
        stu_used_height += stu_q_height
        stu_page_has_questions = True

        if explicit_break and (page_has_questions or used_height > 0.0):
            current_page += 1
            used_height = 0.0
            page_has_questions = False
        elif page_has_questions and used_height + q_height > content_height:
            current_page += 1
            used_height = 0.0
            page_has_questions = False
        elif (
            not page_has_questions
            and used_height > 0.0
            and used_height + q_height > content_height
            and q_height <= content_height
        ):
            current_page += 1
            used_height = 0.0
            page_has_questions = False

        estimated_page = current_page
        used_height += q_height
        page_has_questions = True

        estimated_oversize = q_height > content_height
        editor_page = editor_page_by_qid.get(q_id)
        is_oversize = estimated_oversize or (q_id in editor_oversize_qids)

        if estimated_oversize:
            oversize_pages_set.add(estimated_page)
        if is_oversize and q_id not in oversize_question_ids:
            oversize_question_ids.append(q_id)

        page_map.append(
            {
                "questionId": q_id,
                "ordinal": ordinal,
                "editorPage": editor_page,
                "estimatedA4Page": estimated_page,
                "explicitBreakBefore": explicit_break,
                "oversize": is_oversize,
            }
        )

        mismatch_reasons: list[str] = []
        if is_oversize:
            mismatch_reasons.append("oversize_page")
        if editor_page is not None and editor_page != estimated_page:
            mismatch_reasons.append("page_number_mismatch")
        elif editor_pages is not None and editor_page is None:
            mismatch_reasons.append("missing_from_editor_pages")

        if mismatch_reasons:
            details: list[str] = []
            if "oversize_page" in mismatch_reasons:
                details.append(f"vượt vùng in của một trang {paper_label}")
            if "page_number_mismatch" in mismatch_reasons:
                details.append(
                    f"bàn soạn đặt ở trang {editor_page}, "
                    f"bản in {paper_label} dự kiến trang {estimated_page}"
                )
            if "missing_from_editor_pages" in mismatch_reasons:
                details.append("chưa có trong ảnh chụp phân trang bàn soạn")
            mismatch_message = f"Câu {ordinal}: {'; '.join(details)}."
            mismatch_code = (
                "oversize_page" if "oversize_page" in mismatch_reasons else "page_break_mismatch"
            )
            page_mismatches.append(
                {
                    "questionId": q_id,
                    "ordinal": ordinal,
                    "questionNumber": ordinal,
                    "questionIndex": ordinal - 1,
                    "actionTarget": "stem",
                    "suggestion": _SUGGESTION_BY_CODE[mismatch_code],
                    "editorPage": editor_page,
                    "estimatedA4Page": estimated_page,
                    "oversize": is_oversize,
                    "reasons": mismatch_reasons,
                    "message": mismatch_message,
                }
            )
            warnings.append(
                {
                    "code": mismatch_code,
                    "severity": "warning",
                    "questionId": q_id,
                    "ordinal": ordinal,
                    "field": "pageBreak",
                    "message": mismatch_message,
                }
            )

    if questions and paper_cfg.get("show_answer_summary"):
        tea_summary = build_teacher_answer_summary(questions, part_plan=part_plan)
        summary_h = 0.0
        if tea_summary.get("mcq"):
            summary_h += (12.0 + math.ceil(len(tea_summary["mcq"]) / 10) * 7.5 + 8.0) * scale
        if tea_summary.get("truefalse"):
            summary_h += (12.0 + len(tea_summary["truefalse"]) * 8.5 + 8.0) * scale
        if tea_summary.get("short"):
            summary_h += (12.0 + math.ceil(len(tea_summary["short"]) / 5) * 8.5 + 8.0) * scale
        if summary_h > 0:
            if page_has_questions and used_height + summary_h > content_height:
                current_page += 1
                used_height = 0.0
            used_height += summary_h
            while used_height > content_height:
                current_page += 1
                used_height -= content_height

    estimated_a4_page_count = current_page if questions else 0
    estimated_student_page_count = stu_page if questions else 0
    estimated_teacher_page_count = estimated_a4_page_count
    oversize_pages = sorted(oversize_pages_set)

    # Cảnh báo thêm nếu trang oversize không gắn câu hỏi nào vẫn tồn tại trong editorPages.
    if editor_oversize_pages and not oversize_question_ids:
        pages_text = ", ".join(str(p) for p in sorted(editor_oversize_pages))
        warnings.append(
            {
                "code": "oversize_page",
                "severity": "warning",
                "questionId": None,
                "ordinal": None,
                "field": "pageBreak",
                "message": f"Trang bàn soạn {pages_text} vượt vùng in khổ {paper_label}.",
            }
        )
    if (
        editor_page_count is not None
        and editor_page_count != estimated_a4_page_count
        and not page_mismatches
    ):
        warnings.append(
            {
                "code": "page_break_mismatch",
                "severity": "warning",
                "questionId": None,
                "ordinal": None,
                "field": "pageBreak",
                "message": (
                    f"Tổng số trang bàn soạn ({editor_page_count}) "
                    f"khác dự kiến bản in {paper_label} ({estimated_a4_page_count})."
                ),
            }
        )

    page_break_alignment = {
        "paperLabel": paper_label,
        "officialHeader": effective_official_header,
        "estimatedPageCount": estimated_a4_page_count,
        "estimatedStudentPageCount": estimated_student_page_count,
        "estimatedTeacherPageCount": estimated_teacher_page_count,
        "isEstimate": True,
        "editorPageCount": editor_page_count,
        "estimatedA4PageCount": estimated_a4_page_count,
        "explicitPageBreakOrdinals": explicit_page_break_ordinals,
        "oversizePages": oversize_pages,
        "oversizeQuestionIds": oversize_question_ids,
        "pageMismatches": page_mismatches,
        "pageMap": page_map,
    }

    if track_counts:
        primary_key = max(
            track_counts.keys(),
            key=lambda k: (float(track_points_q4.get(k, 0)), track_counts[k]),
        )
        effective_points_q4 = _add_q4(common_points_q4, track_points_q4.get(primary_key, 0))
        effective_questions = common_count + track_counts[primary_key]
    else:
        effective_points_q4 = common_points_q4
        effective_questions = common_count

    for issue in blocking_issues:
        _ensure_question_issue_metadata(issue)
    for issue in warnings:
        _ensure_question_issue_metadata(issue)

    summary = {
        "totalQuestions": len(questions),
        "effectiveQuestions": effective_questions,
        "approvedCount": approved_count,
        "unapprovedCount": unapproved_count,
        "totalPoints": _q4_to_float(effective_points_q4),
        "totalPointsQ4": effective_points_q4,
        "rawTotalPoints": _q4_to_float(raw_total_points_q4),
        "blockingCount": len(blocking_issues),
        "warningCount": len(warnings),
        "ocrReviewCount": len(ocr_review_items),
        "pageMismatchCount": len(page_mismatches),
        "oversizePageCount": len(oversize_pages),
        "editorPageCount": editor_page_count,
        "estimatedA4PageCount": estimated_a4_page_count,
        "estimatedStudentPageCount": estimated_student_page_count,
        "estimatedTeacherPageCount": estimated_teacher_page_count,
        "isEstimate": True,
    }

    return {
        "ready": len(blocking_issues) == 0,
        "needsAttention": len(warnings) > 0 or len(ocr_review_items) > 0,
        "pageBreakAlignment": page_break_alignment,
        "ocrReviewItems": ocr_review_items,
        "blockingIssues": blocking_issues,
        "warnings": warnings,
        "summary": summary,
    }


def install_export_preflight(
    app: FastAPI,
    *,
    owner_resolver: OwnerResolver | None = None,
) -> None:
    """Đăng ký endpoint `POST /api/exports/preflight` tương thích cả local và team workspace."""

    def resolve_owner(request: Request) -> str:
        if owner_resolver is None:
            return "local"
        owner = owner_resolver(request)
        if owner is None or (isinstance(owner, str) and not owner.strip()):
            raise AIError(
                "auth_required",
                "Cần đăng nhập trước khi kiểm bản in.",
                http_status=401,
            )
        return owner.strip()

    @app.post("/api/exports/preflight")
    def export_preflight_endpoint(
        body: ExportPreflightRequest,
        request: Request,
    ) -> JSONResponse:
        try:
            owner_id = resolve_owner(request)
            editor_pages = (
                [page.model_dump() for page in body.editorPages]
                if body.editorPages is not None
                else None
            )
            req_header_cfg: dict[str, Any] = (
                dict(body.headerConfig) if isinstance(body.headerConfig, dict) else {}
            )
            if body.officialHeader is not None:
                req_header_cfg["officialHeader"] = bool(body.officialHeader)
            report = audit_export_preflight(
                body.exam,
                editor_pages,
                header_config=req_header_cfg if req_header_cfg else None,
            )
        except AIError as err:
            return JSONResponse(
                {"error": str(err), "code": err.code},
                status_code=err.http_status or 422,
                headers={
                    "Cache-Control": "no-store",
                    "X-Content-Type-Options": "nosniff",
                },
            )
        return JSONResponse(
            {**report, "ownerId": owner_id},
            status_code=200,
            headers={
                "Cache-Control": "no-store",
                "X-Content-Type-Options": "nosniff",
            },
        )
