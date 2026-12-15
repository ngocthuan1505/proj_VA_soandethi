"""Khôi phục state và tệp cùng một transaction; không phục hồi khóa hay tác vụ AI cũ."""

import asyncio
import base64
import binascii
import io
import json
import math
import re
import sqlite3
import zipfile
from collections.abc import Collection, Mapping
from copy import deepcopy
from pathlib import Path
from typing import Any, Never
from uuid import UUID, uuid4

from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse
from PIL import Image
from pydantic import ValidationError

from mach_backend.ai_contract import AIError
from mach_backend.campaigns import (
    list_owner_campaigns,
    list_owner_reminders,
    validate_and_restore_campaigns,
    validate_and_restore_reminders,
)
from mach_backend.curriculum_sources import (
    CITABLE_LICENSE_STATUSES,
    CurriculumSourceCreate,
    compute_source_sha256,
)
from mach_backend.curriculum_sources import (
    SCHEMA_DDL as CURRICULUM_SCHEMA_DDL,
)
from mach_backend.local_documents import _decode_plain_text, pdf_pages
from mach_backend.matrix_import import MIME
from mach_backend.matrix_templates import (
    list_owner_matrix_templates,
    validate_and_restore_matrix_templates,
)
from mach_backend.notebook_chat import (
    list_owner_chat_turns,
    remap_file_ids_in_value,
    validate_and_restore_chat_turns,
)
from mach_backend.question_bank import (
    list_owner_question_bank,
    validate_and_restore_question_bank,
)
from mach_backend.studio_artifacts import (
    list_owner_studio_artifacts,
    validate_and_restore_studio_artifacts,
)

MAX_BACKUP = 150 * 1024 * 1024
MAX_FILE = 15 * 1024 * 1024
MAX_AUDIO_FILE = 20 * 1024 * 1024
BACKUP_PATHS = {"/api/workspace/restore/preview", "/api/workspace/restore"}
FILE_ID = re.compile(r"[A-Za-z0-9_-]{1,128}")
OFFICE = {
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "word/",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xl/",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation": "ppt/",
}
AUDIO_MIME = {
    ".wav": "audio/wav",
    ".mp3": "audio/mpeg",
    ".ogg": "audio/ogg",
    ".m4a": "audio/mp4",
    ".webm": "audio/webm",
}
_AUDIO_MIME_ALIASES = {
    "audio/wav": "wav",
    "audio/x-wav": "wav",
    "audio/wave": "wav",
    "audio/vnd.wave": "wav",
    "audio/mpeg": "mp3",
    "audio/mp3": "mp3",
    "audio/ogg": "ogg",
    "application/ogg": "ogg",
    "audio/mp4": "m4a",
    "audio/x-m4a": "m4a",
    "audio/m4a": "m4a",
    "audio/aac": "aac",
    "audio/webm": "webm",
}
EXAM_EXPORTS_NOTICE = (
    "Lịch sử bản in đã phát (exam_exports) gắn với kho nguồn và "
    "không di chuyển sang kho mới khi phục hồi JSON."
)
ATTACHMENT_MIME = {
    **MIME,
    ".txt": "text/plain",
    ".md": "text/markdown",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    **AUDIO_MIME,
}


def _has_valid_audio_magic(mime: str, raw: bytes) -> bool:
    kind = _AUDIO_MIME_ALIASES.get(mime.lower())
    if kind == "wav":
        return len(raw) >= 12 and raw[:4] == b"RIFF" and raw[8:12] == b"WAVE"
    if kind == "mp3":
        return raw.startswith(b"ID3") or (
            len(raw) >= 2 and raw[0] == 0xFF and (raw[1] & 0xE0) == 0xE0 and (raw[1] & 0x06) != 0
        )
    if kind == "ogg":
        return raw.startswith(b"OggS")
    if kind == "m4a":
        return len(raw) >= 12 and raw[4:8] == b"ftyp"
    if kind == "aac":
        return (len(raw) >= 12 and raw[4:8] == b"ftyp") or (
            len(raw) >= 2 and raw[0] == 0xFF and (raw[1] & 0xF6) == 0xF0
        )
    if kind == "webm":
        return raw.startswith(b"\x1a\x45\xdf\xa3")
    return False


def _count_owner_exam_exports(db: sqlite3.Connection, owner_id: str) -> int:
    try:
        row = db.execute(
            "SELECT COUNT(*) FROM exam_exports WHERE owner_id = ?",
            (owner_id,),
        ).fetchone()
    except sqlite3.OperationalError:
        return 0
    return int(row[0]) if row else 0


def invalid(message="Bản sao không đúng định dạng hoặc thiếu dữ liệu đề.") -> Never:
    raise AIError("invalid_backup", message)


def finite_float(value):
    number = float(value)
    if not math.isfinite(number):
        invalid("Bản sao chứa số không hợp lệ. Chưa thay dữ liệu.")
    return number


def file_references(value):
    """Duyệt cả history/undo/redo, không chỉ các nguồn đang mở."""
    found: dict[str, set[str]] = {}
    stack, count = [(value, 0)], 0
    while stack:
        item, depth = stack.pop()
        count += 1
        if depth > 50 or count > 500000:
            invalid("Bản sao quá phức tạp; hãy tách bớt lịch sử trước khi xuất.")
        if isinstance(item, dict):
            if item.get("fileId") is not None:
                key = item["fileId"]
                if not isinstance(key, str) or not FILE_ID.fullmatch(key):
                    invalid("Mã tệp trong bản sao không hợp lệ.")
                types = found.setdefault(key, set())
                name = item.get("name") or item.get("filename")
                if isinstance(name, str) and (
                    mime := ATTACHMENT_MIME.get(Path(name).suffix.lower())
                ):
                    types.add(mime)
                elif isinstance(item.get("mimeType"), str):
                    raw_mime = item["mimeType"].strip().lower()
                    if raw_mime in _AUDIO_MIME_ALIASES:
                        types.add(raw_mime)
            stack.extend((v, depth + 1) for v in item.values() if isinstance(v, (dict, list)))
        elif isinstance(item, list):
            stack.extend((v, depth + 1) for v in item if isinstance(v, (dict, list)))
    return found


