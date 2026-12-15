"""Engine trộn đề thi (Fisher-Yates) và xuất gói mã đề + bảng đáp án tổng hợp (Python)."""

from __future__ import annotations

import copy
import csv
import hashlib
import html
import io
import random
import re
import tempfile
import unicodedata
import zipfile
from pathlib import Path
from typing import Any

from docx import Document
from docx.enum.section import WD_ORIENT
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt

from mach_backend.ai_contract import AIError
from mach_backend.ai_questions import saved_answer, saved_answer_label
from mach_backend.export_assets import render_assets
from mach_backend.local_documents import (
    _block_identity,
    _collect_exam_render_inputs,
    _collect_uc8_uc9_draft_warnings,
    _extract_rich_doc_text,
    _figure_cache_key,
    _norm_qtype,
    _sanitize_exam_for_student,
    _update_range_in_rich_doc,
    _update_range_in_text,
    build_export_filename,
    chrome_path,
    describe_variant_option_mapping,
    export_file,
    remap_variant_comparison,
)
from mach_backend.word_export import export_inputs as word_export_inputs
from mach_backend.word_export import normalize_draft_warnings, uses_table

OPTION_LABELS = ("A", "B", "C", "D", "E", "F")
STATEMENT_LABELS = ("a", "b", "c", "d", "e", "f")
MAX_VARIANT_COUNT = 24
LEVEL_LABELS = ("Nhận biết", "Thông hiểu", "Vận dụng", "Vận dụng cao")
PART_TYPE_TITLES = {
    "mcq": "TRẮC NGHIỆM NHIỀU LỰA CHỌN",
    "multi": "TRẮC NGHIỆM CHỌN NHIỀU ĐÁP ÁN",
    "truefalse": "TRẮC NGHIỆM ĐÚNG – SAI",
    "short": "TRẢ LỜI NGẮN",
    "essay": "TỰ LUẬN",
}
PART_LABELS = {
    "mcq": "PHẦN I. TRẮC NGHIỆM NHIỀU LỰA CHỌN",
    "multi": "PHẦN I. TRẮC NGHIỆM CHỌN NHIỀU ĐÁP ÁN",
    "truefalse": "PHẦN II. TRẮC NGHIỆM ĐÚNG – SAI",
    "short": "PHẦN III. TRẢ LỜI NGẮN",
    "essay": "PHẦN IV. TỰ LUẬN",
}
_ROMAN_NUMERALS = ("I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII")


def _to_roman(num: int) -> str:
    if 1 <= num <= len(_ROMAN_NUMERALS):
        return _ROMAN_NUMERALS[num - 1]
    return str(max(1, num))


SHORT_TYPE_LABELS = {
    "mcq": "Trắc nghiệm",
    "multi": "Nhiều đáp án",
    "truefalse": "Đúng–Sai",
    "short": "Trả lời ngắn",
    "essay": "Tự luận",
}
_MULTI_TYPE_ALIASES = frozenset(
    {"multi", "multiple", "multi_select", "multiselect", "mcq_multi", "checkbox"}
)
_MULTI_SPLIT_RE = re.compile(r"[\s,;/+&]+|VÀ", re.IGNORECASE)
_MULTI_HINT_RE = re.compile(r"[,;/+&]|và", re.IGNORECASE)
_SINGLE_LETTER_RE = re.compile(r"^[A-Fa-f]$")
_EXTRA_STUDENT_REDACTED_FIELDS = frozenset({"answers", "correctAnswers", "multiAnswers"})


def _canonical_qtype(raw_type: Any) -> str:
    """Chuẩn hóa loại câu hỏi về 4 nhóm lõi ('mcq', 'truefalse', 'short', 'essay')."""
    s = str(raw_type or "").strip().lower()
    if s in _MULTI_TYPE_ALIASES:
        return "mcq"
    if s in ("fill_blank", "short_answer", "shortanswer"):
        return "short"
    if s in ("written", "tu_luan"):
        return "essay"
    norm = _norm_qtype(raw_type)
    if norm in ("mcq", "truefalse", "short", "essay"):
        return norm
    return "mcq"


_MATH_BLOCK_RE = re.compile(r"\$\$[\s\S]*?\$\$|\$[^$\n]+\$")
_LEADING_OPT_LABEL_RE = re.compile(r"^\s*[A-Fa-f]\s*[.)/]\s+")
_UNSAFE_CODE_RE = re.compile(r'[<>:"/\\|?*\x00-\x1f]')

_OPTION_COMPOSITE_PATTERNS: tuple[tuple[re.Pattern[str], str], ...] = (
    (
        re.compile(
            r"(?:cả|cả\s+hai|cả\s+ba|cả\s+bốn|hai|ba|bốn|một\s+trong\s+(?:hai|ba))\s+"
            r"(?:đáp\s+án|phương\s+án|lựa\s+chọn|ý|câu)",
            re.IGNORECASE,
        ),
        'Phương án gộp (VD: "Cả hai phương án…")',
    ),
    (
        re.compile(
            r"(?:(?:cả|đáp\s+án|phương\s+án|ý|chọn)\s+\(?[A-Fa-f]\)?\s*(?:và|&|,|hay|hoặc)\s*"
            r"\(?[A-Fa-f]\)?(?:\s*(?:và|&|,)\s*\(?[A-Fa-f]\)?)?|"
            r"(?:^|\s)\(?[A-F]\)?\s*(?:và|&|,|hay|hoặc)\s*\(?[A-F]\)?"
            r"(?:\s*(?:và|&|,)\s*\(?[A-F]\)?)?\s*(?:đều|cùng|là|đúng|sai|trên))",
            re.IGNORECASE,
        ),
        'Phương án tham chiếu chữ cái (VD: "Cả A và B…")',
    ),
    (
        re.compile(
            r"(?:tất\s+cả|mọi)\s+(?:các\s+)?(?:đáp\s+án|phương\s+án|lựa\s+chọn|ý|câu|nhận\s+định)?"
            r"\s*(?:trên|sau|dưới|(?:đều|là)?\s*(?:đúng|sai))"
            r"|(?:đáp\s+án|phương\s+án|ý\s+kiến)\s+khác\b",
            re.IGNORECASE,
        ),
        'Phương án "Tất cả đều đúng/sai" hoặc "Đáp án khác"',
    ),
    (
        re.compile(
            r"(?:không\s+có|không\s+phải)\s+(?:đáp\s+án|phương\s+án|lựa\s+chọn|ý|câu)"
            r"\s*(?:nào)?\s*(?:trên|dưới|đúng|phù\s+hợp)",
            re.IGNORECASE,
        ),
        'Phương án "Không có phương án nào đúng"',
    ),
    (
        re.compile(
            r"(?:phương\s+án|đáp\s+án|ý)\s+"
            r"(?:đầu|cuối|trên|dưới|thứ\s+(?:nhất|hai|ba|tư)|\(?[A-F]\b)",
            re.IGNORECASE,
        ),
        "Phương án phụ thuộc vị trí trên/dưới",
    ),
    (
        re.compile(
            r"\b(?:all\s+of\s+the\s+above|none\s+of\s+the\s+above|"
            r"both\s+[A-F]\s+and\s+[A-F]|both\s+above|all\s+above)\b",
            re.IGNORECASE,
        ),
        "Phương án gộp tiếng Anh (All/None/Both)",
    ),
)

_TF_STATEMENT_DEPENDENCY_PATTERNS: tuple[tuple[re.Pattern[str], str], ...] = (
    (
        re.compile(
            r"(?:từ|theo|dựa\s+vào|kết\s+quả|từ\s+kết\s+quả|như|ở)\s+"
            r"(?:ý|mệnh\s+đề|nhận\s+định|phát\s+biểu|câu)\s+\(?[a-f]\)?(?:\s|$|[.,;:])",
            re.IGNORECASE,
        ),
        'Mệnh đề phụ thuộc ý khác (VD: "từ ý a…")',
    ),
    (
        re.compile(
            r"(?:cả|tất\s+cả|mọi)\s+(?:các\s+)?(?:ý|mệnh\s+đề|nhận\s+định|phát\s+biểu)"
            r"\s*(?:trên|sau|dưới|đều\s+(?:đúng|sai)|[a-f]\s*(?:và|,)\s*[a-f])",
            re.IGNORECASE,
        ),
        'Mệnh đề gộp nhiều ý (VD: "Cả các ý trên…")',
    ),
    (
        re.compile(
            r"(?:ý|mệnh\s+đề|nhận\s+định|phát\s+biểu)\s+"
            r"(?:trên|dưới|đầu|cuối|liền\s+trước|vừa\s+nêu)",
            re.IGNORECASE,
        ),
        "Mệnh đề phụ thuộc vị trí trên/dưới",
    ),
)

_STEM_OPTION_POSITION_RE = re.compile(
    r"(?:phương\s+án|đáp\s+án)\s+(?:đầu\s+tiên|cuối\s+cùng|trên|dưới)|"
    r"(?:chọn|đáp\s+án)\s+\(?[A-F]\)?\s+(?:và|hoặc)\s+\(?[A-F]\)?",
    re.IGNORECASE,
)


def is_multi_select_question(question: Any) -> bool:
    if not isinstance(question, dict):
        return False
    raw_type = str(question.get("type") or "").strip().lower()
    if raw_type in _MULTI_TYPE_ALIASES:
        return True
    if _canonical_qtype(raw_type) != "mcq":
        return False
    if question.get("multiSelect") is True or question.get("allowMultiple") is True:
        return True
    for field in ("answers", "correctAnswers", "answer"):
        val = question.get(field)
        if isinstance(val, list) and len(val) > 0:
            return True
    ans = question.get("answer")
    return isinstance(ans, str) and bool(_MULTI_HINT_RE.search(ans.strip()))


