"""Kết nối do backend quản lý; mọi khóa và phản hồi đều là dữ liệu giả."""

import asyncio
import json

import httpx
import pytest
from fastapi.testclient import TestClient

from mach_backend import poc_connections
from mach_backend.ai_safety import load_local_secrets_env
from mach_backend.deepseek_model import DeepSeekModel, current_official_model
from mach_backend.local_workspace import create_app
from mach_backend.poc_connections import _probe_deepseek_health, hydrate_provider_from_secrets_env
from mach_backend.team_workspace import create_team_app

KEY = "sk-fake-server-key-only-for-tests"


@pytest.mark.parametrize("channels", [(), ("deepseek",), ("gemini",), ("deepseek", "gemini")])
def test_first_launch_keeps_configured_fallback_channels_eligible(tmp_path, monkeypatch, channels):
    from mach_backend.workspace_agent import AgentGeneration

    monkeypatch.setattr(AgentGeneration, "agy_available", property(lambda _: True))
    monkeypatch.setattr(poc_connections.LocalConnectionStore, "load", lambda _: None)
    for var in ("MACH_SECRETS_FILE", "AI_GATEWAY_API_KEY", "PYTEST_CURRENT_TEST"):
        monkeypatch.delenv(var, raising=False)
    fake_config = {}
    if "deepseek" in channels:
        fake_config["gatewayApiKey"] = KEY
    if "gemini" in channels:
        fake_config["geminiKeys"] = ("test-gemini-key",)
    monkeypatch.setattr(poc_connections, "load_local_secrets_env", lambda *a, **k: fake_config)

    provider = create_app(tmp_path).state.provider
    assert (provider.provider_name == "agy") == (not channels)
    assert provider.fixed_router_enabled


def test_explicit_backend_file_overrides_saved_connection_without_writing_secrets(
    tmp_path, monkeypatch
):
    monkeypatch.setenv("MACH_SECRETS_FILE", str(tmp_path / "server-only.env"))
    monkeypatch.setattr(
        poc_connections.LocalConnectionStore,
        "load",
        lambda _self: {
            "saveLocally": False,
            "gemini": {"key": "old-gemini-fake-key", "freeTierConfirmed": True},
            "deepseek": {"key": "old-deepseek-fake-key", "model": "deepseek-chat"},
        },
    )
    monkeypatch.setattr(
        poc_connections,
        "load_local_secrets_env",
        lambda *args, **kwargs: {
            "geminiKeys": ("new-gemini-fake-key",),
            "gatewayApiKey": KEY,
            "gatewayBaseUrl": "https://gateway.example.test/v1",
            "gatewayFastModel": "gateway-fast",
            "gatewayProModel": "gateway-pro",
        },
    )
    app = create_app(tmp_path / "workspace")
    provider = app.state.provider
    assert provider.deepseek_key == KEY
    assert provider.deepseek_model == "gateway-fast"
    assert provider.deepseek_reasoner_model == "gateway-pro"
    assert provider.gemini_key == "new-gemini-fake-key"


def test_retired_official_models_migrate_but_custom_gateway_names_are_preserved():
    base = "https://api.deepseek.com/v1"
    assert current_official_model("deepseek-chat", base) == "deepseek-flash"
    assert current_official_model("deepseek-reasoner", base) == "deepseek-v4-pro"
    assert (
        current_official_model("deepseek-chat", "https://gateway.example.test/v1")
        == "deepseek-chat"
    )


def test_process_environment_loads_without_a_file_and_overrides_file(tmp_path, monkeypatch):
    target = tmp_path / "missing.env"
    monkeypatch.setenv("AI_GATEWAY_API_KEY", KEY)
    monkeypatch.setenv("AI_GATEWAY_BASE_URL", "https://api.deepseek.com")
    monkeypatch.setenv("AI_GATEWAY_FAST_MODEL", "deepseek-v4-pro")
    loaded = load_local_secrets_env(target, allow_in_pytest=True)
    assert loaded["gatewayApiKey"] == KEY
    assert loaded["gatewayBaseUrl"] == "https://api.deepseek.com/v1"
    target.write_text("AI_GATEWAY_FAST_MODEL=old-model\n", encoding="utf-8")
    assert (
        load_local_secrets_env(target, allow_in_pytest=True)["gatewayFastModel"]
        == "deepseek-v4-pro"
    )


