"""Tách câu hỏi từ văn bản đề cũ phía Python kèm chẩn đoán lỗi theo từng trang và câu."""

from __future__ import annotations

import re
import unicodedata
from math import isfinite
from typing import Any

from fastapi import FastAPI
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from mach_backend.ai_contract import (
    MATH_DELIMITERS,
    MATH_STRUCTURE,
    AIError,
    validate_math_markers,
)
from mach_backend.ocr_structured import _has_completable_open_env

MAX_PARSE_TEXT = 1_000_000
MAX_PARSE_PAGES = 200
MAX_IMAGES = 50
MAX_IMAGE_DATA_LENGTH = 12_000_000

_MARKER_RE = re.compile(r"^\[\[HINH:[\w-]+\]\]$")
_IMAGE_DATA_RE = re.compile(r"^data:image/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$")
_ANSWER_SECTION_RE = re.compile(
    r"(?:^|\n)\s*(?:HƯỚNG DẪN CHẤM(?: VÀ (?:BIỂU|THANG) ĐIỂM)?|ĐÁP ÁN VÀ THANG ĐIỂM)\s*(?:\n|$)"
)
_BLOCK_SPLIT_RE = re.compile(r"(?=^\s*(?:Câu|Cau|Bài|Bai)\s+\d+\s*[:.(])", re.MULTILINE)
_BLOCK_START_RE = re.compile(r"^\s*(Câu|Cau|Bài|Bai)\s+(\d+)\s*[:.(]")
_HEADER_STRIP_RE = re.compile(r"^\s*(?:Câu|Cau|Bài|Bai)\s+\d+\s*[.:)]?\s*")
_ANY_MARKER_RE = re.compile(r"\[\[HINH:[\w-]+\]\]")
_END_MARKER_RE = re.compile(r"[—-]\s*Hết\s*[—-][\s\S]*$", re.IGNORECASE)
_POINTS_RE = re.compile(r"^\((-?\d+(?:[.,]\d+)?)\s*(?:điểm|đ)\)[.:]?\s*")
_OPTION_BOUNDARY = r"(?:^|\n[^\S\r\n]*|\t+|[^\S\r\n]{2,})"
_OPTION_SPLIT_RE = re.compile(rf"{_OPTION_BOUNDARY}\*?([A-F])[.)][^\S\r\n]*")
_TRUEFALSE_SPLIT_RE = re.compile(rf"{_OPTION_BOUNDARY}([a-d])[.)][^\S\r\n]*")
_OCR_UNCERTAIN_RE = re.compile(r"\[(?:không|chưa)\s+rõ[^\]]*\]|\ufffd", re.IGNORECASE)
_BARE_ENV_TOKEN_RE = re.compile(r"\\(?P<environment>begin|end)\s*\{(?P<name>[^{}]+)\}|\\[\s\S]")


def _reject_bool_int(value: Any) -> Any:
    if isinstance(value, bool):
        raise ValueError("Số trang phải là số nguyên dương.")
    return value


class ParsePageInput(BaseModel):
    """Một trang văn bản nguồn gửi lên để tách câu và báo lỗi theo trang."""

    model_config = ConfigDict(extra="forbid")

    number: int = Field(ge=1, le=5000)
    text: str = Field(default="", max_length=MAX_PARSE_TEXT)
    images: list[dict[str, Any]] = Field(default_factory=list, max_length=200)
    needsOCR: bool | None = None
    needsReview: bool | None = None
    method: str | None = None
    title: str | None = None
    uncertain: bool | None = None
    optionMarks: list[dict[str, Any]] | None = None

    @field_validator("number", mode="before")
    @classmethod
    def check_number_not_bool(cls, value: Any) -> Any:
        return _reject_bool_int(value)


