"""Chuẩn hóa thông điệp lỗi thân thiện cho giáo viên, giữ nguyên mã code và HTTP status."""

from __future__ import annotations

import re
from collections.abc import Iterable, Mapping
from typing import Any

from mach_backend.ai_safety import redact_secrets

_EXTRA_SECRET_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\bBearer\s+[A-Za-z0-9._~+/=-]{10,}", re.IGNORECASE),
    re.compile(r"\btvly-[A-Za-z0-9._\-]{6,}"),
)

_KEY_ASSIGN_RE = re.compile(
    r"(?i)(\b(?:[a-z0-9_]*_)?(?:api[_-]?key|access[_-]?token|secret|password)\b\s*=\s*)"
    r"(?:(['\"])([^'\"\r\n]*)\2|([^\s'\",;&)}\]]+))"
)
_KEY_JSON_RE = re.compile(
    r"(?i)(\b(?:[a-z0-9_]*_)?(?:api[_-]?key|access[_-]?token|secret|password)\b\"?\s*:\s*)"
    r"(['\"])([^'\"\r\n]+)\2"
)
_KEY_COLON_RE = re.compile(
    r"(?i)(\b(?:[a-z0-9_]*_)?(?:api[_-]?key|access[_-]?token|secret|password)\b:[ \t]*)"
    r"([^\s'\",;&)}\]]+)"
)

_PATH_PATTERNS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"(['\"])[A-Za-z]:\\[^'\"\r\n]+\1"), r"\1[REDACTED]\1"),
    (re.compile(r"(?<![A-Za-z0-9_])[A-Za-z]:\\[^\s'\"<>|*?,;)\]]+"), "[REDACTED]"),
    (re.compile(r"(['\"])[A-Za-z]:/(?!/)[^'\"\r\n]+\1"), r"\1[REDACTED]\1"),
    (re.compile(r"(?<![A-Za-z0-9_:])[A-Za-z]:/(?!/)[^\s'\"<>|*?,;)\]]*"), "[REDACTED]"),
    (
        re.compile(r"(?<![\\A-Za-z0-9_:])\\\\[A-Za-z0-9._-]+\\[^\s'\"<>|*?,;)\]]+"),
        "[REDACTED]",
    ),
    (
        re.compile(
            r"(?<![A-Za-z0-9_:/])/(?:home|Users|root|tmp|var|etc|opt|private|mnt|proc|usr)"
            r"(?:/[^\s'\"<>|*?,;)\]]*)?(?=$|[\s'\",;)\].:])"
        ),
        "[REDACTED]",
    ),
)


def _replace_assign_secret(match: re.Match[str]) -> str:
    prefix, quote, quoted_val, _ = match.groups()
    if quote:
        return f"{prefix}{quote}[REDACTED]{quote}" if quoted_val else match.group(0)
    return f"{prefix}[REDACTED]"


def redact_sensitive_text(text: Any) -> str:
    """Che token mở rộng, tham số nhạy cảm và đường dẫn hệ thống tệp trong thông điệp."""
    cleaned = str(redact_secrets(str(text or "")))
    for pattern in _EXTRA_SECRET_PATTERNS:
        cleaned = pattern.sub("[REDACTED]", cleaned)
    cleaned = _KEY_ASSIGN_RE.sub(_replace_assign_secret, cleaned)
    cleaned = _KEY_JSON_RE.sub(r"\1\2[REDACTED]\2", cleaned)
    cleaned = _KEY_COLON_RE.sub(r"\1[REDACTED]", cleaned)
    for path_re, repl in _PATH_PATTERNS:
        cleaned = path_re.sub(repl, cleaned)
    return cleaned


def redact_sensitive_value(value: Any) -> Any:
    """Che đệ quy dict/list/tuple/str bằng redact_sensitive_text."""
    if isinstance(value, dict):
        return {k: redact_sensitive_value(v) for k, v in value.items()}
    if isinstance(value, list):
        return [redact_sensitive_value(item) for item in value]
    if isinstance(value, tuple):
        return tuple(redact_sensitive_value(item) for item in value)
    if isinstance(value, str):
        return redact_sensitive_text(value)
    return value


_CONNECTION_TECH_RE = re.compile(
    r"all connection attempts failed"
    r"|connection refused"
    r"|\[?winerror\s*\d+\]?"
    r"|errno\s*\d+"
    r"|econnrefused"
    r"|connecterror"
    r"|connecttimeout"
    r"|readtimeout"
    r"|remoteprotocolerror"
    r"|max retries exceeded"
    r"|name or service not known"
    r"|getaddrinfo failed",
    re.IGNORECASE,
)

_TIMEOUT_TECH_RE = re.compile(
    r"\btimed out\b|\btimeoutexception\b|\bread timeout\b|\bconnect timeout\b",
    re.IGNORECASE,
)

