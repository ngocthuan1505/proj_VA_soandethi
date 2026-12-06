"""Chạy PoC không cần UI, lưu JSONL và phản hồi nguyên gốc để kiểm lại."""

import argparse
import asyncio
import hashlib
import io
import json
import platform
import sys
import time
from collections.abc import AsyncIterator, Sequence
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from uuid import uuid4

import anyio
import httpx
from pydantic import ValidationError

from mach_backend.ai_contract import AIError
from mach_backend.ai_questions import GenerateJob
from mach_backend.ai_router import structured_tool_request, structured_tool_response
from mach_backend.ai_safety import _open_shielded_stream
from mach_backend.ai_service import MAX_RESPONSE_BYTES, OllamaProvider
from mach_backend.errors import sanitize_teacher_error_message
from mach_backend.matrix_agent import run_matrix_agent, sha256_json

API = "http://127.0.0.1:11434"
_FAST_LOOPBACK_PURPOSES = frozenset(
    {
        "chat",
        "generate",
        "studio_artifact",
        "agent",
        "auto_create",
        "exam_planning",
        "matrix_import",
        "question_check",
        "explanation_check",
        "blind_content_check",
        "repair_stem",
        "patch",
        "scoped_patch",
        "vision_ocr",
    }
)


def _is_loopback(base_url: str) -> bool:
    try:
        return httpx.URL(base_url).host in {"localhost", "127.0.0.1", "::1"}
    except (httpx.InvalidURL, ValueError):
        return False


def _is_fast_loopback_purpose(purpose: str) -> bool:
    clean = str(purpose or "").strip()
    return clean in _FAST_LOOPBACK_PURPOSES or clean.startswith(
        ("batch", "generate", "matrix", "M0", "M1")
    )


def _ollama_timeout(
    base_url: str,
    budget,
    *,
    chat: bool,
    fast_loopback: bool | None = None,
) -> httpx.Timeout:
    remaining = budget.remaining() if budget else 300
    connect = min(remaining, 5) if budget else remaining
    use_fast = chat if fast_loopback is None else bool(fast_loopback)
    if use_fast and _is_loopback(base_url):
        connect = min(connect, 0.8)
    return httpx.Timeout(remaining, connect=connect)


def _ollama_error(exc: httpx.HTTPError, base_url: str, *, chat: bool) -> AIError:
    _ = chat
    if isinstance(exc, (httpx.ConnectError, httpx.ConnectTimeout)) and _is_loopback(base_url):
        return AIError(
            "provider_unavailable",
            "Chưa kết nối được Ollama trên máy này. Hãy mở Ollama "
            "hoặc vào Công cụ → Kết nối AI để chọn dịch vụ khác.",
        )
    if isinstance(exc, httpx.TimeoutException):
        return AIError("provider_timeout", "Ollama quá thời gian xử lý; chuyển kênh dự phòng.")
    return AIError(
        "provider_unavailable",
        sanitize_teacher_error_message("provider_unavailable", f"Không kết nối được Ollama: {exc}"),
    )


class RunLog:
    def __init__(self, directory: Path, *, on_event=None):
        directory.mkdir(parents=True, exist_ok=False)
        self.directory = directory
        self.at = time.perf_counter()
        self.index = 0
        self.calls = []
        self.on_event = on_event

    def emit(self, event, **fields):
        if event == "model_end":
            self.calls.append(dict(fields))
        value = {
            "event": event,
            "utc": datetime.now(UTC).isoformat(),
            "elapsedSeconds": round(time.perf_counter() - self.at, 6),
            **fields,
        }
        with (self.directory / "events.jsonl").open("a", encoding="utf-8") as file:
            file.write(json.dumps(value, ensure_ascii=False) + "\n")
        if self.on_event:
            self.on_event(value)
        # Terminal Windows có thể dùng cp1252; lỗi hiển thị không được làm hỏng tác vụ.
        print(json.dumps(value, ensure_ascii=True), flush=True)

    def write(self, name, value):
        (self.directory / name).write_text(
            json.dumps(value, ensure_ascii=False, indent=2), encoding="utf-8"
        )


