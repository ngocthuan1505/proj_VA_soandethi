"""Kiểm tra tức thì (< 1s) mức sẵn sàng của công cụ tại máy và các kênh AI."""

from __future__ import annotations

import socket
from typing import Any

from mach_backend.poc_connections import provider_family_enabled
from mach_backend.workspace_agent import AgentGeneration

OFFLINE_MODE_INFO: dict[str, Any] = {
    "ready": True,
    "status": "always_ready",
    "label": "Công cụ soạn đề tại máy sẵn sàng 100%",
    "capabilities": [
        "studio_local",
        "matrix_manual",
        "question_bank",
        "exam_analytics",
        "export_preflight",
        "export_docx_pdf_latex_moodle",
    ],
}


def _is_ollama_tcp_reachable(
    host: str = "127.0.0.1",
    port: int = 11434,
    timeout: float = 0.3,
) -> bool:
    """Thử kết nối TCP localhost tới Ollama trong <= 0.3s; không gửi yêu cầu AI."""
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True
    except OSError:
        return False


def _has_nonempty_secret(raw: Any) -> bool:
    return isinstance(raw, str) and bool(raw.strip())


def _has_gemini_credentials(provider: Any) -> bool:
    if _has_nonempty_secret(getattr(provider, "gemini_key", "")):
        return True
    extra = getattr(provider, "all_gemini_keys", None)
    if isinstance(extra, (list, tuple)):
        return any(_has_nonempty_secret(k) for k in extra)
    return False


def _ollama_ready_model_label(provider: Any) -> str:
    raw_model = str(getattr(provider, "model", "") or "").strip()
    if not raw_model or raw_model.casefold().endswith((":cloud", "-cloud")):
        return ""
    return raw_model


def _resolve_active_channel(
    provider: Any,
    *,
    has_custom_agent_call: bool = False,
) -> tuple[str, str]:
    if has_custom_agent_call:
        return "custom", "Trợ lý AI đã kết nối"
    if provider is None:
        return "none", "Chưa kết nối AI"
    if not isinstance(provider, AgentGeneration) or provider.call is not None:
        return "custom", "Trợ lý AI đã kết nối"

    fixed_enabled = bool(getattr(provider, "fixed_router_enabled", True))
    pname = str(getattr(provider, "provider_name", "ollama") or "ollama").strip().casefold()
    agy_on = provider_family_enabled(provider, "agy")
    deepseek_on = provider_family_enabled(provider, "deepseek")
    gemini_on = provider_family_enabled(provider, "gemini")
    ollama_on = provider_family_enabled(provider, "ollama")

    if fixed_enabled:
        if agy_on and bool(getattr(provider, "agy_available", False)):
            return "agy", "AGY CLI (Antigravity)"
        if deepseek_on and _has_nonempty_secret(getattr(provider, "deepseek_key", "")):
            return "deepseek", "DeepSeek API"
        if (
            gemini_on
            and _has_gemini_credentials(provider)
            and bool(getattr(provider, "gemini_free_tier", False))
        ):
            return "gemini", "Gemini API"
        model_label = _ollama_ready_model_label(provider) if ollama_on else ""
        if ollama_on and model_label and _is_ollama_tcp_reachable():
            return "ollama", f"Ollama cục bộ ({model_label})"
        return "none", "Chưa kết nối AI"

    if pname == "agy":
        if agy_on and bool(getattr(provider, "agy_available", False)):
            return "agy", "AGY CLI (Antigravity)"
        return "none", "Chưa kết nối AI"
    if pname == "deepseek":
        if deepseek_on and _has_nonempty_secret(getattr(provider, "deepseek_key", "")):
            return "deepseek", "DeepSeek API"
        return "none", "Chưa kết nối AI"
    if pname == "gemini":
        if (
            gemini_on
            and _has_gemini_credentials(provider)
            and bool(getattr(provider, "gemini_free_tier", False))
        ):
            return "gemini", "Gemini API"
        return "none", "Chưa kết nối AI"

    model_label = _ollama_ready_model_label(provider) if ollama_on else ""
    if ollama_on and model_label and _is_ollama_tcp_reachable():
        return "ollama", f"Ollama cục bộ ({model_label})"
    return "none", "Chưa kết nối AI"


def compute_ai_readiness(
    provider: Any,
    *,
    ai_busy: bool = False,
    team_mode: bool = False,
    managed_ai: bool = False,
    is_admin: bool = True,
    has_custom_agent_call: bool = False,
) -> dict[str, Any]:
    """Trả về trạng thái sẵn sàng tức thì cho cả chế độ ngoại tuyến và chế độ AI."""
    active_channel, active_label = _resolve_active_channel(
        provider,
        has_custom_agent_call=has_custom_agent_call,
    )
    has_channel = active_channel != "none"

    if has_channel and ai_busy:
        ai_mode = {
            "ready": False,
            "status": "busy",
            "activeChannel": active_channel,
            "activeChannelLabel": active_label,
            "summary": f"Kênh {active_label} đang xử lý một tác vụ khác.",
            "actionHint": (
                "Vui lòng chờ tác vụ AI hiện tại hoàn tất; các công cụ soạn đề tại máy "
                "vẫn dùng bình thường."
            ),
        }
    elif has_channel:
        ai_mode = {
            "ready": True,
            "status": "ready",
            "activeChannel": active_channel,
            "activeChannelLabel": active_label,
            "summary": f"AI sẵn sàng qua kênh {active_label}.",
            "actionHint": (
                "Có thể dùng Trợ lý soạn câu, tạo đề theo ma trận, giải độc lập và Studio AI."
            ),
        }
    elif team_mode and managed_ai:
        if is_admin:
            summary = "Chế độ nhóm (AI dùng chung) chưa có kênh AI hoạt động trên máy chủ."
            action_hint = (
                "Quản trị viên hãy mở Thiết lập kết nối AI để cấu hình AGY CLI, "
                "khóa Gemini/DeepSeek hoặc bật Ollama dùng chung cho nhóm."
            )
        else:
            summary = "Chế độ nhóm (AI dùng chung) hiện chưa được kích hoạt kênh AI."
            action_hint = (
                "Thầy cô hãy liên hệ quản trị viên để kích hoạt dịch vụ AI dùng chung; "
                "mọi công cụ soạn đề, lập ma trận và xuất Word/PDF tại máy vẫn sẵn sàng 100%."
            )
        ai_mode = {
            "ready": False,
            "status": "needs_setup",
            "activeChannel": "none",
            "activeChannelLabel": "Chưa kết nối AI",
            "summary": summary,
            "actionHint": action_hint,
        }
    else:
        ai_mode = {
            "ready": False,
            "status": "needs_setup",
            "activeChannel": "none",
            "activeChannelLabel": "Chưa kết nối AI",
            "summary": (
                "Chưa có kết nối AI (chưa nhập khóa Gemini/DeepSeek, chưa có AGY CLI "
                "và Ollama cục bộ đang tắt)."
            ),
            "actionHint": (
                "Bấm 'Thiết lập kết nối AI' để nhập khóa API miễn phí hoặc bật AGY CLI/Ollama. "
                "Thầy cô vẫn soạn đề, tạo Studio nội bộ, kiểm tra đề và xuất Word/PDF ngay 100%."
            ),
        }

    return {
        "offlineMode": dict(OFFLINE_MODE_INFO),
        "aiMode": ai_mode,
        "teamMode": bool(team_mode),
        "managedAi": bool(managed_ai),
    }