_SCHEMA_TECH_RE = re.compile(
    r"(?:cấu trúc\s+)?json\s+không\s+khớp\s+schema"
    r"|không\s+khớp\s+schema"
    r"|không\s+phải\s+json\s+hợp\s+lệ"
    r"|jsondecodeerror"
    r"|validationerror",
    re.IGNORECASE,
)

_HTTP_CODE_RE = re.compile(r"\(?\bHTTP\s*(\d{3})\b\)?", re.IGNORECASE)

_PYDANTIC_PHRASE_RE = re.compile(
    r"\bField required\b"
    r"|\bExtra inputs are not permitted\b"
    r"|\bInput should be\b"
    r"|\bString should have at least\b"
    r"|\bString should have at most\b"
    r"|\bList should have at least\b"
    r"|\bList should have at most\b"
    r"|\bValue error,\s*",
    re.IGNORECASE,
)

_FIELD_LABELS_VI: dict[str, str] = {
    "title": "tiêu đề",
    "subject": "môn học",
    "grade": "khối lớp",
    "minutes": "thời gian làm bài",
    "questions": "danh sách câu hỏi",
    "stem": "nội dung câu hỏi",
    "options": "các phương án",
    "answer": "đáp án",
    "answertext": "đáp án trả lời ngắn",
    "truthvalues": "đáp án đúng/sai",
    "explanation": "lời giải",
    "rubric": "hướng dẫn chấm",
    "points": "điểm số",
    "pointsperquestion": "điểm mỗi câu",
    "defaultlevel": "mức độ nhận thức",
    "selectedindices": "danh sách câu được chọn",
    "expectedrevision": "phiên bản đề",
    "baserevision": "phiên bản đề",
    "sources": "tài liệu nguồn",
    "selectedsources": "tài liệu nguồn đã chọn",
    "sourceids": "mã tài liệu nguồn",
    "sourcetext": "nội dung nguồn",
    "text": "nội dung",
    "request": "yêu cầu",
    "prompt": "yêu cầu",
    "kind": "loại học liệu",
    "count": "số lượng",
    "examid": "mã đề",
    "email": "email",
    "password": "mật khẩu",
    "name": "tên",
    "url": "liên kết",
    "consent": "xác nhận cho phép",
    "sourcesendconsent": "xác nhận gửi tài liệu nguồn",
    "teacher": "quyền giáo viên",
    "audience": "đối tượng",
    "level": "mức độ nhận thức",
    "topic": "chủ đề",
    "pagerange": "phạm vi trang",
    "selectedpages": "các trang đã chọn",
}

_DEFAULT_CODE_MESSAGES_VI: dict[str, str] = {
    "provider_unconfigured": (
        "Chưa thiết lập kết nối AI. Thầy cô hãy vào Công cụ → Kết nối AI để cấu hình kênh phù hợp."
    ),
    "provider_unavailable": (
        "Không kết nối được dịch vụ AI lúc này. "
        "Thầy cô hãy kiểm tra lại kết nối hoặc chọn kênh khác trong Công cụ → Kết nối AI."
    ),
    "provider_timeout": (
        "Dịch vụ AI phản hồi quá thời gian chờ. "
        "Thầy cô hãy thử lại hoặc chuyển kênh khác trong Công cụ → Kết nối AI."
    ),
    "provider_quota": (
        "Dịch vụ AI đang chạm giới hạn lượt gọi tạm thời. "
        "Thầy cô vui lòng chờ ít giây rồi thử lại hoặc chuyển sang kênh dự phòng."
    ),
    "rate_limited": ("Dịch vụ AI đang quá tải tạm thời. Thầy cô vui lòng chờ ít giây rồi thử lại."),
    "provider_auth": (
        "Khóa API hoặc quyền truy cập dịch vụ AI chưa hợp lệ. "
        "Thầy cô hãy kiểm tra lại trong Công cụ → Kết nối AI."
    ),
    "stale_snapshot": "Nội dung đề vừa thay đổi. Thầy cô hãy tải lại để đồng bộ bản mới nhất.",
    "validation_error": "Dữ liệu gửi lên chưa đầy đủ hoặc chưa đúng định dạng.",
    "teacher_only": "Chức năng này chỉ dành cho giáo viên.",
}


def _human_field_label(loc: Any) -> str:
    if not isinstance(loc, (list, tuple)):
        return ""
    parts: list[str] = []
    for seg in loc:
        if isinstance(seg, str):
            if seg in {"body", "query", "path", "header"}:
                continue
            label = _FIELD_LABELS_VI.get(seg.casefold())
            if label:
                parts.append(label)
        elif isinstance(seg, int) and parts and parts[-1] == "danh sách câu hỏi":
            parts[-1] = f"câu {seg + 1}"
    return " → ".join(dict.fromkeys(parts))


