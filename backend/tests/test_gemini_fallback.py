"""429 giả lập: đổi key trước model, vẫn cùng ngân sách và không đổi bộ kiểm."""

import asyncio
import base64
import io
import json
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient
from PIL import Image
from test_local_workspace import AgentModelFixture, generate
from test_local_workspace import workspace as workspace

from mach_backend import gemini_model
from mach_backend.ai_contract import AIError
from mach_backend.gemini_model import (
    DEFAULT_MAX_CALLS,
    GEMINI_ENDPOINT,
    GEMINI_FALLBACK_MODELS,
    GEMINI_MODEL,
    GEMINI_MODELS,
    VERTEX_EXPRESS_BASE,
    GeminiKeyPool,
    GeminiModel,
)
from mach_backend.local_workspace import create_app
from mach_backend.matrix_agent import MixedContentReviews
from mach_backend.matrix_import import read_matrix
from mach_backend.mixed_questions import MixedDraftBatch
from mach_backend.poc_matrix import RunLog
from mach_backend.poc_policy import CallBudget

KEY, BACKUP = "fake-primary-model-fallback", "fake-backup-model-fallback"
TOP, MIDDLE, FLOOR = GEMINI_FALLBACK_MODELS


def response(status=200):
    return httpx.Response(
        status,
        json={
            "choices": [
                {"finish_reason": "stop", "message": {"role": "assistant", "content": "Fixture"}}
            ],
            "usage": {KEY: BACKUP},
        }
        if status == 200
        else {"error": {"message": "Fixture " + KEY + " " + BACKUP}},
    )


def test_quota_is_per_model_and_shared_by_generator_and_reviewer(tmp_path):
    pool, budget, seen, observed = GeminiKeyPool(KEY, BACKUP), CallBudget(8, 30), [], []
    log = RunLog(tmp_path / "run", on_event=observed.append)

    def respond(request):
        model = json.loads(request.content)["model"]
        seen.append((model, pool.keys.index(request.headers["authorization"][7:])))
        return response(429 if model == TOP else 200)

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            generator = GeminiModel(client, KEY, log, key_pool=pool, budget=budget, model=TOP)
            reviewer = GeminiModel(client, KEY, log, key_pool=pool, budget=budget, model=TOP)
            for model in (generator, reviewer):
                assert (await model("agent", {"messages": []}))["content"] == "Fixture"

    asyncio.run(run())
    assert [model for model, _ in seen] == [
        TOP,
        TOP,
        MIDDLE,
        MIDDLE,
    ]
    assert seen[0][1] != seen[1][1] and budget.calls == 4
    assert any(
        row["event"] == "provider_model_switch" and row["toModel"] == MIDDLE for row in observed
    )
    assert log.calls[-1]["model"] == MIDDLE
    assert all(
        KEY not in file.read_text(encoding="utf-8")
        and BACKUP not in file.read_text(encoding="utf-8")
        for file in log.directory.glob("*")
    )


@pytest.mark.parametrize(
    "auto,budget_limit,expected,code",
    [(True, 8, 6, "provider_quota"), (False, 8, 2, "provider_quota"), (True, 2, 2, "call_budget")],
)
def test_all_models_exhausted_or_budget_stops_without_looping(
    tmp_path, auto, budget_limit, expected, code
):
    budget, seen = CallBudget(budget_limit, 30), []

    def respond(request):
        seen.append(json.loads(request.content)["model"])
        return response(429)

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            await GeminiModel(
                client,
                KEY,
                RunLog(tmp_path / "run"),
                key_pool=GeminiKeyPool(KEY, BACKUP),
                budget=budget,
                model=TOP,
                auto_fallback=auto,
            )("agent", {"messages": []})

    with pytest.raises(AIError) as error:
        asyncio.run(run())
    assert error.value.code == code and len(seen) == expected and budget.calls == expected
    if budget_limit == 2:
        assert seen == [TOP, TOP]
    else:
        assert seen == [model for model in GEMINI_FALLBACK_MODELS for _ in range(2)][:expected]


def test_short_budget_stays_on_highest_tier_until_eligible_keys_are_tried(tmp_path):
    seen = []

    def respond(request):
        model = json.loads(request.content)["model"]
        seen.append(model)
        return response(200 if model == FLOOR else 429)

    async def run():
        keys = [f"AIza.fixture-budget-slot-{number}" for number in range(6)]
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            model = GeminiModel(
                client,
                keys[0],
                RunLog(tmp_path / "run"),
                model=TOP,
                key_pool=GeminiKeyPool.from_keys(keys),
                budget=CallBudget(4, 30),
            )
            return await model("agent", {"messages": []})

    with pytest.raises(AIError) as failure:
        asyncio.run(run())
    assert failure.value.code == "call_budget"
    assert seen == [TOP] * 4


