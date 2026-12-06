"""Kiểm thử định tuyến theo 5 vai trò và 4 tầng ưu tiên AGY -> DeepSeek -> Gemini -> Ollama."""

from __future__ import annotations

import asyncio
import base64
import io
import json
import os
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from mach_backend import agy_cli_model, gemini_model, local_workspace
from mach_backend.ai_contract import AIError
from mach_backend.ai_router import (
    CAPABILITY_BLIND_SOLVE,
    CAPABILITY_CHAT,
    CAPABILITY_GENERATE,
    CAPABILITY_PATCH,
    CAPABILITY_VISION_OCR,
    M01_OCR,
    M02_SOURCE_INDEX,
    M03_EXAM_BLUEPRINT,
    M04_GEN_STANDARD,
    M05_GEN_HARD,
    M06_BLIND_SOLVE,
    M07_DISTRACTOR_CHECK,
    M08_DUPLICATE_SCOPE_CHECK,
    M09_SURGICAL_REPAIR,
    M10_SCOPED_PATCH,
    M11_FLEXIBLE_CHAT,
    CircuitBreaker,
    FixedTaskRouter,
    get_provider_capabilities,
    get_role_routing_matrix,
    reset_shared_circuit_breaker,
)
from mach_backend.ai_safety import CostTracker
from mach_backend.deepseek_model import (
    DEEPSEEK_BASE_URL,
    DEEPSEEK_MODELS,
    FLASH_ONLY_MODEL,
    DeepSeekModel,
    deepseek_routes,
    is_reasoning_model,
)
from mach_backend.gemini_model import (
    GEMINI_FALLBACK_MODELS,
    GeminiKeyPool,
    GeminiModel,
)
from mach_backend.poc_connections import _probe_deepseek_health
from mach_backend.poc_connections import test_single_provider as check_single_provider
from mach_backend.poc_matrix import RunLog
from mach_backend.poc_policy import CallBudget
from mach_backend.workspace_agent import MANAGED_GENERATION_ORDER, _make_gemini_key_pool

ORIGIN = {"Origin": "http://testserver"}


