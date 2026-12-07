"""Hỏi đáp bám bộ nguồn của từng lượt: chuẩn hóa nguồn chọn, trích dẫn [1]/[2] & lưu lịch sử."""

from __future__ import annotations

import json
import math
import re
import sqlite3
import time
import unicodedata
from collections.abc import Collection, Mapping
from copy import deepcopy
from typing import Any
from uuid import uuid4

from mach_backend.ai_contract import AIError
from mach_backend.ai_sources import is_teacher_owned_source
from mach_backend.hybrid_retrieval import normalize_vi_search
from mach_backend.local_documents import parse_page_range
from mach_backend.source_policy import require_citable_source

_CREATE_TURNS_SQL = """
CREATE TABLE IF NOT EXISTS notebook_chat_turns (
    turn_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    exam_id TEXT NOT NULL,
    user_text TEXT NOT NULL,
    assistant_message TEXT NOT NULL,
    selected_sources_json TEXT NOT NULL,
    citations_json TEXT NOT NULL,
    missing_evidence INTEGER NOT NULL DEFAULT 0,
    created_at REAL NOT NULL,
    PRIMARY KEY (owner_id, exam_id, turn_id)
)
"""
_EXPECTED_TURNS_PK = ("owner_id", "exam_id", "turn_id")
_CREATE_TURNS_IDX_SQL = """
CREATE INDEX IF NOT EXISTS idx_notebook_chat_turns_exam
    ON notebook_chat_turns (owner_id, exam_id, created_at ASC)
"""
MAX_RESTORE_CHAT_TURNS = 20000

_TOKEN_RE = re.compile(r"[0-9a-zA-Z]+")
_CITATION_MARKER_RE = re.compile(r"\[(\d+)\]")
_VI_STOPWORDS = frozenset(
    {
        "la",
        "cua",
        "va",
        "cac",
        "nhung",
        "mot",
        "trong",
        "cho",
        "ve",
        "voi",
        "tai",
        "tu",
        "den",
        "nhu",
        "the",
        "nao",
        "bao",
        "nhieu",
        "hay",
        "dua",
        "theo",
        "nguon",
        "lieu",
        "nay",
        "do",
        "gi",
        "ai",
        "khi",
        "o",
        "co",
        "khong",
        "duoc",
        "bi",
        "de",
        "ma",
        "thi",
        "ra",
        "vao",
        "tren",
        "duoi",
        "sau",
        "truoc",
        "cau",
        "hoi",
        "tra",
        "loi",
        "giai",
        "thich",
        "tom",
        "tat",
        "noi",
        "dung",
        "biet",
    }
)


def _fold_ascii(text: str) -> str:
    return normalize_vi_search(text)


def _meaningful_token_list(text: str) -> list[str]:
    folded = _fold_ascii(text)
    tokens = _TOKEN_RE.findall(folded)
    filtered = [tok for tok in tokens if len(tok) >= 2 and tok not in _VI_STOPWORDS]
    return filtered or [tok for tok in tokens if tok]


def _meaningful_tokens(text: str) -> set[str]:
    return set(_meaningful_token_list(text))


def _content_bigrams(text: str) -> set[tuple[str, str]]:
    """Tạo tập cặp từ tiếng Việt liền kề (loại stopword) giúp tránh khớp nhầm đơn âm tiết."""
    folded = _fold_ascii(text)
    raw = [tok for tok in _TOKEN_RE.findall(folded) if len(tok) >= 2]
    return {
        (raw[i], raw[i + 1])
        for i in range(len(raw) - 1)
        if raw[i] not in _VI_STOPWORDS and raw[i + 1] not in _VI_STOPWORDS
    }


def _non_empty_page_set(raw: Any) -> set[int] | None:
    if raw is None or isinstance(raw, bool):
        return None
    if isinstance(raw, (list, tuple, set)) and not raw:
        return None
    if isinstance(raw, str) and not raw.strip():
        return None
    parsed = set(parse_page_range(raw))
    return parsed or None