def resolve_question_category(question: Any) -> str:
    if not isinstance(question, dict):
        return "mcq"
    base = _canonical_qtype(question.get("type"))
    if base == "mcq" and is_multi_select_question(question):
        return "multi"
    return base


def _parse_option_index_token(token: Any, max_len: int = len(OPTION_LABELS)) -> int | None:
    if type(token) is int:
        return token if 0 <= token < max_len else None
    s = str(token or "").strip().upper()
    if not s:
        return None
    if s.isdigit():
        idx = int(s)
        return idx if 0 <= idx < max_len else None
    if len(s) == 1 and s in OPTION_LABELS:
        idx = OPTION_LABELS.index(s)
        return idx if idx < max_len else None
    return None


def extract_mcq_correct_indices(question: dict[str, Any]) -> list[int]:
    if not isinstance(question, dict) or question.get("answerKnown") is False:
        return []
    if _canonical_qtype(question.get("type")) != "mcq":
        return []
    opts = question.get("options")
    max_len = (
        min(len(opts), len(OPTION_LABELS))
        if isinstance(opts, list) and opts
        else len(OPTION_LABELS)
    )
    raw_list = None
    for field in ("answers", "correctAnswers", "answer"):
        val = question.get(field)
        if isinstance(val, list) and val:
            raw_list = val
            break
    if raw_list is not None:
        out: set[int] = set()
        for item in raw_list:
            idx = _parse_option_index_token(item, max_len)
            if idx is not None:
                out.add(idx)
        return sorted(out)

    ans = question.get("answer")
    if isinstance(ans, str) and ans.strip():
        out_str: set[int] = set()
        for tok in _MULTI_SPLIT_RE.split(ans.strip().upper()):
            if not tok:
                continue
            idx = _parse_option_index_token(tok, max_len)
            if idx is not None:
                out_str.add(idx)
        if out_str:
            return sorted(out_str)

    try:
        single = saved_answer(question)
    except AIError:
        single = _parse_option_index_token(ans, max_len)
    if type(single) is int and 0 <= single < max_len:
        return [single]
    return []


def extract_truefalse_values(question: dict[str, Any]) -> list[bool | None]:
    if not isinstance(question, dict) or question.get("answerKnown") is False:
        return []
    if _canonical_qtype(question.get("type")) != "truefalse":
        return []
    tv = question.get("truthValues")
    raw = tv if isinstance(tv, list) and tv else question.get("answer")
    if not isinstance(raw, (list, tuple)) or not any(isinstance(v, bool) for v in raw):
        return []
    return [v if isinstance(v, bool) else None for v in raw]


def extract_short_answer_text(question: dict[str, Any]) -> str:
    if not isinstance(question, dict) or question.get("answerKnown") is False:
        return ""
    if _canonical_qtype(question.get("type")) != "short":
        return ""
    at = question.get("answerText")
    if isinstance(at, str) and at.strip():
        return at.strip()
    if isinstance(at, (int, float)) and not isinstance(at, bool):
        return str(at)
    ans = question.get("answer")
    if isinstance(ans, str) and ans.strip():
        return ans.strip()
    if isinstance(ans, (int, float)) and not isinstance(ans, bool):
        is_legacy_zero = type(ans) is int and ans == 0 and question.get("answerKnown") is not True
        if not is_legacy_zero:
            return str(ans)
    return ""


def extract_essay_points(question: dict[str, Any]) -> float | None:
    if not isinstance(question, dict):
        return None
    direct = question.get("points")
    if isinstance(direct, (int, float)) and not isinstance(direct, bool) and direct > 0:
        return round(float(direct), 2)
    rubric = question.get("rubric")
    if isinstance(rubric, list) and rubric:
        total = 0.0
        for step in rubric:
            if not isinstance(step, dict):
                continue
            p = step.get("points")
            if isinstance(p, (int, float)) and not isinstance(p, bool) and p > 0:
                total += float(p)
            else:
                q4 = step.get("pointsQ4")
                if isinstance(q4, (int, float)) and not isinstance(q4, bool) and q4 > 0:
                    total += float(q4) / 4.0
        if total > 0:
            return round(total, 2)
    return None


def _format_vi_number(val: float) -> str:
    rounded = round(float(val), 2)
    if rounded.is_integer():
        return str(int(rounded))
    return f"{rounded:g}".replace(".", ",")


def _format_essay_rubric_summary(question: dict[str, Any]) -> str:
    if _canonical_qtype(question.get("type")) != "essay":
        return ""
    rubric = question.get("rubric")
    rcount = len(rubric) if isinstance(rubric, list) else 0
    pts = extract_essay_points(question)
    if rcount and pts:
        return f"Hướng dẫn chấm ({rcount} ý · {_format_vi_number(pts)}đ)"
    if rcount:
        return f"Hướng dẫn chấm ({rcount} ý)"
    if pts:
        return f"Tự luận ({_format_vi_number(pts)}đ)"
    return ""


def describe_mapping_permutation(mapping: dict[str, Any]) -> str:
    cat = str(mapping.get("category") or mapping.get("type") or "mcq")
    if cat == "short":
        return "Không áp dụng (Trả lời ngắn)"
    if cat == "essay":
        return str(mapping.get("rubricSummary") or "Không áp dụng (Tự luận)")
    if mapping.get("optionsShuffled"):
        pairs = ", ".join(f"{o}→{n}" for o, n in (mapping.get("optionMapping") or {}).items())
        return f"Đảo ý: {pairs}" if cat == "truefalse" else pairs
    lock_reason = str(mapping.get("optionsLockReason") or "").strip()
    if lock_reason:
        return f"Giữ nguyên ({lock_reason})"
    return "Giữ nguyên a–d" if cat == "truefalse" else "Giữ nguyên"


def _strip_math_for_guard(text: str) -> str:
    return unicodedata.normalize("NFC", _MATH_BLOCK_RE.sub(" ", str(text or "")))


def _seeded_rng(seed_str: str) -> random.Random:
    digest = hashlib.sha256(seed_str.encode("utf-8")).digest()
    return random.Random(int.from_bytes(digest[:8], "big"))


def fisher_yates_shuffle(items: list[Any], rng: random.Random) -> list[Any]:
    """Thuật toán Fisher-Yates thuần túy, không làm đột biến danh sách đầu vào."""
    arr = list(items)
    for i in range(len(arr) - 1, 0, -1):
        j = rng.randint(0, i)
        arr[i], arr[j] = arr[j], arr[i]
    return arr


def validate_variant_codes(raw_codes: Any) -> list[str]:
    if not isinstance(raw_codes, list) or not raw_codes:
        raise AIError("invalid_variant", "Cần ít nhất 1 mã đề hợp lệ.", http_status=400)
    if len(raw_codes) > MAX_VARIANT_COUNT:
        raise AIError(
            "invalid_variant",
            f"Hỗ trợ tối đa {MAX_VARIANT_COUNT} mã đề mỗi lần chia.",
            http_status=400,
        )
    cleaned: list[str] = []
    seen: set[str] = set()
    for idx, raw in enumerate(raw_codes):
        code = str(raw or "").strip()
        if not code:
            raise AIError("invalid_variant", f"Mã đề thứ {idx + 1} đang để trống.", http_status=400)
        if len(code) > 20:
            raise AIError(
                "invalid_variant",
                f"Mã đề thứ {idx + 1} tối đa 20 ký tự.",
                http_status=400,
            )
        if _UNSAFE_CODE_RE.search(code):
            raise AIError(
                "invalid_variant",
                f'Mã đề "{code}" chứa ký tự không hợp lệ cho tên tệp.',
                http_status=400,
            )
        key = code.casefold()
        if key in seen:
            raise AIError("invalid_variant", "Các mã đề không được trùng nhau.", http_status=400)
        seen.add(key)
        cleaned.append(code)
    return cleaned


def detect_position_dependent_options(question: dict[str, Any]) -> tuple[bool, str]:
    """Phát hiện câu MCQ hoặc Đúng–Sai có phương án/mệnh đề phụ thuộc vị trí."""
    if not isinstance(question, dict):
        return False, ""
    qtype = _canonical_qtype(question.get("type"))
    if qtype not in ("mcq", "truefalse"):
        return False, ""
    options = question.get("options")
    if not isinstance(options, list):
        return False, ""
    raw_option_docs = question.get("optionDocs")
    option_docs: list[Any] = raw_option_docs if isinstance(raw_option_docs, list) else []
    patterns = (
        _TF_STATEMENT_DEPENDENCY_PATTERNS if qtype == "truefalse" else _OPTION_COMPOSITE_PATTERNS
    )

    for idx, opt in enumerate(options):
        raw_text = str(opt or "").strip()
        if not raw_text and idx < len(option_docs):
            raw_text = _extract_rich_doc_text(option_docs[idx]).strip()
        if not raw_text:
            continue
        body = _strip_math_for_guard(_LEADING_OPT_LABEL_RE.sub("", raw_text))
        for pattern, label in patterns:
            if pattern.search(body):
                preview = raw_text[:48] + ("…" if len(raw_text) > 48 else "")
                return True, f'{label}: "{preview}"'

    if qtype == "mcq":
        stem_plain = _strip_math_for_guard(
            str(question.get("stem") or "") or _extract_rich_doc_text(question.get("richDoc"))
        )
        if _STEM_OPTION_POSITION_RE.search(stem_plain):
            return True, "Thân câu có tham chiếu vị trí phương án"
    return False, ""


