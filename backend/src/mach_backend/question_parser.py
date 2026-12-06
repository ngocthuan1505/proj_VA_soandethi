"""Tách câu hỏi từ văn bản đề cũ phía Python kèm chẩn đoán lỗi theo từng trang và câu."""

from __future__ import annotations

import re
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
_BLOCK_SPLIT_RE = re.compile(r"(?=^\s*(?:Câu|Bài)\s+\d+\s*[:.(])", re.MULTILINE)
_BLOCK_START_RE = re.compile(r"^\s*(Câu|Bài)\s+(\d+)\s*[:.(]")
_HEADER_STRIP_RE = re.compile(r"^\s*(?:Câu|Bài)\s+\d+\s*[.:)]?\s*")
_ANY_MARKER_RE = re.compile(r"\[\[HINH:[\w-]+\]\]")
_END_MARKER_RE = re.compile(r"[—-]\s*Hết\s*[—-][\s\S]*$", re.IGNORECASE)
_POINTS_RE = re.compile(r"^\((-?\d+(?:[.,]\d+)?)\s*(?:điểm|đ)\)[.:]?\s*")
_OPTION_BOUNDARY = r"(?:^|\n[^\S\r\n]*|\t+|[^\S\r\n]{2,})"
_OPTION_SPLIT_RE = re.compile(rf"{_OPTION_BOUNDARY}([A-F])[.)][^\S\r\n]*")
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


def _parse_single_text(
    raw_text: str,
    raw_images: Any,
    *,
    page: int | None,
    seen_numbers: set[tuple[str, int]],
    issues: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    safe_images = _sanitize_images(raw_images)
    source = _ANSWER_SECTION_RE.split(raw_text, maxsplit=1)[0]
    blocks = [
        item.strip()
        for item in _BLOCK_SPLIT_RE.split(source)
        if item.strip() and _BLOCK_START_RE.match(item.strip())
    ]
    parsed: list[dict[str, Any]] = []
    for block in blocks:
        header = _BLOCK_START_RE.match(block)
        assert header is not None
        kind_word = header.group(1)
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
        body = _HEADER_STRIP_RE.sub("", block)
        body = _ANY_MARKER_RE.sub("", body)
        body = _END_MARKER_RE.sub("", body).strip()

        points: float | None = None
        points_match = _POINTS_RE.match(body)
        if points_match:
            points = float(points_match.group(1).replace(",", "."))
            body = body[points_match.end() :].strip()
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
        )