class ParseQuestionsRequest(BaseModel):
    """Yêu cầu tách câu từ văn bản đơn hoặc nhiều trang."""

    model_config = ConfigDict(extra="forbid")

    text: str = Field(default="", max_length=MAX_PARSE_TEXT)
    images: list[dict[str, Any]] = Field(default_factory=list, max_length=200)
    page: int | None = Field(default=None, ge=1, le=5000)
    pages: list[ParsePageInput] | None = Field(default=None, max_length=MAX_PARSE_PAGES)
    optionMarks: list[dict[str, Any]] | None = None

    @field_validator("page", mode="before")
    @classmethod
    def check_page_not_bool(cls, value: Any) -> Any:
        if value is None:
            return None
        return _reject_bool_int(value)

    @model_validator(mode="after")
    def validate_total_size(self) -> ParseQuestionsRequest:
        if self.pages is not None and sum(len(item.text) for item in self.pages) > MAX_PARSE_TEXT:
            raise ValueError("Tổng dung lượng văn bản các trang vượt quá 1.000.000 ký tự.")
        return self


def _sanitize_images(images: Any) -> list[dict[str, str]]:
    if not isinstance(images, list):
        return []
    safe: list[dict[str, str]] = []
    for item in images[:MAX_IMAGES]:
        if not isinstance(item, dict):
            continue
        marker = item.get("marker")
        data = item.get("data") or ""
        if (
            isinstance(marker, str)
            and isinstance(data, str)
            and _MARKER_RE.fullmatch(marker)
            and len(data) < MAX_IMAGE_DATA_LENGTH
            and _IMAGE_DATA_RE.fullmatch(data)
        ):
            caption = item.get("caption")
            safe.append(
                {
                    "marker": marker,
                    "data": data,
                    "caption": caption
                    if isinstance(caption, str) and caption
                    else "Hình từ tài liệu gốc",
                }
            )
    return safe


def _has_unbalanced_braces(text: str) -> bool:
    brace_depth = 0
    escaped = False
    for ch in text:
        if escaped:
            escaped = False
            continue
        if ch == "\\":
            escaped = True
            continue
        if ch == "{":
            brace_depth += 1
        elif ch == "}":
            brace_depth -= 1
            if brace_depth < 0:
                return True
    return brace_depth != 0


def _single_dollar_multiline_unbalanced(body: str) -> bool:
    if "\n" not in body:
        return False
    env_stack: list[str] = []
    pos = 0
    for token in MATH_STRUCTURE.finditer(body):
        if "\n" in body[pos : token.start()] and not env_stack:
            return True
        env_kind, env_name = token.group("environment", "name")
        if env_kind == "begin":
            env_stack.append(env_name)
        elif env_kind == "end":
            if not env_stack or env_stack.pop() != env_name:
                return True
        elif "\n" in token.group(0) and not env_stack:
            return True
        pos = token.end()
    if "\n" in body[pos:] and not env_stack:
        return True
    return bool(env_stack)


def _part_has_unbalanced_math(part: str) -> bool:
    if not part:
        return False
    if _has_unbalanced_braces(part):
        return True
    try:
        validate_math_markers(part)
    except AIError:
        return True

    closing = {"$": "$", "$$": "$$", r"\(": r"\)", r"\[": r"\]"}
    pending: str | None = None
    math_start = 0
    plain_start = 0
    bare_env_stack: list[str] = []

    def _scan_plain_envs(segment: str) -> bool:
        for token in _BARE_ENV_TOKEN_RE.finditer(segment):
            env_kind, env_name = token.group("environment", "name")
            if env_kind == "begin":
                bare_env_stack.append(env_name)
            elif env_kind == "end":
                if not bare_env_stack or bare_env_stack.pop() != env_name:
                    return True
        return False

    for match in MATH_DELIMITERS.finditer(part):
        delimiter = match.group(1)
        if pending is not None:
            if pending == "$" and _single_dollar_multiline_unbalanced(
                part[math_start : match.start(1)]
            ):
                return True
            pending = None
            plain_start = match.end(1)
        elif delimiter in closing:
            if _scan_plain_envs(part[plain_start : match.start(1)]):
                return True
            pending = closing[delimiter]
            math_start = match.end(1)

    if _scan_plain_envs(part[plain_start:]):
        return True
    return bool(bare_env_stack)


def _has_unbalanced_math(texts: list[str]) -> bool:
    return any(_part_has_unbalanced_math(part) for part in texts)


