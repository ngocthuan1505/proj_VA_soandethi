"""Studio học liệu của đề: tạo & lưu bền vững đề cương, thẻ hỏi–đáp, trắc nghiệm nháp từ nguồn."""

from __future__ import annotations

import json
import math
import re
import sqlite3
import time
<<<<<<< HEAD
=======
import unicodedata
>>>>>>> origin/main
from collections.abc import Awaitable, Callable, Collection, Mapping
from contextlib import AbstractContextManager
from copy import deepcopy
from typing import Any, Literal, cast
from uuid import UUID, uuid4

from fastapi import FastAPI, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from mach_backend.ai_contract import AIError, normalize_question_type, option_text_key
from mach_backend.ai_safety import sanitize_json_latex_escapes
from mach_backend.ai_sources import is_teacher_owned_source
from mach_backend.exam_analytics import _detect_multiple_valid_options
<<<<<<< HEAD
from mach_backend.local_documents import parse_page_range
from mach_backend.notebook_chat import remap_file_ids_in_value
=======
from mach_backend.notebook_chat import _resolve_allowed_pages, remap_file_ids_in_value
>>>>>>> origin/main
from mach_backend.rich_patch import text_to_rich_doc
from mach_backend.source_policy import collect_status_map, require_citable_source

StudioKind = Literal["study_guide", "flashcards", "draft_quiz"]
_ALLOWED_STUDIO_KINDS: frozenset[str] = frozenset({"study_guide", "flashcards", "draft_quiz"})
MAX_RESTORE_STUDIO_ARTIFACTS = 5000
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
<<<<<<< HEAD
_FRONT_MATTER_RE = re.compile(
    r"\b(?:foreword|second edition|first edition|copyright|all rights reserved|"
    r"isbn|published by|david foster)\b",
    re.IGNORECASE,
)
=======
>>>>>>> origin/main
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


class StudioApplyQuizRequest(BaseModel):
    """Payload đưa câu nháp hoặc thẻ hỏi–đáp từ Studio vào cuối đề thi."""

    model_config = ConfigDict(extra="ignore")

    selectedIndices: list[int] | None = Field(default=None, max_length=200)
    expectedRevision: int | None = Field(default=None, ge=1)
    pointsPerQuestion: float = Field(default=0.25, gt=0.0, le=10.0)
    defaultLevel: int = Field(default=0, ge=0, le=3)
    teacher: bool = True
    audience: str = "teacher"


_QUESTION_BLOCK_FIELDS: tuple[str, ...] = (
    "answer",
    "answerText",
    "explanation",
    "figure",
    "options",
    "rubric",
    "stem",
    "truthValues",
)


def _resolve_studio_allowed_pages(
    item: Mapping[str, Any],
    server_doc: Mapping[str, Any] | None,
    *,
    source_id: str,
    assistant_source_pages: Mapping[str, Any] | None,
) -> set[int] | None:
    turn_item: Mapping[str, Any] = {} if (server_doc is not None and item is server_doc) else item
    return _resolve_allowed_pages(
        turn_item,
        server_doc,
        source_id=source_id,
        assistant_source_pages=assistant_source_pages,
    )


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


