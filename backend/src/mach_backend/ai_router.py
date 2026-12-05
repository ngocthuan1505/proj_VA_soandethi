"""Bộ điều phối AI cố định 11 đầu việc vi mô (M01..M11) kèm giải mù chéo và Circuit Breaker."""

from __future__ import annotations

import asyncio
import inspect
import json
import re
import threading
import time
from collections.abc import Callable, Iterable, Mapping
from typing import Any
from uuid import uuid4

from mach_backend.ai_cache import cached_request_slot, owner_cache
from mach_backend.ai_contract import AIError
from mach_backend.ai_safety import redact_secrets, sanitize_json_latex_escapes

_TOOL_FENCE_RE = re.compile(r"```(?:json)?\s*(.*?)\s*```", re.DOTALL | re.IGNORECASE)
_DEFAULT_ALLOWED_TOOLS = frozenset({"check_exam", "finish_exam"})


def structured_tool_request(body: dict[str, Any]) -> dict[str, Any]:
    """Mã hóa yêu cầu gọi công cụ bằng JSON schema hợp nhất cho mọi họ model."""
    tools = body.get("tools") or []
    if not tools:
        return dict(body)
    choices = []
    definitions: dict[str, Any] = {}
    for tool in tools:
        function = tool["function"]
        parameters = dict(function["parameters"])
        # Tham chiếu của Pydantic bắt đầu từ gốc schema đã bọc.
        definitions.update(parameters.pop("$defs", {}))
        choices.append(
            {
                "type": "object",
                "properties": {
                    "action": {"const": function["name"]},
                    "arguments": parameters,
                },
                "required": ["action", "arguments"],
                "additionalProperties": False,
            }
        )
    schema: dict[str, Any] = {"type": "object", "oneOf": choices}
    if definitions:
        schema["$defs"] = definitions
    history = list(body.get("messages", []))
    restart = False
    if len(history) >= 4 and history[-1].get("tool_name") == "check_exam":
        try:
            last_tool_payload = json.loads(str(history[-1].get("content", "")))
            restart = isinstance(last_tool_payload, dict) and (
                last_tool_payload.get("reusedFromAttempt") is not None
            )
        except (ValueError, TypeError):
            restart = False
    if restart:
        # Mẫu trả lời trùng trong lịch sử khiến model tiếp tục chép lại cả bộ cũ.
        history = [*history[:2], history[-1]]
    messages: list[dict[str, Any]] = []
    for message in history:
        if message.get("role") == "tool":
            raw_tool_content = message.get("content", "{}")
            try:
                parsed_result = (
                    raw_tool_content
                    if isinstance(raw_tool_content, dict)
                    else json.loads(str(raw_tool_content))
                )
            except (ValueError, TypeError):
                parsed_result = {"raw": str(raw_tool_content)}
            messages.append(
                {
                    "role": "user",
                    "content": json.dumps(
                        {
                            "toolResult": message.get("tool_name", "check_exam"),
                            "result": parsed_result,
                        },
                        ensure_ascii=False,
                    ),
                }
            )
        elif "tool_calls" in message and message["tool_calls"]:
            call = message["tool_calls"][0]["function"]
            messages.append(
                {
                    "role": "assistant",
                    "content": json.dumps(
                        {"action": call["name"], "arguments": call["arguments"]},
                        ensure_ascii=False,
                    ),
                }
            )
        else:
            messages.append(dict(message))
    if not messages:
        messages = [{"role": "system", "content": ""}]
    protocol_note = (
        " Giao thức lượt này là JSON action, không phải native tool calling. "
        "Bạn chọn action và tự viết arguments. Python chỉ thực thi công cụ được phép "
        "rồi trả toolResult để bạn tự sửa. Khi result.ok=false, xử lý result.errors "
        "và làm theo result.repairInstruction nếu có trước khi nộp lại. "
        "Trả đúng JSON theo schema: " + json.dumps(schema, ensure_ascii=False)
    )
    first_content = str(messages[0].get("content", ""))
    if "Giao thức lượt này là JSON action" not in first_content:
        first_content += protocol_note
    if restart and "đặt câu hỏi mới cho đúng ô đó" not in first_content:
        first_content += (
            " Bộ câu trước bị nộp lặp và đã rút khỏi ngữ cảnh. "
            "Hãy soạn lại toàn bộ từ ma trận và nguồn ban đầu. Với mỗi lỗi có ordinal "
            "(đếm từ 0), đặt câu hỏi mới cho đúng ô đó, dùng dữ kiện hoặc cách hỏi khác. "
            "Tự giải từng câu mới rồi mới nộp qua check_exam."
        )
    messages[0]["content"] = first_content
    request: dict[str, Any] = {"messages": messages, "format": schema}
    if "options" in body:
        request["options"] = body["options"]
    return request


def _parse_json_action_payload(raw_text: str) -> Any:
    text = raw_text.strip()
    fenced = _TOOL_FENCE_RE.search(text)
    candidates = [text]
    if fenced:
        candidates.insert(0, fenced.group(1).strip())
    start_obj = text.find("{")
    end_obj = text.rfind("}")
    if 0 <= start_obj < end_obj:
        candidates.append(text[start_obj : end_obj + 1])
    for cand in candidates:
        if not cand:
            continue
        for attempt in (cand, sanitize_json_latex_escapes(cand)):
            try:
                return json.loads(attempt)
            except (ValueError, TypeError):
                continue
    return None


