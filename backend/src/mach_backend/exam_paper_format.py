"""Chuẩn hóa cấu hình thể thức đề thi trường học Việt Nam cho Word, PDF, HTML, LaTeX và OMR."""

from __future__ import annotations

import math
import unicodedata
from typing import Any

from mach_backend.ai_contract import normalize_question_type, strip_option_label_prefix
from mach_backend.ai_questions import saved_answer, saved_answer_label

EXAM_PAPER_PRESETS: dict[str, dict[str, Any]] = {
    "classic": {
        "id": "classic",
        "label": "Cơ bản (Mặc định cũ)",
        "font_size": 15.0,
        "line_height": None,
        "justify": False,
        "margins_mm": None,
        "auto_official": False,
        "part_grouping": "none",
        "part_numbering": "continuous",
        "show_score_box": False,
        "write_on_paper": False,
        "show_page_count": False,
        "show_end_marker_html": False,
        "show_exam_rule_note": False,
        "show_running_footer": False,
        "show_answer_summary": False,
        "show_signature_block": False,
        "default_official_label": "ĐỀ KIỂM TRA",
        "default_rule_note": "",
    },
    "bgd_thpt_2025": {
        "id": "bgd_thpt_2025",
        "label": "Chuẩn THPT / TN THPT 2025 (TT 24/2024 & CV 7991)",
        "font_size": 12.0,
        "line_height": 1.18,
        "justify": True,
        "margins_mm": (18.0, 15.0, 18.0, 22.0),
        "auto_official": True,
        "part_grouping": "auto",
        "part_numbering": "per_part",
        "show_score_box": False,
        "write_on_paper": False,
        "show_page_count": True,
        "show_end_marker_html": True,
        "show_exam_rule_note": True,
        "show_running_footer": True,
        "show_answer_summary": True,
        "show_signature_block": False,
        "default_official_label": "ĐỀ CHÍNH THỨC",
        "default_rule_note": (
            "(Thí sinh không được sử dụng tài liệu. Cán bộ coi thi không giải thích gì thêm.)"
        ),
    },
    "school_periodic": {
        "id": "school_periodic",
        "label": "Kiểm tra định kỳ THCS / THPT tại Trường",
        "font_size": 12.0,
        "line_height": 1.2,
        "justify": True,
        "margins_mm": (18.0, 15.0, 18.0, 22.0),
        "auto_official": True,
        "part_grouping": "auto",
        "part_numbering": "per_part",
        "show_score_box": False,
        "write_on_paper": False,
        "show_page_count": True,
        "show_end_marker_html": True,
        "show_exam_rule_note": True,
        "show_running_footer": True,
        "show_answer_summary": True,
        "show_signature_block": False,
        "default_official_label": "ĐỀ CHÍNH THỨC",
        "default_rule_note": (
            "(Học sinh không được sử dụng tài liệu. Giám thị không giải thích gì thêm.)"
        ),
    },
    "primary_tt27": {
        "id": "primary_tt27",
        "label": "Kiểm tra Tiểu học (Thông tư 27/2020)",
        "font_size": 13.0,
        "line_height": 1.3,
        "justify": False,
        "margins_mm": (18.0, 15.0, 18.0, 20.0),
        "auto_official": True,
        "part_grouping": "auto",
        "part_numbering": "per_part",
        "show_score_box": True,
        "write_on_paper": True,
        "show_page_count": True,
        "show_end_marker_html": True,
        "show_exam_rule_note": False,
        "show_running_footer": True,
        "show_answer_summary": True,
        "show_signature_block": False,
        "default_official_label": "BÀI KIỂM TRA ĐỊNH KỲ",
        "default_rule_note": "",
    },
}

_PART_TYPE_TITLES: dict[str, str] = {
    "mcq": "Câu trắc nghiệm nhiều phương án lựa chọn",
    "truefalse": "Câu trắc nghiệm đúng sai",
    "short": "Câu trắc nghiệm trả lời ngắn",
    "essay": "Tự luận",
}


def _nfc(value: Any) -> str:
    return unicodedata.normalize("NFC", str(value or "")).strip()


def _pick_first_str(*values: Any) -> str:
    for val in values:
        if isinstance(val, str):
            text = _nfc(val)
            if text:
                return text
        elif isinstance(val, (int, float)) and not isinstance(val, bool) and math.isfinite(val):
            return str(val).strip()
    return ""