def _extract_exam_question_facts(
    exam: Mapping[str, Any],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]] | None:
    """Trích dữ kiện từ câu hỏi trong đề khi chưa chọn nguồn ngoài nào."""
    raw_questions = exam.get("questions")
    if not isinstance(raw_questions, list) or not raw_questions:
        return None

    source_id = "exam-questions"
    source_name = (
        unicodedata.normalize("NFC", str(exam.get("title") or "").strip())
        or "Nội dung đề đang soạn"
    )
    raw_rev = exam.get("revision")
    try:
        source_version = (
            max(1, int(raw_rev)) if raw_rev is not None and not isinstance(raw_rev, bool) else 1
        )
    except (TypeError, ValueError):
        source_version = 1
    heading = "Nội dung đề"

    facts: list[dict[str, Any]] = []
    seen_texts: set[str] = set()
    for question in raw_questions:
        if not isinstance(question, Mapping):
            continue
        chunks: list[str] = []
        stem = question.get("stem")
        if isinstance(stem, str) and stem.strip():
            chunks.append(unicodedata.normalize("NFC", stem.strip()))
        qtype = normalize_question_type(question.get("type"), default="mcq")
        answer_known = question.get("answerKnown")
        options = question.get("options")
        if qtype == "mcq":
            answer = question.get("answer")
            if (
                answer_known is not False
                and isinstance(options, list)
                and type(answer) is int
                and 0 <= answer < len(options)
            ):
                opt = options[answer]
                if isinstance(opt, str) and opt.strip():
                    chunks.append(unicodedata.normalize("NFC", opt.strip()))
        elif qtype == "truefalse":
            truth_values = question.get("truthValues")
            if (
                answer_known is not False
                and isinstance(options, list)
                and isinstance(truth_values, (list, tuple))
            ):
                for idx, opt in enumerate(options):
                    if (
                        idx < len(truth_values)
                        and truth_values[idx] is True
                        and isinstance(opt, str)
                        and opt.strip()
                    ):
                        chunks.append(unicodedata.normalize("NFC", opt.strip()))
        elif qtype == "short":
            answer_text = question.get("answerText")
            if answer_known is not False and isinstance(answer_text, str) and answer_text.strip():
                chunks.append(unicodedata.normalize("NFC", answer_text.strip()))
        explanation = question.get("explanation")
        if isinstance(explanation, str) and explanation.strip():
            chunks.append(unicodedata.normalize("NFC", explanation.strip()))
        for chunk in chunks:
            for sent in _SENTENCE_SPLIT_RE.split(chunk):
                clean_sent = unicodedata.normalize("NFC", " ".join(sent.split()).strip())
                key = clean_sent.casefold()
                if len(clean_sent) >= 12 and key not in seen_texts:
                    seen_texts.add(key)
                    facts.append(
                        {
                            "sourceId": source_id,
                            "sourceName": source_name,
                            "sourceVersion": source_version,
                            "page": 1,
                            "heading": heading,
                            "text": clean_sent,
                        }
                    )

    if not facts:
        return None
    sources_meta = [{"sourceId": source_id, "name": source_name, "version": source_version}]
    return sources_meta, facts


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
    raw_page_map = exam.get("assistantSourcePages")
    assistant_source_pages = raw_page_map if isinstance(raw_page_map, Mapping) else None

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

        name = unicodedata.normalize(
            "NFC",
            str(
                item.get("name")
                or item.get("title")
                or (server_doc.get("name") if isinstance(server_doc, dict) else "")
                or (server_doc.get("title") if isinstance(server_doc, dict) else "")
                or f"Nguồn {idx}"
            ).strip(),
        )
        raw_ver = (
            server_doc.get("version")
            if isinstance(server_doc, dict) and server_doc.get("version") is not None
            else item.get("version")
        )
        try:
            version = (
                max(1, int(raw_ver)) if raw_ver is not None and not isinstance(raw_ver, bool) else 1
            )
        except (TypeError, ValueError):
            version = 1

        allowed_pages = _resolve_studio_allowed_pages(
            item,
            server_doc,
            source_id=sid,
            assistant_source_pages=assistant_source_pages,
        )
        if allowed_pages is not None and not allowed_pages:
            continue

        pages_collected: list[tuple[int, str, str]] = []
        # The browser sends previews capped at 4,000 characters. Prefer the
        # persisted document so page numbers and quotations remain verifiable.
        content_item = (
            server_doc
            if isinstance(server_doc, dict) and (server_doc.get("pages") or server_doc.get("text"))
            else item
        )
        raw_pages = content_item.get("pages")
        if isinstance(raw_pages, list) and raw_pages:
            for p_idx, p in enumerate(raw_pages, 1):
                if isinstance(p, dict) and str(p.get("text") or "").strip():
                    pno = int(p.get("number") or p_idx)
                    if allowed_pages is not None and pno not in allowed_pages:
                        continue
                    pages_collected.append(
                        (
                            pno,
                            str(p.get("title") or "").strip(),
                            str(p["text"]).strip(),
                        )
                    )
        else:
            direct = str(
                content_item.get("content")
                or content_item.get("excerpt")
                or content_item.get("text")
                or content_item.get("sourceText")
                or ""
            ).strip()
            if direct:
                pno_raw = content_item.get("page") or content_item.get("pageNumber") or 1
                pno = int(pno_raw) if str(pno_raw).strip().isdigit() else 1
                if allowed_pages is None or pno in allowed_pages:
                    pages_collected.append(
                        (pno, str(content_item.get("section") or "").strip(), direct)
                    )
            elif isinstance(server_doc, dict):
                doc_pages = server_doc.get("pages")
                if isinstance(doc_pages, list) and doc_pages:
                    for p_idx, p in enumerate(doc_pages, 1):
                        if isinstance(p, dict) and str(p.get("text") or "").strip():
                            pno = int(p.get("number") or p_idx)
                            if allowed_pages is not None and pno not in allowed_pages:
                                continue
                            pages_collected.append(
                                (
                                    pno,
                                    str(p.get("title") or "").strip(),
                                    str(p["text"]).strip(),
                                )
                            )
                elif isinstance(server_doc.get("text"), str) and server_doc["text"].strip():
                    if allowed_pages is None or 1 in allowed_pages:
                        pages_collected.append((1, "", server_doc["text"].strip()))

        if not pages_collected:
            continue
        sources_meta.append({"sourceId": sid, "name": name, "version": version})
        for pno, heading, text in pages_collected:
            clean_heading = unicodedata.normalize("NFC", heading) if heading else name
            for sent in _SENTENCE_SPLIT_RE.split(text):
                clean_sent = unicodedata.normalize("NFC", " ".join(sent.split()).strip())
                if len(clean_sent) >= 12:
                    facts.append(
                        {
                            "sourceId": sid,
                            "sourceName": name,
                            "sourceVersion": version,
                            "page": pno,
                            "heading": clean_heading,
                            "text": clean_sent,
                            "pageText": " ".join(text.split()),
                        }
                    )

    if not selected_sources and not source_ids and (not sources_meta or not facts):
        fallback = _extract_exam_question_facts(exam)
        if fallback is not None:
            return fallback

    if not sources_meta or not facts:
        raise AIError(
            "missing_source",
            "Cần chọn ít nhất một nguồn có nội dung chữ hợp lệ để tạo học liệu Studio.",
            http_status=422,
        )
    return sources_meta, facts


