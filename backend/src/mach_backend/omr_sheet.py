"""Xuất Phiếu trả lời trắc nghiệm A4 chuẩn Bộ GD&ĐT 2025 (HTML/PDF), 0 rò đáp án ở bản học sinh."""

from __future__ import annotations

import asyncio
import html
import math
import os
import re
import subprocess
import tempfile
import unicodedata
from decimal import Decimal, InvalidOperation
from fractions import Fraction
from pathlib import Path
from typing import Any, Literal
from uuid import uuid4

from fastapi import FastAPI
from pydantic import BaseModel, ConfigDict, Field, field_validator

from mach_backend.ai_contract import AIError, normalize_question_type
from mach_backend.ai_questions import short_answer_options
from mach_backend.exam_analytics import exam_choice_groups
from mach_backend.exam_spec_export import redact_exam_for_student
from mach_backend.export_assets import chrome_render_slot, headless_browser_args
from mach_backend.local_documents import chrome_path, exam_variant

OMR_CSS = """
@page { size: A4; margin: 10mm; }
* { box-sizing: border-box; }
body {
  margin: 0;
  padding: 8px;
  background: #f3f4f6;
  color: #111827;
  font-family: "Times New Roman", Times, serif;
  font-size: 9.5pt;
  line-height: 1.2;
}
.omr-sheet {
  position: relative;
  width: 190mm;
  min-height: 274mm;
  margin: 0 auto;
  padding: 6.8mm 7mm;
  background: #ffffff;
  border: 1px solid #111827;
}
.omr-mark {
  position: absolute;
  width: 4.5mm;
  height: 4.5mm;
  background: #111827;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
.omr-mark.tl { top: 1.5mm; left: 1.5mm; }
.omr-mark.tr { top: 1.5mm; right: 1.5mm; }
.omr-mark.bl { bottom: 1.5mm; left: 1.5mm; }
.omr-mark.br { bottom: 1.5mm; right: 1.5mm; }
.omr-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 4mm;
  border-bottom: 1.2px solid #111827;
  padding-bottom: 2.2mm;
  margin-bottom: 2.2mm;
}
.omr-info {
  flex: 1 1 auto;
  min-width: 0;
}
.omr-org {
  margin: 0 0 1mm;
  font-size: 8.5pt;
  line-height: 1.2;
  font-weight: bold;
  text-align: center;
  text-transform: uppercase;
  color: #1f2937;
}
.omr-title {
  margin: 0 0 1mm;
  font-size: 12.5pt;
  line-height: 1.15;
  font-weight: bold;
  text-transform: uppercase;
  text-align: center;
  letter-spacing: 0.3px;
}
.omr-subtitle {
  margin: 0 0 1mm;
  font-size: 9pt;
  line-height: 1.25;
  text-align: center;
  color: #374151;
}
.omr-nowrap {
  white-space: nowrap;
}
.omr-badge-slot {
  height: 5.5mm;
  min-height: 5.5mm;
  margin: 0 0 1mm;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}
.teacher-badge {
  display: inline-block;
  margin: 0;
  padding: 1px 7px;
  border: 1.1px solid #991b1b;
  color: #991b1b;
  font-weight: bold;
  font-size: 8pt;
  line-height: 1.15;
  text-transform: uppercase;
  white-space: nowrap;
}
.student-fields {
  margin-top: 1mm;
  font-size: 8.8pt;
  line-height: 1.25;
}
.student-fields .field-row {
  margin: 1mm 0;
  white-space: nowrap;
  overflow: hidden;
}
.omr-id-grids {
  display: flex;
  gap: 2.5mm;
  flex-shrink: 0;
}
.digit-grid-box {
  border: 1px solid #111827;
  padding: 1.2mm 1.5mm;
  text-align: center;
}
.digit-grid-box h3 {
  margin: 0 0 1mm;
  font-size: 7.5pt;
  line-height: 1.15;
  text-transform: uppercase;
}
.digit-table {
  border-collapse: collapse;
  margin: 0 auto;
}
.digit-table th, .digit-table td {
  padding: 0.35mm 0.5mm;
  text-align: center;
  line-height: 1;
}
.digit-table .write-cell {
  border: 1px solid #111827;
  width: 4.2mm;
  height: 4.3mm;
  padding: 0;
  font-weight: bold;
  font-size: 8pt;
  line-height: 4.1mm;
  vertical-align: middle;
}
.bubble {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 3.4mm;
  height: 3.4mm;
  border-radius: 50%;
  border: 0.9px solid #111827;
  font-size: 6.5pt;
  font-weight: 600;
  line-height: 1;
  color: #111827;
  background: #ffffff;
}
.digit-table .bubble, .short-table .bubble {
  width: 3.2mm;
  height: 3.2mm;
  font-size: 6.2pt;
}
.bubble.filled {
  background: #111827;
  color: #ffffff;
  border-color: #111827;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
.omr-section {
  margin-top: 2mm;
  break-inside: avoid;
}
.omr-section-title {
  margin: 0 0 1.4mm;
  padding: 0.7mm 2mm;
  background: #f3f4f6;
  border-left: 3px solid #111827;
  font-size: 9pt;
  line-height: 1.2;
  font-weight: bold;
  text-transform: uppercase;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
.mcq-columns {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 2mm;
}
.mcq-col {
  border: 1px solid #374151;
  padding: 1mm 1.5mm;
}
.mcq-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0.42mm 0;
  border-bottom: 0.5px dotted #d1d5db;
  min-height: 4.2mm;
}
.mcq-row:last-child { border-bottom: none; }
.mcq-num {
  font-weight: bold;
  font-size: 8pt;
  line-height: 1;
  min-width: 5.5mm;
}
.mcq-bubbles {
  display: flex;
  gap: 1.2mm;
}
.mcq-bubbles-wide { gap: 0.5mm; }
.tf-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 2mm;
}
.tf-card {
  border: 1px solid #374151;
  padding: 1mm 1.5mm;
}
.tf-card-head {
  font-weight: bold;
  font-size: 8.5pt;
  line-height: 1.2;
  text-align: center;
  border-bottom: 1px solid #9ca3af;
  padding-bottom: 0.7mm;
  margin-bottom: 0.7mm;
}
.tf-table {
  width: 100%;
  border-collapse: collapse;
}
.tf-table th, .tf-table td {
  text-align: center;
  padding: 0.4mm 0.4mm;
  font-size: 7.8pt;
  line-height: 1;
}
.short-grid {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 1.6mm;
}
.short-card {
  border: 1px solid #374151;
  padding: 1mm 1mm;
  min-width: 0;
}
.short-card-head {
  font-weight: bold;
  font-size: 8.5pt;
  line-height: 1.2;
  text-align: center;
  margin-bottom: 0.8mm;
}
.short-table {
  width: 100%;
  table-layout: fixed;
  border-collapse: collapse;
}
.short-table td {
  text-align: center;
  padding: 0.28mm 0.15mm;
  line-height: 1;
}
.short-table .write-cell {
  border: 1px solid #111827;
  height: 4.3mm;
  padding: 0;
  font-weight: bold;
  font-size: 8pt;
  line-height: 4.1mm;
  vertical-align: middle;
}
.omr-empty-note {
  font-size: 8.5pt;
  color: #6b7280;
  font-style: italic;
  margin: 1mm 0;
}
.omr-track-badge {
  display: inline-block;
  margin-left: 2px;
  font-size: 6.8pt;
  font-weight: 700;
  color: #1d4ed8;
}
@media print {
  body { background: #ffffff; padding: 0; }
  .omr-sheet {
    width: 190mm;
    min-height: 274mm;
    margin: 0 auto;
    border-width: 1px;
  }
}
""".strip()