def _tiny_png_data_url() -> str:
    buf = io.BytesIO()
    Image.new("RGB", (16, 16), "white").save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def test_role_routing_matrix_and_four_tier_order_in_local_and_shared_modes():
    matrix = get_role_routing_matrix()
    assert matrix["priorityOrder"] == ["agy", "deepseek", "gemini", "ollama"]
    roles = matrix["roles"]
    assert set(roles) == {
        CAPABILITY_CHAT,
        CAPABILITY_GENERATE,
        CAPABILITY_PATCH,
        CAPABILITY_BLIND_SOLVE,
        CAPABILITY_VISION_OCR,
    }
    for role_name, info in roles.items():
        assert info["requiredCapability"] == role_name
        assert info["preferredProvider"]
        assert info["preferredModel"]
        assert info["fallbackChain"]
        assert info["inputModalities"]
        assert info["rationale"]
    assert roles[CAPABILITY_VISION_OCR]["inputModalities"] == ["image", "pdf"]
    assert "agy" in roles[CAPABILITY_VISION_OCR]["excludedProviders"]
    assert "deepseek_chat" in roles[CAPABILITY_VISION_OCR]["excludedProviders"]

    caps = get_provider_capabilities()
    assert caps["agy_fast"]["visionSupported"] is False
    assert caps["deepseek_chat"]["visionSupported"] is False
    assert caps["gemini_flash"]["visionSupported"] is True
    assert caps["ollama_vision"]["visionSupported"] is True

    providers = {
        "ollama": lambda *_: {},
        "gemini_flash": lambda *_: {},
        "gemini_pro": lambda *_: {},
        "gemini_hydrogen": lambda *_: {},
        "gateway_cross": lambda *_: {},
        "deepseek_reasoner": lambda *_: {},
        "deepseek_chat": lambda *_: {},
        "agy_fast": lambda *_: {},
        "agy_orchestrator": lambda *_: {},
        "ollama_vision": lambda *_: {},
    }
    for shared_server in (False, True):
        router = FixedTaskRouter(providers, shared_server=shared_server)
        for task in (
            M02_SOURCE_INDEX,
            M03_EXAM_BLUEPRINT,
            M04_GEN_STANDARD,
            M05_GEN_HARD,
            M07_DISTRACTOR_CHECK,
            M08_DUPLICATE_SCOPE_CHECK,
            M09_SURGICAL_REPAIR,
            M10_SCOPED_PATCH,
            M11_FLEXIBLE_CHAT,
        ):
            for preset in ("fast", "standard", "deep", "extended"):
                chain = router.candidate_chain(task, time_preset=preset)
                agy_idx = max(chain.index("agy_fast"), chain.index("agy_orchestrator"))
                ds_idx = min(chain.index("deepseek_chat"), chain.index("deepseek_reasoner"))
                ds_end = max(chain.index("deepseek_chat"), chain.index("deepseek_reasoner"))
                gem_idx = min(
                    chain.index("gemini_flash"),
                    chain.index("gemini_pro"),
                    chain.index("gemini_hydrogen"),
                )
                assert agy_idx < ds_idx
                assert ds_end < gem_idx
                assert chain[-1] == "ollama"

        blind_from_agy = router.candidate_chain(M06_BLIND_SOLVE, generator_family="agy_fast")
        assert not any(name.startswith(("agy", "gemini")) for name in blind_from_agy)
        assert blind_from_agy[:2] == ["deepseek_chat", "deepseek_reasoner"]

        blind_from_ds = router.candidate_chain(M06_BLIND_SOLVE, generator_family="deepseek_chat")
        assert not any(name.startswith("deepseek") for name in blind_from_ds)
        assert blind_from_ds[0] == "agy_orchestrator"

        # Không hồi sinh "ollama" khi đã bị loại bởi kiểm chéo họ M06.
        blind_from_ollama = router.candidate_chain(M06_BLIND_SOLVE, generator_family="ollama")
        assert "ollama" not in blind_from_ollama

    assert MANAGED_GENERATION_ORDER == (
        "agy_fast",
        "agy_orchestrator",
        "deepseek_chat",
        "deepseek_reasoner",
        "gemini_flash",
        "gateway_cross",
        "ollama",
    )

    # Bảo toàn override provider_order tường minh cho tác vụ văn bản.
    called_override: list[str] = []

    def mk_stub(name: str):
        async def _fn(_purpose, _body):
            called_override.append(name)
            return {"content": "{}", "model": name}

        return _fn

    override_router = FixedTaskRouter({k: mk_stub(k) for k in ("agy", "deepseek_chat", "ollama")})
    res_override = asyncio.run(
        override_router(
            "chat",
            {"messages": []},
            provider_order=("deepseek_chat", "agy"),
        )
    )
    assert res_override["providerFamily"] == "deepseek_chat"
    assert called_override == ["deepseek_chat"]

    # Không hồi sinh "ollama" khi bị provider_capabilities hoặc M06(ollama) loại.
    cap_filtered_router = FixedTaskRouter(
        {"agy": mk_stub("agy"), "ollama": mk_stub("ollama")},
        provider_capabilities={"ollama": ()},
    )
    assert "ollama" not in cap_filtered_router.candidate_chain(M11_FLEXIBLE_CHAT)
    no_ollama_blind = FixedTaskRouter(
        {
            "agy": mk_stub("agy"),
            "deepseek_chat": mk_stub("deepseek_chat"),
            "ollama": mk_stub("ollama"),
        }
    )
    no_ollama_blind_chain = no_ollama_blind.candidate_chain(
        M06_BLIND_SOLVE, generator_family="ollama"
    )
    assert "ollama" not in no_ollama_blind_chain
    assert [name for name in no_ollama_blind_chain if name in no_ollama_blind.providers] == [
        "agy",
        "deepseek_chat",
    ]