<<<<<<< HEAD
def _content_facts(facts: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Prefer substantive pages while retaining page-one-only documents."""
    substantive = [
        fact for fact in facts if not _FRONT_MATTER_RE.search(str(fact.get("text") or ""))
    ]
    if not substantive:
        return facts
    by_page: dict[tuple[str, int], list[dict[str, Any]]] = {}
    for fact in substantive:
        key = (str(fact.get("sourceId") or ""), int(fact.get("page") or 1))
        by_page.setdefault(key, []).append(fact)
    keys = sorted(by_page, key=lambda key: (key[1] == 1, key[1], key[0]))
    ordered: list[dict[str, Any]] = []
    depth = 0
    while len(ordered) < len(substantive):
        for key in keys:
            if depth < len(by_page[key]):
                ordered.append(by_page[key][depth])
        depth += 1
    return ordered


def _ground_generated_items(
    kind: StudioKind, payload: dict[str, Any], facts: list[dict[str, Any]]
) -> dict[str, Any]:
    """Attach only quotations that exist verbatim on a selected source page."""
    if kind not in {"draft_quiz", "flashcards"}:
        return payload
    key = "questions" if kind == "draft_quiz" else "items"
    for item in payload[key]:
        if not isinstance(item, dict):
            continue
        quote = " ".join(str(item.get("quote") or "").split())
        source_id = str(item.get("sourceId") or "").strip()
        page = item.get("page")
        matches = [
            fact
            for fact in facts
            if (not source_id or fact["sourceId"] == source_id)
            and (page is None or fact["page"] == page)
            and quote
            and quote in fact.get("pageText", fact["text"])
        ]
        if not matches:
            raise AIError(
                "source_quote_unverified",
                "AI chưa trích được đoạn nguyên văn đúng trang tài liệu; hãy tạo lại học liệu.",
                http_status=422,
            )
        fact = matches[0]
        item.update(
            sourceId=fact["sourceId"],
            sourceVersion=fact["sourceVersion"],
            page=fact["page"],
            quote=quote,
        )
    return payload


def _verify_artifact_quote(item: Mapping[str, Any], exam: Mapping[str, Any]) -> None:
    """Recheck citations against the current persisted document before applying."""
    source_id = str(item.get("sourceId") or "").strip()
    doc = next(
        (
            d
            for d in exam.get("docs", [])
            if isinstance(d, dict) and str(d.get("id") or d.get("sourceId") or "") == source_id
        ),
        None,
    )
    if doc is None:
        return
    quote = " ".join(str(item.get("quote") or "").split())
    page = item.get("page")
    pages = doc.get("pages")
    if not isinstance(pages, list):
        pages = [{"number": 1, "text": doc.get("text") or ""}]
    verified = any(
        isinstance(p, dict)
        and (p.get("number") or idx) == page
        and quote
        and quote in " ".join(str(p.get("text") or "").split())
        for idx, p in enumerate(pages, 1)
    )
    if not verified:
        raise AIError(
            "source_quote_unverified",
            "Đoạn trích không còn khớp với tài liệu gốc; "
            "hãy tạo lại học liệu trước khi đưa vào đề.",
            http_status=422,
        )


=======
>>>>>>> origin/main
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
        seen = {option_text_key(correct).casefold()}
        distractors: list[str] = []
        for text in (*pool, *fallback_distractors):
            key = option_text_key(text).casefold()
            if not key or key in seen:
                continue
            if (
                _detect_multiple_valid_options(
                    {"type": "mcq", "options": [correct, *distractors, text]}, "mcq"
                )
                is not None
            ):
                continue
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
            and 2 <= len(options) <= 6
            and all(isinstance(o, str) and o.strip() for o in options)
            and len({option_text_key(o) for o in options}) == len(options)
            and _detect_multiple_valid_options({"type": "mcq", "options": options}, "mcq") is None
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
<<<<<<< HEAD
                    "Mỗi câu hỏi/thẻ phải có sourceId, page và quote là một đoạn nguyên văn "
                    "trong facts cùng nguồn và trang. Không dùng bìa sách, "
                    "mục lục hoặc lời nói đầu "
                    "làm kiến thức; không bịa dữ kiện ngoài nguồn."
=======
                    "Không bịa dữ kiện ngoài nguồn."
>>>>>>> origin/main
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


def _studio_table_exists(db: sqlite3.Connection) -> bool:
    return (
        db.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='studio_artifacts'"
        ).fetchone()
        is not None
    )


def list_studio_artifacts(
    db: sqlite3.Connection,
    *,
    owner_id: str,
    exam_id: str,
) -> list[dict[str, Any]]:
    if not _studio_table_exists(db):
        return []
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


def list_owner_studio_artifacts(db: sqlite3.Connection, owner_id: str) -> list[dict[str, Any]]:
    """Đọc toàn bộ học liệu Studio của một chủ sở hữu để phục vụ sao lưu."""
    if not _studio_table_exists(db):
        return []
    rows = db.execute(
        """
        SELECT id, exam_id, kind, title, payload_json, sources_json, created_at, updated_at
        FROM studio_artifacts
        WHERE owner_id = ?
        ORDER BY created_at ASC, id ASC
        """,
        (owner_id,),
    ).fetchall()
    return [
        {
            "id": row[0],
            "exam_id": row[1],
            "kind": row[2],
            "title": row[3],
            "payload": json.loads(row[4]),
            "sources": json.loads(row[5]),
            "created_at": row[6],
            "updated_at": row[7],
        }
        for row in rows
    ]


def _insert_studio_artifact_row(
    db: sqlite3.Connection,
    owner_id: str,
    rec: tuple[str, str, StudioKind, str, dict[str, Any], list[dict[str, Any]], float, float],
) -> None:
    art_id, target_exam_id, kind, title, payload_obj, sources_obj, created_val, updated_val = rec
    db.execute(
        """
        INSERT INTO studio_artifacts (
            id, owner_id, exam_id, kind, title,
            payload_json, sources_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            art_id,
            owner_id,
            target_exam_id,
            kind,
            title,
            json.dumps(payload_obj, ensure_ascii=False),
            json.dumps(sources_obj, ensure_ascii=False),
            created_val,
            updated_val,
        ),
    )


