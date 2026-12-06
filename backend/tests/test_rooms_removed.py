"""Các lối vào phòng thi cũ không còn hoạt động trong hai chế độ web."""

import pytest
from fastapi.testclient import TestClient

from mach_backend.local_workspace import create_app
from mach_backend.team_workspace import create_team_app


@pytest.mark.parametrize("factory", [create_app, create_team_app])
def test_room_routes_retired_without_deleting_data(tmp_path, monkeypatch, factory):
    monkeypatch.setenv("MACH_TEAM_ADMIN_PASSWORD", "fixture-password-only")
    marker = tmp_path / "existing-room-data.txt"
    marker.write_text("keep", encoding="utf-8")
    with TestClient(factory(tmp_path)) as client:
        for path in ["/api/rooms", "/api/rooms/public/ABC123", "/api/rooms/old-room"]:
            assert client.get(path).status_code == 410
            assert (
                client.post(path, headers={"Origin": "http://testserver"}, json={}).status_code
                == 410
            )
        for path in ["/phong-thi", "/phong-thi/ABC123"]:
            response = client.get(path, follow_redirects=False)
            assert response.status_code == 303
            assert response.headers["location"] == "/#home"
        for path in ["/assets/exam-room.html", "/assets/exam-room.js", "/exam-rooms.js"]:
            response = client.get(path, follow_redirects=False)
            assert response.status_code == 410
            assert response.json()["code"] == "feature_removed"
            assert response.headers["cache-control"] == "no-store"
    assert marker.read_text(encoding="utf-8") == "keep"