def _resolve_allowed_pages(
    raw_item: Mapping[str, Any],
    server_doc: Mapping[str, Any] | None,
    *,
    source_id: str,
    assistant_source_pages: Mapping[str, Any] | None = None,
) -> set[int] | None:
    """Lấy tập trang cho phép theo `selectedPages`, `pageRange` hoặc `assistantSourcePages`."""
    item_pages = _non_empty_page_set(raw_item.get("selectedPages"))
    if item_pages is None:
        item_pages = _non_empty_page_set(raw_item.get("pageRange"))

    asp_pages: set[int] | None = None
    if isinstance(assistant_source_pages, Mapping) and source_id in assistant_source_pages:
        asp_pages = _non_empty_page_set(assistant_source_pages[source_id])

    turn_pages = item_pages if item_pages is not None else asp_pages

    doc_pages: set[int] | None = None
    if isinstance(server_doc, Mapping):
        doc_sel = _non_empty_page_set(server_doc.get("selectedPages"))
        doc_rng = _non_empty_page_set(server_doc.get("pageRange"))
        if doc_sel is not None and doc_rng is not None:
            doc_pages = doc_sel & doc_rng
        else:
            doc_pages = doc_sel if doc_sel is not None else doc_rng

    if doc_pages is not None and turn_pages is not None:
        return doc_pages & turn_pages
    return doc_pages if doc_pages is not None else turn_pages


def _extract_segments_from_source(
    source_id: str,
    source_name: str,
    source_version: int,
    kind: str,
    raw_item: dict[str, Any],
    server_doc: dict[str, Any] | None,
    *,
    allowed_pages: set[int] | None = None,
) -> list[dict[str, Any]]:
    """Tách đoạn/trang có thể trích dẫn từ đúng 1 nguồn được chọn ở lượt hiện tại."""
    if allowed_pages is not None and not allowed_pages:
        return []
    segments: list[dict[str, Any]] = []
    explicit_page = (
        raw_item.get("page") or raw_item.get("pageNumber") or raw_item.get("page_number")
    )
    page_num = (
        int(explicit_page)
        if not isinstance(explicit_page, bool)
        and isinstance(explicit_page, (int, float, str))
        and str(explicit_page).strip().isdigit()
        and int(explicit_page) >= 1
        else None
    )
    section = unicodedata.normalize(
        "NFC", str(raw_item.get("section") or raw_item.get("heading") or "").strip()
    )

    # Client-provided pages are shortened previews; read the persisted source.
    content_item = (
        server_doc
        if isinstance(server_doc, dict) and (server_doc.get("pages") or server_doc.get("text"))
        else raw_item
    )
    inline_pages = content_item.get("pages")
    if isinstance(inline_pages, list) and inline_pages:
        for p_idx, page in enumerate(inline_pages, 1):
            if not isinstance(page, dict):
                continue
            txt = unicodedata.normalize("NFC", str(page.get("text") or "").strip())
            if not txt:
                continue
            pno = int(page.get("number") or p_idx)
            if page_num is not None and pno != page_num:
                continue
            if allowed_pages is not None and pno not in allowed_pages:
                continue
            p_sec = unicodedata.normalize("NFC", str(page.get("title") or section or "").strip())
            segments.append(
                {
                    "sourceId": source_id,
                    "sourceName": source_name,
                    "sourceVersion": source_version,
                    "kind": kind,
                    "page": pno,
                    "section": p_sec,
                    "text": txt,
                }
            )
    else:
        direct_text = unicodedata.normalize(
            "NFC",
            str(
                content_item.get("content")
                or content_item.get("excerpt")
                or content_item.get("text")
                or content_item.get("sourceText")
                or ""
            ).strip(),
        )
        if direct_text:
            pno = page_num if page_num is not None else 1
            if allowed_pages is None or pno in allowed_pages:
                for para in [p.strip() for p in re.split(r"\n{2,}", direct_text) if p.strip()]:
                    segments.append(
                        {
                            "sourceId": source_id,
                            "sourceName": source_name,
                            "sourceVersion": source_version,
                            "kind": kind,
                            "page": pno,
                            "section": section,
                            "text": para,
                        }
                    )
        elif isinstance(server_doc, dict):
            doc_pages = server_doc.get("pages")
            if isinstance(doc_pages, list) and doc_pages:
                for p_idx, page in enumerate(doc_pages, 1):
                    if not isinstance(page, dict):
                        continue
                    txt = unicodedata.normalize("NFC", str(page.get("text") or "").strip())
                    if not txt:
                        continue
                    pno = int(page.get("number") or p_idx)
                    if page_num is not None and pno != page_num:
                        continue
                    if allowed_pages is not None and pno not in allowed_pages:
                        continue
                    segments.append(
                        {
                            "sourceId": source_id,
                            "sourceName": source_name,
                            "sourceVersion": source_version,
                            "kind": kind,
                            "page": pno,
                            "section": unicodedata.normalize(
                                "NFC", str(page.get("title") or section or "").strip()
                            ),
                            "text": txt,
                        }
                    )
            elif isinstance(server_doc.get("text"), str) and server_doc["text"].strip():
                pno = page_num or 1
                if allowed_pages is None or pno in allowed_pages:
                    segments.append(
                        {
                            "sourceId": source_id,
                            "sourceName": source_name,
                            "sourceVersion": source_version,
                            "kind": kind,
                            "page": pno,
                            "section": section,
                            "text": unicodedata.normalize("NFC", server_doc["text"].strip()),
                        }
                    )
    return segments