def check_file(key, value, referenced_types):
    if not isinstance(key, str) or not FILE_ID.fullmatch(key) or not isinstance(value, str):
        invalid("Tệp đính kèm trong bản sao không hợp lệ.")
    match = re.fullmatch(r"data:([^;,]*)(?:;[^,]*)?;base64,([A-Za-z0-9+/=\s]+)", value)
    if match is None or len(value) > MAX_AUDIO_FILE * 4 // 3 + 200:
        invalid("Tệp đính kèm hỏng hoặc vượt 15 MB.")
    mime, encoded = match.groups()
    encoded = re.sub(r"\s+", "", encoded)
    generic = mime in {"", "application/octet-stream"}
    if generic:
        if len(referenced_types) != 1:
            invalid("Tệp trong bản sao thiếu loại hoặc có tên tham chiếu không nhất quán.")
        mime = next(iter(referenced_types))
    file_limit = MAX_AUDIO_FILE if mime.lower() in _AUDIO_MIME_ALIASES else MAX_FILE
    if len(value) > file_limit * 4 // 3 + 200:
        invalid(
            "Tệp âm thanh đính kèm hỏng hoặc vượt 20 MB."
            if file_limit == MAX_AUDIO_FILE
            else "Tệp đính kèm hỏng hoặc vượt 15 MB."
        )
    try:
        raw = base64.b64decode(encoded, validate=True)
        if len(raw) > file_limit:
            raise ValueError
        if mime in {"image/png", "image/jpeg", "image/webp"}:
            with Image.open(io.BytesIO(raw), formats=("PNG", "JPEG", "WEBP")) as image:
                if image.width * image.height > 20000000 or (
                    generic and mime != "image/" + (image.format or "").lower()
                ):
                    raise ValueError
                image.verify()
        elif mime == "application/pdf":
            pdf_pages(raw)
        elif mime in OFFICE:
            with zipfile.ZipFile(io.BytesIO(raw)) as archive:
                infos = archive.infolist()
                if (
                    len(infos) > 2000
                    or sum(max(0, info.file_size) for info in infos) > MAX_FILE * 3
                ):
                    raise ValueError
                for info in infos:
                    entry_name = info.filename
                    if (
                        entry_name.startswith(("/", "\\"))
                        or ":" in entry_name
                        or ".." in entry_name.replace("\\", "/").split("/")
                    ):
                        raise ValueError
                if not any(info.filename.startswith(OFFICE[mime]) for info in infos):
                    raise ValueError
        elif mime in {"text/plain", "text/markdown"}:
            _decode_plain_text(raw)
        elif mime.lower() in _AUDIO_MIME_ALIASES:
            if not _has_valid_audio_magic(mime, raw):
                raise ValueError
        else:
            raise ValueError
    except (
        ValueError,
        OSError,
        SyntaxError,
        binascii.Error,
        zipfile.BadZipFile,
        Image.DecompressionBombError,
    ):
        invalid("Nội dung tệp đính kèm hỏng hoặc không khớp loại tệp hỗ trợ.")
    return f"data:{mime};base64,{encoded}" if generic else value


def curriculum_records(backup):
    raw = backup.get("curriculumSources", [])
    if not isinstance(raw, list) or len(raw) > 10000:
        invalid("Kho học liệu trong bản sao không hợp lệ.")
    records = {}
    for item in raw:
        try:
            source_id = str(UUID(item["id"]))
            created_at, updated_at = item["created_at"], item["updated_at"]
            if (
                source_id != item["id"]
                or source_id in records
                or type(created_at) is not int
                or type(updated_at) is not int
                or not 0 < created_at <= updated_at <= 2**53 - 1
            ):
                raise ValueError
            payload = CurriculumSourceCreate.model_validate(
                {key: item[key] for key in CurriculumSourceCreate.model_fields}
            ).model_dump()
            if compute_source_sha256(payload) != item["sha256"]:
                raise ValueError
        except (KeyError, TypeError, AttributeError, ValidationError, ValueError):
            invalid("Có học liệu sai mã, phiên bản hoặc nội dung trong bản sao.")
        records[source_id] = (payload, created_at, updated_at, item["sha256"])
    return records


def insert_curriculum_records(db, owner, records, *, dry_run=False):
    if not records:
        return
    has_table = (
        db.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='curriculum_sources'"
        ).fetchone()
        is not None
    )
    if not has_table:
        if dry_run:
            return
        for stmt in CURRICULUM_SCHEMA_DDL.split(";"):
            sql = stmt.strip()
            if sql:
                db.execute(sql)
    for source_id, (payload, created_at, updated_at, digest) in records.items():
        restored = dict(payload)
        if restored["license_status"] in CITABLE_LICENSE_STATUSES:
            restored["license_status"] = "pending_review"
        restored_digest = compute_source_sha256(restored)
        existing = db.execute(
            "SELECT owner_id, sha256, updated_at FROM curriculum_sources WHERE id = ?",
            (source_id,),
        ).fetchone()
        if existing:
            if existing[0] != owner or existing[1] not in {digest, restored_digest}:
                invalid("Học liệu trùng mã với bản khác trong kho đích. Chưa thay dữ liệu.")
            if existing[2] != updated_at:
                invalid("Học liệu đã có phiên bản khác trong kho đích. Chưa thay dữ liệu.")
        elif not dry_run:
            db.execute(
                """
                INSERT INTO curriculum_sources (
                    id, owner_id, grade, subject, series, volume, chapter, lesson, title,
                    license_status, license_note, source_origin, locator, content_excerpt,
                    sha256, created_at, updated_at
                ) VALUES (
                    :id, :owner_id, :grade, :subject, :series, :volume, :chapter, :lesson, :title,
                    :license_status, :license_note, :source_origin, :locator, :content_excerpt,
                    :sha256, :created_at, :updated_at
                )
                """,
                {
                    **restored,
                    "id": source_id,
                    "owner_id": owner,
                    "sha256": restored_digest,
                    "created_at": created_at,
                    "updated_at": updated_at,
                },
            )