def _pick_bool(default: bool, *values: Any) -> bool:
    for val in values:
        if isinstance(val, bool):
            return val
    return default


def _roman(num: int) -> str:
    if num <= 0:
        return "I"
    table = (
        (1000, "M"),
        (900, "CM"),
        (500, "D"),
        (400, "CD"),
        (100, "C"),
        (90, "XC"),
        (50, "L"),
        (40, "XL"),
        (10, "X"),
        (9, "IX"),
        (5, "V"),
        (4, "IV"),
        (1, "I"),
    )
    out: list[str] = []
    rem = int(num)
    for val, sym in table:
        while rem >= val:
            out.append(sym)
            rem -= val
    return "".join(out)


def format_points_decimal_vi(value: int | float | None) -> str:
    """Định dạng điểm số tiếng Việt chuẩn (dùng dấu phẩy thập phân, tối đa 2 chữ số)."""
    if value is None or isinstance(value, bool):
        return ""
    try:
        num = float(value)
    except (TypeError, ValueError):
        return ""
    if not math.isfinite(num):
        return ""
    rounded = round(num, 2)
    if abs(rounded - round(rounded)) < 0.001:
        text = f"{int(round(rounded))}"
    elif abs(rounded * 10 - round(rounded * 10)) < 0.01:
        text = f"{rounded:.1f}"
    else:
        text = f"{rounded:.2f}".rstrip("0").rstrip(".")
    return f"{text.replace('.', ',')} điểm"