def test_m01_ocr_and_document_calls_strictly_exclude_text_only_providers():
    called: list[str] = []

    def mk_forbidden(name: str):
        async def _fn(_purpose, _body):
            called.append(name)
            raise AssertionError(f"Không được điều phối OCR/tài liệu sang kênh văn bản {name}!")

        return _fn

    async def ok_gemini(_purpose, _body):
        called.append("gemini_flash")
        return {"content": '{"pages":[{"number":1,"text":"OK","uncertain":false}],"notes":""}'}

    async def ok_ollama_vision(_purpose, _body):
        called.append("ollama_vision")
        return {"content": '{"pages":[{"number":1,"text":"VL","uncertain":false}],"notes":""}'}

    text_only_router = FixedTaskRouter(
        {
            "agy": mk_forbidden("agy"),
            "agy_fast": mk_forbidden("agy_fast"),
            "agy_orchestrator": mk_forbidden("agy_orchestrator"),
            "deepseek_chat": mk_forbidden("deepseek_chat"),
            "deepseek_reasoner": mk_forbidden("deepseek_reasoner"),
            "gateway_cross": mk_forbidden("gateway_cross"),
            "ollama": mk_forbidden("ollama"),
        }
    )
    ocr_candidates = text_only_router.candidate_chain(M01_OCR)
    assert ocr_candidates == [
        "gemini_hydrogen",
        "gemini_pro",
        "gemini_flash",
        "ollama_vision",
    ]
    assert [name for name in ocr_candidates if name in text_only_router.providers] == []
    with pytest.raises(AIError) as no_vision_err:
        asyncio.run(
            text_only_router(
                "source_ocr",
                {"document": {"mimeType": "image/png", "data": "ZmFrZQ=="}},
            )
        )
    assert no_vision_err.value.code == "provider_unconfigured"
    assert called == []

    # Ngay cả khi matrix_import mang document ảnh/PDF hoặc provider_order cố chèn AGY/DeepSeek,
    # bộ lọc năng lực vẫn chỉ cho phép gemini_* và ollama_vision.
    mixed_router = FixedTaskRouter(
        {
            "agy": mk_forbidden("agy"),
            "deepseek_chat": mk_forbidden("deepseek_chat"),
            "ollama": mk_forbidden("ollama"),
            "gemini_flash": ok_gemini,
            "ollama_vision": ok_ollama_vision,
        }
    )
    ocr_chain = mixed_router.candidate_chain(M01_OCR)
    assert ocr_chain == ["gemini_flash", "ollama_vision"]
    doc_matrix_res = asyncio.run(
        mixed_router(
            "matrix_import",
            {"document": {"mimeType": "image/jpeg", "data": "ZmFrZQ=="}},
            provider_order=("agy", "deepseek_chat", "gemini_flash", "ollama_vision"),
        )
    )
    assert doc_matrix_res["providerFamily"] == "gemini_flash"
    assert called == ["gemini_flash"]


