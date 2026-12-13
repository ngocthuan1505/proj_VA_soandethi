import pytest

from mach_backend.ai_contract import AIError
from mach_backend.workspace_store import WorkspaceStore


def test_normal_write_does_not_fetch_previous_large_payload(tmp_path):
    store = WorkspaceStore(tmp_path)
    store.put("state", {"text": "x" * 2_000_000})
    queries = []
    with store.connect() as db:
        db.set_trace_callback(queries.append)
        assert store.put("state", {"text": "new"}, 1, db) == 2
    reads = [sql for sql in queries if sql.upper().startswith("SELECT")]
    assert reads == ["SELECT rev FROM kv WHERE key='state'"]
    assert store.get("state")["value"] == {"text": "new"}


def test_unchanged_write_and_stale_revision_keep_contract(tmp_path):
    store = WorkspaceStore(tmp_path)
    value = {"công thức": "x^2", "richDoc": {"type": "doc"}}
    assert store.put("state", value, 0) == 1
    assert store.put("state", value, 1, skip_unchanged=True) == 1
    assert store.put("state", {"mới": True}, 1, skip_unchanged=True) == 2
    with pytest.raises(AIError, match="bản mới"):
        store.put("state", object(), 1)
    assert store.get_revision("state") == 2