def _best_excerpt(query: str, text: str, *, max_chars: int = 280) -> str:
    clean = unicodedata.normalize("NFC", " ".join(str(text or "").split()))
    if len(clean) <= max_chars:
        return clean
    q_tokens = _meaningful_tokens(query)
    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", clean) if s.strip()]
    if not sentences:
        return clean[:max_chars].rstrip()
    best = max(
        sentences,
        key=lambda sent: len(q_tokens & _meaningful_tokens(sent)),
    )
    if len(best) <= max_chars:
        return best
    cut = best[:max_chars].rstrip()
    if len(best) > max_chars and not best[max_chars].isspace():
        last_space = cut.rfind(" ")
        if last_space >= max_chars // 2:
            cut = cut[:last_space].rstrip()
    return cut


def prepare_turn_source_grounding(
    query: str,
    selected_sources: list[dict[str, Any]],
    *,
    exam_docs_by_id: dict[str, dict[str, Any]],
    status_map: Mapping[str, str] | None,
    strict_teacher: bool,
    source_send_consent: bool | None,
    fallback_consent: bool,
    assistant_source_pages: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    """Chuẩn hóa bộ nguồn của riêng lượt hỏi hiện tại và dựng danh sách trích dẫn [1], [2]."""
    effective_consent = (
        fallback_consent if source_send_consent is None else bool(source_send_consent)
    )
    if selected_sources and not effective_consent:
        raise AIError(
            "source_consent_required",
            "Cần xác nhận quyền gửi tài liệu nguồn cho lượt hỏi này.",
            http_status=403,
        )

    normalized_refs: list[dict[str, Any]] = []
    all_segments: list[dict[str, Any]] = []
    seen_ids: set[str] = set()

    for idx, raw_item in enumerate(selected_sources, 1):
        if not isinstance(raw_item, dict):
            continue
        source_id = str(
            raw_item.get("id") or raw_item.get("sourceId") or raw_item.get("docId") or f"src-{idx}"
        ).strip()
        if not source_id or source_id in seen_ids:
            continue
        seen_ids.add(source_id)
        server_doc = exam_docs_by_id.get(source_id)
        require_citable_source(raw_item, status_map=status_map)
        if server_doc is not None:
            require_citable_source(server_doc, status_map=status_map)
        if strict_teacher:
            if server_doc is not None and not is_teacher_owned_source(server_doc):
                continue
            if raw_item.get("sample") or raw_item.get("catalog") or raw_item.get("communityToken"):
                continue

        source_name = unicodedata.normalize(
            "NFC",
            str(
                raw_item.get("name")
                or raw_item.get("title")
                or (server_doc.get("name") if isinstance(server_doc, dict) else "")
                or (server_doc.get("title") if isinstance(server_doc, dict) else "")
                or f"Nguồn {idx}"
            ).strip(),
        )
        raw_ver = (
            server_doc.get("version")
            if isinstance(server_doc, dict) and server_doc.get("version") is not None
            else raw_item.get("version")
        )
        try:
            source_version = (
                max(1, int(raw_ver)) if raw_ver is not None and not isinstance(raw_ver, bool) else 1
            )
        except (TypeError, ValueError):
            source_version = 1
        kind = str(
            raw_item.get("kind")
            or (server_doc.get("kind") if isinstance(server_doc, dict) else "")
            or "teacher_source"
        ).strip()

        allowed_pages = _resolve_allowed_pages(
            raw_item,
            server_doc,
            source_id=source_id,
            assistant_source_pages=assistant_source_pages,
        )
        ref_entry: dict[str, Any] = {
            "sourceId": source_id,
            "sourceName": source_name,
            "sourceVersion": source_version,
            "kind": kind,
        }
        if allowed_pages is not None:
            ref_entry["selectedPages"] = sorted(allowed_pages)
        normalized_refs.append(ref_entry)
        all_segments.extend(
            _extract_segments_from_source(
                source_id,
                source_name,
                source_version,
                kind,
                raw_item,
                server_doc,
                allowed_pages=allowed_pages,
            )
        )

    query_tokens = _meaningful_tokens(query)
    query_bigrams = _content_bigrams(query)
    scored: list[tuple[float, dict[str, Any]]] = []
    for seg in all_segments:
        seg_text_full = seg["text"]
        seg_tokens = _meaningful_tokens(seg_text_full)
        overlap = query_tokens & seg_tokens
        if not overlap:
            continue
        seg_bigrams = _content_bigrams(seg_text_full)
        bigram_hits = query_bigrams & seg_bigrams
        coverage = len(overlap) / max(1, len(query_tokens))
        if len(query_tokens) <= 2:
            matched = len(overlap) >= 1
        elif query_bigrams:
            matched = bool(bigram_hits) or coverage >= 0.65
        else:
            matched = len(overlap) >= 2 and coverage >= 0.50
        if not matched:
            continue
        score = len(bigram_hits) * 4.0 + len(overlap) * 1.5 + coverage
        scored.append((score, seg))

    scored.sort(key=lambda pair: pair[0], reverse=True)
    # Ưu tiên giữ tối đa 6 trích dẫn và không bỏ sót nguồn khác khi nhiều nguồn cùng khớp
    selected_segs: list[dict[str, Any]] = []
    seen_per_source: dict[str, int] = {}
    for _score, seg in scored:
        sid = seg["sourceId"]
        if seen_per_source.get(sid, 0) >= 2:
            continue
        seen_per_source[sid] = seen_per_source.get(sid, 0) + 1
        selected_segs.append(seg)
        if len(selected_segs) >= 6:
            break

    citations: list[dict[str, Any]] = []
    context_fragments: list[dict[str, Any]] = []
    for cite_idx, seg in enumerate(selected_segs, 1):
        excerpt = _best_excerpt(query, seg["text"])
        citations.append(
            {
                "index": cite_idx,
                "marker": f"[{cite_idx}]",
                "sourceId": seg["sourceId"],
                "sourceName": seg["sourceName"],
                "sourceVersion": seg["sourceVersion"],
                "page": seg["page"],
                "section": seg["section"],
                "excerpt": excerpt,
            }
        )
        context_fragments.append(
            {
                "kind": "source-fragment",
                "citationIndex": cite_idx,
                "marker": f"[{cite_idx}]",
                "sourceId": seg["sourceId"],
                "sourceVersion": seg["sourceVersion"],
                "title": seg["sourceName"],
                "pageNumber": seg["page"],
                "section": seg["section"],
                "excerpt": seg["text"][:3000],
            }
        )

    missing_evidence = bool(normalized_refs) and not citations
    return {
        "selectedSources": normalized_refs,
        "citations": citations,
        "contextFragments": context_fragments,
        "missingEvidence": missing_evidence,
    }


def _strip_invalid_citation_markers(text: str, valid_indices: Collection[int]) -> str:
    if not _CITATION_MARKER_RE.search(text):
        return text
    changed = False

    def _replace(match: re.Match[str]) -> str:
        nonlocal changed
        num = int(match.group(1))
        if num in valid_indices:
            return match.group(0)
        changed = True
        return ""

    cleaned = _CITATION_MARKER_RE.sub(_replace, text)
    if not changed:
        return text
    lines = []
    for line in cleaned.splitlines():
        fixed = re.sub(r"[ \t]{2,}", " ", line)
        fixed = re.sub(r"[ \t]+([,.;:!?])", r"\1", fixed).strip()
        lines.append(fixed)
    return "\n".join(lines).strip()


def finalize_grounded_reply(
    message: str,
    *,
    citations: list[dict[str, Any]],
    missing_evidence: bool,
) -> tuple[str, list[dict[str, Any]]]:
    """Căn chỉnh câu trả lời và mảng citations khớp mốc [1], [2] của đúng lượt hiện tại."""
    if missing_evidence:
        clean_msg = _strip_invalid_citation_markers(message.strip(), ())
        low = _fold_ascii(clean_msg)
        has_notice = any(
            kw in low
            for kw in (
                "khong co",
                "chua co",
                "thieu bang chung",
                "khong tim thay",
                "ngoai nguon",
                "khong de cap",
            )
        )
        if not has_notice:
            notice = (
                "Trong bộ nguồn đang chọn hiện chưa có bằng chứng trực tiếp cho câu hỏi này; "
                "không tự suy đoán ngoài nguồn."
            )
            clean_msg = f"{notice}\n\n{clean_msg}" if clean_msg else notice
        return clean_msg, []

    if not citations:
        return message, []

    # Nếu mô hình đã gắn mốc [1], [2] hợp lệ trong câu trả lời thì giữ đúng các mốc đó;
    # nếu mô hình bỏ quên mốc [1] dù có trích dẫn khớp thì bổ sung gọn danh sách mốc.
    by_idx = {int(c["index"]): c for c in citations}
    clean_msg = _strip_invalid_citation_markers(message, by_idx)
    used_indices: list[int] = []
    for match in _CITATION_MARKER_RE.finditer(clean_msg):
        num = int(match.group(1))
        if num in by_idx and num not in used_indices:
            used_indices.append(num)
    if used_indices:
        return clean_msg, [by_idx[num] for num in used_indices]
    return clean_msg, citations


def _chat_turn_key(db: sqlite3.Connection) -> tuple[str, ...]:
    cols = db.execute("PRAGMA table_info(notebook_chat_turns)").fetchall()
    return tuple(
        str(col[1])
        for col in sorted((c for c in cols if int(c[5] or 0) > 0), key=lambda c: int(c[5]))
    )


def ensure_chat_turns_schema(db: sqlite3.Connection) -> None:
    db.execute(_CREATE_TURNS_SQL)
    legacy_table = "notebook_chat_turns_legacy_pk"

    def has_legacy() -> bool:
        return (
            db.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (legacy_table,)
            ).fetchone()
            is not None
        )

    if _chat_turn_key(db) != _EXPECTED_TURNS_PK or has_legacy():
        # Phải bắt đầu giao dịch trước ALTER. sqlite3 chỉ tự bắt đầu trước DML.
        outer = db.in_transaction
        db.execute("SAVEPOINT migrate_turns" if outer else "BEGIN IMMEDIATE")
        try:
            sources = []
            if _chat_turn_key(db) != _EXPECTED_TURNS_PK:
                db.execute(
                    "ALTER TABLE notebook_chat_turns RENAME TO notebook_chat_turns_migrating"
                )
                db.execute(_CREATE_TURNS_SQL)
                sources.append("notebook_chat_turns_migrating")
            if has_legacy():
                sources.append(legacy_table)
            columns = (
                "turn_id, owner_id, exam_id, user_text, assistant_message, "
                "selected_sources_json, citations_json, missing_evidence, created_at"
            )
            for source in sources:
                db.execute(
                    f"INSERT INTO notebook_chat_turns ({columns}) SELECT {columns} "
                    f"FROM {source} WHERE true ON CONFLICT(owner_id, exam_id, turn_id) DO NOTHING"
                )
                db.execute(f"DROP TABLE {source}")
            db.execute(_CREATE_TURNS_IDX_SQL)
        except sqlite3.Error:
            if outer:
                db.execute("ROLLBACK TO migrate_turns")
                db.execute("RELEASE migrate_turns")
            else:
                db.rollback()
            raise
        db.execute("RELEASE migrate_turns" if outer else "COMMIT")
        return
    db.execute(_CREATE_TURNS_IDX_SQL)