def test_failover_403_429_timeout_absent_ollama_and_mid_session_role_switch():
    # 1. Failover chuỗi 403 -> 429 -> timeout -> ollama cho các vai trò văn bản
    attempts: list[str] = []

    async def fail_403(_p, _b):
        attempts.append("agy")
        raise AIError("provider_auth", "403 Forbidden sk-leak-test-00001", http_status=403)

    async def fail_429(_p, _b):
        attempts.append("deepseek_chat")
        raise AIError("provider_quota", "429 Rate Limit", http_status=429)

    async def fail_timeout(_p, _b):
        attempts.append("gemini_flash")
        await asyncio.Event().wait()

    async def ok_ollama(_p, _b):
        attempts.append("ollama")
        return {"content": '{"message":"Offline OK"}', "model": "qwen3:8b"}

    budget_tick = iter([10.0, 0.05, 0.05, 0.05, 0.05, 0.05])
    router = FixedTaskRouter(
        {
            "agy": fail_403,
            "deepseek_chat": fail_429,
            "gemini_flash": fail_timeout,
            "ollama": ok_ollama,
        }
    )
    res = asyncio.run(
        router(
            "chat",
            {"messages": []},
            remaining_time=lambda: next(budget_tick, 1.0),
        )
    )
    assert attempts == ["agy", "deepseek_chat", "gemini_flash", "ollama"]
    assert res["providerFamily"] == "ollama"
    assert res["fallbackFrom"] == "agy"
    assert "sk-leak-test-00001" not in (res.get("fallbackReason") or "")

    # 2. Khi không có Ollama và mọi kênh từ xa đều lỗi -> báo lỗi sạch đã redact
    no_ollama_router = FixedTaskRouter(
        {"agy": fail_403, "deepseek_chat": fail_429},
    )
    with pytest.raises(AIError) as no_oll_err:
        asyncio.run(no_ollama_router("generate_questions", {"messages": []}))
    assert no_oll_err.value.code in {"provider_auth", "provider_quota"}

    # 3. Lỗi giữa phiên (call #1 OK, call #2 primary hỏng) -> chuyển sang backup hợp lệ
    state = {"fail_primary": False}

    def mk_role_provider(name: str, *, fail_when_switched: bool = False):
        async def _fn(_p, _b):
            if fail_when_switched and state["fail_primary"]:
                raise AIError("provider_quota", f"{name} 429 giữa phiên", http_status=429)
            return {"content": f'{{"ok":"{name}"}}', "model": name}

        return _fn

    role_cases = [
        ("chat", {}, "agy", "deepseek_chat", ""),
        ("generate_questions", {}, "agy", "deepseek_chat", ""),
        ("scoped_patch", {}, "agy", "deepseek_chat", ""),
        ("solve_blind", {}, "deepseek_chat", "gateway_cross", "agy"),
        (
            "source_ocr",
            {"document": {"mimeType": "image/png", "data": "ZmFrZQ=="}},
            "gemini_flash",
            "ollama_vision",
            "",
        ),
    ]
    for purpose, body, primary, expected_backup, gen_family in role_cases:
        state["fail_primary"] = False
        cb = CircuitBreaker()
        role_router = FixedTaskRouter(
            {
                "agy": mk_role_provider("agy", fail_when_switched=(primary == "agy")),
                "deepseek_chat": mk_role_provider(
                    "deepseek_chat", fail_when_switched=(primary == "deepseek_chat")
                ),
                "gemini_flash": mk_role_provider(
                    "gemini_flash", fail_when_switched=(primary == "gemini_flash")
                ),
                "gateway_cross": mk_role_provider("gateway_cross"),
                "ollama_vision": mk_role_provider("ollama_vision"),
                "ollama": mk_role_provider("ollama"),
            },
            circuit_breaker=cb,
        )
        first = asyncio.run(
            role_router(purpose, {**body, "forceFresh": True}, generator_family=gen_family)
        )
        assert first["providerFamily"] == primary

        state["fail_primary"] = True
        second = asyncio.run(
            role_router(purpose, {**body, "forceFresh": True}, generator_family=gen_family)
        )
        assert second["providerFamily"] == expected_backup
        assert second["fallbackFrom"] == primary
        assert cb.is_open(primary) is True