def _valid_truth_values(values: Any, *, allow_unanswered: bool) -> bool:
    return (
        isinstance(values, list)
        and len(values) == 4
        and all(type(value) is bool or (allow_unanswered and value is None) for value in values)
    )


def _validate_exam_entry(exam: Any, ids: set[str], *, require_full_fields: bool) -> dict[str, Any]:
    if not isinstance(exam, dict) or not isinstance(exam.get("id"), str) or exam["id"] in ids:
        invalid()
    if not exam["id"].strip():
        invalid()
    ids.add(exam["id"])
    title = exam.get("title")
    if not isinstance(title, str) or not title.strip():
        invalid("Đề trong bản sao thiếu tên đề hợp lệ.")
    if "revision" in exam and (type(exam["revision"]) is not int or exam["revision"] < 1):
        invalid("Phiên bản đề trong bản sao không hợp lệ.")

    required_lists = (
        ("questions", "docs", "matrix", "history", "undo", "redo", "chat", "data")
        if require_full_fields
        else ("questions",)
    )
    if any(not isinstance(exam.get(k), list) for k in required_lists):
        invalid()
    if not require_full_fields:
        for k in ("docs", "matrix", "history", "undo", "redo", "chat", "data"):
            if k in exam and exam[k] is not None and not isinstance(exam[k], list):
                invalid()
        if "quote" in exam and exam["quote"] is not None:
            if not isinstance(exam["quote"], dict) or not isinstance(
                exam["quote"].get("versions"), list
            ):
                invalid()
    elif not isinstance(exam.get("quote"), dict) or not isinstance(
        exam["quote"].get("versions"), list
    ):
        invalid()

    question_ids = set()
    normalized_questions = []
    for q in exam["questions"]:
        if (
            not isinstance(q, dict)
            or not isinstance(q.get("id"), str)
            or not q["id"].strip()
            or q["id"] in question_ids
        ):
            invalid("Mã câu bị thiếu hoặc trùng trong cùng đề.")
        if "v" in q and (type(q["v"]) is not int or q["v"] < 1):
            invalid("Phiên bản câu hỏi trong bản sao không hợp lệ.")
        question_ids.add(q["id"])
        kind, options, answer = q.get("type", "mcq"), q.get("options"), q.get("answer")
        if (
            kind not in ("mcq", "essay", "short", "truefalse")
            or not isinstance(q.get("stem"), str)
            or not isinstance(options, list)
            or any(not isinstance(v, str) for v in options)
        ):
            invalid("Câu hỏi trong bản sao không hợp lệ.")
        options_ok = (
            len(options) == 0
            if kind in {"essay", "short"}
            else (len(options) == 4 if kind == "truefalse" else 2 <= len(options) <= 6)
        )
        if not options_ok or type(q.get("level")) is not int or q["level"] not in range(4):
            invalid("Loại câu hoặc mức độ trong bản sao không hợp lệ.")
        answer_unknown = q.get("answerKnown") is False or (
            answer is None and q.get("answerKnown") is not True
        )
        if kind == "mcq":
            answer_ok = (answer_unknown and answer is None) or (
                type(answer) is int and 0 <= answer < len(options)
            )
        elif kind == "short":
            answer_ok = (
                isinstance(answer, str)
                or (answer_unknown and answer is None)
                or (
                    isinstance(q.get("answerText"), str)
                    and (answer is None or (type(answer) is int and answer == 0))
                )
            )
        elif kind == "essay":
            answer_ok = answer in (None, "") or (type(answer) is int and answer == 0)
            q = {**q, "answer": None}
        else:
            truth_values = q.get("truthValues")
            blank_answer = answer in (None, "", [])
            answer_unknown = answer_unknown or (blank_answer and q.get("answerKnown") is not True)
            truth_values_ok = _valid_truth_values(truth_values, allow_unanswered=answer_unknown)
            if (
                "truthValues" in q
                and not truth_values_ok
                and not (answer_unknown and truth_values in (None, []))
            ):
                invalid("Đáp án đúng–sai cần đủ bốn giá trị.")
            answer_ok = (
                (blank_answer and (answer_unknown or truth_values_ok))
                or (truth_values_ok and type(answer) is int and answer == 0)
                or _valid_truth_values(answer, allow_unanswered=answer_unknown)
            )
            # Các đề cũ dùng 0 làm giá trị giữ chỗ khi đáp án nằm trong truthValues.
            if answer_ok and (type(answer) is int or (blank_answer and answer is not None)):
                q = {**q, "answer": None}
        if not answer_ok:
            invalid("Đáp án trong bản sao không đúng dạng câu.")
        if (
            "answerText" in q
            and q["answerText"] is not None
            and not isinstance(q["answerText"], str)
        ):
            invalid("Đáp án trả lời ngắn cần là văn bản.")
        normalized_questions.append(q)
    for row in exam.get("matrix") or []:
        targets = row.get("targets") if isinstance(row, dict) else None
        if (
            not isinstance(targets, list)
            or len(targets) not in {3, 4}
            or any(type(v) is not int or not 0 <= v <= 100 for v in targets)
        ):
            invalid("Ma trận trong bản sao không hợp lệ.")

    normalized_exam = {**exam, "questions": normalized_questions}
    if require_full_fields:
        return normalized_exam
    normalized_exam = deepcopy(normalized_exam)
    normalized_exam.setdefault("revision", 1)
    for k in ("docs", "matrix", "history", "undo", "redo", "chat", "data"):
        if not isinstance(normalized_exam.get(k), list):
            normalized_exam[k] = []
    if not isinstance(normalized_exam.get("quote"), dict):
        normalized_exam["quote"] = {"text": "", "versions": []}
    return normalized_exam


