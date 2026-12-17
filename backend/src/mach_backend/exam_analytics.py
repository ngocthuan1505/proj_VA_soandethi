"""Phân tích chất lượng đề thi tức thì (<20ms): điểm sẵn sàng, phân bố, trùng lặp & kiểm lỗi."""

from __future__ import annotations

import math
import re
import unicodedata
from difflib import SequenceMatcher
from fractions import Fraction
from typing import Any

from fastapi import FastAPI
from pydantic import BaseModel, ConfigDict, Field

from mach_backend.ai_contract import (
    MATH_DELIMITERS,
    MATH_STRUCTURE,
    AIError,
    normalize_question_type,
    option_text_key,
    validate_math_markers,
    validate_math_structure,
)
from mach_backend.cognitive_rubrics import assess_cognitive_level, normalize_cognitive_level

LEVEL_LABELS: tuple[str, str, str, str] = (
    "Nhận biết",
    "Thông hiểu",
    "Vận dụng",
    "Vận dụng cao",
)

TYPE_LABELS: dict[str, str] = {
    "mcq": "Trắc nghiệm",
    "truefalse": "Đúng / Sai",
    "short": "Trả lời ngắn",
    "essay": "Tự luận",
}

TYPE_ALIASES: dict[str, str] = {
    "mcq": "mcq",
    "multiple_choice": "mcq",
    "truefalse": "truefalse",
    "true_false": "truefalse",
    "short": "short",
    "short_answer": "short",
    "essay": "essay",
}
MCQ_LETTERS = "ABCDEF"

# Thời lượng ước lượng (phút) theo (dạng câu, mức nhận thức 0..3).
ESTIMATED_MINUTES_BY_TYPE_LEVEL: dict[str, tuple[float, float, float, float]] = {
    "mcq": (1.0, 1.5, 2.5, 3.5),
    "truefalse": (2.0, 3.0, 4.0, 5.0),
    "short": (2.0, 2.5, 3.5, 4.5),
    "essay": (5.0, 8.0, 12.0, 15.0),
}

_VN_TOKEN_RE = re.compile(r"[0-9a-zA-Z\u00C0-\u024F\u1E00-\u1EFF]+")
_MINUTES_RE = re.compile(r"(\d+(?:[.,]\d+)?)")
_MATRIX_POINT_SUFFIX_RE = re.compile(r"\s*\((?:[\d.,]+\s*đ|chưa có điểm)(?:\s*·\s*#\d+)?\)$")
_LATEX_FRAC_RE = re.compile(
    r"^\s*([+-])?\s*\\d?frac\s*\{\s*([+-]?\d+(?:[.,]\d+)?)\s*\}\s*\{\s*([+-]?\d+(?:[.,]\d+)?)\s*\}\s*$"
)
_PLAIN_FRAC_RE = re.compile(r"^\s*([+-]?\d+)\s*/\s*([+-]?\d+)\s*$")
_PLAIN_NUM_RE = re.compile(r"^\s*([+-]?\d+(?:[.,]\d+)?)\s*(%?)\s*$")
_OPT_PREFIX_RE = re.compile(r"^\s*[A-Fa-f]\s*[.)]\s*")
_DANGLING_VISUAL_REF_RE = re.compile(
    r"\b(?:hình\s+vẽ\s+bên|hình\s+bên|đồ\s+thị\s+bên|đồ\s+thị\s+như\s+hình|"
    r"bảng\s+số\s+liệu\s+(?:trên|bên|sau)|bảng\s+bên|như\s+hình\s+vẽ)\b",
    re.IGNORECASE,
)
_DANGLING_PASSAGE_REF_RE = re.compile(
    r"\b(?:đoạn\s+văn\s+trên|ngữ\s+liệu\s+trên|bài\s+đọc\s+trên)\b",
    re.IGNORECASE,
)
_OXYZ_ASK_RE = re.compile(
    r"(?:trong\s+không\s+gian\s+\$?oxyz\$?|hệ\s+tọa\s+độ\s+\$?oxyz\$?)",
    re.IGNORECASE,
)
_SPATIAL_GEOM_ASK_RE = re.compile(
    r"\b(?:thể\s+tích|diện\s+tích|khoảng\s+cách|góc\s+giữa)\b.*\b(?:khối\s+chóp|hình\s+chóp|"
    r"khối\s+lăng\s+trụ|hình\s+lăng\s+trụ|mặt\s+phẳng|đường\s+thẳng|mặt\s+cầu)\b",
    re.IGNORECASE,
)
_PROB_ASK_RE = re.compile(
    r"\b(?:tính|tìm)\s+xác\s+suất\b",
    re.IGNORECASE,
)
_HAS_COORD_OR_EQ_RE = re.compile(r"(?:\([^()\n]*[;,][^()\n]*\)|[=≠<>≤≥]|\\frac|\d+(?:[.,]\d+)?)")
_TEMPLATE_NUMBER_RE = re.compile(r"(?<![a-zA-Z\u00C0-\u1EFF])[-+]?\d+(?:[.,]\d+)?")
_TEMPLATE_SINGLE_VAR_RE = re.compile(
    r"(?<![a-zA-Z0-9\\_\u00C0-\u1EFF])[A-Za-z](?![a-zA-Z0-9\u00C0-\u1EFF])"
)
_TEMPLATE_LATEX_CMD_RE = re.compile(r"\\([a-zA-Z]+)")
_TEMPLATE_TOKEN_RE = re.compile(r"<NUM>|<VAR>|[0-9a-zA-Z\u00C0-\u024F\u1E00-\u1EFF]+")
_VI_SINGLE_LETTER_WORDS = frozenset({"o", "a", "y", "u", "e", "i"})
_BARE_ENV_TOKEN_RE = re.compile(r"\\(?P<environment>begin|end)\s*\{(?P<name>[^{}]+)\}|\\[\s\S]")


class ExamAnalyticsInput(BaseModel):
    """Mô hình đề thi linh hoạt (`extra="ignore"`) tương thích mọi trường giao diện."""

    model_config = ConfigDict(extra="ignore")

    questions: list[dict[str, Any]] = Field(default_factory=list)
    matrix: list[Any] | None = None
    minutes: int | float | str | None = None
    timeMinutes: int | float | str | None = None
    duration: int | float | str | None = None
    targetPoints: float | None = None
    title: str | None = None
    subject: str | None = None
    grade: str | None = None
    data: list[Any] | dict[str, Any] | None = None
    quote: dict[str, Any] | str | None = None
    passages: list[Any] | dict[str, Any] | None = None
    audio: dict[str, Any] | list[Any] | None = None
    docs: list[Any] | None = None
    figures: list[Any] | None = None
    tables: list[Any] | None = None
    images: list[Any] | None = None
    strictTeacherOnly: bool | None = None


class AnalyzeExamRequest(BaseModel):
    """Payload yêu cầu phân tích chất lượng đề cho `POST /api/exams/analyze`."""

    model_config = ConfigDict(extra="forbid")

    exam: ExamAnalyticsInput


def _walk_rich_text(node: Any, depth: int = 0) -> list[str]:
    if not isinstance(node, dict) or depth > 64:
        return []
    kind = node.get("type")
    if kind == "text":
        text = node.get("text")
        return [text] if isinstance(text, str) and text else []
    if kind == "mathInline":
        attrs = node.get("attrs")
        if isinstance(attrs, dict) and isinstance(attrs.get("latex"), str):
            delim = "$$" if attrs.get("display") else "$"
            return [f"{delim}{attrs['latex']}{delim}"]
        return []
    out: list[str] = []
    children = node.get("content")
    if isinstance(children, list):
        for child in children:
            out.extend(_walk_rich_text(child, depth + 1))
    return out


def _stem_text(question: dict[str, Any]) -> str:
    stem = question.get("stem")
    if isinstance(stem, str) and stem.strip():
        return stem
    rich_doc = question.get("richDoc")
    if isinstance(rich_doc, dict):
        return " ".join(_walk_rich_text(rich_doc)).strip()
    return stem if isinstance(stem, str) else ""


def _explanation_text(question: dict[str, Any]) -> str:
    exp = question.get("explanation")
    if isinstance(exp, str) and exp.strip():
        return exp.strip()
    exp_doc = question.get("explanationDoc")
    if isinstance(exp_doc, dict):
        return " ".join(_walk_rich_text(exp_doc)).strip()
    return ""


def _normalize_qtype(question: dict[str, Any]) -> str:
    norm = normalize_question_type(question.get("type"))
    return norm if norm in TYPE_LABELS else "mcq"


def _normalize_level(question: dict[str, Any]) -> int:
    raw = question.get("level", 0)
    if isinstance(raw, bool):
        return 0
    if isinstance(raw, int) and 0 <= raw <= 3:
        return raw
    if isinstance(raw, str):
        stripped = raw.strip()
        if stripped.isdigit():
            val = int(stripped)
            if 0 <= val <= 3:
                return val
        if stripped:
            return normalize_cognitive_level(stripped, scale=4)
    return 0


def _clean_topic_label(raw_topic: Any) -> str:
    text = unicodedata.normalize("NFC", str(raw_topic or "")).strip()
    if not text:
        return ""
    stripped = _MATRIX_POINT_SUFFIX_RE.sub("", text).strip()
    return stripped or text


