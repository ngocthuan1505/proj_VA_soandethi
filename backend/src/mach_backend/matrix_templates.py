"""Quản lý mẫu ma trận cá nhân tái sử dụng trong SQLite và đồng bộ sao lưu/khôi phục."""

from __future__ import annotations

import json
import math
import re
import sqlite3
import time
import unicodedata
from collections.abc import Callable, Sequence
from contextlib import AbstractContextManager
from decimal import Decimal, InvalidOperation
from typing import Any, Literal
from uuid import UUID, uuid4

from fastapi import FastAPI, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from mach_backend.ai_contract import AIError, normalize_question_type
from mach_backend.ai_questions import MAX_MATRIX_QUESTIONS
from mach_backend.matrix_row_details import MatrixRowDetails

type ConnectCallable = Callable[[], AbstractContextManager[sqlite3.Connection]]
type OwnerResolver = Callable[[Request], str]

MAX_TEMPLATE_QUESTIONS = MAX_MATRIX_QUESTIONS
MAX_TEMPLATE_ROWS = MAX_MATRIX_QUESTIONS
MAX_RESTORE_TEMPLATES = 1000

_CREATE_TABLE_SQL = """
CREATE TABLE IF NOT EXISTS matrix_templates (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    name TEXT NOT NULL,
    subject TEXT NOT NULL,
    grade TEXT NOT NULL,
    rows_json TEXT NOT NULL,
    total_questions INTEGER NOT NULL,
    total_points_q4 INTEGER NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    created_at REAL NOT NULL,
    updated_at REAL NOT NULL
)
"""
_CREATE_INDEX_SQL = """
CREATE INDEX IF NOT EXISTS idx_matrix_templates_owner_updated
    ON matrix_templates (owner_id, updated_at DESC)
"""


def _norm_text(value: str) -> str:
    return unicodedata.normalize("NFC", value).strip()


def _fold(value: str) -> str:
    return _norm_text(value).casefold()