def resolve_exam_paper_config(
    exam: dict[str, Any],
    header_config: dict[str, Any] | None = None,
    *,
    total_pages: int | None = None,
) -> dict[str, Any]:
    """Hợp nhất cấu hình thể thức đề thi trường học, bảo toàn tương thích ngược bản `classic`."""
    raw_layout = exam.get("layout")
    layout: dict[str, Any] = raw_layout if isinstance(raw_layout, dict) else {}
    raw_hc = layout.get("headerConfig")
    layout_hc: dict[str, Any] = raw_hc if isinstance(raw_hc, dict) else {}
    hc: dict[str, Any] = dict(header_config) if isinstance(header_config, dict) else {}

    raw_preset = _pick_first_str(
        hc.get("examPreset"),
        layout_hc.get("examPreset"),
        layout.get("examPreset"),
        exam.get("examPreset"),
    ).lower()
    preset_key = raw_preset if raw_preset in EXAM_PAPER_PRESETS else "classic"
    preset = EXAM_PAPER_PRESETS[preset_key]

    explicit_official: bool | None = None
    for candidate in (
        hc.get("officialHeader"),
        layout_hc.get("officialHeader"),
        layout.get("officialHeader"),
    ):
        if isinstance(candidate, bool):
            explicit_official = candidate
            break

    suppress_admin = explicit_official is False
    if "department" in hc:
        dept = "" if suppress_admin else _nfc(hc.get("department"))
    elif "department" in layout_hc:
        dept = "" if suppress_admin else _nfc(layout_hc.get("department"))
    else:
        dept = "" if suppress_admin else _nfc(exam.get("department"))

    if "school" in hc:
        school = "" if suppress_admin else _nfc(hc.get("school"))
    elif "school" in layout_hc:
        school = "" if suppress_admin else _nfc(layout_hc.get("school"))
    else:
        school = "" if suppress_admin else _nfc(exam.get("school"))

    teacher_team = (
        ""
        if suppress_admin
        else _pick_first_str(
            hc.get("teacherTeam"),
            layout_hc.get("teacherTeam"),
            layout.get("teacherTeam"),
            exam.get("teacherTeam"),
        )
    )
    exam_period = _pick_first_str(
        hc.get("examPeriod"),
        layout_hc.get("examPeriod"),
        layout.get("examPeriod"),
        exam.get("examPeriod"),
    )
    academic_year = _pick_first_str(
        hc.get("academicYear"),
        layout_hc.get("academicYear"),
        layout.get("academicYear"),
        exam.get("academicYear"),
    )
    class_label = _pick_first_str(
        hc.get("classLabel"),
        layout_hc.get("classLabel"),
        exam.get("classLabel"),
        layout.get("classLabel"),
    )
    exam_date = _pick_first_str(
        hc.get("examDate"),
        layout_hc.get("examDate"),
        layout.get("examDate"),
        exam.get("examDate"),
    )
    variant_code = _pick_first_str(
        hc.get("variantCode") if "variantCode" in hc else None,
        exam.get("variantCode"),
        hc.get("examCode"),
        layout_hc.get("examCode"),
        layout.get("examCode"),
        exam.get("examCode"),
    )

    official = not suppress_admin and bool(
        (explicit_official is True)
        or preset["auto_official"]
        or dept
        or variant_code
        or teacher_team
        or exam_period
        or academic_year
    )

    # Cỡ chữ: classic giữ 15pt mặc định; preset trường học mặc định 12/13pt nếu chưa customFontSize
    raw_fs = hc.get("fontSize") if "fontSize" in hc else layout.get("fontSize")
    custom_fs = _pick_bool(
        False,
        hc.get("customFontSize"),
        layout_hc.get("customFontSize"),
        layout.get("customFontSize"),
    )
    font_size = float(preset["font_size"])
    if isinstance(raw_fs, (int, float)) and not isinstance(raw_fs, bool) and math.isfinite(raw_fs):
        candidate_fs = min(22.0, max(10.0, float(raw_fs)))
        if preset_key == "classic" or custom_fs or abs(candidate_fs - 15.0) > 0.05:
            font_size = candidate_fs

    raw_lh = hc.get("lineHeight") if "lineHeight" in hc else layout.get("lineHeight")
    line_height: float | None = preset["line_height"]
    if isinstance(raw_lh, (int, float)) and not isinstance(raw_lh, bool) and math.isfinite(raw_lh):
        line_height = min(2.5, max(1.0, float(raw_lh)))

    raw_justify = (
        hc.get("justifyText")
        if "justifyText" in hc
        else (
            layout_hc.get("justifyText")
            if "justifyText" in layout_hc
            else layout.get("justifyText")
        )
    )
    justify_text = _pick_bool(bool(preset["justify"]), raw_justify)

    part_grouping = _pick_first_str(
        hc.get("partGrouping"),
        layout_hc.get("partGrouping"),
        layout.get("partGrouping"),
    ).lower()
    if part_grouping not in {"auto", "none"}:
        part_grouping = str(preset["part_grouping"])

    part_numbering = _pick_first_str(
        hc.get("partNumbering"),
        layout_hc.get("partNumbering"),
        layout.get("partNumbering"),
    ).lower()
    if part_numbering not in {"per_part", "continuous"}:
        part_numbering = str(preset["part_numbering"])

    show_score_box = _pick_bool(
        bool(preset["show_score_box"]),
        hc.get("showScoreBox"),
        layout_hc.get("showScoreBox"),
        layout.get("showScoreBox"),
    )
    write_on_paper = _pick_bool(
        bool(preset["write_on_paper"]),
        hc.get("writeOnPaper"),
        layout_hc.get("writeOnPaper"),
        layout.get("writeOnPaper"),
    )
    show_page_count = _pick_bool(
        bool(preset["show_page_count"]),
        hc.get("showPageCount"),
        layout_hc.get("showPageCount"),
        layout.get("showPageCount"),
    )
    show_end_marker_html = _pick_bool(
        bool(preset["show_end_marker_html"]) or preset_key != "classic",
        hc.get("showEndMarker"),
        layout_hc.get("showEndMarker"),
        layout.get("showEndMarker"),
    )
    show_exam_rule_note = _pick_bool(
        bool(preset["show_exam_rule_note"]),
        hc.get("showExamRuleNote"),
        layout_hc.get("showExamRuleNote"),
        layout.get("showExamRuleNote"),
    )
    show_running_footer = _pick_bool(
        bool(preset["show_running_footer"]) or layout.get("showPageNumbers") is True,
        hc.get("showRunningFooter"),
        layout_hc.get("showRunningFooter"),
    )
    if layout.get("showPageNumbers") is False:
        show_running_footer = False

    teacher_clean_rubric = _pick_bool(
        False,
        hc.get("teacherCleanRubric"),
        layout_hc.get("teacherCleanRubric"),
        layout.get("teacherCleanRubric"),
    )
    show_answer_summary = _pick_bool(
        bool(preset["show_answer_summary"]),
        hc.get("showAnswerSummaryTable"),
        layout_hc.get("showAnswerSummaryTable"),
        layout.get("showAnswerSummaryTable"),
    )
    show_signature_block = _pick_bool(
        bool(preset["show_signature_block"]),
        hc.get("showSignatureBlock"),
        layout_hc.get("showSignatureBlock"),
        layout.get("showSignatureBlock"),
    )
    author_teacher = _pick_first_str(
        hc.get("authorTeacher"),
        layout_hc.get("authorTeacher"),
        layout.get("authorTeacher"),
    )
    head_teacher = _pick_first_str(
        hc.get("headTeacher"),
        layout_hc.get("headTeacher"),
        layout.get("headTeacher"),
    )

    wf = _nfc(exam.get("workflowStatus")).lower()
    raw_official_lbl = _pick_first_str(
        hc.get("officialLabel"),
        layout_hc.get("officialLabel"),
        layout.get("officialLabel"),
    )
    if raw_official_lbl:
        official_label = raw_official_lbl
    elif exam.get("sample"):
        official_label = "ĐỀ THAM KHẢO" if preset_key != "classic" else ""
    elif wf == "draft":
        official_label = "ĐỀ ĐỀ XUẤT" if preset_key != "classic" else ""
    elif preset_key != "classic":
        official_label = str(preset["default_official_label"])
    else:
        official_label = ""

    rule_note = _pick_first_str(
        hc.get("endNote"),
        layout_hc.get("endNote"),
        layout.get("endNote"),
    ) or str(preset["default_rule_note"])

    custom_margins = any(
        key in layout
        and not isinstance(layout.get(key), bool)
        and isinstance(layout.get(key), (int, float))
        for key in ("marginTop", "marginRight", "marginBottom", "marginLeft")
    )
    default_margins = None if custom_margins else preset["margins_mm"]

    return {
        "preset": preset_key,
        "preset_label": preset["label"],
        "official": official,
        "suppress_admin": suppress_admin,
        "department": dept,
        "school": school,
        "teacher_team": teacher_team,
        "exam_period": exam_period,
        "academic_year": academic_year,
        "class_label": class_label,
        "exam_date": exam_date,
        "official_label": official_label,
        "variant_code": variant_code,
        "font_size": font_size,
        "line_height": line_height,
        "justify_text": justify_text,
        "default_margins_mm": default_margins,
        "part_grouping": part_grouping,
        "part_numbering": part_numbering,
        "show_score_box": show_score_box,
        "write_on_paper": write_on_paper,
        "show_page_count": show_page_count,
        "total_pages": total_pages if isinstance(total_pages, int) and total_pages >= 1 else None,
        "show_end_marker_html": show_end_marker_html,
        "show_exam_rule_note": show_exam_rule_note,
        "rule_note": rule_note,
        "show_running_footer": show_running_footer,
        "teacher_clean_rubric": teacher_clean_rubric,
        "show_answer_summary": show_answer_summary,
        "show_signature_block": show_signature_block,
        "author_teacher": author_teacher,
        "head_teacher": head_teacher,
        "explicit_official": explicit_official,
    }