def test_gemini_rotates_all_keys_on_same_model_before_downgrading(tmp_path, monkeypatch):
    top, middle, _floor = GEMINI_FALLBACK_MODELS
    k1 = "AIza.fixture-rpm-key-0001"
    k2 = "AIza.fixture-rpm-key-0002"
    k3 = "AIza.fixture-rpm-key-0003"

    default_pool = _make_gemini_key_pool(k1, k2, (k3,))
    assert default_pool.cooldown_seconds == 60.0

    now = [200.0]
    monkeypatch.setattr(gemini_model, "_GEMINI_RPM", 4)
    monkeypatch.setattr(gemini_model, "_GEMINI_REQUEST_TIMES", {})
    monkeypatch.setattr(
        gemini_model,
        "time",
        SimpleNamespace(monotonic=lambda: now[0], perf_counter=lambda: now[0]),
    )

    seen: list[tuple[str, str]] = []

    def respond(request: httpx.Request) -> httpx.Response:
        model = json.loads(request.content)["model"]
        key = request.headers["authorization"][7:]
        seen.append((model, key))
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "finish_reason": "stop",
                        "message": {"role": "assistant", "content": f"ok:{model}"},
                    }
                ]
            },
        )

    async def run_calls():
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            model = GeminiModel(
                client,
                k1,
                RunLog(tmp_path / "gemini-rpm"),
                model=top,
                key_pool=default_pool,
                budget=CallBudget(max_calls=30, seconds=120),
            )
            results = []
            # 12 lượt gọi trong 1 phút -> dùng đủ 4*3=12 lượt TOP trước khi hạ xuống MIDDLE
            for _ in range(13):
                results.append(await model("agent", {"messages": []}))
            return results

    outcomes = asyncio.run(run_calls())
    assert [m for m, _ in seen[:12]] == [top] * 12
    assert [k for _, k in seen[:12]] == [k1] * 4 + [k2] * 4 + [k3] * 4
    assert seen[12] == (middle, k1)
    assert outcomes[4]["model"] == top
    assert outcomes[8]["model"] == top
    assert outcomes[12]["model"] == middle

    # Kiểm tra cả stream_chat và _probe_gemini cũng xoay đủ khóa trước khi hạ model
    monkeypatch.setattr(gemini_model, "_GEMINI_REQUEST_TIMES", {})
    stream_seen: list[tuple[str, str]] = []

    def respond_stream(request: httpx.Request) -> httpx.Response:
        model = request.url.path.rsplit("/", 1)[-1].split(":")[0]
        key = request.headers["x-goog-api-key"]
        stream_seen.append((model, key))
        chunk = {"candidates": [{"content": {"parts": [{"text": "OK"}]}}]}
        return httpx.Response(200, text="data: " + json.dumps(chunk) + "\n\n")

    async def run_stream():
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond_stream)) as client:
            model = GeminiModel(
                client,
                k1,
                RunLog(tmp_path / "gemini-stream-rpm"),
                model=top,
                key_pool=GeminiKeyPool(k1, k2, cooldown_seconds=60.0),
                budget=CallBudget(max_calls=12, seconds=120),
            )
            for _ in range(4):
                _ = [ev async for ev in model.stream_chat([])]
            events_5 = [ev async for ev in model.stream_chat([])]
            return events_5[-1]

    fifth_done = asyncio.run(run_stream())
    assert stream_seen == [(top, k1)] * 4 + [(top, k2)]
    assert fifth_done["model"] == top

    # Kiểm tra test_single_provider('gemini', testChat=True) xoay sang K2 trên cùng TOP
    monkeypatch.setattr(gemini_model, "_GEMINI_REQUEST_TIMES", {})
    probe_seen: list[tuple[str, str]] = []

    def respond_probe(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        key = request.headers["authorization"][7:]
        probe_seen.append((body["model"], key))
        return httpx.Response(200, json={"choices": [{"message": {"content": "OK"}}]})

    async def run_probe():
        for _ in range(4):
            await gemini_model.wait_for_gemini_request(top, remaining=5.0, key=k1)
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond_probe)) as client:
            return await check_single_provider(
                "gemini",
                {"gemini": {"model": top, "key": k1, "backupKey": k2}},
                None,
                {"testChat": True},
                client=client,
            )

    probe_res = asyncio.run(run_probe())
    assert probe_res["ok"] is True
    assert probe_res["checkedModel"] == top
    assert probe_res["keySlot"] == 2
    assert probe_seen == [(top, k2)]