_CHAT_TURN_TABLES = (
    "notebook_chat_turns",
    "notebook_chat_turns_legacy_pk",
    "notebook_chat_turns_migrating",
)


def _existing_chat_turn_tables(db: sqlite3.Connection) -> list[str]:
    rows = db.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name IN (?, ?, ?)",
        _CHAT_TURN_TABLES,
    ).fetchall()
    present = {str(row[0]) for row in rows}
    return [name for name in _CHAT_TURN_TABLES if name in present]


def save_chat_turn(
    db: sqlite3.Connection,
    *,
    owner_id: str,
    exam_id: str,
    turn_id: str | None,
    user_text: str,
    assistant_message: str,
    selected_sources: list[dict[str, Any]],
    citations: list[dict[str, Any]],
    missing_evidence: bool,
) -> str:
    clean_exam_id = exam_id.strip() if isinstance(exam_id, str) else ""
    if (
        not clean_exam_id
        or len(clean_exam_id) > 128
        or not isinstance(user_text, str)
        or not user_text.strip()
        or not isinstance(assistant_message, str)
        or not assistant_message.strip()
    ):
        return ""
    ensure_chat_turns_schema(db)
    resolved_turn_id = (turn_id or "").strip() or str(uuid4())
    now = time.time()
    db.execute(
        """
        INSERT INTO notebook_chat_turns (
            turn_id, owner_id, exam_id, user_text, assistant_message,
            selected_sources_json, citations_json, missing_evidence, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(owner_id, exam_id, turn_id) DO UPDATE SET
            user_text = excluded.user_text,
            assistant_message = excluded.assistant_message,
            selected_sources_json = excluded.selected_sources_json,
            citations_json = excluded.citations_json,
            missing_evidence = excluded.missing_evidence,
            created_at = excluded.created_at
        """,
        (
            resolved_turn_id,
            owner_id,
            clean_exam_id,
            user_text,
            assistant_message,
            json.dumps(selected_sources, ensure_ascii=False),
            json.dumps(citations, ensure_ascii=False),
            1 if missing_evidence else 0,
            now,
        ),
    )
    return resolved_turn_id