@pytest.mark.parametrize("status", [400, 403, 503])
def test_other_failures_do_not_switch_models(tmp_path, status):
    seen = []

    def respond(request):
        seen.append(json.loads(request.content)["model"])
        return response(status)

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            await GeminiModel(client, KEY, RunLog(tmp_path / "run"))("agent", {"messages": []})

    with pytest.raises(AIError):
        asyncio.run(run())
    assert seen == [GEMINI_MODEL]


@pytest.mark.parametrize("stream", [False, True])
def test_ai_studio_keys_try_same_model_before_downgrading(tmp_path, monkeypatch, stream):
    monkeypatch.delenv("MACH_GEMINI_VERTEX_EXPRESS", raising=False)
    primary, backup = "AQ.fixture-primary-ai-studio", "AQ.fixture-backup-ai-studio"
    seen = []

    def respond(request):
        assert request.url.host == "generativelanguage.googleapis.com"
        if stream:
            model = request.url.path.rsplit("/", 1)[-1].split(":")[0]
            key = request.headers["x-goog-api-key"]
        else:
            model = json.loads(request.content)["model"]
            key = request.headers["authorization"][7:]
        seen.append((model, key))
        if model == TOP:
            return response(503 if key == primary else 429)
        if not stream:
            return response()
        chunk = {"candidates": [{"content": {"parts": [{"text": "Fixture"}]}}]}
        return httpx.Response(200, text="data: " + json.dumps(chunk) + "\n\n")

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            model = GeminiModel(
                client,
                primary,
                RunLog(tmp_path / "run"),
                model=TOP,
                key_pool=GeminiKeyPool(primary, backup),
            )
            if stream:
                events = [event async for event in model.stream_chat([])]
                assert events[-1]["text"] == "Fixture" and events[-1]["model"] == MIDDLE
            else:
                assert (await model("agent", {"messages": []}))["model"] == MIDDLE

    asyncio.run(run())
    assert seen == [(TOP, primary), (TOP, backup), (MIDDLE, primary)]


def test_gemini_request_limit_is_shared_and_respects_deadline(monkeypatch):
    now = 100.0
    pauses = []

    async def sleep(seconds):
        nonlocal now
        pauses.append(seconds)
        now += seconds

    monkeypatch.setattr(gemini_model, "_GEMINI_RPM", 4)
    monkeypatch.setattr(gemini_model, "_GEMINI_REQUEST_TIMES", {})
    monkeypatch.setattr(gemini_model, "time", SimpleNamespace(monotonic=lambda: now))
    monkeypatch.setattr(gemini_model.asyncio, "sleep", sleep)

    async def run():
        for _ in range(4):
            await gemini_model.wait_for_gemini_request(TOP, remaining=5)
        await gemini_model.wait_for_gemini_request(MIDDLE, remaining=5)
        with pytest.raises(AIError) as error:
            await gemini_model.wait_for_gemini_request(TOP, remaining=5)
        assert error.value.code == "provider_rate_wait"
        await gemini_model.wait_for_gemini_request(TOP, remaining=61)

    asyncio.run(run())
    assert pauses == [60.0]


@pytest.mark.parametrize("status", [401, 403])
def test_invalid_key_tries_backup_and_is_not_retried_on_other_models(tmp_path, status):
    pool, seen = GeminiKeyPool(KEY, BACKUP), []

    def respond(request):
        key = request.headers["authorization"][7:]
        seen.append(key)
        return response(status if key == KEY else 200)

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            model = GeminiModel(client, KEY, RunLog(tmp_path / "run"), key_pool=pool)
            await model("agent", {"messages": []})
            await model("review", {"messages": []})

    asyncio.run(run())
    assert seen == [KEY, BACKUP, BACKUP]


def test_default_budget_allows_ninth_call_and_stops_at_limit(tmp_path):
    seen = []

    def respond(request):
        seen.append(request)
        return response()

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            model = GeminiModel(client, KEY, RunLog(tmp_path / "budget"))
            for _ in range(DEFAULT_MAX_CALLS):
                assert (await model("agent", {"messages": []}))["content"] == "Fixture"
            with pytest.raises(AIError) as error:
                await model("agent", {"messages": []})
            assert error.value.code == "call_budget"

    asyncio.run(run())
    assert len(seen) == DEFAULT_MAX_CALLS > 9