def effective_page_geometry(
    layout: dict[str, Any] | None,
    cfg: dict[str, Any] | None,
    base_geometry_fn: Any,
) -> tuple[float, float, list[float], str]:
    """Lấy kích thước và lề trang thực tế theo preset nếu người dùng chưa đặt lề tùy chỉnh."""
    merged_layout = dict(layout) if isinstance(layout, dict) else {}
    if isinstance(cfg, dict) and cfg.get("preset") and not merged_layout.get("examPreset"):
        merged_layout["examPreset"] = cfg["preset"]
    width, height, margins, page_color = base_geometry_fn(merged_layout)
    override = cfg.get("default_margins_mm") if isinstance(cfg, dict) else None
    if isinstance(override, (tuple, list)) and len(override) == 4:
        margins = [float(x) for x in override]
    return width, height, margins, page_color


def _part_instruction(
    q_type: str,
    start_num: int,
    end_num: int,
    *,
    write_on_paper: bool,
    preset: str,
) -> str:
    if q_type == "mcq":
        span = (
            f"Thí sinh trả lời từ câu {start_num} đến câu {end_num}."
            if end_num > start_num
            else f"Thí sinh trả lời câu {start_num}."
        )
        return f"{span} Mỗi câu hỏi thí sinh chỉ chọn một phương án."
    if q_type == "truefalse":
        span = (
            f"Thí sinh trả lời từ câu {start_num} đến câu {end_num}."
            if end_num > start_num
            else f"Thí sinh trả lời câu {start_num}."
        )
        tail = (
            "Trong mỗi ý a), b), c), d), ghi Đ (đúng) hoặc S (sai) "
            "vào ô [\u2060\u00a0\u00a0\u2060]."
            if preset == "primary_tt27" or write_on_paper
            else "Trong mỗi ý a), b), c), d) ở mỗi câu, thí sinh chọn đúng hoặc sai."
        )
        return f"{span} {tail}"
    if q_type == "short":
        span = (
            f"Thí sinh trả lời từ câu {start_num} đến câu {end_num}."
            if end_num > start_num
            else f"Thí sinh trả lời câu {start_num}."
        )
        return (
            f"{span} Thí sinh viết đáp số vào chỗ trống trên đề."
            if write_on_paper
            else f"{span} Thí sinh ghi kết quả ngắn gọn vào phiếu trả lời."
        )
    return (
        "Thí sinh trình bày lời giải chi tiết vào phần trống dưới mỗi bài."
        if write_on_paper
        else "Thí sinh trình bày lời giải chi tiết vào giấy làm bài."
    )