def _parse_ollama_stream_line(
    line_bytes: bytes,
) -> tuple[str | None, bool, dict[str, Any]]:
    raw_line = line_bytes.decode("utf-8", errors="replace").strip()
    if not raw_line:
        return None, False, {}
    try:
        chunk = json.loads(raw_line)
    except ValueError:
        return None, False, {}
    if not isinstance(chunk, dict):
        return None, False, {}
    if chunk.get("error"):
        raise AIError(
            "provider_unavailable",
            sanitize_teacher_error_message(
                "provider_unavailable", f"Ollama báo lỗi: {chunk['error']}"
            ),
        )
    if chunk.get("done_reason") not in (None, "", "stop", "tool_calls"):
        raise AIError("incomplete_response", "Ollama stream chưa hoàn tất đầu ra.")
    delta: str | None = None
    msg = chunk.get("message")
    if isinstance(msg, dict):
        piece = str(msg.get("content") or "")
        if piece:
            delta = piece
    if chunk.get("done") is True:
        usage = {
            k: chunk.get(k)
            for k in (
                "total_duration",
                "load_duration",
                "prompt_eval_count",
                "eval_count",
            )
            if chunk.get(k) is not None
        }
        return delta, True, usage
    return delta, False, {}


async def _iter_ndjson_lines(response: httpx.Response) -> AsyncIterator[bytes]:
    total_bytes = 0
    buf = bytearray()
    async for raw_bytes in response.aiter_bytes():
        total_bytes += len(raw_bytes)
        if total_bytes > MAX_RESPONSE_BYTES:
            raise AIError("result_limit", "Phản hồi Ollama stream vượt giới hạn.")
        buf.extend(raw_bytes)
        while (nl := buf.find(b"\n")) >= 0:
            yield bytes(buf[:nl])
            del buf[: nl + 1]
    if buf:
        yield bytes(buf)