def _remap_file_ids_in_value(value: Any, mapping: Mapping[str, str]) -> None:
    remap_file_ids_in_value(value, mapping)


def validate_backup(backup):
    if not isinstance(backup, dict) or type(backup.get("version")) is not int:
        invalid()
    fmt = backup.get("format")
    if fmt not in {"tro-ly-soan-de", "tro-ly-soan-de-batch"} or backup.get("version") != 1:
        invalid()
    files = backup.get("files", {})
    if files is None:
        files = {}
    if not isinstance(files, dict):
        invalid()

    if fmt == "tro-ly-soan-de-batch":
        if (
            "savedAt" in backup
            and backup["savedAt"] is not None
            and not isinstance(backup["savedAt"], str)
        ):
            invalid()
        raw_exams = backup.get("exams")
        if not isinstance(raw_exams, list) or not raw_exams or len(raw_exams) > 1000:
            invalid()
        ids: set[str] = set()
        normalized_exams = [
            _validate_exam_entry(exam, ids, require_full_fields=False) for exam in raw_exams
        ]
        state = {"exams": normalized_exams, "prefs": [], "current": normalized_exams[0]["id"]}
        references = file_references(
            [
                normalized_exams,
                backup.get("questionBank"),
                backup.get("studioArtifacts"),
                backup.get("notebookChatTurns"),
            ]
        )
        missing = references.keys() - files.keys()
        if missing:
            invalid(
                f"Bản sao thiếu {len(missing)} tệp gốc (kể cả lịch sử/hoàn tác). Chưa thay dữ liệu."
            )
        return (
            state,
            {
                key: check_file(key, value, references.get(key, set()))
                for key, value in files.items()
            },
            curriculum_records(backup),
        )

    state = backup.get("state")
    if not isinstance(state, dict) or not isinstance(state.get("prefs"), list):
        invalid()
    exams = state.get("exams")
    if not isinstance(exams, list) or not exams or len(exams) > 1000:
        invalid()
    ids = set()
    state = {
        **state,
        "exams": [_validate_exam_entry(exam, ids, require_full_fields=True) for exam in exams],
    }
    current = state.get("current")
    if not isinstance(current, str) or current not in ids:
        invalid("Bản sao thiếu đề đang mở.")
    references = file_references(
        [
            state,
            backup.get("questionBank"),
            backup.get("studioArtifacts"),
            backup.get("notebookChatTurns"),
        ]
    )
    missing = references.keys() - files.keys()
    if missing:
        invalid(
            f"Bản sao thiếu {len(missing)} tệp gốc (kể cả lịch sử/hoàn tác). Chưa thay dữ liệu."
        )
    return (
        state,
        {key: check_file(key, value, references.get(key, set())) for key, value in files.items()},
        curriculum_records(backup),
    )


def apply_matrix_template_records(db, owner, backup, *, dry_run=False):
    raw = backup.get("matrixTemplates")
    if raw is None:
        return 0
    try:
        return validate_and_restore_matrix_templates(db, owner, raw, dry_run=dry_run)
    except (ValidationError, ValueError, TypeError) as exc:
        message = str(exc)
        if "trong bản sao" in message or "kho đích" in message:
            invalid(message)
        invalid("Mẫu ma trận trong bản sao không hợp lệ.")


def apply_question_bank_records(
    db,
    owner,
    backup,
    *,
    file_remap: Mapping[str, str] | None = None,
    dry_run: bool = False,
):
    raw = backup.get("questionBank", [])
    if raw is None or raw == []:
        return 0
    payload = deepcopy(raw)
    if file_remap:
        remap_file_ids_in_value(payload, file_remap)
    try:
        return validate_and_restore_question_bank(db, owner, payload, dry_run=dry_run)
    except (ValidationError, ValueError, TypeError) as exc:
        message = str(exc)
        if "trong bản sao" in message or "kho đích" in message or "bản sao" in message:
            invalid(message)
        invalid("Ngân hàng câu hỏi trong bản sao không hợp lệ.")


def apply_campaign_records(
    db,
    owner,
    backup,
    *,
    exam_id_remap: Mapping[str, str] | None = None,
    skipped_exam_ids: Collection[str] | None = None,
    dry_run: bool = False,
):
    raw = backup.get("examCampaigns", [])
    if raw is None or raw == []:
        return 0
    try:
        return validate_and_restore_campaigns(
            db,
            owner,
            raw,
            exam_id_remap=exam_id_remap,
            skipped_exam_ids=skipped_exam_ids,
            dry_run=dry_run,
        )
    except (ValidationError, ValueError, TypeError) as exc:
        message = str(exc)
        if "trong bản sao" in message or "kho đích" in message or "bản sao" in message:
            invalid(message)
        invalid("Chiến dịch soạn đề trong bản sao không hợp lệ.")


