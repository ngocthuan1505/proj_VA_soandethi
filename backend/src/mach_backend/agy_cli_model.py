"""Hộp cát Lớp 1 cho AGY CLI: thư mục tạm rỗng, lọc biến môi trường và diệt tiến trình."""

from __future__ import annotations

import asyncio
import copy
import inspect
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from collections.abc import Callable, Mapping, Sequence
from contextlib import suppress
from pathlib import Path
from typing import Any

import anyio

from mach_backend.ai_contract import AIError
from mach_backend.ai_router import (
    attach_error_diagnostic,
    diagnose_invalid_response,
    get_error_diagnostic,
    structured_tool_request,
    structured_tool_response,
)
from mach_backend.ai_safety import redact_secrets, sanitize_json_latex_escapes

DEFAULT_AGY_ORCHESTRATOR_MODEL = "gemini-4-hydrogen-medium"
DEFAULT_AGY_FAST_MODEL = "gemini-4-hydrogen-medium"
DEFAULT_AGY_QUOTA_FALLBACK_MODEL = "claude-sonnet-5-5-low"
AGY_RECOMMENDED_MODELS: tuple[str, ...] = (
    "gemini-4-hydrogen-medium",
    "gemini-4-hydrogen-low",
    "gemini-4-hydrogen-high",
    "gemini-4-neon-medium",
    "gemini-pro-orchestrator-neon",
)
DEPRECATED_AGY_MODELS: frozenset[str] = frozenset({"gemini-3.8-flash-medium"})

SAFE_ENV_KEYS = (
    "SYSTEMROOT",
    "WINDIR",
    "PATH",
    "PATHEXT",
    "TEMP",
    "TMP",
    "USERPROFILE",
    "HOME",
    "HOMEDRIVE",
    "HOMEPATH",
    "LOCALAPPDATA",
    "APPDATA",
    "LANG",
    "LC_ALL",
)

_FORBIDDEN_ENV_SUBSTRINGS = (
    "KEY",
    "TOKEN",
    "SECRET",
    "PASSWORD",
    "DEEPSEEK",
    "GEMINI",
)

_ALLOWED_EXE_NAMES = {"agy", "agy.exe", "agy.cmd", "agy.bat"}
VALID_EFFORT_LEVELS = frozenset({"low", "medium", "high", "xhigh", "max"})
_VALID_AGY_MODEL_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:/-]{0,79}$")
_FENCED_JSON_RE = re.compile(r"```(?:json)?\s*(.*?)\s*```", re.DOTALL | re.IGNORECASE)
_ENVELOPE_KEYS = (
    "structured_output",
    "structuredOutput",
    "response",
    "result",
    "content",
    "text",
    "output",
    "data",
    "payload",
)
_DOMAIN_PAYLOAD_KEYS = {
    "message",
    "questions",
    "reviews",
    "edits",
    "pages",
    "slots",
    "matrix",
    "stem",
    "action",
    "arguments",
}
_CLI_ERROR_PATTERNS = (
    (
        re.compile(r"\b(?:429|resource[_ -]exhausted|quota|rate[_ -]limit(?:ed)?)\b", re.I),
        "provider_quota",
        "AGY CLI đã chạm giới hạn sử dụng.",
    ),
    (
        re.compile(
            r"\b(?:unsupported|unknown|invalid|unrecognized)\s+model\b"
            r"|\b(?:unsupported_model|model_not_found)\b"
            r"|\bmodel\b[^\r\n]*\b(?:not supported|unsupported|not found|does not exist)\b",
            re.I,
        ),
        "unsupported_model",
        "AGY CLI không hỗ trợ mô hình đã chọn.",
    ),
    (
        re.compile(
            r"\b(?:401|403|log[ -]?in|logged in|sign[ -]?in|auth(?:entication|orization)?"
            r"|unauthenticated|unauthori[sz]ed|forbidden|permission[_ -]denied)\b",
            re.I,
        ),
        "provider_auth",
        "AGY CLI cần đăng nhập hoặc cấp quyền truy cập.",
    ),
)


def _agy_process_error(
    stderr: bytes | str | None = None, stdout: bytes | str | None = None
) -> AIError:
    # Chỉ dùng nội dung CLI để phân loại vì nó có thể chứa prompt hoặc thông tin đăng nhập.
    for output in (stderr, stdout):
        detail = output.decode("utf-8", errors="replace") if isinstance(output, bytes) else output
        if detail:
            for pattern, code, message in _CLI_ERROR_PATTERNS:
                if pattern.search(detail):
                    return AIError(code, message)
    return AIError("provider_unavailable", "AGY CLI tạm thời không phản hồi.")


def _is_windows() -> bool:
    return os.name == "nt"


def is_blocked_agy_model(model: str | None) -> bool:
    """Chặn các mô hình thử nghiệm không được phép dùng trong cấu hình AGY CLI."""
    if not isinstance(model, str):
        return False
    return "argon" in model.casefold()


def validate_agy_model(
    model: str | None,
    *,
    default: str | None = None,
) -> str | None:
    """Kiểm tra tên mô hình AGY CLI hợp lệ và chủ động chặn mô hình không được phép."""
    if model is None:
        return default
    if not isinstance(model, str) or "\r" in model or "\n" in model:
        raise AIError("unsupported_model", "Tên mô hình AGY CLI không hợp lệ.")
    cleaned = model.strip()
    if not cleaned:
        return default
    if is_blocked_agy_model(cleaned):
        raise AIError(
            "unsupported_model",
            "Mô hình AGY đã chọn không được hỗ trợ; hãy chọn mô hình gợi ý hợp lệ.",
        )
    if not _VALID_AGY_MODEL_RE.fullmatch(cleaned):
        raise AIError(
            "unsupported_model",
            "Tên mô hình AGY CLI không hợp lệ (2–80 ký tự chữ/số/._:/-).",
        )
    return cleaned


_EFFORT_SUFFIXES = ("-low", "-medium", "-high", "-xhigh", "-max")