def test_backend_hydration_supports_official_models_and_status_never_exposes_key(tmp_path):
    app = create_app(tmp_path / "workspace")
    secrets = tmp_path / "fake.env"
    secrets.write_text(f"AI_GATEWAY_API_KEY={KEY}\n", encoding="utf-8")
    provider = app.state.provider
    assert hydrate_provider_from_secrets_env(provider, secrets)
    assert provider.deepseek_model == "deepseek-flash"
    assert provider.deepseek_reasoner_model == "deepseek-v4-pro"
    assert provider.fixed_router_enabled
    with TestClient(app) as client:
        response = client.get("/api/status")
        assert response.json()["managedAi"] is True
        assert response.json()["config"]["deepseek"]["hasKey"]
        assert KEY not in response.text

    async def check_models():
        async with httpx.AsyncClient() as client:
            for name in ("deepseek-flash", "deepseek-v4-pro"):
                model = DeepSeekModel(client, KEY, None, model=name)
                assert model.model == name

    asyncio.run(check_models())


def test_replacing_server_key_without_url_does_not_reuse_old_private_gateway(tmp_path):
    app = create_app(tmp_path / "workspace")
    provider = app.state.provider
    provider.deepseek_url = "https://old-gateway.example.test/v1"
    provider.deepseek_key = "old-fake-secret-key"
    secrets = tmp_path / "new-key.env"
    secrets.write_text(f"AI_GATEWAY_API_KEY={KEY}\n", encoding="utf-8")
    assert hydrate_provider_from_secrets_env(provider, secrets, override=True)
    assert provider.deepseek_url == "https://api.deepseek.com/v1"
    assert provider.deepseek_key == KEY


@pytest.mark.parametrize(
    ("status", "body", "valid"),
    [
        (200, {"choices": [{"message": {"content": "OK"}}]}, True),
        (200, {"choices": []}, False),
        (404, {}, False),
        (401, {}, False),
    ],
)
def test_connection_probe_requires_a_real_model_response(status, body, valid):
    requests = []

    def respond(request):
        requests.append(request)
        assert request.headers["Authorization"] == f"Bearer {KEY}"
        assert json.loads(request.content)["model"] == "deepseek-v4-pro"
        return httpx.Response(status, json=body)

    async def probe():
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
            return await _probe_deepseek_health(
                {
                    "dsKey": KEY,
                    "dsUrl": "https://gateway.example.test/v1",
                    "dsModel": "deepseek-v4-pro",
                    "dsSpentSession": 0,
                    "dsSpentTotal": 0,
                },
                client,
                [KEY],
                payload={"testChat": True},
            )

    result = asyncio.run(probe())
    assert result["ok"] is valid
    assert len(requests) == 1
    assert requests[0].url.path == "/v1/chat/completions"
    assert KEY not in json.dumps(result)


def test_member_uses_admin_connection_without_receiving_or_entering_key(tmp_path):
    app = create_team_app(tmp_path)
    accounts = app.state.accounts
    password = "mat-khau-fake-chi-dung-test"
    admin = accounts.create(
        "admin@example.test", password, "Admin", accounts.invite(bootstrap=True)
    )
    member = accounts.create(
        "member@example.test", password, "Member", accounts.invite(email="member@example.test")
    )
    with TestClient(app, headers={"Origin": "http://testserver"}) as client:
        assert client.post(
            "/api/account/login", json={"email": admin["email"], "password": password}
        ).is_success
        saved = client.post(
            "/api/config",
            json={
                "saveLocally": False,
                "deepseek": {
                    "key": KEY,
                    "model": "deepseek-v4-pro",
                    "reasonerModel": "deepseek-v4-pro",
                },
                "fixedRouter": {"enabled": True},
            },
        )
        assert saved.is_success, saved.text
        client.post("/api/account/logout")
        assert client.post(
            "/api/account/login", json={"email": member["email"], "password": password}
        ).is_success
        status = client.get("/api/status")
        assert status.json()["admin"] is False
        assert status.json()["config"]["deepseek"]["hasKey"] is True
        assert KEY not in status.text
        assert app.state.workspaces[member["id"]].state.provider.deepseek_key == KEY
        assert client.post("/api/config", json={}).status_code == 403
        assert (
            client.post("/api/providers/deepseek/test", json={"testChat": True}).status_code == 403
        )
