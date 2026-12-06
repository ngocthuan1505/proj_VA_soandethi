"""Tự chọn nguồn sẵn có theo môn/lớp và chủ đề ma trận, không bịa trích dẫn."""

from copy import deepcopy
from uuid import UUID

from mach_backend.ai_contract import AIError, Locator
from mach_backend.ai_sources import (
    is_teacher_owned_source,
    rank_source_fragments,
    workspace_page_sources,
)
from mach_backend.hybrid_retrieval import normalize_vi_search
from mach_backend.lesson_catalog import lesson_catalog


def automatic_matrix_sources(exam, owner_id, db):
    strict = bool(exam.get("strictTeacherOnly"))
    docs = deepcopy(exam.get("docs") or [])
    subject = normalize_vi_search(str(exam.get("subject", "")))
    grade = str(exam.get("grade", ""))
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
        records = db.execute(
            "SELECT id, subject, title, content_excerpt, updated_at FROM curriculum_sources "
            "WHERE owner_id=? AND grade=? AND license_status IN ('allowed','teacher_owned') "
            "ORDER BY updated_at DESC LIMIT 100",
            (owner_id, int(grade)),
        ).fetchall()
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
        if strict and not is_teacher_owned_source(doc):
            continue
        if (
            doc.get("needsReview")
            or doc.get("needsOCR")
            or doc.get("licenseStatus", doc.get("license_status", "allowed"))
            not in {"allowed", "teacher_owned"}
        ):
            continue
        if doc.get("subject") and normalize_vi_search(doc["subject"]) != subject:
            continue
        if doc.get("grade") and str(doc["grade"]) != grade:
            continue
        for page in doc.get("pages") or [{"number": 1, "text": doc.get("text", "")}]:
            if page.get("needsOCR") or page.get("needsReview") or page.get("uncertain"):
                continue
            try:
                key = (UUID(doc["id"]), Locator(kind="page", index=page["number"]))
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
    ranked = (
        rank_source_fragments(query, citable_candidates, top_k=8)
        + rank_source_fragments(query, catalog_candidates, top_k=4)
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
