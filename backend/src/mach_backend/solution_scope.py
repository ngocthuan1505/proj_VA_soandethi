"""Snapshot phụ thuộc cho lời giải một câu, không khóa chat/các câu độc lập."""

import hashlib
import json

from mach_backend.ai_contract import AIError
from mach_backend.source_policy import require_citable_source


def solution_scope(exam, question_id, *, db=None):
    questions = [
        q for q in exam.get("questions", []) if isinstance(q, dict) and q.get("id") == question_id
    ]
    if len(questions) != 1:
        raise AIError("stale_snapshot", "Câu hỏi đã bị gỡ hoặc thay đổi.")
    question = questions[0]
    selected = {str(s) for s in (exam.get("assistantSources") or [])}
    source = question.get("source")
    referenced = {str(source.get("docId") or "")} if isinstance(source, dict) else set()
    referenced.update(
        str(ev.get("sourceId") or "")
        for ev in (question.get("evidence") or [])
        if isinstance(ev, dict)
    )
    dependencies = selected | (referenced - {""})
    docs = [
        d
        for d in exam.get("docs", [])
        if isinstance(d, dict) and str(d.get("id") or "") in dependencies
    ]
    for doc in docs:
        require_citable_source(doc, db=db)
    pid = question.get("passageId")
    passages = exam.get("passages") or {}
    passage = (
        next((p for p in passages if isinstance(p, dict) and p.get("id") == pid), None)
        if isinstance(passages, list)
        else passages.get(pid)
    )
    if not pid:
        passage = None
    pages = exam.get("assistantSourcePages") or {}
    basis = {
        "question": question,
        "sources": sorted(docs, key=lambda d: str(d.get("id") or "")),
        "selected": sorted(selected),
        "pages": {key: pages[key] for key in sorted(dependencies) if key in pages},
        "passage": passage,
        "data": exam.get("data")
        if question.get("dataLinked")
        or question.get("dataRefs")
        or question.get("rule") in {"max", "difference"}
        else None,
        "policy": {
            key: exam.get(key)
            for key in ("strictTeacherOnly", "curriculumMode", "subject", "grade")
        },
    }
    return hashlib.sha256(
        json.dumps(basis, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()
