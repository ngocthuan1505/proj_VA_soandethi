"""Hồi quy phạm vi ứng dụng sau khi gỡ phòng thi và chiến dịch."""

from fastapi.testclient import TestClient

from mach_backend.local_workspace import create_app
from mach_backend.workspace_store import WorkspaceStore


def test_retired_routes_do_not_install_handlers_or_create_room_tables(tmp_path):
    app = create_app(tmp_path)
    paths = {getattr(route, "path", "") for route in app.routes}
    assert not any(path.startswith(("/api/rooms", "/api/campaigns")) for path in paths)
    with TestClient(app) as client:
        for method in ("GET", "POST", "PATCH", "DELETE"):
            for path in (
                "/api/rooms",
                "/api/rooms/old",
                "/api/campaigns",
                "/api/campaigns/old/link-exam",
            ):
                response = client.request(method, path)
                assert response.status_code == 410
                assert response.json()["code"] == "feature_removed"
        for path in ("/exam-rooms.js", "/assets/exam-room.html", "/phong-thi/OLD"):
            assert client.get(path, follow_redirects=False).status_code == 303
    store = WorkspaceStore(tmp_path)
    with store.connect() as db:
        assert (
            db.execute("SELECT name FROM sqlite_master WHERE name = 'exam_rooms'").fetchone()
            is None
        )


def test_seed_and_reminders_keep_authoring_without_retired_features(tmp_path):
    with TestClient(create_app(tmp_path), headers={"Origin": "http://testserver"}) as client:
        response = client.post("/api/workshop/seed-demo")
        assert response.status_code == 200, response.text
        assert response.json()["seeded"]["exam_rooms"] == 0
        assert response.json()["seeded"]["submissions"] == 0
        reminder = client.post("/api/reminders", json={"title": "Rà soát đề", "kind": "review"})
        assert reminder.status_code == 201, reminder.text
        digest = client.get("/api/proactive/digest").json()
        assert digest["activeCampaigns"] == []
        assert digest["pendingRoomGrading"] == {"count": 0, "rooms": []}
    with WorkspaceStore(tmp_path).connect() as db:
        assert db.execute("SELECT count(*) FROM exam_campaigns").fetchone()[0] == 0
        assert (
            db.execute("SELECT name FROM sqlite_master WHERE name = 'exam_rooms'").fetchone()
            is None
        )


def test_existing_retired_data_is_preserved(tmp_path):
    store = WorkspaceStore(tmp_path)
    with store.connect() as db:
        db.execute("CREATE TABLE exam_rooms (id TEXT)")
        db.execute("INSERT INTO exam_rooms VALUES ('keep-me')")
    with TestClient(create_app(tmp_path)) as client:
        assert client.get("/api/rooms").status_code == 410
    with store.connect() as db:
        assert db.execute("SELECT id FROM exam_rooms").fetchone()[0] == "keep-me"