def _normalize_choice_group(raw: Any) -> str:
    s = unicodedata.normalize("NFC", str(raw or "")).strip()
    if not s:
        return ""
    if s.casefold() in {"phần chung", "phan chung", "chung"}:
        return ""
    return s


def partition_exam_sections(
    exam: dict[str, Any], group_mode: str = "by-part"
) -> list[dict[str, Any]]:
    raw_questions = exam.get("questions")
    questions: list[Any] = raw_questions if isinstance(raw_questions, list) else []
    buckets: list[dict[str, Any]] = []
    cur_key: tuple[Any, ...] | None = None
    cur_bucket: dict[str, Any] | None = None

    for idx, q in enumerate(questions):
        if not isinstance(q, dict):
            continue
        qtype = _canonical_qtype(q.get("type"))
        category = resolve_question_category(q)
        has_table = uses_table(q)
        sec_id = str(q.get("sectionId") or "").strip()
        choice_group = _normalize_choice_group(q.get("choiceGroup") or q.get("track"))
        raw_level = q.get("level")
        level_val = (
            raw_level if type(raw_level) is int and 0 <= raw_level < len(LEVEL_LABELS) else None
        )
        bkey = _block_identity(q)
        level_token = (
            ("passage-block" if bkey is not None else f"level:{level_val}")
            if group_mode == "by-level"
            else "part"
        )
        key: tuple[Any, ...] = (category, has_table, sec_id, choice_group.casefold(), level_token)
        if key != cur_key or cur_bucket is None:
            cur_key = key
            part_roman = _to_roman(len(buckets) + 1)
            base_name = PART_TYPE_TITLES.get(category, "CÂU HỎI")
            base_title = f"PHẦN {part_roman}. {base_name}"
            extras = [x for x in (choice_group, "Bảng dữ kiện" if has_table else "") if x]
            title = f"{base_title} — {' · '.join(extras)}" if extras else base_title
            eff_level = level_val if (group_mode == "by-level" and bkey is None) else None
            cur_bucket = {
                "title": title,
                "type": qtype,
                "category": category,
                "level": eff_level,
                "levelLabel": LEVEL_LABELS[eff_level] if eff_level is not None else "",
                "choiceGroup": choice_group,
                "indices": [],
                "units": [],
            }
            buckets.append(cur_bucket)
        cur_bucket["indices"].append(idx)

    for bucket in buckets:
        indices: list[int] = bucket["indices"]
        units: list[dict[str, Any]] = []
        i = 0
        while i < len(indices):
            pos = indices[i]
            bkey = _block_identity(questions[pos])
            if bkey is None:
                units.append({"indices": [pos], "block_key": None})
                i += 1
                continue
            group_idx = [pos]
            j = i + 1
            while j < len(indices) and _block_identity(questions[indices[j]]) == bkey:
                group_idx.append(indices[j])
                j += 1
            units.append({"indices": group_idx, "block_key": bkey})
            i = j
        bucket["units"] = units

    return buckets


def format_question_answer(question: dict[str, Any]) -> str:
    if not isinstance(question, dict):
        return "—"
    qtype = _canonical_qtype(question.get("type"))
    if qtype == "essay":
        pts = extract_essay_points(question)
        return f"Tự luận ({_format_vi_number(pts)}đ)" if pts else "Tự luận"
    if question.get("answerKnown") is False:
        return "—"
    if qtype == "mcq":
        indices = extract_mcq_correct_indices(question)
        return ", ".join(OPTION_LABELS[i] for i in indices) if indices else "—"
    if qtype == "truefalse":
        tv = extract_truefalse_values(question)
        if not tv:
            return "—"
        return " ".join(
            f"{STATEMENT_LABELS[i] if i < len(STATEMENT_LABELS) else chr(97 + i)})"
            f"{'Đ' if v is True else 'S' if v is False else '?'}"
            for i, v in enumerate(tv)
        )
    if qtype == "short":
        return extract_short_answer_text(question) or "—"
    return saved_answer_label(question) or "—"


def shuffle_question_options(
    question: dict[str, Any],
    rng: random.Random,
    *,
    auto_lock_positional: bool = True,
    manual_locked: bool = False,
    shuffle_mcq_options: bool = True,
    shuffle_truefalse_statements: bool = True,
) -> dict[str, Any]:
    q_copy = copy.deepcopy(question)
    orig_ans = format_question_answer(question)
    qtype = _canonical_qtype(q_copy.get("type"))
    options = q_copy.get("options")
    option_docs = q_copy.get("optionDocs") if isinstance(q_copy.get("optionDocs"), list) else None

    if qtype not in ("mcq", "truefalse"):
        return {
            "question": q_copy,
            "optionsShuffled": False,
            "optionMapping": {},
            "originalAnswer": orig_ans,
            "variantAnswer": orig_ans,
            "optionsLockReason": "",
        }

    if qtype == "mcq" and not shuffle_mcq_options:
        return {
            "question": q_copy,
            "optionsShuffled": False,
            "optionMapping": {},
            "originalAnswer": orig_ans,
            "variantAnswer": orig_ans,
            "optionsLockReason": (
                "Cố định phương án theo lựa chọn giáo viên"
                if (manual_locked or q_copy.get("lockOptions") is True)
                else ""
            ),
        }

    if qtype == "truefalse" and not shuffle_truefalse_statements:
        return {
            "question": q_copy,
            "optionsShuffled": False,
            "optionMapping": {},
            "originalAnswer": orig_ans,
            "variantAnswer": orig_ans,
            "optionsLockReason": (
                "Cố định thứ tự ý a–d theo lựa chọn giáo viên"
                if (manual_locked or q_copy.get("lockOptions") is True)
                else ""
            ),
        }

    labels = STATEMENT_LABELS if qtype == "truefalse" else OPTION_LABELS
    if not isinstance(options, list) or not 2 <= len(options) <= len(labels):
        return {
            "question": q_copy,
            "optionsShuffled": False,
            "optionMapping": {},
            "originalAnswer": orig_ans,
            "variantAnswer": orig_ans,
            "optionsLockReason": "",
        }

    if manual_locked or q_copy.get("lockOptions") is True:
        return {
            "question": q_copy,
            "optionsShuffled": False,
            "optionMapping": {},
            "originalAnswer": orig_ans,
            "variantAnswer": orig_ans,
            "optionsLockReason": (
                "Cố định thứ tự ý a–d theo lựa chọn giáo viên"
                if qtype == "truefalse"
                else "Cố định phương án theo lựa chọn giáo viên"
            ),
        }

    if auto_lock_positional:
        is_locked, reason = detect_position_dependent_options(q_copy)
        if is_locked:
            return {
                "question": q_copy,
                "optionsShuffled": False,
                "optionMapping": {},
                "originalAnswer": orig_ans,
                "variantAnswer": orig_ans,
                "optionsLockReason": reason,
            }

    size = len(options)
    order = fisher_yates_shuffle(list(range(size)), rng)
    q_copy["options"] = [options[old_i] for old_i in order]
    if option_docs is not None:
        q_copy["optionDocs"] = [
            option_docs[old_i] if old_i < len(option_docs) else None for old_i in order
        ]

    if qtype == "truefalse":
        orig_tv = question.get("truthValues")
        if isinstance(orig_tv, list) and orig_tv:
            q_copy["truthValues"] = [
                orig_tv[old_i] if old_i < len(orig_tv) else None for old_i in order
            ]
        orig_ans_val = question.get("answer")
        if isinstance(orig_ans_val, list) and orig_ans_val:
            q_copy["answer"] = [
                orig_ans_val[old_i] if old_i < len(orig_ans_val) else None for old_i in order
            ]
        elif (
            isinstance(orig_ans_val, str)
            and orig_ans_val.strip()
            and isinstance(q_copy.get("truthValues"), list)
        ):
            q_copy["answer"] = "".join(
                "Đ" if v is True else ("S" if v is False else "?") for v in q_copy["truthValues"]
            )
    else:
        orig_correct = extract_mcq_correct_indices(question)
        if q_copy.get("answerKnown") is not False and orig_correct:
            mapped = sorted(order.index(old_i) for old_i in orig_correct if old_i in order)
            is_multi = is_multi_select_question(question) or len(mapped) > 1
            if is_multi:
                for field in ("answers", "correctAnswers"):
                    orig_val = question.get(field)
                    if isinstance(orig_val, list):
                        uses_letters = any(
                            isinstance(x, str) and bool(_SINGLE_LETTER_RE.match(x.strip()))
                            for x in orig_val
                        )
                        q_copy[field] = (
                            [OPTION_LABELS[i] for i in mapped] if uses_letters else list(mapped)
                        )
                orig_a = question.get("answer")
                if isinstance(orig_a, list):
                    uses_letters = any(
                        isinstance(x, str) and bool(_SINGLE_LETTER_RE.match(x.strip()))
                        for x in orig_a
                    )
                    q_copy["answer"] = (
                        [OPTION_LABELS[i] for i in mapped] if uses_letters else list(mapped)
                    )
                elif isinstance(orig_a, str) and _MULTI_HINT_RE.search(orig_a):
                    q_copy["answer"] = ", ".join(OPTION_LABELS[i] for i in mapped)
                elif type(orig_a) is int or isinstance(orig_a, str):
                    q_copy["answer"] = mapped[0]
            else:
                q_copy["answer"] = mapped[0]

    remap_variant_comparison(q_copy, order, labels)
    option_mapping = {labels[old_i]: labels[new_i] for new_i, old_i in enumerate(order)}
    return {
        "question": q_copy,
        "optionsShuffled": any(old_i != new_i for new_i, old_i in enumerate(order)),
        "optionMapping": option_mapping,
        "originalAnswer": orig_ans,
        "variantAnswer": format_question_answer(q_copy),
        "optionsLockReason": "",
    }


