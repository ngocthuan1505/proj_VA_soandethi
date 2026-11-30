"""Chỉ kiểm cấu hình local bằng khóa giả; không gọi Google."""

import asyncio
import json

import httpx
import pytest
from fastapi.testclient import TestClient

from mach_backend.ai_contract import AIError
from mach_backend.gemini_model import (
    GEMINI_ENDPOINT,
    GEMINI_MODEL,
    GEMINI_NATIVE_MODELS,
    VERTEX_EXPRESS_BASE,
)
from mach_backend.local_workspace import create_app
from mach_backend.poc_connections import test_single_provider as probe_provider

KEY = "fake-secret-only-for-test"


def test_explicit_deepseek_preserves_configured_models_and_reports_auth_error(
    tmp_path, monkeypatch
):
    from mach_backend import local_workspace

    attempted = []

    class RejectingDeepSeek:
        def __init__(self, *_args, **kwargs):
            attempted.append(kwargs["model"])

        async def __call__(self, *_args):
            raise AIError("provider_auth", "Khóa DeepSeek chưa hợp lệ.", http_status=401)

        async def stream_chat(self, *_args, **_kwargs):
            await self(None)
            yield {}

    monkeypatch.setattr(local_workspace, "DeepSeekModel", RejectingDeepSeek)
    with TestClient(create_app(tmp_path), headers={"Origin": "http://testserver"}) as client:
        saved = client.post(
            "/api/config",
            json={
                "saveLocally": False,
                "routes": {"generate": "deepseek", "check": "deepseek"},
                "deepseek": {
                    "key": KEY,
                    "model": "deepseek-chat",
                    "reasonerModel": "deepseek-reasoner",
                },
                "fixedRouter": {"enabled": False},
            },
        )
        assert saved.status_code == 200, saved.text
        config = client.get("/api/config").json()
        assert config["routes"]["generate"] == config["routes"]["check"] == "deepseek"
        assert config["deepseek"]["model"] == "deepseek-chat"
        assert config["deepseek"]["reasonerModel"] == "deepseek-reasoner"
        for endpoint in ("/api/assistant/chat", "/api/assistant/chat/stream"):
            response = client.post(endpoint, json={"text": "Chào trợ lý", "consent": True})
            assert "DeepSeek" in response.text and "Ollama" not in response.text
        assert attempted == ["deepseek-chat", "deepseek-chat"]


@pytest.mark.parametrize("chat", [False, True])
def test_gemini_probe_uses_backup_and_extra_keys_for_configured_model(chat):
    primary = "AIza.fixture-primary-probe"
    backup = "AQ.fixture-backup-probe"
    extra = "AIza.fixture-extra-probe"
    configured = "gemini-2.5-pro"
    seen = []

    def respond(request):
        key = request.headers.get("x-goog-api-key") or request.headers["authorization"][7:]
        seen.append(key)
        assert request.url.query == b""
        if key == backup:
            assert str(request.url) == f"{VERTEX_EXPRESS_BASE}/{configured}:generateContent"
            assert request.method == "POST"
        elif chat:
            assert str(request.url) == GEMINI_ENDPOINT and request.method == "POST"
            assert json.loads(request.content)["model"] == configured
        else:
            assert str(request.url) == f"{GEMINI_NATIVE_MODELS}/{configured}"
            assert request.method == "GET"
        status = {primary: 403, backup: 429, extra: 200}[key]
        return httpx.Response(status, json={"error": {"message": primary + backup + extra}})

    async def run():
        async with httpx.AsyncClient(
            transport=httpx.MockTransport(respond), follow_redirects=True
        ) as client:
            return await probe_provider(
                "gemini",
                {
                    "gemini": {
                        "model": configured,
                        "key": primary,
                        "backupKey": backup,
                        "extraKeys": [extra],
                    }
                },
                None,
                {"testChat": chat},
                client=client,
            )

    result = asyncio.run(run())
    assert seen == [primary, backup, extra]
    assert result["ok"] and result["keySlot"] == 3
    assert result["requestedModel"] == result["checkedModel"] == configured
    assert all(key not in json.dumps(result) for key in seen)


