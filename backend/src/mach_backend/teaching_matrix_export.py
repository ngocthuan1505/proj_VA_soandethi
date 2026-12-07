"""Xuất mẫu ma trận độc lập, không tạo câu hỏi giả hoặc sửa đề trong kho."""

from __future__ import annotations

import re
import unicodedata
from decimal import Decimal
from html import escape
from typing import Annotated, Any, Literal

from fastapi import FastAPI, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field, field_validator, model_validator

from mach_backend.ai_contract import normalize_question_type

LEVELS = ("Nhận biết", "Thông hiểu", "Vận dụng", "Vận dụng cao")
TYPES = {
    "mcq": "Nhiều lựa chọn",
    "truefalse": "Đúng / Sai (4 ý)",
    "short": "Trả lời ngắn",
    "essay": "Tự luận",
}


def _reject_bool_number(value: Any, *, allow_float: bool) -> Any:
    if value is None:
        return None
    if isinstance(value, bool):
        raise ValueError("Giá trị số không được là kiểu bool.")
    if not allow_float and not isinstance(value, int):
        raise ValueError("Giá trị Q4 phải là số nguyên.")
    return value


def _format_decimal(value: Decimal) -> str:
    text = f"{value:f}"
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    return "0" if text in ("", "-0") else text


class MatrixRow(BaseModel):
    chapter: str = Field(default="", max_length=1000)
    topic: str = Field(max_length=2000)
    choiceGroup: str = Field(default="", max_length=200)
    type: Literal["mcq", "truefalse", "short", "essay"] = "mcq"
    targets: list[Annotated[int, Field(ge=0, le=100)]] = Field(min_length=3, max_length=4)
    points: float | None = Field(default=None, ge=0.01, le=10, allow_inf_nan=False)
    pointsQ4: int | None = Field(default=None, ge=1, le=40)
    pointsByLevel: (
        list[Annotated[float, Field(ge=0.01, le=10, allow_inf_nan=False)] | None] | None
    ) = Field(default=None, min_length=3, max_length=4)
    pointsByLevelQ4: list[Annotated[int, Field(ge=1, le=40)] | None] | None = Field(
        default=None, min_length=3, max_length=4
    )
    requirements: list[str] = Field(default_factory=list, max_length=4)

    @model_validator(mode="before")
    @classmethod
    def _coerce_track_alias(cls, data: Any) -> Any:
        if isinstance(data, dict) and not data.get("choiceGroup") and data.get("track"):
            copied = dict(data)
            copied["choiceGroup"] = copied["track"]
            return copied
        return data

    @field_validator("chapter", "topic", mode="before")
    @classmethod
    def _normalize_nfc_text(cls, value: Any) -> Any:
        if isinstance(value, str):
            return unicodedata.normalize("NFC", value)
        return value

    @field_validator("requirements", mode="before")
    @classmethod
    def _normalize_nfc_requirements(cls, value: Any) -> Any:
        if isinstance(value, (list, tuple)):
            return [
                unicodedata.normalize("NFC", item) if isinstance(item, str) else item
                for item in value
            ]
        return value

    @field_validator("choiceGroup", mode="before")
    @classmethod
    def _clean_choice_group(cls, value: Any) -> str:
        if value is None:
            return ""
        text = unicodedata.normalize("NFC", str(value)).strip()
        folded = "".join(
            ch for ch in unicodedata.normalize("NFD", text) if unicodedata.category(ch) != "Mn"
        ).lower()
        folded = " ".join(folded.replace("đ", "d").split())
        if folded == "phan chung":
            return ""
        return text

    @field_validator("type", mode="before")
    @classmethod
    def _normalize_row_type(cls, value: Any) -> Any:
        if value is None or (isinstance(value, str) and not value.strip()):
            return "mcq"
        return normalize_question_type(value)

    @field_validator("targets", mode="after")
    @classmethod
    def _pad_targets(cls, value: list[int]) -> list[int]:
        if len(value) == 3:
            return [*value, 0]
        return value

    @field_validator("points", mode="before")
    @classmethod
    def _check_points_not_bool(cls, value: Any) -> Any:
        return _reject_bool_number(value, allow_float=True)

    @field_validator("pointsQ4", mode="before")
    @classmethod
    def _check_points_q4_not_bool(cls, value: Any) -> Any:
        return _reject_bool_number(value, allow_float=False)

    @field_validator("pointsByLevel", mode="before")
    @classmethod
    def _clean_points_by_level(cls, value: Any) -> Any:
        if value is None or not isinstance(value, (list, tuple)):
            return value
        return [_reject_bool_number(item, allow_float=True) for item in value]

    @field_validator("pointsByLevelQ4", mode="before")
    @classmethod
    def _clean_points_by_level_q4(cls, value: Any) -> Any:
        if value is None or not isinstance(value, (list, tuple)):
            return value
        return [_reject_bool_number(item, allow_float=False) for item in value]

    @field_validator("pointsByLevel", "pointsByLevelQ4", mode="after")
    @classmethod
    def _pad_points_by_level(cls, value: list[Any] | None) -> list[Any] | None:
        if value is not None and len(value) == 3:
            return [*value, None]
        return value


