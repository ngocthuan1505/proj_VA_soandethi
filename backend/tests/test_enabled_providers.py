import asyncio
from types import SimpleNamespace

from fastapi.testclient import TestClient

from mach_backend.ai_router import FixedTaskRouter
from mach_backend.local_workspace import create_app


def test_single_provider_configuration_does_not_require_other_keys(tmp_path, monkeypatch):
    with TestClient(create_app(tmp_path), headers={"Origin": "http://testserver"}) as client:
        monkeypatch.setattr("mach_backend.poc_connections.detect_agy_cli", lambda _custom="": None)
        missing_agy = client.post(
            "/api/config",
            json={
                "enabledProviders": ["agy"],
                "routes": {"generate": "agy", "check": "agy"},
                "saveLocally": False,
            },
        )
        assert missing_agy.status_code == 400

        monkeypatch.setattr(
            "mach_backend.poc_connections.detect_agy_cli", lambda _custom="": "/usr/local/bin/agy"
        )
        result = client.post(
            "/api/config",
            json={
                "enabledProviders": ["agy"],
                "routes": {"generate": "agy", "check": "agy"},
                "saveLocally": False,
            },
        )
        assert result.status_code == 200, result.text
        assert client.get("/api/config").json()["enabledProviders"] == ["agy"]
        assert client.post("/api/config", json={"enabledProviders": []}).status_code == 400
        assert client.get("/api/config").json()["enabledProviders"] == ["agy"]


def test_disabled_channels_never_called_and_one_provider_can_blind_solve():
    async def run():
        calls = []

        async def agy(p, b):
            calls.append("agy")
            return {"content": "{}"}

        async def disabled(p, b):
            raise AssertionError("Không gọi dịch vụ đã tắt")

        owner = SimpleNamespace(enabled_ai_providers=["agy"], connection_stamp="fixture")
        router = FixedTaskRouter(
            {"agy": agy, "deepseek_chat": disabled, "ollama": disabled}, cache_owner=owner
        )
        result = await router("M06_BLIND_SOLVE", {}, generator_family="agy")
        assert result["providerFamily"] == "agy"
        assert calls == ["agy"]

    asyncio.run(run())