def test_mixed_schemas_use_json_object_and_python_checks_arguments(tmp_path):
    draft_schema = MixedDraftBatch.model_json_schema()
    review_schema = MixedContentReviews.model_json_schema()

    def respond(request):
        payload = json.loads(request.content)
        prompt = payload["messages"][0]["content"]
        if payload["response_format"] != {"type": "json_object"} or "tools" in payload:
            return response(400)
        if "MixedDraftQuestion" in prompt:
            assert '"oneOf"' in prompt and '"$defs"' in prompt
            result = {"action": "check_exam", "arguments": {"questions": []}}
        else:
            assert "MixedContentReview" in prompt and '"$defs"' in prompt
            result = {"reviews": []}
        reply = response().json()
        reply["choices"][0]["message"]["content"] = json.dumps(result)
        return httpx.Response(200, json=reply)

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            model = GeminiModel(client, KEY, RunLog(tmp_path / "mixed"))
            messages = [{"role": "user", "content": "Ma trận hỗn hợp."}]
            draft = await model(
                "agent",
                {
                    "messages": messages,
                    "tools": [{"function": {"name": "check_exam", "parameters": draft_schema}}],
                },
            )
            call = draft["tool_calls"][0]
            assert call["id"] and call["function"]["name"] == "check_exam"
            with pytest.raises(ValueError):
                MixedDraftBatch.model_validate(call["function"]["arguments"])
            review = await model(
                "blind_content_check", {"messages": messages, "format": review_schema}
            )
            with pytest.raises(ValueError):
                MixedContentReviews.model_validate_json(review["content"])

    asyncio.run(run())


def test_vertex_quota_rotates_to_developer_key_then_404_finds_available_model(
    tmp_path, monkeypatch
):
    monkeypatch.setenv("MACH_GEMINI_VERTEX_EXPRESS", "1")
    vertex_key = "AQ.fixture-vertex-quota"
    developer_key = "AIza.fixture-developer-backup"
    seen = []
    log = RunLog(tmp_path / "mixed-endpoints")

    def respond(request):
        url = str(request.url)
        if url.startswith(VERTEX_EXPRESS_BASE):
            assert request.headers["x-goog-api-key"] == vertex_key
            assert "authorization" not in request.headers
            seen.append(("vertex", url.split("/")[-1].split(":")[0]))
            return httpx.Response(429, json={"error": {"message": vertex_key + developer_key}})
        assert url == GEMINI_ENDPOINT
        assert request.headers["authorization"] == "Bearer " + developer_key
        model = json.loads(request.content)["model"]
        seen.append(("developer", model))
        return response(200 if model == FLOOR else 404)

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            pool = GeminiKeyPool(vertex_key, developer_key)
            model = GeminiModel(client, vertex_key, log, key_pool=pool, model=TOP)
            assert (await model("agent", {"messages": []}))["content"] == "Fixture"
            previous = len(seen)
            assert (await model("agent", {"messages": []}))["content"] == "Fixture"
            assert [call for call in seen[previous:] if call[0] == "developer"] == [
                ("developer", FLOOR)
            ]

    asyncio.run(run())
    assert seen[:2] == [("vertex", TOP), ("developer", TOP)]
    assert seen[-1] == ("developer", FLOOR)
    for path in log.directory.iterdir():
        content = path.read_text(encoding="utf-8")
        assert vertex_key not in content and developer_key not in content


def test_native_document_request_uses_actual_fallback_model(tmp_path):
    seen = []

    def respond(request):
        seen.append(str(request.url))
        if f"{TOP}:" in str(request.url):
            return response(429)
        if f"{MIDDLE}:" in str(request.url):
            return response(503)
        return httpx.Response(
            200,
            json={"candidates": [{"finishReason": "STOP", "content": {"parts": [{"text": "{}"}]}}]},
        )

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            return await GeminiModel(client, KEY, RunLog(tmp_path / "native"), model=TOP)(
                "matrix_read",
                {
                    "messages": [{"role": "user", "content": "Fixture"}],
                    "document": {"mimeType": "image/png", "data": "fake"},
                    "format": {"type": "object"},
                },
            )

    result = asyncio.run(run())
    assert (result["content"], result["model"]) == ("{}", FLOOR)
    assert [url.rsplit("/", 1)[-1].split(":")[0] for url in seen] == [TOP, MIDDLE, FLOOR]


