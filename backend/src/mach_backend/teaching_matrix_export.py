"""Xuất mẫu ma trận độc lập, không tạo câu hỏi giả hoặc sửa đề trong kho."""

from __future__ import annotations

from html import escape
from typing import Annotated, Any, Literal

from fastapi import FastAPI, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field

LEVELS = ("Nhận biết", "Thông hiểu", "Vận dụng", "Vận dụng cao")
TYPES = {
    "mcq": "Nhiều lựa chọn",
    "truefalse": "Đúng / Sai (4 ý)",
    "short": "Trả lời ngắn",
    "essay": "Tự luận",
}


class MatrixRow(BaseModel):
    chapter: str = Field(default="", max_length=1000)
    topic: str = Field(max_length=2000)
    type: Literal["mcq", "truefalse", "short", "essay"] = "mcq"
    targets: list[Annotated[int, Field(ge=0, le=100)]] = Field(min_length=4, max_length=4)
    points: float | None = Field(default=None, ge=0.05, le=10, allow_inf_nan=False)
    pointsQ4: int | None = Field(default=None, ge=1, le=40)
    requirements: list[str] = Field(default_factory=list, max_length=4)


class MatrixTemplate(BaseModel):
    title: str = Field(default="Ma trận", max_length=500)
    subject: str = Field(default="", max_length=100)
    grade: str | int = ""
    school: str = Field(default="", max_length=1000)
    department: str = Field(default="", max_length=1000)
    minutes: int = Field(default=45, ge=1, le=300)
    rows: list[MatrixRow] = Field(max_length=200)


class MatrixExportRequest(BaseModel):
    matrix: MatrixTemplate
    format: Literal["docx", "html"] = "docx"
    section: Literal["all", "matrix", "specs"] = "all"


def export_tables(
    model: MatrixTemplate,
) -> tuple[list[str], list[list[str]], list[str], list[list[str]]]:
    headers = ["Chương / chủ đề", "Nội dung", "Dạng câu", *LEVELS, "Số câu", "Điểm"]
    matrix, specs = [], []
    counts = [0, 0, 0, 0]
    total_points = 0.0
    for row in model.rows:
        points = (
            row.points
            if row.points is not None
            else (row.pointsQ4 / 4 if row.pointsQ4 is not None else 0.25)
        )
        count = sum(row.targets)
        subtotal = count * points
        total_points += subtotal
        matrix.append(
            [
                row.chapter,
                row.topic,
                TYPES[row.type],
                *map(str, row.targets),
                str(count),
                f"{subtotal:g}",
            ]
        )
        for level, number in enumerate(row.targets):
            counts[level] += number
            requirement = row.requirements[level] if level < len(row.requirements) else ""
            if number or requirement:
                specs.append(
                    [
                        row.chapter,
                        row.topic,
                        requirement,
                        LEVELS[level],
                        TYPES[row.type],
                        str(number),
                    ]
                )
    matrix.append(["Tổng", "", "", *map(str, counts), str(sum(counts)), f"{total_points:g}"])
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
    meta = f"{m.subject} · Lớp {m.grade} · Thời gian: {m.minutes} phút"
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
    return (
        '<!doctype html><html lang="vi"><meta charset="utf-8">'
        f"<title>{escape(m.title)}</title><style>@page{{size:A4 landscape;margin:12mm}}"
        "body{font:12px/1.4 'Times New Roman',serif;color:#111}h1{font-size:20px}h2{font-size:16px}"
        "table{width:100%;border-collapse:collapse;margin-bottom:20px}"
        "th,td{border:1px solid #888;padding:6px;vertical-align:top;overflow-wrap:anywhere}"
        "th{background:#f4f4f4}thead{display:table-header-group}tr{break-inside:avoid}</style>"
        f"<body><p>{escape(m.department)}<br>{escape(m.school)}</p><h1>{escape(m.title)}</h1><p>{escape(meta)}</p>{tables}</body></html>"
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