SHORT_MAX_COLUMNS = 6
SHORT_ROW_SYMBOLS: tuple[str, ...] = (
    "-",
    ",",
    "/",
    "0",
    "1",
    "2",
    "3",
    "4",
    "5",
    "6",
    "7",
    "8",
    "9",
)


class OmrSheetRequest(BaseModel):
    """Payload yêu cầu xuất Phiếu trả lời trắc nghiệm A4 chuẩn Bộ GD&ĐT 2025."""

    model_config = ConfigDict(extra="forbid")

    exam: dict[str, Any]
    teacher: bool = False
    variantCode: str = Field(default="101", max_length=20)
    format: Literal["html", "pdf"] = "html"
    variant: dict[str, Any] | None = None

    @field_validator("exam")
    @classmethod
    def check_exam_questions(cls, value: dict[str, Any]) -> dict[str, Any]:
        questions = value.get("questions")
        if not isinstance(questions, list):
            raise ValueError("Đề thi cần có danh sách câu hỏi (questions).")
        for idx, item in enumerate(questions, 1):
            if not isinstance(item, dict):
                raise ValueError(f"Câu {idx} trong đề thi phải là đối tượng JSON.")
        return value


def _esc(value: Any) -> str:
    return html.escape(str(value or ""), quote=True)