def _shuffle_section_units(
    questions: list[dict[str, Any]],
    units: list[dict[str, Any]],
    locked_ids: set[str],
    rng: random.Random,
) -> list[int]:
    unit_locked = [
        any(
            questions[idx].get("lockPosition") is True
            or str(questions[idx].get("id") or "") in locked_ids
            for idx in u["indices"]
        )
        for u in units
    ]
    if not any(unit_locked):
        return [idx for u in fisher_yates_shuffle(units, rng) for idx in u["indices"]]

    unlocked_items = [(i, u) for i, u in enumerate(units) if not unit_locked[i]]
    unlocked_sizes = {len(u["indices"]) for _, u in unlocked_items}
    if len(unlocked_items) >= 2 and len(unlocked_sizes) == 1:
        shuffled_u = fisher_yates_shuffle([u for _, u in unlocked_items], rng)
        placed = list(units)
        for (slot_i, _), next_u in zip(unlocked_items, shuffled_u, strict=True):
            placed[slot_i] = next_u
        return [idx for u in placed for idx in u["indices"]]

    result: list[int] = []
    run: list[dict[str, Any]] = []
    for u, is_locked in zip(units, unit_locked, strict=True):
        if is_locked:
            if run:
                result.extend(
                    idx for item in fisher_yates_shuffle(run, rng) for idx in item["indices"]
                )
                run = []
            result.extend(u["indices"])
        else:
            run.append(u)
    if run:
        result.extend(idx for item in fisher_yates_shuffle(run, rng) for idx in item["indices"])
    return result


def _compute_display_numbers(
    questions: list[Any], layout: dict[str, Any] | None
) -> tuple[list[int], list[str], bool]:
    per_part = isinstance(layout, dict) and layout.get("partNumbering") == "per_part"
    if not per_part:
        nums = [i + 1 for i in range(len(questions))]
        labels = []
        for i, q in enumerate(questions):
            is_essay = isinstance(q, dict) and _canonical_qtype(q.get("type")) == "essay"
            labels.append(f"{'Bài' if is_essay else 'Câu'} {i + 1}")
        return nums, labels, False

    roman = ("I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X")
    nums: list[int] = []
    labels: list[str] = []
    part_idx = -1
    prev_key: tuple[str, str] | None = None
    in_part = 0
    for q in questions:
        q_dict = q if isinstance(q, dict) else {}
        qtype = _canonical_qtype(q_dict.get("type"))
        cat = resolve_question_category(q_dict)
        grp = str(q_dict.get("choiceGroup") or "").strip().casefold()
        key = (grp, cat)
        if key != prev_key:
            part_idx += 1
            prev_key = key
            in_part = 0
        in_part += 1
        nums.append(in_part)
        part_tag = roman[part_idx] if part_idx < len(roman) else str(part_idx + 1)
        prefix = "Bài" if qtype == "essay" else "Câu"
        labels.append(f"P.{part_tag} · {prefix} {in_part}")
    return nums, labels, True


def _update_moved_passage_ranges(
    reordered: list[dict[str, Any]],
    raw_passages: Any,
    layout: dict[str, Any] | None = None,
) -> Any:
    display_nums, _, _ = _compute_display_numbers(reordered, layout)
    block_map: dict[Any, list[int]] = {}
    for idx, q in enumerate(reordered):
        key = _block_identity(q)
        if key is not None:
            block_map.setdefault(key, []).append(idx)

    for indices in block_map.values():
        if not indices:
            continue
        start_num = display_nums[indices[0]]
        end_num = display_nums[indices[-1]]
        for q_idx in indices:
            q_item = reordered[q_idx]
            for field in (
                "passageTitle",
                "passageText",
                "passageLead",
                "lead",
                "groupLead",
                "groupTitle",
            ):
                val = q_item.get(field)
                if isinstance(val, str) and val.strip():
                    q_item[field] = _update_range_in_text(val, start_num, end_num)
            rich_doc = q_item.get("passageRichDoc")
            if isinstance(rich_doc, dict):
                q_item["passageRichDoc"] = _update_range_in_rich_doc(rich_doc, start_num, end_num)

    if not raw_passages:
        return raw_passages

    def _span(candidates: list[str]) -> tuple[int, int] | None:
        matched = [
            i
            for i, q in enumerate(reordered)
            if q.get("passageId") is not None and str(q.get("passageId")).strip() in candidates
        ]
        return (display_nums[matched[0]], display_nums[matched[-1]]) if matched else None

    fields = (
        "title",
        "text",
        "lead",
        "description",
        "passageTitle",
        "passageText",
        "passageLead",
        "groupTitle",
        "groupLead",
    )
    if isinstance(raw_passages, list):
        out_list = []
        for p in raw_passages:
            if not isinstance(p, dict):
                out_list.append(p)
                continue
            p_copy = copy.deepcopy(p)
            pid = str(p_copy.get("id") or p_copy.get("passageId") or "").strip()
            span = _span([pid]) if pid else None
            if span:
                for k in fields:
                    if isinstance(p_copy.get(k), str):
                        p_copy[k] = _update_range_in_text(p_copy[k], span[0], span[1])
                for rk in ("richDoc", "passageRichDoc"):
                    if isinstance(p_copy.get(rk), dict):
                        p_copy[rk] = _update_range_in_rich_doc(p_copy[rk], span[0], span[1])
            out_list.append(p_copy)
        return out_list
    if isinstance(raw_passages, dict):
        out_dict: dict[Any, Any] = {}
        for k, p in raw_passages.items():
            key_str = str(k).strip()
            if isinstance(p, dict):
                p_copy = copy.deepcopy(p)
                pid = str(p_copy.get("id") or p_copy.get("passageId") or "").strip()
                cands = [c for c in (key_str, pid) if c]
                span = _span(cands) if cands else None
                if span:
                    for f in fields:
                        if isinstance(p_copy.get(f), str):
                            p_copy[f] = _update_range_in_text(p_copy[f], span[0], span[1])
                    for rk in ("richDoc", "passageRichDoc"):
                        if isinstance(p_copy.get(rk), dict):
                            p_copy[rk] = _update_range_in_rich_doc(p_copy[rk], span[0], span[1])
                out_dict[k] = p_copy
            elif isinstance(p, str):
                span = _span([key_str]) if key_str else None
                out_dict[k] = _update_range_in_text(p, span[0], span[1]) if span else p
            else:
                out_dict[k] = p
        return out_dict
    return raw_passages


def build_answer_key_matrix(
    original_exam: dict[str, Any], variants: list[dict[str, Any]]
) -> dict[str, Any]:
    raw_src = original_exam.get("questions")
    src_questions: list[Any] = raw_src if isinstance(raw_src, list) else []
    layout = original_exam.get("layout") if isinstance(original_exam.get("layout"), dict) else None
    src_disp_nums, src_disp_labels, per_part = _compute_display_numbers(src_questions, layout)
    codes = [str(v.get("code") or f"{101 + idx}") for idx, v in enumerate(variants)]
    rows = []
    for i in range(len(src_questions)):
        cells = []
        for v_idx, v in enumerate(variants):
            raw_mappings = v.get("questionMappings")
            mappings: list[Any] = raw_mappings if isinstance(raw_mappings, list) else []
            m = mappings[i] if i < len(mappings) and isinstance(mappings[i], dict) else None
            if m is None:
                v_exam_obj = v.get("exam")
                raw_v_qs = v_exam_obj.get("questions") if isinstance(v_exam_obj, dict) else None
                v_qs: list[Any] = raw_v_qs if isinstance(raw_v_qs, list) else []
                q_obj = v_qs[i] if i < len(v_qs) and isinstance(v_qs[i], dict) else {}
                cells.append(
                    {
                        "code": codes[v_idx],
                        "answer": format_question_answer(q_obj),
                        "originalNumber": i + 1,
                        "originalDisplayLabel": src_disp_labels[i],
                        "originalAnswer": format_question_answer(src_questions[i]),
                        "type": _canonical_qtype(q_obj.get("type")),
                        "optionsShuffled": False,
                        "optionMapping": {},
                        "lockedPosition": bool(q_obj.get("lockPosition") is True),
                    }
                )
            else:
                orig_num = int(m.get("originalNumber") or (i + 1))
                orig_idx = orig_num - 1
                orig_disp = (
                    src_disp_labels[orig_idx]
                    if 0 <= orig_idx < len(src_disp_labels)
                    else str(orig_num)
                )
                cells.append(
                    {
                        "code": codes[v_idx],
                        "answer": str(m.get("variantAnswer") or "—"),
                        "originalNumber": orig_num,
                        "originalDisplayLabel": orig_disp,
                        "originalAnswer": str(m.get("originalAnswer") or "—"),
                        "type": _canonical_qtype(m.get("type")),
                        "optionsShuffled": bool(m.get("optionsShuffled")),
                        "optionMapping": dict(m.get("optionMapping") or {}),
                        "lockedPosition": bool(m.get("lockedPosition")),
                    }
                )
        rows.append(
            {
                "questionNumber": i + 1,
                "displayNumber": src_disp_nums[i],
                "displayLabel": src_disp_labels[i],
                "perPart": per_part,
                "type": cells[0]["type"]
                if cells
                else _canonical_qtype(src_questions[i].get("type")),
                "cells": cells,
            }
        )
    return {
        "codes": codes,
        "questionCount": len(src_questions),
        "perPart": per_part,
        "rows": rows,
    }


