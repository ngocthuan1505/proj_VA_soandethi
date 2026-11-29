"""429 giả lập: đổi key trước model, vẫn cùng ngân sách và không đổi bộ kiểm."""

import asyncio
import json

import httpx
import pytest
from fastapi.testclient import TestClient
from test_local_workspace import AgentModelFixture, generate
from test_local_workspace import workspace as workspace

from mach_backend.ai_contract import AIError
from mach_backend.gemini_model import (
    DEFAULT_MAX_CALLS,
    GEMINI_ENDPOINT,
    GEMINI_MODEL,
    GEMINI_MODELS,
    VERTEX_EXPRESS_BASE,
    GeminiKeyPool,
    GeminiModel,
)
from mach_backend.local_workspace import create_app
from mach_backend.matrix_agent import MixedContentReviews
from mach_backend.mixed_questions import MixedDraftBatch
from mach_backend.poc_matrix import RunLog
from mach_backend.poc_policy import CallBudget

KEY, BACKUP = "fake-primary-model-fallback", "fake-backup-model-fallback"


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
        return response(429 if model == GEMINI_MODEL else 200)

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            generator = GeminiModel(client, KEY, log, key_pool=pool, budget=budget)
            reviewer = GeminiModel(client, KEY, log, key_pool=pool, budget=budget)
            for model in (generator, reviewer):
                assert (await model("agent", {"messages": []}))["content"] == "Fixture"

    asyncio.run(run())
    assert [model for model, _ in seen] == [
        GEMINI_MODEL,
        GEMINI_MODEL,
        "gemini-3.8-flash",
        "gemini-3.8-flash",
    ]
    assert seen[0][1] != seen[1][1] and budget.calls == 4
    assert any(
        row["event"] == "provider_model_switch" and row["toModel"] == "gemini-3.8-flash"
        for row in observed
    )
    assert log.calls[-1]["model"] == "gemini-3.8-flash"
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
                auto_fallback=auto,
            )("agent", {"messages": []})

    with pytest.raises(AIError) as error:
        asyncio.run(run())
    assert error.value.code == code and len(seen) == expected and budget.calls == expected
    assert "gemini-3.5-flash-lite" not in seen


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


def test_vertex_quota_rotates_to_developer_key_then_404_finds_available_model(tmp_path):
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
        return response(200 if model == "gemini-2.5-pro" else 404)

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            pool = GeminiKeyPool(vertex_key, developer_key)
            model = GeminiModel(client, vertex_key, log, key_pool=pool)
            assert (await model("agent", {"messages": []}))["content"] == "Fixture"
            previous = len(seen)
            assert (await model("agent", {"messages": []}))["content"] == "Fixture"
            assert [call for call in seen[previous:] if call[0] == "developer"] == [
                ("developer", "gemini-2.5-pro")
            ]

    asyncio.run(run())
    assert seen[:2] == [("vertex", GEMINI_MODEL), ("developer", GEMINI_MODEL)]
    assert seen[-1] == ("developer", "gemini-2.5-pro")
    for path in log.directory.iterdir():
        content = path.read_text(encoding="utf-8")
        assert vertex_key not in content and developer_key not in content


def test_native_document_request_uses_actual_fallback_model(tmp_path):
    seen = []

    def respond(request):
        seen.append(str(request.url))
        if "gemini-3.6-flash:" in str(request.url):
            return response(429)
        return httpx.Response(
            200,
            json={"candidates": [{"finishReason": "STOP", "content": {"parts": [{"text": "{}"}]}}]},
        )

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            return await GeminiModel(client, KEY, RunLog(tmp_path / "native"))(
                "matrix_read",
                {
                    "messages": [{"role": "user", "content": "Fixture"}],
                    "document": {"mimeType": "image/png", "data": "fake"},
                    "format": {"type": "object"},
                },
            )

    assert asyncio.run(run())["content"] == "{}"
    assert len(seen) == 2 and "gemini-3.8-flash:" in seen[1]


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
        if payload["model"] == GEMINI_MODEL:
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
                "gemini": {"key": KEY, "backupKey": BACKUP, "freeTierConfirmed": True},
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