def _row_level_points_decimal(row: MatrixRow, level: int) -> Decimal:
    if row.pointsByLevel is not None and level < len(row.pointsByLevel):
        lvl_pts = row.pointsByLevel[level]
        if lvl_pts is not None:
            return Decimal(str(lvl_pts))
    if row.pointsByLevelQ4 is not None and level < len(row.pointsByLevelQ4):
        lvl_q4 = row.pointsByLevelQ4[level]
        if lvl_q4 is not None:
            return Decimal(str(lvl_q4)) / Decimal("4")
    if row.points is not None:
        return Decimal(str(row.points))
    if row.pointsQ4 is not None:
        return Decimal(str(row.pointsQ4)) / Decimal("4")
    return Decimal("0.25")


class MatrixTemplate(BaseModel):
    title: str = Field(default="Ma trận", max_length=500)
    subject: str = Field(default="", max_length=100)
    grade: str | int = ""
    school: str = Field(default="", max_length=1000)
    department: str = Field(default="", max_length=1000)
    minutes: int = Field(default=45, ge=1, le=300)
    rows: list[MatrixRow] = Field(max_length=200)

    @field_validator("title", "subject", "school", "department", mode="before")
    @classmethod
    def _normalize_nfc_header(cls, value: Any) -> Any:
        if isinstance(value, str):
            return unicodedata.normalize("NFC", value)
        return value


class MatrixExportRequest(BaseModel):
    matrix: MatrixTemplate
    format: Literal["docx", "html"] = "docx"
    section: Literal["all", "matrix", "specs"] = "all"


def export_tables(
    model: MatrixTemplate,
) -> tuple[list[str], list[list[str]], list[str], list[list[str]]]:
    headers = ["Chương / chủ đề", "Nội dung", "Dạng câu", *LEVELS, "Số câu", "Điểm"]
    matrix, specs = [], []
    common_counts = [0, 0, 0, 0]
    common_points = Decimal("0")
    track_counts: dict[str, list[int]] = {}
    track_points: dict[str, Decimal] = {}
    for row in model.rows:
        count = sum(row.targets)
        subtotal = Decimal("0")
        for level, number in enumerate(row.targets):
            if number:
                subtotal += Decimal(number) * _row_level_points_decimal(row, level)
        chapter_label = (
            f"{row.chapter} [Nhánh: {row.choiceGroup}]".strip() if row.choiceGroup else row.chapter
        )
        grp_key = row.choiceGroup.casefold() if row.choiceGroup else ""
        if grp_key:
            bucket = track_counts.setdefault(grp_key, [0, 0, 0, 0])
            for level, number in enumerate(row.targets):
                bucket[level] += number
            track_points[grp_key] = track_points.get(grp_key, Decimal("0")) + subtotal
        else:
            for level, number in enumerate(row.targets):
                common_counts[level] += number
            common_points += subtotal
        matrix.append(
            [
                chapter_label,
                row.topic,
                TYPES[row.type],
                *map(str, row.targets),
                str(count),
                _format_decimal(subtotal),
            ]
        )
        for level, number in enumerate(row.targets):
            requirement = row.requirements[level] if level < len(row.requirements) else ""
            if number or requirement:
                specs.append(
                    [
                        chapter_label,
                        row.topic,
                        requirement,
                        LEVELS[level],
                        TYPES[row.type],
                        str(number),
                    ]
                )
    if track_counts:
        primary_track = max(
            track_counts.keys(),
            key=lambda key: (track_points.get(key, Decimal("0")), sum(track_counts[key])),
        )
        counts = [
            common_counts[idx] + track_counts[primary_track][idx] for idx in range(len(LEVELS))
        ]
        total_points = common_points + track_points.get(primary_track, Decimal("0"))
    else:
        counts = common_counts
        total_points = common_points
    matrix.append(
        ["Tổng", "", "", *map(str, counts), str(sum(counts)), _format_decimal(total_points)]
    )
    return (
        headers,
        matrix,
        ["Chủ đề", "Nội dung", "Yêu cầu cần đạt", "Mức", "Dạng câu", "Số câu"],
        specs,
    )