def shuffle_exam_variants(exam: Any, config: Any = None) -> dict[str, Any]:
    """Tạo bộ mã đề trộn bằng Fisher-Yates (không đột biến đề gốc)."""
    if not isinstance(exam, dict) or not isinstance(exam.get("questions"), list):
        raise AIError("invalid_exam", "Đề thi cần danh sách câu hỏi hợp lệ.", http_status=400)
    if not exam["questions"]:
        raise AIError("invalid_exam", "Đề thi chưa có câu hỏi nào để trộn.", http_status=400)

    cfg = config if isinstance(config, dict) else {}
    raw_codes = cfg.get("codes")
    if isinstance(raw_codes, list) and raw_codes:
        codes = validate_variant_codes(raw_codes)
    else:
        count = max(1, min(MAX_VARIANT_COUNT, int(cfg.get("count") or 4)))
        style = str(cfg.get("codeStyle") or "101")
        if style == "001":
            pad = max(3, len(str(count)))
            codes = [str(i + 1).zfill(pad) for i in range(count)]
        elif style == "201":
            codes = [str(201 + i) for i in range(count)]
        else:
            codes = [str(101 + i) for i in range(count)]

    shuffle_questions = cfg.get("shuffleQuestions", True) is not False
    group_mode = "by-level" if cfg.get("groupMode") == "by-level" else "by-part"
    shuffle_options = cfg.get("shuffleOptions", True) is not False
    shuffle_tf_statements = (
        bool(cfg["shuffleTrueFalseStatements"])
        if "shuffleTrueFalseStatements" in cfg and cfg["shuffleTrueFalseStatements"] is not None
        else shuffle_options
    )
    auto_lock_pos_opts = cfg.get("autoLockPositionalOptions", True) is not False
    locked_q_ids = {str(x) for x in (cfg.get("lockedQuestionIds") or []) if x}
    locked_opt_ids = {str(x) for x in (cfg.get("lockedOptionIds") or []) if x}
    seed = str(cfg.get("seed") if cfg.get("seed") not in (None, "") else "mach-default-seed")

    original = copy.deepcopy(exam)
    src_questions: list[dict[str, Any]] = original["questions"]
    sections = partition_exam_sections(original, group_mode)

    base_title = re.sub(
        r"\s*·\s*Mã đề\s+\S+$", "", str(original.get("title") or "Đề thi"), flags=re.IGNORECASE
    ).strip()

    seen_signatures: set[str] = set()
    variants: list[dict[str, Any]] = []

    for v_idx, code in enumerate(codes):
        chosen: dict[str, Any] | None = None
        for attempt in range(16):
            rng = _seeded_rng(f"{seed}::{v_idx}::{code}::{attempt}")
            reordered_indices: list[int] = list(range(len(src_questions)))
            for section in sections:
                ordered = (
                    _shuffle_section_units(src_questions, section["units"], locked_q_ids, rng)
                    if shuffle_questions
                    else list(section["indices"])
                )
                for dest_pos, src_pos in zip(section["indices"], ordered, strict=True):
                    reordered_indices[dest_pos] = src_pos

            next_questions: list[dict[str, Any]] = []
            mappings: list[dict[str, Any]] = []
            for new_pos, orig_idx in enumerate(reordered_indices):
                orig_q = src_questions[orig_idx]
                qid = str(orig_q.get("id") or "")
                qtype = _canonical_qtype(orig_q.get("type"))
                category = resolve_question_category(orig_q)
                is_pos_locked = orig_q.get("lockPosition") is True or qid in locked_q_ids
                is_opt_locked = orig_q.get("lockOptions") is True or qid in locked_opt_ids
                opt_res = shuffle_question_options(
                    orig_q,
                    rng,
                    auto_lock_positional=auto_lock_pos_opts,
                    manual_locked=is_opt_locked,
                    shuffle_mcq_options=shuffle_options,
                    shuffle_truefalse_statements=shuffle_tf_statements,
                )
                next_q: dict[str, Any] = opt_res["question"]
                next_q["pageBreak"] = bool(src_questions[new_pos].get("pageBreak"))
                next_questions.append(next_q)
                mappings.append(
                    {
                        "questionNumber": new_pos + 1,
                        "originalNumber": orig_idx + 1,
                        "questionId": qid,
                        "type": qtype,
                        "category": category,
                        "lockedPosition": is_pos_locked,
                        "optionsShuffled": opt_res["optionsShuffled"],
                        "optionsLockReason": opt_res["optionsLockReason"],
                        "optionMapping": opt_res["optionMapping"],
                        "originalAnswer": opt_res["originalAnswer"],
                        "variantAnswer": opt_res["variantAnswer"],
                        "rubricSummary": _format_essay_rubric_summary(orig_q),
                    }
                )

            v_exam = copy.deepcopy(original)
            v_exam["questions"] = next_questions
            updated_passages = _update_moved_passage_ranges(
                next_questions,
                v_exam.get("passages"),
                v_exam.get("layout") if isinstance(v_exam.get("layout"), dict) else None,
            )
            if "passages" in v_exam:
                v_exam["passages"] = updated_passages
            v_exam["variantCode"] = code
            v_exam["examCode"] = code
            v_exam["title"] = f"{base_title} · Mã đề {code}"
            signature = "|".join(
                f"{m['originalNumber']}:"
                f"{''.join(f'{k}{v}' for k, v in sorted(m['optionMapping'].items()))}"
                for m in mappings
            )
            chosen = {
                "index": v_idx,
                "code": code,
                "exam": v_exam,
                "questionMappings": mappings,
                "_signature": signature,
            }
            if signature not in seen_signatures:
                seen_signatures.add(signature)
                break
        assert chosen is not None
        chosen.pop("_signature", None)
        variants.append(chosen)

    matrix = build_answer_key_matrix(original, variants)
    type_counts: dict[str, int] = {"mcq": 0, "multi": 0, "truefalse": 0, "short": 0, "essay": 0}
    for q in src_questions:
        cat = resolve_question_category(q)
        type_counts[cat] = type_counts.get(cat, 0) + 1
    unconfirmed_count = sum(
        1
        for q in src_questions
        if _canonical_qtype(q.get("type")) != "essay" and format_question_answer(q) == "—"
    )
    unique_count = len(seen_signatures)
    return {
        "seed": seed,
        "config": {
            "codes": codes,
            "shuffleQuestions": shuffle_questions,
            "groupMode": group_mode,
            "shuffleOptions": shuffle_options,
            "shuffleTrueFalseStatements": shuffle_tf_statements,
            "autoLockPositionalOptions": auto_lock_pos_opts,
            "lockedQuestionIds": sorted(locked_q_ids),
            "lockedOptionIds": sorted(locked_opt_ids),
        },
        "sections": [
            {
                "title": s["title"],
                "type": s["type"],
                "category": s["category"],
                "level": s["level"],
                "levelLabel": s["levelLabel"],
                "choiceGroup": s["choiceGroup"],
                "count": len(s["indices"]),
                "unitCount": len(s["units"]),
            }
            for s in sections
        ],
        "variants": variants,
        "answerKeyMatrix": matrix,
        "stats": {
            "variantCount": len(variants),
            "uniqueVariantCount": unique_count,
            "duplicateVariantCount": max(0, len(variants) - unique_count),
            "questionCount": len(src_questions),
            "sectionCount": len(sections),
            "unconfirmedAnswerCount": unconfirmed_count,
            "typeCounts": type_counts,
        },
    }