@pytest.mark.parametrize("target", [5, 1.5])
def test_read_jpeg_uses_native_json_mode_and_validates_matrix(tmp_path, target):
    image = io.BytesIO()
    Image.new("RGB", (20, 10), "white").save(image, format="JPEG")
    data = base64.b64encode(image.getvalue()).decode("ascii")
    calls = []

    def respond(request):
        payload = json.loads(request.content)
        calls.append(request)
        config = payload["generationConfig"]
        assert config["responseMimeType"] == "application/json"
        if "responseJsonSchema" in config or "responseSchema" in config:
            return httpx.Response(
                400,
                json={
                    "error": {"message": "The specified schema has too many states for serving."}
                },
            )
        assert payload["contents"][0]["parts"][-1]["inlineData"]["mimeType"] == "image/jpeg"
        instruction = payload["systemInstruction"]["parts"][0]["text"]
        assert "JSON Schema" in instruction and "targets" in instruction
        result = {"matrix": [{"topic": "Phân số", "targets": [target, 0, 0, 0]}], "notes": ""}
        return httpx.Response(
            200,
            json={
                "candidates": [
                    {
                        "finishReason": "STOP",
                        "content": {"parts": [{"text": json.dumps(result, ensure_ascii=False)}]},
                    }
                ]
            },
        )

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            model = GeminiModel(client, KEY, RunLog(tmp_path / "jpeg"))
            request = {"name": "ma-tran.jpg", "data": f"data:image/jpeg;base64,{data}"}
            with pytest.raises(AIError) as exc:
                await read_matrix(request, model)
            assert exc.value.code == "matrix_ai_consent"
            assert not calls
            return await read_matrix({**request, "consent": True}, model)

    if target == 5:
        result = asyncio.run(run())
        assert result["method"] == "gemini_document"
        assert result["matrix"][0]["targets"] == [5, 0, 0, 0]
    else:
        with pytest.raises(AIError) as exc:
            asyncio.run(run())
        assert exc.value.code == "invalid_matrix"
    assert len(calls) == 1
    assert str(calls[0].url).endswith(f"/{GEMINI_MODEL}:generateContent")


def test_config_defaults_fallback_on_can_disable_and_never_offers_lite(tmp_path):
    with TestClient(create_app(tmp_path), headers={"Origin": "http://testserver"}) as client:
        initial = client.get("/api/config").json()
        assert initial["gemini"]["autoFallback"] and "gemini-3.5-flash-lite" not in GEMINI_MODELS
        changed = client.post("/api/config", json={"gemini": {"autoFallback": False}})
        assert changed.status_code == 200 and not changed.json()["gemini"]["autoFallback"]
        assert initial["fingerprint"] != changed.json()["fingerprint"]
        assert (
            client.post(
                "/api/config", json={"gemini": {"model": "gemini-3.5-flash-lite"}}
            ).status_code
            == 400
        )
        assert (
            client.post("/api/config", json={"gemini": {"autoFallback": "yes"}}).status_code == 400
        )


def test_old_saved_lite_configuration_keeps_keys_and_uses_default_model(tmp_path, monkeypatch):
    saved = {
        "routes": {"generate": "gemini", "check": "gemini"},
        "gemini": {
            "key": KEY,
            "backupKey": BACKUP,
            "freeTierConfirmed": True,
            "model": "gemini-3.5-flash-lite",
            "checkModel": "gemini-3.5-flash-lite",
        },
    }
    monkeypatch.setattr("mach_backend.poc_connections.LocalConnectionStore.load", lambda _: saved)
    app = create_app(tmp_path)
    assert app.state.provider.gemini_model == GEMINI_MODEL
    assert app.state.provider.gemini_backup_key == BACKUP and app.state.provider.gemini_key == KEY