def attach_error_diagnostic(err: AIError, diag: Mapping[str, Any] | None) -> AIError:
    """Gắn metadata chẩn đoán đã redact lên AIError mà không đổi chữ ký hàm tạo."""
    if isinstance(diag, Mapping) and diag:
        safe = dict(redact_secrets(dict(diag)))
        err.__dict__["detail"] = safe
        err.__dict__["diagnostic"] = safe
    return err


def get_error_diagnostic(err: BaseException) -> dict[str, Any] | None:
    """Đọc dictionary chẩn đoán đã gắn trên ngoại lệ nếu có."""
    raw = getattr(err, "detail", None) or getattr(err, "diagnostic", None)
    return dict(redact_secrets(raw)) if isinstance(raw, dict) and raw else None


def diagnose_invalid_response(
    raw_text: Any,
    *,
    expected_schema: dict[str, Any] | None = None,
    has_tools: bool = False,
    allowed_tools: Iterable[str] | None = None,
    reason_hint: str | None = None,
    parsed_payload: Any = None,
) -> dict[str, Any]:
    """Phân loại lỗi phản hồi đã redact (rỗng / JSON hỏng / sai công cụ / sai schema)."""
    parsed = parsed_payload
    if isinstance(raw_text, (dict, list)):
        if parsed is None:
            parsed = raw_text
        text = json.dumps(raw_text, ensure_ascii=False)
    else:
        text = str(raw_text or "")
    response_len = len(text)
    if parsed is None and text.strip():
        parsed = _parse_json_action_payload(text)

    top_keys: list[str] = []
    if isinstance(parsed, dict):
        top_keys = [str(redact_secrets(str(k)))[:64] for k in list(parsed.keys())[:12]]

    subcode: str
    if not text.strip():
        subcode = "empty_response"
    elif parsed is None:
        subcode = "malformed_json"
    elif reason_hint in {
        "empty_response",
        "malformed_json",
        "invalid_tool_action",
        "schema_mismatch",
    }:
        subcode = reason_hint
    elif has_tools:
        allowed = frozenset(allowed_tools) if allowed_tools is not None else _DEFAULT_ALLOWED_TOOLS
        subcode = "invalid_tool_action"
        if isinstance(parsed, dict):
            raw_act = parsed.get("action") or parsed.get("name")
            if (
                isinstance(raw_act, str)
                and raw_act in allowed
                and isinstance(parsed.get("arguments"), dict)
            ):
                subcode = "schema_mismatch"
    else:
        subcode = "schema_mismatch"

    result: dict[str, Any] = {
        "subcode": subcode,
        "response_len": response_len,
        "top_keys": top_keys,
    }
    if isinstance(expected_schema, dict) and isinstance(expected_schema.get("required"), list):
        missing = [
            str(redact_secrets(str(k)))[:64]
            for k in expected_schema["required"]
            if not (isinstance(parsed, dict) and k in parsed)
        ]
        if missing:
            result["missing_required"] = missing[:12]
    return dict(redact_secrets(result))


def structured_tool_response(
    message: dict[str, Any] | str,
    *,
    allowed_tools: Iterable[str] | None = None,
    include_call_id: bool = False,
    raise_code: str = "invalid_action",
) -> dict[str, Any]:
    """Chuyển phản hồi JSON {action, arguments} thành tool_calls chuẩn cho run_matrix_agent."""
    raw_content = message.get("content", "") if isinstance(message, dict) else message
    raw_text = str(raw_content or "")
    action = _parse_json_action_payload(raw_text)
    allowed = frozenset(allowed_tools) if allowed_tools is not None else _DEFAULT_ALLOWED_TOOLS
    action_name: str | None = None
    arguments: Any = None
    if isinstance(action, dict):
        if "action" in action and "arguments" in action:
            raw_act = action["action"]
            if isinstance(raw_act, str) and raw_act in allowed:
                action_name = raw_act
                arguments = action["arguments"]
        elif "name" in action and "arguments" in action:
            raw_name = action["name"]
            if isinstance(raw_name, str) and raw_name in allowed:
                action_name = raw_name
                arguments = action["arguments"]
        elif (
            "action" not in action
            and "check_exam" in allowed
            and isinstance(action.get("questions"), list)
            and action["questions"]
        ):
            action_name = "check_exam"
            arguments = {"questions": action["questions"]}
    if action_name is None:
        diag = diagnose_invalid_response(
            raw_text,
            has_tools=True,
            allowed_tools=allowed,
            parsed_payload=action,
            reason_hint="invalid_tool_action" if action is not None else None,
        )
        err = AIError(raise_code, "Model trả yêu cầu công cụ không hợp lệ.")
        raise attach_error_diagnostic(err, diag)
    if isinstance(arguments, str):
        try:
            arguments = json.loads(sanitize_json_latex_escapes(arguments))
        except (ValueError, TypeError):
            arguments = None
    if not isinstance(arguments, dict):
        diag = diagnose_invalid_response(
            raw_text,
            has_tools=True,
            allowed_tools=allowed,
            parsed_payload=action,
            reason_hint="invalid_tool_action",
        )
        err = AIError(raise_code, "Model trả yêu cầu công cụ không hợp lệ.")
        raise attach_error_diagnostic(err, diag)
    tool_call: dict[str, Any] = {"function": {"name": action_name, "arguments": arguments}}
    if include_call_id:
        tool_call["id"] = f"call_{uuid4().hex[:12]}"
        tool_call["type"] = "function"
    result: dict[str, Any] = {
        "role": "assistant",
        "content": "",
        "tool_calls": [tool_call],
    }
    if isinstance(message, dict):
        for meta_key in ("provider", "model", "costUsd", "reasoning_content"):
            if meta_key in message and message[meta_key] is not None:
                result[meta_key] = message[meta_key]
    return result