def apply_reminder_records(
    db,
    owner,
    backup,
    *,
    exam_id_remap: Mapping[str, str] | None = None,
    skipped_exam_ids: Collection[str] | None = None,
    dry_run: bool = False,
):
    raw = backup.get("teacherReminders", [])
    if raw is None or raw == []:
        return 0
    try:
        return validate_and_restore_reminders(
            db,
            owner,
            raw,
            exam_id_remap=exam_id_remap,
            skipped_exam_ids=skipped_exam_ids,
            dry_run=dry_run,
        )
    except (ValidationError, ValueError, TypeError) as exc:
        message = str(exc)
        if "trong bản sao" in message or "kho đích" in message or "bản sao" in message:
            invalid(message)
        invalid("Nhắc lịch giáo viên trong bản sao không hợp lệ.")


def _apply_validated_records(fn, default_message: str) -> int:
    try:
        return fn()
    except (ValidationError, ValueError, TypeError) as exc:
        message = str(exc)
        if "trong bản sao" in message or "kho đích" in message or "bản sao" in message:
            invalid(message)
        invalid(default_message)


def apply_studio_artifact_records(
    db,
    owner,
    backup,
    *,
    valid_exam_ids: Collection[str] | None = None,
    exam_id_remap: Mapping[str, str] | None = None,
    file_remap: Mapping[str, str] | None = None,
    skipped_exam_ids: Collection[str] | None = None,
    replace_owner: bool = False,
    dry_run: bool = False,
) -> int:
    raw = backup.get("studioArtifacts")
    return _apply_validated_records(
        lambda: validate_and_restore_studio_artifacts(
            db,
            owner,
            raw,
            valid_exam_ids=valid_exam_ids,
            exam_id_remap=exam_id_remap,
            file_remap=file_remap,
            skipped_exam_ids=skipped_exam_ids,
            replace_owner=replace_owner,
            dry_run=dry_run,
        ),
        "Học liệu Studio trong bản sao không hợp lệ.",
    )


def apply_notebook_chat_turn_records(
    db,
    owner,
    backup,
    *,
    valid_exam_ids: Collection[str] | None = None,
    exam_id_remap: Mapping[str, str] | None = None,
    file_remap: Mapping[str, str] | None = None,
    skipped_exam_ids: Collection[str] | None = None,
    replace_owner: bool = False,
    dry_run: bool = False,
) -> int:
    raw = backup.get("notebookChatTurns")
    return _apply_validated_records(
        lambda: validate_and_restore_chat_turns(
            db,
            owner,
            raw,
            valid_exam_ids=valid_exam_ids,
            exam_id_remap=exam_id_remap,
            file_remap=file_remap,
            skipped_exam_ids=skipped_exam_ids,
            replace_owner=replace_owner,
            dry_run=dry_run,
        ),
        "Lịch sử hỏi đáp nguồn trong bản sao không hợp lệ.",
    )


def _collect_state_exam_ids(state: Mapping[str, Any]) -> set[str]:
    raw_exams = state.get("exams")
    raw_trash = state.get("trash")
    exams = raw_exams if isinstance(raw_exams, list) else []
    trash = raw_trash if isinstance(raw_trash, list) else []
    return {
        item["id"]
        for item in (*exams, *trash)
        if isinstance(item, dict) and isinstance(item.get("id"), str)
    }


def _is_batch_skip_colliding(backup: Mapping[str, Any]) -> bool:
    return (
        backup.get("skipDuplicateIds") is True
        or backup.get("skipExisting") is True
        or backup.get("onCollision") == "skip"
    )


def _prepare_batch_exams(
    current_state: Any,
    incoming_exams: list[dict[str, Any]],
    *,
    skip_colliding: bool,
    file_remap: Mapping[str, str] | None = None,
) -> tuple[list[dict[str, Any]], dict[str, str], set[str], set[str], int, int]:
    if not isinstance(current_state, dict):
        current_state = {"current": None, "exams": [], "prefs": []}
    existing_exams = list(current_state.get("exams") or [])
    raw_trash = current_state.get("trash")
    existing_trash = list(raw_trash) if isinstance(raw_trash, list) else []
    existing_ids = {
        e["id"]
        for e in (*existing_exams, *existing_trash)
        if isinstance(e, dict) and isinstance(e.get("id"), str)
    }
    merged_exams = list(existing_exams)
    exam_id_remap: dict[str, str] = {}
    skipped_exam_ids: set[str] = set()
    valid_batch_exam_ids: set[str] = set()
    imported_exams = 0
    skipped_exams = 0
    for incoming in incoming_exams:
        original_id = incoming["id"]
        exam_copy = deepcopy(incoming)
        if file_remap:
            _remap_file_ids_in_value(exam_copy, file_remap)
        if original_id in existing_ids:
            if skip_colliding:
                skipped_exams += 1
                skipped_exam_ids.add(original_id)
                continue
            new_id = str(uuid4())
            while new_id in existing_ids:
                new_id = str(uuid4())
            exam_id_remap[original_id] = new_id
            exam_copy["id"] = new_id
        existing_ids.add(exam_copy["id"])
        valid_batch_exam_ids.add(exam_copy["id"])
        merged_exams.append(exam_copy)
        imported_exams += 1
    return (
        merged_exams,
        exam_id_remap,
        skipped_exam_ids,
        valid_batch_exam_ids,
        imported_exams,
        skipped_exams,
    )