def validate_and_restore_studio_artifacts(
    db: sqlite3.Connection,
    owner_id: str,
    raw_items: Any,
    *,
    valid_exam_ids: Collection[str] | None = None,
    exam_id_remap: Mapping[str, str] | None = None,
    file_remap: Mapping[str, str] | None = None,
    skipped_exam_ids: Collection[str] | None = None,
    replace_owner: bool = False,
    dry_run: bool = False,
) -> int:
    """Kiểm tra chặt và khôi phục bảng `studio_artifacts` trong transaction sao lưu."""
    if raw_items is None:
        if replace_owner and not dry_run:
            ensure_studio_schema(db)
            db.execute("DELETE FROM studio_artifacts WHERE owner_id = ?", (owner_id,))
        return 0
    if not isinstance(raw_items, list) or len(raw_items) > MAX_RESTORE_STUDIO_ARTIFACTS:
        raise ValueError("Danh sách học liệu Studio trong bản sao không hợp lệ.")

    seen_ids: set[str] = set()
    validated_items: list[
        tuple[str, str, StudioKind, str, dict[str, Any], list[dict[str, Any]], float, float]
    ] = []

    for item in raw_items:
        if not isinstance(item, dict):
            raise ValueError("Mục học liệu Studio trong bản sao không đúng cấu trúc.")
        raw_id = item.get("id")
        if not isinstance(raw_id, str):
            raise ValueError("Mã học liệu Studio trong bản sao không hợp lệ.")
        try:
            parsed_uuid = UUID(raw_id)
        except (ValueError, TypeError, AttributeError):
            raise ValueError("Mã học liệu Studio trong bản sao không hợp lệ.") from None
        if str(parsed_uuid) != raw_id or raw_id in seen_ids:
            raise ValueError("Mã học liệu Studio trong bản sao bị sai hoặc trùng lặp.")
        seen_ids.add(raw_id)

        raw_exam_id = item["exam_id"] if "exam_id" in item else item.get("examId")
        if not isinstance(raw_exam_id, str) or not raw_exam_id.strip() or len(raw_exam_id) > 128:
            raise ValueError("Mã đề của học liệu Studio trong bản sao không hợp lệ.")
        exam_id = raw_exam_id.strip()

        raw_kind = item.get("kind")
        if not isinstance(raw_kind, str) or raw_kind not in _ALLOWED_STUDIO_KINDS:
            raise ValueError("Loại học liệu Studio trong bản sao không hợp lệ.")
        kind = cast(StudioKind, raw_kind)

        raw_title = item.get("title")
        if not isinstance(raw_title, str) or not raw_title.strip() or len(raw_title) > 200:
            raise ValueError("Tiêu đề học liệu Studio trong bản sao không hợp lệ.")
        title = raw_title.strip()

        raw_payload = item.get("payload")
        if not isinstance(raw_payload, dict):
            raise ValueError("Nội dung học liệu Studio trong bản sao không đúng cấu trúc.")
        if kind == "study_guide":
            if not isinstance(raw_payload.get("content"), str):
                raise ValueError("Đề cương ôn tập trong bản sao thiếu nội dung văn bản hợp lệ.")
            if (
                "sections" in raw_payload
                and raw_payload.get("sections") is not None
                and not isinstance(raw_payload.get("sections"), list)
            ):
                raise ValueError("Danh sách mục trong đề cương Studio của bản sao không hợp lệ.")
        try:
            validated_payload = _validate_generated_payload(kind, raw_payload)
        except AIError as exc:
            raise ValueError(str(exc)) from None
        if kind == "flashcards":
            raw_cards = raw_payload.get("items")
            if not isinstance(raw_cards, list) or len(validated_payload["items"]) != len(raw_cards):
                raise ValueError("Bộ thẻ hỏi–đáp trong bản sao chứa thẻ không hợp lệ.")
        payload_copy = deepcopy(validated_payload)
        try:
            json.dumps(payload_copy, ensure_ascii=False, allow_nan=False)
        except (TypeError, ValueError):
            raise ValueError("Nội dung học liệu Studio trong bản sao chứa dữ liệu hỏng.") from None

        raw_sources = item.get("sources")
        if (
            not isinstance(raw_sources, list)
            or len(raw_sources) > 100
            or not all(isinstance(src, dict) for src in raw_sources)
        ):
            raise ValueError("Danh sách nguồn của học liệu Studio trong bản sao không hợp lệ.")
        sources_copy = deepcopy(raw_sources)
        try:
            json.dumps(sources_copy, ensure_ascii=False, allow_nan=False)
        except (TypeError, ValueError):
            raise ValueError("Nguồn của học liệu Studio trong bản sao chứa dữ liệu hỏng.") from None

        raw_created = item["created_at"] if "created_at" in item else item.get("createdAt")
        raw_updated = item["updated_at"] if "updated_at" in item else item.get("updatedAt")
        if (
            isinstance(raw_created, bool)
            or isinstance(raw_updated, bool)
            or not isinstance(raw_created, (int, float))
            or not isinstance(raw_updated, (int, float))
        ):
            raise ValueError("Mốc thời gian học liệu Studio trong bản sao không hợp lệ.")
        created_val = float(raw_created)
        updated_val = float(raw_updated)
        if (
            not math.isfinite(created_val)
            or not math.isfinite(updated_val)
            or created_val <= 0
            or updated_val <= 0
            or created_val > updated_val
        ):
            raise ValueError("Mốc thời gian học liệu Studio trong bản sao không hợp lệ.")

        validated_items.append(
            (
                raw_id,
                exam_id,
                kind,
                title,
                payload_copy,
                sources_copy,
                created_val,
                updated_val,
            )
        )

    skipped_set = set(skipped_exam_ids or ())
    remap_exams = dict(exam_id_remap or {})
    remap_files = dict(file_remap or {})
    filtered_items: list[
        tuple[str, str, str, StudioKind, str, dict[str, Any], list[dict[str, Any]], float, float]
    ] = []

    for (
        art_id,
        exam_id,
        kind,
        title,
        payload_obj,
        sources_obj,
        created_val,
        updated_val,
    ) in validated_items:
        if exam_id in skipped_set:
            continue
        target_exam_id = remap_exams.get(exam_id, exam_id)
        if valid_exam_ids is not None and target_exam_id not in valid_exam_ids:
            raise ValueError("Học liệu Studio trong bản sao trỏ tới mã đề không tồn tại.")
        final_sources = deepcopy(sources_obj)
        if remap_files:
            remap_file_ids_in_value(final_sources, remap_files)
        filtered_items.append(
            (
                art_id,
                exam_id,
                target_exam_id,
                kind,
                title,
                payload_obj,
                final_sources,
                created_val,
                updated_val,
            )
        )

    ensure_studio_schema(db)
    if replace_owner:
        for art_id, *_ in filtered_items:
            existing = db.execute(
                "SELECT owner_id FROM studio_artifacts WHERE id = ?",
                (art_id,),
            ).fetchone()
            if existing is not None and existing[0] != owner_id:
                raise ValueError(
                    "Học liệu Studio trùng mã với dữ liệu của tài khoản khác trong kho đích."
                )
        if not dry_run:
            db.execute("DELETE FROM studio_artifacts WHERE owner_id = ?", (owner_id,))
            for (
                art_id,
                _orig_exam_id,
                target_exam_id,
                kind,
                title,
                payload_obj,
                final_sources,
                created_val,
                updated_val,
            ) in filtered_items:
                _insert_studio_artifact_row(
                    db,
                    owner_id,
                    (
                        art_id,
                        target_exam_id,
                        kind,
                        title,
                        payload_obj,
                        final_sources,
                        created_val,
                        updated_val,
                    ),
                )
        return len(filtered_items)

    allocated_ids: set[str] = {item[0] for item in filtered_items}
    to_insert: list[
        tuple[str, str, StudioKind, str, dict[str, Any], list[dict[str, Any]], float, float]
    ] = []
    for (
        art_id,
        orig_exam_id,
        target_exam_id,
        kind,
        title,
        payload_obj,
        final_sources,
        created_val,
        updated_val,
    ) in filtered_items:
        existing = db.execute(
            """
            SELECT owner_id, exam_id, kind, title, payload_json,
                   sources_json, created_at, updated_at
            FROM studio_artifacts
            WHERE id = ?
            """,
            (art_id,),
        ).fetchone()
        if existing is not None:
            if orig_exam_id in remap_exams or existing[0] != owner_id:
                new_art_id = str(uuid4())
                while (
                    new_art_id in allocated_ids
                    or db.execute(
                        "SELECT 1 FROM studio_artifacts WHERE id = ?", (new_art_id,)
                    ).fetchone()
                    is not None
                ):
                    new_art_id = str(uuid4())
                allocated_ids.add(new_art_id)
                to_insert.append(
                    (
                        new_art_id,
                        target_exam_id,
                        kind,
                        title,
                        payload_obj,
                        final_sources,
                        created_val,
                        updated_val,
                    )
                )
            else:
                same = (
                    existing[0] == owner_id
                    and existing[1] == target_exam_id
                    and existing[2] == kind
                    and existing[3] == title
                    and json.loads(existing[4]) == payload_obj
                    and json.loads(existing[5]) == final_sources
                    and abs(float(existing[6]) - created_val) < 1e-6
                    and abs(float(existing[7]) - updated_val) < 1e-6
                )
                if not same:
                    raise ValueError(
                        "Học liệu Studio trùng mã với bản khác trong kho đích. Chưa thay dữ liệu."
                    )
        else:
            to_insert.append(
                (
                    art_id,
                    target_exam_id,
                    kind,
                    title,
                    payload_obj,
                    final_sources,
                    created_val,
                    updated_val,
                )
            )

    if not dry_run:
        for insert_rec in to_insert:
            _insert_studio_artifact_row(db, owner_id, insert_rec)
    return len(filtered_items)