def list_chat_turns(
    db: sqlite3.Connection,
    *,
    owner_id: str,
    exam_id: str,
) -> list[dict[str, Any]]:
    tables = _existing_chat_turn_tables(db)
    if not tables:
        return []
    if tables == ["notebook_chat_turns"]:
        rows = db.execute(
            """
            SELECT turn_id, user_text, assistant_message, selected_sources_json,
                   citations_json, missing_evidence, created_at
            FROM notebook_chat_turns
            WHERE owner_id = ? AND exam_id = ?
            ORDER BY created_at ASC, rowid ASC
            """,
            (owner_id, exam_id),
        ).fetchall()
    else:
        seen_turns: set[str] = set()
        merged: list[tuple[float, int, tuple[Any, ...]]] = []
        for table in tables:
            t_rows = db.execute(
                f"""
                SELECT turn_id, user_text, assistant_message, selected_sources_json,
                       citations_json, missing_evidence, created_at, rowid
                FROM {table}
                WHERE owner_id = ? AND exam_id = ?
                ORDER BY created_at ASC, rowid ASC
                """,
                (owner_id, exam_id),
            ).fetchall()
            for r in t_rows:
                tid = str(r[0])
                if tid in seen_turns:
                    continue
                seen_turns.add(tid)
                merged.append((float(r[6]), int(r[7]), r[:7]))
        merged.sort(key=lambda entry: (entry[0], entry[1]))
        rows = [entry[2] for entry in merged]
    return [
        {
            "turnId": row[0],
            "userText": row[1],
            "assistantMessage": row[2],
            "selectedSources": json.loads(row[3]),
            "citations": json.loads(row[4]),
            "missingEvidence": bool(row[5]),
            "createdAt": row[6],
        }
        for row in rows
    ]


