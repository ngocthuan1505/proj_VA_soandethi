"""Studio học liệu của đề: tạo & lưu bền vững đề cương, thẻ hỏi–đáp, trắc nghiệm nháp từ nguồn."""

from __future__ import annotations

import json
import re
import sqlite3
import time
from collections.abc import Awaitable, Callable
from contextlib import AbstractContextManager
from typing import Any, Literal
from uuid import UUID, uuid4

from fastapi import FastAPI, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from mach_backend.ai_contract import AIError, option_text_key
from mach_backend.ai_safety import sanitize_json_latex_escapes
from mach_backend.ai_sources import is_teacher_owned_source
from mach_backend.source_policy import collect_status_map, require_citable_source

StudioKind = Literal["study_guide", "flashcards", "draft_quiz"]
ConnectCallable = Callable[[], AbstractContextManager[sqlite3.Connection]]
_FENCE_BLOCK_RE = re.compile(r"```(?:json)?\s*(.*?)\s*```", re.DOTALL | re.IGNORECASE)

_CREATE_STUDIO_SQL = """
CREATE TABLE IF NOT EXISTS studio_artifacts (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    exam_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    sources_json TEXT NOT NULL,
    created_at REAL NOT NULL,
    updated_at REAL NOT NULL
)
"""
_CREATE_STUDIO_IDX_SQL = """
CREATE INDEX IF NOT EXISTS idx_studio_artifacts_owner_exam
    ON studio_artifacts (owner_id, exam_id, created_at DESC)
"""

_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?])\s+|\n+")
_DEFAULT_TITLES: dict[StudioKind, str] = {
    "study_guide": "Đề cương ôn tập từ bộ nguồn",
    "flashcards": "Bộ thẻ hỏi–đáp từ bộ nguồn",
    "draft_quiz": "Bài trắc nghiệm nháp từ bộ nguồn",
}


class StudioCreateRequest(BaseModel):
    """Payload tạo sản phẩm Studio từ bộ nguồn đã chọn (chỉ dành cho giáo viên)."""

    model_config = ConfigDict(extra="ignore")

    kind: StudioKind
    title: str | None = Field(default=None, max_length=200)
    selectedSources: list[dict[str, Any]] | None = Field(default=None, max_length=50)
    sourceIds: list[str] | None = Field(default=None, max_length=50)
    count: int = Field(default=4, ge=1, le=20)
    teacher: bool = True
    audience: str = "teacher"
    sourceSendConsent: bool | None = None
    useAi: bool = False
    strictTeacherOnly: bool = False


def ensure_studio_schema(db: sqlite3.Connection) -> None:
    """Bảo đảm bảng SQLite `studio_artifacts` tồn tại."""
    db.execute(_CREATE_STUDIO_SQL)
    db.execute(_CREATE_STUDIO_IDX_SQL)


def _require_teacher_channel(*, teacher: bool, audience: str) -> None:
    if not teacher or str(audience or "").strip().lower() != "teacher":
        raise AIError(
            "teacher_only",
            "Studio học liệu chứa lời giải và đáp án nháp chỉ dành cho giáo viên; "
            "bản học sinh bị từ chối.",
            http_status=403,
        )


