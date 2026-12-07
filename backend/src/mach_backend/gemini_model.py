"""Gọi Gemini qua REST tương thích; giữ cùng vòng công cụ và bộ kiểm Python."""

import asyncio
import copy
import hashlib
import json
import os
import threading
import time
from collections import deque
from collections.abc import AsyncIterator, Sequence
from typing import Any

import httpx

from mach_backend.ai_contract import AIError
from mach_backend.ai_router import structured_tool_request, structured_tool_response
from mach_backend.ai_safety import (
    _open_shielded_stream,
    extract_api_key_token,
    redact_secrets,
    sanitize_json_latex_escapes,
)
from mach_backend.ai_service import MAX_RESPONSE_BYTES
from mach_backend.poc_policy import CallBudget

GEMINI_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
GEMINI_NATIVE_MODELS = "https://generativelanguage.googleapis.com/v1beta/models"
VERTEX_EXPRESS_BASE = "https://aiplatform.googleapis.com/v1/publishers/google/models"
GEMINI_MODEL = "gemini-3.6-flash"
GEMINI_FALLBACK_MODELS = ("gemini-4-hydrogen", "gemini-3.8-flash", GEMINI_MODEL)
# Giữ khả năng đọc cấu hình cũ, không đưa các model 2.5 vào luồng tự đổi.
GEMINI_MODELS = (*GEMINI_FALLBACK_MODELS, "gemini-2.5-flash", "gemini-2.5-pro")
GEMINI_TRANSIENT_STATUSES = {502, 503, 504}
DEFAULT_MAX_CALLS = 64
_GEMINI_RPM = 4
_GEMINI_REQUEST_TIMES: dict[tuple[str, str], deque[float]] = {}
_GEMINI_RATE_LOCK = threading.Lock()


def _rate_limit_bucket(
    model: str, *, key: str | None = None, key_slot: int | None = None
) -> tuple[str, str]:
    if isinstance(key, str) and key.strip():
        return (model, _vertex_key_hash(key))
    if key_slot is not None:
        return (model, f"slot:{int(key_slot)}")
    return (model, "default")


async def wait_for_gemini_request(
    model: str,
    *,
    remaining: float,
    key: str | None = None,
    key_slot: int | None = None,
    fail_fast: bool = False,
) -> None:
    """Giới hạn tốc độ theo từng cặp (model, key) để đổi đủ khóa trước khi hạ model."""
    if not _GEMINI_RPM or model not in GEMINI_FALLBACK_MODELS[:2]:
        return
    bucket = _rate_limit_bucket(model, key=key, key_slot=key_slot)
    deadline = time.monotonic() + max(0.0, float(remaining))
    while True:
        with _GEMINI_RATE_LOCK:
            now = time.monotonic()
            timestamps = _GEMINI_REQUEST_TIMES.setdefault(bucket, deque())
            while timestamps and now - timestamps[0] >= 60:
                timestamps.popleft()
            if len(timestamps) < _GEMINI_RPM:
                timestamps.append(now)
                return
            wait = 60 - (now - timestamps[0])
        if fail_fast or now + wait >= deadline:
            raise AIError("provider_rate_wait", f"Đã đạt ngưỡng gọi {model} trong một phút.")
        await asyncio.sleep(wait)


def _needs_json_prompt(schema: Any) -> bool:
    if isinstance(schema, dict):
        return any(key in schema for key in ("oneOf", "anyOf", "allOf", "$defs", "$ref")) or any(
            _needs_json_prompt(value) for value in schema.values()
        )
    return isinstance(schema, list) and any(_needs_json_prompt(value) for value in schema)


def gemini_error_details(raw: bytes | bytearray) -> dict[str, Any]:
    try:
        parsed = json.loads(raw)
        if isinstance(parsed, list):
            parsed = parsed[0] if parsed else None
        error = parsed.get("error") if isinstance(parsed, dict) else None
        return error if isinstance(error, dict) else {}
    except ValueError:
        return {}


def is_gemini_auth_error(status: int, error: dict[str, Any]) -> bool:
    if status in {401, 403}:
        return True
    if status != 400:
        return False
    message = str(error.get("message", "")).casefold()
    details = error.get("details")
    return (
        "valid api key" in message
        or "api key not valid" in message
        or (
            isinstance(details, list)
            and any(
                isinstance(info, dict)
                and info.get("reason") in {"API_KEY_INVALID", "API_KEY_EXPIRED"}
                for info in details
            )
        )
    )


def is_vertex_api_disabled(error: dict[str, Any]) -> bool:
    message = str(error.get("message", "")).casefold()
    return "has not been used in project" in message or "or it is disabled" in message