M01_OCR = "M01_OCR"
M02_SOURCE_INDEX = "M02_SOURCE_INDEX"
M03_EXAM_BLUEPRINT = "M03_EXAM_BLUEPRINT"
M04_GEN_STANDARD = "M04_GEN_STANDARD"
M05_GEN_HARD = "M05_GEN_HARD"
M06_BLIND_SOLVE = "M06_BLIND_SOLVE"
M07_DISTRACTOR_CHECK = "M07_DISTRACTOR_CHECK"
M08_DUPLICATE_SCOPE_CHECK = "M08_DUPLICATE_SCOPE_CHECK"
M09_SURGICAL_REPAIR = "M09_SURGICAL_REPAIR"
M10_SCOPED_PATCH = "M10_SCOPED_PATCH"
M11_FLEXIBLE_CHAT = "M11_FLEXIBLE_CHAT"

MICRO_TASKS: dict[str, dict[str, str]] = {
    M01_OCR: {"code": M01_OCR, "label": "Đọc OCR tài liệu/ảnh đề"},
    M02_SOURCE_INDEX: {"code": M02_SOURCE_INDEX, "label": "Lập chỉ mục & trích đoạn học liệu"},
    M03_EXAM_BLUEPRINT: {"code": M03_EXAM_BLUEPRINT, "label": "Thiết kế ma trận & bản thiết kế đề"},
    M04_GEN_STANDARD: {
        "code": M04_GEN_STANDARD,
        "label": "Biên soạn câu hỏi Nhận biết / Thông hiểu",
    },
    M05_GEN_HARD: {"code": M05_GEN_HARD, "label": "Biên soạn câu hỏi Vận dụng / Vận dụng cao"},
    M06_BLIND_SOLVE: {"code": M06_BLIND_SOLVE, "label": "Giải mù độc lập chéo họ model"},
    M07_DISTRACTOR_CHECK: {
        "code": M07_DISTRACTOR_CHECK,
        "label": "Kiểm định phương án nhiễu & barem",
    },
    M08_DUPLICATE_SCOPE_CHECK: {
        "code": M08_DUPLICATE_SCOPE_CHECK,
        "label": "Kiểm trùng lặp & phạm vi chương trình",
    },
    M09_SURGICAL_REPAIR: {"code": M09_SURGICAL_REPAIR, "label": "Tự sửa phẫu thuật câu lỗi"},
    M10_SCOPED_PATCH: {"code": M10_SCOPED_PATCH, "label": "Sửa cục bộ theo phạm vi chọn"},
    M11_FLEXIBLE_CHAT: {
        "code": M11_FLEXIBLE_CHAT,
        "label": "Trợ lý chat linh hoạt có thẻ hành động",
    },
}

TIME_PRESETS: dict[str, dict[str, Any]] = {
    "fast": {
        "label": "Nhanh (2 phút)",
        "timeoutSeconds": 120,
        "maxModelCalls": 12,
        "maxRepairRounds": 1,
    },
    "standard": {
        "label": "Tiêu chuẩn (5 phút)",
        "timeoutSeconds": 300,
        "maxModelCalls": 30,
        "maxRepairRounds": 3,
    },
    "deep": {
        "label": "Kỹ sâu (20 phút)",
        "timeoutSeconds": 1200,
        "maxModelCalls": 80,
        "maxRepairRounds": 5,
    },
    "extended": {
        "label": "Chuyên sâu (60 phút)",
        "timeoutSeconds": 3600,
        "maxModelCalls": 200,
        "maxRepairRounds": 8,
    },
}

FALLBACK_ERROR_CODES = {
    "provider_quota",
    "provider_unavailable",
    "provider_timeout",
    "provider_rate_wait",
    "provider_empty_response",
    "incomplete_response",
    "cost_budget",
    "provider_unconfigured",
    "provider_auth",
    "provider_http_error",
    "provider_model_not_found",
    "invalid_response",
    "invalid_result",
    "invalid_math",
    "invalid_answer",
    "result_limit",
    "rate_limited",
    "unsupported_model",
}