def question_points_value(item: Any) -> float | None:
    """Lấy điểm số thực từ `points` hoặc quy đổi từ `pointsQ4` (4 đơn vị = 1 điểm)."""
    if not isinstance(item, dict):
        return None
    raw_pts = item.get("points")
    if (
        isinstance(raw_pts, (int, float))
        and not isinstance(raw_pts, bool)
        and math.isfinite(raw_pts)
    ):
        return float(raw_pts)
    raw_q4 = item.get("pointsQ4")
    if isinstance(raw_q4, (int, float)) and not isinstance(raw_q4, bool) and math.isfinite(raw_q4):
        return round(float(raw_q4) / 4.0, 2)
    return None


def build_exam_parts_plan(
    questions: list[dict[str, Any]],
    *,
    part_grouping: str = "none",
    part_numbering: str = "continuous",
    write_on_paper: bool = False,
    preset: str = "classic",
    has_track_plan: bool = False,
) -> dict[str, Any] | None:
    """Tạo kế hoạch phân PHẦN I, II, III, IV theo chuẩn Bộ GD&ĐT CV 7991 / TN THPT 2025."""
    if part_grouping != "auto" or has_track_plan or not questions:
        return None

    blocks: list[dict[str, Any]] = []
    for idx, q in enumerate(questions):
        q_type = normalize_question_type(q.get("type"))
        resolved_pts = question_points_value(q)
        pts = resolved_pts if resolved_pts is not None else 0.0
        if not blocks or blocks[-1]["q_type"] != q_type:
            blocks.append({"q_type": q_type, "indices": [idx], "points": pts})
        else:
            blocks[-1]["indices"].append(idx)
            blocks[-1]["points"] += pts

    per_part = part_numbering == "per_part"
    headers_by_index: dict[int, dict[str, Any]] = {}
    display_numbers: list[int] = [0] * len(questions)
    parts_meta: list[dict[str, Any]] = []

    for part_idx, blk in enumerate(blocks, 1):
        q_type = blk["q_type"]
        roman = _roman(part_idx)
        base_title = _PART_TYPE_TITLES.get(q_type, "Câu hỏi")
        if per_part:
            start_num = 1
            end_num = len(blk["indices"])
            for local_idx, q_idx in enumerate(blk["indices"], 1):
                display_numbers[q_idx] = local_idx
        else:
            start_num = blk["indices"][0] + 1
            end_num = blk["indices"][-1] + 1
            for q_idx in blk["indices"]:
                display_numbers[q_idx] = q_idx + 1

        pts_label = format_points_decimal_vi(blk["points"]) if blk["points"] > 0 else ""
        heading_text = f"PHẦN {roman}. {base_title}"
        if pts_label:
            heading_text += f" ({pts_label})"
        instruction = _part_instruction(
            q_type,
            start_num,
            end_num,
            write_on_paper=write_on_paper,
            preset=preset,
        )
        first_idx = blk["indices"][0]
        header_info = {
            "part_index": part_idx,
            "roman": roman,
            "q_type": q_type,
            "heading": heading_text,
            "instruction": instruction,
            "points": round(blk["points"], 2),
            "start_number": start_num,
            "end_number": end_num,
            "indices": list(blk["indices"]),
        }
        headers_by_index[first_idx] = header_info
        parts_meta.append(header_info)

    return {
        "headers_by_index": headers_by_index,
        "display_numbers": display_numbers,
        "parts": parts_meta,
    }