def gemini_model_candidates(model: str, *, auto_fallback: bool = True) -> tuple[str, ...]:
    if not auto_fallback or model not in GEMINI_FALLBACK_MODELS:
        return (model,)
    return GEMINI_FALLBACK_MODELS[GEMINI_FALLBACK_MODELS.index(model) :]


def _redact_log(value: Any, keys: Sequence[str]) -> Any:
    if isinstance(value, dict):
        return {redact_secrets(k, keys): _redact_log(v, keys) for k, v in value.items()}
    if isinstance(value, list):
        return [_redact_log(item, keys) for item in value]
    return redact_secrets(value, keys)


# Chỉ lưu sha256(key) trong RAM cho các khóa AQ. đã bị Vertex AI từ chối 403, không lưu khóa thô.
_VERTEX_DISABLED_KEY_HASHES: set[str] = set()


def _vertex_key_hash(key: str) -> str:
    return hashlib.sha256(extract_api_key_token(key).encode("utf-8")).hexdigest()


def reset_vertex_disabled_cache() -> None:
    """Xóa bộ nhớ đệm khóa AQ. bị 403 Vertex AI (dùng để cô lập test)."""
    _VERTEX_DISABLED_KEY_HASHES.clear()


def is_vertex_express_key(key: str) -> bool:
    """Nhận diện dạng khóa AQ. cho tương thích cấu hình cũ, không xác định endpoint."""
    return extract_api_key_token(key).startswith("AQ.")


def use_vertex_express(key: str) -> bool:
    return (
        os.environ.get("MACH_GEMINI_VERTEX_EXPRESS") == "1"
        and is_vertex_express_key(key)
        and _vertex_key_hash(key) not in _VERTEX_DISABLED_KEY_HASHES
    )


def clean_api_key(key):
    if not isinstance(key, str) or "\n" in key or "\r" in key:
        raise AIError("provider_unconfigured", "Nhập Gemini API key trong phần kết nối của app.")
    cleaned = extract_api_key_token(key)
    if not 8 <= len(cleaned) <= 300:
        raise AIError("provider_unconfigured", "Nhập Gemini API key trong phần kết nối của app.")
    return cleaned


def gemini_messages(messages):
    converted, pending = [], []
    for source in messages:
        message = copy.deepcopy(source)
        if message["role"] == "tool":
            if not pending or message.get("tool_name") != pending[0][0]:
                raise AIError("invalid_history", "Phản hồi công cụ không khớp lời gọi Gemini.")
            _, call_id = pending.pop(0)
            message = {
                "role": "tool",
                "tool_call_id": call_id,
                "content": message["content"],
            }
        else:
            for call in message.get("tool_calls", []):
                if not call.get("id"):
                    raise AIError("invalid_history", "Lời gọi Gemini thiếu mã công cụ.")
                function = call["function"]
                pending.append((function["name"], call["id"]))
                if isinstance(function["arguments"], dict):
                    function["arguments"] = json.dumps(function["arguments"], ensure_ascii=False)
        converted.append(message)
    if pending:
        raise AIError("invalid_history", "Lời gọi công cụ chưa có kết quả.")
    return converted


class GeminiKeyPool:
    """Thử các khóa theo thứ tự cấu hình; khóa gặp 429 tạm nghỉ theo model."""

    def __init__(
        self,
        key,
        backup_key="",
        *extra_keys,
        cooldown_seconds: float | None = None,
    ):
        raw_keys = []
        for item in (key, backup_key, *extra_keys):
            if isinstance(item, (list, tuple)):
                raw_keys.extend(k for k in item if k)
            elif item:
                raw_keys.append(item)
        self.keys = tuple(dict.fromkeys(clean_api_key(k) for k in raw_keys))[:8]
        if not self.keys:
            clean_api_key("")
        self.exhausted: set[tuple[str, int]] = set()
        self.invalid = set()
        self.unavailable_models: set[tuple[str, int, str]] = set()
        self.vertex_disabled_slots: set[int] = set()
        self.cooldown_seconds = cooldown_seconds
        self.cooldown_until: dict[tuple[str, int], float] = {}

    @classmethod
    def from_keys(
        cls,
        keys: Sequence[str],
        *,
        cooldown_seconds: float | None = 60.0,
    ) -> "GeminiKeyPool":
        cleaned = [k for k in keys if isinstance(k, str) and k.strip()]
        if not cleaned:
            return cls("", cooldown_seconds=cooldown_seconds)
        first = cleaned[0]
        second = cleaned[1] if len(cleaned) > 1 else ""
        rest = cleaned[2:]
        return cls(first, second, *rest, cooldown_seconds=cooldown_seconds)

    def mark_rate_limited(
        self,
        model: str,
        slot: int,
        retry_after: float | None = None,
    ) -> None:
        self.exhausted.add((model, slot))
        if self.cooldown_seconds is not None or retry_after is not None:
            delay = retry_after if retry_after is not None else (self.cooldown_seconds or 0.0)
            self.cooldown_until[(model, slot)] = time.monotonic() + float(delay)

    def refresh_cooldowns(self) -> None:
        if not self.cooldown_until:
            return
        now = time.monotonic()
        expired = [pair for pair, until in self.cooldown_until.items() if until <= now]
        for pair in expired:
            self.cooldown_until.pop(pair, None)
            self.exhausted.discard(pair)

    def next_slot(self, model=GEMINI_MODEL, *, route="chat", skipped=()):
        for slot in range(len(self.keys)):
            if (
                slot not in self.invalid
                and slot not in skipped
                and (model, slot) not in self.exhausted
                and (model, slot, route) not in self.unavailable_models
            ):
                return slot
        if len(self.invalid) == len(self.keys):
            raise AIError("provider_auth", "Các key Gemini chưa hợp lệ. Mở Kết nối để thay khóa.")
        if all(
            slot in self.invalid or (model, slot, route) in self.unavailable_models
            for slot in range(len(self.keys))
        ):
            raise AIError(
                "provider_model_not_found",
                f"Model {model} chưa khả dụng trên endpoint Gemini (HTTP 404).",
                http_status=404,
            )
        raise AIError(
            "provider_quota", "Các key Gemini đã gặp giới hạn 429. Chờ quota phục hồi rồi thử lại."
        )