def test_deepseek_v41_flash_official_v4_pro_reasoning_and_served_model_capture(tmp_path):
    assert "deepseek-v4.1-flash" in DEEPSEEK_MODELS
    assert "deepseek-v4-flash" in DEEPSEEK_MODELS
    assert "deepseek-flash" in DEEPSEEK_MODELS
    assert is_reasoning_model("deepseek-reasoner") is True
    assert is_reasoning_model("deepseek-v4-pro") is True
    assert is_reasoning_model("deepseek-v4.1-flash") is False

    tracker = CostTracker(session_limit_usd=2.0, total_limit_usd=5.0)
    assert tracker.record_usage("deepseek-v4.1-flash", 1_000_000, 0) == pytest.approx(0.14)
    assert tracker.record_usage("deepseek-flash", 1_000_000, 0) == pytest.approx(0.14)
    assert tracker.record_usage("deepseek-v4-flash", 1_000_000, 0) == pytest.approx(0.14)

    ds_key = "sk-deepseek-be05-secret-0001"
    events: list[dict] = []
    log = RunLog(tmp_path / "ds-official", on_event=events.append)
    seen_payloads: list[dict] = []

    def respond(request: httpx.Request) -> httpx.Response:
        if request.method == "GET" and request.url.path.endswith("/models"):
            return httpx.Response(
                200,
                json={"data": [{"id": "deepseek-v4.1-flash"}, {"id": "deepseek-v4-pro"}]},
            )
        body = json.loads(request.content)
        seen_payloads.append(body)
        if body.get("stream"):
            sse = (
                'data: {"model":"deepseek-v4.1-flash-0528",'
                '"choices":[{"delta":{"content":"Xin chào "}}]}\n\n'
                'data: {"model":"deepseek-v4.1-flash-0528",'
                '"choices":[{"delta":{"content":"thầy cô"}}],'
                '"usage":{"prompt_tokens":100,"completion_tokens":20}}\n\n'
                "data: [DONE]\n\n"
            )
            return httpx.Response(200, text=sse)
        if body["model"] == "deepseek-v4-pro":
            return httpx.Response(
                200,
                json={
                    "model": "deepseek-v4-pro-2026",
                    "choices": [
                        {
                            "finish_reason": "stop",
                            "message": {
                                "role": "assistant",
                                "reasoning_content": "Kiểm tra suy luận.",
                                "content": '{"action":"finish_exam","arguments":{}}',
                            },
                        }
                    ],
                    "usage": {"prompt_tokens": 500, "completion_tokens": 200},
                },
            )
        return httpx.Response(
            200,
            json={
                "model": "deepseek-v4.1-flash-0528",
                "choices": [
                    {
                        "finish_reason": "stop",
                        "message": {"role": "assistant", "content": '{"message":"OK"}'},
                    }
                ],
                "usage": {"prompt_tokens": 1000, "completion_tokens": 500},
            },
        )

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            # 1. Official DeepSeek chấp nhận deepseek-v4.1-flash không báo unsupported_model
            flash_model = DeepSeekModel(
                client,
                ds_key,
                log,
                model="deepseek-v4.1-flash",
                base_url=DEEPSEEK_BASE_URL,
                cost_tracker=tracker,
            )
            res_flash = await flash_model("chat", {"messages": [{"role": "user", "content": "Hi"}]})
            stream_events = [
                ev async for ev in flash_model.stream_chat([{"role": "user", "content": "Hi"}])
            ]

            # 2. deepseek-v4-pro là reasoning model (không temperature, structured tools)
            pro_model = DeepSeekModel(
                client,
                ds_key,
                log,
                model="deepseek-v4-pro",
                base_url=DEEPSEEK_BASE_URL,
                cost_tracker=tracker,
            )
            res_pro = await pro_model(
                "agent",
                {
                    "messages": [{"role": "user", "content": "Kiểm tra"}],
                    "tools": [
                        {
                            "function": {
                                "name": "finish_exam",
                                "parameters": {"type": "object", "properties": {}},
                            }
                        }
                    ],
                },
            )

            probe_models = await _probe_deepseek_health(
                {
                    "dsKey": ds_key,
                    "dsUrl": DEEPSEEK_BASE_URL,
                    "dsModel": "deepseek-v4.1-flash",
                    "dsSpentSession": 0.0,
                    "dsSpentTotal": 0.0,
                },
                client,
                [ds_key],
            )
            probe_chat = await _probe_deepseek_health(
                {
                    "dsKey": ds_key,
                    "dsUrl": DEEPSEEK_BASE_URL,
                    "dsModel": "deepseek-v4.1-flash",
                    "dsSpentSession": 0.0,
                    "dsSpentTotal": 0.0,
                },
                client,
                [ds_key],
                payload={"testChat": True},
            )
            return res_flash, stream_events[-1], res_pro, probe_models, probe_chat

    res_flash, stream_done, res_pro, probe_models, probe_chat = asyncio.run(run())
    assert res_flash["model"] == "deepseek-v4.1-flash-0528"
    assert res_flash["requestedModel"] == "deepseek-v4.1-flash"
    assert stream_done["model"] == "deepseek-v4.1-flash-0528"
    assert res_pro["model"] == "deepseek-v4-pro-2026"
    assert res_pro["tool_calls"][0]["function"]["name"] == "finish_exam"
    assert "temperature" not in seen_payloads[2]
    assert probe_models["availableModels"] == ["deepseek-v4.1-flash", "deepseek-v4-pro"]
    assert probe_models["servedModel"] == "deepseek-v4.1-flash"
    assert probe_chat["servedModel"] == "deepseek-v4.1-flash-0528"
    model_ends = [e for e in events if e["event"] == "model_end"]
    assert model_ends[0]["model"] == "deepseek-v4.1-flash-0528"
    assert model_ends[0]["requestedModel"] == "deepseek-v4.1-flash"
    assert all(ds_key not in p.read_text(encoding="utf-8") for p in log.directory.glob("*"))