def _short_answer_display(q: dict[str, Any]) -> str:
    raw = q.get("answerText")
    if isinstance(raw, str) and raw.strip():
        return _nfc(raw)
    ans = saved_answer(q)
    if ans is not None and str(ans).strip():
        return _nfc(ans)
    return _nfc(saved_answer_label(q))


def _tf_answer_tuple(q: dict[str, Any]) -> tuple[bool, ...] | None:
    ans = saved_answer(q)
    if isinstance(ans, tuple) and 2 <= len(ans) <= 6 and all(type(v) is bool for v in ans):
        return tuple(bool(v) for v in ans)
    raw = q.get("truthValues") if q.get("truthValues") is not None else q.get("answer")
    if isinstance(raw, (list, tuple)) and 2 <= len(raw) <= 6 and all(type(v) is bool for v in raw):
        return tuple(bool(v) for v in raw)
    return None


def build_teacher_answer_summary(
    questions: list[dict[str, Any]],
    *,
    part_plan: dict[str, Any] | None = None,
) -> dict[str, list[dict[str, Any]]]:
    """Tổng hợp Bảng đáp án nhanh (ABCD, Đ/S a-d, Trả lời ngắn) cho Bản Giáo viên."""
    mcq_rows: list[dict[str, str]] = []
    tf_rows: list[dict[str, Any]] = []
    short_rows: list[dict[str, str]] = []
    display_nums = part_plan["display_numbers"] if isinstance(part_plan, dict) else None

    for idx, q in enumerate(questions):
        if not isinstance(q, dict):
            continue
        q_num = display_nums[idx] if display_nums and idx < len(display_nums) else idx + 1
        q_type = normalize_question_type(q.get("type"))
        if q_type == "mcq":
            ans_idx = saved_answer(q)
            if type(ans_idx) is int and 0 <= ans_idx < 8:
                ans_lbl = chr(65 + ans_idx)
            elif (
                isinstance(ans_idx, tuple)
                and ans_idx
                and all(type(v) is int and 0 <= v < 8 for v in ans_idx)
            ):
                ans_lbl = ", ".join(chr(65 + int(v)) for v in ans_idx)
            else:
                ans_lbl = _nfc(saved_answer_label(q))
            mcq_rows.append({"num": str(q_num), "answer": ans_lbl or "—"})
        elif q_type == "truefalse":
            tf_vals = _tf_answer_tuple(q)
            if tf_vals:
                cells = ["Đ" if bool(v) else "S" for v in tf_vals]
                while len(cells) < 4:
                    cells.append("—")
            else:
                cells = ["—"] * 4
            tf_rows.append({"num": str(q_num), "cells": cells})
        elif q_type == "short":
            val = _short_answer_display(q)
            short_rows.append({"num": str(q_num), "answer": val or "—"})

    return {
        "mcq": mcq_rows,
        "truefalse": tf_rows,
        "short": short_rows,
    }


def student_identity_lines(cfg: dict[str, Any]) -> list[str]:
    """Tạo dòng thông tin thí sinh chuẩn theo từng preset trường học."""
    preset = cfg.get("preset", "classic")
    class_label = _nfc(cfg.get("class_label"))
    exam_date = _nfc(cfg.get("exam_date"))
    if preset == "primary_tt27":
        cls_text = class_label or "................"
        line1 = (
            "Họ và tên học sinh: ........................................................."
            f"  Lớp: {cls_text}"
        )
        date_text = exam_date or "....../....../20......"
        return [line1, f"Ngày kiểm tra: {date_text}"]
    if preset == "bgd_thpt_2025":
        line = (
            "Họ, tên thí sinh: .................................................... "
            "Số báo danh: ......................"
        )
        if class_label:
            line += f"  Lớp: {class_label}"
        return [line]
    if preset == "school_periodic":
        cls_text = class_label or "................"
        return [
            f"Họ và tên học sinh: ............................................ "
            f"Lớp: {cls_text}  SBD: ..............."
        ]
    return ["Họ và tên: ........................................ Lớp: .................."]


def essay_blank_line_count(question: dict[str, Any]) -> int:
    """Số dòng chấm làm bài theo điểm của câu tự luận khi in làm bài trực tiếp trên đề."""
    resolved = question_points_value(question)
    pts = resolved if resolved is not None and resolved > 0 else 1.0
    return max(4, min(14, int(round(pts * 5))))


def normalize_option_clean_text(opt: Any, doc: Any, q_type: str) -> tuple[str, Any]:
    return strip_option_label_prefix(opt, doc, q_type=q_type)