def test_fallback_keeps_agent_checks_audit_preview_and_teacher_confirmation(
    workspace, tmp_path, monkeypatch
):
    original, exam, _ = workspace
    fixture = AgentModelFixture()
    real_client = httpx.AsyncClient
    seen = []

    async def respond(request):
        payload = json.loads(request.content)
        seen.append(payload["model"])
        if payload["model"] == TOP:
            return response(429)
        messages = payload["messages"]
        schema = messages[0]["content"] + json.dumps(payload.get("response_format", {}))
        purpose = (
            "agent"
            if "Giao thức lượt này là JSON action" in schema
            else "blind_content_check"
            if "observedLevel" in schema
            else "explanation_check"
        )
        if purpose == "agent":
            assert payload["response_format"] == {"type": "json_object"}
            last_content = messages[-1]["content"]
            if last_content.startswith('{"toolResult":'):
                feedback = json.loads(last_content)
                messages[-1] = {"role": "tool", "content": json.dumps(feedback["result"])}
        message = await fixture(purpose, {"messages": messages})
        if purpose == "agent":
            function = message["tool_calls"][0]["function"]
            message = {
                "content": json.dumps(
                    {"action": function["name"], "arguments": function["arguments"]}
                )
            }
        message["role"] = "assistant"
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "finish_reason": "stop",
                        "message": message,
                    }
                ]
            },
        )

    monkeypatch.setattr(
        "mach_backend.workspace_agent.httpx.AsyncClient",
        lambda **kw: real_client(**kw, transport=httpx.MockTransport(respond)),
    )
    app = create_app(tmp_path / "fallback-agent")
    with TestClient(app, headers={"Origin": "http://testserver"}) as client:
        state = original.get("/api/kv?key=state").json()["value"]
        client.put("/api/kv", json={"key": "state", "value": state}).raise_for_status()
        client.post(
            "/api/config",
            json={
                "saveLocally": False,
                "routes": {"generate": "gemini", "check": "gemini"},
                "gemini": {
                    "key": KEY,
                    "backupKey": BACKUP,
                    "freeTierConfirmed": True,
                    "model": TOP,
                    "checkModel": TOP,
                },
                "runBudget": {"maxModelCalls": 16, "timeoutSeconds": 60},
            },
        ).raise_for_status()
        base, result = generate(client, exam)
        assert (
            result["status"] == "complete"
            and client.get("/api/kv?key=state").json()["value"] == state
        )
        trace = client.get(base + "/trace").json()
        assert any(row["event"] == "provider_model_switch" for row in trace)
        assert any(
            row["event"] == "model_start" and row["model"] == "gemini-3.8-flash" for row in trace
        )
        report = client.get(base + "/report").json()
        assert report["summary"]["modelCalls"] == len(seen)
        assert any(call["model"] == "gemini-3.8-flash" for call in report["summary"]["calls"])
        audit = client.get(base + "/audit").json()
        assert audit["traceVerified"] and audit["successfulRepairObserved"], audit
        assert (
            client.post(
                base + "/confirm", json={"baseRevision": 1, "teacherConfirmation": True}
            ).status_code
            == 200
        )
        assert client.get("/api/kv?key=state").json()["value"]["exams"][0]["revision"] == 2


def test_stream_switches_on_timeout_then_quota_and_reports_actual_model(tmp_path):
    seen = []

    def respond(request):
        model = request.url.path.rsplit("/", 1)[-1].split(":")[0]
        seen.append(model)
        if model == TOP:
            raise httpx.ReadTimeout("fixture", request=request)
        if model == MIDDLE:
            return response(429)
        delta = {"candidates": [{"content": {"parts": [{"text": "Fixture"}]}}]}
        return httpx.Response(200, text=f"data: {json.dumps(delta)}\n\n")

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            gemini = GeminiModel(client, KEY, RunLog(tmp_path / "stream"), model=TOP)
            return [
                event async for event in gemini.stream_chat([{"role": "user", "content": "OK"}])
            ]

    events = asyncio.run(run())
    assert seen == [TOP, MIDDLE, FLOOR]
    assert events[0] == {"type": "delta", "text": "Fixture"}
    assert events[-1]["model"] == FLOOR


def test_document_uses_backup_key_when_floor_model_is_overloaded(tmp_path):
    slots = []

    def respond(request):
        key = request.headers["x-goog-api-key"]
        slots.append(key)
        if key == KEY:
            return response(503)
        return httpx.Response(
            200,
            json={"candidates": [{"finishReason": "STOP", "content": {"parts": [{"text": "{}"}]}}]},
        )

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            gemini = GeminiModel(
                client, KEY, RunLog(tmp_path / "document"), key_pool=GeminiKeyPool(KEY, BACKUP)
            )
            return await gemini(
                "matrix_import",
                {
                    "messages": [{"role": "user", "content": "Đọc bảng"}],
                    "document": {"mimeType": "image/jpeg", "data": "fake"},
                },
            )

    assert asyncio.run(run())["model"] == FLOOR
    assert slots == [KEY, BACKUP]


def test_report_2_current_model_chain_and_explicit_legacy_policy():
    candidates = gemini_model.gemini_model_candidates
    assert candidates("gemini-4-hydrogen") == (
        "gemini-4-hydrogen",
        "gemini-3.8-flash",
        "gemini-3.6-flash",
    )
    assert candidates("gemini-3.8-flash") == ("gemini-3.8-flash", "gemini-3.6-flash")
    assert candidates("gemini-4-hydrogen", auto_fallback=False) == ("gemini-4-hydrogen",)
    # Các model cũ chỉ phục vụ cấu hình chọn rõ ràng, không tự mở model khác.
    assert candidates("gemini-2.5-pro") == ("gemini-2.5-pro",)