def _list_owner_curriculum_sources(db, owner_id: str) -> list[dict]:
    exists = db.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'curriculum_sources'"
    ).fetchone()
    if not exists:
        return []
    rows = db.execute(
        """
        SELECT id, grade, subject, series, volume, chapter, lesson, title,
               license_status, license_note, source_origin, locator, content_excerpt,
               sha256, created_at, updated_at
        FROM curriculum_sources
        WHERE owner_id = ?
        ORDER BY created_at ASC, id ASC
        """,
        (owner_id,),
    ).fetchall()
    out = []
    for row in rows:
        payload = {
            "grade": row[1],
            "subject": row[2],
            "series": row[3],
            "volume": row[4],
            "chapter": row[5],
            "lesson": row[6],
            "title": row[7],
            "license_status": row[8],
            "license_note": row[9],
            "source_origin": row[10],
            "locator": row[11],
            "content_excerpt": row[12],
        }
        out.append(
            {
                "id": row[0],
                **payload,
                "sha256": compute_source_sha256(payload),
                "created_at": row[14],
                "updated_at": row[15],
            }
        )
    return out


def export_workspace_extras(store):
    """Đóng gói các bảng SQLite mở rộng (Studio, hỏi đáp nguồn, chiến dịch, nhắc lịch)."""
    with store.connect() as db:
        db.execute("BEGIN")
        studio_artifacts = list_owner_studio_artifacts(db, store.owner)
        notebook_chat_turns = list_owner_chat_turns(db, store.owner)
        exam_campaigns = list_owner_campaigns(db, store.owner)
        teacher_reminders = list_owner_reminders(db, store.owner)
    return {
        "studioArtifacts": studio_artifacts,
        "notebookChatTurns": notebook_chat_turns,
        "examCampaigns": exam_campaigns,
        "teacherReminders": teacher_reminders,
    }


def export_workspace_backup(store):
    """Đóng gói snapshot sao lưu đầy đủ gồm state, files, templates, bank và học liệu."""
    with store.connect() as db:
        db.execute("BEGIN")
        state = store.get("state", db)["value"]
        files = {
            row[0].removeprefix("file:"): json.loads(row[1])
            for row in db.execute("SELECT key, value FROM kv WHERE key LIKE 'file:%'").fetchall()
        }
        matrix_templates = list_owner_matrix_templates(db, store.owner)
        question_bank = list_owner_question_bank(db, store.owner)
        curriculum_sources = _list_owner_curriculum_sources(db, store.owner)
        exam_campaigns = list_owner_campaigns(db, store.owner)
        teacher_reminders = list_owner_reminders(db, store.owner)
        studio_artifacts = list_owner_studio_artifacts(db, store.owner)
        notebook_chat_turns = list_owner_chat_turns(db, store.owner)
        if isinstance(state, dict):
            valid_exam_ids = _collect_state_exam_ids(state)
            studio_artifacts = [
                item for item in studio_artifacts if item.get("exam_id") in valid_exam_ids
            ]
            notebook_chat_turns = [
                item for item in notebook_chat_turns if item.get("exam_id") in valid_exam_ids
            ]
            used_file_ids = set(
                file_references([state, question_bank, studio_artifacts, notebook_chat_turns])
            )
            files = {fid: val for fid, val in files.items() if fid in used_file_ids}
        exam_exports_count = _count_owner_exam_exports(db, store.owner)
    return {
        "format": "tro-ly-soan-de",
        "version": 1,
        "state": state,
        "files": files,
        "matrixTemplates": matrix_templates,
        "questionBank": question_bank,
        "curriculumSources": curriculum_sources,
        "examCampaigns": exam_campaigns,
        "teacherReminders": teacher_reminders,
        "studioArtifacts": studio_artifacts,
        "notebookChatTurns": notebook_chat_turns,
        **(
            {
                "examExportsCount": exam_exports_count,
                "examExportsNotice": EXAM_EXPORTS_NOTICE,
            }
            if exam_exports_count > 0
            else {}
        ),
    }


def _resolve_batch_files(
    store,
    db: sqlite3.Connection,
    files: Mapping[str, str],
    *,
    apply_writes: bool,
) -> tuple[dict[str, str], int]:
    file_remap: dict[str, str] = {}
    imported_files = 0
    for key, value in files.items():
        existing_file = store.get("file:" + key, db)["value"]
        if existing_file is None:
            if apply_writes:
                store.put("file:" + key, value, db=db)
            imported_files += 1
        elif existing_file != value:
            new_key = f"{key[:90]}-{uuid4().hex[:8]}"
            while (
                new_key in files
                or new_key in file_remap.values()
                or store.get("file:" + new_key, db)["value"] is not None
            ):
                new_key = f"{key[:90]}-{uuid4().hex[:8]}"
            file_remap[key] = new_key
            if apply_writes:
                store.put("file:" + new_key, value, db=db)
            imported_files += 1
    return file_remap, imported_files