def _build_source_and_citation(
    item: Mapping[str, Any],
    sources_meta: list[dict[str, Any]],
    *,
    fallback_quote: str,
) -> tuple[dict[str, Any], dict[str, Any], str]:
    """Dựng metadata nguồn (`source` và `sourceCitation`) gắn đúng trang/mục từ Studio."""
    by_id = {
        str(src.get("sourceId") or "").strip(): src
        for src in sources_meta
        if isinstance(src, Mapping) and str(src.get("sourceId") or "").strip()
    }
    raw_sid = str(item.get("sourceId") or item.get("docId") or "").strip()
    if raw_sid in by_id:
        matched = by_id[raw_sid]
        source_id = raw_sid
    else:
        matched = sources_meta[0] if sources_meta and isinstance(sources_meta[0], Mapping) else {}
        source_id = str(matched.get("sourceId") or "").strip()
    source_name = str(item.get("sourceName") or matched.get("name") or "Tài liệu Studio").strip()
    raw_ver = (
        item.get("sourceVersion")
        if item.get("sourceVersion") is not None
        else matched.get("version")
    )
    try:
        source_version = max(1, int(raw_ver)) if raw_ver is not None else 1
    except (TypeError, ValueError):
        source_version = 1
    raw_page = item.get("page")
    page_no = raw_page if type(raw_page) is int and raw_page >= 1 else 1
    section = str(item.get("topic") or item.get("heading") or item.get("section") or "").strip()
    location = (
        f"{source_name} · {section} (trang {page_no})"
        if section
        else f"{source_name} (trang {page_no})"
    )
    quote = str(item.get("quote") or fallback_quote or "").strip()[:280]
    source_obj: dict[str, Any] = {
        "version": source_version,
        "page": page_no,
        "location": location,
        "quote": quote,
    }
    if source_id and source_id != "exam-questions":
        source_obj["docId"] = source_id
        source_obj["sourceId"] = source_id
    if source_name:
        source_obj["name"] = source_name
    if section:
        source_obj["section"] = section

    citation_obj: dict[str, Any] = {
        "sourceId": source_id,
        "sourceName": source_name,
        "sourceVersion": source_version,
        "page": page_no,
        "section": section,
        "location": location,
        "quote": quote,
    }
    return source_obj, citation_obj, section or source_name