def test_document_model_routes_via_router_checks_ollama_show_and_redacts_secrets(
    tmp_path, monkeypatch
):
    reset_shared_circuit_breaker()
    g_key1 = "AQ.secret_ocr_primary_0001"
    g_key2 = "AIzaSecretOcrBackup00020003"
    ds_key = "sk-secret-ocr-deepseek-0004"

    show_models_checked: list[str] = []
    vision_calls: list[str] = []
    real_async_client = httpx.AsyncClient

    def respond(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if url == "http://127.0.0.1:11434/api/tags":
            return httpx.Response(
                200,
                json={"models": [{"name": "qwen3:8b"}, {"name": "custom-ocr:7b"}]},
            )
        if url == "http://127.0.0.1:11434/api/show":
            model_name = json.loads(request.content)["model"]
            show_models_checked.append(model_name)
            caps = ["completion", "vision"] if model_name == "custom-ocr:7b" else ["completion"]
            return httpx.Response(200, json={"capabilities": caps})
        if "generativelanguage.googleapis.com" in url:
            return httpx.Response(
                429,
                json={"error": {"message": f"Quota exhausted for {g_key1} {g_key2} {ds_key}"}},
            )
        return httpx.Response(404)

    async def fake_vision_ocr(self, images_b64, _prompt, model=None, base_url=None):
        vision_calls.append(self.model)
        assert len(images_b64) == 1
        return {
            "content": "Nội dung ảnh $a^2 + b^2 = c^2$",
            "model": self.model,
            "provider": "ollama",
        }

    def fake_async_client(**kwargs):
        return real_async_client(
            **{k: v for k, v in kwargs.items() if k != "transport"},
            transport=httpx.MockTransport(respond),
        )

    monkeypatch.delenv("MACH_VISION_MODEL", raising=False)
    monkeypatch.setattr(local_workspace.httpx, "AsyncClient", fake_async_client)
    monkeypatch.setattr(local_workspace.LocalModel, "vision_ocr", fake_vision_ocr)

    app = local_workspace.create_app(tmp_path / "ocr-app")
    with TestClient(app, headers=ORIGIN) as client:
        client.post(
            "/api/config",
            json={
                "saveLocally": False,
                "gemini": {
                    "key": g_key1,
                    "backupKey": g_key2,
                    "freeTierConfirmed": True,
                },
                "deepseek": {"key": ds_key},
                "ollama": {"model": "qwen3:8b"},
                "fixedRouter": {"enabled": True},
            },
        ).raise_for_status()
        client.put(
            "/api/kv",
            json={"key": "file:img_doc", "value": _tiny_png_data_url()},
            headers={**ORIGIN, "If-Match": "0"},
        ).raise_for_status()
        res = client.post(
            "/api/ocr",
            json={"fileId": "img_doc", "name": "de-thi.png", "page": 1, "consent": True},
        )
        assert res.status_code == 200, res.text
        body = res.json()
        assert "$a^2 + b^2 = c^2$" in body["text"]
        assert body["sentToAI"] is True

    assert "qwen3:8b" in show_models_checked
    assert "custom-ocr:7b" in show_models_checked
    assert vision_calls == ["custom-ocr:7b"]

    doc_logs = list((tmp_path / "ocr-app" / "document-logs").rglob("events.jsonl"))
    assert doc_logs, "document_model phải ghi trace điều phối qua FixedTaskRouter."
    trace_lines = [
        json.loads(line)
        for line in doc_logs[0].read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    events_by_type = [row["event"] for row in trace_lines]
    assert "router_fallback" in events_by_type
    assert "router_decision" in events_by_type
    fallbacks = [row for row in trace_lines if row["event"] == "router_fallback"]
    assert fallbacks[0]["fromFamily"] == "gemini_flash"
    assert fallbacks[0]["toFamily"] == "ollama_vision"
    decisions = [row for row in trace_lines if row["event"] == "router_decision"]
    assert decisions[-1]["providerFamily"] == "ollama_vision"
    assert all(
        row.get("providerFamily") not in {"agy", "deepseek_chat", "deepseek_reasoner"}
        for row in trace_lines
    )

    all_log_text = "\n".join(
        p.read_text(encoding="utf-8", errors="replace")
        for p in (tmp_path / "ocr-app" / "document-logs").rglob("*")
        if p.is_file()
    )
    for secret in (g_key1, g_key2, ds_key):
        assert secret not in all_log_text
        assert secret not in res.text
    reset_shared_circuit_breaker()


@pytest.mark.parametrize("status", [404, 429])
def test_flash_only_does_not_retry_another_deepseek_model(tmp_path, status):
    from mach_backend.poc_connections import hydrate_provider_from_secrets_env

    env_file = tmp_path / "keys.env"
    env_file.write_text(
        "AI_GATEWAY_API_KEY=sk-fake-flash-only-0001\n"
        "AI_GATEWAY_BASE_URL=https://gateway.example.test/v1\n"
        f"AI_GATEWAY_FAST_MODEL={FLASH_ONLY_MODEL}\n",
        encoding="utf-8",
    )
    profile = local_workspace.create_app(tmp_path).state.provider
    assert hydrate_provider_from_secrets_env(profile, env_file)
    assert profile.deepseek_reasoner_model == FLASH_ONLY_MODEL
    assert deepseek_routes(profile) == {"deepseek_chat": FLASH_ONLY_MODEL}
    seen = []

    def respond(request):
        seen.append(json.loads(request.content)["model"])
        return httpx.Response(status, json={"error": {"message": "unavailable"}})

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            model = DeepSeekModel(
                client,
                "test-flash-only-key",
                RunLog(tmp_path / "flash"),
                model=FLASH_ONLY_MODEL,
                backup_models=("deepseek-v4-pro",),
            )
            messages = [{"role": "user", "content": "2+3"}]
            with pytest.raises(AIError):
                await model("chat", {"messages": messages})
            assert seen == [FLASH_ONLY_MODEL]
            with pytest.raises(AIError):
                async for _ in model.stream_chat(messages, model="deepseek-v4-pro"):
                    pass
            assert seen == [FLASH_ONLY_MODEL, FLASH_ONLY_MODEL]

    asyncio.run(run())


def test_non_secret_local_agy_cli_detection_probe(tmp_path, monkeypatch):
    # 1. Đầu dò thật không ép phải có sẵn agy trên máy/CI
    real_detected = agy_cli_model.detect_agy_cli("")
    assert real_detected is None or (
        isinstance(real_detected, str)
        and os.path.basename(real_detected).casefold().startswith("agy")
    )

    # 2. Khi máy/CI không cài agy và không có trong PATH -> trả về None sạch sẽ
    empty_dir = tmp_path / "empty-env"
    empty_dir.mkdir()
    monkeypatch.setattr(agy_cli_model, "_AGY_DETECT_CACHE", None)
    monkeypatch.delenv("AGY_CLI_PATH", raising=False)
    monkeypatch.delenv("ANTIGRAVITY_CLI_PATH", raising=False)
    monkeypatch.setenv("LOCALAPPDATA", str(empty_dir))
    monkeypatch.setenv("APPDATA", str(empty_dir))
    monkeypatch.setenv("ProgramFiles", str(empty_dir))
    monkeypatch.setenv("ProgramFiles(x86)", str(empty_dir))
    monkeypatch.setattr(agy_cli_model.shutil, "which", lambda _name: None)
    monkeypatch.setattr(agy_cli_model, "_windows_registry_agy_candidates", lambda: [])
    monkeypatch.setattr(agy_cli_model.Path, "home", classmethod(lambda cls: empty_dir))
    assert agy_cli_model.detect_agy_cli("") is None

    # 3. Ca dương tính: có file thực thi agy giả lập qua đường dẫn tùy chỉnh hoặc PATH
    fake_bin = tmp_path / ("agy.cmd" if os.name == "nt" else "agy")
    fake_bin.write_text("@echo off\n", encoding="utf-8")
    detected_custom = agy_cli_model.detect_agy_cli(str(fake_bin))
    assert isinstance(detected_custom, str)
    assert os.path.basename(detected_custom).casefold().startswith("agy")

    monkeypatch.setattr(agy_cli_model, "_AGY_DETECT_CACHE", None)
    monkeypatch.setattr(agy_cli_model.shutil, "which", lambda _name: str(fake_bin))
    detected_path = agy_cli_model.detect_agy_cli("")
    assert isinstance(detected_path, str)
    assert os.path.basename(detected_path).casefold().startswith("agy")