def _parse_float_point(raw: Any) -> float | None:
    if isinstance(raw, bool) or raw is None:
        return None
    if isinstance(raw, (int, float)):
        val = float(raw)
        return val if math.isfinite(val) and val >= 0 else None
    if isinstance(raw, str):
        try:
            val = float(raw.strip().replace(",", "."))
            return val if math.isfinite(val) and val >= 0 else None
        except ValueError:
            return None
    return None


def _matrix_row_level_points(row: dict[str, Any], lv: int, count: int) -> float | None:
    if count <= 0:
        return 0.0
    by_level = row.get("pointsByLevel")
    if isinstance(by_level, list) and lv < len(by_level) and by_level[lv] is not None:
        unit = _parse_float_point(by_level[lv])
        if unit is not None:
            return unit * count
    by_level_q4 = row.get("pointsByLevelQ4")
    if isinstance(by_level_q4, list) and lv < len(by_level_q4) and by_level_q4[lv] is not None:
        unit_q4 = _parse_float_point(by_level_q4[lv])
        if unit_q4 is not None:
            return (unit_q4 / 4.0) * count
    unit_pts = _parse_float_point(row.get("points"))
    if unit_pts is not None:
        return unit_pts * count
    unit_q4 = _parse_float_point(row.get("pointsQ4"))
    if unit_q4 is not None:
        return (unit_q4 / 4.0) * count
    return None


def _doc_names_map(exam: dict[str, Any]) -> dict[str, str]:
    doc_names: dict[str, str] = {}
    raw_docs = exam.get("docs")
    if not isinstance(raw_docs, list):
        return doc_names
    for idx, doc in enumerate(raw_docs, 1):
        if not isinstance(doc, dict):
            continue
        doc_id = str(doc.get("id") or doc.get("sourceId") or "").strip()
        doc_name = str(doc.get("name") or doc.get("title") or doc_id or f"Tài liệu {idx}").strip()
        if doc_id:
            doc_names[doc_id] = doc_name
    return doc_names


def _extract_question_sources(
    question: dict[str, Any], doc_names_by_id: dict[str, str]
) -> list[tuple[str, str]]:
    """Trích các nguồn trích dẫn hợp lệ từ `source`, `sourceCitation`, `evidence` của câu hỏi."""
    found: list[tuple[str, str]] = []
    seen_keys: set[str] = set()

    def _add(src_id: str, label: str) -> None:
        clean_id = src_id.strip()
        clean_lbl = label.strip() or clean_id
        if not clean_id and not clean_lbl:
            return
        bucket_key = (clean_id or clean_lbl).casefold()
        if bucket_key in seen_keys:
            return
        seen_keys.add(bucket_key)
        found.append((clean_id or clean_lbl, clean_lbl))

    src_obj = question.get("source")
    if isinstance(src_obj, dict):
        doc_id = str(
            src_obj.get("docId") or src_obj.get("sourceId") or src_obj.get("id") or ""
        ).strip()
        doc_name = str(
            src_obj.get("docName") or src_obj.get("name") or src_obj.get("title") or ""
        ).strip()
        loc = str(src_obj.get("location") or src_obj.get("quote") or "").strip()
        has_page = (type(src_obj.get("page")) is int and src_obj["page"] >= 1) or (
            type(src_obj.get("pageNumber")) is int and src_obj["pageNumber"] >= 1
        )
        is_manual_only = (
            not doc_id
            and not doc_name
            and not has_page
            and loc.casefold() in {"bản nhập tay", "nhập tay", "manual"}
        )
        if not is_manual_only and (doc_id or doc_name or loc or has_page):
            resolved_label = doc_names_by_id.get(doc_id) or doc_name or loc or doc_id
            _add(doc_id or resolved_label, resolved_label)
    elif isinstance(src_obj, str) and src_obj.strip():
        _add(src_obj.strip(), src_obj.strip())

    citation_obj = question.get("sourceCitation")
    if isinstance(citation_obj, dict):
        c_id = str(
            citation_obj.get("docId")
            or citation_obj.get("sourceId")
            or citation_obj.get("id")
            or ""
        ).strip()
        c_lbl = str(
            citation_obj.get("docName")
            or citation_obj.get("name")
            or citation_obj.get("title")
            or citation_obj.get("label")
            or citation_obj.get("location")
            or citation_obj.get("quote")
            or ""
        ).strip()
        has_c_page = type(citation_obj.get("page")) is int and citation_obj["page"] >= 1
        if c_id or c_lbl or has_c_page:
            resolved_label = (
                doc_names_by_id.get(c_id) or c_lbl or c_id or f"Trang {citation_obj.get('page')}"
            )
            _add(c_id or resolved_label, resolved_label)
    elif isinstance(citation_obj, str) and citation_obj.strip():
        _add(citation_obj.strip(), citation_obj.strip())

    evidence_list = question.get("evidence")
    if isinstance(evidence_list, list):
        for ev in evidence_list:
            if isinstance(ev, dict):
                ev_id = str(ev.get("sourceId") or ev.get("docId") or "").strip()
                ev_lbl = str(
                    ev.get("sourceName")
                    or ev.get("docName")
                    or ev.get("title")
                    or ev.get("location")
                    or ev.get("quote")
                    or ev.get("excerpt")
                    or ""
                ).strip()
                if ev_id or ev_lbl:
                    resolved = doc_names_by_id.get(ev_id) or ev_lbl or ev_id
                    _add(ev_id or resolved, resolved)
            elif isinstance(ev, str) and ev.strip():
                _add(ev.strip(), ev.strip())

    return found