def _strict_int(value: Any, message: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError(message)
    return value


_TEMPLATE_TYPE_ALIASES: dict[str, str] = {
    "choice": "mcq",
    "trắc nghiệm": "mcq",
    "nhiều lựa chọn": "mcq",
    "đúng sai": "truefalse",
    "dung sai": "truefalse",
    "trả lời ngắn": "short",
    "tự luận": "essay",
}


def _normalize_template_type(value: Any) -> Any:
    if value is None:
        return "mcq"
    if not isinstance(value, str):
        raise ValueError("Loại câu hỏi trong mẫu ma trận không hợp lệ.")
    cleaned = unicodedata.normalize("NFC", value).strip()
    if not cleaned:
        return "mcq"
    norm = normalize_question_type(cleaned, default="")
    if norm in {"mcq", "truefalse", "short", "essay"}:
        return norm
    folded = " ".join(re.sub(r"[-–—−_/]+", " ", cleaned.casefold()).split())
    return _TEMPLATE_TYPE_ALIASES.get(folded, cleaned)


def _strict_decimal_points(value: Any, message: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError(message)
    if isinstance(value, float) and not math.isfinite(value):
        raise ValueError(message)
    try:
        scaled = Decimal(str(value)) * 100
    except InvalidOperation:
        raise ValueError(message) from None
    if not scaled.is_finite():
        raise ValueError(message)
    nearest = scaled.to_integral_value()
    if abs(scaled - nearest) > Decimal("1e-6"):
        raise ValueError(message)
    p100 = int(nearest)
    if not 5 <= p100 <= 1000:
        raise ValueError(message)
    return round(p100 / 100, 2)


class MatrixTemplateRow(MatrixRowDetails):
    """Một dòng cấu trúc theo chủ đề/dạng câu trong mẫu ma trận cá nhân."""

    model_config = ConfigDict(extra="forbid")

    topic: str = Field(min_length=1, max_length=200)
    type: Literal["mcq", "truefalse", "short", "essay"] = "mcq"
    targets: list[int] = Field(min_length=3, max_length=4)
    pointsQ4: int | None = None
    pointsByLevelQ4: list[int | None] | None = None
    points: float | None = None
    pointsByLevel: list[float | None] | None = None
    choiceGroup: str | None = Field(default=None, max_length=80)

    @field_validator("type", mode="before")
    @classmethod
    def clean_type(cls, value: Any) -> Any:
        return _normalize_template_type(value)

    @field_validator("topic", mode="after")
    @classmethod
    def clean_topic(cls, value: str) -> str:
        cleaned = _norm_text(value)
        if not cleaned:
            raise ValueError("Chủ đề trong mẫu ma trận không được để trống.")
        return cleaned

    @field_validator("choiceGroup", mode="before")
    @classmethod
    def clean_choice_group(cls, value: Any) -> str | None:
        if value is None:
            return None
        if not isinstance(value, str):
            raise ValueError("Nhóm tự chọn (choiceGroup) phải là chuỗi ký tự.")
        cleaned = _norm_text(value)
        return cleaned or None

    @field_validator("targets", mode="before")
    @classmethod
    def validate_targets(cls, value: Any) -> Any:
        if not isinstance(value, list) or len(value) not in {3, 4}:
            raise ValueError("Mỗi dòng ma trận phải có 3 hoặc 4 mức nhận thức.")
        message = f"Số câu mỗi mức phải là số nguyên từ 0 đến {MAX_TEMPLATE_QUESTIONS}."
        for item in value:
            num = _strict_int(item, message)
            if not 0 <= num <= MAX_TEMPLATE_QUESTIONS:
                raise ValueError(message)
        return value

    @field_validator("pointsQ4", mode="before")
    @classmethod
    def validate_points_q4(cls, value: Any) -> Any:
        if value is None:
            return None
        num = _strict_int(value, "Điểm/câu (pointsQ4) phải là số nguyên dương (1 = 0,25 điểm).")
        if not 1 <= num <= 40:
            raise ValueError("Điểm/câu (pointsQ4) phải nằm trong khoảng 1..40.")
        return num

    @field_validator("points", mode="before")
    @classmethod
    def validate_points_decimal(cls, value: Any) -> float | None:
        if value is None:
            return None
        return _strict_decimal_points(
            value, "Điểm/câu (points) phải từ 0,05 đến 10,00 điểm (tối đa 2 chữ số thập phân)."
        )

    @field_validator("pointsByLevelQ4", mode="before")
    @classmethod
    def validate_points_by_level(cls, value: Any) -> Any:
        if value is None:
            return None
        if not isinstance(value, list):
            raise ValueError("pointsByLevelQ4 phải là danh sách điểm theo mức.")
        cleaned: list[int | None] = []
        for item in value:
            if item is None:
                cleaned.append(None)
                continue
            num = _strict_int(item, "Điểm theo mức phải là số nguyên dương 1..40.")
            if not 1 <= num <= 40:
                raise ValueError("Điểm theo mức phải nằm trong khoảng 1..40.")
            cleaned.append(num)
        return cleaned

    @field_validator("pointsByLevel", mode="before")
    @classmethod
    def validate_decimal_points_by_level(cls, value: Any) -> list[float | None] | None:
        if value is None:
            return None
        if not isinstance(value, list):
            raise ValueError("pointsByLevel phải là danh sách điểm theo mức.")
        cleaned: list[float | None] = []
        for item in value:
            if item is None:
                cleaned.append(None)
                continue
            cleaned.append(
                _strict_decimal_points(
                    item,
                    "Điểm theo mức (pointsByLevel) phải từ 0,05 đến 10,00 điểm "
                    "(tối đa 2 chữ số thập phân).",
                )
            )
        return cleaned

    @model_validator(mode="after")
    def match_level_points_length(self) -> MatrixTemplateRow:
        self.validate_statement_count(self.type, self.targets)
        if (
            self.pointsByLevelQ4 is not None
            and len(self.targets) == 3
            and len(self.pointsByLevelQ4) == 4
            and self.pointsByLevelQ4[3] is None
        ):
            self.pointsByLevelQ4 = self.pointsByLevelQ4[:3]
        if (
            self.pointsByLevel is not None
            and len(self.targets) == 3
            and len(self.pointsByLevel) == 4
            and self.pointsByLevel[3] is None
        ):
            self.pointsByLevel = self.pointsByLevel[:3]
        if (
            self.pointsByLevelQ4 is not None
            and len(self.targets) == 4
            and self.targets[3] == 0
            and len(self.pointsByLevelQ4) == 3
        ):
            self.pointsByLevelQ4 = [*self.pointsByLevelQ4, None]
        if (
            self.pointsByLevel is not None
            and len(self.targets) == 4
            and self.targets[3] == 0
            and len(self.pointsByLevel) == 3
        ):
            self.pointsByLevel = [*self.pointsByLevel, None]
        if self.pointsByLevelQ4 is not None and len(self.pointsByLevelQ4) != len(self.targets):
            raise ValueError("pointsByLevelQ4 phải có cùng độ dài với targets.")
        if self.pointsByLevel is not None and len(self.pointsByLevel) != len(self.targets):
            raise ValueError("pointsByLevel phải có cùng độ dài với targets.")
        active_modes = sum(
            field is not None
            for field in (self.pointsQ4, self.pointsByLevelQ4, self.points, self.pointsByLevel)
        )
        if active_modes > 1:
            raise ValueError("Chỉ chọn một cách ghi điểm (chung hoặc theo mức) trên mỗi dòng.")
        return self


def _row_cell_p100(row: MatrixTemplateRow, level: int) -> int | None:
    if row.pointsByLevelQ4 is not None:
        val = row.pointsByLevelQ4[level]
        return val * 25 if val is not None else None
    if row.pointsByLevel is not None:
        val_f = row.pointsByLevel[level]
        return round(val_f * 100) if val_f is not None else None
    if row.pointsQ4 is not None:
        return row.pointsQ4 * 25
    if row.points is not None:
        return round(row.points * 100)
    return None


def _summarize_rows_totals(rows: Sequence[MatrixTemplateRow]) -> tuple[int, int]:
    """Trả về `(total_questions, total_p100)` cho ma trận một hoặc nhiều nhánh tự chọn."""
    common_q = 0
    track_q: dict[str, int] = {}
    common_fixed_p100 = 0
    track_fixed_p100: dict[str, int] = {}
    common_has_auto = False
    track_has_auto: dict[str, bool] = {}

    for row in rows:
        grp = _fold(row.choiceGroup or "")
        row_q = sum(row.targets)
        row_p100 = 0
        row_has_auto = False
        for idx, count in enumerate(row.targets):
            if not count:
                continue
            cell_p100 = _row_cell_p100(row, idx)
            if cell_p100 is not None:
                row_p100 += cell_p100 * count
            else:
                row_has_auto = True
        if grp:
            track_q[grp] = track_q.get(grp, 0) + row_q
            track_fixed_p100[grp] = track_fixed_p100.get(grp, 0) + row_p100
            track_has_auto[grp] = track_has_auto.get(grp, False) or row_has_auto
        else:
            common_q += row_q
            common_fixed_p100 += row_p100
            common_has_auto = common_has_auto or row_has_auto

    total_questions = common_q + (max(track_q.values()) if track_q else 0)
    if track_q:
        branch_totals: list[int] = []
        for grp in track_q:
            branch_fixed = common_fixed_p100 + track_fixed_p100.get(grp, 0)
            if common_has_auto or track_has_auto.get(grp, False):
                branch_totals.append(max(1000, branch_fixed))
            else:
                branch_totals.append(branch_fixed)
        total_p100 = max(branch_totals) if branch_totals else 1000
        if total_p100 <= 0:
            total_p100 = 1000
    elif common_has_auto:
        total_p100 = max(1000, common_fixed_p100)
    else:
        total_p100 = common_fixed_p100 if common_fixed_p100 > 0 else 1000

    return total_questions, total_p100


def _compute_totals(rows: list[MatrixTemplateRow]) -> tuple[int, int]:
    total_questions, total_p100 = _summarize_rows_totals(rows)
    if not 1 <= total_questions <= MAX_TEMPLATE_QUESTIONS:
        raise ValueError(f"Tổng số câu trong mẫu ma trận phải từ 1 đến {MAX_TEMPLATE_QUESTIONS}.")
    return total_questions, round(total_p100 / 25)


class MatrixTemplateCreate(BaseModel):
    """Payload tạo mới mẫu ma trận cá nhân."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=160)
    subject: str = Field(min_length=1, max_length=80)
    grade: str = Field(min_length=1, max_length=20)
    rows: list[MatrixTemplateRow] = Field(min_length=1, max_length=MAX_TEMPLATE_ROWS)
    notes: str = Field(default="", max_length=1000)

    @field_validator("name", "subject", "grade", mode="after")
    @classmethod
    def clean_required(cls, value: str) -> str:
        cleaned = _norm_text(value)
        if not cleaned:
            raise ValueError("Tên mẫu, môn học và lớp không được để trống.")
        return cleaned

    @field_validator("notes", mode="after")
    @classmethod
    def clean_notes(cls, value: str) -> str:
        return _norm_text(value)

    @model_validator(mode="after")
    def validate_totals(self) -> MatrixTemplateCreate:
        _compute_totals(self.rows)
        return self


class MatrixTemplateUpdate(BaseModel):
    """Payload cập nhật từng phần mẫu ma trận cá nhân."""

    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=160)
    subject: str | None = Field(default=None, min_length=1, max_length=80)
    grade: str | None = Field(default=None, min_length=1, max_length=20)
    rows: list[MatrixTemplateRow] | None = Field(
        default=None, min_length=1, max_length=MAX_TEMPLATE_ROWS
    )
    notes: str | None = Field(default=None, max_length=1000)

    @field_validator("name", "subject", "grade", mode="after")
    @classmethod
    def clean_optional_required(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = _norm_text(value)
        if not cleaned:
            raise ValueError("Tên mẫu, môn học và lớp không được để trống.")
        return cleaned

    @field_validator("notes", mode="after")
    @classmethod
    def clean_optional_notes(cls, value: str | None) -> str | None:
        return _norm_text(value) if value is not None else None

    @model_validator(mode="after")
    def reject_nulls_and_check_rows(self) -> MatrixTemplateUpdate:
        for field_name in self.model_fields_set:
            if getattr(self, field_name) is None:
                raise ValueError(f"Trường '{field_name}' không được nhận giá trị null.")
        if self.rows is not None:
            _compute_totals(self.rows)
        return self


def ensure_matrix_templates_schema(db: sqlite3.Connection) -> None:
    """Bảo đảm bảng `matrix_templates` và index tồn tại trong SQLite."""
    db.execute(_CREATE_TABLE_SQL)
    db.execute(_CREATE_INDEX_SQL)


def _dump_rows(rows: list[MatrixTemplateRow]) -> str:
    return json.dumps(
        [row.model_dump(exclude_none=True) for row in rows],
        ensure_ascii=False,
        separators=(",", ":"),
    )


def _exact_total_points_from_rows(rows_data: list[dict[str, Any]], fallback_q4: int) -> float:
    try:
        parsed = [MatrixTemplateRow.model_validate(item) for item in rows_data]
    except Exception:
        return round(fallback_q4 * 0.25, 2)
    _, total_p100 = _summarize_rows_totals(parsed)
    return round(total_p100 / 100, 2)


def _row_to_dict(row: Any) -> dict[str, Any]:
    (
        tpl_id,
        owner_id,
        name,
        subject,
        grade,
        rows_json,
        total_questions,
        total_points_q4,
        notes,
        created_at,
        updated_at,
    ) = row
    parsed_rows = json.loads(rows_json)
    return {
        "id": tpl_id,
        "owner_id": owner_id,
        "name": name,
        "subject": subject,
        "grade": grade,
        "rows": parsed_rows,
        "total_questions": total_questions,
        "total_points_q4": total_points_q4,
        "total_points": _exact_total_points_from_rows(parsed_rows, total_points_q4),
        "notes": notes,
        "created_at": created_at,
        "updated_at": updated_at,
    }


def _not_found() -> AIError:
    return AIError(
        "template_not_found",
        "Không tìm thấy mẫu ma trận trong phạm vi tài khoản hiện tại.",
        http_status=404,
    )


def _load_owned_row(db: sqlite3.Connection, template_id: str, owner_id: str) -> dict[str, Any]:
    row = db.execute(
        """
        SELECT id, owner_id, name, subject, grade, rows_json,
               total_questions, total_points_q4, notes, created_at, updated_at
        FROM matrix_templates
        WHERE id = ? AND owner_id = ?
        """,
        (template_id, owner_id),
    ).fetchone()
    if row is None:
        raise _not_found()
    return _row_to_dict(row)


def list_owner_matrix_templates(db: sqlite3.Connection, owner_id: str) -> list[dict[str, Any]]:
    """Đọc toàn bộ mẫu ma trận của một chủ sở hữu để phục vụ sao lưu."""
    ensure_matrix_templates_schema(db)
    rows = db.execute(
        """
        SELECT id, owner_id, name, subject, grade, rows_json,
               total_questions, total_points_q4, notes, created_at, updated_at
        FROM matrix_templates
        WHERE owner_id = ?
        ORDER BY updated_at DESC, id ASC
        """,
        (owner_id,),
    ).fetchall()
    return [_row_to_dict(row) for row in rows]


def validate_and_restore_matrix_templates(
    db: sqlite3.Connection,
    owner_id: str,
    raw_items: Any,
    *,
    dry_run: bool = False,
) -> int:
    """Kiểm tra và chèn mẫu ma trận vào transaction khôi phục kho."""
    if raw_items is None:
        return 0
    if not isinstance(raw_items, list) or len(raw_items) > MAX_RESTORE_TEMPLATES:
        raise ValueError("Danh sách mẫu ma trận trong bản sao không hợp lệ.")
    ensure_matrix_templates_schema(db)
    seen_ids: set[str] = set()
    parsed_items: list[tuple[str, MatrixTemplateCreate, int, int, str, float, float]] = []
    for item in raw_items:
        if not isinstance(item, dict):
            raise ValueError("Có mẫu ma trận sai cấu trúc trong bản sao.")
        raw_id = item.get("id")
        if not isinstance(raw_id, str) or str(UUID(raw_id)) != raw_id or raw_id in seen_ids:
            raise ValueError("Mã mẫu ma trận trong bản sao bị thiếu hoặc trùng.")
        seen_ids.add(raw_id)
        created_at = item.get("created_at")
        updated_at = item.get("updated_at")
        if (
            isinstance(created_at, bool)
            or isinstance(updated_at, bool)
            or not isinstance(created_at, (int, float))
            or not isinstance(updated_at, (int, float))
            or not 0 < float(created_at) <= float(updated_at)
        ):
            raise ValueError("Mốc thời gian của mẫu ma trận trong bản sao không hợp lệ.")
        validated = MatrixTemplateCreate.model_validate(
            {
                "name": item.get("name"),
                "subject": item.get("subject"),
                "grade": item.get("grade"),
                "rows": item.get("rows"),
                "notes": item.get("notes", ""),
            }
        )
        total_q, total_q4 = _compute_totals(validated.rows)
        rows_json = _dump_rows(validated.rows)
        parsed_items.append(
            (
                raw_id,
                validated,
                total_q,
                total_q4,
                rows_json,
                float(created_at),
                float(updated_at),
            )
        )

    for tpl_id, validated, total_q, total_q4, rows_json, created_at, updated_at in parsed_items:
        existing = db.execute(
            """
            SELECT owner_id, name, subject, grade, rows_json, notes, updated_at
            FROM matrix_templates
            WHERE id = ?
            """,
            (tpl_id,),
        ).fetchone()
        if existing:
            same = (
                existing[0] == owner_id
                and existing[1] == validated.name
                and existing[2] == validated.subject
                and existing[3] == validated.grade
                and existing[4] == rows_json
                and existing[5] == validated.notes
                and abs(float(existing[6]) - updated_at) < 1e-6
            )
            if not same:
                raise ValueError(
                    "Mẫu ma trận trùng mã với bản khác trong kho đích. Chưa thay dữ liệu."
                )
        elif not dry_run:
            db.execute(
                """
                INSERT INTO matrix_templates (
                    id, owner_id, name, subject, grade, rows_json,
                    total_questions, total_points_q4, notes, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    tpl_id,
                    owner_id,
                    validated.name,
                    validated.subject,
                    validated.grade,
                    rows_json,
                    total_q,
                    total_q4,
                    validated.notes,
                    created_at,
                    updated_at,
                ),
            )
    return len(parsed_items)


def _matches_if_match(expected: str, current_updated_at: float) -> bool:
    clean = expected.strip().strip('"')
    if clean == str(current_updated_at):
        return True
    try:
        return abs(float(clean) - float(current_updated_at)) < 1e-6
    except ValueError:
        return False


def install_matrix_templates(
    app: FastAPI,
    connect: ConnectCallable,
    *,
    owner_resolver: OwnerResolver | None = None,
    clock: Callable[[], float] = time.time,
) -> None:
    """Cài đặt CRUD `/api/matrix-templates` trên FastAPI và khởi tạo bảng SQLite."""
    resolve_owner: OwnerResolver = owner_resolver or (lambda _request: "local")
    with connect() as db:
        ensure_matrix_templates_schema(db)

    def current_owner(request: Request) -> str:
        owner_id = resolve_owner(request)
        if not isinstance(owner_id, str) or not owner_id.strip():
            raise AIError(
                "owner_required", "Thiếu định danh chủ sở hữu mẫu ma trận.", http_status=401
            )
        return owner_id.strip()

    @app.get("/api/matrix-templates")
    def list_templates(
        request: Request,
        subject: str | None = None,
        grade: str | None = None,
        q: str | None = None,
    ) -> dict[str, Any]:
        owner_id = current_owner(request)
        with connect() as db:
            items = list_owner_matrix_templates(db, owner_id)
        if subject is not None and _fold(subject):
            expected = _fold(subject)
            items = [item for item in items if _fold(item["subject"]) == expected]
        if grade is not None and _fold(grade):
            expected = _fold(grade)
            items = [item for item in items if _fold(item["grade"]) == expected]
        if q is not None and _fold(q):
            needle = _fold(q)
            items = [
                item
                for item in items
                if any(
                    needle in _fold(text)
                    for text in (
                        item["name"],
                        item["subject"],
                        item["grade"],
                        item["notes"],
                        *[row.get("topic", "") for row in item["rows"]],
                    )
                )
            ]
        return {"templates": items, "total": len(items)}

    @app.post("/api/matrix-templates", status_code=201)
    def create_template(body: MatrixTemplateCreate, request: Request) -> dict[str, Any]:
        owner_id = current_owner(request)
        tpl_id = str(uuid4())
        now = float(clock())
        total_q, total_q4 = _compute_totals(body.rows)
        rows_json = _dump_rows(body.rows)
        with connect() as db:
            db.execute("BEGIN IMMEDIATE")
            ensure_matrix_templates_schema(db)
            db.execute(
                """
                INSERT INTO matrix_templates (
                    id, owner_id, name, subject, grade, rows_json,
                    total_questions, total_points_q4, notes, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    tpl_id,
                    owner_id,
                    body.name,
                    body.subject,
                    body.grade,
                    rows_json,
                    total_q,
                    total_q4,
                    body.notes,
                    now,
                    now,
                ),
            )
            return _load_owned_row(db, tpl_id, owner_id)

    @app.get("/api/matrix-templates/{template_id}")
    def get_template(template_id: str, request: Request) -> dict[str, Any]:
        owner_id = current_owner(request)
        with connect() as db:
            ensure_matrix_templates_schema(db)
            return _load_owned_row(db, template_id, owner_id)

    @app.patch("/api/matrix-templates/{template_id}")
    def update_template(
        template_id: str, body: MatrixTemplateUpdate, request: Request
    ) -> dict[str, Any]:
        owner_id = current_owner(request)
        updates = body.model_dump(exclude_unset=True)
        expected = request.headers.get("If-Match")
        with connect() as db:
            db.execute("BEGIN IMMEDIATE")
            ensure_matrix_templates_schema(db)
            existing = _load_owned_row(db, template_id, owner_id)
            if expected is not None and not _matches_if_match(expected, existing["updated_at"]):
                raise AIError(
                    "template_conflict",
                    "Mẫu ma trận đã thay đổi ở phiên bản khác. Tải lại trước khi lưu.",
                    http_status=409,
                )
            merged_rows = (
                body.rows
                if body.rows is not None
                else [MatrixTemplateRow.model_validate(row) for row in existing["rows"]]
            )
            total_q, total_q4 = _compute_totals(merged_rows)
            now = float(clock())
            if clock is time.time and now <= float(existing["updated_at"]):
                now = float(existing["updated_at"]) + 0.001
            db.execute(
                """
                UPDATE matrix_templates
                SET name = ?,
                    subject = ?,
                    grade = ?,
                    rows_json = ?,
                    total_questions = ?,
                    total_points_q4 = ?,
                    notes = ?,
                    updated_at = ?
                WHERE id = ? AND owner_id = ?
                """,
                (
                    updates.get("name", existing["name"]),
                    updates.get("subject", existing["subject"]),
                    updates.get("grade", existing["grade"]),
                    _dump_rows(merged_rows),
                    total_q,
                    total_q4,
                    updates.get("notes", existing["notes"]),
                    now,
                    template_id,
                    owner_id,
                ),
            )
            return _load_owned_row(db, template_id, owner_id)

    @app.delete("/api/matrix-templates/{template_id}")
    def delete_template(template_id: str, request: Request) -> dict[str, Any]:
        owner_id = current_owner(request)
        with connect() as db:
            ensure_matrix_templates_schema(db)
            deleted = db.execute(
                "DELETE FROM matrix_templates WHERE id = ? AND owner_id = ?",
                (template_id, owner_id),
            ).rowcount
        if not deleted:
            raise _not_found()
        return {"deleted": True, "id": template_id}