def _protected_math_spans(body: str) -> list[tuple[int, int]]:
    """Tìm các đoạn vùng toán đã đóng hợp lệ để tránh cắt nhầm phương án bên trong."""
    spans: list[tuple[int, int]] = []
    pending: str | None = None
    open_pos = 0
    body_start = 0
    i = 0
    n = len(body)

    while i < n:
        ch = body[i]
        if ch == "\n" and pending == "$":
            if _has_completable_open_env(body, body_start, i):
                i += 1
                continue
            pending = None
            i += 1
            continue

        if ch == "\\":
            pair = body[i : i + 2]
            if pair in {r"\(", r"\["}:
                if pending is None:
                    pending = r"\)" if pair == r"\(" else r"\]"
                    open_pos = i
                    body_start = i + 2
                else:
                    pending = None
                i += 2
                continue
            if pair in {r"\)", r"\]"}:
                if pending == pair:
                    spans.append((open_pos, i + 2))
                pending = None
                i += 2
                continue
            i += 2
            continue

        if body[i : i + 2] == "$$":
            if pending is None:
                pending = "$$"
                open_pos = i
                body_start = i + 2
            elif pending == "$$":
                spans.append((open_pos, i + 2))
                pending = None
            else:
                pending = None
            i += 2
            continue

        if ch == "$":
            if pending is None:
                pending = "$"
                open_pos = i
                body_start = i + 1
            elif pending == "$":
                spans.append((open_pos, i + 1))
                pending = None
            else:
                pending = None
            i += 1
            continue

        i += 1

    env_stack: list[str] = []
    env_start = 0
    pos = 0
    while pos < n:
        covered_end = next((end for start, end in spans if start <= pos < end), None)
        if covered_end is not None:
            env_stack.clear()
            pos = covered_end
            continue
        token = _BARE_ENV_TOKEN_RE.match(body, pos)
        if token is not None:
            env_kind, env_name = token.group("environment", "name")
            if env_kind == "begin":
                if not env_stack:
                    env_start = token.start()
                env_stack.append(env_name)
            elif env_kind == "end":
                if env_stack and env_stack[-1] == env_name:
                    env_stack.pop()
                    if not env_stack:
                        spans.append((env_start, token.end()))
                else:
                    env_stack.clear()
            pos = token.end()
            continue
        pos += 1

    spans.sort()
    return spans


def _in_spans(pos: int, spans: list[tuple[int, int]]) -> bool:
    return any(start <= pos < end for start, end in spans)


def _location_prefix(page: int | None, source_label: str) -> str:
    return f"Trang {page} · {source_label}" if page is not None else source_label


def _add_issue(
    issues: list[dict[str, Any]],
    warnings: list[str],
    *,
    code: str,
    severity: str,
    page: int | None,
    question_number: int | None,
    label: str,
    message: str,
) -> None:
    issues.append(
        {
            "code": code,
            "severity": severity,
            "page": page,
            "questionNumber": question_number,
            "label": label,
            "message": message,
        }
    )
    warnings.append(message)


def _normalize_text_and_option_marks(
    raw_text: str,
    option_marks: Any,
) -> tuple[str, dict[int, dict[str, Any]]]:
    """Chuẩn hóa BOM/NFC cho văn bản đầu vào và dịch offset `optionMarks` tương ứng."""
    stripped = raw_text.lstrip("\ufeff")
    bom_len = len(raw_text) - len(stripped)
    normalized = unicodedata.normalize("NFC", stripped)
    marks_by_offset: dict[int, dict[str, Any]] = {}
    if not isinstance(option_marks, list):
        return normalized, marks_by_offset
    same_after_bom = normalized == stripped
    for entry in option_marks:
        if not isinstance(entry, dict):
            continue
        offset = entry.get("offset") if entry.get("offset") is not None else entry.get("pos")
        if isinstance(offset, bool) or not isinstance(offset, int):
            continue
        mid = offset - bom_len
        if mid < 0 or mid > len(stripped):
            continue
        new_offset = mid if same_after_bom else len(unicodedata.normalize("NFC", stripped[:mid]))
        marks_by_offset[new_offset] = entry
    return normalized, marks_by_offset


def _strip_text_with_indices(text: str, indices: list[int]) -> tuple[str, list[int]]:
    if not text:
        return "", []
    start = 0
    end = len(text)
    while start < end and text[start].isspace():
        start += 1
    while end > start and text[end - 1].isspace():
        end -= 1
    return text[start:end], indices[start:end]