def _bubble(label: str, *, filled: bool = False) -> str:
    cls = "bubble filled" if filled else "bubble"
    extra = ' data-filled="true"' if filled else ""
    return f'<span class="{cls}"{extra}>{_esc(label)}</span>'


def _extract_mcq_answer_index(question: dict[str, Any], option_count: int) -> int | None:
    if question.get("answerKnown") is False:
        return None
    ans = question.get("answer")
    if isinstance(ans, bool):
        return None
    if isinstance(ans, str):
        letter = ans.strip().upper()
        if len(letter) == 1 and "A" <= letter <= "H":
            ans = ord(letter) - ord("A")
        elif letter.isdigit():
            ans = int(letter)
        else:
            ans = None
    if isinstance(ans, int) and 0 <= ans < option_count:
        return ans
    return None


def _parse_tf_value(value: Any) -> bool | None:
    if type(value) is bool:
        return value
    if value is None:
        return None
    if isinstance(value, str):
        low = unicodedata.normalize("NFC", value).strip().lower()
        if low in {"true", "1", "đúng", "dung", "đ", "d", "t"}:
            return True
        if low in {"false", "0", "sai", "s", "f"}:
            return False
    return None


def _extract_truefalse_values(question: dict[str, Any]) -> list[bool | None]:
    if question.get("answerKnown") is False:
        return [None, None, None, None]
    for candidate in (question.get("truthValues"), question.get("answer")):
        if isinstance(candidate, (list, tuple)) and len(candidate) == 4:
            if all(v is None or type(v) is bool or isinstance(v, str) for v in candidate):
                parsed = [_parse_tf_value(v) for v in candidate]
                # Nếu câu chưa có phần tử nào phân giải được mà ứng viên sau hợp lệ thì tiếp tục thử
                if any(v is not None for v in parsed) or candidate is question.get("answer"):
                    return parsed
        elif isinstance(candidate, str):
            compact = candidate.strip().upper()
            if len(compact) == 4:
                parsed = []
                for ch in compact:
                    if ch in {"1", "T", "Đ", "D"}:
                        parsed.append(True)
                    elif ch in {"0", "F", "S"}:
                        parsed.append(False)
                    else:
                        parsed.append(None)
                return parsed
    return [None, None, None, None]


_STRICT_OMR_SHORT_RE = re.compile(r"^-?\d+(?:,\d+)?$|^-?\d+/\d+$")
_OMR_SHORT_FRAC_RE = re.compile(r"^([+-]?)\s*\\(?:frac|dfrac|tfrac)\{([^{}]+)\}\{([^{}]+)\}$")


def _strip_decimal_zeros_vi(text: str) -> str:
    if "," not in text:
        return text
    int_part, frac_part = text.split(",", 1)
    frac_trimmed = frac_part.rstrip("0")
    cleaned = f"{int_part},{frac_trimmed}" if frac_trimmed else int_part
    return "0" if cleaned == "-0" else cleaned


def _simplify_overlong_short(candidate: str) -> str | None:
    if "/" not in candidate:
        return None
    num_s, den_s = candidate.split("/", 1)
    try:
        num_val = int(num_s)
        den_val = int(den_s)
    except ValueError:
        return None
    if den_val == 0:
        return None
    frac = Fraction(num_val, den_val)
    reduced_str = (
        str(frac.numerator) if frac.denominator == 1 else f"{frac.numerator}/{frac.denominator}"
    )
    if len(reduced_str) <= SHORT_MAX_COLUMNS and _STRICT_OMR_SHORT_RE.fullmatch(reduced_str):
        return reduced_str
    den_rem = frac.denominator
    while den_rem % 2 == 0:
        den_rem //= 2
    while den_rem % 5 == 0:
        den_rem //= 5
    if den_rem == 1:
        try:
            dec = Decimal(frac.numerator) / Decimal(frac.denominator)
        except InvalidOperation:
            return None
        dec_text = _strip_decimal_zeros_vi(format(dec, "f").replace(".", ","))
        if len(dec_text) <= SHORT_MAX_COLUMNS and _STRICT_OMR_SHORT_RE.fullmatch(dec_text):
            return dec_text
    return None