def classify_micro_task(
    purpose: str,
    body: dict[str, Any] | None = None,
    *,
    hard_hint: bool = False,
    repair_round: int = 0,
) -> str:
    """Phân loại tự động lời gọi model vào 1 trong 11 đầu việc vi mô M01..M11."""
    raw = str(purpose or "").strip()
    if raw in MICRO_TASKS:
        return raw
    p = raw.casefold()
    if "source_ocr" in p or "ocr" in p or (body and "document" in body and "matrix" not in p):
        return M01_OCR
    if "source_index" in p or "index" in p:
        return M02_SOURCE_INDEX
    if "blueprint" in p or "plan" in p or "matrix" in p:
        return M03_EXAM_BLUEPRINT
    if "verify_options" in p or "distractor" in p:
        return M07_DISTRACTOR_CHECK
    if "check_duplicates" in p or "duplicate" in p or "scope_check" in p:
        return M08_DUPLICATE_SCOPE_CHECK
    if "solve_blind" in p or "blind" in p or "check" in p:
        return M06_BLIND_SOLVE
    if "scoped_patch" in p or "patch" in p:
        return M10_SCOPED_PATCH
    if "chat" in p:
        return M11_FLEXIBLE_CHAT
    if "repair" in p or repair_round > 0:
        return M09_SURGICAL_REPAIR

    if hard_hint:
        return M05_GEN_HARD
    if body:
        user_contents = [
            str(msg.get("content", ""))
            for msg in (body.get("messages") or [])
            if isinstance(msg, dict) and str(msg.get("role", "")).strip().casefold() == "user"
        ]
        if user_contents:
            serialized = "\n".join(user_contents).casefold()
            compact = re.sub(r"\s+", "", serialized)
            if any(
                token in serialized for token in ("van_dung", "van_dung_cao", "vận dụng")
            ) or any(token in compact for token in ('"level":2', '"level":3')):
                return M05_GEN_HARD
    return M04_GEN_STANDARD


def call_time_limit(task_code: str, remaining: float | None, *, has_fallback: bool) -> float:
    """Ngân sách mỗi lượt theo việc; chừa kiểm định và dự phòng trong hạn tổng."""
    caps = {
        M01_OCR: 120.0,
        M02_SOURCE_INDEX: 60.0,
        M03_EXAM_BLUEPRINT: 90.0,
        M04_GEN_STANDARD: 120.0,
        M05_GEN_HARD: 180.0,
        M06_BLIND_SOLVE: 120.0,
        M07_DISTRACTOR_CHECK: 90.0,
        M08_DUPLICATE_SCOPE_CHECK: 60.0,
        M09_SURGICAL_REPAIR: 120.0,
        M10_SCOPED_PATCH: 90.0,
        M11_FLEXIBLE_CHAT: 90.0,
    }
    cap = caps.get(task_code, 120.0)
    if remaining is None:
        return cap
    if remaining <= 0:
        raise AIError("timeout", "Đã hết thời gian toàn tác vụ; bản đề giữ nguyên.")
    reserve = 0.0
    if task_code in {M04_GEN_STANDARD, M05_GEN_HARD, M09_SURGICAL_REPAIR}:
        reserve = min(60.0, remaining * 0.25)
    if has_fallback:
        reserve = max(reserve, min(20.0, remaining * 0.15))
    return min(cap, remaining - reserve)


IMMEDIATE_COOLDOWN_ERROR_CODES = frozenset(
    {
        "rate_limited",
        "provider_quota",
        "provider_auth",
        "provider_timeout",
        "unsupported_model",
    }
)


class CircuitBreaker:
    """Ngắt mạch tạm thời họ provider gặp lỗi liên tiếp hoặc lỗi cứng (429/401/5xx/timeout)."""

    def __init__(
        self,
        failure_threshold: int = 3,
        window_seconds: float = 60.0,
        cooldown_seconds: float = 120.0,
        fast_cooldown_seconds: float = 60.0,
    ) -> None:
        self.failure_threshold = max(1, int(failure_threshold))
        self.window_seconds = float(window_seconds)
        self.cooldown_seconds = float(cooldown_seconds)
        self.fast_cooldown_seconds = max(1.0, float(fast_cooldown_seconds))
        self._lock = threading.RLock()
        self._failures: dict[str, list[float]] = {}
        self._open_until: dict[str, float] = {}
        self._open_reason: dict[str, str] = {}
        self._probing: set[str] = set()

    def is_open(self, family: str) -> bool:
        with self._lock:
            until = self._open_until.get(family)
            if until is None:
                return False
            return (
                self._open_reason.get(family) == "provider_auth"
                or family in self._probing
                or time.monotonic() < until
            )

    def acquire(self, family: str) -> bool:
        """Chỉ một lượt thăm dò được chạy khi kênh vừa hết thời gian tạm nghỉ."""
        with self._lock:
            if self.is_open(family):
                return False
            if family in self._open_until:
                self._probing.add(family)
            return True

    def release_probe(self, family: str) -> None:
        with self._lock:
            self._probing.discard(family)

    def record_success(self, family: str) -> None:
        with self._lock:
            self._probing.discard(family)
            self._failures.pop(family, None)
            self._open_until.pop(family, None)
            self._open_reason.pop(family, None)

    def record_failure(
        self,
        family: str,
        *,
        reason: str | None = None,
        http_status: int | None = None,
    ) -> None:
        now = time.monotonic()
        with self._lock:
            is_hard = bool(
                family in self._probing
                or reason in IMMEDIATE_COOLDOWN_ERROR_CODES
                or (
                    reason == "provider_http_error"
                    and isinstance(http_status, int)
                    and http_status >= 500
                )
            )
            self._probing.discard(family)
            if is_hard:
                self._open_until[family] = max(
                    self._open_until.get(family, 0.0), now + self.fast_cooldown_seconds
                )
                self._open_reason[family] = reason or f"http_{http_status}"
                return
            cutoff = now - self.window_seconds
            recent = [ts for ts in self._failures.get(family, []) if ts >= cutoff]
            recent.append(now)
            self._failures[family] = recent
            if len(recent) >= self.failure_threshold:
                self._open_until[family] = now + self.cooldown_seconds
                self._open_reason[family] = reason or "repeated_failures"

    def snapshot(self) -> dict[str, dict[str, Any]]:
        """Trả trạng thái các kênh đang tạm nghỉ (cooldown) cho giao diện quản trị."""
        now = time.monotonic()
        out: dict[str, dict[str, Any]] = {}
        with self._lock:
            for family, until in self._open_until.items():
                remaining = until - now
                auth_blocked = self._open_reason.get(family) == "provider_auth"
                if remaining > 0 or auth_blocked or family in self._probing:
                    out[family] = {
                        "open": True,
                        "cooldownRemainingSeconds": (
                            0 if auth_blocked else max(0, int(round(remaining)))
                        ),
                        "reason": self._open_reason.get(family, "cooldown"),
                        "requiresConfigChange": auth_blocked,
                    }
        return out