def _remove_markers_with_indices(text: str, indices: list[int]) -> tuple[str, list[int]]:
    if not _ANY_MARKER_RE.search(text):
        return text, indices
    kept_parts: list[str] = []
    kept_indices: list[int] = []
    last = 0
    for match in _ANY_MARKER_RE.finditer(text):
        if match.start() > last:
            kept_parts.append(text[last : match.start()])
            kept_indices.extend(indices[last : match.start()])
        last = match.end()
    if last < len(text):
        kept_parts.append(text[last:])
        kept_indices.extend(indices[last:])
    return "".join(kept_parts), kept_indices


def _norm_mark_color(value: Any) -> str | None:
    if not isinstance(value, str):
        return None
    cleaned = value.strip().lstrip("#").upper()
    if not cleaned or cleaned in {"AUTO", "000000"}:
        return None
    return cleaned


def _infer_mcq_answer(option_signals: list[tuple[bool, dict[str, Any]]]) -> int | None:
    """Suy đáp án duy nhất theo ưu tiên `*` > underline > highlight > color > bold."""
    starred = [idx for idx, (has_star, _) in enumerate(option_signals) if has_star]
    if starred:
        return starred[0] if len(starred) == 1 else None

    underlined = [
        idx for idx, (_, mark) in enumerate(option_signals) if bool(mark.get("underline"))
    ]
    if underlined:
        return underlined[0] if len(underlined) == 1 else None

    highlighted = [
        idx for idx, (_, mark) in enumerate(option_signals) if bool(mark.get("highlight"))
    ]
    if highlighted:
        return highlighted[0] if len(highlighted) == 1 else None

    colors = [_norm_mark_color(mark.get("color")) for _, mark in option_signals]
    colored = [idx for idx, color in enumerate(colors) if color is not None]
    if colored:
        if len(colored) == 1:
            return colored[0]
        if len(colored) == len(option_signals) >= 3:
            distinct = {color for color in colors if color is not None}
            unique = [
                idx
                for idx, color in enumerate(colors)
                if color is not None and colors.count(color) == 1
            ]
            if len(unique) == 1 and len(distinct) == 2:
                return unique[0]
        return None

    bolded = [idx for idx, (_, mark) in enumerate(option_signals) if bool(mark.get("bold"))]
    if bolded:
        return bolded[0] if len(bolded) == 1 else None
    return None