def _compute_matrix_balance(
    exam: dict[str, Any],
    questions: list[dict[str, Any]],
    groups: list[str],
    raw_groups: list[str],
    points: list[float],
    primary_track: str | None,
    level_counts: list[int],
    level_points: list[float],
    effective_question_count: int,
    total_points_rounded: float,
) -> tuple[dict[str, Any], dict[str, Any] | None]:
    """Đối chiếu phân bố mức nhận thức & chủ đề thực tế với `exam['matrix']` theo `choiceGroup`."""
    raw_matrix = exam.get("matrix")
    matrix_rows = (
        [r for r in raw_matrix if isinstance(r, dict)] if isinstance(raw_matrix, list) else []
    )

    primary_track_display: str | None = None
    if primary_track is not None:
        for raw_g, norm_g in zip(raw_groups, groups, strict=True):
            if norm_g == primary_track and raw_g:
                primary_track_display = raw_g
                break

    # Xác định nhánh ma trận hiệu lực nếu chưa có câu hỏi mang choiceGroup.
    effective_matrix_track = primary_track
    if effective_matrix_track is None and matrix_rows:
        matrix_track_stats: dict[str, tuple[float, int, str]] = {}
        for row in matrix_rows:
            rg_raw = str(row.get("choiceGroup") or "").strip()
            rg = rg_raw.casefold()
            if not rg:
                continue
            targets = row.get("targets")
            if not isinstance(targets, list):
                continue
            row_cnt = sum(c for c in targets[:4] if type(c) is int and c > 0)
            row_pts = 0.0
            for lv, cnt in enumerate(targets[:4]):
                if type(cnt) is int and cnt > 0:
                    p_lv = _matrix_row_level_points(row, lv, cnt)
                    if p_lv is not None:
                        row_pts += p_lv
            prev_pts, prev_cnt, prev_disp = matrix_track_stats.get(rg, (0.0, 0, rg_raw))
            matrix_track_stats[rg] = (prev_pts + row_pts, prev_cnt + row_cnt, prev_disp or rg_raw)
        if matrix_track_stats:
            effective_matrix_track = max(
                matrix_track_stats,
                key=lambda k: (round(matrix_track_stats[k][0], 4), matrix_track_stats[k][1]),
            )
            primary_track_display = matrix_track_stats[effective_matrix_track][2]

    # Thống kê thực tế theo chủ đề trên phần hiệu lực (chung + primary_track).
    topic_order: list[str] = []
    topic_display: dict[str, str] = {}
    actual_topic_counts: dict[str, list[int]] = {}
    actual_topic_points: dict[str, list[float]] = {}
    any_question_has_topic = False

    for q, grp, pts in zip(questions, groups, points, strict=True):
        if grp and grp != primary_track:
            continue
        raw_t = _clean_topic_label(q.get("topic") or q.get("chapter") or "")
        if raw_t:
            any_question_has_topic = True
        disp_t = raw_t or "Chủ đề chung"
        key_t = disp_t.casefold()
        if key_t not in topic_display:
            topic_order.append(key_t)
            topic_display[key_t] = disp_t
        actual_topic_counts.setdefault(key_t, [0, 0, 0, 0])
        actual_topic_points.setdefault(key_t, [0.0, 0.0, 0.0, 0.0])
        lv = _normalize_level(q)
        actual_topic_counts[key_t][lv] += 1
        actual_topic_points[key_t][lv] += pts

    # Tổng hợp mục tiêu từ exam["matrix"] trên nhánh hiệu lực.
    target_level_counts = [0, 0, 0, 0]
    target_level_points = [0.0, 0.0, 0.0, 0.0]
    level_points_known = [True, True, True, True]
    target_topic_counts: dict[str, list[int]] = {}
    target_topic_points: dict[str, list[float]] = {}
    topic_points_known: dict[str, bool] = {}

    for row in matrix_rows:
        rg = str(row.get("choiceGroup") or "").strip().casefold()
        if rg and rg != effective_matrix_track:
            continue
        targets = row.get("targets")
        if not isinstance(targets, list):
            continue
        row_counts = [c if (type(c) is int and c > 0) else 0 for c in targets[:4]]
        while len(row_counts) < 4:
            row_counts.append(0)
        if sum(row_counts) <= 0:
            continue

        disp_t = _clean_topic_label(row.get("topic") or "") or "Chủ đề chung"
        key_t = disp_t.casefold()
        if key_t not in topic_display:
            topic_order.append(key_t)
            topic_display[key_t] = disp_t
        target_topic_counts.setdefault(key_t, [0, 0, 0, 0])
        target_topic_points.setdefault(key_t, [0.0, 0.0, 0.0, 0.0])
        topic_points_known.setdefault(key_t, True)

        for lv in range(4):
            cnt = row_counts[lv]
            if cnt <= 0:
                continue
            target_level_counts[lv] += cnt
            target_topic_counts[key_t][lv] += cnt
            pts_lv = _matrix_row_level_points(row, lv, cnt)
            if pts_lv is None:
                level_points_known[lv] = False
                topic_points_known[key_t] = False
            else:
                target_level_points[lv] += pts_lv
                target_topic_points[key_t][lv] += pts_lv

    target_total_count = sum(target_level_counts)
    has_matrix_targets = target_total_count > 0
    has_matrix_points = has_matrix_targets and all(
        level_points_known[lv] for lv in range(4) if target_level_counts[lv] > 0
    )
    target_total_points = math.fsum(target_level_points) if has_matrix_points else 0.0

    mismatched_levels: list[dict[str, Any]] = []
    levels_summary: list[dict[str, Any]] = []
    for lv in range(4):
        act_cnt = level_counts[lv]
        act_pts = round(level_points[lv], 4)
        tgt_cnt = target_level_counts[lv] if has_matrix_targets else None
        tgt_pts = (
            round(target_level_points[lv], 4)
            if (has_matrix_targets and level_points_known[lv])
            else None
        )
        delta_cnt = (act_cnt - target_level_counts[lv]) if has_matrix_targets else None
        delta_pts = round(act_pts - tgt_pts, 4) if tgt_pts is not None else None
        row_info = {
            "level": lv,
            "label": LEVEL_LABELS[lv],
            "actualCount": act_cnt,
            "targetCount": tgt_cnt,
            "deltaCount": delta_cnt,
            "actualPoints": act_pts,
            "targetPoints": tgt_pts,
            "deltaPoints": delta_pts,
            "actualPercent": round((act_cnt / effective_question_count) * 100, 1)
            if effective_question_count
            else 0.0,
            "targetPercent": round((target_level_counts[lv] / target_total_count) * 100, 1)
            if (has_matrix_targets and target_total_count)
            else None,
        }
        levels_summary.append(row_info)
        if has_matrix_targets and (
            (delta_cnt is not None and delta_cnt != 0)
            or (delta_pts is not None and abs(delta_pts) > 1e-4)
        ):
            mismatched_levels.append(row_info)

    mismatched_topics: list[dict[str, Any]] = []
    topic_rows: list[dict[str, Any]] = []
    for key_t in topic_order:
        act_cnts = actual_topic_counts.get(key_t, [0, 0, 0, 0])
        act_pts_list = actual_topic_points.get(key_t, [0.0, 0.0, 0.0, 0.0])
        tgt_cnts = target_topic_counts.get(key_t, [0, 0, 0, 0])
        tgt_pts_list = target_topic_points.get(key_t, [0.0, 0.0, 0.0, 0.0])
        act_sum_cnt = sum(act_cnts)
        tgt_sum_cnt = sum(tgt_cnts)
        act_sum_pts = round(math.fsum(act_pts_list), 4)
        has_t_pts = has_matrix_targets and topic_points_known.get(key_t, False) and tgt_sum_cnt > 0
        tgt_sum_pts = round(math.fsum(tgt_pts_list), 4) if has_t_pts else None
        delta_t_cnt = (act_sum_cnt - tgt_sum_cnt) if has_matrix_targets else None
        delta_t_pts = round(act_sum_pts - tgt_sum_pts, 4) if tgt_sum_pts is not None else None
        topic_entry = {
            "topic": topic_display[key_t],
            "actualCount": act_sum_cnt,
            "targetCount": tgt_sum_cnt if has_matrix_targets else None,
            "deltaCount": delta_t_cnt,
            "actualPoints": act_sum_pts,
            "targetPoints": tgt_sum_pts,
            "deltaPoints": delta_t_pts,
            "byLevel": [
                {
                    "level": lv,
                    "label": LEVEL_LABELS[lv],
                    "actualCount": act_cnts[lv],
                    "targetCount": tgt_cnts[lv] if has_matrix_targets else None,
                    "actualPoints": round(act_pts_list[lv], 4),
                    "targetPoints": round(tgt_pts_list[lv], 4) if has_t_pts else None,
                }
                for lv in range(4)
            ],
        }
        topic_rows.append(topic_entry)
        if has_matrix_targets and any_question_has_topic:
            level_swap = act_cnts != tgt_cnts
            pts_mismatch = delta_t_pts is not None and abs(delta_t_pts) > 1e-4
            if level_swap or pts_mismatch:
                mismatched_topics.append(topic_entry)

    balance_issue: dict[str, Any] | None = None
    total_questions = len(questions)
    if has_matrix_targets and total_questions > 0:
        if mismatched_levels or (any_question_has_topic and mismatched_topics):
            parts: list[str] = []
            if mismatched_levels:
                lvl_desc = ", ".join(
                    f"{item['label']} ({item['actualCount']}/{item['targetCount']} câu"
                    + (
                        f", {item['actualPoints']:g}/{item['targetPoints']:g}đ"
                        if item["targetPoints"] is not None
                        and abs(item["deltaPoints"] or 0.0) > 1e-4
                        else ""
                    )
                    + ")"
                    for item in mismatched_levels
                )
                parts.append(f"mức nhận thức lệch ma trận: {lvl_desc}")
            elif mismatched_topics:
                topic_desc = ", ".join(
                    f"{item['topic']} ({item['actualCount']}/{item['targetCount']} câu)"
                    for item in mismatched_topics[:3]
                )
                parts.append(f"chủ đề lệch ma trận: {topic_desc}")
            balance_issue = {
                "severity": "warn",
                "code": "matrix_level_mismatch",
                "message": "Phân bố đề thi chưa khớp ma trận mục tiêu (" + "; ".join(parts) + ").",
                "suggestion": (
                    "Điều chỉnh mức độ nhận thức, số lượng hoặc điểm câu hỏi để khớp với "
                    "ma trận đặc tả đã lập."
                ),
            }
    elif not has_matrix_targets and effective_question_count >= 5:
        active_levels = [lv for lv, cnt in enumerate(level_counts) if cnt > 0]
        if len(active_levels) == 1:
            sole_lv = active_levels[0]
            balance_issue = {
                "severity": "warn",
                "code": "cognitive_imbalance",
                "message": (
                    f"Đề có {effective_question_count} câu hiệu lực nhưng 100% đang dồn vào "
                    f"mức '{LEVEL_LABELS[sole_lv]}'."
                ),
                "suggestion": (
                    "Bổ sung câu hỏi ở các mức độ nhận thức khác (Thông hiểu, Vận dụng) "
                    "hoặc lập ma trận mục tiêu để cân đối độ phân hóa đề thi."
                ),
            }

    matrix_balance = {
        "hasMatrix": has_matrix_targets,
        "balanced": balance_issue is None,
        "activeChoiceGroup": primary_track_display,
        "effectiveQuestions": effective_question_count,
        "targetTotalQuestions": target_total_count if has_matrix_targets else None,
        "effectivePoints": total_points_rounded,
        "targetTotalPoints": round(target_total_points, 4) if has_matrix_points else None,
        "levels": levels_summary,
        "topics": topic_rows,
        "mismatchedLevels": mismatched_levels,
        "mismatchedTopics": mismatched_topics if any_question_has_topic else [],
    }
    return matrix_balance, balance_issue


def _norm_choice_topic(raw: Any) -> str:
    return unicodedata.normalize("NFC", _clean_topic_label(raw)).casefold()