def _safe_csv_cell(value: Any) -> str:
    s = str(value if value is not None else "")
    if s and s[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + s
    return s


def build_answer_key_csv(matrix: dict[str, Any]) -> str:
    buf = io.StringIO()
    writer = csv.writer(buf)
    codes = matrix.get("codes") or []
    writer.writerow(["Câu", *[f"Mã {c}" for c in codes]])
    use_display = bool(matrix.get("perPart"))
    for row in matrix.get("rows") or []:
        row_lbl = (
            str(row.get("displayLabel") or row.get("questionNumber", ""))
            if use_display
            else str(row.get("questionNumber", ""))
        )
        writer.writerow(
            [
                row_lbl,
                *[_safe_csv_cell(cell.get("answer", "")) for cell in (row.get("cells") or [])],
            ]
        )
    return "\ufeff" + buf.getvalue()


def build_answer_key_html(
    exam: dict[str, Any],
    variants: list[dict[str, Any]],
    matrix: dict[str, Any],
    *,
    draft_warnings: list[dict[str, Any]] | None = None,
) -> str:
    title = html.escape(str(exam.get("title") or "Đề thi"))
    subject = html.escape(str(exam.get("subject") or ""))
    grade = html.escape(str(exam.get("grade") or ""))
    codes = matrix.get("codes") or []
    headings = "".join(f"<th scope='col'>Mã {html.escape(str(c))}</th>" for c in codes)
    use_per_part = bool(matrix.get("perPart"))

    rows_html = []
    for row in matrix.get("rows") or []:
        q_num = row.get("questionNumber")
        q_prefix = "Bài" if row.get("type") == "essay" else "Câu"
        row_head = (
            html.escape(str(row.get("displayLabel") or f"{q_prefix} {q_num}"))
            if use_per_part
            else f"{q_prefix} {q_num}"
        )
        cells_html = []
        for cell in row.get("cells") or []:
            ans = html.escape(str(cell.get("answer") or "—"))
            orig_lbl = (
                html.escape(str(cell.get("originalDisplayLabel") or cell.get("originalNumber")))
                if use_per_part
                else str(cell.get("originalNumber"))
            )
            cell_body = f"<strong>{ans}</strong> <small>(gốc: {orig_lbl})</small>"
            if cell.get("optionsShuffled") and isinstance(cell.get("optionMapping"), dict):
                pairs = ", ".join(f"{o}→{n}" for o, n in cell["optionMapping"].items())
                cell_body += f"<br><small class='map'>{html.escape(pairs)}</small>"
            cells_html.append(f"<td>{cell_body}</td>")
        rows_html.append(f"<tr><th scope='row'>{row_head}</th>{''.join(cells_html)}</tr>")

    raw_orig_qs = exam.get("questions")
    orig_questions: list[Any] = raw_orig_qs if isinstance(raw_orig_qs, list) else []
    exam_layout = exam.get("layout") if isinstance(exam.get("layout"), dict) else None
    _, orig_disp_labels, _ = _compute_display_numbers(orig_questions, exam_layout)
    per_code_sections = []
    for v in variants:
        code = html.escape(str(v.get("code") or ""))
        mappings = v.get("questionMappings") or []
        v_exam_obj = v.get("exam")
        v_exam_qs = v_exam_obj.get("questions") if isinstance(v_exam_obj, dict) else []
        _, v_disp_labels, _ = _compute_display_numbers(
            v_exam_qs if isinstance(v_exam_qs, list) else [], exam_layout
        )
        detail_rows = []
        for m_idx, m in enumerate(mappings):
            pairs = describe_mapping_permutation(m)
            cat_key = str(m.get("category") or m.get("type") or "mcq")
            type_lbl = html.escape(SHORT_TYPE_LABELS.get(cat_key, cat_key))
            orig_ans_html = html.escape(str(m.get("originalAnswer") or "—"))
            m_prefix = "Bài" if m.get("type") == "essay" else "Câu"
            m_label = (
                html.escape(v_disp_labels[m_idx])
                if use_per_part and m_idx < len(v_disp_labels)
                else f"{m_prefix} {m.get('questionNumber')}"
            )
            orig_num = m.get("originalNumber")
            orig_idx = (orig_num - 1) if isinstance(orig_num, int) and orig_num >= 1 else -1
            orig_type = (
                _canonical_qtype(orig_questions[orig_idx].get("type"))
                if 0 <= orig_idx < len(orig_questions)
                and isinstance(orig_questions[orig_idx], dict)
                else m.get("type")
            )
            orig_prefix = "Bài" if orig_type == "essay" else "Câu"
            orig_col = (
                html.escape(orig_disp_labels[orig_idx])
                if use_per_part and 0 <= orig_idx < len(orig_disp_labels)
                else f"{orig_prefix} {orig_num}"
            )
            detail_rows.append(
                f"<tr><td>{m_label}</td>"
                f"<td><strong>{html.escape(str(m.get('variantAnswer') or '—'))}</strong></td>"
                f"<td>{orig_col} ({orig_ans_html})</td>"
                f"<td>{type_lbl}</td>"
                f"<td style='text-align:left'>{html.escape(pairs)}</td></tr>"
            )
        per_code_sections.append(
            f"<section class='code-section'><h2>Đáp án chi tiết — Mã đề {code}</h2>"
            "<table><thead><tr><th>Câu</th><th>Đáp án</th><th>Câu gốc</th>"
            "<th>Dạng câu</th><th style='text-align:left'>Hoán vị / Ghi chú</th></tr></thead>"
            f"<tbody>{''.join(detail_rows)}</tbody></table></section>"
        )

    draft_banner = ""
    if draft_warnings:
        items = "".join(
            f"<li>{html.escape(str(w.get('message') or ''))}</li>" for w in draft_warnings
        )
        draft_banner = (
            "<div class='draft-banner'><strong>BẢN NHÁP — CẦN RÀ SOÁT TRƯỚC KHI PHÁT</strong>"
            f"<ul>{items}</ul></div>"
        )

    sub_parts = [title]
    if subject:
        sub_parts.append(f"Môn {subject}")
    if grade:
        sub_parts.append(f"Lớp {grade}")
    sub_line = " · ".join(sub_parts)
    is_landscape = len(codes) >= 6

    return (
        "<!doctype html><html lang='vi'><head><meta charset='utf-8'>"
        f"<title>Bảng đáp án tổng hợp · {title}</title>"
        f"<style>@page{{size:{'A4 landscape' if is_landscape else 'A4'};"
        f"margin:{'12mm' if is_landscape else '16mm'}}}"
        "body{font-family:'Times New Roman',Times,serif;"
        f"font-size:{'11pt' if is_landscape else '12.5pt'};"
        "color:#111;line-height:1.4}"
        "h1{text-align:center;font-size:15.5pt;margin:0 0 4px;text-transform:uppercase}"
        ".sub{text-align:center;color:#333;margin:0 0 14px}"
        "h2{font-size:13pt;margin:16px 0 6px}"
        f"table{{width:100%;border-collapse:collapse;margin-bottom:14px;"
        f"font-size:{'9.5pt' if is_landscape else '11pt'}}}"
        f"th,td{{border:1px solid #444;padding:{'4px 5px' if is_landscape else '5px 7px'};"
        "text-align:center;vertical-align:middle}"
        "th{background:#edf3fa}"
        "small{color:#555;font-size:8.5pt}.map{display:inline-block;margin-top:2px}"
        ".draft-banner{border:1px solid #b45309;background:#fffbeb;padding:8px 12px;margin:10px 0}"
        ".code-section{page-break-inside:avoid}</style></head><body>"
        "<h1>BẢNG ĐÁP ÁN TỔNG HỢP CÁC MÃ ĐỀ</h1>"
        f"<p class='sub'>{sub_line}</p>"
        f"{draft_banner}"
        "<h2>1. Bảng đối chiếu đáp án tất cả mã đề</h2>"
        f"<table><thead><tr><th scope='col'>Câu</th>{headings}</tr></thead>"
        f"<tbody>{''.join(rows_html)}</tbody></table>"
        f"{''.join(per_code_sections)}</body></html>"
    )


def _shade_docx_cell(cell: Any, fill_hex: str) -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), fill_hex)
    tc_pr.append(shd)


def _set_cell_font_pt(cell: Any, pt: float, *, bold: bool = False) -> None:
    for p in cell.paragraphs:
        for run in p.runs:
            run.font.size = Pt(pt)
            if bold:
                run.bold = True