class LocalModel:
    def __init__(
        self,
        client: httpx.AsyncClient | None,
        model: str,
        log: RunLog | None = None,
        *,
        protocol="native",
        budget=None,
        base_url: str = API,
    ):
        OllamaProvider(model)
        self.client, self.model, self.log = client, model, log
        self.protocol = protocol
        self.budget = budget
        self.base_url = (base_url or API).rstrip("/")

    async def __call__(self, purpose, body):
        if self.budget:
            self.budget.spend()
        original_body = body
        use_structured_tools = self.protocol == "structured" and (
            purpose == "agent" or "tools" in original_body
        )
        if use_structured_tools:
            body = structured_tool_request(original_body)
        if self.log is not None:
            self.log.index += 1
            index = self.log.index
        else:
            index = 1
        schema_props = (
            body.get("format", {}).get("properties", {})
            if isinstance(body.get("format"), dict)
            else {}
        )
        is_batch_call = (
            use_structured_tools
            or any(k in schema_props for k in ("questions", "slots"))
            or str(purpose).startswith(("batch", "generate", "matrix", "M03", "M04", "M05"))
        )
        default_predict = 4096 if is_batch_call else 2400
        payload = {
            "model": self.model,
            "stream": False,
            "keep_alive": "5m",
            **body,
            "options": {
                "temperature": 0,
                "num_ctx": 8192,
                "num_predict": default_predict,
                **body.get("options", {}),
            },
        }
        if self.protocol == "structured" and self.model.partition(":")[0] == "qwen3":
            # Qwen3 can spend the entire output limit on thinking before emitting any JSON.
            payload.setdefault("think", False)
        if self.log is not None:
            self.log.write(f"call-{index:02}-request.json", payload)
            self.log.emit("model_start", modelCall=index, purpose=purpose, model=self.model)
        at = time.perf_counter()
        data = bytearray()
        try:
            assert self.client is not None
            timeout = _ollama_timeout(
                self.base_url,
                self.budget,
                chat=purpose == "chat",
                fast_loopback=_is_fast_loopback_purpose(str(purpose or "")),
            )
            async with self.client.stream(
                "POST", self.base_url + "/api/chat", json=payload, timeout=timeout
            ) as response:
                if response.status_code == 429:
                    raise AIError(
                        "provider_quota",
                        "Ollama đang quá tải hoặc gặp giới hạn 429.",
                        http_status=429,
                    )
                if response.status_code >= 500:
                    raise AIError(
                        "provider_unavailable",
                        f"Ollama tạm gián đoạn (HTTP {response.status_code}).",
                        http_status=response.status_code,
                    )
                if response.status_code >= 400:
                    raise AIError(
                        "provider_http_error",
                        f"Ollama trả HTTP {response.status_code}.",
                        http_status=response.status_code,
                    )
                async for chunk in response.aiter_bytes():
                    if len(data) + len(chunk) > MAX_RESPONSE_BYTES:
                        raise AIError("result_limit", "Phản hồi model vượt giới hạn.")
                    data.extend(chunk)
            try:
                raw = json.loads(data)
            except (ValueError, TypeError):
                raise AIError(
                    "invalid_response", "Ollama trả dữ liệu không phải JSON hợp lệ."
                ) from None
            if not isinstance(raw, dict):
                raise AIError("invalid_response", "Ollama trả dữ liệu sai cấu trúc.")
            if self.log is not None:
                self.log.write(f"call-{index:02}-response.json", raw)
            if raw.get("done") is not True or raw.get("done_reason") == "length":
                raise AIError("incomplete_response", "Model chưa hoàn tất đầu ra.")
            message = raw.get("message")
            if not isinstance(message, dict) or message.get("role") != "assistant":
                raise AIError("invalid_response", "Phản hồi thiếu message của assistant.")
            tool_calls = message.get("tool_calls")
            has_tool_calls = isinstance(tool_calls, list) and len(tool_calls) > 0
            if not has_tool_calls and str(message.get("content") or "").strip() == "":
                raise AIError("provider_empty_response", "Ollama chưa trả nội dung.")
            metrics = {
                key: raw.get(key)
                for key in (
                    "total_duration",
                    "load_duration",
                    "prompt_eval_count",
                    "prompt_eval_duration",
                    "eval_count",
                    "eval_duration",
                )
            }
            if self.log is not None:
                self.log.emit(
                    "model_end",
                    modelCall=index,
                    purpose=purpose,
                    ok=True,
                    seconds=round(time.perf_counter() - at, 6),
                    metrics=metrics,
                )
            if use_structured_tools:
                allowed_tools = [
                    t["function"]["name"]
                    for t in original_body.get("tools", [])
                    if isinstance(t, dict)
                    and isinstance(t.get("function"), dict)
                    and t["function"].get("name")
                ]
                return structured_tool_response(
                    message,
                    allowed_tools=allowed_tools or None,
                )
            return message
        except httpx.HTTPError as exc:
            if self.log is not None:
                self.log.emit(
                    "model_end",
                    modelCall=index,
                    purpose=purpose,
                    ok=False,
                    seconds=round(time.perf_counter() - at, 6),
                )
            raise _ollama_error(exc, self.base_url, chat=purpose == "chat") from None
        except BaseException:
            if self.log is not None:
                self.log.emit(
                    "model_end",
                    modelCall=index,
                    purpose=purpose,
                    ok=False,
                    seconds=round(time.perf_counter() - at, 6),
                )
            raise

    async def stream_chat(
        self, messages: Sequence[dict[str, Any]], **kwargs: Any
    ) -> AsyncIterator[dict[str, Any]]:
        """Phát luồng từng token văn bản từ Ollama /api/chat (NDJSON)."""
        if self.budget:
            self.budget.spend()
        target_model = str(kwargs.get("model") or self.model).strip() or self.model
        OllamaProvider(target_model)
        eff_base = str(kwargs.get("base_url") or self.base_url).rstrip("/")
        options = {
            "temperature": kwargs.get("temperature", 0.2),
            "num_ctx": int(kwargs.get("num_ctx", 8192)),
            "num_predict": int(kwargs.get("num_predict", 4096)),
        }
        payload: dict[str, Any] = {
            "model": target_model,
            "stream": True,
            "keep_alive": "5m",
            "messages": list(messages),
            "options": options,
        }
        if "think" in kwargs:
            payload["think"] = kwargs["think"]
        elif target_model.partition(":")[0] == "qwen3":
            payload["think"] = False

        full_parts: list[str] = []
        usage: dict[str, Any] = {}
        saw_done = False
        client = self.client or httpx.AsyncClient(trust_env=False, follow_redirects=False)
        owns_client = self.client is None
        timeout = _ollama_timeout(eff_base, self.budget, chat=True, fast_loopback=True)
        try:
            async with _open_shielded_stream(
                client, "POST", eff_base + "/api/chat", json=payload, timeout=timeout
            ) as response:
                if response.status_code == 429:
                    raise AIError("provider_quota", "Ollama gặp giới hạn 429.", http_status=429)
                if response.status_code >= 500:
                    raise AIError(
                        "provider_unavailable",
                        f"Ollama tạm gián đoạn (HTTP {response.status_code}).",
                        http_status=response.status_code,
                    )
                if response.status_code >= 400:
                    raise AIError(
                        "provider_http_error",
                        f"Ollama trả HTTP {response.status_code}.",
                        http_status=response.status_code,
                    )
                async for line_bytes in _iter_ndjson_lines(response):
                    delta, is_done, chunk_usage = _parse_ollama_stream_line(line_bytes)
                    if delta:
                        full_parts.append(delta)
                        yield {"type": "delta", "text": delta}
                    if is_done:
                        saw_done = True
                        usage = chunk_usage
                        break
            if not saw_done:
                raise AIError("incomplete_response", "Ollama stream chưa hoàn tất phản hồi.")
            if not "".join(full_parts).strip():
                raise AIError("provider_empty_response", "Ollama chưa trả nội dung.")
        except httpx.HTTPError as exc:
            raise _ollama_error(exc, eff_base, chat=True) from None
        finally:
            if owns_client:
                with anyio.CancelScope(shield=True):
                    await client.aclose()

        yield {
            "type": "done",
            "text": "".join(full_parts),
            "provider": "ollama",
            "model": target_model,
            "usage": usage,
        }

    async def vision_ocr(
        self,
        images_b64: list[str],
        prompt: str,
        model: str | None = None,
        base_url: str | None = None,
    ) -> dict[str, Any]:
        """Đọc OCR ảnh đề/tài liệu bằng mô hình Vision qua Ollama /api/chat (messages[].images)."""
        cleaned_images = [str(img).strip() for img in images_b64 if str(img).strip()]
        if not cleaned_images:
            raise AIError("invalid_request", "Thiếu dữ liệu ảnh base64 để OCR.")
        if self.budget:
            self.budget.spend()
        target_model = str(model or self.model).strip() or self.model
        OllamaProvider(target_model)
        eff_base = str(base_url or self.base_url).rstrip("/")
        payload = {
            "model": target_model,
            "stream": False,
            "keep_alive": "5m",
            "messages": [
                {
                    "role": "user",
                    "content": str(
                        prompt
                        or (
                            "Trích xuất chính xác toàn bộ nội dung văn bản, công thức LaTeX "
                            "và bảng biểu từ ảnh."
                        )
                    ),
                    "images": cleaned_images,
                }
            ],
            "options": {"temperature": 0, "num_ctx": 8192, "num_predict": 4096},
        }
        client = self.client or httpx.AsyncClient(trust_env=False, follow_redirects=False)
        owns_client = self.client is None
        timeout = _ollama_timeout(eff_base, self.budget, chat=False, fast_loopback=True)
        data = bytearray()
        try:
            async with client.stream(
                "POST", eff_base + "/api/chat", json=payload, timeout=timeout
            ) as response:
                if response.status_code == 429:
                    raise AIError(
                        "provider_quota", "Ollama Vision gặp giới hạn 429.", http_status=429
                    )
                if response.status_code >= 500:
                    raise AIError(
                        "provider_unavailable",
                        f"Ollama Vision tạm gián đoạn (HTTP {response.status_code}).",
                        http_status=response.status_code,
                    )
                if response.status_code >= 400:
                    raise AIError(
                        "provider_http_error",
                        f"Ollama Vision trả HTTP {response.status_code}.",
                        http_status=response.status_code,
                    )
                async for chunk in response.aiter_bytes():
                    if len(data) + len(chunk) > MAX_RESPONSE_BYTES:
                        raise AIError("result_limit", "Phản hồi Ollama Vision vượt giới hạn.")
                    data.extend(chunk)
            try:
                raw = json.loads(data)
            except (ValueError, TypeError):
                raise AIError(
                    "invalid_response", "Ollama Vision trả dữ liệu không phải JSON hợp lệ."
                ) from None
            if not isinstance(raw, dict):
                raise AIError("invalid_response", "Phản hồi Ollama Vision sai cấu trúc.")
            if raw.get("done") is not True or raw.get("done_reason") == "length":
                raise AIError("incomplete_response", "Ollama Vision chưa hoàn tất phản hồi.")
            msg = raw.get("message")
            if not isinstance(msg, dict) or msg.get("role") != "assistant":
                raise AIError("invalid_response", "Phản hồi Ollama Vision không hợp lệ.")
            text = str(msg.get("content") or "")
            if not text.strip():
                raise AIError("provider_empty_response", "Ollama Vision chưa trả nội dung.")
            return {
                "role": "assistant",
                "content": text,
                "text": text,
                "provider": "ollama",
                "model": target_model,
                "usage": {
                    k: raw.get(k)
                    for k in ("total_duration", "prompt_eval_count", "eval_count")
                    if raw.get(k) is not None
                },
            }
        except httpx.TimeoutException:
            raise AIError("provider_timeout", "Ollama Vision quá thời gian xử lý.") from None
        except httpx.HTTPError as exc:
            raise AIError(
                "provider_unavailable",
                sanitize_teacher_error_message(
                    "provider_unavailable", f"Không kết nối được Ollama Vision: {exc}"
                ),
            ) from None
        finally:
            if owns_client:
                with anyio.CancelScope(shield=True):
                    await client.aclose()