def exam_choice_groups(questions: list[dict[str, Any]], matrix: Any = None) -> list[str]:
    """Lấy nhánh từ câu hoặc suy ra từ ô ma trận (ưu tiên khớp chính xác rồi phân bổ tuần tự)."""
    groups_by_cell: dict[tuple[str, str, int], dict[str, str]] = {}
    groups_by_pair: dict[tuple[str, str], dict[str, str]] = {}
    groups_by_topic: dict[str, dict[str, str]] = {}
    cell_quota: dict[tuple[str, str, int], dict[str, int]] = {}
    pair_quota: dict[tuple[str, str], dict[str, int]] = {}
    topic_quota: dict[str, dict[str, int]] = {}

    for row in matrix if isinstance(matrix, list) else []:
        if not isinstance(row, dict):
            continue
        topic = _norm_choice_topic(row.get("topic"))
        targets = row.get("targets")
        if not topic or not isinstance(targets, list):
            continue
        qtype = _normalize_qtype(row)
        group = unicodedata.normalize(
            "NFC", str(row.get("choiceGroup") or row.get("track") or "")
        ).strip()
        g_key = group.casefold()
        for level, count in enumerate(targets[:4]):
            if type(count) is int and count > 0:
                cell = (topic, qtype, level)
                pair = (topic, qtype)
                groups_by_cell.setdefault(cell, {})[g_key] = group
                groups_by_pair.setdefault(pair, {})[g_key] = group
                groups_by_topic.setdefault(topic, {})[g_key] = group
                cq = cell_quota.setdefault(cell, {})
                cq[g_key] = cq.get(g_key, 0) + count
                pq = pair_quota.setdefault(pair, {})
                pq[g_key] = pq.get(g_key, 0) + count
                tq = topic_quota.setdefault(topic, {})
                tq[g_key] = tq.get(g_key, 0) + count

    result = [""] * len(questions)
    unresolved: list[tuple[int, str, str, int]] = []

    def _consume_quota(
        topic: str, qtype: str, level: int, g_key: str, *, include_cell: bool = True
    ) -> None:
        if include_cell:
            cq = cell_quota.get((topic, qtype, level))
            if cq and cq.get(g_key, 0) > 0:
                cq[g_key] -= 1
        pq = pair_quota.get((topic, qtype))
        if pq and pq.get(g_key, 0) > 0:
            pq[g_key] -= 1
        tq = topic_quota.get(topic)
        if tq and tq.get(g_key, 0) > 0:
            tq[g_key] -= 1

    for idx, question in enumerate(questions):
        if not isinstance(question, dict):
            continue
        explicit = unicodedata.normalize(
            "NFC", str(question.get("choiceGroup") or question.get("track") or "")
        ).strip()
        topic = _norm_choice_topic(question.get("topic") or question.get("chapter"))
        qtype = _normalize_qtype(question)
        level = _normalize_level(question)
        if explicit:
            result[idx] = explicit
            if topic:
                _consume_quota(topic, qtype, level, explicit.casefold())
        elif topic:
            unresolved.append((idx, topic, qtype, level))

    still_unresolved: list[tuple[int, str, str, int]] = []
    for idx, topic, qtype, level in unresolved:
        cell = (topic, qtype, level)
        candidates = groups_by_cell.get(cell, {})
        if len(candidates) == 1:
            g_key, g_val = next(iter(candidates.items()))
            result[idx] = g_val
            _consume_quota(topic, qtype, level, g_key)
        elif len(candidates) >= 2:
            cq = cell_quota.get(cell, {})
            pq = pair_quota.get((topic, qtype), {})
            chosen_key = next((k for k, rem in cq.items() if rem > 0 and pq.get(k, 0) > 0), None)
            if chosen_key is None:
                chosen_key = next((k for k, rem in cq.items() if rem > 0), None)
            if chosen_key is not None:
                result[idx] = candidates[chosen_key]
                _consume_quota(topic, qtype, level, chosen_key)
        else:
            still_unresolved.append((idx, topic, qtype, level))

    fallback_topic_only: list[tuple[int, str]] = []
    for idx, topic, qtype, level in still_unresolved:
        pair = (topic, qtype)
        candidates = groups_by_pair.get(pair, {})
        if len(candidates) == 1:
            g_key, g_val = next(iter(candidates.items()))
            result[idx] = g_val
            _consume_quota(topic, qtype, level, g_key, include_cell=False)
        elif len(candidates) >= 2:
            pq = pair_quota.get(pair, {})
            chosen_key = next((k for k, rem in pq.items() if rem > 0), None)
            if chosen_key is not None:
                result[idx] = candidates[chosen_key]
                _consume_quota(topic, qtype, level, chosen_key, include_cell=False)
        else:
            fallback_topic_only.append((idx, topic))

    for idx, topic in fallback_topic_only:
        candidates = groups_by_topic.get(topic, {})
        if len(candidates) == 1:
            result[idx] = next(iter(candidates.values()))

    return result


def _parse_points(question: dict[str, Any]) -> float:
    raw = question.get("points")
    if not isinstance(raw, bool) and raw is not None:
        if isinstance(raw, (int, float)):
            return float(raw) if math.isfinite(raw) and raw >= 0 else 0.0
        if isinstance(raw, str):
            try:
                val = float(raw.strip().replace(",", "."))
                return val if math.isfinite(val) and val >= 0 else 0.0
            except ValueError:
                return 0.0
    for q4_key in ("pointsQ4", "points_q4"):
        raw_q4 = question.get(q4_key)
        if not isinstance(raw_q4, bool) and isinstance(raw_q4, (int, float)):
            if math.isfinite(raw_q4) and raw_q4 >= 0:
                return float(raw_q4) / 4.0
    return 0.0


def _parse_exam_minutes(exam: dict[str, Any]) -> float:
    for key in ("minutes", "timeMinutes", "duration"):
        raw = exam.get(key)
        if isinstance(raw, bool) or raw is None:
            continue
        if isinstance(raw, (int, float)) and math.isfinite(raw) and raw > 0:
            return float(raw)
        if isinstance(raw, str):
            match = _MINUTES_RE.search(raw)
            if match:
                try:
                    val = float(match.group(1).replace(",", "."))
                    if math.isfinite(val) and val > 0:
                        return val
                except ValueError:
                    continue
    return 45.0


def _is_approved(question: dict[str, Any]) -> bool:
    version = question.get("v")
    if not isinstance(version, (str, int, float, bool)):
        return False
    for field in ("approval", "check"):
        info = question.get(field)
        if not isinstance(info, dict) or info.get("status") != "approved":
            continue
        checked = info.get("version")
        if checked == version and (
            type(checked) is type(version)
            or (type(checked) in (int, float) and type(version) in (int, float))
        ):
            return True
    return False


def _mcq_selected_index(question: dict[str, Any]) -> int | None:
    ans = question.get("answer")
    if isinstance(ans, bool):
        return None
    if isinstance(ans, (int, float)) and 0 <= ans < len(MCQ_LETTERS) and ans == int(ans):
        return int(ans)
    if isinstance(ans, str):
        clean = ans.strip().upper()
        if len(clean) == 1 and clean in MCQ_LETTERS:
            return MCQ_LETTERS.index(clean)
    return None


def _has_valid_answer(question: dict[str, Any], qtype: str) -> tuple[bool, int | None]:
    """Trả về trạng thái hợp lệ và chỉ số đáp án MCQ nếu có."""
    if question.get("answerKnown") is False:
        return False, None

    if qtype == "mcq":
        options = question.get("options")
        idx = _mcq_selected_index(question)
        if (
            idx is None
            or not isinstance(options, list)
            or not 2 <= len(options) <= len(MCQ_LETTERS)
            or idx >= len(options)
        ):
            return False, None
        if str(options[idx] or "").strip() == "":
            return False, None
        return True, idx

    if qtype == "truefalse":
        truth = question.get("truthValues")
        if (
            isinstance(truth, (list, tuple))
            and len(truth) == 4
            and all(type(v) is bool for v in truth)
        ):
            return True, None
        ans = question.get("answer")
        if isinstance(ans, (list, tuple)) and len(ans) == 4 and all(type(v) is bool for v in ans):
            return True, None
        if isinstance(ans, str):
            compact = ans.strip().upper()
            if len(compact) == 4 and set(compact) <= {"0", "1", "T", "F", "Đ", "D", "S"}:
                return True, None
        return False, None

    if qtype == "short":
        ans_text = question.get("answerText")
        if isinstance(ans_text, str) and ans_text.strip():
            return True, None
        if (
            isinstance(ans_text, (int, float))
            and not isinstance(ans_text, bool)
            and math.isfinite(ans_text)
        ):
            return True, None
        ans = question.get("answer")
        if isinstance(ans, str) and ans.strip():
            return True, None
        if isinstance(ans, (int, float)) and not isinstance(ans, bool) and math.isfinite(ans):
            if type(ans) is int and ans == 0 and question.get("answerKnown") is not True:
                return False, None
            return True, None
        return False, None

    # Essay: coi là hợp lệ nếu có rubric hoặc lời giải mẫu
    rubric = question.get("rubric")
    has_rubric = isinstance(rubric, list) and len(rubric) > 0
    return (has_rubric or bool(_explanation_text(question))), None


def _has_unbalanced_braces(text: str) -> bool:
    depth = 0
    escaped = False
    for ch in text:
        if escaped:
            escaped = False
            continue
        if ch == "\\":
            escaped = True
            continue
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth < 0:
                return True
    return depth != 0


def _has_unbalanced_dollars(text: str) -> bool:
    count = 0
    i = 0
    n = len(text)
    while i < n:
        if text[i] == "\\":
            i += 2
            continue
        if text[i] == "$":
            if i + 1 < n and text[i + 1] == "$":
                count += 2
                i += 2
                continue
            count += 1
        i += 1
    # Nếu lẻ dấu $ thì chắc chắn lỗi; kiểm thêm $$ cặp riêng
    if count % 2 != 0:
        return True
    return False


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