@pytest.mark.parametrize("fallback", [True, False])
def test_gemini_probe_distinguishes_configured_model_from_404_fallback(fallback):
    start_model = "gemini-4-hydrogen"
    fallback_model = GEMINI_MODEL
    checked = []

    def respond(request):
        actual = request.url.path.rsplit("/", 1)[-1]
        checked.append(actual)
        return httpx.Response(
            200 if actual == fallback_model else 404,
            json={"error": {"message": KEY}},
        )

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            return await probe_provider(
                "gemini",
                {"gemini": {"model": start_model, "key": KEY, "autoFallback": fallback}},
                None,
                client=client,
            )

    result = asyncio.run(run())
    assert checked[0] == result["requestedModel"] == start_model
    if fallback:
        assert result["ok"] and checked[-1] == result["checkedModel"] == fallback_model
    else:
        assert not result["ok"] and result["httpStatus"] == 404 and checked == [start_model]
    assert KEY not in json.dumps(result)


@pytest.mark.parametrize(
    "error, expected",
    [
        ({"message": "Invalid argument", "details": [{"reason": "API_KEY_INVALID"}]}, "auth_error"),
        ({"message": "The specified schema has too many states"}, "http_error"),
    ],
)
def test_gemini_probe_distinguishes_http_400_key_failure(error, expected):
    async def run():
        transport = httpx.MockTransport(lambda _: httpx.Response(400, json={"error": error}))
        async with httpx.AsyncClient(transport=transport) as client:
            return await probe_provider("gemini", {"gemini": {"key": KEY}}, None, client=client)

    result = asyncio.run(run())
    assert result["httpStatus"] == 400
    assert result["status"] == expected


def test_key_is_ram_only_and_updates_are_atomic(tmp_path):
    app = create_app(tmp_path)
    with TestClient(app, headers={"Origin": "http://testserver"}) as client:
        initial = client.get("/api/config").json()
        assert initial["routes"]["generate"] == "ollama"
        config = {"saveLocally": False, "routes": {"generate": "gemini"}, "gemini": {"key": KEY}}
        assert client.post("/api/config", json=config).status_code == 400
        assert not client.get("/api/config").json()["gemini"]["hasKey"]
        config["gemini"]["freeTierConfirmed"] = True
        saved = client.post("/api/config", json=config)
        assert saved.status_code == 200
        assert KEY not in saved.text
        assert saved.json()["gemini"]["hasKey"]
        status = client.get("/api/status").json()
        assert status["model"] == GEMINI_MODEL
        assert status["aiProvider"] == "gemini"
        assert client.post("/api/config", json={"gemini": {"key": ""}}).status_code == 200
        for body in (
            {"gemini": {"url": "https://other-host.invalid"}},
            {"gemini": {"model": "another-model"}},
            {"gemini": {"key": [KEY]}},
            {"routes": {"generate": "unknown"}},
            {"routes": {"generate": ["gemini"]}},
            {"ollama": {"model": 123}},
            {"gemini": []},
            [],
        ):
            response = client.post("/api/config", json=body)
            assert 400 <= response.status_code < 500
            assert KEY not in response.text
            assert client.get("/api/config").json() == saved.json()
        response = client.post("/api/config", content=KEY)
        assert response.status_code == 400
        assert KEY not in response.text
        assert client.post("/api/config", json={"gemini": {"clearKey": True}}).status_code == 400
        switched = client.post("/api/config", json={"gemini": {"model": "gemini-3.6-flash"}})
        assert switched.status_code == 200
        assert client.get("/api/status").json()["model"] == "gemini-3.6-flash"
        assert switched.json()["gemini"]["hasKey"]
        cleared = client.post(
            "/api/config",
            json={"routes": {"generate": "ollama"}, "gemini": {"clearKey": True}},
        )
        assert cleared.status_code == 200
        assert not cleared.json()["gemini"]["hasKey"]
    assert all(KEY.encode() not in p.read_bytes() for p in tmp_path.rglob("*") if p.is_file())
    with TestClient(create_app(tmp_path)) as restarted:
        assert not restarted.get("/api/config").json()["gemini"]["hasKey"]