def _translate_pydantic_item(err: Mapping[str, Any]) -> str:
    err_type = str(err.get("type") or "").strip().casefold()
    raw_msg = str(err.get("msg") or "").strip()
    raw_ctx = err.get("ctx")
    ctx: Mapping[str, Any] = raw_ctx if isinstance(raw_ctx, Mapping) else {}
    field_label = _human_field_label(err.get("loc"))
    prefix = f"Trường {field_label}: " if field_label else ""

    if err_type == "missing" or "field required" in raw_msg.casefold():
        return (
            f"Thiếu thông tin bắt buộc ({field_label})."
            if field_label
            else "Thiếu thông tin bắt buộc."
        )
    if err_type == "extra_forbidden" or "extra inputs are not permitted" in raw_msg.casefold():
        return f"{prefix}có dữ liệu dư thừa không được hỗ trợ."

    if err_type == "string_too_short" or "string should have at least" in raw_msg.casefold():
        min_len = ctx.get("min_length")
        if min_len is None:
            m = re.search(r"at least\s+(\d+)", raw_msg, re.IGNORECASE)
            min_len = m.group(1) if m else "1"
        return f"{prefix}cần có ít nhất {min_len} ký tự."

    if err_type == "string_too_long" or "string should have at most" in raw_msg.casefold():
        max_len = ctx.get("max_length")
        if max_len is None:
            m = re.search(r"at most\s+(\d+)", raw_msg, re.IGNORECASE)
            max_len = m.group(1) if m else ""
        return f"{prefix}không được vượt quá {max_len} ký tự." if max_len else f"{prefix}quá dài."

    if err_type == "too_short":
        min_len = ctx.get("min_length")
        return f"{prefix}cần có ít nhất {min_len} mục." if min_len else f"{prefix}còn thiếu mục."

    if err_type == "too_long":
        max_len = ctx.get("max_length")
        return (
            f"{prefix}không được vượt quá {max_len} mục."
            if max_len
            else f"{prefix}vượt quá số lượng cho phép."
        )

    if err_type == "greater_than_equal":
        bound = ctx.get("ge")
        return (
            f"{prefix}giá trị phải lớn hơn hoặc bằng {bound}."
            if bound is not None
            else f"{prefix}giá trị quá nhỏ."
        )
    if err_type == "greater_than":
        bound = ctx.get("gt")
        return (
            f"{prefix}giá trị phải lớn hơn {bound}."
            if bound is not None
            else f"{prefix}giá trị quá nhỏ."
        )
    if err_type == "less_than_equal":
        bound = ctx.get("le")
        return (
            f"{prefix}giá trị phải nhỏ hơn hoặc bằng {bound}."
            if bound is not None
            else f"{prefix}giá trị quá lớn."
        )
    if err_type == "less_than":
        bound = ctx.get("lt")
        return (
            f"{prefix}giá trị phải nhỏ hơn {bound}."
            if bound is not None
            else f"{prefix}giá trị quá lớn."
        )

    if err_type in {"int_type", "int_parsing"}:
        return f"{prefix}cần là số nguyên hợp lệ."
    if err_type in {"float_type", "float_parsing"}:
        return f"{prefix}cần là số hợp lệ."
    if err_type in {"bool_type", "bool_parsing"}:
        return f"{prefix}cần là giá trị đúng hoặc sai."
    if err_type == "string_type":
        return f"{prefix}cần là văn bản hợp lệ."
    if err_type == "list_type":
        return f"{prefix}cần là danh sách hợp lệ."
    if err_type == "dict_type":
        return f"{prefix}cần là dữ liệu đúng cấu trúc."
    if err_type == "literal_error":
        return f"{prefix}giá trị chọn chưa nằm trong danh sách cho phép."
    if err_type in {"uuid_parsing", "uuid_type"}:
        return f"{prefix}mã định danh không đúng định dạng."
    if err_type == "json_invalid":
        return "Dữ liệu gửi lên chưa đúng định dạng."

    cleaned_msg = redact_sensitive_text(
        re.sub(r"^Value error,\s*", "", raw_msg, flags=re.IGNORECASE).strip()
    )
    if not cleaned_msg or _PYDANTIC_PHRASE_RE.search(cleaned_msg):
        return f"{prefix}giá trị nhập chưa hợp lệ."
    return f"{prefix}{cleaned_msg}" if prefix and field_label not in cleaned_msg else cleaned_msg