def build_answer_key_docx_bytes(
    exam: dict[str, Any], variants: list[dict[str, Any]], matrix: dict[str, Any]
) -> bytes:
    doc = Document()
    codes = matrix.get("codes") or []
    rows = matrix.get("rows") or []
    is_landscape = len(codes) >= 6
    table_pt = 9.0 if len(codes) >= 10 else (10.0 if is_landscape else 11.0)

    for section in doc.sections:
        if is_landscape:
            section.orientation = WD_ORIENT.LANDSCAPE
            w, h = section.page_width, section.page_height
            if w and h and w < h:
                section.page_width, section.page_height = h, w
            margin_cm = 1.2
        else:
            margin_cm = 1.8
        section.top_margin = Cm(margin_cm)
        section.bottom_margin = Cm(margin_cm)
        section.left_margin = Cm(margin_cm)
        section.right_margin = Cm(margin_cm)

    style = doc.styles["Normal"]
    if style and hasattr(style, "font"):
        style.font.name = "Times New Roman"
        style.font.size = Pt(11.5 if is_landscape else 12)

    title_p = doc.add_paragraph()
    title_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    title_run = title_p.add_run("BẢNG ĐÁP ÁN TỔNG HỢP CÁC MÃ ĐỀ")
    title_run.bold = True
    title_run.font.size = Pt(15)

    meta_parts = [str(exam.get("title") or "Đề thi")]
    if exam.get("subject"):
        meta_parts.append(f"Môn {exam['subject']}")
    if exam.get("grade"):
        meta_parts.append(f"Lớp {exam['grade']}")
    sub_p = doc.add_paragraph(" · ".join(meta_parts))
    sub_p.alignment = WD_ALIGN_PARAGRAPH.CENTER

    h1 = doc.add_paragraph()
    h1_run = h1.add_run("1. Bảng đối chiếu nhanh giữa các mã đề")
    h1_run.bold = True
    h1_run.font.size = Pt(13)

    table = doc.add_table(rows=1 + len(rows), cols=1 + len(codes))
    table.style = "Table Grid"
    table.alignment = WD_TABLE_ALIGNMENT.CENTER

    hdr_cells = table.rows[0].cells
    hdr_cells[0].text = "Câu"
    _shade_docx_cell(hdr_cells[0], "E8F2FC")
    for c_idx, code in enumerate(codes, 1):
        hdr_cells[c_idx].text = f"Mã {code}"
        _shade_docx_cell(hdr_cells[c_idx], "E8F2FC")
    for cell in hdr_cells:
        for p in cell.paragraphs:
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        _set_cell_font_pt(cell, table_pt, bold=True)

    use_per_part = bool(matrix.get("perPart"))
    for r_idx, row in enumerate(rows, 1):
        r_cells = table.rows[r_idx].cells
        r_prefix = "Bài" if row.get("type") == "essay" else "Câu"
        r_cells[0].text = (
            str(row.get("displayLabel") or f"{r_prefix} {row.get('questionNumber', r_idx)}")
            if use_per_part
            else f"{r_prefix} {row.get('questionNumber', r_idx)}"
        )
        r_cells[0].paragraphs[0].alignment = WD_ALIGN_PARAGRAPH.CENTER
        _set_cell_font_pt(r_cells[0], table_pt, bold=True)
        for c_idx, cell_data in enumerate(row.get("cells") or [], 1):
            ans = str(cell_data.get("answer") or "—")
            orig = (
                cell_data.get("originalDisplayLabel")
                if use_per_part and cell_data.get("originalDisplayLabel")
                else cell_data.get("originalNumber")
            )
            r_cells[c_idx].text = f"{ans}\n(Gốc {orig})" if is_landscape else f"{ans} (Gốc {orig})"
            r_cells[c_idx].paragraphs[0].alignment = WD_ALIGN_PARAGRAPH.CENTER
            _set_cell_font_pt(r_cells[c_idx], table_pt)

    raw_orig_qs = exam.get("questions")
    orig_questions: list[Any] = raw_orig_qs if isinstance(raw_orig_qs, list) else []
    exam_layout = exam.get("layout") if isinstance(exam.get("layout"), dict) else None
    _, orig_disp_labels, _ = _compute_display_numbers(orig_questions, exam_layout)
    for v in variants:
        code = str(v.get("code") or "")
        doc.add_paragraph()
        vh = doc.add_paragraph()
        vh_run = vh.add_run(f"Đáp án chi tiết — Mã đề {code}")
        vh_run.bold = True
        vh_run.font.size = Pt(12.5)
        mappings = v.get("questionMappings") or []
        v_exam_obj = v.get("exam")
        v_exam_qs = v_exam_obj.get("questions") if isinstance(v_exam_obj, dict) else []
        _, v_disp_labels, _ = _compute_display_numbers(
            v_exam_qs if isinstance(v_exam_qs, list) else [], exam_layout
        )
        vt = doc.add_table(rows=1 + len(mappings), cols=5)
        vt.style = "Table Grid"
        vt.alignment = WD_TABLE_ALIGNMENT.CENTER
        for ci, label in enumerate(
            ("Câu", "Đáp án đúng", "Đối chiếu đề gốc", "Dạng câu", "Hoán vị / Ghi chú")
        ):
            vt.rows[0].cells[ci].text = label
            _shade_docx_cell(vt.rows[0].cells[ci], "EDF3FA")
            vt.rows[0].cells[ci].paragraphs[0].alignment = WD_ALIGN_PARAGRAPH.CENTER
            _set_cell_font_pt(vt.rows[0].cells[ci], 10.5, bold=True)
        for ri, m in enumerate(mappings, 1):
            cat_key = str(m.get("category") or m.get("type") or "mcq")
            m_prefix = "Bài" if m.get("type") == "essay" else "Câu"
            m_label = (
                v_disp_labels[ri - 1]
                if use_per_part and (ri - 1) < len(v_disp_labels)
                else f"{m_prefix} {m.get('questionNumber', ri)}"
            )
            orig_num = m.get("originalNumber", ri)
            orig_idx = (orig_num - 1) if isinstance(orig_num, int) and orig_num >= 1 else -1
            orig_type = (
                _canonical_qtype(orig_questions[orig_idx].get("type"))
                if 0 <= orig_idx < len(orig_questions)
                and isinstance(orig_questions[orig_idx], dict)
                else m.get("type")
            )
            orig_prefix = "Bài" if orig_type == "essay" else "Câu"
            orig_col = (
                orig_disp_labels[orig_idx]
                if use_per_part and 0 <= orig_idx < len(orig_disp_labels)
                else f"{orig_prefix} {orig_num}"
            )
            vals = (
                m_label,
                str(m.get("variantAnswer") or "—"),
                f"{orig_col} ({m.get('originalAnswer') or '—'})",
                SHORT_TYPE_LABELS.get(cat_key, cat_key),
                describe_mapping_permutation(m),
            )
            for ci, val in enumerate(vals):
                vt.rows[ri].cells[ci].text = val
                vt.rows[ri].cells[ci].paragraphs[0].alignment = (
                    WD_ALIGN_PARAGRAPH.LEFT if ci == 4 else WD_ALIGN_PARAGRAPH.CENTER
                )
                _set_cell_font_pt(vt.rows[ri].cells[ci], 10.5)

    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def _option_text_tokens(question: dict[str, Any]) -> list[str]:
    options = question.get("options")
    if not isinstance(options, list):
        return []
    raw_docs = question.get("optionDocs")
    docs: list[Any] = raw_docs if isinstance(raw_docs, list) else []
    tokens: list[str] = []
    for idx, opt in enumerate(options):
        txt = str(opt or "").strip()
        if not txt and idx < len(docs):
            txt = _extract_rich_doc_text(docs[idx]).strip()
        tokens.append(txt)
    return tokens


def _describe_any_option_mapping(
    orig_q: dict[str, Any], variant_q: dict[str, Any]
) -> dict[str, Any]:
    qtype = _canonical_qtype(variant_q.get("type"))
    if qtype == "mcq":
        res = describe_variant_option_mapping(orig_q, variant_q)
        if res.get("optionMapping"):
            return res
    if qtype not in ("mcq", "truefalse"):
        return {"optionsShuffled": False, "optionMapping": {}}

    labels = STATEMENT_LABELS if qtype == "truefalse" else OPTION_LABELS
    orig_tokens = _option_text_tokens(orig_q)
    var_tokens = _option_text_tokens(variant_q)
    if (
        not 2 <= len(orig_tokens) <= len(labels)
        or len(orig_tokens) != len(var_tokens)
        or any(not t for t in orig_tokens)
        or len(set(orig_tokens)) != len(orig_tokens)
        or set(orig_tokens) != set(var_tokens)
    ):
        return {"optionsShuffled": False, "optionMapping": {}}
    mapping = {
        labels[old_idx]: labels[var_tokens.index(tok)] for old_idx, tok in enumerate(orig_tokens)
    }
    return {"optionsShuffled": orig_tokens != var_tokens, "optionMapping": mapping}


def _prepare_exam_for_renderer(exam: dict[str, Any], *, student: bool) -> dict[str, Any]:
    cleaned = _sanitize_exam_for_student(exam) if student else copy.deepcopy(exam)
    for q in cleaned.get("questions") or []:
        if not isinstance(q, dict):
            continue
        if student:
            for extra in _EXTRA_STUDENT_REDACTED_FIELDS:
                q.pop(extra, None)
        canon = _canonical_qtype(q.get("type"))
        if canon == "mcq" and str(q.get("type") or "").strip().lower() in _MULTI_TYPE_ALIASES:
            q["type"] = "mcq"
    return cleaned


def _normalize_incoming_variants(
    exam: dict[str, Any], payload: dict[str, Any]
) -> list[dict[str, Any]]:
    """Chuẩn hóa danh sách mã đề đầu vào (từ Live Preview hoặc tự trộn bằng config)."""
    raw_variants = payload.get("variants")
    if not isinstance(raw_variants, list) or not raw_variants:
        generated = shuffle_exam_variants(exam, payload.get("config"))
        return generated["variants"]

    raw_codes = [item.get("code") if isinstance(item, dict) else "" for item in raw_variants]
    valid_codes = validate_variant_codes(raw_codes)
    src_questions = exam.get("questions") or []
    original_by_id = {
        str(q.get("id")): (i + 1, q)
        for i, q in enumerate(src_questions)
        if isinstance(q, dict) and q.get("id")
    }

    normalized: list[dict[str, Any]] = []
    for idx, (item, code) in enumerate(zip(raw_variants, valid_codes, strict=True)):
        if not isinstance(item, dict) or not isinstance(item.get("exam"), dict):
            raise AIError("invalid_variant", f"Dữ liệu mã đề {code} chưa hợp lệ.", http_status=400)
        v_exam = copy.deepcopy(item["exam"])
        v_qs = v_exam.get("questions")
        if not isinstance(v_qs, list) or len(v_qs) != len(src_questions):
            raise AIError(
                "invalid_variant",
                f"Mã đề {code} có số lượng câu không khớp đề gốc.",
                http_status=400,
            )
        v_exam["variantCode"] = code
        v_exam["examCode"] = code

        # Always recompute accurate mappings against original_exam server-side
        mappings = []
        for new_pos, q in enumerate(v_qs):
            qid = str(q.get("id") or "")
            if qid and qid in original_by_id:
                orig_num, orig_q = original_by_id[qid]
            else:
                orig_num, orig_q = new_pos + 1, src_questions[new_pos]
            opt_map = _describe_any_option_mapping(orig_q, q)
            mappings.append(
                {
                    "questionNumber": new_pos + 1,
                    "originalNumber": orig_num,
                    "questionId": qid,
                    "type": _canonical_qtype(q.get("type")),
                    "category": resolve_question_category(q),
                    "lockedPosition": bool(q.get("lockPosition") is True),
                    "optionsShuffled": bool(opt_map["optionsShuffled"]),
                    "optionMapping": dict(opt_map["optionMapping"]),
                    "originalAnswer": format_question_answer(orig_q),
                    "variantAnswer": format_question_answer(q),
                    "rubricSummary": _format_essay_rubric_summary(q),
                }
            )
        normalized.append(
            {
                "index": idx,
                "code": code,
                "exam": v_exam,
                "questionMappings": mappings,
            }
        )
    return normalized