def model_supports_effort_flag(model_name: str | None) -> bool:
    """AGY CLI 1.5.17 từ chối --effort khi dùng alias orchestrator hoặc model đã gắn mức sẵn."""
    if not model_name:
        return True
    lowered = str(model_name).strip().casefold()
    if "orchestrator" in lowered:
        return False
    return not lowered.endswith(_EFFORT_SUFFIXES)


def resolve_agy_effort(
    purpose: str,
    *,
    tier: str = "orchestrator",
    time_preset: str = "standard",
    default_effort: str = "medium",
) -> str:
    """Chọn mức --effort rõ ràng cho mọi lời gọi AGY CLI."""
    base = str(default_effort or "medium").strip().lower()
    if base not in VALID_EFFORT_LEVELS:
        base = "medium"
    if str(tier or "").strip().lower() == "fast":
        return "low"
    p = str(purpose or "").strip().casefold()
    preset = str(time_preset or "standard").strip().casefold()
    if any(tok in p for tok in ("repair", "m09", "m05", "hard")) or preset in {"deep", "extended"}:
        return "high"
    if any(
        tok in p for tok in ("check", "blind", "explanation", "level_recheck", "m06", "m08", "fast")
    ):
        return "low"
    if any(tok in p for tok in ("plan", "blueprint", "m03", "patch", "m10", "agent", "standard")):
        return base
    return base


def resolve_agy_runtime_model(
    target_model: str | None,
    *,
    tier: str = "orchestrator",
    time_preset: str = "standard",
    explicit_fast_model: bool = False,
) -> str:
    """Chọn model chạy thực tế cho AGY theo gói thời gian mà không đổi cấu hình mặc định."""
    tier_norm = str(tier or "orchestrator").strip().casefold()
    preset_norm = str(time_preset or "standard").strip().casefold()
    cleaned = str(target_model or "").strip()
    if not cleaned:
        cleaned = DEFAULT_AGY_FAST_MODEL if tier_norm == "fast" else DEFAULT_AGY_ORCHESTRATOR_MODEL
    if (
        preset_norm == "fast"
        and tier_norm == "fast"
        and not explicit_fast_model
        and cleaned == DEFAULT_AGY_FAST_MODEL
    ):
        return "gemini-4-hydrogen-low"
    return cleaned


def _normalize_action_property(props: dict[str, Any]) -> None:
    action_spec = props.get("action")
    if isinstance(action_spec, dict) and isinstance(action_spec.get("const"), str):
        props["action"] = {"type": "string", "enum": [action_spec["const"]]}


def normalize_agy_json_schema(schema: dict[str, Any] | None) -> dict[str, Any] | None:
    """Chuẩn hóa JSON schema gốc sang object schema hợp lệ cho AGY CLI --json-schema."""
    if not isinstance(schema, dict):
        return None
    normalized = copy.deepcopy(schema)

    for union_key in ("oneOf", "anyOf"):
        raw_branches = normalized.get(union_key)
        if not isinstance(raw_branches, list) or not raw_branches:
            continue
        branches = [b for b in raw_branches if isinstance(b, dict)]
        if not branches:
            break
        if len(branches) == 1:
            single = copy.deepcopy(branches[0])
            single["type"] = "object"
            if isinstance(single.get("properties"), dict):
                _normalize_action_property(single["properties"])
            if "$defs" in normalized and "$defs" not in single:
                single["$defs"] = copy.deepcopy(normalized["$defs"])
            return single

        action_names: list[str] = []
        all_tool_actions = True
        for branch in branches:
            props = branch.get("properties")
            if not isinstance(props, dict) or "action" not in props or "arguments" not in props:
                all_tool_actions = False
                break
            act_spec = props["action"]
            if isinstance(act_spec, dict):
                if isinstance(act_spec.get("const"), str):
                    action_names.append(act_spec["const"])
                elif isinstance(act_spec.get("enum"), list):
                    action_names.extend(x for x in act_spec["enum"] if isinstance(x, str))
        if all_tool_actions and action_names:
            return {
                "type": "object",
                "properties": {
                    "action": {"type": "string", "enum": list(dict.fromkeys(action_names))},
                    "arguments": {"type": "object"},
                },
                "required": ["action", "arguments"],
            }
        merged_props: dict[str, Any] = {}
        for branch in branches:
            if isinstance(branch.get("properties"), dict):
                merged_props.update(branch["properties"])
        result_obj: dict[str, Any] = {"type": "object"}
        if merged_props:
            result_obj["properties"] = merged_props
        if "$defs" in normalized:
            result_obj["$defs"] = copy.deepcopy(normalized["$defs"])
        return result_obj

    if normalized.get("type") != "object":
        if isinstance(normalized.get("properties"), dict):
            normalized["type"] = "object"
            return normalized
        return {
            "type": "object",
            "properties": {"result": normalized},
            "required": ["result"],
        }
    return normalized


_AGY_DETECT_CACHE: tuple[str, float] | None = None
_AGY_DETECT_CACHE_TTL_SEC = 30.0


def _is_valid_agy_exe(path: Path) -> bool:
    return path.is_file() and path.name.lower() in _ALLOWED_EXE_NAMES


