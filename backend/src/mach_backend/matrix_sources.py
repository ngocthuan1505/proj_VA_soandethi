"""Tự chọn nguồn sẵn có theo môn/lớp và chủ đề ma trận, không bịa trích dẫn."""

import sqlite3
from collections.abc import Mapping
from copy import deepcopy
from typing import Any

from mach_backend.ai_contract import AIError, Locator
from mach_backend.ai_sources import (
    is_teacher_owned_source,
    rank_source_fragments,
    source_id_adapter,
    workspace_page_sources,
)
from mach_backend.hybrid_retrieval import normalize_vi_search
from mach_backend.lesson_catalog import lesson_catalog
from mach_backend.local_documents import parse_page_range


def _non_empty_int_pages(raw: Any, *, allow_range_str: bool = False) -> set[int]:
    if raw is None or isinstance(raw, bool):
        return set()
    if isinstance(raw, (list, tuple, set)):
        return {
            int(n) for n in raw if isinstance(n, int) and not isinstance(n, bool) and int(n) >= 1
        }
    if allow_range_str and isinstance(raw, str) and raw.strip():
        return set(parse_page_range(raw))
    return set()


def _allowed_matrix_doc_pages(
    doc: Mapping[str, Any], doc_id: str, raw_pages_map: Any
) -> set[int] | None:
    asp_pages: set[int] = set()
    if doc_id and isinstance(raw_pages_map, Mapping) and doc_id in raw_pages_map:
        raw_asp = raw_pages_map.get(doc_id)
        if isinstance(raw_asp, (list, tuple, set)):
            asp_pages = {
                int(n)
                for n in raw_asp
                if isinstance(n, (int, float, str))
                and not isinstance(n, bool)
                and str(n).strip().lstrip("-").isdigit()
                and int(n) >= 1
            }
            if not asp_pages:
                asp_pages = set(parse_page_range(raw_asp))
        else:
            asp_pages = set(parse_page_range(raw_asp))
    sel_pages = _non_empty_int_pages(doc.get("selectedPages"), allow_range_str=True)
    allowed: set[int] | None = None
    if asp_pages:
        allowed = asp_pages
    if sel_pages:
        allowed = sel_pages if allowed is None else (allowed & sel_pages)
    return allowed


def automatic_matrix_sources(exam, owner_id, db):
    strict = bool(exam.get("strictTeacherOnly"))
    docs = deepcopy(exam.get("docs") or [])
    subject = normalize_vi_search(str(exam.get("subject", "")))
    grade = str(exam.get("grade", ""))
    raw_attached = exam.get("assistantSources")
    selected_doc_ids = (
        {str(s).strip() for s in raw_attached if str(s or "").strip()}
        if (strict and isinstance(raw_attached, list))
        else None
    )
    raw_pages_map = exam.get("assistantSourcePages")
    if not strict:
        for collection in lesson_catalog():
            if (
                str(collection["grade"]) != grade
                or normalize_vi_search(collection["subject"]) != subject
            ):
                continue
            if any(doc.get("id") == collection["id"] for doc in docs):
                continue
            docs.append(
                {
                    **collection,
                    "catalog": True,
                    "name": collection.get("title", collection["subject"]),
                    "pages": [
                        {"number": lesson["number"], "text": lesson["text"]}
                        for lesson in collection["lessons"]
                    ],
                }
            )
        grade_clean = grade.strip()
        records: list[Any] = []
        if db is not None and grade_clean.isascii() and grade_clean.isdigit():
            grade_num = int(grade_clean)
            if 1 <= grade_num <= 12:
                try:
                    records = db.execute(
                        "SELECT id, subject, title, content_excerpt, updated_at "
                        "FROM curriculum_sources "
                        "WHERE owner_id=? AND grade=? "
                        "AND license_status IN ('allowed','teacher_owned') "
                        "ORDER BY updated_at DESC LIMIT 100",
                        (owner_id, grade_num),
                    ).fetchall()
                except sqlite3.OperationalError:
                    records = []
        for record in records:
            sid, record_subject, title, excerpt, version = record
            if normalize_vi_search(record_subject) == subject and not any(
                doc.get("id") == sid for doc in docs
            ):
                docs.append(
                    {
                        "id": sid,
                        "name": title,
                        "text": excerpt,
                        "version": version,
                        "personalLesson": True,
                    }
                )
    candidates = []
    for doc in docs:
        doc_id = str(doc.get("id") or doc.get("sourceId") or "").strip()
        if selected_doc_ids is not None and doc_id not in selected_doc_ids:
            continue
        if strict and not is_teacher_owned_source(doc):
            continue
        doc_license = (
            str(doc.get("licenseStatus") or doc.get("license_status") or "allowed")
            .strip()
            .casefold()
        )
        if (
            doc.get("needsReview")
            or doc.get("needsOCR")
            or doc_license not in {"allowed", "teacher_owned"}
        ):
            continue
        if doc.get("subject") and normalize_vi_search(doc["subject"]) != subject:
            continue
        if doc.get("grade") and str(doc["grade"]) != grade:
            continue
        allowed_pages = _allowed_matrix_doc_pages(doc, doc_id, raw_pages_map)
        if allowed_pages is not None and not allowed_pages:
            continue
        for page in doc.get("pages") or [{"number": 1, "text": doc.get("text", "")}]:
            page_num = page.get("number")
            if allowed_pages is not None and (
                not isinstance(page_num, int)
                or isinstance(page_num, bool)
                or page_num not in allowed_pages
            ):
                continue
            if page.get("needsOCR") or page.get("needsReview") or page.get("uncertain"):
                continue
            try:
                key = (
                    source_id_adapter.validate_python(doc["id"]),
                    Locator(kind="page", index=page["number"]),
                )
                resolved = workspace_page_sources(
                    {"docs": [doc]}, owner_id, (key,), db, teacher_files_only=strict
                )
            except (AIError, ValueError, KeyError):
                continue
            for fragment in resolved:
                candidates.append(
                    {
                        "text": fragment.text,
                        "fragment": fragment,
                        "name": doc.get("name", "Học liệu"),
                    }
                )
    query = " ".join(str(row.get("topic", "")) for row in exam.get("matrix", []))
    citable_candidates = [
        item for item in candidates if item["fragment"].sourceKind == "document_page"
    ]
    catalog_candidates = [
        item for item in candidates if item["fragment"].sourceKind == "curriculum_catalog"
    ]
    ranked = rank_source_fragments(query, citable_candidates, top_k=8) + rank_source_fragments(
        query, catalog_candidates, top_k=4
    )
    chosen, names, used, total = [], [], set(), 0
    for item in ranked:
        fragment = item["fragment"]
        key = (fragment.sourceId, fragment.locator)
        if key in used or total + len(fragment.text) > 12000:
            continue
        chosen.append(fragment)
        names.append(item["name"])
        used.add(key)
        total += len(fragment.text)
        if len(chosen) == 12:
            break
    return tuple(chosen), "; ".join(dict.fromkeys(names))[:200]
