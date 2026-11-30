"""Gọi Gemini qua REST tương thích; giữ cùng vòng công cụ và bộ kiểm Python."""

import asyncio
import copy
import hashlib
import json
import time
from collections.abc import AsyncIterator, Sequence
from typing import Any

import httpx

from mach_backend.ai_contract import AIError
from mach_backend.ai_router import structured_tool_request, structured_tool_response
from mach_backend.ai_safety import (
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
    return extract_api_key_token(key).startswith("AQ.")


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
    """Luân phiên tối đa 8 khóa đã được chấp thuận; bỏ key gặp 429 và hồi phục sau cooldown."""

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
        self.index, self.exhausted = 0, set()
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
        for _ in self.keys:
            slot = self.index
            self.index = (self.index + 1) % len(self.keys)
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

    def _reserve_calls_for_lower_tiers(self, tiers_left: int) -> bool:
        return tiers_left > 1 and self.budget.max_calls - self.budget.calls < tiers_left

    def _request_timeout(self, tiers_left: int) -> float:
        return min(60 if tiers_left > 1 else 180, self.budget.remaining() / tiers_left)

    async def __call__(self, purpose, body):
        self.key_pool.refresh_cooldowns()
        route = "document" if "document" in body else "chat"
        candidates = gemini_model_candidates(self.model, auto_fallback=self.auto_fallback)
        previous_model = self.model
        last_switch_status = 429
        last_switch_reason = "quota"
        last_not_found: AIError | None = None
        for index, actual_model in enumerate(candidates):
            tiers_left = len(candidates) - index
            try:
                slot = self.key_pool.next_slot(actual_model, route=route)
            except AIError as error:
                if error.http_status == 404 and self.auto_fallback:
                    last_not_found = error
                    last_switch_status, last_switch_reason = 404, "not_found"
                elif error.code != "provider_quota":
                    raise
                continue
            if actual_model != previous_model:
                self.log.emit(
                    "provider_model_switch",
                    purpose=purpose,
                    fromModel=previous_model,
                    toModel=actual_model,
                    httpStatus=last_switch_status,
                    reason=last_switch_reason,
                )
            previous_model = actual_model
            retried = False
            transient_slots: set[int] = set()
            while True:
                try:
                    return await self._call_once(
                        purpose, body, slot, actual_model, tiers_left=tiers_left
                    )
                except AIError as error:
                    if error.http_status in {404, 429} or error.code == "provider_auth":
                        if error.code == "provider_auth":
                            self.key_pool.invalid.add(slot)
                        elif error.http_status == 404:
                            self.key_pool.unavailable_models.add((actual_model, slot, route))
                            if not self.auto_fallback:
                                raise
                            last_not_found = error
                        else:
                            self.key_pool.mark_rate_limited(actual_model, slot)
                        if error.http_status in {404, 429} and self._reserve_calls_for_lower_tiers(
                            tiers_left
                        ):
                            last_switch_status = error.http_status
                            last_switch_reason = (
                                "quota" if error.http_status == 429 else "not_found"
                            )
                            break
                        try:
                            previous, slot = (
                                slot,
                                self.key_pool.next_slot(
                                    actual_model, route=route, skipped=transient_slots
                                ),
                            )
                        except AIError as exhausted:
                            if exhausted.code == "provider_auth" and error.code == "provider_auth":
                                raise error from None
                            if exhausted.code not in {"provider_quota", "provider_model_not_found"}:
                                raise
                            last_switch_status, last_switch_reason = (
                                (404, "not_found")
                                if exhausted.http_status == 404
                                else (429, "quota")
                            )
                            break
                        self.log.emit(
                            "provider_key_switch",
                            purpose=purpose,
                            model=actual_model,
                            fromKeySlot=previous + 1,
                            toKeySlot=slot + 1,
                            httpStatus=error.http_status,
                            reason=error.code,
                        )
                    elif error.code == "vertex_api_disabled":
                        self.key_pool.vertex_disabled_slots.add(slot)
                        _VERTEX_DISABLED_KEY_HASHES.add(_vertex_key_hash(self.key_pool.keys[slot]))
                        self.log.emit(
                            "provider_endpoint_switch",
                            purpose=purpose,
                            model=actual_model,
                            keySlot=slot + 1,
                            httpStatus=403,
                            reason="vertex_api_disabled",
                            toEndpoint="generativelanguage",
                        )
                        continue
                    elif tiers_left > 1 and (
                        error.http_status in GEMINI_TRANSIENT_STATUSES
                        or error.code in {"provider_timeout", "provider_unavailable"}
                    ):
                        last_switch_status, last_switch_reason = error.http_status, error.code
                        break
                    elif (
                        route == "document"
                        and len(transient_slots) < 2
                        and (
                            error.http_status in GEMINI_TRANSIENT_STATUSES
                            or error.code in {"provider_timeout", "provider_unavailable"}
                        )
                    ):
                        transient_slots.add(slot)
                        try:
                            next_slot = self.key_pool.next_slot(
                                actual_model, route=route, skipped=transient_slots
                            )
                        except AIError:
                            raise error from None
                        self.log.emit(
                            "provider_key_switch",
                            purpose=purpose,
                            model=actual_model,
                            fromKeySlot=slot + 1,
                            toKeySlot=next_slot + 1,
                            httpStatus=error.http_status,
                            reason=error.code,
                        )
                        slot = next_slot
                    elif (
                        not retried
                        and self._retry_transient
                        and error.http_status in GEMINI_TRANSIENT_STATUSES
                    ):
                        retried = True
                        self.log.emit(
                            "provider_retry",
                            purpose=purpose,
                            model=actual_model,
                            httpStatus=error.http_status,
                        )
                        await asyncio.sleep(min(1, self.budget.remaining()))
                    else:
                        raise
        if last_not_found is not None and not self.key_pool.exhausted:
            raise last_not_found
        raise AIError(
            "provider_quota",
            "Các key/model Gemini được phép đã hết quota trong lượt này. "
            "Chờ quota phục hồi; đề cũ được giữ nguyên.",
        )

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

    async def _call_once(self, purpose, body, slot, actual_model, *, tiers_left=1):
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
        active_key = self.key_pool.keys[slot]
        is_vertex = (
            is_vertex_express_key(active_key)
            and slot not in self.key_pool.vertex_disabled_slots
            and _vertex_key_hash(active_key) not in _VERTEX_DISABLED_KEY_HASHES
        )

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
            async with self.client.stream(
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
            response_file = f"call-{index:02}-response.json"
            self.log.write(response_file, _redact_log(raw, self.key_pool.keys))
            if is_vertex:
                candidates_resp = raw.get("candidates", [])
                if not candidates_resp or candidates_resp[0].get("finishReason") not in {
                    "STOP",
                    None,
                    "",
                }:
                    raise AIError(
                        "incomplete_response",
                        "Vertex AI Express chưa hoàn tất phản hồi.",
                    )
                raw_text = "".join(
                    str(p.get("text", ""))
                    for p in candidates_resp[0].get("content", {}).get("parts", [])
                    if isinstance(p, dict) and not p.get("thought") and "text" in p
                )
                content = sanitize_json_latex_escapes(raw_text)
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
        """Phát luồng văn bản Gemini / Vertex Express qua SSE (:streamGenerateContent?alt=sse)."""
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

        self.key_pool.refresh_cooldowns()
        last_not_found = None
        for index, actual_model in enumerate(candidates):
            tiers_left = len(candidates) - index
            try:
                slot = self.key_pool.next_slot(actual_model, route="stream")
            except AIError as error:
                if error.http_status == 404 and self.auto_fallback:
                    last_not_found = error
                elif error.code != "provider_quota":
                    raise
                continue
            while True:
                self.budget.spend()
                active_key = self.key_pool.keys[slot]
                is_vertex = (
                    is_vertex_express_key(active_key)
                    and slot not in self.key_pool.vertex_disabled_slots
                    and _vertex_key_hash(active_key) not in _VERTEX_DISABLED_KEY_HASHES
                )
                base = VERTEX_EXPRESS_BASE if is_vertex else GEMINI_NATIVE_MODELS
                endpoint = f"{base}/{actual_model}:streamGenerateContent?alt=sse"
                headers = {"Content-Type": "application/json", "x-goog-api-key": active_key}
                payload = self._build_native_payload(body, output_limit, actual_model)
                full_parts: list[str] = []
                usage: dict[str, Any] = {}
                try:
                    async with self.client.stream(
                        "POST",
                        endpoint,
                        json=payload,
                        headers=headers,
                        timeout=self._request_timeout(tiers_left),
                        follow_redirects=False,
                    ) as response:
                        if response.status_code >= 300:
                            raw_err = await response.aread()
                            error = gemini_error_details(raw_err)
                            err_msg = str(error.get("message", ""))
                            if (
                                is_vertex
                                and response.status_code == 403
                                and is_vertex_api_disabled(error)
                            ):
                                self.key_pool.vertex_disabled_slots.add(slot)
                                _VERTEX_DISABLED_KEY_HASHES.add(_vertex_key_hash(active_key))
                                continue
                            if response.status_code in {404, 429} or is_gemini_auth_error(
                                response.status_code, error
                            ):
                                if response.status_code == 404:
                                    self.key_pool.unavailable_models.add(
                                        (actual_model, slot, "stream")
                                    )
                                    last_not_found = AIError(
                                        "provider_model_not_found",
                                        f"Model {actual_model} chưa khả dụng (HTTP 404).",
                                        http_status=404,
                                    )
                                    if not self.auto_fallback:
                                        raise last_not_found
                                elif response.status_code == 429:
                                    self.key_pool.mark_rate_limited(actual_model, slot)
                                else:
                                    self.key_pool.invalid.add(slot)
                                if response.status_code in {
                                    404,
                                    429,
                                } and self._reserve_calls_for_lower_tiers(tiers_left):
                                    break
                                try:
                                    slot = self.key_pool.next_slot(actual_model, route="stream")
                                    continue
                                except AIError as exhausted:
                                    if exhausted.code not in {
                                        "provider_quota",
                                        "provider_model_not_found",
                                    }:
                                        raise
                                    break
                            if tiers_left > 1 and response.status_code in GEMINI_TRANSIENT_STATUSES:
                                break
                            raise AIError(
                                "provider_http_error",
                                f"Gemini stream trả HTTP {response.status_code}: "
                                + str(redact_secrets(err_msg, self.key_pool.keys))[:400],
                                http_status=response.status_code,
                            )

                        async for line in response.aiter_lines():
                            stripped = line.strip()
                            if not stripped or not stripped.startswith("data:"):
                                continue
                            data_part = stripped[5:].strip()
                            if not data_part or data_part == "[DONE]":
                                continue
                            try:
                                chunk = json.loads(data_part)
                            except ValueError:
                                continue
                            if isinstance(chunk.get("usageMetadata"), dict):
                                usage = chunk["usageMetadata"]
                            cands = chunk.get("candidates", [])
                            if not cands:
                                continue
                            parts = cands[0].get("content", {}).get("parts", [])
                            delta_text = "".join(
                                str(p.get("text", ""))
                                for p in parts
                                if isinstance(p, dict) and not p.get("thought") and "text" in p
                            )
                            if delta_text:
                                safe_delta = str(redact_secrets(delta_text, self.key_pool.keys))
                                full_parts.append(safe_delta)
                                yield {"type": "delta", "text": safe_delta}
                        yield {
                            "type": "done",
                            "text": "".join(full_parts),
                            "provider": "vertex-express" if is_vertex else "gemini",
                            "model": actual_model,
                            "usage": _redact_log(usage, self.key_pool.keys),
                        }
                        return
                except httpx.TimeoutException:
                    if tiers_left > 1 and not full_parts:
                        break
                    raise AIError(
                        "provider_timeout", "Gemini stream quá thời gian phản hồi."
                    ) from None
                except httpx.HTTPError as exc:
                    if tiers_left > 1 and not full_parts:
                        break
                    raise AIError(
                        "provider_unavailable",
                        "Lỗi kết nối stream Gemini: "
                        + str(redact_secrets(str(exc), self.key_pool.keys)),
                    ) from None

        if last_not_found is not None and not self.key_pool.exhausted:
            raise last_not_found
        raise AIError("provider_quota", "Các key/model Gemini đã hết quota cho luồng stream.")