def _build_question_from_studio_item(
    kind: str,
    raw_item: Any,
    *,
    artifact_id: str,
    sources_meta: list[dict[str, Any]],
    points: float,
    default_level: int,
) -> dict[str, Any]:
    if not isinstance(raw_item, Mapping):
        raise AIError(
            "invalid_question", "Mục học liệu Studio không đúng cấu trúc.", http_status=422
        )

    block_ids = {field: str(uuid4()) for field in _QUESTION_BLOCK_FIELDS}

    if kind == "draft_quiz":
        stem = str(raw_item.get("stem") or "").strip()
        if not stem:
            raise AIError(
                "invalid_question",
                "Câu trắc nghiệm Studio thiếu nội dung thân câu.",
                http_status=422,
            )
        raw_options = raw_item.get("options")
        if not isinstance(raw_options, list) or not (2 <= len(raw_options) <= 6):
            raise AIError(
                "invalid_options",
                "Câu trắc nghiệm cần có từ 2 đến 6 phương án.",
                http_status=422,
            )
        if any(not isinstance(opt, str) or not opt.strip() for opt in raw_options):
            raise AIError(
                "invalid_options",
                "Câu trắc nghiệm không được chứa phương án trống.",
                http_status=422,
            )
        options = [opt.strip() for opt in raw_options]
        raw_answer = raw_item.get("answer")
        if type(raw_answer) is not int or not 0 <= raw_answer < len(options):
            raise AIError(
                "invalid_answer",
                "Câu trắc nghiệm thiếu chỉ số đáp án hợp lệ.",
                http_status=422,
            )
        dup = _detect_multiple_valid_options({"type": "mcq", "options": options}, "mcq")
        if dup is not None:
            i, j = dup
            raise AIError(
                "duplicate_options",
                f"Câu trắc nghiệm có hai phương án trùng nội dung hoặc giá trị "
                f"({chr(65 + i)} và {chr(65 + j)}).",
                http_status=422,
            )
        explanation = str(raw_item.get("explanation") or "").strip()
        raw_lvl = raw_item.get("level")
        level = raw_lvl if type(raw_lvl) is int and 0 <= raw_lvl <= 3 else default_level
        source_obj, citation_obj, default_topic = _build_source_and_citation(
            raw_item,
            sources_meta,
            fallback_quote=explanation or options[raw_answer] or stem,
        )
        topic = str(raw_item.get("topic") or default_topic or "Studio").strip()[:120]
        return {
            "id": str(uuid4()),
            "v": 1,
            "type": "mcq",
            "topic": topic,
            "level": level,
            "points": points,
            "stem": stem,
            "richDoc": text_to_rich_doc(stem),
            "options": options,
            "optionDocs": [text_to_rich_doc(opt) for opt in options],
            "answer": raw_answer,
            "answerText": "",
            "truthValues": [],
            "answerKnown": True,
            "explanation": explanation,
            "explanationDoc": text_to_rich_doc(explanation),
            "source": source_obj,
            "sourceCitation": citation_obj,
            "blockIds": block_ids,
            "check": None,
            "approval": None,
            "approvalStatus": "draft",
            "verificationStatus": "unverified",
            "fromStudioArtifactId": artifact_id,
        }

    if kind == "flashcards":
        front = str(raw_item.get("front") or "").strip()
        back = str(raw_item.get("back") or "").strip()
        if not front or not back:
            raise AIError(
                "invalid_question",
                "Thẻ hỏi–đáp thiếu nội dung câu hỏi hoặc đáp án.",
                http_status=422,
            )
        source_obj, citation_obj, default_topic = _build_source_and_citation(
            raw_item,
            sources_meta,
            fallback_quote=back,
        )
        topic = str(raw_item.get("topic") or default_topic or "Ôn tập Studio").strip()[:120]
        return {
            "id": str(uuid4()),
            "v": 1,
            "type": "short",
            "topic": topic,
            "level": default_level,
            "points": points,
            "stem": front,
            "richDoc": text_to_rich_doc(front),
            "options": [],
            "optionDocs": [],
            "answer": 0,
            "answerText": back,
            "truthValues": [],
            "answerKnown": True,
            "explanation": back,
            "explanationDoc": text_to_rich_doc(back),
            "source": source_obj,
            "sourceCitation": citation_obj,
            "blockIds": block_ids,
            "check": None,
            "approval": None,
            "approvalStatus": "draft",
            "verificationStatus": "unverified",
            "fromStudioArtifactId": artifact_id,
        }

    raise AIError(
        "unsupported_artifact_kind",
        "Chỉ hỗ trợ đưa Bài trắc nghiệm nháp hoặc Thẻ hỏi–đáp vào đề.",
        http_status=422,
    )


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
        if body.useAi and body.sourceSendConsent is not True:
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

    @app.post("/api/exams/{exam_id}/studio/{artifact_id}/apply-quiz")
    def apply_studio_quiz_to_exam(
        exam_id: UUID,
        artifact_id: str,
        body: StudioApplyQuizRequest,
        teacher_q: bool | None = Query(default=None, alias="teacher"),
        audience_q: str | None = Query(default=None, alias="audience"),
    ) -> JSONResponse:
        effective_teacher = body.teacher if teacher_q is None else (body.teacher and teacher_q)
        effective_audience = (
            audience_q
            if (audience_q is not None and audience_q.strip().lower() != "teacher")
            else body.audience
        )
        _require_teacher_channel(teacher=effective_teacher, audience=effective_audience)
        if not math.isfinite(body.pointsPerQuestion) or body.pointsPerQuestion <= 0:
            raise AIError(
                "invalid_request", "Điểm mỗi câu phải là số dương hợp lệ.", http_status=422
            )
        points = round(float(body.pointsPerQuestion), 2)

        with store.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            ensure_studio_schema(db)
            row = db.execute(
                """
                SELECT id, exam_id, kind, title, payload_json, sources_json, created_at, updated_at
                FROM studio_artifacts
                WHERE id = ? AND owner_id = ? AND exam_id = ?
                """,
                (artifact_id, owner_id, str(exam_id)),
            ).fetchone()
            if row is None:
                raise AIError(
                    "artifact_not_found",
                    "Không tìm thấy sản phẩm Studio trong đề hiện tại.",
                    http_status=404,
                )
            artifact = _row_to_artifact(row)
            kind = str(artifact.get("kind") or "")
            if kind == "draft_quiz":
                raw_items = artifact.get("questions")
            elif kind == "flashcards":
                raw_items = artifact.get("items")
            else:
                raise AIError(
                    "unsupported_artifact_kind",
                    "Đề cương ôn tập không chuyển trực tiếp thành câu hỏi; "
                    "hãy chọn Bài trắc nghiệm nháp hoặc Thẻ hỏi–đáp.",
                    http_status=422,
                )
            if not isinstance(raw_items, list) or not raw_items:
                raise AIError(
                    "invalid_question",
                    "Sản phẩm Studio chưa có câu hỏi hoặc thẻ hợp lệ để đưa vào đề.",
                    http_status=422,
                )

            if body.selectedIndices is None:
                chosen_indices = list(range(len(raw_items)))
            else:
                if not body.selectedIndices:
                    raise AIError(
                        "invalid_request",
                        "Hãy chọn ít nhất một câu từ Studio để đưa vào đề.",
                        http_status=422,
                    )
                for idx in body.selectedIndices:
                    if type(idx) is not int or not 0 <= idx < len(raw_items):
                        raise AIError(
                            "invalid_request",
                            "Chỉ số câu được chọn từ Studio không hợp lệ.",
                            http_status=422,
                        )
                chosen_indices = list(dict.fromkeys(body.selectedIndices))

            raw_sources_meta = artifact.get("sources")
            sources_meta: list[dict[str, Any]] = (
                [s for s in raw_sources_meta if isinstance(s, dict)]
                if isinstance(raw_sources_meta, list)
                else []
            )
            new_questions = [
                _build_question_from_studio_item(
                    kind,
                    raw_items[idx],
                    artifact_id=artifact_id,
                    sources_meta=sources_meta,
                    points=points,
                    default_level=body.defaultLevel,
                )
                for idx in chosen_indices
            ]

            state, exam = store.exam(exam_id, db)
            current_rev = int(exam.get("revision") or 1)
            if body.expectedRevision is not None and current_rev != body.expectedRevision:
                raise AIError(
                    "stale_snapshot",
                    "Đề đã thay đổi trên máy chủ; hãy tải lại trước khi đưa câu từ Studio vào đề.",
                    http_status=409,
                )

            previous = deepcopy(exam)
            for transient_field in ("history", "undo", "redo"):
                previous.pop(transient_field, None)
            history = list(exam.get("history") or [])
            next_rev = (
                max(
                    [
                        current_rev,
                        *(
                            int(item.get("revision") or 0)
                            for item in history
                            if isinstance(item, dict)
                        ),
                    ]
                )
                + 1
            )
            now_ms = int(time.time() * 1000)
            art_title = str(artifact.get("title") or "").strip()
            label = (
                f"Đưa {len(new_questions)} câu từ Studio ({art_title})"
                if art_title
                else f"Đưa {len(new_questions)} câu từ Studio"
            )

            existing_questions = list(exam.get("questions") or [])
            exam["questions"] = [*existing_questions, *new_questions]
            exam["revision"] = next_rev
            exam["updated"] = now_ms
            exam["undo"] = [
                *list(exam.get("undo") or []),
                {"label": label, "state": previous},
            ][-60:]
            exam["redo"] = []
            history_state = {k: v for k, v in exam.items() if k not in {"history", "undo", "redo"}}
            exam["history"] = [
                *history,
                {
                    "id": str(uuid4()),
                    "label": label,
                    "at": now_ms,
                    "revision": next_rev,
                    "state": deepcopy(history_state),
                },
            ][-100:]
            state["exams"] = [
                exam if isinstance(e, dict) and e.get("id") == str(exam_id) else e
                for e in state.get("exams", [])
            ]
            store.put("state", state, db=db)

        return JSONResponse(
            {
                "ok": True,
                "examId": str(exam_id),
                "artifactId": artifact_id,
                "kind": kind,
                "addedCount": len(new_questions),
                "addedQuestions": new_questions,
                "totalQuestions": len(exam["questions"]),
                "revision": next_rev,
                "previousRevision": current_rev,
                "exam": exam,
            },
            headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
        )