def _extract_source_facts(
    exam: dict[str, Any],
    selected_sources: list[dict[str, Any]] | None,
    source_ids: list[str] | None,
    *,
    db: sqlite3.Connection,
    strict_teacher: bool,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Chuẩn hóa nguồn chọn (sourceId, name, version) và trích câu dữ kiện gốc."""
    docs_by_id: dict[str, dict[str, Any]] = {}
    for doc in exam.get("docs") or []:
        if not isinstance(doc, dict):
            continue
        for key in ("id", "sourceId"):
            val = str(doc.get(key) or "").strip()
            if val:
                docs_by_id[val] = doc

    raw_items: list[dict[str, Any]] = []
    if selected_sources is not None:
        raw_items = [item for item in selected_sources if isinstance(item, dict)]
    elif source_ids is not None:
        for sid in source_ids:
            clean = str(sid or "").strip()
            if clean and clean in docs_by_id:
                raw_items.append(docs_by_id[clean])
    else:
        raw_items = [doc for doc in (exam.get("docs") or []) if isinstance(doc, dict)]

    status_map = collect_status_map(db, [*raw_items, *docs_by_id.values()])

    sources_meta: list[dict[str, Any]] = []
    facts: list[dict[str, Any]] = []
    seen_ids: set[str] = set()

    for idx, item in enumerate(raw_items, 1):
        sid = str(
            item.get("id") or item.get("sourceId") or item.get("docId") or f"src-{idx}"
        ).strip()
        if not sid or sid in seen_ids:
            continue
        seen_ids.add(sid)
        server_doc = docs_by_id.get(sid)
        require_citable_source(item, db=db, status_map=status_map)
        if server_doc is not None:
            require_citable_source(server_doc, db=db, status_map=status_map)
        if strict_teacher:
            if server_doc is not None and not is_teacher_owned_source(server_doc):
                continue
            if item.get("sample") or item.get("catalog") or item.get("communityToken"):
                continue

        name = str(
            item.get("name")
            or item.get("title")
            or (server_doc.get("name") if isinstance(server_doc, dict) else "")
            or (server_doc.get("title") if isinstance(server_doc, dict) else "")
            or f"Nguồn {idx}"
        ).strip()
        raw_ver = item.get("version")
        if raw_ver is None and isinstance(server_doc, dict):
            raw_ver = server_doc.get("version")
        try:
            version = max(1, int(raw_ver)) if raw_ver is not None else 1
        except (TypeError, ValueError):
            version = 1

        pages_collected: list[tuple[int, str, str]] = []
        raw_pages = item.get("pages")
        if isinstance(raw_pages, list) and raw_pages:
            for p_idx, p in enumerate(raw_pages, 1):
                if isinstance(p, dict) and str(p.get("text") or "").strip():
                    pages_collected.append(
                        (
                            int(p.get("number") or p_idx),
                            str(p.get("title") or "").strip(),
                            str(p["text"]).strip(),
                        )
                    )
        else:
            direct = str(
                item.get("content")
                or item.get("excerpt")
                or item.get("text")
                or item.get("sourceText")
                or ""
            ).strip()
            if direct:
                pno_raw = item.get("page") or item.get("pageNumber") or 1
                pno = int(pno_raw) if str(pno_raw).strip().isdigit() else 1
                pages_collected.append((pno, str(item.get("section") or "").strip(), direct))
            elif isinstance(server_doc, dict):
                doc_pages = server_doc.get("pages")
                if isinstance(doc_pages, list) and doc_pages:
                    for p_idx, p in enumerate(doc_pages, 1):
                        if isinstance(p, dict) and str(p.get("text") or "").strip():
                            pages_collected.append(
                                (
                                    int(p.get("number") or p_idx),
                                    str(p.get("title") or "").strip(),
                                    str(p["text"]).strip(),
                                )
                            )
                elif isinstance(server_doc.get("text"), str) and server_doc["text"].strip():
                    pages_collected.append((1, "", server_doc["text"].strip()))

        if not pages_collected:
            continue
        sources_meta.append({"sourceId": sid, "name": name, "version": version})
        for pno, heading, text in pages_collected:
            for sent in _SENTENCE_SPLIT_RE.split(text):
                clean_sent = " ".join(sent.split()).strip()
                if len(clean_sent) >= 12:
                    facts.append(
                        {
                            "sourceId": sid,
                            "sourceName": name,
                            "sourceVersion": version,
                            "page": pno,
                            "heading": heading or name,
                            "text": clean_sent,
                        }
                    )

    if not sources_meta or not facts:
        raise AIError(
            "missing_source",
            "Cần chọn ít nhất một nguồn có nội dung chữ hợp lệ để tạo học liệu Studio.",
            http_status=422,
        )
    return sources_meta, facts


def _build_study_guide_local(
    title: str,
    sources_meta: list[dict[str, Any]],
    facts: list[dict[str, Any]],
) -> dict[str, Any]:
    by_source: dict[str, list[dict[str, Any]]] = {}
    for fact in facts:
        by_source.setdefault(fact["sourceId"], []).append(fact)

    sections: list[dict[str, Any]] = []
    md_lines: list[str] = [f"# {title}", ""]
    for src in sources_meta:
        src_facts = by_source.get(src["sourceId"], [])[:6]
        if not src_facts:
            continue
        bullets = [f["text"] for f in src_facts]
        sections.append(
            {
                "heading": f"{src['name']} (v{src['version']})",
                "bullets": bullets,
                "sourceId": src["sourceId"],
                "sourceVersion": src["version"],
            }
        )
        md_lines.append(f"## {src['name']} (v{src['version']})")
        for bullet in bullets:
            md_lines.append(f"- {bullet}")
        md_lines.append("")

    content = "\n".join(md_lines).strip()
    if not content or not sections:
        raise AIError(
            "generation_failed", "Không dựng được nội dung đề cương ôn tập.", http_status=422
        )
    return {"content": content, "sections": sections}


def _build_flashcards_local(
    facts: list[dict[str, Any]],
    *,
    count: int,
) -> dict[str, Any]:
    items: list[dict[str, Any]] = []
    for idx, fact in enumerate(facts[: max(1, count)], 1):
        heading = fact["heading"]
        text = fact["text"]
        if ":" in text and len(text.split(":", 1)[0]) <= 80:
            lead, detail = text.split(":", 1)
            front = f"Trình bày nội dung về {lead.strip()} ({heading})?"
            back = detail.strip() or text
        else:
            front = f"Kiến thức trọng tâm #{idx} trong mục '{heading}' nêu nội dung gì?"
            back = text
        items.append(
            {
                "id": f"fc-{idx}",
                "front": front,
                "back": back,
                "sourceId": fact["sourceId"],
                "sourceVersion": fact["sourceVersion"],
                "page": fact["page"],
            }
        )
    if not items:
        raise AIError(
            "generation_failed", "Không dựng được thẻ hỏi–đáp từ bộ nguồn.", http_status=422
        )
    return {"items": items}


def _build_draft_quiz_local(
    facts: list[dict[str, Any]],
    *,
    count: int,
) -> dict[str, Any]:
    questions: list[dict[str, Any]] = []
    pool = [fact["text"] for fact in facts]
    for idx, fact in enumerate(facts[: max(1, count)], 1):
        correct = fact["text"]
        fallback_distractors = [
            f"Nội dung này không được đề cập trong '{fact['sourceName']}'.",
            "Nhận định ngược lại với dữ kiện nêu trong tài liệu gốc.",
            "Cả ba nhận định trên đều không có cơ sở trong bộ nguồn đã chọn.",
            "Tài liệu khẳng định mọi trường hợp đều có cùng kết quả.",
        ]
        seen = {correct.strip().casefold()}
        distractors = []
        for text in (*pool, *fallback_distractors):
            key = text.strip().casefold()
            if key and key not in seen:
                seen.add(key)
                distractors.append(text)
                if len(distractors) == 3:
                    break
        options = [correct, *distractors[:3]]
        answer_idx = idx % 4
        # Xoay vị trí đáp án đúng ổn định để không luôn nằm ở A
        rotated = options[-answer_idx:] + options[:-answer_idx] if answer_idx else options
        actual_ans = rotated.index(correct)
        questions.append(
            {
                "id": str(uuid4()),
                "type": "mcq",
                "level": 0,
                "points": round(10.0 / max(1, min(len(facts), count)), 2),
                "topic": fact["heading"][:120],
                "stem": (
                    f"Theo tài liệu '{fact['sourceName']}' (trang {fact['page']}), "
                    f"nhận định nào sau đây là chính xác về '{fact['heading']}'?"
                ),
                "options": rotated,
                "answer": actual_ans,
                "answerKnown": True,
                "explanation": (
                    f"Dẫn chứng trực tiếp từ {fact['sourceName']} "
                    f"(v{fact['sourceVersion']}, trang {fact['page']}): {correct}"
                ),
                "sourceId": fact["sourceId"],
                "sourceVersion": fact["sourceVersion"],
                "page": fact["page"],
            }
        )
    if not questions:
        raise AIError(
            "generation_failed",
            "Không dựng được bài trắc nghiệm nháp từ bộ nguồn.",
            http_status=422,
        )
    return {"questions": questions}


def _validate_generated_payload(kind: StudioKind, payload: Any) -> dict[str, Any]:
    if not isinstance(payload, dict):
        raise AIError(
            "generation_failed", "Kết quả tạo Studio không đúng định dạng.", http_status=502
        )
    if kind == "study_guide":
        content = str(payload.get("content") or "").strip()
        if not content:
            raise AIError("generation_failed", "Đề cương ôn tập tạo ra bị rỗng.", http_status=502)
        sections = payload.get("sections") if isinstance(payload.get("sections"), list) else []
        return {"content": content, "sections": sections}
    if kind == "flashcards":
        raw_items = payload.get("items")
        if not isinstance(raw_items, list) or not raw_items:
            raise AIError("generation_failed", "Bộ thẻ hỏi–đáp tạo ra bị rỗng.", http_status=502)
        clean_items = [
            item
            for item in raw_items
            if isinstance(item, dict)
            and str(item.get("front") or "").strip()
            and str(item.get("back") or "").strip()
        ]
        if not clean_items:
            raise AIError(
                "generation_failed", "Bộ thẻ hỏi–đáp không có thẻ hợp lệ.", http_status=502
            )
        return {"items": clean_items}
    raw_qs = payload.get("questions")
    if not isinstance(raw_qs, list) or not raw_qs:
        raise AIError("generation_failed", "Bài trắc nghiệm nháp tạo ra bị rỗng.", http_status=502)
    for q in raw_qs:
        options = q.get("options") if isinstance(q, dict) else None
        if not (
            isinstance(q, dict)
            and isinstance(q.get("stem"), str)
            and q["stem"].strip()
            and isinstance(options, list)
            and len(options) >= 2
            and all(isinstance(o, str) and o.strip() for o in options)
            and len({option_text_key(o) for o in options}) == len(options)
            and type(q.get("answer")) is int
            and 0 <= q["answer"] < len(options)
        ):
            raise AIError(
                "generation_failed",
                "Câu trắc nghiệm nháp có phương án hoặc đáp án không hợp lệ.",
                http_status=502,
            )
    return {"questions": raw_qs}


def _extract_studio_json(raw_content: Any) -> Any:
    """Trích xuất JSON sạch từ phản hồi AI (hỗ trợ khối ```json ... ``` và thoát LaTeX)."""
    if isinstance(raw_content, dict):
        return raw_content
    text = str(raw_content or "").strip()
    if not text:
        raise AIError("generation_failed", "Phản hồi AI cho Studio bị rỗng.", http_status=502)
    candidates: list[str] = []
    for match in _FENCE_BLOCK_RE.finditer(text):
        inner = match.group(1).strip()
        if inner:
            candidates.append(inner)
    candidates.append(text)
    start_obj = text.find("{")
    end_obj = text.rfind("}")
    if 0 <= start_obj < end_obj:
        sliced = text[start_obj : end_obj + 1].strip()
        if sliced and sliced not in candidates:
            candidates.append(sliced)
    for cand in candidates:
        for attempt in (sanitize_json_latex_escapes(cand), cand):
            try:
                parsed = json.loads(attempt)
            except (TypeError, ValueError):
                continue
            if isinstance(parsed, dict):
                return parsed
    raise AIError(
        "generation_failed", "Phản hồi AI cho Studio không phải JSON hợp lệ.", http_status=502
    )


async def _generate_via_ai(
    agent_call: Callable[[str, dict[str, Any]], Awaitable[dict[str, Any]]],
    *,
    kind: StudioKind,
    title: str,
    sources_meta: list[dict[str, Any]],
    facts: list[dict[str, Any]],
    count: int,
) -> dict[str, Any]:
    body = {
        "messages": [
            {
                "role": "system",
                "content": (
                    "Bạn tạo học liệu Studio bằng tiếng Việt bám sát nguồn đã chọn. "
                    "Trả JSON đúng cấu trúc theo kind ('study_guide': {content, sections}; "
                    "'flashcards': {items: [{front, back}]}; "
                    "'draft_quiz': {questions: [{type, stem, options, answer, explanation}]}). "
                    "Với trắc nghiệm, answer là chỉ số nguyên tính từ 0 trong danh sách options. "
                    "Không bịa dữ kiện ngoài nguồn."
                ),
            },
            {
                "role": "user",
                "content": json.dumps(
                    {
                        "kind": kind,
                        "title": title,
                        "count": count,
                        "sources": sources_meta,
                        "facts": facts[:20],
                    },
                    ensure_ascii=False,
                ),
            },
        ]
    }
    try:
        resp = await agent_call("studio_artifact", body)
    except AIError:
        raise
    except Exception as exc:
        raise AIError(
            "generation_failed", f"Kênh AI tạo học liệu Studio thất bại: {exc}", http_status=502
        ) from None
    raw_content = resp.get("content") if isinstance(resp, dict) else None
    parsed = _extract_studio_json(raw_content)
    return _validate_generated_payload(kind, parsed)


def _row_to_artifact(row: Any) -> dict[str, Any]:
    art_id, exam_id, kind, title, payload_json, sources_json, created_at, updated_at = row
    payload = json.loads(payload_json)
    sources = json.loads(sources_json)
    return {
        "id": art_id,
        "examId": exam_id,
        "kind": kind,
        "title": title,
        **payload,
        "sources": sources,
        "createdAt": created_at,
        "updatedAt": updated_at,
    }


def list_studio_artifacts(
    db: sqlite3.Connection,
    *,
    owner_id: str,
    exam_id: str,
) -> list[dict[str, Any]]:
    ensure_studio_schema(db)
    rows = db.execute(
        """
        SELECT id, exam_id, kind, title, payload_json, sources_json, created_at, updated_at
        FROM studio_artifacts
        WHERE owner_id = ? AND exam_id = ?
        ORDER BY created_at ASC, rowid ASC
        """,
        (owner_id, exam_id),
    ).fetchall()
    return [_row_to_artifact(r) for r in rows]


def register_studio_artifact_routes(
    app: FastAPI,
    store: Any,
    *,
    owner_id: str = "local",
    agent_call: Callable[[str, dict[str, Any]], Awaitable[dict[str, Any]]] | None = None,
) -> None:
    """Đăng ký tuyến `GET/POST/DELETE /api/exams/{exam_id}/studio` (khóa cứng kênh học sinh)."""
    with store.connect() as db:
        ensure_studio_schema(db)

    @app.get("/api/exams/{exam_id}/studio")
    def get_studio_artifacts(
        exam_id: UUID,
        request: Request,
        teacher: bool = Query(default=True),
        audience: str = Query(default="teacher"),
    ) -> JSONResponse:
        _ = request
        _require_teacher_channel(teacher=teacher, audience=audience)
        store.exam(exam_id)
        with store.connect() as db:
            artifacts = list_studio_artifacts(db, owner_id=owner_id, exam_id=str(exam_id))
        return JSONResponse(
            {"examId": str(exam_id), "artifacts": artifacts},
            headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
        )

    @app.post("/api/exams/{exam_id}/studio", status_code=201)
    async def create_studio_artifact(
        exam_id: UUID,
        body: StudioCreateRequest,
    ) -> JSONResponse:
        _require_teacher_channel(teacher=body.teacher, audience=body.audience)
        if body.sourceSendConsent is False or (body.useAi and body.sourceSendConsent is not True):
            raise AIError(
                "source_consent_required",
                "Cần xác nhận quyền gửi tài liệu nguồn trước khi tạo học liệu Studio.",
                http_status=403,
            )
        _, exam = store.exam(exam_id)
        with store.connect() as db:
            ensure_studio_schema(db)
            sources_meta, facts = _extract_source_facts(
                exam,
                body.selectedSources,
                body.sourceIds,
                db=db,
                strict_teacher=body.strictTeacherOnly or bool(exam.get("strictTeacherOnly")),
            )

        title = (body.title or "").strip() or _DEFAULT_TITLES[body.kind]
        if body.useAi:
            if agent_call is None:
                raise AIError(
                    "provider_unconfigured",
                    "Chưa cấu hình kênh AI để tạo học liệu Studio.",
                    http_status=503,
                )
            payload = await _generate_via_ai(
                agent_call,
                kind=body.kind,
                title=title,
                sources_meta=sources_meta,
                facts=facts,
                count=body.count,
            )
        elif body.kind == "study_guide":
            payload = _build_study_guide_local(title, sources_meta, facts)
        elif body.kind == "flashcards":
            payload = _build_flashcards_local(facts, count=body.count)
        else:
            payload = _build_draft_quiz_local(facts, count=body.count)

        validated_payload = _validate_generated_payload(body.kind, payload)
        artifact_id = str(uuid4())
        now = time.time()
        with store.connect() as db:
            ensure_studio_schema(db)
            db.execute(
                """
                INSERT INTO studio_artifacts (
                    id, owner_id, exam_id, kind, title,
                    payload_json, sources_json, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    artifact_id,
                    owner_id,
                    str(exam_id),
                    body.kind,
                    title,
                    json.dumps(validated_payload, ensure_ascii=False),
                    json.dumps(sources_meta, ensure_ascii=False),
                    now,
                    now,
                ),
            )
            saved_row = db.execute(
                """
                SELECT id, exam_id, kind, title, payload_json, sources_json, created_at, updated_at
                FROM studio_artifacts
                WHERE id = ? AND owner_id = ?
                """,
                (artifact_id, owner_id),
            ).fetchone()
        artifact = _row_to_artifact(saved_row)
        return JSONResponse(
            artifact,
            status_code=201,
            headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
        )

    @app.delete("/api/exams/{exam_id}/studio/{artifact_id}")
    def delete_studio_artifact(
        exam_id: UUID,
        artifact_id: str,
        teacher: bool = Query(default=True),
        audience: str = Query(default="teacher"),
    ) -> JSONResponse:
        _require_teacher_channel(teacher=teacher, audience=audience)
        store.exam(exam_id)
        with store.connect() as db:
            ensure_studio_schema(db)
            cursor = db.execute(
                "DELETE FROM studio_artifacts WHERE id = ? AND owner_id = ? AND exam_id = ?",
                (artifact_id, owner_id, str(exam_id)),
            )
            if cursor.rowcount == 0:
                raise AIError(
                    "artifact_not_found",
                    "Không tìm thấy sản phẩm Studio cần xóa trong đề hiện tại.",
                    http_status=404,
                )
        return JSONResponse(
            {"ok": True, "deletedId": artifact_id},
            headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
        )