def remap_file_ids_in_value(value: Any, mapping: Mapping[str, str] | None) -> None:
    """Thay thế các trường `fileId` trong cấu trúc dict/list lồng nhau theo bảng ánh xạ."""
    if not mapping:
        return
    stack: list[Any] = [value]
    while stack:
        item = stack.pop()
        if isinstance(item, dict):
            fid = item.get("fileId")
            if isinstance(fid, str) and fid in mapping:
                item["fileId"] = mapping[fid]
            stack.extend(v for v in item.values() if isinstance(v, (dict, list)))
        elif isinstance(item, list):
            stack.extend(v for v in item if isinstance(v, (dict, list)))


def list_owner_chat_turns(db: sqlite3.Connection, owner_id: str) -> list[dict[str, Any]]:
    """Đọc toàn bộ lịch sử hỏi đáp nguồn của một chủ sở hữu để sao lưu."""
    tables = _existing_chat_turn_tables(db)
    if not tables:
        return []
    if tables == ["notebook_chat_turns"]:
        rows = db.execute(
            """
            SELECT turn_id, exam_id, user_text, assistant_message,
                   selected_sources_json, citations_json, missing_evidence, created_at
            FROM notebook_chat_turns
            WHERE owner_id = ?
            ORDER BY created_at ASC, exam_id ASC, rowid ASC
            """,
            (owner_id,),
        ).fetchall()
    else:
        seen_pairs: set[tuple[str, str]] = set()
        merged: list[tuple[float, str, int, tuple[Any, ...]]] = []
        for table in tables:
            t_rows = db.execute(
                f"""
                SELECT turn_id, exam_id, user_text, assistant_message,
                       selected_sources_json, citations_json, missing_evidence, created_at, rowid
                FROM {table}
                WHERE owner_id = ?
                ORDER BY created_at ASC, exam_id ASC, rowid ASC
                """,
                (owner_id,),
            ).fetchall()
            for r in t_rows:
                pair = (str(r[1]), str(r[0]))
                if pair in seen_pairs:
                    continue
                seen_pairs.add(pair)
                merged.append((float(r[7]), str(r[1]), int(r[8]), r[:8]))
        merged.sort(key=lambda entry: (entry[0], entry[1], entry[2]))
        rows = [entry[3] for entry in merged]
    return [
        {
            "turn_id": row[0],
            "exam_id": row[1],
            "user_text": row[2],
            "assistant_message": row[3],
            "selected_sources": json.loads(row[4]),
            "citations": json.loads(row[5]),
            "missing_evidence": bool(row[6]),
            "created_at": row[7],
        }
        for row in rows
    ]