def _check_chunk_math_error(chunk: str) -> str | None:
    if _has_unbalanced_dollars(chunk):
        return "Công thức có dấu $ lẻ cặp."
    if ("$" in chunk or "\\" in chunk) and _has_unbalanced_braces(chunk):
        return "Công thức có cặp ngoặc {} không cân."
    try:
        validate_math_markers(chunk)
    except AIError as err:
        return str(err)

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

    for match in MATH_DELIMITERS.finditer(chunk):
        delimiter = match.group(1)
        if pending is not None:
            if pending == "$" and _single_dollar_multiline_unbalanced(
                chunk[math_start : match.start(1)]
            ):
                return "Công thức $ đơn không được xuống dòng ngoài môi trường toán."
            pending = None
            plain_start = match.end(1)
        elif delimiter in closing:
            if _scan_plain_envs(chunk[plain_start : match.start(1)]):
                return "Môi trường công thức mở và đóng không khớp."
            pending = closing[delimiter]
            math_start = match.end(1)

    if _scan_plain_envs(chunk[plain_start:]) or bare_env_stack:
        return "Môi trường công thức mở và đóng không khớp."
    return None


def _rich_doc_text_for_math_check(doc: dict[str, Any]) -> str:
    content = doc.get("content")
    if isinstance(content, list) and content:
        blocks: list[str] = []
        for blk in content:
            part = " ".join(_walk_rich_text(blk)).strip()
            if part:
                blocks.append(part)
        return "\n".join(blocks)
    return " ".join(_walk_rich_text(doc)).strip()


def _question_math_error(question: dict[str, Any]) -> str | None:
    texts: list[str] = []
    for key in ("stem", "explanation", "answerText"):
        val = question.get(key)
        if isinstance(val, str) and val:
            texts.append(val)
    if _normalize_qtype(question) == "short":
        ans_val = question.get("answer")
        if isinstance(ans_val, str) and ans_val:
            texts.append(ans_val)
    for doc_key in ("richDoc", "explanationDoc", "passageRichDoc"):
        doc = question.get(doc_key)
        if isinstance(doc, dict):
            doc_txt = _rich_doc_text_for_math_check(doc)
            if doc_txt:
                texts.append(doc_txt)
    options = question.get("options")
    if isinstance(options, list):
        texts.extend(opt for opt in options if isinstance(opt, str) and opt)
    option_docs = question.get("optionDocs")
    if isinstance(option_docs, list):
        for opt_doc in option_docs:
            if isinstance(opt_doc, dict):
                opt_txt = _rich_doc_text_for_math_check(opt_doc)
                if opt_txt:
                    texts.append(opt_txt)
    rubric = question.get("rubric")
    if isinstance(rubric, list):
        for step in rubric:
            if isinstance(step, dict):
                for key in ("text", "criterion", "content", "step"):
                    val = step.get(key)
                    if isinstance(val, str) and val:
                        texts.append(val)

    for chunk in texts:
        err_msg = _check_chunk_math_error(chunk)
        if err_msg is not None:
            return err_msg

    formulas = question.get("formulas")
    if isinstance(formulas, list):
        for formula in formulas:
            if isinstance(formula, dict) and isinstance(formula.get("latex"), str):
                latex = formula["latex"]
                if _has_unbalanced_braces(latex):
                    return "Công thức độc lập có ngoặc {} không cân."
                try:
                    validate_math_structure(latex)
                except AIError as err:
                    return str(err)
    return None


def _normalize_vietnamese_tokens(text: str) -> set[str]:
    nfc = unicodedata.normalize("NFC", str(text or "")).casefold()
    # Loại bỏ các dấu phân tách LaTeX nhưng giữ từ/số tiếng Việt
    cleaned = nfc.replace("$", " ")
    tokens = _VN_TOKEN_RE.findall(cleaned)
    return {tok for tok in tokens if tok}


def _normalize_exact_stem(text: str) -> str:
    nfc = unicodedata.normalize("NFC", str(text or "")).casefold()
    cleaned = re.sub(r"[\s$.,;:!?()\[\]{}]+", " ", nfc).strip()
    return cleaned


def _template_skeleton_tokens(text: str) -> tuple[list[str], int]:
    """Chuẩn hóa câu hỏi về khung cấu trúc `<NUM>`/`<VAR>` để bắt cặp câu đổi số cùng mẫu."""
    nfc = unicodedata.normalize("NFC", str(text or "")).replace("{,}", ".").replace("\u2212", "-")
    if not nfc.strip():
        return [], 0
    placeholders = 0

    # Giữ lại tên lệnh LaTeX (như frac, sqrt, sin, cos, vec) trước khi thay biến 1 ký tự
    protected = _TEMPLATE_LATEX_CMD_RE.sub(lambda m: f" {m.group(1)} ", nfc)
    protected = protected.replace("$", " ")

    def _sub_num(_m: re.Match[str]) -> str:
        nonlocal placeholders
        placeholders += 1
        return " <NUM> "

    with_nums = _TEMPLATE_NUMBER_RE.sub(_sub_num, protected)

    def _sub_var(m: re.Match[str]) -> str:
        nonlocal placeholders
        ch = m.group(0)
        # Không thay từ đơn tiếng Việt thường gặp viết thường ở ngoài ngữ cảnh toán
        if (
            ch.islower()
            and ch in _VI_SINGLE_LETTER_WORDS
            and ch not in {"x", "y", "z", "t", "m", "n", "k", "p", "q", "r", "a", "b", "c", "i"}
        ):
            return ch
        # Chỉ xem 'a', 'i', 'e', 'o', 'u' viết thường là biến nếu xuất hiện cạnh toán tử/số
        if ch in {"o", "e", "u"}:
            return ch
        placeholders += 1
        return " <VAR> "

    with_vars = _TEMPLATE_SINGLE_VAR_RE.sub(_sub_var, with_nums)
    raw_tokens = _TEMPLATE_TOKEN_RE.findall(with_vars)
    tokens = [tok if tok in {"<NUM>", "<VAR>"} else tok.casefold() for tok in raw_tokens]
    return tokens, placeholders


def _parse_canonical_option_number(raw_opt: str) -> Fraction | None:
    """Chuyển phương án số / phân số / phần trăm về Fraction chuẩn để bắt trùng giá trị."""
    cleaned = _OPT_PREFIX_RE.sub("", str(raw_opt or "")).strip()
    if cleaned.startswith("$$") and cleaned.endswith("$$") and len(cleaned) > 4:
        cleaned = cleaned[2:-2].strip()
    elif cleaned.startswith("$") and cleaned.endswith("$") and len(cleaned) > 2:
        cleaned = cleaned[1:-1].strip()
    elif cleaned.startswith(r"\(") and cleaned.endswith(r"\)") and len(cleaned) > 4:
        cleaned = cleaned[2:-2].strip()
    cleaned = cleaned.replace("\u2212", "-").replace("{,}", ".").strip()
    if not cleaned:
        return None
    m_frac = _LATEX_FRAC_RE.match(cleaned)
    if m_frac:
        sign_str, num_str, den_str = m_frac.groups()
        try:
            num = Fraction(num_str.replace(",", "."))
            den = Fraction(den_str.replace(",", "."))
            if den == 0:
                return None
            val = num / den
            return -val if sign_str == "-" else val
        except (ValueError, ZeroDivisionError):
            return None
    m_plain_frac = _PLAIN_FRAC_RE.match(cleaned)
    if m_plain_frac:
        try:
            den_int = int(m_plain_frac.group(2))
            if den_int == 0:
                return None
            return Fraction(int(m_plain_frac.group(1)), den_int)
        except ValueError:
            return None
    m_num = _PLAIN_NUM_RE.match(cleaned)
    if m_num:
        num_str, pct = m_num.groups()
        try:
            val = Fraction(num_str.replace(",", "."))
            return val / 100 if pct == "%" else val
        except ValueError:
            return None
    return None


def _normalize_option_text(raw_opt: str) -> str:
    cleaned = _OPT_PREFIX_RE.sub("", unicodedata.normalize("NFC", str(raw_opt or ""))).strip()
    cleaned = cleaned.replace("$", "").replace(r"\(", "").replace(r"\)", "")
    return option_text_key(cleaned)


def _detect_multiple_valid_options(question: dict[str, Any], qtype: str) -> tuple[int, int] | None:
    """Phát hiện 2 phương án MCQ trùng nội dung/giá trị số hoặc cùng được đối chiếu đánh là đúng."""
    if qtype != "mcq":
        return None
    options = question.get("options")
    if not isinstance(options, list) or len(options) < 2:
        return None
    seen_text: dict[str, int] = {}
    seen_num: dict[Fraction, int] = {}
    for opt_idx, raw_opt in enumerate(options):
        if not isinstance(raw_opt, str) or not raw_opt.strip():
            continue
        norm_text = _normalize_option_text(raw_opt)
        if norm_text:
            if norm_text in seen_text:
                return seen_text[norm_text], opt_idx
            seen_text[norm_text] = opt_idx
        canon_num = _parse_canonical_option_number(raw_opt)
        if canon_num is not None:
            if canon_num in seen_num:
                return seen_num[canon_num], opt_idx
            seen_num[canon_num] = opt_idx
    ind = question.get("independentCheck")
    if isinstance(ind, dict) and isinstance(ind.get("optionVerdicts"), list):
        correct_indices: list[int] = []
        for v_idx, verdict in enumerate(ind["optionVerdicts"]):
            if verdict is True:
                correct_indices.append(v_idx)
            elif isinstance(verdict, str):
                low = verdict.strip().casefold()
                if low in {"correct", "true", "đúng", "dung"} or low.startswith(
                    ("đúng", "correct")
                ):
                    correct_indices.append(v_idx)
        if len(correct_indices) >= 2:
            return correct_indices[0], correct_indices[1]
    return None