def _normalize_omr_short_candidate(token: str) -> list[str] | None:
    cleaned = token.replace("\u2212", "-").replace("\u2013", "-").replace("\u2014", "-").strip()
    if cleaned.startswith("$$") and cleaned.endswith("$$") and len(cleaned) > 4:
        cleaned = cleaned[2:-2].strip()
    elif (
        cleaned.startswith("$")
        and cleaned.endswith("$")
        and len(cleaned) > 2
        and "$" not in cleaned[1:-1]
    ):
        cleaned = cleaned[1:-1].strip()
    elif cleaned.startswith(r"\(") and cleaned.endswith(r"\)") and len(cleaned) > 4:
        cleaned = cleaned[2:-2].strip()
    elif cleaned.startswith(r"\[") and cleaned.endswith(r"\]") and len(cleaned) > 4:
        cleaned = cleaned[2:-2].strip()
    if frac_match := _OMR_SHORT_FRAC_RE.fullmatch(cleaned):
        sign, num, den = frac_match.groups()
        cleaned = f"{sign}{num.strip()}/{den.strip()}"
    cleaned = re.sub(r"\s+", "", cleaned).replace("{,}", ",").replace(".", ",")
    if cleaned.startswith("+"):
        cleaned = cleaned[1:]
    if "," in cleaned and "/" not in cleaned and re.fullmatch(r"-?\d+,\d+", cleaned):
        cleaned = _strip_decimal_zeros_vi(cleaned)
    if not _STRICT_OMR_SHORT_RE.fullmatch(cleaned):
        return None
    if len(cleaned) <= SHORT_MAX_COLUMNS:
        return list(cleaned)
    simplified = _simplify_overlong_short(cleaned)
    if simplified is not None:
        return list(simplified)
    return None


def _extract_short_chars(question: dict[str, Any]) -> list[str]:
    if question.get("answerKnown") is False:
        return []
    raw = question.get("answerText")
    if not isinstance(raw, str) or not raw.strip():
        ans = question.get("answer")
        if (
            isinstance(ans, (str, int, float))
            and not isinstance(ans, bool)
            and not (isinstance(ans, float) and not math.isfinite(ans))
            and not (type(ans) is int and ans == 0 and question.get("answerKnown") is not True)
        ):
            raw = str(ans)
        else:
            raw = ""
    raw_str = unicodedata.normalize("NFC", raw).strip()
    if not raw_str:
        return []
    for part in short_answer_options(raw_str):
        chars = _normalize_omr_short_candidate(part)
        if chars is not None:
            return chars
    return []


def _render_digit_grid(title: str, cols: int, filled_digits: list[str] | None = None) -> str:
    digits = filled_digits or [""] * cols
    write_cells = "".join(
        f'<td class="write-cell">{_esc(digits[c]) if c < len(digits) else ""}</td>'
        for c in range(cols)
    )
    rows_html: list[str] = [f"<tr>{write_cells}</tr>"]
    for d in range(10):
        d_str = str(d)
        cells = "".join(
            f"<td>{_bubble(d_str, filled=(c < len(digits) and digits[c] == d_str))}</td>"
            for c in range(cols)
        )
        rows_html.append(f"<tr>{cells}</tr>")
    return (
        f'<div class="digit-grid-box">'
        f"<h3>{_esc(title)}</h3>"
        f'<table class="digit-table"><tbody>{"".join(rows_html)}</tbody></table>'
        f"</div>"
    )


def _track_badge_html(question: dict[str, Any], track_labels: dict[str, str] | None) -> str:
    if not track_labels:
        return ""
    grp = str(question.get("_omrChoiceGroup") or question.get("choiceGroup") or "").strip()
    if not grp:
        return ""
    label = track_labels.get(grp.casefold()) or grp[:12]
    return f'<span class="omr-track-badge">({_esc(label)})</span>'