def _parse_single_text(
    raw_text: str,
    raw_images: Any,
    *,
    page: int | None,
    seen_numbers: set[tuple[str, int]],
    issues: list[dict[str, Any]],
    option_marks: Any = None,
) -> list[dict[str, Any]]:
    safe_images = _sanitize_images(raw_images)
    normalized_text, marks_by_offset = _normalize_text_and_option_marks(raw_text, option_marks)
    source = _ANSWER_SECTION_RE.split(normalized_text, maxsplit=1)[0]
    blocks: list[tuple[str, int]] = []
    pos = 0
    for raw_item in _BLOCK_SPLIT_RE.split(source):
        raw_start = pos
        pos += len(raw_item)
        l_pad = len(raw_item) - len(raw_item.lstrip())
        r_pad = len(raw_item.rstrip())
        trimmed = raw_item[l_pad:r_pad]
        if trimmed and _BLOCK_START_RE.match(trimmed):
            blocks.append((trimmed, raw_start + l_pad))
    parsed: list[dict[str, Any]] = []
    for block, block_origin in blocks:
        header = _BLOCK_START_RE.match(block)
        assert header is not None
        raw_kind = header.group(1)
        kind_word = "Bài" if raw_kind in {"Bài", "Bai"} else "Câu"
        q_number = int(header.group(2))
        source_label = f"{kind_word} {q_number}"
        essay = kind_word == "Bài"
        loc = _location_prefix(page, source_label)
        warnings: list[str] = []
        needs_review = False

        if (kind_word, q_number) in seen_numbers:
            _add_issue(
                issues,
                warnings,
                code="duplicate_question_number",
                severity="warning",
                page=page,
                question_number=q_number,
                label=source_label,
                message=f"{loc}: Trùng số hiệu {source_label} trong tài liệu nhập.",
            )
        seen_numbers.add((kind_word, q_number))

        attached = [
            {"data": im["data"], "caption": im["caption"]}
            for im in safe_images
            if im["marker"] in block
        ]
        body_indices = [block_origin + offset for offset in range(len(block))]
        header_match = _HEADER_STRIP_RE.match(block)
        if header_match:
            body = block[header_match.end() :]
            body_indices = body_indices[header_match.end() :]
        else:
            body = block
        body, body_indices = _remove_markers_with_indices(body, body_indices)
        end_match = _END_MARKER_RE.search(body)
        if end_match:
            body = body[: end_match.start()]
            body_indices = body_indices[: end_match.start()]
        body, body_indices = _strip_text_with_indices(body, body_indices)

        points: float | None = None
        points_match = _POINTS_RE.match(body)
        if points_match:
            points = float(points_match.group(1).replace(",", "."))
            body, body_indices = _strip_text_with_indices(
                body[points_match.end() :], body_indices[points_match.end() :]
            )
            units = points * 20
            if not isfinite(units) or units <= 0 or abs(round(units) - units) > 1e-6:
                _add_issue(
                    issues,
                    warnings,
                    code="invalid_points_step",
                    severity="warning",
                    page=page,
                    question_number=q_number,
                    label=source_label,
                    message=f"{loc}: Điểm ({points:g}) phải dương và là bội của 0,05.",
                )
                needs_review = True

        if _OCR_UNCERTAIN_RE.search(block):
            needs_review = True
            _add_issue(
                issues,
                warnings,
                code="ocr_uncertain",
                severity="warning",
                page=page,
                question_number=q_number,
                label=source_label,
                message=f"{loc}: Có ký tự mờ từ OCR cần đối chiếu bản gốc.",
            )

        protected_spans = _protected_math_spans(body)
        option_matches = [
            match
            for match in _OPTION_SPLIT_RE.finditer(body)
            if not _in_spans(match.start(), protected_spans)
        ]
        labels = "".join(match[1] for match in option_matches)
        is_mcq = 2 <= len(labels) <= 6 and labels == "ABCDEF"[: len(labels)]
        is_truefalse = False
        if not is_mcq and not essay:
            statements = [
                match
                for match in _TRUEFALSE_SPLIT_RE.finditer(body)
                if not _in_spans(match.start(), protected_spans)
            ]
            is_truefalse = "".join(match[1] for match in statements) == "abcd"
            if is_truefalse:
                option_matches = statements
        # Đề đại học thường dùng nhãn "Câu" cho bài tự luận. Chỉ nhận khi
        # không có dấu phương án và có yêu cầu giải cụ thể, tránh che MCQ bị mất đáp án.
        if not essay and not option_matches and not is_truefalse:
            open_task = re.search(
                r"^(?:Lập|Tính|Tìm|Giải|Chứng minh|Khảo sát|Cho\b|Hãy\b)", body, re.IGNORECASE
            )
            essay = bool(
                open_task
                and (
                    (points is not None and points >= 1)
                    or re.match(r"^Hãy\s+(?:thực hiện|chứng minh|giải thích)", body, re.IGNORECASE)
                )
            )
        item: dict[str, Any]
        if not (is_mcq or is_truefalse):
            stem = body
            if essay:
                item: dict[str, Any] = {
                    "stem": stem,
                    "type": "essay",
                    "options": [],
                    "answer": None,
                    "rubric": [],
                    "incomplete": False,
                }
            else:
                item = {
                    "stem": stem,
                    "type": "mcq",
                    "options": ["", "", "", ""],
                    "answer": 0,
                    "incomplete": True,
                }
                _add_issue(
                    issues,
                    warnings,
                    code="missing_options",
                    severity="warning",
                    page=page,
                    question_number=q_number,
                    label=source_label,
                    message=f"{loc}: Cần 2–6 phương án liên tiếp từ A hoặc đủ bốn ý a–d.",
                )
        else:
            stem = body[: option_matches[0].start()].strip()
            options = [
                body[
                    option_matches[idx].end() : (
                        option_matches[idx + 1].start()
                        if idx + 1 < len(option_matches)
                        else len(body)
                    )
                ].strip()
                for idx in range(len(option_matches))
            ]
            item = {
                "stem": stem,
                "type": "truefalse" if is_truefalse else "mcq",
                "options": options,
                "answer": None if is_truefalse else 0,
                "incomplete": False,
            }
            if is_truefalse:
                item.update(truthValues=[None] * 4, answerKnown=False)
            else:
                option_signals: list[tuple[bool, dict[str, Any]]] = []
                for match in option_matches:
                    label_pos = match.start(1)
                    has_star = label_pos > 0 and body[label_pos - 1] == "*"
                    norm_offset = body_indices[label_pos]
                    mark = marks_by_offset.get(norm_offset)
                    if mark and mark.get("label") and mark["label"] != match[1]:
                        mark = None
                    option_signals.append((has_star, mark or {}))
                inferred_answer = _infer_mcq_answer(option_signals)
                if inferred_answer is not None:
                    item["answer"] = inferred_answer
                    item["answerKnown"] = True

        if not stem.strip():
            needs_review = True
            _add_issue(
                issues,
                warnings,
                code="empty_stem",
                severity="warning",
                page=page,
                question_number=q_number,
                label=source_label,
                message=f"{loc}: Nội dung đề bài đang trống.",
            )

        if _has_unbalanced_math([item["stem"], *item["options"]]):
            needs_review = True
            _add_issue(
                issues,
                warnings,
                code="unbalanced_math",
                severity="warning",
                page=page,
                question_number=q_number,
                label=source_label,
                message=f"{loc}: Công thức LaTeX thiếu cặp dấu $ hoặc ngoặc {{}}.",
            )

        if attached:
            item["images"] = attached
        if points is not None and isfinite(points) and points > 0:
            item["points"] = points
        if page is not None:
            item["sourcePage"] = page
        item["sourceLabel"] = source_label
        item["questionNumber"] = q_number
        item["needsReview"] = needs_review or item["incomplete"]
        if warnings:
            item["warnings"] = warnings
        parsed.append(item)
    return parsed