def restore(store, backup, base_revision):
    state, files, records = validate_backup(backup)
    raw_files = backup.get("files") or {}
    normalized_file_types = {
        key: value.split(";", 1)[0][5:]
        for key, value in files.items()
        if value != raw_files.get(key)
    }
    if backup.get("format") == "tro-ly-soan-de-batch":
        skip_colliding = _is_batch_skip_colliding(backup)
        with store.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            current_state = store.get("state", db)["value"]
            if not isinstance(current_state, dict):
                current_state = {"current": None, "exams": [], "prefs": []}
            file_remap, imported_files = _resolve_batch_files(store, db, files, apply_writes=True)

            (
                merged_exams,
                exam_id_remap,
                skipped_exam_ids,
                valid_batch_exam_ids,
                imported_exams,
                skipped_exams,
            ) = _prepare_batch_exams(
                current_state,
                state["exams"],
                skip_colliding=skip_colliding,
                file_remap=file_remap,
            )

            merged_state = {
                **current_state,
                "exams": merged_exams,
                "prefs": list(current_state.get("prefs") or []),
                "current": current_state.get("current")
                or (merged_exams[0]["id"] if merged_exams else None),
            }
            revision = store.put("state", merged_state, base_revision, db)
            insert_curriculum_records(db, store.owner, records)
            apply_matrix_template_records(db, store.owner, backup, dry_run=False)
            apply_question_bank_records(
                db,
                store.owner,
                backup,
                file_remap=file_remap,
                dry_run=False,
            )
            apply_campaign_records(
                db,
                store.owner,
                backup,
                exam_id_remap=exam_id_remap,
                skipped_exam_ids=skipped_exam_ids,
                dry_run=False,
            )
            apply_reminder_records(
                db,
                store.owner,
                backup,
                exam_id_remap=exam_id_remap,
                skipped_exam_ids=skipped_exam_ids,
                dry_run=False,
            )
            apply_studio_artifact_records(
                db,
                store.owner,
                backup,
                valid_exam_ids=valid_batch_exam_ids,
                exam_id_remap=exam_id_remap,
                file_remap=file_remap,
                skipped_exam_ids=skipped_exam_ids,
                replace_owner=False,
                dry_run=False,
            )
            apply_notebook_chat_turn_records(
                db,
                store.owner,
                backup,
                valid_exam_ids=valid_batch_exam_ids,
                exam_id_remap=exam_id_remap,
                file_remap=file_remap,
                skipped_exam_ids=skipped_exam_ids,
                replace_owner=False,
                dry_run=False,
            )
        return {
            "revision": revision,
            "restored": True,
            "mode": "merge_batch",
            "state": merged_state,
            "importedExams": imported_exams,
            "skippedExams": skipped_exams,
            "importedFiles": imported_files,
            "fileRemap": file_remap,
            "normalizedFileTypes": normalized_file_types,
            "examExportsMigrated": False,
            "examExportsWarning": EXAM_EXPORTS_NOTICE,
        }

    valid_full_exam_ids = _collect_state_exam_ids(state)
    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        revision = store.put("state", state, base_revision, db)
        insert_curriculum_records(db, store.owner, records)
        apply_matrix_template_records(db, store.owner, backup, dry_run=False)
        apply_question_bank_records(db, store.owner, backup, dry_run=False)
        apply_campaign_records(db, store.owner, backup, dry_run=False)
        apply_reminder_records(db, store.owner, backup, dry_run=False)
        apply_studio_artifact_records(
            db,
            store.owner,
            backup,
            valid_exam_ids=valid_full_exam_ids,
            replace_owner=True,
            dry_run=False,
        )
        apply_notebook_chat_turn_records(
            db,
            store.owner,
            backup,
            valid_exam_ids=valid_full_exam_ids,
            replace_owner=True,
            dry_run=False,
        )
        db.execute("DELETE FROM kv WHERE key LIKE 'file:%'")
        for key, value in files.items():
            store.put("file:" + key, value, db=db)
        # Snapshot phục hồi không được nhận kết quả AI đang chờ của kho trước.
        db.execute("DELETE FROM matrix_pending")
        db.execute("DELETE FROM matrix_trace")
        db.execute("DELETE FROM kv WHERE key LIKE 'matrix%'")
        db.execute("DELETE FROM kv WHERE key LIKE 'scoped-patch:%'")
    return {
        "revision": revision,
        "restored": True,
        "normalizedFileTypes": normalized_file_types,
        "examExportsMigrated": False,
        "examExportsWarning": EXAM_EXPORTS_NOTICE,
    }