class GeminiModel:
    def __init__(
        self,
        client: httpx.AsyncClient,
        key: str,
        log,
        *,
        model=GEMINI_MODEL,
        budget=None,
        key_pool=None,
        auto_fallback=True,
    ):
        key = clean_api_key(key)
        if model not in GEMINI_MODELS:
            raise AIError(
                "unsupported_model", "Chọn model Gemini trong danh sách Free tier đã kiểm."
            )
        self.client, self.log, self.model = client, log, model
        self.budget = budget if budget is not None else CallBudget(max_calls=DEFAULT_MAX_CALLS)
        self._retry_transient = budget is not None
        self.key_pool = key_pool or GeminiKeyPool(key)
        self.auto_fallback = auto_fallback

    def _request_timeout(self, tiers_left: int) -> float:
        return min(60 if tiers_left > 1 else 180, self.budget.remaining() / tiers_left)

    def _can_rotate(self, error: AIError, model: str, slot: int, route: str) -> bool:
        if error.code == "provider_auth":
            self.key_pool.invalid.add(slot)
        elif error.http_status == 404:
            self.key_pool.unavailable_models.add((model, slot, route))
        elif error.http_status == 429:
            self.key_pool.mark_rate_limited(model, slot)
        else:
            return error.http_status in GEMINI_TRANSIENT_STATUSES or error.code in {
                "provider_empty_response",
                "provider_timeout",
                "provider_unavailable",
            }
        return True

    def _log_rotation(
        self,
        purpose: str,
        model: str,
        previous_model: str,
        slot: int,
        previous_slot: int | None,
        reason: AIError | None,
    ) -> None:
        if reason is None:
            return
        if model != previous_model:
            self.log.emit(
                "provider_model_switch",
                purpose=purpose,
                fromModel=previous_model,
                toModel=model,
                httpStatus=reason.http_status,
                reason=reason.code,
            )
        elif previous_slot is not None and slot != previous_slot:
            self.log.emit(
                "provider_key_switch",
                purpose=purpose,
                model=model,
                fromKeySlot=previous_slot + 1,
                toKeySlot=slot + 1,
                httpStatus=reason.http_status,
                reason=reason.code,
            )

    def _has_other_slots(
        self, model: str, route: str, current_slot: int, attempted: set[int]
    ) -> bool:
        return any(
            s != current_slot
            and s not in self.key_pool.invalid
            and s not in attempted
            and (model, s) not in self.key_pool.exhausted
            and (model, s, route) not in self.key_pool.unavailable_models
            for s in range(len(self.key_pool.keys))
        )

    async def __call__(self, purpose, body):
        self.key_pool.refresh_cooldowns()
        route = "document" if "document" in body else "chat"
        candidates = gemini_model_candidates(self.model, auto_fallback=self.auto_fallback)
        previous_model, previous_slot = self.model, None
        last_error: AIError | None = None
        for index, actual_model in enumerate(candidates):
            attempted: set[int] = set()
            while len(attempted) < len(self.key_pool.keys):
                try:
                    slot = self.key_pool.next_slot(actual_model, route=route, skipped=attempted)
                except AIError as error:
                    if error.code == "provider_auth":
                        raise
                    last_error = last_error or error
                    break
                self._log_rotation(
                    purpose, actual_model, previous_model, slot, previous_slot, last_error
                )
                previous_model, previous_slot = actual_model, slot
                has_other_keys = self._has_other_slots(actual_model, route, slot, attempted)
                try:
                    return await self._call_once(
                        purpose,
                        body,
                        slot,
                        actual_model,
                        tiers_left=len(candidates) - index,
                        fail_fast_rate_limit=has_other_keys or index + 1 < len(candidates),
                    )
                except AIError as error:
                    last_error = error
                    if error.code == "provider_rate_wait":
                        attempted.add(slot)
                        continue
                    if error.code == "vertex_api_disabled":
                        self.key_pool.vertex_disabled_slots.add(slot)
                        _VERTEX_DISABLED_KEY_HASHES.add(_vertex_key_hash(self.key_pool.keys[slot]))
                        self.log.emit(
                            "provider_endpoint_switch",
                            purpose=purpose,
                            model=actual_model,
                            keySlot=slot + 1,
                            httpStatus=403,
                            reason=error.code,
                            toEndpoint="generativelanguage",
                        )
                        continue
                    if not self._can_rotate(error, actual_model, slot, route):
                        raise
                    attempted.add(slot)
            if (
                index == len(candidates) - 1
                and len(self.key_pool.keys) == 1
                and attempted == {0}
                and self._retry_transient
                and last_error is not None
                and last_error.http_status in GEMINI_TRANSIENT_STATUSES
            ):
                self.log.emit(
                    "provider_retry",
                    purpose=purpose,
                    model=actual_model,
                    httpStatus=last_error.http_status,
                )
                await asyncio.sleep(min(1, self.budget.remaining()))
                return await self._call_once(purpose, body, 0, actual_model)
        if last_error is not None:
            raise last_error
        raise AIError("provider_unavailable", "Chưa tìm được kết nối Gemini khả dụng.")

    def _build_native_payload(self, body, output_limit: int, actual_model: str) -> dict:
        if body.get("tools"):
            body = structured_tool_request(body)
        system_texts: list[str] = []
        contents: list[dict] = []
        for msg in body.get("messages", []):
            role = str(msg.get("role", "user"))
            text = str(msg.get("content") or "")
            if role == "system":
                if text:
                    system_texts.append(text)
                continue
            vertex_role = "model" if role == "assistant" else "user"
            parts: list[dict] = []
            if text:
                parts.append({"text": text})
            if parts:
                contents.append({"role": vertex_role, "parts": parts})
        if "format" in body and not any(
            "Trả đúng JSON theo schema:" in item for item in system_texts
        ):
            system_texts.append(
                "Trả về đúng một chuỗi JSON hợp lệ khớp hoàn toàn với JSON Schema sau, "
                "không dùng markdown: " + json.dumps(body["format"], ensure_ascii=False)
            )
        if "document" in body:
            doc = body["document"]
            inline_part = {
                "inlineData": {
                    "mimeType": doc["mimeType"],
                    "data": doc["data"],
                }
            }
            last_user = next(
                (item for item in reversed(contents) if item.get("role") == "user"),
                None,
            )
            if last_user is not None:
                last_user["parts"].append(inline_part)
            else:
                contents.append({"role": "user", "parts": [inline_part]})
        if not contents:
            contents.append(
                {
                    "role": "user",
                    "parts": [{"text": "Thực hiện yêu cầu theo chỉ dẫn hệ thống."}],
                }
            )
        raw_options = body.get("options")
        options: dict[str, Any] = raw_options if isinstance(raw_options, dict) else {}
        temperature = options.get("temperature", 0)
        max_out = (
            max(8192, output_limit)
            if "document" in body
            else (max(16384, output_limit) if actual_model == "gemini-4-hydrogen" else output_limit)
        )
        generation_config: dict = {
            "temperature": temperature,
            "maxOutputTokens": max_out,
        }
        if "format" in body:
            generation_config["responseMimeType"] = "application/json"
        payload: dict = {
            "contents": contents,
            "generationConfig": generation_config,
        }
        if system_texts:
            payload["systemInstruction"] = {"parts": [{"text": "\n\n".join(system_texts)}]}
        return payload

    async def _call_once(
        self,
        purpose,
        body,
        slot,
        actual_model,
        *,
        tiers_left=1,
        fail_fast_rate_limit: bool = False,
    ):
        if self.budget.calls >= self.budget.max_calls:
            self.budget.spend()
        active_key = self.key_pool.keys[slot]
        await wait_for_gemini_request(
            actual_model,
            remaining=self.budget.remaining(),
            key=active_key,
            key_slot=slot,
            fail_fast=fail_fast_rate_limit,
        )
        self.budget.spend()
        batch_size = 0
        for tool in body.get("tools", []):
            questions = (
                tool.get("function", {})
                .get("parameters", {})
                .get("properties", {})
                .get("questions", {})
            )
            batch_size = max(batch_size, questions.get("maxItems", 0))
        properties = body.get("format", {}).get("properties", {})
        for field in ("reviews", "slots", "matrix"):
            batch_size = max(batch_size, properties.get(field, {}).get("maxItems", 0))
        if purpose.startswith("scoped_patch"):
            batch_size = max(batch_size, 4)
        # Thinking và nội dung/công cụ dùng chung trần; không cắt phần trả lời để ép nhanh.
        output_limit = min(32768, 8192 + batch_size * 1400) if batch_size else 4096
        is_vertex = use_vertex_express(active_key)

        tools = body.get("tools") or []
        json_tools = bool(tools) and (
            is_vertex or any(_needs_json_prompt(tool["function"]["parameters"]) for tool in tools)
        )
        if is_vertex or "document" in body:
            base = VERTEX_EXPRESS_BASE if is_vertex else GEMINI_NATIVE_MODELS
            endpoint = f"{base}/{actual_model}:generateContent"
            headers = {"x-goog-api-key": active_key}
            # Schema tài liệu nhiều ràng buộc có thể vượt giới hạn Gemini. Python kiểm JSON trả về.
            payload = self._build_native_payload(body, output_limit, actual_model)
        else:
            request_body = structured_tool_request(body) if json_tools else body
            payload = {
                "model": actual_model,
                "stream": False,
                "temperature": 0,
                "max_tokens": output_limit,
                "messages": gemini_messages(request_body["messages"]),
            }
            if actual_model == "gemini-4-hydrogen":
                # Hydrogen tính cả thinking trong trần token; 4096 có thể hết trước lời gọi tool.
                payload.update(max_tokens=max(16384, output_limit), reasoning_effort="low")
            if "tools" in body and not json_tools:
                payload["tools"] = body["tools"]
            if "format" in request_body:
                schema = request_body["format"]
                if (
                    _needs_json_prompt(schema)
                    or purpose.startswith("scoped_patch")
                    or purpose == "question_check"
                ):
                    payload["response_format"] = {"type": "json_object"}
                    if not json_tools:
                        messages = payload["messages"]
                        if not messages or messages[0]["role"] != "system":
                            messages.insert(0, {"role": "system", "content": ""})
                        if "Trả đúng JSON theo schema:" not in messages[0]["content"]:
                            messages[0]["content"] += (
                                "\nTrả JSON đúng schema sau, không dùng markdown: "
                                + json.dumps(schema, ensure_ascii=False)
                            )
                else:
                    payload["response_format"] = {
                        "type": "json_schema",
                        "json_schema": {"name": "review", "strict": True, "schema": schema},
                    }
            endpoint = GEMINI_ENDPOINT
            headers = {"Authorization": "Bearer " + active_key}
        self.log.index += 1
        index, started = self.log.index, time.perf_counter()
        self.log.write(f"call-{index:02}-request.json", _redact_log(payload, self.key_pool.keys))
        self.log.emit(
            "model_start", modelCall=index, purpose=purpose, model=actual_model, keySlot=slot + 1
        )
        try:
            data = bytearray()
            async with _open_shielded_stream(
                self.client,
                "POST",
                endpoint,
                json=payload,
                headers=headers,
                timeout=self._request_timeout(tiers_left),
                follow_redirects=False,
            ) as response:
                async for chunk in response.aiter_bytes():
                    if len(data) + len(chunk) > MAX_RESPONSE_BYTES:
                        raise AIError("result_limit", "Phản hồi Gemini vượt giới hạn.")
                    data.extend(chunk)
                if response.status_code >= 300:
                    # Không giữ headers/body lỗi gốc; bỏ khóa khỏi lời báo trước khi ghi.
                    error = gemini_error_details(data)
                    details = {
                        "httpStatus": response.status_code,
                        "message": str(
                            redact_secrets(str(error.get("message", "")), self.key_pool.keys)
                        )[:600],
                    }
                    self.log.write(
                        f"call-{index:02}-error.json",
                        redact_secrets(details, self.key_pool.keys),
                    )
                    if is_vertex and response.status_code == 403 and is_vertex_api_disabled(error):
                        raise AIError(
                            "vertex_api_disabled",
                            "Dự án của khóa AQ. chưa bật Vertex AI; chuyển sang Gemini API.",
                            http_status=403,
                        )
                    if is_vertex and response.status_code in {401, 403}:
                        raise AIError(
                            "provider_auth",
                            "Khóa Vertex AI Express chưa hợp lệ hoặc bị từ chối.",
                            http_status=response.status_code,
                        )
                    if response.status_code == 404:
                        raise AIError(
                            "provider_model_not_found",
                            f"Model {actual_model} chưa khả dụng trên endpoint Gemini (HTTP 404).",
                            http_status=404,
                        )
                    if is_gemini_auth_error(response.status_code, error):
                        raise AIError(
                            "provider_auth",
                            "Khóa Gemini chưa hợp lệ. Mở Kết nối để thay khóa; bản đề giữ nguyên.",
                            http_status=response.status_code,
                        )
                    if (
                        purpose == "matrix_import"
                        and response.status_code in GEMINI_TRANSIENT_STATUSES
                    ):
                        raise AIError(
                            "provider_unavailable",
                            "Gemini đang quá tải khi đọc ảnh ma trận. "
                            "Thử lại sau hoặc dùng Nhập ma trận JSON.",
                            http_status=response.status_code,
                        )
                    code = (
                        "provider_quota" if response.status_code == 429 else "provider_http_error"
                    )
                    raise AIError(
                        code,
                        f"Gemini trả HTTP {response.status_code}; chưa đổi dịch vụ. "
                        + str(details.get("message", "")),
                        http_status=response.status_code,
                    )
            raw = json.loads(data)
            if not isinstance(raw, dict):
                raise AIError("invalid_response", "Gemini trả dữ liệu sai cấu trúc.")
            response_file = f"call-{index:02}-response.json"
            self.log.write(response_file, _redact_log(raw, self.key_pool.keys))
            if is_vertex:
                candidates_resp = raw.get("candidates", [])
                if not isinstance(candidates_resp, list) or any(
                    not isinstance(c, dict) for c in candidates_resp
                ):
                    raise AIError("invalid_response", "Danh sách phản hồi Gemini không hợp lệ.")
                if not candidates_resp or candidates_resp[0].get("finishReason") not in {
                    "STOP",
                    None,
                    "",
                }:
                    raise AIError(
                        "incomplete_response",
                        "Vertex AI Express chưa hoàn tất phản hồi.",
                    )
                cand_content = candidates_resp[0].get("content")
                parts = cand_content.get("parts") if isinstance(cand_content, dict) else []
                if not isinstance(parts, list):
                    parts = []
                raw_text = "".join(
                    str(p.get("text", ""))
                    for p in parts
                    if isinstance(p, dict) and not p.get("thought") and "text" in p
                )
                content = sanitize_json_latex_escapes(raw_text)
                if not content.strip():
                    raise AIError("provider_empty_response", "Gemini chưa trả nội dung.")
                self.log.emit(
                    "model_end",
                    modelCall=index,
                    purpose=purpose,
                    model=actual_model,
                    provider="vertex-express",
                    ok=True,
                    seconds=round(time.perf_counter() - started, 6),
                    keySlot=slot + 1,
                    metrics=_redact_log(raw.get("usageMetadata", {}), self.key_pool.keys),
                )
                if body.get("tools"):
                    allowed_tools = [
                        t["function"]["name"]
                        for t in body.get("tools", [])
                        if isinstance(t, dict)
                        and isinstance(t.get("function"), dict)
                        and t["function"].get("name")
                    ]
                    message = structured_tool_response(
                        {
                            "content": content,
                            "model": actual_model,
                            "provider": "vertex-express",
                        },
                        allowed_tools=allowed_tools or None,
                        include_call_id=True,
                        raise_code="invalid_response",
                    )
                    self.log.write(
                        response_file, _redact_log({**raw, "message": message}, self.key_pool.keys)
                    )
                    return message
                return {
                    "role": "assistant",
                    "content": content,
                    "model": actual_model,
                    "provider": "vertex-express",
                }
            if "document" in body:
                candidates = raw.get("candidates", [])
                if len(candidates) != 1 or candidates[0].get("finishReason") != "STOP":
                    raise AIError(
                        "incomplete_response",
                        "Gemini chưa đọc xong tài liệu; chưa áp dụng ma trận.",
                    )
                raw = {
                    "choices": [
                        {
                            "finish_reason": "stop",
                            "message": {
                                "role": "assistant",
                                "content": "".join(
                                    p.get("text", "")
                                    for p in candidates[0].get("content", {}).get("parts", [])
                                    if not p.get("thought")
                                ),
                            },
                        }
                    ],
                    "usage": raw.get("usageMetadata", {}),
                }
            choices = raw.get("choices", [])
            if not isinstance(choices, list) or any(not isinstance(c, dict) for c in choices):
                raise AIError("invalid_response", "Danh sách phản hồi Gemini không hợp lệ.")
            if len(choices) != 1 or choices[0].get("finish_reason") not in {"stop", "tool_calls"}:
                raise AIError("incomplete_response", "Gemini chưa hoàn tất phản hồi.")
            source_message = choices[0].get("message")
            if not isinstance(source_message, dict):
                raise AIError("invalid_response", "Gemini chưa trả nội dung trợ lý hợp lệ.")
            message = copy.deepcopy(source_message)
            if message.get("role") != "assistant" or message.get("refusal"):
                raise AIError("invalid_response", "Gemini chưa trả kết quả trợ lý hợp lệ.")
            tool_calls = message.get("tool_calls", [])
            if not isinstance(tool_calls, list):
                raise AIError("invalid_response", "Danh sách công cụ Gemini không hợp lệ.")
            for call in tool_calls:
                if (
                    not isinstance(call, dict)
                    or not isinstance(call.get("id"), str)
                    or not call["id"]
                ):
                    raise AIError("invalid_response", "Gemini thiếu mã lời gọi công cụ.")
                arguments = call["function"]["arguments"]
                if isinstance(arguments, str):
                    arguments = json.loads(arguments)
                if not isinstance(arguments, dict):
                    raise AIError("invalid_response", "Tham số công cụ Gemini không hợp lệ.")
                call["function"]["arguments"] = arguments
            message["content"] = message.get("content") or ""
            if not isinstance(message["content"], str):
                raise AIError("invalid_response", "Gemini trả nội dung sai định dạng.")
            if not message["content"].strip() and not tool_calls:
                raise AIError("provider_empty_response", "Gemini chưa trả nội dung.")
            message.update(model=actual_model, provider="gemini")
            if json_tools:
                message = structured_tool_response(
                    {"content": message["content"], "model": actual_model, "provider": "gemini"},
                    allowed_tools=[tool["function"]["name"] for tool in tools],
                    include_call_id=True,
                    raise_code="invalid_response",
                )
                # Giữ phản hồi HTTP và action đã chuẩn hóa để audit đối chiếu tool call.
                self.log.write(
                    response_file, _redact_log({**raw, "message": message}, self.key_pool.keys)
                )
            self.log.emit(
                "model_end",
                modelCall=index,
                purpose=purpose,
                model=actual_model,
                ok=True,
                seconds=round(time.perf_counter() - started, 6),
                keySlot=slot + 1,
                metrics=_redact_log(raw.get("usage", {}), self.key_pool.keys),
            )
            return message
        except httpx.TimeoutException:
            self.log.emit(
                "model_end",
                modelCall=index,
                purpose=purpose,
                model=actual_model,
                ok=False,
                seconds=round(time.perf_counter() - started, 6),
                keySlot=slot + 1,
            )
            raise AIError(
                "provider_timeout", "Gemini quá thời gian phản hồi; chuyển kênh dự phòng."
            ) from None
        except httpx.HTTPError as exc:
            self.log.emit(
                "model_end",
                modelCall=index,
                purpose=purpose,
                model=actual_model,
                ok=False,
                seconds=round(time.perf_counter() - started, 6),
                keySlot=slot + 1,
            )
            raise AIError(
                "provider_unavailable",
                "Không kết nối được Gemini: " + str(redact_secrets(str(exc), self.key_pool.keys)),
            ) from None
        except (KeyError, IndexError, TypeError, AttributeError, json.JSONDecodeError):
            self.log.emit(
                "model_end",
                modelCall=index,
                purpose=purpose,
                model=actual_model,
                ok=False,
                seconds=round(time.perf_counter() - started, 6),
                keySlot=slot + 1,
            )
            raise AIError("invalid_response", "Gemini trả dữ liệu sai cấu trúc.") from None
        except BaseException:
            self.log.emit(
                "model_end",
                modelCall=index,
                purpose=purpose,
                model=actual_model,
                ok=False,
                seconds=round(time.perf_counter() - started, 6),
                keySlot=slot + 1,
            )
            raise

    async def stream_chat(
        self, messages: Sequence[dict[str, Any]], **kwargs: Any
    ) -> AsyncIterator[dict[str, Any]]:
        """Phát SSE và chỉ đổi khóa trước khi đã trả nội dung ra giao diện."""
        self.key_pool.refresh_cooldowns()
        requested_model = str(kwargs.get("model") or self.model).strip() or self.model
        if requested_model not in GEMINI_MODELS:
            raise AIError("unsupported_model", "Chọn model Gemini trong danh sách cấu hình.")
        candidates = gemini_model_candidates(requested_model, auto_fallback=self.auto_fallback)
        body: dict[str, Any] = {
            "messages": list(messages),
            "options": {"temperature": kwargs.get("temperature", 0.2)},
        }
        output_limit = int(kwargs.get("max_tokens", 4096))
        previous_model, previous_slot = requested_model, None
        last_error: AIError | None = None
        for index, actual_model in enumerate(candidates):
            attempted: set[int] = set()
            while len(attempted) < len(self.key_pool.keys):
                try:
                    slot = self.key_pool.next_slot(actual_model, route="stream", skipped=attempted)
                except AIError as error:
                    if error.code == "provider_auth":
                        raise
                    last_error = last_error or error
                    break
                self._log_rotation(
                    "chat", actual_model, previous_model, slot, previous_slot, last_error
                )
                previous_model, previous_slot = actual_model, slot
                active_key = self.key_pool.keys[slot]
                has_other_keys = self._has_other_slots(actual_model, "stream", slot, attempted)
                try:
                    if self.budget.calls >= self.budget.max_calls:
                        self.budget.spend()
                    await wait_for_gemini_request(
                        actual_model,
                        remaining=self.budget.remaining(),
                        key=active_key,
                        key_slot=slot,
                        fail_fast=has_other_keys or index + 1 < len(candidates),
                    )
                except AIError as error:
                    if error.code != "provider_rate_wait":
                        raise
                    last_error = error
                    attempted.add(slot)
                    continue
                self.budget.spend()
                is_vertex = use_vertex_express(active_key)
                base = VERTEX_EXPRESS_BASE if is_vertex else GEMINI_NATIVE_MODELS
                endpoint = f"{base}/{actual_model}:streamGenerateContent?alt=sse"
                headers = {"Content-Type": "application/json", "x-goog-api-key": active_key}
                payload = self._build_native_payload(body, output_limit, actual_model)
                full_parts: list[str] = []
                usage: dict[str, Any] = {}
                try:
                    async with _open_shielded_stream(
                        self.client,
                        "POST",
                        endpoint,
                        json=payload,
                        headers=headers,
                        timeout=self._request_timeout(len(candidates) - index),
                        follow_redirects=False,
                    ) as response:
                        if response.status_code >= 300:
                            raw_err = await response.aread()
                            error = gemini_error_details(raw_err)
                            status = response.status_code
                            if is_vertex and status == 403 and is_vertex_api_disabled(error):
                                self.key_pool.vertex_disabled_slots.add(slot)
                                _VERTEX_DISABLED_KEY_HASHES.add(_vertex_key_hash(active_key))
                                continue
                            code = (
                                "provider_auth"
                                if is_gemini_auth_error(status, error)
                                else {404: "provider_model_not_found", 429: "provider_quota"}.get(
                                    status, "provider_http_error"
                                )
                            )
                            err_msg = str(
                                redact_secrets(str(error.get("message", "")), self.key_pool.keys)
                            )[:400]
                            raise AIError(
                                code, f"Gemini trả HTTP {status}. {err_msg}", http_status=status
                            )

                        async for line in response.aiter_lines():
                            stripped = line.strip()
                            if not stripped.startswith("data:"):
                                continue
                            data_part = stripped[5:].strip()
                            if not data_part or data_part == "[DONE]":
                                continue
                            try:
                                chunk = json.loads(data_part)
                            except ValueError:
                                continue
                            if not isinstance(chunk, dict):
                                continue
                            if isinstance(chunk.get("usageMetadata"), dict):
                                usage = chunk["usageMetadata"]
                            cands = chunk.get("candidates")
                            if not isinstance(cands, list) or not cands:
                                continue
                            cand0 = cands[0]
                            if not isinstance(cand0, dict):
                                continue
                            content = cand0.get("content")
                            if isinstance(content, dict):
                                parts = content.get("parts")
                                if isinstance(parts, list):
                                    delta_text = "".join(
                                        str(p.get("text", ""))
                                        for p in parts
                                        if isinstance(p, dict)
                                        and not p.get("thought")
                                        and "text" in p
                                    )
                                    if delta_text:
                                        safe_delta = str(
                                            redact_secrets(delta_text, self.key_pool.keys)
                                        )
                                        full_parts.append(safe_delta)
                                        yield {"type": "delta", "text": safe_delta}
                            finish_reason = cand0.get("finishReason")
                            if finish_reason not in {None, "", "STOP", "stop", "tool_calls"}:
                                raise AIError(
                                    "incomplete_response",
                                    "Gemini chưa hoàn tất phản hồi.",
                                )
                        if not any(part.strip() for part in full_parts):
                            raise AIError("provider_empty_response", "Gemini chưa trả nội dung.")
                        yield {
                            "type": "done",
                            "text": "".join(full_parts),
                            "provider": "vertex-express" if is_vertex else "gemini",
                            "model": actual_model,
                            "usage": _redact_log(usage, self.key_pool.keys),
                        }
                        return
                except httpx.TimeoutException:
                    last_error = AIError(
                        "provider_timeout", "Gemini stream quá thời gian phản hồi."
                    )
                except httpx.HTTPError as error:
                    detail = str(redact_secrets(str(error), self.key_pool.keys))
                    last_error = AIError("provider_unavailable", "Lỗi kết nối Gemini: " + detail)
                except AIError as error:
                    last_error = error
                if full_parts or not self._can_rotate(last_error, actual_model, slot, "stream"):
                    raise last_error
                attempted.add(slot)

        if last_error is not None:
            raise last_error
        raise AIError("provider_unavailable", "Chưa tìm được kết nối Gemini khả dụng.")