def test_cross_origin_cannot_store_a_key(tmp_path):
    with TestClient(create_app(tmp_path)) as client:
        assert client.post("/api/config", json={"gemini": {"key": KEY}}).status_code == 403


def test_hydrogen_can_be_selected_without_changing_keys_or_default(tmp_path):
    with TestClient(create_app(tmp_path), headers={"Origin": "http://testserver"}) as client:
        assert client.get("/api/config").json()["gemini"]["model"] == GEMINI_MODEL
        response = client.post(
            "/api/config",
            json={
                "saveLocally": False,
                "routes": {"generate": "gemini", "check": "gemini"},
                "gemini": {
                    "key": KEY,
                    "freeTierConfirmed": True,
                    "model": "gemini-4-hydrogen",
                    "checkModel": "gemini-4-hydrogen",
                },
            },
        )
        assert response.status_code == 200
        assert KEY not in response.text
        status = client.get("/api/status").json()
        assert status["model"] == status["reviewer"]["model"] == "gemini-4-hydrogen"


def test_generation_and_check_models_and_budget_are_independent_and_atomic(tmp_path):
    with TestClient(create_app(tmp_path), headers={"Origin": "http://testserver"}) as client:
        configured = client.post(
            "/api/config",
            json={
                "routes": {"generate": "gemini", "check": "gemini"},
                "gemini": {
                    "key": KEY,
                    "freeTierConfirmed": True,
                    "model": "gemini-3.8-flash",
                    "checkModel": GEMINI_MODEL,
                },
                "runBudget": {"maxModelCalls": 16, "timeoutSeconds": 300},
            },
        )
        assert configured.status_code == 200
        status = client.get("/api/status").json()
        assert status["model"] == "gemini-3.8-flash"
        assert status["reviewer"] == {"provider": "gemini", "model": GEMINI_MODEL}
        assert status["runBudget"] == {"maxModelCalls": 16, "timeoutSeconds": 300}
        for bad in (
            {"runBudget": {"maxModelCalls": 65}},
            {"routes": {"check": []}},
            {"gemini": {"checkModel": "other"}},
        ):
            assert client.post("/api/config", json=bad).status_code == 400
            assert client.get("/api/config").json() == configured.json()
        client.post(
            "/api/config", json={"gemini": {"model": "gemini-3.8-flash"}}
        ).raise_for_status()
        assert client.get("/api/status").json()["reviewer"]["model"] == GEMINI_MODEL


def test_backup_key_is_private_atomic_and_changes_consent_fingerprint(tmp_path):
    backup = "fake-backup-only-for-config-test"
    with TestClient(create_app(tmp_path), headers={"Origin": "http://testserver"}) as client:
        original = client.post(
            "/api/config",
            json={
                "saveLocally": False,
                "routes": {"generate": "gemini"},
                "gemini": {"key": KEY, "freeTierConfirmed": True},
            },
        ).json()
        configured = client.post("/api/config", json={"gemini": {"backupKey": backup}})
        assert configured.status_code == 200
        assert configured.json()["gemini"]["hasBackupKey"]
        assert configured.json()["fingerprint"] != original["fingerprint"]
        assert KEY not in configured.text and backup not in configured.text
        for body in ({"backupKey": KEY}, {"backupKey": [backup]}, {"clearKey": True}):
            response = client.post("/api/config", json={"gemini": body})
            assert 400 <= response.status_code < 500
            assert client.get("/api/config").json() == configured.json()
        kept = client.post("/api/config", json={"gemini": {"backupKey": ""}})
        assert kept.json() == configured.json()
        cleared = client.post("/api/config", json={"gemini": {"clearBackupKey": True}})
        assert cleared.json() == original