def _windows_registry_agy_candidates() -> list[Path]:
    """Đọc các đường dẫn cài đặt AGY / PATH từ Windows Registry khi process thiếu PATH mới."""
    if sys.platform != "win32":
        return []

    import winreg

    candidates: list[Path] = []
    app_path_keys = (
        (winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\App Paths\agy.exe"),
        (winreg.HKEY_LOCAL_MACHINE, r"Software\Microsoft\Windows\CurrentVersion\App Paths\agy.exe"),
    )
    for hive, subkey in app_path_keys:
        try:
            with winreg.OpenKey(hive, subkey) as key:
                val, _ = winreg.QueryValueEx(key, "")
                if isinstance(val, str) and val.strip():
                    candidates.append(Path(val.strip().strip('"')))
        except OSError:
            pass
    env_keys = (
        (winreg.HKEY_CURRENT_USER, r"Environment"),
        (
            winreg.HKEY_LOCAL_MACHINE,
            r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment",
        ),
    )
    for hive, subkey in env_keys:
        try:
            with winreg.OpenKey(hive, subkey) as key:
                raw_path, _ = winreg.QueryValueEx(key, "Path")
                if isinstance(raw_path, str):
                    for entry in raw_path.split(os.pathsep):
                        expanded = os.path.expandvars(entry.strip().strip('"'))
                        if expanded:
                            base = Path(expanded)
                            for exe_name in ("agy.exe", "agy.cmd", "agy"):
                                candidates.append(base / exe_name)
        except OSError:
            pass
    return candidates


def detect_agy_cli(custom_path: str = "") -> str | None:
    """Tự động phát hiện đường dẫn thực thi AGY CLI hợp lệ trên máy người dùng."""
    global _AGY_DETECT_CACHE
    cleaned = str(custom_path or "").strip().strip('"')
    if cleaned:
        candidate = Path(os.path.expandvars(cleaned)).expanduser()
        if _is_valid_agy_exe(candidate):
            return str(candidate.resolve())
        return None

    now = time.monotonic()
    env_override = (
        os.environ.get("AGY_CLI_PATH", "").strip()
        or os.environ.get("ANTIGRAVITY_CLI_PATH", "").strip()
    )
    if env_override:
        candidate = Path(os.path.expandvars(env_override.strip('"'))).expanduser()
        if _is_valid_agy_exe(candidate):
            resolved = str(candidate.resolve())
            _AGY_DETECT_CACHE = (resolved, now)
            return resolved

    if _AGY_DETECT_CACHE is not None:
        cached_path, cached_at = _AGY_DETECT_CACHE
        if now - cached_at < _AGY_DETECT_CACHE_TTL_SEC and _is_valid_agy_exe(Path(cached_path)):
            return cached_path

    for cmd_name in ("agy", "agy.exe", "agy.cmd"):
        found = shutil.which(cmd_name)
        if found and _is_valid_agy_exe(Path(found)):
            resolved = str(Path(found).resolve())
            _AGY_DETECT_CACHE = (resolved, now)
            return resolved

    candidates: list[Path] = []
    home = Path.home()
    if _is_windows():
        local_app = Path(os.environ.get("LOCALAPPDATA", "").strip() or (home / "AppData" / "Local"))
        roaming_app = Path(os.environ.get("APPDATA", "").strip() or (home / "AppData" / "Roaming"))
        prog_files = Path(os.environ.get("ProgramFiles", r"C:\Program Files"))
        prog_x86 = Path(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)"))
        search_dirs = [
            local_app / "agy" / "bin",
            local_app / "Programs" / "antigravity" / "bin",
            local_app / "Programs" / "antigravity" / "resources" / "app" / "bin",
            local_app / "Programs" / "Antigravity" / "bin",
            local_app / "Programs" / "Antigravity" / "resources" / "app" / "bin",
            roaming_app / "Antigravity" / "bin",
            roaming_app / "npm",
            home / ".agy" / "bin",
            home / ".antigravity" / "bin",
            home / ".local" / "bin",
            home / ".bun" / "bin",
            home / ".volta" / "bin",
            local_app / "Microsoft" / "WinGet" / "Links",
            prog_files / "Antigravity" / "bin",
            prog_x86 / "Antigravity" / "bin",
        ]
        for directory in search_dirs:
            for exe_name in ("agy.exe", "agy.cmd", "agy.bat", "agy"):
                candidates.append(directory / exe_name)
        candidates.extend(_windows_registry_agy_candidates())
    else:
        search_dirs = [
            Path("/usr/local/bin"),
            Path("/opt/homebrew/bin"),
            home / ".local" / "bin",
            home / ".agy" / "bin",
            home / ".antigravity" / "bin",
        ]
        for directory in search_dirs:
            candidates.append(directory / "agy")

    for candidate in candidates:
        try:
            if _is_valid_agy_exe(candidate):
                resolved = str(candidate.resolve())
                _AGY_DETECT_CACHE = (resolved, now)
                return resolved
        except OSError:
            continue
    return None


def resolve_agy_backup_profiles(explicit: Sequence[str] | None = None) -> tuple[str, ...]:
    """Đọc danh sách thư mục hồ sơ AGY dự phòng hợp lệ từ tham số hoặc AGY_BACKUP_PROFILES."""
    raw_entries: list[str] = []
    if explicit is not None:
        raw_entries.extend(str(item) for item in explicit if item is not None)
    else:
        env_raw = os.environ.get("AGY_BACKUP_PROFILES", "").strip()
        if env_raw:
            raw_entries.extend(re.split(r"[;,]", env_raw))
    profiles: list[str] = []
    seen: set[str] = set()
    for entry in raw_entries:
        cleaned = os.path.expandvars(entry.strip().strip('"')).strip()
        if not cleaned:
            continue
        candidate = Path(cleaned).expanduser()
        try:
            if not candidate.is_dir():
                continue
            resolved = str(candidate.resolve())
        except OSError:
            continue
        norm = os.path.normcase(resolved)
        if norm not in seen:
            seen.add(norm)
            profiles.append(resolved)
    return tuple(profiles)


def resolve_quota_fallback_model(
    model_name: str | None,
    *,
    explicit_fallback: str | None = None,
) -> str | None:
    """Chọn model AGY độc lập hạn mức khi nhóm Gemini trong AGY CLI báo provider_quota."""
    if explicit_fallback is not None:
        cleaned = validate_agy_model(explicit_fallback, default=None)
        if not cleaned or (model_name and cleaned == model_name):
            return None
        return cleaned
    if isinstance(model_name, str) and model_name.strip().casefold().startswith("gemini-"):
        if model_name.strip().casefold() != DEFAULT_AGY_QUOTA_FALLBACK_MODEL.casefold():
            return DEFAULT_AGY_QUOTA_FALLBACK_MODEL
    return None


def build_sanitized_env(
    source_env: Mapping[str, str] | None = None,
    *,
    home_override: str | None = None,
) -> dict[str, str]:
    """Chỉ giữ các biến môi trường hệ thống tối thiểu và tước bỏ hoàn toàn khóa/token bí mật."""
    env_map = os.environ if source_env is None else source_env
    allowed = {k.upper() for k in SAFE_ENV_KEYS}
    sanitized: dict[str, str] = {}
    for key, value in env_map.items():
        upper = key.upper()
        if upper not in allowed:
            continue
        if any(token in upper for token in _FORBIDDEN_ENV_SUBSTRINGS):
            continue
        sanitized[key] = str(value)
    if home_override:
        sanitized["HOME"] = home_override
        sanitized["USERPROFILE"] = home_override
        sanitized.pop("HOMEDRIVE", None)
        sanitized.pop("HOMEPATH", None)
    return sanitized


def _decode_json_stream(text: str) -> list[dict[str, Any]]:
    """Giải mã chuỗi chứa một hoặc nhiều JSON object nối tiếp nhau trên stdout."""
    decoder = json.JSONDecoder()
    best: list[dict[str, Any]] = []
    for candidate in (text, sanitize_json_latex_escapes(text)):
        parsed_list: list[dict[str, Any]] = []
        pos = 0
        n = len(candidate)
        while pos < n:
            while pos < n and candidate[pos].isspace():
                pos += 1
            if pos >= n:
                break
            try:
                obj, next_pos = decoder.raw_decode(candidate, pos)
            except ValueError:
                next_brace = candidate.find("{", pos + 1)
                if next_brace < 0:
                    break
                pos = next_brace
                continue
            pos = next_pos
            if isinstance(obj, dict):
                parsed_list.append(obj)
        if len(parsed_list) > len(best):
            best = parsed_list
    return best


def _collect_schema_keys(expected_schema: dict[str, Any] | None) -> set[str]:
    schema_keys: set[str] = set()
    if not isinstance(expected_schema, dict):
        return schema_keys
    props = expected_schema.get("properties")
    if isinstance(props, dict):
        schema_keys.update(props.keys())
    for union_key in ("oneOf", "anyOf"):
        branches = expected_schema.get(union_key)
        if isinstance(branches, list):
            for branch in branches:
                if isinstance(branch, dict) and isinstance(branch.get("properties"), dict):
                    schema_keys.update(branch["properties"].keys())
    return schema_keys


def _score_domain_dict(
    obj: dict[str, Any],
    schema_keys: set[str],
    *,
    prefer_tool_action: bool = False,
) -> tuple[int, int, int, int] | None:
    is_tool_action = (
        1
        if (
            isinstance(obj.get("action"), str)
            and bool(obj["action"].strip())
            and isinstance(obj.get("arguments"), dict)
        )
        else 0
    )
    domain_keys = schema_keys | _DOMAIN_PAYLOAD_KEYS
    hits = len(domain_keys.intersection(obj.keys()))
    if not hits and not is_tool_action:
        return None
    schema_hits = len(schema_keys.intersection(obj.keys()))
    has_msg = 1 if isinstance(obj.get("message"), str) and bool(obj["message"].strip()) else 0
    if prefer_tool_action:
        if is_tool_action:
            return (3, schema_hits, hits, len(obj))
        has_envelope_key = any(k in obj for k in _ENVELOPE_KEYS)
        tier = 0 if has_envelope_key else 1
        return (tier, schema_hits, hits, len(obj))
    return (schema_hits, has_msg, hits, len(obj))


def _collect_envelope_candidates(
    objects: list[dict[str, Any]],
    *,
    max_depth: int = 4,
) -> list[dict[str, Any]]:
    candidates: list[dict[str, Any]] = []
    queue: list[tuple[dict[str, Any], int]] = [(obj, 0) for obj in objects]
    while queue:
        obj, depth = queue.pop(0)
        candidates.append(obj)
        if depth >= max_depth:
            continue
        for key in _ENVELOPE_KEYS:
            inner = obj.get(key)
            if isinstance(inner, dict):
                queue.append((inner, depth + 1))
            elif isinstance(inner, str) and "{" in inner:
                for decoded in _decode_json_stream(inner):
                    queue.append((decoded, depth + 1))
    return candidates


def _unwrap_nested_message_dict(obj: dict[str, Any]) -> dict[str, Any]:
    """Bóc trường hợp AGY CLI --json-schema bọc JSON câu trả lời vào chuỗi message."""
    current = dict(obj)
    for _ in range(2):
        raw_msg = current.get("message")
        if not isinstance(raw_msg, str):
            break
        cleaned = raw_msg.strip()
        fenced = _FENCED_JSON_RE.match(cleaned)
        if fenced:
            cleaned = fenced.group(1).strip()
        if not cleaned.startswith("{"):
            break
        decoded: Any = None
        for candidate in (cleaned, sanitize_json_latex_escapes(cleaned)):
            try:
                decoded = json.loads(candidate)
                break
            except ValueError:
                continue
        if not isinstance(decoded, dict) or not isinstance(decoded.get("message"), str):
            break
        merged = dict(decoded)
        for extra_key in ("suggestedActions", "followUps"):
            if extra_key in current and extra_key not in merged:
                merged[extra_key] = current[extra_key]
        current = merged
    return current


def _unwrap_cli_envelope(
    text: str,
    expected_schema: dict[str, Any] | None,
    *,
    prefer_tool_action: bool = False,
) -> str:
    if not text.startswith("{"):
        return text
    schema_keys = _collect_schema_keys(expected_schema)
    objects = _decode_json_stream(text)
    if not objects:
        return text
    candidates = _collect_envelope_candidates(objects)
    best_obj: dict[str, Any] | None = None
    best_score: tuple[int, int, int, int] | None = None
    for item in candidates:
        score = _score_domain_dict(item, schema_keys, prefer_tool_action=prefer_tool_action)
        if score is not None and (best_score is None or score > best_score):
            best_score = score
            best_obj = item
    if best_obj is not None:
        return json.dumps(_unwrap_nested_message_dict(best_obj), ensure_ascii=False)
    for obj in objects:
        for key in _ENVELOPE_KEYS:
            val = obj.get(key)
            if isinstance(val, str) and val.strip():
                return val.strip()
            if isinstance(val, (dict, list)):
                return json.dumps(val, ensure_ascii=False)
    return json.dumps(objects[0], ensure_ascii=False) if len(objects) > 1 else text


def _extract_output_content(
    raw_stdout: str,
    expect_json: bool,
    expected_schema: dict[str, Any] | None = None,
    *,
    prefer_tool_action: bool = False,
) -> str:
    text = raw_stdout.strip()
    text = _unwrap_cli_envelope(text, expected_schema, prefer_tool_action=prefer_tool_action)
    fenced = _FENCED_JSON_RE.search(text)
    if fenced:
        text = fenced.group(1).strip()
        text = _unwrap_cli_envelope(text, expected_schema, prefer_tool_action=prefer_tool_action)
    elif expect_json and not text.startswith(("{", "[")):
        start_obj = text.find("{")
        end_obj = text.rfind("}")
        if 0 <= start_obj < end_obj:
            text = _unwrap_cli_envelope(
                text[start_obj : end_obj + 1],
                expected_schema,
                prefer_tool_action=prefer_tool_action,
            )
    if text.startswith("{"):
        text = _unwrap_cli_envelope(text, expected_schema, prefer_tool_action=prefer_tool_action)
    if text.startswith(("{", "[")):
        text = sanitize_json_latex_escapes(text)
    return str(redact_secrets(text))


def _parse_stream_json_event(raw_line: str) -> tuple[str | None, str | None]:
    """Tách (delta_text, final_payload_json) từ một dòng NDJSON của --output-format stream-json."""
    line = raw_line.strip()
    if not line:
        return None, None
    try:
        event = json.loads(line)
    except ValueError:
        try:
            event = json.loads(sanitize_json_latex_escapes(line))
        except ValueError:
            return None, None
    if not isinstance(event, dict):
        return None, None

    ev_type = str(event.get("event") or event.get("type") or "").strip().casefold()
    if ev_type == "step_update":
        step = event.get("step_update")
        if isinstance(step, dict) and step.get("step_type") == "agent_response":
            delta = step.get("text_delta")
            return (delta if isinstance(delta, str) and delta else None), None
        return None, None
    if ev_type == "result" and isinstance(event.get("result"), dict):
        event = event["result"]
    # Kiểm tra kết quả hoàn chỉnh / structured_output trước
    for structured_key in ("structured_output", "structuredOutput"):
        if structured_key in event and event[structured_key] is not None:
            val = event[structured_key]
            final_str = val if isinstance(val, str) else json.dumps(val, ensure_ascii=False)
            return None, final_str

    if ev_type in {"result", "done", "final", "complete"}:
        for key in ("response", "result", "data", "payload", "content", "text", "output"):
            val = event.get(key)
            if isinstance(val, str) and val.strip():
                return None, val
            if isinstance(val, (dict, list)):
                return None, json.dumps(val, ensure_ascii=False)
        return None, json.dumps(event, ensure_ascii=False)

    # Tách phần delta văn bản theo dòng
    delta = event.get("delta")
    if isinstance(delta, str) and delta:
        return delta, None
    if isinstance(delta, dict):
        for k in ("text", "content"):
            if isinstance(delta.get(k), str) and delta[k]:
                return delta[k], None

    if ev_type in {"delta", "chunk", "text", "content_block_delta", "assistant_delta"}:
        for k in ("text", "content", "chunk"):
            if isinstance(event.get(k), str) and event[k]:
                return event[k], None

    msg = event.get("message")
    if isinstance(msg, dict):
        msg_content = msg.get("content")
        if isinstance(msg_content, str) and msg_content:
            return msg_content, None
        if isinstance(msg_content, list):
            parts = [
                str(block.get("text") or "")
                for block in msg_content
                if isinstance(block, dict) and isinstance(block.get("text"), str)
            ]
            joined = "".join(parts)
            if joined:
                return joined, None

    if "action" in event and "arguments" in event:
        return None, json.dumps(event, ensure_ascii=False)
    return None, None


class AgyCliModel:
    """Adapter gọi AGY CLI trong hộp cát thư mục tạm trống, không cấp quyền ghi repo hay lộ env."""

    def __init__(
        self,
        log: Any,
        *,
        custom_path: str = "",
        budget: Any = None,
        timeout_seconds: int = 180,
        idle_timeout_seconds: float | None = None,
        runner: Callable[..., Any] | None = None,
        effort: str | None = None,
        model: str | None = None,
        backup_profiles: Sequence[str] | None = None,
        quota_fallback_model: str | None = None,
    ) -> None:
        self.log = log
        self.custom_path = custom_path
        self.budget = budget
        self.timeout_seconds = max(1, int(timeout_seconds))
        self.idle_timeout_seconds: float | None = (
            max(0.2, float(idle_timeout_seconds)) if idle_timeout_seconds is not None else None
        )
        self.runner = runner
        cleaned_effort = str(effort).strip().lower() if isinstance(effort, str) else ""
        self.effort: str | None = cleaned_effort if cleaned_effort in VALID_EFFORT_LEVELS else None
        self.model: str | None = validate_agy_model(model, default=None)
        self.backup_profiles: tuple[str, ...] = resolve_agy_backup_profiles(backup_profiles)
        self.quota_fallback_model: str | None = (
            validate_agy_model(quota_fallback_model, default=None)
            if quota_fallback_model is not None
            else None
        )

    def _build_prompt(self, purpose: str, body: dict[str, Any]) -> str:
        parts = [
            "[CHẾ ĐỘ HỘP CÁT CHỈ ĐỌC - KHÔNG CHẠY LỆNH HỆ THỐNG - KHÔNG GHI TỆP]",
            (
                "Bạn đang hoạt động như mô hình nền của ứng dụng soạn đề thi. "
                "Chỉ thực hiện đúng vai trò và yêu cầu trong prompt bên dưới; "
                "không thêm ghi chú quy trình lập trình hay rủi ro ngoài lề."
            ),
            f"Tác vụ: {purpose}",
        ]
        for msg in body.get("messages", []):
            role = str(msg.get("role", "user")).upper()
            content = str(msg.get("content", ""))
            parts.append(f"[{role}]\n{content}")
        if "format" in body:
            schema_text = json.dumps(body["format"], ensure_ascii=False)
            parts.append(
                "[YÊU CẦU ĐẦU RA]\n"
                "Chỉ trả về đúng một chuỗi JSON hợp lệ khớp hoàn toàn với JSON Schema sau, "
                "không bọc markdown, không giải thích ngoài JSON:\n" + schema_text
            )
        return "\n\n".join(parts)

    async def _dispatch_delta(self, on_delta: Callable[[str], Any] | None, chunk: str) -> None:
        if on_delta is None or not chunk:
            return
        safe_chunk = str(redact_secrets(chunk))
        out = on_delta(safe_chunk)
        if inspect.isawaitable(out):
            await out

    async def _kill_process_tree(
        self, proc: asyncio.subprocess.Process, *, force_tree: bool = False
    ) -> None:
        """Diệt cây tiến trình AGY CLI (taskkill /F /T /PID trên Windows) khi hủy/quá hạn."""
        if proc.returncode is not None and not force_tree:
            return
        with anyio.CancelScope(shield=True):
            if _is_windows() and proc.pid is not None:
                with suppress(OSError):
                    await asyncio.to_thread(
                        subprocess.run,
                        ["taskkill", "/F", "/T", "/PID", str(proc.pid)],
                        capture_output=True,
                        check=False,
                    )
            if proc.returncode is None:
                with suppress(ProcessLookupError, OSError):
                    proc.kill()
            with suppress(OSError, ValueError, TimeoutError):
                await asyncio.wait_for(proc.wait(), timeout=2.0)
            transport = getattr(proc, "_transport", None)
            if transport is not None and hasattr(transport, "close"):
                is_closing = getattr(transport, "is_closing", None)
                if not callable(is_closing) or not is_closing():
                    with suppress(OSError, RuntimeError, ValueError):
                        transport.close()

    async def _run_non_streaming_subprocess(
        self,
        cmd: list[str],
        *,
        stdin_bytes: bytes,
        cwd: str,
        env: dict[str, str],
        timeout: float,
    ) -> str:
        """Chạy AGY CLI non-streaming bất đồng bộ để có thể hủy và diệt cây tiến trình sạch sẽ."""
        try:
            proc = await asyncio.create_subprocess_exec(
                *cmd,
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
                limit=2 * 1024 * 1024,
                cwd=cwd,
                env=env,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
        except OSError:
            raise _agy_process_error() from None
        comm_task = asyncio.create_task(proc.communicate(stdin_bytes or None))
        try:
            async with asyncio.timeout(timeout):
                stdout_bytes, stderr_bytes = await comm_task
        except TimeoutError:
            with anyio.CancelScope(shield=True):
                comm_task.cancel()
                await self._kill_process_tree(proc, force_tree=True)
                with suppress(BaseException):
                    await comm_task
            raise AIError(
                "provider_timeout",
                "AGY CLI quá thời gian xử lý; chuyển sang kênh dự phòng.",
            ) from None
        except asyncio.CancelledError:
            with anyio.CancelScope(shield=True):
                comm_task.cancel()
                await self._kill_process_tree(proc, force_tree=True)
                with suppress(BaseException):
                    await comm_task
            raise
        finally:
            with anyio.CancelScope(shield=True):
                if proc.returncode is None:
                    await self._kill_process_tree(proc, force_tree=True)
        if proc.returncode != 0:
            raise _agy_process_error(stderr_bytes, stdout_bytes)
        return (
            stdout_bytes.decode("utf-8", errors="replace")
            if isinstance(stdout_bytes, bytes)
            else str(stdout_bytes or "")
        )

    async def _run_streaming_subprocess(
        self,
        cmd: list[str],
        *,
        stdin_bytes: bytes,
        cwd: str,
        env: dict[str, str],
        timeout: float,
        on_delta: Callable[[str], Any] | None,
        idle_timeout: float | None = None,
    ) -> str:
        try:
            proc = await asyncio.create_subprocess_exec(
                *cmd,
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
                limit=2 * 1024 * 1024,
                cwd=cwd,
                env=env,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
        except OSError:
            raise _agy_process_error() from None
        stdin, stdout, stderr = proc.stdin, proc.stdout, proc.stderr
        assert stdin is not None and stdout is not None and stderr is not None
        raw_lines: list[str] = []
        deltas: list[str] = []
        final_payload: str | None = None
        eff_idle = (
            max(0.2, min(float(timeout), float(idle_timeout)))
            if idle_timeout is not None
            else min(float(timeout), 90.0)
        )

        async def write_prompt() -> None:
            try:
                if stdin_bytes:
                    stdin.write(stdin_bytes)
                    await stdin.drain()
            except (BrokenPipeError, ConnectionResetError):
                # CLI có thể từ chối yêu cầu trước khi đọc hết prompt.
                pass
            finally:
                stdin.close()

        async def read_stdout() -> None:
            nonlocal final_payload
            while True:
                try:
                    line_bytes = await asyncio.wait_for(stdout.readline(), timeout=eff_idle)
                except TimeoutError:
                    raise AIError(
                        "provider_timeout",
                        "AGY CLI ngừng tiến triển quá thời gian chờ; đã dừng tiến trình.",
                    ) from None
                if not line_bytes:
                    break
                line_str = line_bytes.decode("utf-8", errors="replace")
                raw_lines.append(line_str)
                delta_txt, final_txt = _parse_stream_json_event(line_str)
                if delta_txt:
                    deltas.append(delta_txt)
                    await self._dispatch_delta(on_delta, delta_txt)
                if final_txt:
                    final_payload = final_txt

        tasks = (
            asyncio.create_task(write_prompt()),
            asyncio.create_task(read_stdout()),
            asyncio.create_task(stderr.read()),
        )
        aborted = False
        try:
            async with asyncio.timeout(timeout):
                _, _, stderr_bytes = await asyncio.gather(*tasks)
                returncode = await proc.wait()
        except TimeoutError:
            aborted = True
            raise AIError(
                "provider_timeout",
                "AGY CLI quá thời gian xử lý; chuyển sang kênh dự phòng.",
            ) from None
        except BaseException:
            aborted = True
            raise
        finally:
            with anyio.CancelScope(shield=True):
                for task in tasks:
                    if not task.done():
                        task.cancel()
                if aborted or proc.returncode is None:
                    await self._kill_process_tree(proc, force_tree=True)
                await asyncio.gather(*tasks, return_exceptions=True)
                if proc.returncode is None:
                    with suppress(OSError, ValueError, TimeoutError):
                        await asyncio.wait_for(proc.wait(), timeout=2.0)
        if returncode != 0:
            raise _agy_process_error(stderr_bytes, "".join(raw_lines))
        if final_payload:
            return final_payload
        if deltas:
            return "".join(deltas)
        return "".join(raw_lines)

    async def __call__(
        self,
        purpose: str,
        body: dict[str, Any],
        *,
        stream: bool = False,
        on_delta: Callable[[str], Any] | None = None,
    ) -> dict[str, Any]:
        exe = detect_agy_cli(self.custom_path)
        if not exe:
            raise AIError(
                "provider_unconfigured",
                "Chưa tìm thấy AGY CLI trên máy; tự động chuyển sang kênh dự phòng.",
            )

        raw_req_model = str(body.get("model") or "").strip() if isinstance(body, dict) else ""
        effective_model = self.model
        # Model được router chọn cho tầng nhanh/kiểm tra có ưu tiên cao hơn
        # nhãn model chung còn lại trong payload của tác vụ.
        if not effective_model and raw_req_model and raw_req_model != "agy-cli":
            effective_model = validate_agy_model(raw_req_model, default=self.model)

        attempts: list[tuple[str | None, str | None]] = [(effective_model, None)]
        for profile_dir in self.backup_profiles:
            attempts.append((effective_model, profile_dir))
        fallback_model = resolve_quota_fallback_model(
            effective_model,
            explicit_fallback=self.quota_fallback_model,
        )
        if fallback_model:
            attempts.append((fallback_model, None))

        last_quota_error: AIError | None = None
        for idx, (attempt_model, home_override) in enumerate(attempts):
            if idx > 0 and self.log is not None:
                self.log.emit(
                    "agy_quota_failover",
                    purpose=purpose,
                    fromModel=effective_model or "agy-cli",
                    toModel=attempt_model or "agy-cli",
                    backupProfile=bool(home_override),
                )
            try:
                return await self._invoke_attempt(
                    exe,
                    purpose,
                    body,
                    effective_model=attempt_model,
                    home_override=home_override,
                    stream=stream,
                    on_delta=on_delta,
                )
            except AIError as exc:
                if last_quota_error is not None and exc.code == "call_budget":
                    raise last_quota_error from None
                if exc.code != "provider_quota" or idx == len(attempts) - 1:
                    raise
                last_quota_error = exc
        assert last_quota_error is not None
        raise last_quota_error

    async def _invoke_attempt(
        self,
        exe: str,
        purpose: str,
        body: dict[str, Any],
        *,
        effective_model: str | None,
        home_override: str | None = None,
        stream: bool = False,
        on_delta: Callable[[str], Any] | None = None,
    ) -> dict[str, Any]:
        if self.budget is not None:
            self.budget.spend()

        eff_timeout: float = float(self.timeout_seconds)
        if self.budget is not None and hasattr(self.budget, "remaining"):
            eff_timeout = max(0.5, min(float(self.timeout_seconds), float(self.budget.remaining())))
        cli_print_timeout = max(1, int(eff_timeout))

        model_label = effective_model or "agy-cli"

        use_stream = bool(stream or (isinstance(body, dict) and body.get("stream") is True))
        req_body = (
            {k: v for k, v in body.items() if k != "stream"} if isinstance(body, dict) else body
        )

        has_tools = isinstance(req_body, dict) and bool(req_body.get("tools"))
        allowed_tools = (
            [
                t["function"]["name"]
                for t in req_body.get("tools", [])
                if isinstance(t, dict)
                and isinstance(t.get("function"), dict)
                and t["function"].get("name")
            ]
            if has_tools
            else []
        )
        effective_body = structured_tool_request(req_body) if has_tools else req_body

        prompt_text = self._build_prompt(purpose, effective_body)
        prompt_bytes = prompt_text.encode("utf-8")
        sanitized_env = build_sanitized_env(home_override=home_override)

        if self.log is not None:
            self.log.index += 1
            index = self.log.index
            self.log.write(
                f"call-{index:02}-request.json",
                redact_secrets({"purpose": purpose, "provider": "agy", "body": effective_body}),
            )
            self.log.emit(
                "model_start",
                modelCall=index,
                purpose=purpose,
                model=model_label,
                provider="agy",
            )
        else:
            index = 1

        started = time.perf_counter()
        try:
            with tempfile.TemporaryDirectory(
                prefix="mach-agy-sandbox-", ignore_cleanup_errors=True
            ) as sandbox_dir:
                send_on_stdin = len(prompt_bytes) > 5500 or (
                    self.runner is None and _is_windows() and exe.lower().endswith((".cmd", ".bat"))
                )
                stream_protocol = use_stream or send_on_stdin
                if send_on_stdin:
                    prompt_args = ["--input-format", "stream-json"]
                    stdin_bytes = (
                        json.dumps(
                            {"event": "user", "message": {"content": prompt_text}},
                            ensure_ascii=False,
                        )
                        + "\n"
                    ).encode("utf-8")
                else:
                    prompt_args = ["-p", prompt_text]
                    stdin_bytes = b""
                cmd = [
                    exe,
                    *prompt_args,
                    "--output-format",
                    "stream-json" if stream_protocol else "json",
                    "--mode",
                    "plan",
                    "--sandbox",
                    "--disable-slash-commands",
                    "--print-timeout",
                    f"{cli_print_timeout}s",
                ]
                if self.effort in VALID_EFFORT_LEVELS and model_supports_effort_flag(
                    effective_model
                ):
                    cmd.extend(["--effort", self.effort])
                if effective_model:
                    cmd.extend(["--model", effective_model])
                expected_schema = (
                    effective_body.get("format")
                    if isinstance(effective_body.get("format"), dict)
                    else None
                )
                if expected_schema is not None:
                    cli_schema = normalize_agy_json_schema(expected_schema)
                    if cli_schema is not None:
                        schema_path = Path(sandbox_dir) / "schema.json"
                        schema_path.write_text(
                            json.dumps(cli_schema, ensure_ascii=False),
                            encoding="utf-8",
                        )
                        cmd.extend(["--json-schema", str(schema_path)])

                if stream_protocol and self.runner is None:
                    stdout_str = await self._run_streaming_subprocess(
                        cmd,
                        stdin_bytes=stdin_bytes,
                        cwd=sandbox_dir,
                        env=sanitized_env,
                        timeout=eff_timeout,
                        on_delta=on_delta if use_stream else None,
                        idle_timeout=self.idle_timeout_seconds,
                    )
                elif self.runner is None:
                    stdout_str = await self._run_non_streaming_subprocess(
                        cmd,
                        stdin_bytes=stdin_bytes,
                        cwd=sandbox_dir,
                        env=sanitized_env,
                        timeout=eff_timeout,
                    )
                else:
                    run_fn = self.runner
                    try:
                        completed = await asyncio.to_thread(
                            run_fn,
                            cmd,
                            input=stdin_bytes,
                            cwd=sandbox_dir,
                            env=sanitized_env,
                            timeout=eff_timeout,
                            shell=False,
                            capture_output=True,
                            check=True,
                            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                        )
                    except subprocess.TimeoutExpired as exc:
                        pid = getattr(exc, "pid", None)
                        if _is_windows() and pid is not None:
                            subprocess.run(
                                ["taskkill", "/F", "/T", "/PID", str(pid)],
                                capture_output=True,
                                check=False,
                            )
                        raise AIError(
                            "provider_timeout",
                            "AGY CLI quá thời gian xử lý; chuyển sang kênh dự phòng.",
                        ) from None
                    except subprocess.CalledProcessError as exc:
                        raise _agy_process_error(exc.stderr, exc.stdout) from None
                    except (OSError, subprocess.SubprocessError):
                        raise _agy_process_error() from None

                    stdout_raw = getattr(completed, "stdout", b"")
                    if isinstance(stdout_raw, bytes):
                        raw_out_str = stdout_raw.decode("utf-8", errors="replace")
                    else:
                        raw_out_str = str(stdout_raw or "")

                    if stream_protocol:
                        deltas: list[str] = []
                        final_payload: str | None = None
                        for raw_line in raw_out_str.splitlines():
                            delta_txt, final_txt = _parse_stream_json_event(raw_line)
                            if delta_txt:
                                deltas.append(delta_txt)
                                if use_stream:
                                    await self._dispatch_delta(on_delta, delta_txt)
                            if final_txt:
                                final_payload = final_txt
                        stdout_str = final_payload or "".join(deltas) or raw_out_str
                    else:
                        stdout_str = raw_out_str

            content = _extract_output_content(
                stdout_str,
                expect_json="format" in effective_body,
                expected_schema=expected_schema,
                prefer_tool_action=has_tools,
            )
            if not content:
                diag = diagnose_invalid_response(
                    stdout_str,
                    expected_schema=expected_schema,
                    has_tools=has_tools,
                    allowed_tools=allowed_tools or None,
                    reason_hint="empty_response",
                )
                err = AIError("invalid_response", "AGY CLI trả về phản hồi rỗng.")
                raise attach_error_diagnostic(err, diag)

            if has_tools:
                result = structured_tool_response(
                    {"content": content, "provider": "agy", "model": model_label},
                    allowed_tools=allowed_tools or None,
                    include_call_id=True,
                    raise_code="invalid_response",
                )
            else:
                if (
                    "format" in effective_body
                    and not has_tools
                    and content.lstrip().startswith(("{", "["))
                ):
                    parsed_obj: Any = None
                    try:
                        parsed_obj = json.loads(content)
                    except (ValueError, TypeError):
                        try:
                            parsed_obj = json.loads(sanitize_json_latex_escapes(content))
                        except (ValueError, TypeError):
                            parsed_obj = None
                    if parsed_obj is None:
                        diag = diagnose_invalid_response(
                            content,
                            expected_schema=expected_schema,
                            has_tools=False,
                            reason_hint="malformed_json",
                        )
                        err = AIError("invalid_response", "AGY CLI trả về JSON không hợp lệ.")
                        raise attach_error_diagnostic(err, diag)
                    if (
                        isinstance(expected_schema, dict)
                        and expected_schema.get("type") == "object"
                    ):
                        schema_bad = not isinstance(parsed_obj, dict)
                        req_keys = expected_schema.get("required")
                        if (
                            not schema_bad
                            and isinstance(req_keys, list)
                            and isinstance(parsed_obj, dict)
                            and any(k not in parsed_obj for k in req_keys)
                        ):
                            schema_bad = True
                        if schema_bad:
                            diag = diagnose_invalid_response(
                                content,
                                expected_schema=expected_schema,
                                has_tools=False,
                                reason_hint="schema_mismatch",
                                parsed_payload=parsed_obj,
                            )
                            err = AIError(
                                "invalid_response",
                                "AGY CLI trả về cấu trúc JSON không khớp schema.",
                            )
                            raise attach_error_diagnostic(err, diag)
                result = {
                    "role": "assistant",
                    "content": content,
                    "provider": "agy",
                    "model": model_label,
                }
            if self.log is not None:
                self.log.write(f"call-{index:02}-response.json", redact_secrets(result))
                self.log.emit(
                    "model_end",
                    modelCall=index,
                    purpose=purpose,
                    model=model_label,
                    provider="agy",
                    ok=True,
                    seconds=round(time.perf_counter() - started, 6),
                )
            return result
        except BaseException as exc:
            if self.log is not None:
                safe_diag = get_error_diagnostic(exc)
                extra_fields: dict[str, Any] = {}
                if isinstance(exc, AIError):
                    extra_fields["errorCode"] = exc.code
                if safe_diag is not None:
                    extra_fields["subcode"] = safe_diag.get("subcode")
                    extra_fields["diagnostic"] = safe_diag
                    if isinstance(exc, AIError) and exc.code == "invalid_response":
                        self.log.emit(
                            "model_invalid_response",
                            modelCall=index,
                            purpose=purpose,
                            model=model_label,
                            provider="agy",
                            **safe_diag,
                        )
                self.log.emit(
                    "model_end",
                    modelCall=index,
                    purpose=purpose,
                    model=model_label,
                    provider="agy",
                    ok=False,
                    seconds=round(time.perf_counter() - started, 6),
                    **extra_fields,
                )
            raise