_SHARED_CIRCUIT_LOCK = threading.Lock()
_SHARED_CIRCUIT_BREAKER: CircuitBreaker | None = None


def get_shared_circuit_breaker() -> CircuitBreaker:
    """Trả về một CircuitBreaker dùng chung toàn tiến trình giữa các lượt gọi AI."""
    global _SHARED_CIRCUIT_BREAKER
    with _SHARED_CIRCUIT_LOCK:
        if _SHARED_CIRCUIT_BREAKER is None:
            _SHARED_CIRCUIT_BREAKER = CircuitBreaker()
        return _SHARED_CIRCUIT_BREAKER


def reset_shared_circuit_breaker() -> CircuitBreaker:
    """Đặt lại CircuitBreaker dùng chung (dùng khi đổi cấu hình hoặc trong kiểm thử)."""
    global _SHARED_CIRCUIT_BREAKER
    with _SHARED_CIRCUIT_LOCK:
        _SHARED_CIRCUIT_BREAKER = CircuitBreaker()
        return _SHARED_CIRCUIT_BREAKER


class FixedTaskRouter:
    """Điều phối viên cố định 11 đầu việc vi mô M01..M11 với giải mù chéo họ model."""

    def __init__(
        self,
        providers: dict[str, Callable[..., Any]],
        log: Any = None,
        circuit_breaker: CircuitBreaker | None = None,
        *,
        fast_chat: bool | None = None,
        time_preset: str = "standard",
        shared_server: bool = False,
        cache_owner: Any = None,
    ) -> None:
        self.shared_server = shared_server
        self.response_cache = owner_cache(cache_owner)
        self.providers = dict(providers)
        self.enabled_providers = getattr(cache_owner, "enabled_ai_providers", None)
        if self.enabled_providers is not None:

            def group(name):
                return "deepseek" if name == "gateway_cross" else name.split("_")[0]

            self.providers = {
                name: fn
                for name, fn in self.providers.items()
                if group(name) in self.enabled_providers
            }
        self.log = log
        self.circuit_breaker = circuit_breaker if circuit_breaker is not None else CircuitBreaker()
        self.fast_chat: bool | None = fast_chat
        self.time_preset: str = str(time_preset or "standard").strip().casefold() or "standard"

    def candidate_chain(
        self,
        task_code: str,
        *,
        generator_family: str = "",
        fast_chat: bool | None = None,
        time_preset: str | None = None,
    ) -> list[str]:
        gen = str(generator_family or "").strip().casefold()
        eff_preset = (
            str(time_preset).strip().casefold() if time_preset is not None else self.time_preset
        ) or "standard"
        non_fast_mode = "deep" if eff_preset in {"deep", "extended"} else "standard"
        if fast_chat is not None:
            m11_mode = "fast" if fast_chat else non_fast_mode
        elif time_preset is not None:
            m11_mode = "fast" if eff_preset == "fast" else non_fast_mode
        elif self.fast_chat is not None:
            m11_mode = "fast" if self.fast_chat else non_fast_mode
        else:
            m11_mode = "fast" if eff_preset == "fast" else non_fast_mode
        has_tiered_agy = "agy_orchestrator" in self.providers or "agy_fast" in self.providers
        agy_or_gemini_family = {
            "agy",
            "agy_orchestrator",
            "agy_fast",
            "gemini",
            "gemini_flash",
            "gemini_pro",
            "gemini_hydrogen",
        }
        if not has_tiered_agy:
            if task_code == M06_BLIND_SOLVE:
                if gen.startswith("deepseek"):
                    base = [
                        "agy",
                        "gemini_hydrogen",
                        "gemini_flash",
                        "gemini_pro",
                        "gateway_cross",
                        "deepseek_reasoner",
                        "deepseek_chat",
                        "ollama",
                    ]
                elif gen in agy_or_gemini_family:
                    base = [
                        "deepseek_reasoner",
                        "deepseek_chat",
                        "gateway_cross",
                        "agy",
                        "gemini_hydrogen",
                        "gemini_pro",
                        "gemini_flash",
                        "ollama",
                    ]
                else:
                    base = [
                        "deepseek_reasoner",
                        "gemini_hydrogen",
                        "gemini_pro",
                        "gateway_cross",
                        "agy",
                        "deepseek_chat",
                        "gemini_flash",
                        "ollama",
                    ]
            elif task_code == M11_FLEXIBLE_CHAT:
                if m11_mode == "fast":
                    base = [
                        "deepseek_chat",
                        "gemini_flash",
                        "agy",
                        "ollama",
                        "gemini_pro",
                        "gemini_hydrogen",
                        "gemini",
                        "deepseek_reasoner",
                        "gateway_cross",
                    ]
                elif m11_mode == "standard":
                    base = [
                        "agy",
                        "deepseek_chat",
                        "gemini_flash",
                        "deepseek_reasoner",
                        "gemini_pro",
                        "gemini_hydrogen",
                        "gemini",
                        "gateway_cross",
                        "ollama",
                    ]
                else:
                    base = [
                        "agy",
                        "deepseek_reasoner",
                        "gemini_pro",
                        "gemini_hydrogen",
                        "deepseek_chat",
                        "gemini_flash",
                        "gemini",
                        "gateway_cross",
                        "ollama",
                    ]
            elif task_code in {
                M03_EXAM_BLUEPRINT,
                M05_GEN_HARD,
                M09_SURGICAL_REPAIR,
            }:
                base = [
                    "agy",
                    "gemini_hydrogen",
                    "gemini_pro",
                    "deepseek_reasoner",
                    "gemini_flash",
                    "deepseek_chat",
                    "ollama",
                ]
            elif task_code == M04_GEN_STANDARD:
                base = [
                    "deepseek_chat",
                    "gemini_flash",
                    "agy",
                    "gemini_pro",
                    "gemini_hydrogen",
                    "deepseek_reasoner",
                    "ollama",
                ]
            else:
                # M01_OCR, M02_SOURCE_INDEX, M07, M08, M10_SCOPED_PATCH
                base = [
                    "gemini_flash",
                    "deepseek_chat",
                    "agy",
                    "gemini_pro",
                    "gemini_hydrogen",
                    "deepseek_reasoner",
                    "ollama",
                ]
        elif task_code == M06_BLIND_SOLVE:
            if gen.startswith("deepseek"):
                base = [
                    "agy_orchestrator",
                    "agy_fast",
                    "gemini_hydrogen",
                    "gemini_flash",
                    "gemini_pro",
                    "gateway_cross",
                    "deepseek_reasoner",
                    "deepseek_chat",
                    "ollama",
                ]
            elif gen in agy_or_gemini_family:
                base = [
                    "deepseek_reasoner",
                    "deepseek_chat",
                    "gateway_cross",
                    "agy_orchestrator",
                    "agy_fast",
                    "gemini_hydrogen",
                    "gemini_pro",
                    "gemini_flash",
                    "ollama",
                ]
            else:
                base = [
                    "deepseek_reasoner",
                    "agy_orchestrator",
                    "gemini_hydrogen",
                    "gemini_pro",
                    "gateway_cross",
                    "agy_fast",
                    "deepseek_chat",
                    "gemini_flash",
                    "ollama",
                ]
        elif task_code == M11_FLEXIBLE_CHAT:
            if m11_mode == "fast":
                base = [
                    "agy_fast",
                    "deepseek_chat",
                    "gemini_flash",
                    "agy_orchestrator",
                    "ollama",
                    "gemini_pro",
                    "gemini_hydrogen",
                    "gemini",
                    "deepseek_reasoner",
                    "gateway_cross",
                ]
            elif m11_mode == "standard":
                base = [
                    "agy_fast",
                    "deepseek_chat",
                    "agy_orchestrator",
                    "gemini_flash",
                    "deepseek_reasoner",
                    "gemini_pro",
                    "gemini_hydrogen",
                    "gemini",
                    "gateway_cross",
                    "ollama",
                ]
            else:
                base = [
                    "agy_orchestrator",
                    "deepseek_reasoner",
                    "gemini_pro",
                    "gemini_hydrogen",
                    "agy_fast",
                    "deepseek_chat",
                    "gemini_flash",
                    "gemini",
                    "gateway_cross",
                    "ollama",
                ]
        elif task_code in {
            M01_OCR,
            M02_SOURCE_INDEX,
            M03_EXAM_BLUEPRINT,
            M05_GEN_HARD,
            M07_DISTRACTOR_CHECK,
            M09_SURGICAL_REPAIR,
        }:
            base = [
                "agy_orchestrator",
                "gemini_hydrogen",
                "gemini_pro",
                "deepseek_reasoner",
                "agy_fast",
                "gemini_flash",
                "deepseek_chat",
                "ollama",
            ]
        elif task_code == M04_GEN_STANDARD:
            base = [
                "agy_fast",
                "deepseek_chat",
                "gemini_flash",
                "agy_orchestrator",
                "gemini_pro",
                "gemini_hydrogen",
                "deepseek_reasoner",
                "ollama",
            ]
        else:
            # M08_DUPLICATE_SCOPE_CHECK, M10_SCOPED_PATCH
            base = [
                "agy_fast",
                "gemini_flash",
                "deepseek_chat",
                "agy_orchestrator",
                "gemini_pro",
                "gemini_hydrogen",
                "deepseek_reasoner",
                "ollama",
            ]

        if task_code == M06_BLIND_SOLVE and eff_preset in {"fast", "standard"}:
            if "deepseek_chat" in base and base.index("deepseek_chat") > base.index(
                "deepseek_reasoner"
            ):
                base.remove("deepseek_chat")
                base.insert(base.index("deepseek_reasoner"), "deepseek_chat")

        gemini_aliases = {"gemini_pro", "gemini_hydrogen"}
        if "gemini_flash" in self.providers and not gemini_aliases.intersection(self.providers):
            # Một kênh Gemini tự hạ model, ở đúng vị trí Gemini đầu tiên của đầu việc.
            base = list(
                dict.fromkeys(
                    "gemini_flash" if family in gemini_aliases else family for family in base
                )
            )

        for extra in self.providers:
            if extra not in base and not (has_tiered_agy and extra == "agy"):
                base.append(extra)

        # Chính sách chung: AGY → DeepSeek → Gemini/pool → kênh chéo → Ollama.
        # Giữ thứ tự model nhanh/sâu bên trong mỗi tầng theo đầu việc.
        def tier(family: str) -> int:
            if family.startswith("agy"):
                return 0
            if family.startswith("deepseek"):
                return 1
            if family.startswith("gemini"):
                return 2
            return 4 if family == "ollama" else 3

        def model_family(family: str) -> str:
            if family.startswith(("agy", "gemini")):
                return "gemini"
            if family.startswith("deepseek"):
                return "deepseek"
            return family

        if task_code == M06_BLIND_SOLVE and gen:
            # AGY chạy Gemini vẫn là cùng họ Gemini; đổi key/model không thành kiểm chéo.
            cross = [name for name in base if model_family(name) != model_family(gen)]
            if self.enabled_providers is None or any(name in self.providers for name in cross):
                base = cross
        elif self.shared_server:
            base.sort(key=tier)
        if self.shared_server:
            # Máy chủ dùng Ollama làm tầng dự phòng cuối.
            base = [name for name in base if name != "ollama"] + ["ollama"]
        return (
            [name for name in base if name in self.providers]
            if self.enabled_providers is not None
            else base
        )

    async def __call__(
        self,
        purpose: str,
        body: dict[str, Any],
        *,
        generator_family: str = "",
        hard_hint: bool = False,
        repair_round: int = 0,
        fast_chat: bool | None = None,
        time_preset: str | None = None,
        provider_order: tuple[str, ...] = (),
        remaining_time: Callable[[], float] | None = None,
        validate_result: Callable[[dict[str, Any]], Any] | None = None,
    ) -> dict[str, Any]:
        force_fresh = bool(body.get("forceFresh", False))
        body = {k: v for k, v in body.items() if k != "forceFresh"}
        forwarded_body = body
        use_fast_chat = fast_chat
        use_time_preset = time_preset
        if isinstance(body, dict) and (
            "fast_chat" in body or "time_preset" in body or "timePreset" in body
        ):
            forwarded_body = {
                k: v for k, v in body.items() if k not in {"fast_chat", "time_preset", "timePreset"}
            }
            if use_fast_chat is None and "fast_chat" in body:
                use_fast_chat = bool(body.get("fast_chat"))
            if use_time_preset is None and (
                body.get("time_preset") is not None or body.get("timePreset") is not None
            ):
                raw_preset = body.get("time_preset") or body.get("timePreset")
                use_time_preset = str(raw_preset).strip().casefold()
        task_code = classify_micro_task(
            purpose,
            forwarded_body,
            hard_hint=hard_hint,
            repair_round=repair_round,
        )
        chain = provider_order or self.candidate_chain(
            task_code,
            generator_family=generator_family,
            fast_chat=use_fast_chat,
            time_preset=use_time_preset,
        )
        cache = self.response_cache
        cache_key = None
        if cache is not None and task_code != M11_FLEXIBLE_CHAT:
            cache_key = cache.key(
                purpose,
                task_code,
                forwarded_body,
                generator_family,
                list(chain),
                repair_round,
                hard_hint,
                use_time_preset or self.time_preset,
                self.fast_chat if use_fast_chat is None else use_fast_chat,
            )
        async with cached_request_slot(cache, None if force_fresh else cache_key, remaining_time):
            if cache_key is not None:
                cached = None if force_fresh else cache.get(cache_key)
                if cached is not None and validate_result is not None:
                    try:
                        validate_result(cached)
                    except AIError:
                        cache.discard(cache_key)
                        cached = None
                if cached is not None:
                    cached["cacheHit"] = True
                    cached.pop("usage", None)
                    if self.log is not None:
                        self.log.emit("ai_cache_hit", purpose=purpose, taskCode=task_code)
                    return cached
            available = [
                family
                for family in chain
                if family in self.providers and not self.circuit_breaker.is_open(family)
            ]
            if not available and any(family in self.providers for family in chain):
                raise AIError(
                    "provider_unavailable",
                    "Các kênh AI đang tạm nghỉ hoặc cần cập nhật cấu hình xác thực. "
                    "Thử lại sau hoặc kiểm tra Kết nối AI.",
                )
            if not available:
                if task_code == M06_BLIND_SOLVE and generator_family:
                    raise AIError(
                        "provider_unconfigured",
                        "Chưa có kênh AI khác họ model để giải độc lập. "
                        "Mở Kết nối để bổ sung rồi chạy lại.",
                    )
                raise AIError(
                    "provider_unconfigured",
                    "Chưa có kênh AI khả dụng trong bộ điều phối cố định.",
                )

            last_error: AIError | None = None
            quota_error: AIError | None = None
            attempted_providers: list[str] = []
            fallback_from: str | None = None
            fallback_reason: str | None = None
            for idx, family in enumerate(available):
                if not self.circuit_breaker.acquire(family):
                    continue
                attempted_providers.append(family)
                provider_fn = self.providers[family]
                request_deadline_expired = False
                try:
                    remaining_seconds = remaining_time() if remaining_time else None
                    seconds = call_time_limit(
                        task_code,
                        remaining_seconds,
                        has_fallback=idx + 1 < len(available),
                    )
                    if self.log is not None:
                        self.log.emit(
                            "router_attempt_budget",
                            purpose=purpose,
                            taskCode=task_code,
                            providerFamily=family,
                            timeoutSeconds=seconds,
                        )
                    deadline = asyncio.timeout(seconds)
                    try:
                        async with deadline:
                            outcome = provider_fn(purpose, forwarded_body)
                            result = await outcome if inspect.isawaitable(outcome) else outcome
                    except TimeoutError:
                        if not deadline.expired():
                            raise
                        request_deadline_expired = remaining_seconds is not None and (
                            seconds < call_time_limit(task_code, None, has_fallback=False)
                        )
                        raise AIError(
                            "provider_timeout",
                            "Lượt gọi AI đã hết thời gian được cấp; "
                            "chuyển kênh dự phòng nếu còn thời gian.",
                        ) from None
                    if not isinstance(result, dict):
                        raise AIError("invalid_response", "AI trả dữ liệu sai cấu trúc.")
                    if validate_result is not None:
                        validate_result(result)
                    self.circuit_breaker.record_success(family)
                    if isinstance(result, dict):
                        result = dict(result)
                        result["routedTask"] = task_code
                        result["providerFamily"] = family
                        result["attemptedProviders"] = list(attempted_providers)
                        if fallback_from is not None:
                            result["fallbackFrom"] = fallback_from
                            result["fallbackReason"] = fallback_reason
                    if self.log is not None:
                        self.log.emit(
                            "router_decision",
                            purpose=purpose,
                            taskCode=task_code,
                            providerFamily=family,
                            attempt=idx + 1,
                            generatorFamily=generator_family or None,
                            fallbackFrom=fallback_from,
                        )
                    if cache is not None and cache_key is not None and not force_fresh:
                        cache.put(cache_key, result)
                    return result
                except AIError as error:
                    safe_msg = str(redact_secrets(str(error)))
                    sanitized_error = AIError(error.code, safe_msg, http_status=error.http_status)
                    safe_diag = get_error_diagnostic(error)
                    if safe_diag is not None:
                        attach_error_diagnostic(sanitized_error, safe_diag)
                    if error.code not in FALLBACK_ERROR_CODES:
                        if self.log is not None and safe_diag is not None:
                            self.log.emit(
                                "router_error",
                                purpose=purpose,
                                taskCode=task_code,
                                family=family,
                                reason=error.code,
                                subcode=safe_diag.get("subcode"),
                                diagnostic=safe_diag,
                                httpStatus=error.http_status,
                            )
                        raise sanitized_error from None
                    # Hết ngân sách của một người chờ không chứng minh kênh AI bị lỗi.
                    if not request_deadline_expired:
                        self.circuit_breaker.record_failure(
                            family, reason=error.code, http_status=error.http_status
                        )
                    last_error = sanitized_error
                    if remaining_time and error.code in {"provider_quota", "rate_limited"}:
                        quota_error = AIError(
                            "provider_quota",
                            "Kênh AI đã chạm hạn mức và các kênh dự phòng chưa xử lý được. "
                            "Vui lòng thử lại sau.",
                            http_status=429,
                        )
                    if fallback_from is None:
                        fallback_from = family
                        fallback_reason = safe_msg
                    next_family = available[idx + 1] if idx + 1 < len(available) else None
                    if self.log is not None:
                        extra_diag = (
                            {
                                "subcode": safe_diag.get("subcode"),
                                "diagnostic": safe_diag,
                            }
                            if safe_diag is not None
                            else {}
                        )
                        self.log.emit(
                            "router_fallback",
                            purpose=purpose,
                            taskCode=task_code,
                            fromFamily=family,
                            toFamily=next_family,
                            reason=error.code,
                            httpStatus=error.http_status,
                            **extra_diag,
                        )
                    continue
                finally:
                    self.circuit_breaker.release_probe(family)

            if not attempted_providers:
                raise AIError("provider_unavailable", "Kênh AI đang được thăm dò. Thử lại sau.")
            if quota_error is not None:
                raise quota_error
            if last_error is not None:
                if (
                    task_code == M06_BLIND_SOLVE
                    and generator_family
                    and last_error.code
                    in {
                        "provider_unavailable",
                        "provider_unconfigured",
                    }
                ):
                    raise AIError(
                        last_error.code,
                        "Kênh AI dùng để giải độc lập chưa kết nối được. "
                        "Đề vẫn cần kênh khác họ model để hoàn tất kiểm tra.",
                        http_status=last_error.http_status,
                    )
                raise last_error
            raise AIError(
                "provider_unavailable", "Tất cả kênh AI trong chuỗi điều phối đều thất bại."
            )