def _render_part1_mcq(
    questions: list[dict[str, Any]],
    *,
    teacher: bool,
    track_labels: dict[str, str] | None = None,
) -> str:
    if not questions:
        return (
            '<section class="omr-section omr-part-1">'
            '<h2 class="omr-section-title">'
            "Phần I. Câu trắc nghiệm nhiều phương án lựa chọn (0 câu)</h2>"
            '<p class="omr-empty-note">Đề thi không có câu hỏi Phần I.</p>'
            "</section>"
        )
    col_count = min(4, max(1, (len(questions) + 9) // 10))
    per_col = max(1, (len(questions) + col_count - 1) // col_count)
    cols_html: list[str] = []
    for col_idx in range(col_count):
        start = col_idx * per_col
        chunk = questions[start : start + per_col]
        if not chunk:
            continue
        rows: list[str] = []
        for offset, q in enumerate(chunk):
            q_num = start + offset + 1
            options = q.get("options")
            option_count = min(6, len(options)) if isinstance(options, list) and options else 4
            correct_idx = _extract_mcq_answer_index(q, option_count) if teacher else None
            bubble_class = "mcq-bubbles mcq-bubbles-wide" if option_count > 4 else "mcq-bubbles"
            bubbles = "".join(
                _bubble(letter, filled=(correct_idx == opt_idx))
                for opt_idx, letter in enumerate("ABCDEF"[: max(4, option_count)])
            )
            badge = _track_badge_html(q, track_labels)
            rows.append(
                f'<div class="mcq-row" data-q="{q_num}">'
                f'<span class="mcq-num">{q_num}.{badge}</span>'
                f'<span class="{bubble_class}">{bubbles}</span>'
                f"</div>"
            )
        cols_html.append(f'<div class="mcq-col">{"".join(rows)}</div>')
    return (
        '<section class="omr-section omr-part-1">'
        '<h2 class="omr-section-title">'
        f"Phần I. Câu trắc nghiệm nhiều phương án lựa chọn ({len(questions)} câu)</h2>"
        f'<div class="mcq-columns">{"".join(cols_html)}</div>'
        "</section>"
    )


def _render_part2_truefalse(
    questions: list[dict[str, Any]],
    *,
    teacher: bool,
    track_labels: dict[str, str] | None = None,
) -> str:
    if not questions:
        return (
            '<section class="omr-section omr-part-2">'
            '<h2 class="omr-section-title">Phần II. Câu trắc nghiệm đúng sai (0 câu)</h2>'
            '<p class="omr-empty-note">Đề thi không có câu hỏi Phần II.</p>'
            "</section>"
        )
    cards: list[str] = []
    for idx, q in enumerate(questions, 1):
        truths = _extract_truefalse_values(q) if teacher else [None, None, None, None]
        rows: list[str] = []
        for s_idx, letter in enumerate(("a", "b", "c", "d")):
            val = truths[s_idx]
            rows.append(
                f"<tr>"
                f"<td><strong>{letter})</strong></td>"
                f"<td>{_bubble('Đ', filled=(val is True))}</td>"
                f"<td>{_bubble('S', filled=(val is False))}</td>"
                f"</tr>"
            )
        badge = _track_badge_html(q, track_labels)
        cards.append(
            f'<div class="tf-card" data-tf-q="{idx}">'
            f'<div class="tf-card-head">Câu {idx}{badge}</div>'
            f'<table class="tf-table">'
            f"<thead><tr><th>Ý</th><th>Đúng</th><th>Sai</th></tr></thead>"
            f"<tbody>{''.join(rows)}</tbody>"
            f"</table>"
            f"</div>"
        )
    return (
        '<section class="omr-section omr-part-2">'
        '<h2 class="omr-section-title">'
        f"Phần II. Câu trắc nghiệm đúng sai ({len(questions)} câu)</h2>"
        f'<div class="tf-grid">{"".join(cards)}</div>'
        "</section>"
    )


def _render_part3_short(
    questions: list[dict[str, Any]],
    *,
    teacher: bool,
    track_labels: dict[str, str] | None = None,
) -> str:
    if not questions:
        return (
            '<section class="omr-section omr-part-3">'
            '<h2 class="omr-section-title">Phần III. Câu trắc nghiệm trả lời ngắn (0 câu)</h2>'
            '<p class="omr-empty-note">Đề thi không có câu hỏi Phần III.</p>'
            "</section>"
        )
    cards: list[str] = []
    for idx, q in enumerate(questions, 1):
        # Phiếu học sinh đủ ô không lộ độ dài đáp án; luôn đủ SHORT_MAX_COLUMNS cột cho 2 vai trò.
        chars = _extract_short_chars(q) if teacher else [""] * SHORT_MAX_COLUMNS
        chars += [""] * max(0, SHORT_MAX_COLUMNS - len(chars))
        write_row = "".join(f'<td class="write-cell">{_esc(ch)}</td>' for ch in chars)
        body_rows = [f"<tr>{write_row}</tr>"]
        for sym in SHORT_ROW_SYMBOLS:
            cells = "".join(f"<td>{_bubble(sym, filled=(ch == sym))}</td>" for ch in chars)
            body_rows.append(f"<tr>{cells}</tr>")
        badge = _track_badge_html(q, track_labels)
        cards.append(
            f'<div class="short-card" data-short-q="{idx}">'
            f'<div class="short-card-head">Câu {idx}{badge}</div>'
            f'<table class="short-table"><tbody>{"".join(body_rows)}</tbody></table>'
            f"</div>"
        )
    return (
        '<section class="omr-section omr-part-3">'
        '<h2 class="omr-section-title">'
        f"Phần III. Câu trắc nghiệm trả lời ngắn ({len(questions)} câu)</h2>"
        f'<div class="short-grid">{"".join(cards)}</div>'
        "</section>"
    )


def classify_omr_questions(
    exam: dict[str, Any],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]], dict[str, int]]:
    mcq: list[dict[str, Any]] = []
    truefalse: list[dict[str, Any]] = []
    short: list[dict[str, Any]] = []
    essay_count = 0

    for q in exam.get("questions") or []:
        if not isinstance(q, dict):
            continue
        qtype = normalize_question_type(q.get("type"))
        if qtype == "mcq":
            mcq.append(q)
        elif qtype == "truefalse":
            truefalse.append(q)
        elif qtype == "short":
            short.append(q)
        elif qtype == "essay":
            essay_count += 1
        else:
            mcq.append(q)

    counts = {
        "mcq": len(mcq),
        "truefalse": len(truefalse),
        "short": len(short),
        "essay": essay_count,
        "total": len(mcq) + len(truefalse) + len(short) + essay_count,
    }
    return mcq, truefalse, short, counts


_OMR_TITLE_VARIANT_PART_RE = re.compile(
    r"(?:^|\s*[·\-—]\s*|\s+)Mã\s+đề\s+([^\s·\-—]+)",
    re.IGNORECASE,
)


def _clean_omr_title(raw_title: str, active_code: str) -> str:
    """Loại cụm `Mã đề X` không trùng mã đang xuất và rút gọn lặp mã đề trùng trong tiêu đề."""
    normalized = unicodedata.normalize("NFC", str(raw_title or "")).strip()
    if not normalized:
        return "Đề kiểm tra"
    target_key = active_code.strip().casefold()
    seen_same = False

    def _replace(match: re.Match[str]) -> str:
        nonlocal seen_same
        code_token = match.group(1).strip()
        if code_token.casefold() == target_key and not seen_same:
            seen_same = True
            return match.group(0)
        return ""

    cleaned = _OMR_TITLE_VARIANT_PART_RE.sub(_replace, normalized)
    cleaned = re.sub(r"^\s*[·\-—]\s*", "", cleaned)
    cleaned = re.sub(r"\s*[·\-—]\s*$", "", cleaned)
    cleaned = re.sub(r"\s*·\s*(?:·\s*)+", " · ", cleaned).strip()
    return cleaned or "Đề kiểm tra"


def _wrap_omr_title_variant(escaped_title: str) -> str:
    """Bọc cụm `Mã đề ...` ở cuối tiêu đề bằng `.omr-nowrap` để không tách số khi xuống dòng."""
    return re.sub(
        r"(·\s*)(Mã đề\s+\S[^·\n]*?)\s*$",
        r'\1<span class="omr-nowrap">\2</span>',
        escaped_title,
    )


def render_omr_sheet_html(
    exam: dict[str, Any],
    *,
    teacher: bool = False,
    variant_code: str = "101",
) -> tuple[str, dict[str, int]]:
    """Dựng HTML A4 Phiếu OMR chuẩn Bộ GD&ĐT 2025; tuyệt đối 0 rò đáp án khi teacher=False."""
    working_exam = dict(exam) if teacher else redact_exam_for_student(exam)
    raw_questions = working_exam.get("questions") or []
    resolved_groups = exam_choice_groups(raw_questions, working_exam.get("matrix"))
    track_labels: dict[str, str] = {}
    tagged_questions: list[Any] = []
    for item, grp in zip(raw_questions, resolved_groups, strict=True):
        if isinstance(item, dict):
            grp_clean = unicodedata.normalize("NFC", str(grp or "")).strip()
            if grp_clean and grp_clean.casefold() not in track_labels:
                track_labels[grp_clean.casefold()] = f"H{len(track_labels) + 1}: {grp_clean}"
            tagged_questions.append({**item, "_omrChoiceGroup": grp_clean})
        else:
            tagged_questions.append(item)
    working_exam["questions"] = tagged_questions
    mcq, truefalse, short, counts = classify_omr_questions(working_exam)
    resolved_code = variant_code.strip() or "101"
    raw_title = str(working_exam.get("title") or "Đề kiểm tra")
    title = _esc(_clean_omr_title(raw_title, resolved_code))
    subtitle_title = _wrap_omr_title_variant(title)
    subject = _esc(unicodedata.normalize("NFC", str(working_exam.get("subject") or "")).strip())
    raw_grade = unicodedata.normalize("NFC", str(working_exam.get("grade") or "")).strip()
    clean_grade = re.sub(r"^(?:lớp|khối)\s*", "", raw_grade, flags=re.IGNORECASE).strip()
    grade = _esc(clean_grade)
    department = _esc(
        unicodedata.normalize("NFC", str(working_exam.get("department") or "")).strip()
    )
    school = _esc(unicodedata.normalize("NFC", str(working_exam.get("school") or "")).strip())
    teacher_team = _esc(
        unicodedata.normalize("NFC", str(working_exam.get("teacherTeam") or "")).strip()
    )
    exam_period = _esc(
        unicodedata.normalize("NFC", str(working_exam.get("examPeriod") or "")).strip()
    )
    academic_year = _esc(
        unicodedata.normalize("NFC", str(working_exam.get("academicYear") or "")).strip()
    )
    org_parts = [p for p in (department, school, teacher_team) if p]
    org_html = f'<p class="omr-org">{" · ".join(org_parts)}</p>' if org_parts else ""
    safe_variant = _esc(resolved_code)
    variant_chip = f'<span class="omr-nowrap">Mã đề {safe_variant}</span>'
    meta_parts = [
        p
        for p in (
            exam_period,
            f"Năm học {academic_year}" if academic_year else "",
            subject,
            f"Lớp {grade}" if grade else "",
            variant_chip,
        )
        if p
    ]
    meta_line = " · ".join(meta_parts)

    badge_html = (
        '<div class="omr-badge-slot">'
        '<span class="teacher-badge">Bản đáp án giáo viên · Đã tô sẵn đáp án đúng</span>'
        "</div>"
        if teacher
        else '<div class="omr-badge-slot" aria-hidden="true"></div>'
    )

    sbd_grid = _render_digit_grid("Số báo danh", 6, filled_digits=None)
    if re.fullmatch(r"[0-9]{1,3}", resolved_code):
        digits = list(resolved_code.zfill(3)) if teacher else ["", "", ""]
        code_grid = _render_digit_grid("Mã đề thi", 3, filled_digits=digits)
    else:
        code_grid = (
            '<div class="digit-grid-box"><h3>Mã đề thi</h3>'
            "<p>Đối chiếu mã in ở đầu phiếu.</p></div>"
        )

    part1_html = _render_part1_mcq(mcq, teacher=teacher, track_labels=track_labels)
    part2_html = _render_part2_truefalse(truefalse, teacher=teacher, track_labels=track_labels)
    part3_html = _render_part3_short(short, teacher=teacher, track_labels=track_labels)

    dots_long = "." * 54
    dots_mid = "." * 22
    dots_short = "." * 18
    doc_html = (
        '<!doctype html><html lang="vi"><head><meta charset="utf-8">'
        f"<title>Phiếu trả lời trắc nghiệm · {title}</title>"
        f"<style>{OMR_CSS}</style></head><body>"
        '<main class="omr-sheet">'
        '<span class="omr-mark tl" aria-hidden="true"></span>'
        '<span class="omr-mark tr" aria-hidden="true"></span>'
        '<span class="omr-mark bl" aria-hidden="true"></span>'
        '<span class="omr-mark br" aria-hidden="true"></span>'
        '<header class="omr-header">'
        '<div class="omr-info">'
        f"{org_html}"
        '<h1 class="omr-title">Phiếu trả lời trắc nghiệm</h1>'
        f'<p class="omr-subtitle"><strong>{subtitle_title}</strong>'
        + (f"<br>{meta_line}" if meta_line else "")
        + "</p>"
        f"{badge_html}"
        '<div class="student-fields">'
        f'<div class="field-row">Họ và tên thí sinh: {dots_long}</div>'
        f'<div class="field-row">Lớp: {dots_mid} &nbsp;&nbsp; Phòng thi: {dots_mid}</div>'
        f'<div class="field-row">Ngày thi: ......./......./20..... &nbsp;&nbsp; '
        f"Chữ ký giám thị: {dots_short}</div>"
        "</div>"
        "</div>"
        f'<div class="omr-id-grids">{sbd_grid}{code_grid}</div>'
        "</header>"
        f"{part1_html}"
        f"{part2_html}"
        f"{part3_html}"
        "</main></body></html>"
    )
    return doc_html, counts


def _render_html_to_pdf(html_content: str, target_pdf: Path) -> None:
    chrome = chrome_path()
    if not chrome:
        raise AIError(
            "pdf_unavailable",
            "Cần Chrome/Edge để xuất PDF phiếu OMR. Có thể xuất bản HTML rồi chọn In A4.",
        )
    with tempfile.TemporaryDirectory(prefix="omr-pdf-", ignore_cleanup_errors=True) as temp:
        source = Path(temp) / "omr.html"
        source.write_text(html_content, encoding="utf-8")
        base_args = [
            *headless_browser_args(chrome),
            "--disable-gpu",
            "--allow-file-access-from-files",
            "--host-resolver-rules=MAP * ~NOTFOUND",
            "--no-proxy-server",
            "--no-first-run",
            "--no-default-browser-check",
            "--no-pdf-header-footer",
            "--user-data-dir=" + str(Path(temp) / "profile"),
            "--print-to-pdf=" + str(target_pdf.resolve()),
            "--virtual-time-budget=3000",
            source.resolve().as_uri(),
        ]
        try:
            with chrome_render_slot():
                try:
                    subprocess.run(
                        base_args,
                        check=True,
                        timeout=90,
                        capture_output=True,
                        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                    )
                except subprocess.SubprocessError:
                    if os.name == "nt":
                        raise
                    retry_args = [
                        chrome,
                        "--headless",
                        "--no-sandbox",
                        "--disable-dev-shm-usage",
                        *base_args[2:],
                    ]
                    subprocess.run(
                        retry_args,
                        check=True,
                        timeout=90,
                        capture_output=True,
                        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                    )
        except (OSError, subprocess.SubprocessError):
            target_pdf.unlink(missing_ok=True)
            raise AIError(
                "export_failed",
                "Chưa tạo được PDF phiếu OMR. Hãy thử lại hoặc chọn định dạng HTML.",
            ) from None
    if not target_pdf.is_file() or not target_pdf.read_bytes().startswith(b"%PDF-"):
        target_pdf.unlink(missing_ok=True)
        raise AIError("export_failed", "Chưa tạo được PDF phiếu OMR hợp lệ.")


def export_omr_sheet(
    payload: OmrSheetRequest,
    exports_dir: Path,
) -> dict[str, Any]:
    """Xuất tệp HTML hoặc PDF phiếu OMR vào thư mục exports và trả metadata + HTML."""
    target_exam = payload.exam
    variant_code = payload.variantCode
    if payload.variant is not None:
        target_exam = exam_variant(payload.exam, payload.variant)
        resolved_code = str(target_exam.get("variantCode") or "").strip()
        if resolved_code:
            variant_code = resolved_code
        else:
            offset = payload.variant.get("offset")
            if type(offset) is int and offset >= 0:
                variant_code = str(101 + offset)
    rendered_html, counts = render_omr_sheet_html(
        target_exam,
        teacher=payload.teacher,
        variant_code=variant_code,
    )
    exports_dir.mkdir(parents=True, exist_ok=True)
    name = f"Phieu_OMR_{uuid4()}.{payload.format}"
    target = exports_dir / name
    if payload.format == "html":
        target.write_text(rendered_html, encoding="utf-8")
    else:
        _render_html_to_pdf(rendered_html, target)
    return {
        "name": name,
        "downloadUrl": f"/api/exports/{name}",
        "html": rendered_html,
        "questionCounts": counts,
    }


def register_omr_sheet_routes(
    app: FastAPI,
    exports_dir: Path,
    export_slot: asyncio.Semaphore,
) -> None:
    """Đăng ký tuyến `POST /api/exports/omr-sheet` trên FastAPI."""

    @app.post("/api/exports/omr-sheet")
    async def create_omr_sheet(payload: OmrSheetRequest) -> dict[str, Any]:
        async with export_slot:
            return await asyncio.to_thread(export_omr_sheet, payload, exports_dir)