def _rich_doc_has_visual(node: Any, depth: int = 0) -> bool:
    if not isinstance(node, dict) or depth > 64:
        return False
    if node.get("type") in {"image", "table"}:
        return True
    children = node.get("content")
    if isinstance(children, list):
        return any(_rich_doc_has_visual(child, depth + 1) for child in children)
    return False


def _has_non_empty_audio(raw_audio: Any) -> bool:
    if isinstance(raw_audio, dict):
        return any(
            (isinstance(v, str) and bool(v.strip())) or (bool(v) and not isinstance(v, bool))
            for v in raw_audio.values()
        )
    if isinstance(raw_audio, list):
        return any(_has_non_empty_audio(item) for item in raw_audio)
    return False


def _has_rich_doc_content(node: Any) -> bool:
    if not isinstance(node, dict):
        return False
    return bool(" ".join(_walk_rich_text(node)).strip()) or _rich_doc_has_visual(node)


def _passage_item_has_content(item: Any) -> bool:
    if isinstance(item, str):
        return bool(item.strip())
    if isinstance(item, dict):
        if str(item.get("text") or item.get("content") or "").strip():
            return True
        if _has_rich_doc_content(item.get("richDoc")) or _has_rich_doc_content(
            item.get("passageRichDoc")
        ):
            return True
        if _has_non_empty_audio(item.get("audio")) or _has_non_empty_audio(
            item.get("passageAudio")
        ):
            return True
    return False


def _exam_has_passages(exam: dict[str, Any]) -> bool:
    if _has_non_empty_audio(exam.get("audio")):
        return True
    raw = exam.get("passages")
    if isinstance(raw, list):
        return any(_passage_item_has_content(item) for item in raw)
    if isinstance(raw, dict):
        return any(_passage_item_has_content(val) for val in raw.values())
    return False


def _exam_has_docs(exam: dict[str, Any]) -> bool:
    raw = exam.get("docs")
    if not isinstance(raw, list):
        return False
    for doc in raw:
        if isinstance(doc, dict):
            if str(doc.get("text") or doc.get("content") or "").strip():
                return True
            pages = doc.get("pages")
            if isinstance(pages, list) and any(
                isinstance(p, dict) and str(p.get("text") or "").strip() for p in pages
            ):
                return True
        elif isinstance(doc, str) and doc.strip():
            return True
    return False


def _detect_missing_premise(question: dict[str, Any], exam: dict[str, Any]) -> str | None:
    """Rà soát dấu hiệu thiếu giả thiết (mất hình/bảng/ngữ liệu hoặc thiếu dữ kiện định lượng)."""
    stem = _stem_text(question).strip()
    if not stem:
        return None
    has_tables = isinstance(question.get("tables"), list) and len(question["tables"]) > 0
    has_figures = isinstance(question.get("figures"), list) and len(question["figures"]) > 0
    raw_exam_data = exam.get("data")
    has_exam_data = (isinstance(raw_exam_data, list) and len(raw_exam_data) > 0) or (
        isinstance(raw_exam_data, dict) and len(raw_exam_data) > 0
    )
    has_exam_visual = any(
        isinstance(exam.get(k), list) and len(exam[k]) > 0 for k in ("figures", "tables", "images")
    )
    has_visual = bool(
        question.get("figure")
        or has_figures
        or question.get("image")
        or question.get("images")
        or question.get("table")
        or has_tables
        or question.get("dataLinked")
        or has_exam_data
        or has_exam_visual
        or _rich_doc_has_visual(question.get("richDoc"))
        or _rich_doc_has_visual(question.get("stemDoc"))
        or _rich_doc_has_visual(question.get("passageRichDoc"))
    )
    raw_quote = exam.get("quote")
    has_exam_quote = (
        isinstance(raw_quote, dict) and bool(str(raw_quote.get("text") or "").strip())
    ) or (isinstance(raw_quote, str) and bool(raw_quote.strip()))
    has_passage = bool(
        question.get("passageId")
        or question.get("passageText")
        or _has_rich_doc_content(question.get("passageRichDoc"))
        or _has_non_empty_audio(question.get("passageAudio"))
        or _has_non_empty_audio(question.get("audio"))
        or _has_non_empty_audio(exam.get("audio"))
        or question.get("groupId")
        or has_exam_quote
        or _exam_has_passages(exam)
        or _exam_has_docs(exam)
    )
    if _DANGLING_VISUAL_REF_RE.search(stem) and not has_visual and not has_passage:
        return "đề bài nhắc tới hình vẽ/đồ thị/bảng nhưng không đính kèm hình hay bảng dữ kiện"
    if _DANGLING_PASSAGE_REF_RE.search(stem) and not has_passage:
        return "đề bài nhắc tới ngữ liệu/đoạn văn trên nhưng chưa gắn đoạn ngữ liệu"
    if has_visual or has_passage:
        return None

    # Kiểm câu Toán định lượng (Oxyz / hình không gian / xác suất) thiếu hoàn toàn dữ kiện
    has_quant_data = bool(_HAS_COORD_OR_EQ_RE.search(stem))
    if not has_quant_data:
        if _OXYZ_ASK_RE.search(stem) and re.search(
            r"\b(?:tính|tìm|xác\s+định)\b", stem, re.IGNORECASE
        ):
            return (
                "bài toán Oxyz yêu cầu tính/tìm nhưng thiếu tọa độ điểm "
                "hoặc phương trình mặt phẳng/đường thẳng"
            )
        if _SPATIAL_GEOM_ASK_RE.search(stem):
            return (
                "bài toán hình học không gian yêu cầu tính đại lượng "
                "nhưng thiếu độ dài cạnh, góc hoặc chiều cao"
            )
        if _PROB_ASK_RE.search(stem):
            return (
                "bài toán xác suất yêu cầu tính xác suất "
                "nhưng thiếu số liệu, số phần tử hoặc xác suất thành phần"
            )
    return None


