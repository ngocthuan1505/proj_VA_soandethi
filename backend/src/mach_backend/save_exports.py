"""Nghiệp vụ xuất: giữ hợp đồng bản nháp, vai trò và lịch sử."""

import asyncio
from typing import Any

from fastapi.responses import JSONResponse


async def save_export_payload(
    payload,
    directory,
    base_url,
    audit_export_preflight,
    export_file,
    _record_exam_export,
    checkpoint,
):
    kind = payload.get("type")
    exam_payload = payload.get("exam")
    export_payload = payload
    is_draft_export: bool | None = None
    draft_warnings: list[dict[str, Any]] = []
    if kind in {"exam", "variant-pack"} and isinstance(exam_payload, dict):
        checkpoint("Kiểm tra trước khi xuất")
        preflight = await asyncio.to_thread(audit_export_preflight, exam_payload)
        checkpoint("Đã kiểm tra trước khi xuất")
        allow_draft = payload.get("allowDraft") is True
        blocking_issues = [
            w for w in (preflight.get("blockingIssues") or []) if isinstance(w, dict)
        ]
        stale_warnings = [
            w
            for w in (preflight.get("warnings") or [])
            if isinstance(w, dict) and w.get("code") == "stale_quote_evidence"
        ]
        if not preflight.get("ready") and not allow_draft:
            first_msg = (
                str(blocking_issues[0].get("message") or "").strip() if blocking_issues else ""
            )
            return JSONResponse(
                status_code=409,
                content={
                    "code": "export_preflight_blocked",
                    "error": first_msg
                    or "Đề còn lỗi kiểm tra khổ in/đáp án. Xác nhận nếu vẫn muốn tải bản nháp.",
                    "blockingIssues": blocking_issues,
                    "warnings": list(preflight.get("warnings") or []),
                    "requiresDraftConfirmation": True,
                },
            )
        is_draft_export = bool(
            exam_payload.get("isDraft") is True
            or exam_payload.get("saved") is False
            or allow_draft
            or not preflight.get("ready")
            or stale_warnings
        )
        draft_warnings = [*blocking_issues, *stale_warnings]
        export_payload = {
            **payload,
            "isDraft": is_draft_export,
            "draftWarnings": draft_warnings,
        }
    checkpoint("Đang dựng tệp")
    result = await asyncio.to_thread(export_file, export_payload, directory / "exports", base_url)
    checkpoint("Ghi lịch sử xuất")
    if kind in {"exam", "variant-pack"}:
        _record_exam_export(
            exam=exam_payload,
            class_label=str(payload.get("classLabel") or payload.get("class_label") or ""),
            audience="bundle"
            if kind == "variant-pack"
            else ("teacher" if payload.get("teacher") is True else "student"),
            fmt="zip" if kind == "variant-pack" else str(payload.get("format") or "html"),
            filename=str(result["filename"]),
            download_url=str(result["url"]),
            size_bytes=int(result.get("bytes", 0)),
            is_draft_override=is_draft_export,
        )
        if isinstance(result, dict):
            if is_draft_export is not None:
                result["isDraft"] = is_draft_export
            if draft_warnings:
                result["preflightWarnings"] = draft_warnings
    return result