async def run(args):
    log = RunLog(args.output)
    trial_id = str(uuid4())
    result = {"status": "not_started", "saved": False}
    try:
        raw = json.loads(args.input.read_text(encoding="utf-8-sig"))
        job = GenerateJob.model_validate_json(json.dumps(raw, ensure_ascii=False))
        log.write("input.json", raw)
        source_hashes = {}
        for path in sorted(Path(__file__).parent.glob("*.py")):
            name, content = path.name, path.read_bytes()
            source_hashes[name] = hashlib.sha256(content).hexdigest()
            snapshot = log.directory / "source-snapshot"
            snapshot.mkdir(exist_ok=True)
            (snapshot / name).write_bytes(content)
        async with httpx.AsyncClient(
            trust_env=False, follow_redirects=False, timeout=180
        ) as client:
            version = (await client.get(API + "/api/version")).json()
            tags = (await client.get(API + "/api/tags")).json()
            selected = [m for m in tags.get("models", []) if m.get("name") == args.model]
            if len(selected) != 1 or selected[0].get("remote_host"):
                raise AIError("model_not_local", "Chọn đúng model đã tải trên laptop.")
            show = (await client.post(API + "/api/show", json={"model": args.model})).json()
            capabilities = show.get("capabilities", [])
            log.emit(
                "run_start",
                trialId=trial_id,
                model=args.model,
                inputSha256=sha256_json(raw),
                maxGenerationAttempts=args.max_attempts,
                timeoutSeconds=args.timeout,
                mode="real_local_model",
                toolProtocol=args.protocol,
            )
            log.write(
                "environment.json",
                {
                    "trialId": trial_id,
                    "python": sys.version,
                    "platform": platform.platform(),
                    "ollamaVersion": version,
                    "model": selected[0],
                    "capabilities": capabilities,
                    "sourceCodeSha256": source_hashes,
                    "inputSha256": sha256_json(raw),
                    "semanticCheck": "model_assisted_not_ground_truth",
                    "toolProtocol": args.protocol,
                },
            )
            if args.protocol == "native" and "tools" not in capabilities:
                raise AIError("tools_unsupported", "Model không công bố hỗ trợ tool calling.")
            model = LocalModel(client, args.model, log, protocol=args.protocol)
            async with asyncio.timeout(args.timeout):
                result = await run_matrix_agent(
                    job, model, log.emit, max_attempts=args.max_attempts
                )
            active = (await client.get(API + "/api/ps")).json()
            log.write("runtime-final.json", active)
    except TimeoutError:
        result = {"status": "timeout", "saved": False}
    except asyncio.CancelledError:
        result = {"status": "cancelled", "saved": False}
    except (AIError, ValidationError, httpx.HTTPError, OSError, ValueError, KeyError) as error:
        result = {
            "status": "failed",
            "saved": False,
            "errorCode": error.code if isinstance(error, AIError) else type(error).__name__,
        }
    result = {
        "trialId": trial_id,
        **result,
        "saved": False,
        "modelCalls": log.index,
        "elapsedSeconds": round(time.perf_counter() - log.at, 6),
        "qualityClaim": "Chưa thay đánh giá sư phạm độc lập.",
    }
    log.write("result.json", result)
    log.emit("run_end", **result)
    return 0 if result["status"] == "ready_for_teacher_review" else 2


def main():
    if isinstance(sys.stdout, io.TextIOWrapper):
        sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(
        description="PoC sinh bộ câu, gọi công cụ kiểm và ghi log thật."
    )
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--model", required=True)
    parser.add_argument("--protocol", choices=("native", "structured"), default="structured")
    parser.add_argument("--max-attempts", type=int, choices=(1, 2, 3), default=2)
    parser.add_argument("--timeout", type=int, default=900)
    args = parser.parse_args()
    if not 1 <= args.timeout <= 1800:
        parser.error("Giới hạn thời gian từ 1 đến 1800 giây.")
    try:
        code = asyncio.run(run(args))
    except FileExistsError:
        parser.error("Thư mục đầu ra đã tồn tại; chọn thư mục mới để giữ log cũ.")
    raise SystemExit(code)


if __name__ == "__main__":
    main()