def analyze_exam(exam: dict[str, Any]) -> dict[str, Any]:
    """Phân tích chất lượng đề thi trong bộ nhớ, thời gian chạy mục tiêu <20ms."""
    raw_questions = exam.get("questions")
    questions: list[dict[str, Any]] = (
        [q for q in raw_questions if isinstance(q, dict)] if isinstance(raw_questions, list) else []
    )
    total_questions = len(questions)

    raw_target = exam.get("targetPoints")
    target_points = (
        float(raw_target)
        if isinstance(raw_target, (int, float))
        and not isinstance(raw_target, bool)
        and math.isfinite(raw_target)
        and raw_target > 0
        else 10.0
    )
    exam_minutes = _parse_exam_minutes(exam)
    raw_groups = exam_choice_groups(questions, exam.get("matrix"))
    groups = [group.casefold() for group in raw_groups]
    points = [_parse_points(question) for question in questions]
    track_points: dict[str, list[float]] = {}
    for group, pts in zip(groups, points, strict=True):
        if group:
            track_points.setdefault(group, []).append(pts)
    primary_track = max(
        track_points,
        key=lambda group: (round(math.fsum(track_points[group]), 4), len(track_points[group])),
        default=None,
    )

    level_counts = [0, 0, 0, 0]
    level_points = [0.0, 0.0, 0.0, 0.0]
    type_counts: dict[str, int] = {k: 0 for k in TYPE_LABELS}
    type_points: dict[str, float] = {k: 0.0 for k in TYPE_LABELS}

    answer_counts = {"A": 0, "B": 0, "C": 0, "D": 0}
    mcq_letter_sequence: list[tuple[int, str]] = []

    effective_points: list[float] = []
    estimated_minutes = 0.0
    approved_count = 0
    issues: list[dict[str, Any]] = []
    token_sets: list[set[str]] = []
    exact_stems: list[str] = []
    skeleton_data: list[tuple[list[str], int]] = []
    qtypes: list[str] = []
    question_ids: list[str] = []

    doc_names_by_id = _doc_names_map(exam)
    strict_teacher_only = exam.get("strictTeacherOnly") is True
    has_attached_docs = _exam_has_docs(exam) or (
        isinstance(exam.get("docs"), list)
        and any(
            isinstance(doc, dict)
            and bool(str(doc.get("id") or doc.get("name") or doc.get("title") or "").strip())
            for doc in exam["docs"]
        )
    )
    cited_questions = 0
    uncited_questions = 0
    source_buckets: dict[str, dict[str, Any]] = {}
    exam_subject = str(exam.get("subject") or "")

    for idx, (q, group, pts) in enumerate(zip(questions, groups, points, strict=True)):
        qtype = _normalize_qtype(q)
        level = _normalize_level(q)
        q_id = str(q.get("id") or f"q-{idx + 1}")
        q_num = idx + 1
        qtypes.append(qtype)
        question_ids.append(q_id)
        if not group or group == primary_track:
            effective_points.append(pts)
            level_counts[level] += 1
            level_points[level] += pts
            type_counts[qtype] += 1
            type_points[qtype] += pts
            estimated_minutes += ESTIMATED_MINUTES_BY_TYPE_LEVEL[qtype][level]

        q_is_approved = _is_approved(q)
        if q_is_approved:
            approved_count += 1

        has_ans, mcq_idx = _has_valid_answer(q, qtype)
        if qtype == "mcq":
            raw_options = q.get("options")
            opt_list = raw_options if isinstance(raw_options, list) else []
            for letter in MCQ_LETTERS[4 : len(opt_list)]:
                answer_counts.setdefault(letter, 0)
            selected_idx = _mcq_selected_index(q)
            selected_is_empty = (
                q.get("answerKnown") is not False
                and selected_idx is not None
                and (
                    selected_idx >= len(opt_list) or str(opt_list[selected_idx] or "").strip() == ""
                )
            )
            if not has_ans:
                if selected_is_empty:
                    issues.append(
                        {
                            "severity": "error",
                            "code": "empty_selected_option",
                            "message": (
                                f"Câu {q_num}: Phương án đang chọn làm đáp án bị trống nội dung."
                            ),
                            "questionIndex": idx,
                            "questionNumber": q_num,
                            "questionId": q_id,
                            "suggestion": (
                                "Nhập nội dung cho phương án đang chọn làm đáp án "
                                "hoặc chọn lại phương án khác."
                            ),
                        }
                    )
                else:
                    issues.append(
                        {
                            "severity": "error",
                            "code": "missing_answer",
                            "message": f"Câu {q_num} chưa có đáp án đúng.",
                            "questionIndex": idx,
                            "questionNumber": q_num,
                            "questionId": q_id,
                            "suggestion": "Chọn phương án đáp án đúng cho câu trắc nghiệm này.",
                        }
                    )
            elif mcq_idx is not None:
                letter = MCQ_LETTERS[mcq_idx]
                answer_counts[letter] += 1
                mcq_letter_sequence.append((idx, letter))

            non_empty_opts = sum(1 for opt in opt_list if str(opt or "").strip())
            expected_opts = max(2, len(opt_list))
            if non_empty_opts < expected_opts:
                issues.append(
                    {
                        "severity": "warn",
                        "code": "incomplete_options",
                        "message": (
                            f"Câu {q_num} mới có {non_empty_opts}/{expected_opts} "
                            "phương án có nội dung."
                        ),
                        "questionIndex": idx,
                        "questionNumber": q_num,
                        "questionId": q_id,
                        "suggestion": "Điền đầy đủ nội dung cho các phương án còn trống.",
                    }
                )
        elif not has_ans:
            issues.append(
                {
                    "severity": "error" if qtype != "essay" else "warn",
                    "code": "missing_answer" if qtype != "essay" else "missing_rubric",
                    "message": (
                        f"Câu {q_num} chưa có đáp án đúng."
                        if qtype != "essay"
                        else f"Câu {q_num} (Tự luận) chưa có barem hoặc lời giải mẫu."
                    ),
                    "questionIndex": idx,
                    "questionNumber": q_num,
                    "questionId": q_id,
                    "suggestion": (
                        "Nhập hoặc xác nhận đáp án đúng cho câu hỏi này."
                        if qtype != "essay"
                        else "Bổ sung barem chấm điểm từng ý hoặc lời giải mẫu cho câu tự luận."
                    ),
                }
            )

        expl_txt = _explanation_text(q)
        if not expl_txt and qtype != "essay":
            issues.append(
                {
                    "severity": "warn",
                    "code": "missing_explanation",
                    "message": f"Câu {q_num} chưa có lời giải chi tiết.",
                    "questionIndex": idx,
                    "questionNumber": q_num,
                    "questionId": q_id,
                    "suggestion": "Bổ sung lời giải ngắn gọn để hỗ trợ đối chiếu và chấm bài.",
                }
            )

        math_err = _question_math_error(q)
        if math_err is not None:
            issues.append(
                {
                    "severity": "error",
                    "code": "math_syntax_error",
                    "message": f"Câu {q_num}: {math_err}",
                    "questionIndex": idx,
                    "questionNumber": q_num,
                    "questionId": q_id,
                    "suggestion": (
                        "Kiểm tra lại dấu mở/đóng công thức $, ngoặc nhọn {} và lệnh LaTeX."
                    ),
                }
            )

        dup_opt_pair = _detect_multiple_valid_options(q, qtype)
        if dup_opt_pair is not None:
            opt_a, opt_b = dup_opt_pair
            lbl_a = MCQ_LETTERS[opt_a] if opt_a < len(MCQ_LETTERS) else str(opt_a + 1)
            lbl_b = MCQ_LETTERS[opt_b] if opt_b < len(MCQ_LETTERS) else str(opt_b + 1)
            issues.append(
                {
                    "severity": "error",
                    "code": "multiple_valid_options",
                    "message": (
                        f"Câu {q_num}: Phương án {lbl_a} và {lbl_b} trùng nội dung/giá trị "
                        "hoặc cùng được nhận định đúng (nguy cơ có từ 2 đáp án hợp lý)."
                    ),
                    "questionIndex": idx,
                    "questionNumber": q_num,
                    "questionId": q_id,
                    "optionIndices": [opt_a, opt_b],
                    "suggestion": (
                        f"Chỉnh sửa phương án {lbl_a} hoặc {lbl_b} để tránh trùng giá trị "
                        "và bảo đảm chỉ có một đáp án đúng."
                    ),
                }
            )

        premise_warn = _detect_missing_premise(q, exam)
        if premise_warn is not None:
            issues.append(
                {
                    "severity": "warn",
                    "code": "missing_premise",
                    "message": f"Câu {q_num}: Nghi thiếu giả thiết ({premise_warn}).",
                    "questionIndex": idx,
                    "questionNumber": q_num,
                    "questionId": q_id,
                    "suggestion": (
                        "Bổ sung đầy đủ số liệu, hình vẽ, bảng hoặc ngữ liệu đi kèm vào câu hỏi."
                    ),
                }
            )

        stem_txt = _stem_text(q)

        # Kiểm tra độ phủ nguồn trích dẫn cho câu hỏi.
        q_sources = _extract_question_sources(q, doc_names_by_id)
        if q_sources:
            cited_questions += 1
            for src_id, src_label in q_sources:
                bucket_key = src_id.casefold()
                bucket = source_buckets.setdefault(
                    bucket_key,
                    {
                        "sourceId": src_id,
                        "label": src_label,
                        "count": 0,
                        "questionNumbers": [],
                    },
                )
                bucket["count"] += 1
                bucket["questionNumbers"].append(q_num)
        else:
            uncited_questions += 1
            if strict_teacher_only:
                issues.append(
                    {
                        "severity": "error",
                        "code": "missing_source_citation",
                        "message": (
                            f"Câu {q_num} chưa gắn trích dẫn nguồn tài liệu giáo viên "
                            "khi đang bật chế độ chỉ bám nguồn."
                        ),
                        "questionIndex": idx,
                        "questionNumber": q_num,
                        "questionId": q_id,
                        "suggestion": (
                            "Gắn nguồn tài liệu (tên tài liệu và số trang) cho câu hỏi "
                            "hoặc tắt chế độ chỉ bám nguồn."
                        ),
                    }
                )
            elif has_attached_docs:
                issues.append(
                    {
                        "severity": "info",
                        "code": "missing_source_citation",
                        "message": (
                            f"Câu {q_num} chưa gắn trích dẫn trang/mục từ tài liệu đính kèm."
                        ),
                        "questionIndex": idx,
                        "questionNumber": q_num,
                        "questionId": q_id,
                        "suggestion": (
                            "Gắn tên tài liệu và số trang căn cứ để giáo viên tiện đối chiếu."
                        ),
                    }
                )

        # Tích hợp nhẹ BE04: kiểm tra động từ/thao tác suy luận trên câu chưa duyệt.
        if not q_is_approved and stem_txt.strip() and q.get("level") is not None:
            cog_check = assess_cognitive_level(
                {**q, "type": qtype, "stem": stem_txt, "explanation": expl_txt},
                subject=exam_subject,
                declared_level=level,
                scale=4,
            )
            if not cog_check.get("aligned", True) and cog_check.get("reason"):
                issues.append(
                    {
                        "severity": "info",
                        "code": "cognitive_verb_mismatch",
                        "message": f"Câu {q_num}: {cog_check['reason']}",
                        "questionIndex": idx,
                        "questionNumber": q_num,
                        "questionId": q_id,
                        "declaredLevel": cog_check["declaredLevel"],
                        "suggestedLevel": cog_check["suggestedLevel"],
                        "sharedVerb": cog_check.get("sharedVerb"),
                        "suggestion": (
                            f"Cân nhắc điều chỉnh mức câu về '{cog_check['suggestedLevelName']}' "
                            "hoặc bổ sung các bước suy luận tương ứng trong lời giải."
                        ),
                    }
                )

        token_sets.append(_normalize_vietnamese_tokens(stem_txt))
        exact_stems.append(_normalize_exact_stem(stem_txt))
        skeleton_data.append(_template_skeleton_tokens(stem_txt))

    effective_question_count = len(effective_points)
    total_points_rounded = round(math.fsum(effective_points), 4)
    points_delta = round(total_points_rounded - target_points, 4)
    estimated_minutes_rounded = round(estimated_minutes, 1)

    if total_questions == 0:
        issues.append(
            {
                "severity": "error",
                "code": "empty_exam",
                "message": "Đề thi chưa có câu hỏi nào.",
            }
        )
    elif abs(points_delta) > 1e-6:
        issues.append(
            {
                "severity": "error",
                "code": "points_mismatch",
                "message": (
                    f"Tổng điểm hiện tại là {total_points_rounded:g}đ, "
                    f"lệch {points_delta:+g}đ so với mục tiêu {target_points:g}đ."
                ),
            }
        )

    matrix_balance, balance_issue = _compute_matrix_balance(
        exam=exam,
        questions=questions,
        groups=groups,
        raw_groups=raw_groups,
        points=points,
        primary_track=primary_track,
        level_counts=level_counts,
        level_points=level_points,
        effective_question_count=effective_question_count,
        total_points_rounded=total_points_rounded,
    )
    if balance_issue is not None:
        issues.append(balance_issue)

    source_coverage = {
        "totalQuestions": total_questions,
        "citedQuestions": cited_questions,
        "uncitedQuestions": uncited_questions,
        "coveragePercent": round((cited_questions / total_questions) * 100, 1)
        if total_questions
        else 0.0,
        "bySource": [
            {
                "sourceId": bucket["sourceId"],
                "label": bucket["label"],
                "count": bucket["count"],
                "percent": round((bucket["count"] / total_questions) * 100, 1)
                if total_questions
                else 0.0,
                "questionNumbers": bucket["questionNumbers"],
            }
            for bucket in source_buckets.values()
        ],
    }

    # Phân bố đáp án MCQ và phát hiện chuỗi lặp liên tiếp
    total_mcq = len(mcq_letter_sequence)
    max_streak = 0
    streak_questions: list[int] = []
    if mcq_letter_sequence:
        cur_letter = mcq_letter_sequence[0][1]
        cur_indices = [mcq_letter_sequence[0][0]]
        for q_idx, letter in mcq_letter_sequence[1:]:
            if letter == cur_letter:
                cur_indices.append(q_idx)
            else:
                if len(cur_indices) > max_streak:
                    max_streak = len(cur_indices)
                    streak_questions = list(cur_indices)
                cur_letter = letter
                cur_indices = [q_idx]
        if len(cur_indices) > max_streak:
            max_streak = len(cur_indices)
            streak_questions = list(cur_indices)

    max_ratio = (max(answer_counts.values()) / total_mcq) if total_mcq > 0 else 0.0
    imbalanced = bool((total_mcq >= 4 and max_ratio > 0.45) or max_streak >= 3)
    if imbalanced:
        reasons: list[str] = []
        if total_mcq >= 4 and max_ratio > 0.45:
            top_letter = max(answer_counts, key=lambda k: answer_counts[k])
            reasons.append(f"đáp án {top_letter} chiếm {round(max_ratio * 100, 1)}% (>45%)")
        if max_streak >= 3:
            labels = ", ".join(f"Câu {i + 1}" for i in streak_questions)
            reasons.append(f"lặp liên tiếp {max_streak} câu ({labels})")
        issues.append(
            {
                "severity": "warn",
                "code": "answer_imbalance",
                "message": "Phân bố đáp án trắc nghiệm bị lệch: " + "; ".join(reasons) + ".",
            }
        )

    # Kiểm lệch thời lượng > 30%
    if (
        total_questions > 0
        and exam_minutes > 0
        and abs(estimated_minutes_rounded - exam_minutes) / exam_minutes > 0.30
    ):
        issues.append(
            {
                "severity": "warn",
                "code": "duration_mismatch",
                "message": (
                    f"Thời lượng ước tính (~{estimated_minutes_rounded:g} phút) "
                    f"lệch hơn 30% so với thời gian làm bài ({exam_minutes:g} phút)."
                ),
            }
        )

    # Phát hiện câu trùng nguyên văn, tương đồng cao và đổi số cùng mẫu (<NUM>/<VAR>)
    max_duplicate_issues = 15
    duplicates: list[dict[str, Any]] = []
    for i in range(total_questions):
        s1 = token_sets[i]
        exact_i = exact_stems[i]
        if len(s1) < 2 and not exact_i:
            continue
        sk1, ph1 = skeleton_data[i]
        for j in range(i + 1, total_questions):
            s2 = token_sets[j]
            match_type: str | None = None
            sim_score = 0.0
            if exact_i and exact_i == exact_stems[j]:
                match_type = "exact"
                sim_score = 1.0
            else:
                if len(s1) < 2 or len(s2) < 2:
                    continue
                union_len = len(s1 | s2)
                if union_len == 0:
                    continue
                raw_sim = len(s1 & s2) / union_len
                same_type = qtypes[i] == qtypes[j]
                sim_score = raw_sim
                sk_sim = 0.0
                sk2, ph2 = skeleton_data[j]
                if same_type and ph1 >= 1 and ph2 >= 1 and len(sk1) >= 5 and len(sk2) >= 5:
                    len_ratio = min(len(sk1), len(sk2)) / max(len(sk1), len(sk2))
                    if len_ratio >= 0.75:
                        sk_sim = SequenceMatcher(None, sk1, sk2, autojunk=False).ratio()
                if sk_sim >= 0.82 and (
                    raw_sim < 0.65 or (sk_sim >= 0.88 and sk_sim > raw_sim + 0.05)
                ):
                    match_type = "template_clone"
                    sim_score = sk_sim
                elif raw_sim >= 0.85 or (same_type and raw_sim >= 0.65):
                    match_type = "near_duplicate"
                    sim_score = raw_sim

            if match_type is not None:
                sim_rounded = round(sim_score, 4)
                duplicates.append(
                    {
                        "q1Index": i,
                        "q2Index": j,
                        "q1Id": question_ids[i],
                        "q2Id": question_ids[j],
                        "matchType": match_type,
                        "similarity": sim_rounded,
                    }
                )
                if len(duplicates) <= max_duplicate_issues:
                    if match_type == "exact":
                        kind_msg = "trùng nguyên văn"
                    elif match_type == "template_clone":
                        kind_msg = "trùng mẫu đổi số (<NUM>/<VAR>)"
                    else:
                        kind_msg = "có độ tương đồng cao"
                    issues.append(
                        {
                            "severity": "warn",
                            "code": "duplicate_question",
                            "matchType": match_type,
                            "q1Id": question_ids[i],
                            "q2Id": question_ids[j],
                            "message": (
                                f"Câu {i + 1} và Câu {j + 1} {kind_msg} "
                                f"({round(sim_rounded * 100, 1)}%)."
                            ),
                            "questionIndex": j,
                            "questionNumber": j + 1,
                            "questionId": question_ids[j],
                            "suggestion": (
                                f"Chỉnh sửa hoặc thay thế Câu {j + 1} để tránh trùng lặp nội dung "
                                f"với Câu {i + 1}."
                            ),
                        }
                    )
    if len(duplicates) > max_duplicate_issues:
        extra_pairs = len(duplicates) - max_duplicate_issues
        issues.append(
            {
                "severity": "warn",
                "code": "duplicate_question_summary",
                "message": (
                    f"Còn thêm {extra_pairs} cặp câu hỏi có độ tương đồng cao khác "
                    f"(tổng cộng {len(duplicates)} cặp)."
                ),
            }
        )

    level_distribution = [
        {
            "level": lv,
            "label": LEVEL_LABELS[lv],
            "count": level_counts[lv],
            "points": round(level_points[lv], 4),
            "percent": round((level_counts[lv] / effective_question_count) * 100, 1)
            if effective_question_count
            else 0.0,
        }
        for lv in range(4)
    ]

    type_distribution = [
        {
            "type": qtype,
            "label": label,
            "count": type_counts[qtype],
            "points": round(type_points[qtype], 4),
            "percent": round((type_counts[qtype] / effective_question_count) * 100, 1)
            if effective_question_count
            else 0.0,
        }
        for qtype, label in TYPE_LABELS.items()
    ]

    answer_distribution = {
        **answer_counts,
        "totalMcq": total_mcq,
        "maxStreak": max_streak,
        "streakQuestions": streak_questions,
        "imbalanced": imbalanced,
    }

    if total_questions == 0:
        readiness_score = 0
    else:
        score = 100
        for issue in issues:
            sev = issue["severity"]
            if sev == "error":
                score -= 15
            elif sev in {"warn", "warning"}:
                score -= 5
        readiness_score = max(0, min(100, score))

    return {
        "readinessScore": readiness_score,
        "totalQuestions": total_questions,
        "totalPoints": total_points_rounded,
        "targetPoints": target_points,
        "pointsDelta": points_delta,
        "estimatedMinutes": estimated_minutes_rounded,
        "examMinutes": int(exam_minutes) if exam_minutes.is_integer() else exam_minutes,
        "approvedCount": approved_count,
        "levelDistribution": level_distribution,
        "typeDistribution": type_distribution,
        "answerDistribution": answer_distribution,
        "matrixBalance": matrix_balance,
        "sourceCoverage": source_coverage,
        "duplicates": duplicates,
        "issues": issues,
    }


def register_exam_analytics_routes(app: FastAPI) -> None:
    """Đăng ký tuyến `POST /api/exams/analyze` trên FastAPI."""

    @app.post("/api/exams/analyze")
    def analyze_exam_endpoint(payload: AnalyzeExamRequest) -> dict[str, Any]:
        return analyze_exam(payload.exam.model_dump())