<<<<<<< HEAD


def list_owner_studio_artifacts(db: sqlite3.Connection, owner_id: str) -> list[dict[str, Any]]:
    """Đọc toàn bộ học liệu Studio của một chủ sở hữu để phục vụ sao lưu."""
    ensure_studio_schema(db)
    rows = db.execute(
        """
        SELECT id, exam_id, kind, title, payload_json, sources_json, created_at, updated_at
        FROM studio_artifacts
        WHERE owner_id = ?
        ORDER BY created_at ASC, id ASC
        """,
        (owner_id,),
    ).fetchall()
    return [
        {
            "id": row[0],
            "exam_id": row[1],
            "kind": row[2],
            "title": row[3],
            "payload": json.loads(row[4]),
            "sources": json.loads(row[5]),
            "created_at": row[6],
            "updated_at": row[7],
        }
        for row in rows
    ]


def _insert_studio_artifact_row(
    db: sqlite3.Connection,
    owner_id: str,
    rec: tuple[str, str, StudioKind, str, dict[str, Any], list[dict[str, Any]], float, float],
) -> None:
    art_id, target_exam_id, kind, title, payload_obj, sources_obj, created_val, updated_val = rec
    db.execute(
        """
        INSERT INTO studio_artifacts (
            id, owner_id, exam_id, kind, title,
            payload_json, sources_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            art_id,
            owner_id,
            target_exam_id,
            kind,
            title,
            json.dumps(payload_obj, ensure_ascii=False),
            json.dumps(sources_obj, ensure_ascii=False),
            created_val,
            updated_val,
        ),
    )


def validate_and_restore_studio_artifacts(
    db: sqlite3.Connection,
    owner_id: str,
    raw_items: Any,
    *,
    valid_exam_ids: Collection[str] | None = None,
    exam_id_remap: Mapping[str, str] | None = None,
    file_remap: Mapping[str, str] | None = None,
    skipped_exam_ids: Collection[str] | None = None,
    replace_owner: bool = False,
    dry_run: bool = False,
) -> int:
    """Kiểm tra chặt và khôi phục bảng `studio_artifacts` trong transaction sao lưu."""
    if raw_items is None:
        if replace_owner and not dry_run:
            ensure_studio_schema(db)
            db.execute("DELETE FROM studio_artifacts WHERE owner_id = ?", (owner_id,))
        return 0
    if not isinstance(raw_items, list) or len(raw_items) > MAX_RESTORE_STUDIO_ARTIFACTS:
        raise ValueError("Danh sách học liệu Studio trong bản sao không hợp lệ.")

    seen_ids: set[str] = set()
    validated_items: list[
        tuple[str, str, StudioKind, str, dict[str, Any], list[dict[str, Any]], float, float]
    ] = []

    for item in raw_items:
        if not isinstance(item, dict):
            raise ValueError("Mục học liệu Studio trong bản sao không đúng cấu trúc.")
        raw_id = item.get("id")
        if not isinstance(raw_id, str):
            raise ValueError("Mã học liệu Studio trong bản sao không hợp lệ.")
        try:
            parsed_uuid = UUID(raw_id)
        except (ValueError, TypeError, AttributeError):
            raise ValueError("Mã học liệu Studio trong bản sao không hợp lệ.") from None
        if str(parsed_uuid) != raw_id or raw_id in seen_ids:
            raise ValueError("Mã học liệu Studio trong bản sao bị sai hoặc trùng lặp.")
        seen_ids.add(raw_id)

        raw_exam_id = item["exam_id"] if "exam_id" in item else item.get("examId")
        if not isinstance(raw_exam_id, str) or not raw_exam_id.strip() or len(raw_exam_id) > 128:
            raise ValueError("Mã đề của học liệu Studio trong bản sao không hợp lệ.")
        exam_id = raw_exam_id.strip()

        raw_kind = item.get("kind")
        if not isinstance(raw_kind, str) or raw_kind not in _ALLOWED_STUDIO_KINDS:
            raise ValueError("Loại học liệu Studio trong bản sao không hợp lệ.")
        kind = cast(StudioKind, raw_kind)

        raw_title = item.get("title")
        if not isinstance(raw_title, str) or not raw_title.strip() or len(raw_title) > 200:
            raise ValueError("Tiêu đề học liệu Studio trong bản sao không hợp lệ.")
        title = raw_title.strip()

        raw_payload = item.get("payload")
        if not isinstance(raw_payload, dict):
            raise ValueError("Nội dung học liệu Studio trong bản sao không đúng cấu trúc.")
        if kind == "study_guide":
            if not isinstance(raw_payload.get("content"), str):
                raise ValueError("Đề cương ôn tập trong bản sao thiếu nội dung văn bản hợp lệ.")
            if (
                "sections" in raw_payload
                and raw_payload.get("sections") is not None
                and not isinstance(raw_payload.get("sections"), list)
            ):
                raise ValueError("Danh sách mục trong đề cương Studio của bản sao không hợp lệ.")
        try:
            validated_payload = _validate_generated_payload(kind, raw_payload)
        except AIError as exc:
            raise ValueError(str(exc)) from None
        if kind == "flashcards":
            raw_cards = raw_payload.get("items")
            if not isinstance(raw_cards, list) or len(validated_payload["items"]) != len(raw_cards):
                raise ValueError("Bộ thẻ hỏi–đáp trong bản sao chứa thẻ không hợp lệ.")
        payload_copy = deepcopy(validated_payload)
        try:
            json.dumps(payload_copy, ensure_ascii=False, allow_nan=False)
        except (TypeError, ValueError):
            raise ValueError("Nội dung học liệu Studio trong bản sao chứa dữ liệu hỏng.") from None

        raw_sources = item.get("sources")
        if (
            not isinstance(raw_sources, list)
            or len(raw_sources) > 100
            or not all(isinstance(src, dict) for src in raw_sources)
        ):
            raise ValueError("Danh sách nguồn của học liệu Studio trong bản sao không hợp lệ.")
        sources_copy = deepcopy(raw_sources)
        try:
            json.dumps(sources_copy, ensure_ascii=False, allow_nan=False)
        except (TypeError, ValueError):
            raise ValueError("Nguồn của học liệu Studio trong bản sao chứa dữ liệu hỏng.") from None

        raw_created = item["created_at"] if "created_at" in item else item.get("createdAt")
        raw_updated = item["updated_at"] if "updated_at" in item else item.get("updatedAt")
        if (
            isinstance(raw_created, bool)
            or isinstance(raw_updated, bool)
            or not isinstance(raw_created, (int, float))
            or not isinstance(raw_updated, (int, float))
        ):
            raise ValueError("Mốc thời gian học liệu Studio trong bản sao không hợp lệ.")
        created_val = float(raw_created)
        updated_val = float(raw_updated)
        if (
            not math.isfinite(created_val)
            or not math.isfinite(updated_val)
            or created_val <= 0
            or updated_val <= 0
            or created_val > updated_val
        ):
            raise ValueError("Mốc thời gian học liệu Studio trong bản sao không hợp lệ.")

        validated_items.append(
            (
                raw_id,
                exam_id,
                kind,
                title,
                payload_copy,
                sources_copy,
                created_val,
                updated_val,
            )
        )

    skipped_set = set(skipped_exam_ids or ())
    remap_exams = dict(exam_id_remap or {})
    remap_files = dict(file_remap or {})
    filtered_items: list[
        tuple[str, str, str, StudioKind, str, dict[str, Any], list[dict[str, Any]], float, float]
    ] = []

    for (
        art_id,
        exam_id,
        kind,
        title,
        payload_obj,
        sources_obj,
        created_val,
        updated_val,
    ) in validated_items:
        if exam_id in skipped_set:
            continue
        target_exam_id = remap_exams.get(exam_id, exam_id)
        if valid_exam_ids is not None and target_exam_id not in valid_exam_ids:
            raise ValueError("Học liệu Studio trong bản sao trỏ tới mã đề không tồn tại.")
        final_sources = deepcopy(sources_obj)
        if remap_files:
            remap_file_ids_in_value(final_sources, remap_files)
        filtered_items.append(
            (
                art_id,
                exam_id,
                target_exam_id,
                kind,
                title,
                payload_obj,
                final_sources,
                created_val,
                updated_val,
            )
        )

    ensure_studio_schema(db)
    if replace_owner:
        for art_id, *_ in filtered_items:
            existing = db.execute(
                "SELECT owner_id FROM studio_artifacts WHERE id = ?",
                (art_id,),
            ).fetchone()
            if existing is not None and existing[0] != owner_id:
                raise ValueError(
                    "Học liệu Studio trùng mã với dữ liệu của tài khoản khác trong kho đích."
                )
        if not dry_run:
            db.execute("DELETE FROM studio_artifacts WHERE owner_id = ?", (owner_id,))
            for (
                art_id,
                _orig_exam_id,
                target_exam_id,
                kind,
                title,
                payload_obj,
                final_sources,
                created_val,
                updated_val,
            ) in filtered_items:
                _insert_studio_artifact_row(
                    db,
                    owner_id,
                    (
                        art_id,
                        target_exam_id,
                        kind,
                        title,
                        payload_obj,
                        final_sources,
                        created_val,
                        updated_val,
                    ),
                )
        return len(filtered_items)

    allocated_ids: set[str] = {item[0] for item in filtered_items}
    to_insert: list[
        tuple[str, str, StudioKind, str, dict[str, Any], list[dict[str, Any]], float, float]
    ] = []
    for (
        art_id,
        orig_exam_id,
        target_exam_id,
        kind,
        title,
        payload_obj,
        final_sources,
        created_val,
        updated_val,
    ) in filtered_items:
        existing = db.execute(
            """
            SELECT owner_id, exam_id, kind, title, payload_json,
                   sources_json, created_at, updated_at
            FROM studio_artifacts
            WHERE id = ?
            """,
            (art_id,),
        ).fetchone()
        if existing is not None:
            if orig_exam_id in remap_exams:
                new_art_id = str(uuid4())
                while (
                    new_art_id in allocated_ids
                    or db.execute(
                        "SELECT 1 FROM studio_artifacts WHERE id = ?", (new_art_id,)
                    ).fetchone()
                    is not None
                ):
                    new_art_id = str(uuid4())
                allocated_ids.add(new_art_id)
                to_insert.append(
                    (
                        new_art_id,
                        target_exam_id,
                        kind,
                        title,
                        payload_obj,
                        final_sources,
                        created_val,
                        updated_val,
                    )
                )
            else:
                same = (
                    existing[0] == owner_id
                    and existing[1] == target_exam_id
                    and existing[2] == kind
                    and existing[3] == title
                    and json.loads(existing[4]) == payload_obj
                    and json.loads(existing[5]) == final_sources
                    and abs(float(existing[6]) - created_val) < 1e-6
                    and abs(float(existing[7]) - updated_val) < 1e-6
                )
                if not same:
                    raise ValueError(
                        "Học liệu Studio trùng mã với bản khác trong kho đích. Chưa thay dữ liệu."
                    )
        else:
            to_insert.append(
                (
                    art_id,
                    target_exam_id,
                    kind,
                    title,
                    payload_obj,
                    final_sources,
                    created_val,
                    updated_val,
                )
            )

    if not dry_run:
        for insert_rec in to_insert:
            _insert_studio_artifact_row(db, owner_id, insert_rec)
    return len(filtered_items)
=======
>>>>>>> origin/main