def install_backup(app, store, runner, chat_lock, connection_lock):
    async def payload(request):
        raw = bytearray()
        async for chunk in request.stream():
            raw.extend(chunk)
            if len(raw) > MAX_BACKUP:
                raise HTTPException(413, "Bản sao vượt 150 MB.")
        try:
            return json.loads(
                raw,
                parse_float=finite_float,
                parse_constant=lambda _: invalid(
                    "Bản sao chứa số không hợp lệ. Chưa thay dữ liệu."
                ),
            )
        except (ValueError, RecursionError):
            invalid("Tệp JSON hỏng hoặc quá phức tạp. Chưa thay dữ liệu.")

    @app.get("/api/workspace/backup")
    def download_backup():
        return export_workspace_backup(store)

    @app.get("/api/workspace/backup/extras")
    def download_backup_extras():
        return JSONResponse(
            export_workspace_extras(store),
            headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
        )

    @app.post("/api/workspace/restore/preview")
    async def preview(request: Request):
        backup = await payload(request)

        def _preview_sync():
            state, files, records = validate_backup(backup)
            is_batch = backup.get("format") == "tro-ly-soan-de-batch"
            with store.connect() as db:
                db.execute("BEGIN")
                current_entry = store.get("state", db)
                revision = current_entry["revision"]
                current_state = current_entry["value"]
                insert_curriculum_records(db, store.owner, records, dry_run=True)
                template_count = apply_matrix_template_records(
                    db, store.owner, backup, dry_run=True
                )
                if is_batch:
                    file_remap, _ = _resolve_batch_files(store, db, files, apply_writes=False)
                    bank_count = apply_question_bank_records(
                        db,
                        store.owner,
                        backup,
                        file_remap=file_remap,
                        dry_run=True,
                    )
                    (
                        _,
                        exam_id_remap,
                        skipped_exam_ids,
                        valid_batch_exam_ids,
                        _,
                        _,
                    ) = _prepare_batch_exams(
                        current_state,
                        state["exams"],
                        skip_colliding=_is_batch_skip_colliding(backup),
                        file_remap=file_remap,
                    )
                    campaign_count = apply_campaign_records(
                        db,
                        store.owner,
                        backup,
                        exam_id_remap=exam_id_remap,
                        skipped_exam_ids=skipped_exam_ids,
                        dry_run=True,
                    )
                    reminder_count = apply_reminder_records(
                        db,
                        store.owner,
                        backup,
                        exam_id_remap=exam_id_remap,
                        skipped_exam_ids=skipped_exam_ids,
                        dry_run=True,
                    )
                    studio_count = apply_studio_artifact_records(
                        db,
                        store.owner,
                        backup,
                        valid_exam_ids=valid_batch_exam_ids,
                        exam_id_remap=exam_id_remap,
                        file_remap=file_remap,
                        skipped_exam_ids=skipped_exam_ids,
                        replace_owner=False,
                        dry_run=True,
                    )
                    turns_count = apply_notebook_chat_turn_records(
                        db,
                        store.owner,
                        backup,
                        valid_exam_ids=valid_batch_exam_ids,
                        exam_id_remap=exam_id_remap,
                        file_remap=file_remap,
                        skipped_exam_ids=skipped_exam_ids,
                        replace_owner=False,
                        dry_run=True,
                    )
                else:
                    bank_count = apply_question_bank_records(db, store.owner, backup, dry_run=True)
                    campaign_count = apply_campaign_records(db, store.owner, backup, dry_run=True)
                    reminder_count = apply_reminder_records(db, store.owner, backup, dry_run=True)
                    valid_full_exam_ids = _collect_state_exam_ids(state)
                    studio_count = apply_studio_artifact_records(
                        db,
                        store.owner,
                        backup,
                        valid_exam_ids=valid_full_exam_ids,
                        replace_owner=True,
                        dry_run=True,
                    )
                    turns_count = apply_notebook_chat_turn_records(
                        db,
                        store.owner,
                        backup,
                        valid_exam_ids=valid_full_exam_ids,
                        replace_owner=True,
                        dry_run=True,
                    )
                local_exports_count = _count_owner_exam_exports(db, store.owner)
            return (
                state,
                files,
                records,
                is_batch,
                revision,
                current_state,
                template_count,
                bank_count,
                campaign_count,
                reminder_count,
                studio_count,
                turns_count,
                local_exports_count,
            )

        (
            state,
            files,
            records,
            is_batch,
            revision,
            current_state,
            template_count,
            bank_count,
            campaign_count,
            reminder_count,
            studio_count,
            turns_count,
            local_exports_count,
        ) = await asyncio.to_thread(_preview_sync)
        raw_backup_exports_count = backup.get("examExportsCount")
        backup_exports_list = backup.get("examExports")
        backup_exports_count = (
            raw_backup_exports_count
            if type(raw_backup_exports_count) is int and raw_backup_exports_count >= 0
            else (len(backup_exports_list) if isinstance(backup_exports_list, list) else 0)
        )
        has_printed_exam = any(
            isinstance(ex, dict) and ex.get("workflowStatus") == "printed"
            for ex in state.get("exams", [])
        )
        show_exports_notice = bool(
            local_exports_count > 0
            or backup_exports_count > 0
            or has_printed_exam
            or "examExports" in backup
            or "examExportsCount" in backup
        )
        exports_warning_fields: dict[str, Any] = (
            {
                "examExportsCount": backup_exports_count or local_exports_count,
                "examExportsMigrated": False,
                "examExportsWarning": EXAM_EXPORTS_NOTICE,
                "warnings": [EXAM_EXPORTS_NOTICE],
            }
            if show_exports_notice
            else {}
        )
        if is_batch:
            existing_exams = (
                current_state.get("exams") or [] if isinstance(current_state, dict) else []
            )
            seen_titles = {
                e["title"].strip().casefold()
                for e in existing_exams
                if isinstance(e, dict) and isinstance(e.get("title"), str) and e["title"].strip()
            }
            duplicate_titles: list[str] = []
            for incoming in state["exams"]:
                title_clean = incoming["title"].strip()
                norm_title = title_clean.casefold()
                if norm_title in seen_titles and title_clean not in duplicate_titles:
                    duplicate_titles.append(title_clean)
                seen_titles.add(norm_title)
            return {
                "revision": revision,
                "mode": "merge_batch",
                "examCount": len(state["exams"]),
                "fileCount": len(files),
                "duplicateTitles": duplicate_titles,
                **({"curriculumSources": len(records)} if records else {}),
                **({"matrixTemplates": template_count} if template_count else {}),
                **({"questionBank": bank_count} if bank_count else {}),
                **({"examCampaigns": campaign_count} if campaign_count else {}),
                **({"teacherReminders": reminder_count} if reminder_count else {}),
                **({"studioArtifacts": studio_count} if studio_count else {}),
                **({"notebookChatTurns": turns_count} if turns_count else {}),
                **exports_warning_fields,
            }
        return {
            "revision": revision,
            **({"curriculumSources": len(records)} if records else {}),
            **({"matrixTemplates": template_count} if template_count else {}),
            **({"questionBank": bank_count} if bank_count else {}),
            **({"examCampaigns": campaign_count} if campaign_count else {}),
            **({"teacherReminders": reminder_count} if reminder_count else {}),
            **({"studioArtifacts": studio_count} if studio_count else {}),
            **({"notebookChatTurns": turns_count} if turns_count else {}),
            **exports_warning_fields,
            "exams": len(state["exams"]),
            "files": len(files),
            "prefs": len(state["prefs"]),
        }

    @app.post("/api/workspace/restore")
    async def apply(request: Request):
        backup = await payload(request)
        base = request.headers.get("if-match", "")
        if not base.isdigit():
            raise HTTPException(400, "Khôi phục cần phiên bản kho đã xem trước.")
        async with connection_lock:
            if runner.active or chat_lock.locked():
                raise AIError("job_limit", "Chờ tác vụ AI hoàn tất trước khi khôi phục.")
            return await asyncio.to_thread(restore, store, backup, int(base))