def _safe_code_slug(code: str) -> str:
    raw = str(code or "").replace("đ", "d").replace("Đ", "D")
    nfd = unicodedata.normalize("NFD", raw)
    no_marks = "".join(ch for ch in nfd if unicodedata.category(ch) != "Mn")
    cleaned = re.sub(r"[^A-Za-z0-9_-]+", "_", no_marks).strip("_")
    return cleaned[:24] or "Ma"


def export_custom_variant_pack(
    payload: dict[str, Any], directory: Path, origin: str
) -> dict[str, Any]:
    """Xuất tệp nén .zip gồm toàn bộ mã đề (bản HS sạch 0 đáp án) + bảng đáp án tổng hợp."""
    exam = payload.get("exam")
    if not isinstance(exam, dict) or not isinstance(exam.get("questions"), list):
        raise AIError("invalid_exam", "Đề cần danh sách câu hỏi hợp lệ để xuất.", http_status=400)
    format_ = str(payload.get("format") or "docx").lower()
    if format_ not in ("docx", "pdf", "html"):
        raise AIError(
            "unsupported_export", "Chọn Word, PDF hoặc HTML để xuất bộ mã.", http_status=400
        )

    include_teacher = payload.get("includeTeacherCopies") is True
    include_answer_key = payload.get("includeAnswerKey", True) is not False
    variants = _normalize_incoming_variants(exam, payload)
    matrix = build_answer_key_matrix(exam, variants)

    raw_warnings = (
        payload.get("draftWarnings")
        if "draftWarnings" in payload
        else payload.get("draft_warnings")
    )
    pack_warnings = (
        normalize_draft_warnings(raw_warnings)
        if raw_warnings is not None
        else _collect_uc8_uc9_draft_warnings(exam)
    )

    student_variants = [_prepare_exam_for_renderer(v["exam"], student=True) for v in variants]
    teacher_variants = (
        [_prepare_exam_for_renderer(v["exam"], student=False) for v in variants]
        if include_teacher
        else []
    )
    shared_rendered = None
    student_figures_list: list[list[Any]] = []
    teacher_figures_list: list[list[Any]] = []
    fig_by_key: dict[str, Any] = {}

    def collect_inputs(exam, teacher):
        if format_ == "docx":
            return word_export_inputs(exam, teacher)
        return _collect_exam_render_inputs(exam, teacher, format_)

    if student_variants:
        all_formulas: list[str] = []
        unique_figures: list[Any] = []
        unique_fig_keys: list[str] = []
        seen_fig_keys: set[str] = set()
        for sv in student_variants:
            v_f, v_fig = collect_inputs(sv, False)
            all_formulas.extend(v_f)
            student_figures_list.append(v_fig)
            for spec in v_fig:
                key = _figure_cache_key(spec)
                if key not in seen_fig_keys:
                    seen_fig_keys.add(key)
                    unique_fig_keys.append(key)
                    unique_figures.append(spec)
        if include_teacher:
            for tv in teacher_variants:
                v_f, v_fig = collect_inputs(tv, True)
                all_formulas.extend(v_f)
                teacher_figures_list.append(v_fig)
                for spec in v_fig:
                    key = _figure_cache_key(spec)
                    if key not in seen_fig_keys:
                        seen_fig_keys.add(key)
                        unique_fig_keys.append(key)
                        unique_figures.append(spec)
        try:
            shared_rendered = render_assets(
                list(dict.fromkeys(all_formulas)), unique_figures, chrome_path()
            )
        except AIError as error:
            # Mỗi tệp Word vẫn có giới hạn riêng; gộp tài nguyên không được làm
            # một gói hợp lệ trước đây bị chặn vì vượt giới hạn của một lượt dựng.
            if format_ != "docx" or error.code != "export_limit":
                raise
        if shared_rendered is not None:
            fig_by_key = dict(
                zip(unique_fig_keys, shared_rendered.get("figures") or [], strict=True)
            )

    directory.mkdir(parents=True, exist_ok=True)
    class_label = str(payload.get("classLabel") or payload.get("class_label") or "")
    name = build_export_filename(
        exam,
        teacher=True,
        class_label=class_label,
        ext="zip",
        suffix_tag="BoMaDe",
    )
    target = directory / name
    raw_hc = payload.get("headerConfig")
    base_hc: dict[str, Any] = raw_hc if isinstance(raw_hc, dict) else {}

    with tempfile.TemporaryDirectory(
        prefix="ma-de-studio-", dir=directory, ignore_cleanup_errors=True
    ) as temp:
        staging = Path(temp)
        bundle = staging / name
        with zipfile.ZipFile(bundle, "w", compression=zipfile.ZIP_DEFLATED) as archive:
            used_slugs: set[str] = set()
            for i, (v, sv) in enumerate(zip(variants, student_variants, strict=True)):
                code = str(v["code"])
                base_slug = _safe_code_slug(code)
                slug = base_slug
                suffix = 2
                while slug.lower() in used_slugs:
                    slug = f"{base_slug[:20]}_{suffix}"
                    suffix += 1
                used_slugs.add(slug.lower())
                hc = {**base_hc, "variantCode": code}
                s_rendered = (
                    {
                        "math": shared_rendered["math"],
                        "figures": [
                            fig_by_key[_figure_cache_key(spec)] for spec in student_figures_list[i]
                        ],
                    }
                    if shared_rendered is not None
                    else None
                )
                s_res = export_file(
                    {
                        "type": "exam",
                        "exam": sv,
                        "format": format_,
                        "teacher": False,
                        "headerConfig": hc,
                        **(
                            {"officialHeader": payload["officialHeader"]}
                            if "officialHeader" in payload
                            else {}
                        ),
                        **({"classLabel": class_label} if class_label else {}),
                    },
                    staging,
                    origin,
                    _rendered_assets=s_rendered,
                )
                archive.write(staging / s_res["filename"], f"HOC_SINH/Ma_{slug}.{format_}")

                if include_teacher:
                    t_rendered = (
                        {
                            "math": shared_rendered["math"],
                            "figures": [
                                fig_by_key[_figure_cache_key(spec)]
                                for spec in teacher_figures_list[i]
                            ],
                        }
                        if shared_rendered is not None
                        else None
                    )
                    t_res = export_file(
                        {
                            "type": "exam",
                            "exam": teacher_variants[i],
                            "format": format_,
                            "teacher": True,
                            "headerConfig": hc,
                            **(
                                {"officialHeader": payload["officialHeader"]}
                                if "officialHeader" in payload
                                else {}
                            ),
                            **({"classLabel": class_label} if class_label else {}),
                        },
                        staging,
                        origin,
                        _rendered_assets=t_rendered,
                    )
                    archive.write(staging / t_res["filename"], f"GIAO_VIEN/Ma_{slug}_GV.{format_}")

            if include_answer_key:
                archive.writestr(
                    "GIAO_VIEN/Bang_dap_an_tong_hop.html",
                    build_answer_key_html(exam, variants, matrix, draft_warnings=pack_warnings),
                )
                archive.writestr(
                    "GIAO_VIEN/Bang_dap_an_tong_hop.docx",
                    build_answer_key_docx_bytes(exam, variants, matrix),
                )
                archive.writestr(
                    "GIAO_VIEN/Bang_dap_an_tong_hop.csv",
                    build_answer_key_csv(matrix).encode("utf-8"),
                )
        bundle.replace(target)

    return {
        "filename": name,
        "bytes": target.stat().st_size,
        "url": "/api/exports/" + name,
        "codes": matrix["codes"],
        "variantCount": len(variants),
        "format": format_,
    }


def export_answer_key_file(payload: dict[str, Any], directory: Path) -> dict[str, Any]:
    """Xuất tệp Bảng đáp án tổng hợp riêng lẻ (.docx / .html / .csv)."""
    exam = payload.get("exam")
    if not isinstance(exam, dict) or not isinstance(exam.get("questions"), list):
        raise AIError("invalid_exam", "Đề cần danh sách câu hỏi hợp lệ.", http_status=400)
    format_ = str(payload.get("format") or "docx").lower()
    if format_ not in ("docx", "html", "csv"):
        raise AIError(
            "unsupported_export", "Chọn Word, HTML hoặc CSV để xuất bảng đáp án.", http_status=400
        )

    variants = _normalize_incoming_variants(exam, payload)
    matrix = build_answer_key_matrix(exam, variants)
    directory.mkdir(parents=True, exist_ok=True)
    name = build_export_filename(
        exam,
        teacher=True,
        class_label=str(payload.get("classLabel") or ""),
        ext=format_,
        suffix_tag="BangDapAn",
    )
    target = directory / name
    if format_ == "docx":
        target.write_bytes(build_answer_key_docx_bytes(exam, variants, matrix))
    elif format_ == "csv":
        target.write_text(build_answer_key_csv(matrix), encoding="utf-8", newline="")
    else:
        target.write_text(build_answer_key_html(exam, variants, matrix), encoding="utf-8")
    return {
        "filename": name,
        "bytes": target.stat().st_size,
        "url": "/api/exports/" + name,
        "codes": matrix["codes"],
    }