def export_template(body: MatrixExportRequest) -> bytes | str:
    from mach_backend.exam_spec_export import _DocxSpecBuilder

    m = body.matrix
    mh, mr, sh, sr = export_tables(m)
    sections = []
    if body.section in {"all", "matrix"}:
        sections.append(("BẢNG MA TRẬN", mh, mr, [35, 60, 30, 18, 18, 18, 18, 20, 25]))
    if body.section in {"all", "specs"}:
        sections.append(("BẢN ĐẶC TẢ", sh, sr, [35, 50, 100, 26, 30, 16]))
    grade_raw = unicodedata.normalize("NFC", str(m.grade or "")).strip()
    if grade_raw:
        grade_part = (
            grade_raw if re.match(r"^(?:lớp|khối)\b", grade_raw, re.I) else f"Lớp {grade_raw}"
        )
    else:
        grade_part = ""
    meta_parts = [p for p in (m.subject.strip(), grade_part, f"Thời gian: {m.minutes} phút") if p]
    meta = " · ".join(meta_parts)
    if body.format == "docx":
        builder = _DocxSpecBuilder(orientation="landscape")
        for value in (m.department, m.school, m.title, meta):
            if value:
                builder.add_rich_paragraph(value, bold=value == m.title)
        for title, headers, rows, widths in sections:
            builder.add_rich_paragraph(title, bold=True, style="Heading 2")
            builder.add_table(headers, rows, [float(width) for width in widths])
        return builder.to_bytes()

    def cell(value: str, tag: str) -> str:
        return f"<{tag}>{escape(value).replace(chr(10), '<br>')}</{tag}>"

    def html_rows(rows: list[list[str]]) -> str:
        return "".join("<tr>" + "".join(cell(v, "td") for v in row) + "</tr>" for row in rows)

    tables = "".join(
        f"<h2>{title}</h2><table><thead><tr>{''.join(cell(v, 'th') for v in headers)}</tr></thead>"
        f"<tbody>{html_rows(rows)}</tbody></table>"
        for title, headers, rows, _ in sections
    )
    header_org = [v for v in (m.department.strip(), m.school.strip()) if v]
    org_html = f"<p>{'<br>'.join(escape(v) for v in header_org)}</p>" if header_org else ""
    return (
        '<!doctype html><html lang="vi"><meta charset="utf-8">'
        f"<title>{escape(m.title)}</title><style>@page{{size:A4 landscape;margin:12mm}}"
        "body{font:12px/1.4 'Times New Roman',serif;color:#111}h1{font-size:20px}h2{font-size:16px}"
        "table{width:100%;border-collapse:collapse;margin-bottom:20px}"
        "th,td{border:1px solid #888;padding:6px;vertical-align:top;overflow-wrap:anywhere}"
        "th{background:#f4f4f4}thead{display:table-header-group}tr{break-inside:avoid}</style>"
        f"<body>{org_html}<h1>{escape(m.title)}</h1><p>{escape(meta)}</p>{tables}</body></html>"
    )


def install_teaching_matrix_export(app: FastAPI, resolve_owner: Any) -> None:
    @app.post("/api/exports/teaching-matrix")
    def export_endpoint(body: MatrixExportRequest, request: Request) -> Response:
        resolve_owner(request)
        return Response(
            content=export_template(body),
            media_type="text/html"
            if body.format == "html"
            else "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
        )