def _validate_dict_list(raw: Any, label: str) -> list[dict[str, Any]]:
    if not isinstance(raw, list) or not all(isinstance(entry, dict) for entry in raw):
        raise ValueError(f"{label} trong bản sao không hợp lệ.")
    copied = deepcopy(raw)
    try:
        json.dumps(copied, ensure_ascii=False, allow_nan=False)
    except (TypeError, ValueError):
        raise ValueError(f"{label} trong bản sao chứa dữ liệu không hợp lệ.") from None
    return copied


def _insert_chat_turn_row(
    db: sqlite3.Connection,
    owner_id: str,
    rec: tuple[str, str, str, str, list[dict[str, Any]], list[dict[str, Any]], bool, float],
) -> None:
    (
        turn_id,
        target_exam_id,
        user_text,
        assistant_message,
        final_selected,
        final_citations,
        missing_evidence,
        created_val,
    ) = rec
    db.execute(
        """
        INSERT INTO notebook_chat_turns (
            turn_id, owner_id, exam_id, user_text, assistant_message,
            selected_sources_json, citations_json, missing_evidence, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            turn_id,
            owner_id,
            target_exam_id,
            user_text,
            assistant_message,
            json.dumps(final_selected, ensure_ascii=False),
            json.dumps(final_citations, ensure_ascii=False),
            1 if missing_evidence else 0,
            created_val,
        ),
    )


def validate_and_restore_chat_turns(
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
    """Kiểm tra chặt và khôi phục bảng `notebook_chat_turns` trong transaction sao lưu."""
    if raw_items is None:
        if replace_owner and not dry_run:
            ensure_chat_turns_schema(db)
            db.execute("DELETE FROM notebook_chat_turns WHERE owner_id = ?", (owner_id,))
        return 0
    if not isinstance(raw_items, list) or len(raw_items) > MAX_RESTORE_CHAT_TURNS:
        raise ValueError("Danh sách lịch sử hỏi đáp nguồn trong bản sao không hợp lệ.")

    seen_pairs: set[tuple[str, str]] = set()
    validated_items: list[
        tuple[str, str, str, str, list[dict[str, Any]], list[dict[str, Any]], bool, float]
    ] = []

    for item in raw_items:
        if not isinstance(item, dict):
            raise ValueError("Mục lịch sử hỏi đáp nguồn trong bản sao không đúng cấu trúc.")
        raw_turn_id = item["turn_id"] if "turn_id" in item else item.get("turnId")
        if (
            not isinstance(raw_turn_id, str)
            or not raw_turn_id.strip()
            or len(raw_turn_id) > 128
            or len(raw_turn_id.strip()) > 128
        ):
            raise ValueError("Mã lượt hỏi đáp nguồn trong bản sao không hợp lệ.")
        turn_id = raw_turn_id.strip()

        raw_exam_id = item["exam_id"] if "exam_id" in item else item.get("examId")
        if not isinstance(raw_exam_id, str) or not raw_exam_id.strip() or len(raw_exam_id) > 128:
            raise ValueError("Mã đề của lượt hỏi đáp nguồn trong bản sao không hợp lệ.")
        exam_id = raw_exam_id.strip()

        pair = (exam_id, turn_id)
        if pair in seen_pairs:
            raise ValueError(
                "Lịch sử hỏi đáp nguồn trong bản sao bị trùng mã lượt trong cùng một đề."
            )
        seen_pairs.add(pair)

        raw_user_text = item["user_text"] if "user_text" in item else item.get("userText")
        if (
            not isinstance(raw_user_text, str)
            or not raw_user_text.strip()
            or len(raw_user_text) > 20000
        ):
            raise ValueError("Câu hỏi của lượt hỏi đáp nguồn trong bản sao không hợp lệ.")

        raw_assistant = (
            item["assistant_message"]
            if "assistant_message" in item
            else item.get("assistantMessage")
        )
        if (
            not isinstance(raw_assistant, str)
            or not raw_assistant.strip()
            or len(raw_assistant) > 60000
        ):
            raise ValueError("Nội dung trả lời của lượt hỏi đáp nguồn trong bản sao không hợp lệ.")

        raw_selected = (
            item["selected_sources"] if "selected_sources" in item else item.get("selectedSources")
        )
        selected_sources = _validate_dict_list(raw_selected, "Nguồn chọn của lượt hỏi đáp")
        citations = _validate_dict_list(item.get("citations"), "Trích dẫn của lượt hỏi đáp")

        raw_missing = (
            item["missing_evidence"] if "missing_evidence" in item else item.get("missingEvidence")
        )
        if type(raw_missing) is not bool:
            raise ValueError("Trạng thái thiếu bằng chứng trong bản sao phải là kiểu bool.")

        raw_created = item["created_at"] if "created_at" in item else item.get("createdAt")
        if (
            isinstance(raw_created, bool)
            or not isinstance(raw_created, (int, float))
            or not math.isfinite(float(raw_created))
            or float(raw_created) <= 0
        ):
            raise ValueError("Mốc thời gian của lượt hỏi đáp nguồn trong bản sao không hợp lệ.")

        validated_items.append(
            (
                turn_id,
                exam_id,
                raw_user_text,
                raw_assistant,
                selected_sources,
                citations,
                raw_missing,
                float(raw_created),
            )
        )

    skipped_set = set(skipped_exam_ids or ())
    remap_exams = dict(exam_id_remap or {})
    remap_files = dict(file_remap or {})
    target_pairs: set[tuple[str, str]] = set()
    prepared: list[
        tuple[str, str, str, str, list[dict[str, Any]], list[dict[str, Any]], bool, float]
    ] = []

    for (
        turn_id,
        exam_id,
        user_text,
        assistant_message,
        selected_sources,
        citations,
        missing_evidence,
        created_val,
    ) in validated_items:
        if exam_id in skipped_set:
            continue
        target_exam_id = remap_exams.get(exam_id, exam_id)
        if valid_exam_ids is not None and target_exam_id not in valid_exam_ids:
            raise ValueError("Lịch sử hỏi đáp nguồn trong bản sao trỏ tới mã đề không tồn tại.")
        target_pair = (target_exam_id, turn_id)
        if target_pair in target_pairs:
            raise ValueError("Lịch sử hỏi đáp nguồn trong bản sao bị trùng sau ánh xạ mã đề.")
        target_pairs.add(target_pair)
        final_selected = deepcopy(selected_sources)
        final_citations = deepcopy(citations)
        if remap_files:
            remap_file_ids_in_value(final_selected, remap_files)
            remap_file_ids_in_value(final_citations, remap_files)
        prepared.append(
            (
                turn_id,
                target_exam_id,
                user_text,
                assistant_message,
                final_selected,
                final_citations,
                missing_evidence,
                created_val,
            )
        )

    ensure_chat_turns_schema(db)
    if replace_owner:
        if not dry_run:
            db.execute("DELETE FROM notebook_chat_turns WHERE owner_id = ?", (owner_id,))
            for rec in prepared:
                _insert_chat_turn_row(db, owner_id, rec)
        return len(prepared)

    to_insert: list[
        tuple[str, str, str, str, list[dict[str, Any]], list[dict[str, Any]], bool, float]
    ] = []
    for rec in prepared:
        (
            turn_id,
            target_exam_id,
            user_text,
            assistant_message,
            final_selected,
            final_citations,
            missing_evidence,
            created_val,
        ) = rec
        existing = db.execute(
            """
            SELECT user_text, assistant_message, selected_sources_json,
                   citations_json, missing_evidence, created_at
            FROM notebook_chat_turns
            WHERE owner_id = ? AND exam_id = ? AND turn_id = ?
            """,
            (owner_id, target_exam_id, turn_id),
        ).fetchone()
        if existing is not None:
            same = (
                existing[0] == user_text
                and existing[1] == assistant_message
                and json.loads(existing[2]) == final_selected
                and json.loads(existing[3]) == final_citations
                and bool(existing[4]) is missing_evidence
                and abs(float(existing[5]) - created_val) < 1e-6
            )
            if not same:
                raise ValueError(
                    "Lịch sử hỏi đáp nguồn trùng mã với bản khác trong kho đích. Chưa thay dữ liệu."
                )
        else:
            to_insert.append(rec)

    if not dry_run:
        for rec in to_insert:
            _insert_chat_turn_row(db, owner_id, rec)
    return len(prepared)