def format_pydantic_errors_vi(errors: Iterable[Mapping[str, Any]] | Any) -> str:
    """Chuyển danh sách lỗi Pydantic sang thông báo tiếng Việt gọn, dễ hiểu cho giáo viên."""
    if not errors or not isinstance(errors, Iterable) or isinstance(errors, (str, bytes, Mapping)):
        return "Dữ liệu gửi lên chưa đầy đủ hoặc chưa đúng định dạng."
    translated: list[str] = []
    for err in errors:
        if not isinstance(err, Mapping):
            continue
        msg = redact_sensitive_text(_translate_pydantic_item(err))
        if msg and msg not in translated:
            translated.append(msg)
        if len(translated) >= 3:
            break
    if not translated:
        return "Dữ liệu gửi lên chưa đầy đủ hoặc chưa đúng định dạng."
    return " ".join(translated)


def sanitize_teacher_error_message(code: str, message: str) -> str:
    """Chuẩn hóa thông điệp lỗi kỹ thuật/tiếng Anh sang tiếng Việt cho giáo viên.

    Giữ nguyên các thông điệp tiếng Việt đã thân thiện (để bảo toàn hợp đồng BE01..BE14),
    chỉ chuyển đổi khi phát hiện chuỗi kỹ thuật mạng/socket, HTTP status, Pydantic hoặc schema.
    """
    normalized_code = str(code or "").strip()
    raw = redact_sensitive_text(message).strip()
    if not raw:
        return _DEFAULT_CODE_MESSAGES_VI.get(
            normalized_code, "Đã xảy ra lỗi khi xử lý yêu cầu. Thầy cô vui lòng thử lại."
        )

    low = raw.casefold()

    if _CONNECTION_TECH_RE.search(raw) or (
        _TIMEOUT_TECH_RE.search(raw) and ("ollama" in low or "http" in low or "socket" in low)
    ):
        if "ollama" in low or "127.0.0.1" in raw or "localhost" in low or "11434" in raw:
            return (
                "Chưa kết nối được Ollama trên máy này. Hãy mở Ollama "
                "hoặc vào Công cụ → Kết nối AI để chọn dịch vụ khác."
            )
        if "gemini" in low:
            return (
                "Không kết nối được dịch vụ Gemini lúc này. "
                "Thầy cô hãy kiểm tra mạng hoặc khóa API trong Công cụ → Kết nối AI."
            )
        if "deepseek" in low:
            return (
                "Không kết nối được dịch vụ DeepSeek lúc này. "
                "Thầy cô hãy kiểm tra mạng hoặc khóa API trong Công cụ → Kết nối AI."
            )
        if normalized_code in {"provider_timeout", "timeout"} or _TIMEOUT_TECH_RE.search(raw):
            return (
                "Dịch vụ AI phản hồi quá thời gian chờ. "
                "Thầy cô hãy thử lại hoặc chọn kênh khác trong Công cụ → Kết nối AI."
            )
        return (
            "Không kết nối được dịch vụ AI lúc này. "
            "Thầy cô hãy kiểm tra kết nối mạng hoặc vào Công cụ → Kết nối AI để chọn kênh phù hợp."
        )

    if _SCHEMA_TECH_RE.search(raw):
        if any(tok in low for tok in ("agy", "model", "ai", "studio", "trợ lý")) or (
            normalized_code in {"invalid_result", "invalid_response", "generation_failed"}
        ):
            return "Trợ lý AI trả về định dạng chưa hoàn chỉnh. Thầy cô hãy bấm thử lại."
        return "Dữ liệu chưa đúng định dạng hệ thống yêu cầu."

    if _PYDANTIC_PHRASE_RE.search(raw):
        synthetic = [{"type": "", "msg": raw, "loc": ()}]
        return format_pydantic_errors_vi(synthetic)

    http_match = _HTTP_CODE_RE.search(raw)
    if http_match:
        status_num = int(http_match.group(1))
        if status_num in {401, 403}:
            return _DEFAULT_CODE_MESSAGES_VI["provider_auth"]
        if status_num == 402:
            return (
                "Tài khoản dịch vụ AI đã hết hạn mức sử dụng. "
                "Thầy cô hãy đổi khóa khác hoặc chọn kênh dự phòng trong Công cụ → Kết nối AI."
            )
        if status_num == 429:
            return _DEFAULT_CODE_MESSAGES_VI["provider_quota"]
        if any(
            tok in low for tok in ("ollama", "deepseek", "gemini", "agy", "gateway", "cổng")
        ) or normalized_code in {
            "provider_unavailable",
            "provider_http_error",
            "provider_quota",
            "rate_limited",
            "provider_auth",
            "provider_timeout",
        }:
            return (
                "Dịch vụ AI tạm thời gián đoạn hoặc chưa phản hồi. "
                "Thầy cô vui lòng thử lại sau ít giây hoặc chuyển kênh trong Công cụ → Kết nối AI."
            )
        stripped = _HTTP_CODE_RE.sub("", raw)
        stripped = re.sub(r"\s{2,}", " ", stripped).strip(" .:-")
        if stripped:
            return stripped + "."

    return raw
