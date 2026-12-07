"""Lưu kho lớn vẫn giữ giới hạn tệp và kiểm revision."""

from fastapi.testclient import TestClient
from starlette.requests import Request

from mach_backend.local_workspace import create_app, workspace_request_size_limit


def test_state_limit_is_scoped(monkeypatch):
    monkeypatch.delenv("MACH_WORKSPACE_MAX_MB", raising=False)

    def request(path, method="PUT", headers=()):
        return Request({"type": "http", "path": path, "method": method, "headers": headers})

    marker = [(b"x-workspace-write", b"state")]
    assert workspace_request_size_limit(request("/api/kv", headers=marker)) == 512 * 1024 * 1024
    assert workspace_request_size_limit(request("/api/kv")) == 30 * 1024 * 1024
    assert workspace_request_size_limit(request("/api/config", headers=marker)) == 30 * 1024 * 1024

    for configured, expected in [("768", 768), ("bad", 512), ("0", 32), ("99999", 1024)]:
        monkeypatch.setenv("MACH_WORKSPACE_MAX_MB", configured)
        assert (
            workspace_request_size_limit(request("/api/kv", headers=marker))
            == expected * 1024 * 1024
        )


def test_large_state_keeps_data_and_revision(tmp_path):
    app = create_app(tmp_path)
    with TestClient(app, headers={"Origin": "http://testserver"}) as client:
        payload = {
            "key": "state",
            "value": {"exams": [], "prefs": [], "fixture": "x" * (31 * 1024 * 1024)},
        }
        assert client.put("/api/kv", json=payload).status_code == 413
        headers = {"X-Workspace-Write": "state"}
        saved = client.put("/api/kv", json=payload, headers=headers)
        assert saved.status_code == 200, saved.text
        fetched = client.get("/api/kv?key=state").json()
        assert fetched["value"]["fixture"] == payload["value"]["fixture"]
        assert (
            client.put("/api/kv", json=payload, headers={**headers, "If-Match": "0"}).status_code
            == 409
        )
        assert (
            client.put(
                "/api/kv", json={"key": "file:test", "value": "test"}, headers=headers
            ).status_code
            == 400
        )
        assert (
            client.put(
                "/api/kv",
                content=b"",
                headers={**headers, "Content-Length": str(1025 * 1024 * 1024)},
            ).status_code
            == 413
        )