def parse_questions_with_diagnostics(
    text: str,
    images: Any = None,
    *,
    page: int | None = None,
    pages: list[dict[str, Any]] | None = None,
    option_marks: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Tách câu hỏi theo cấu trúc legacy và trả kèm chẩn đoán chi tiết từng trang/câu."""
    seen_numbers: set[tuple[str, int]] = set()
    issues: list[dict[str, Any]] = []
    questions: list[dict[str, Any]] = []
    pages_scanned = 1

    if pages:
        pages_scanned = len(pages)
        for entry in pages:
            page_num = entry["number"]
            questions.extend(
                _parse_single_text(
                    entry.get("text", ""),
                    entry.get("images", []),
                    page=page_num,
                    seen_numbers=seen_numbers,
                    issues=issues,
                    option_marks=entry.get("optionMarks"),
                )
            )
    else:
        questions.extend(
            _parse_single_text(
                text,
                images or [],
                page=page,
                seen_numbers=seen_numbers,
                issues=issues,
                option_marks=option_marks,
            )
        )

    if not questions:
        scope_label = f"Trang {page}" if page is not None else "Văn bản nhập"
        issues.append(
            {
                "code": "no_questions_found",
                "severity": "error",
                "page": page,
                "questionNumber": None,
                "label": scope_label,
                "message": (f"{scope_label}: Chưa tách được câu đánh số “Câu 1.” hoặc “Bài 1.”."),
            }
        )

    incomplete_count = sum(1 for q in questions if q["incomplete"])
    needs_review_count = sum(1 for q in questions if q["needsReview"])
    return {
        "questions": questions,
        "issues": issues,
        "summary": {
            "totalQuestions": len(questions),
            "completeCount": len(questions) - incomplete_count,
            "incompleteCount": incomplete_count,
            "needsReviewCount": needs_review_count,
            "pagesScanned": pages_scanned,
            "issueCount": len(issues),
        },
    }


def install_question_parser(app: FastAPI) -> None:
    """Đăng ký endpoint `POST /api/parse-questions` thuần Python trên FastAPI."""

    @app.post("/api/parse-questions")
    def parse_questions_endpoint(body: ParseQuestionsRequest) -> dict[str, Any]:
        pages_payload = (
            [item.model_dump() for item in body.pages] if body.pages is not None else None
        )
        return parse_questions_with_diagnostics(
            body.text,
            body.images,
            page=body.page,
            pages=pages_payload,
            option_marks=body.optionMarks,
        )
