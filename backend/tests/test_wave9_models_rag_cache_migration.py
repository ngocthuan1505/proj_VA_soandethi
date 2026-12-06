"""Kiểm thử Wave 9: di trú BE-3, WorkspaceStore, cache/router, resilience model, RAG & nguồn."""

from __future__ import annotations

import asyncio
import base64
import copy
import json
import sqlite3
import unicodedata
from collections.abc import AsyncIterator
from contextlib import closing
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from uuid import UUID, uuid4

import anyio
import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from mach_backend import local_workspace, poc_connections, workspace_agent
from mach_backend.ai_cache import owner_cache
from mach_backend.ai_contract import AIError, Locator, SourceFragment
from mach_backend.ai_questions import ExamSlot, GenerateJob, GenerationPlan
from mach_backend.ai_router import (
    M04_GEN_STANDARD,
    M06_BLIND_SOLVE,
    M07_DISTRACTOR_CHECK,
    M10_SCOPED_PATCH,
    CircuitBreaker,
    FixedTaskRouter,
    reset_shared_circuit_breaker,
)
from mach_backend.ai_safety import _open_shielded_stream
from mach_backend.ai_sources import rank_source_fragments
from mach_backend.be3_schema_migration import (
    SCHEMA_DDL,
    get_question_version_history,
    migrate_legacy_store,
    reconstruct_workspace_state,
)
from mach_backend.curriculum_sources import (
    CurriculumSourceCreate,
    CurriculumSourceUpdate,
    compute_source_sha256,
    install_curriculum_sources,
)
from mach_backend.deepseek_model import DeepSeekModel
from mach_backend.gemini_model import GeminiModel
from mach_backend.hybrid_retrieval import (
    VI_DIACRITIC_STOPWORDS,
    VI_STOPWORDS,
    index_document_chunks,
    search_hybrid_chunks,
    tokenize_vi_search,
)
from mach_backend.lesson_catalog import lesson_catalog
from mach_backend.local_workspace import create_app
from mach_backend.patch_confirmation import PatchReceipt
from mach_backend.poc_matrix import RunLog
from mach_backend.workspace_agent import AgentGeneration
from mach_backend.workspace_store import WorkspaceStore

ORIGIN = {"Origin": "http://testserver"}


@pytest.fixture(autouse=True)
def _isolated_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    secrets = tmp_path / "empty-secrets.json"
    secrets.write_text("{}", encoding="utf-8")
    monkeypatch.setenv("MACH_SECRETS_FILE", str(secrets))
    monkeypatch.setenv("AI_GATEWAY_API_KEY", "")
    monkeypatch.delenv("LANGSEARCH_API_KEY", raising=False)
    monkeypatch.delenv("MACH_VISION_MODEL", raising=False)
    reset_shared_circuit_breaker()
    yield
    reset_shared_circuit_breaker()


def _create_kv_db(db_path: Path, rows: list[tuple[str, Any, int, int]]) -> None:
    with closing(sqlite3.connect(db_path)) as conn, conn:
        conn.execute(
            "CREATE TABLE IF NOT EXISTS kv ("
            "key TEXT PRIMARY KEY, value TEXT NOT NULL, rev INTEGER NOT NULL DEFAULT 1, "
            "updated INTEGER NOT NULL)"
        )
        for key, value, rev, updated in rows:
            conn.execute(
                "INSERT INTO kv(key, value, rev, updated) VALUES (?, ?, ?, ?)",
                (key, json.dumps(value, ensure_ascii=False), rev, updated),
            )


# ---------------------------------------------------------------------------
# 1. be3_schema_migration.py
# ---------------------------------------------------------------------------


def test_be3_migration_preserves_extended_keys_media_kinds_and_wal_backup(tmp_path: Path) -> None:
    owner_id = "local"
    now_ms = 1762800000000
    f_exam_aud = "file-exam-aud"
    f_pass_aud = "file-pass-aud"
    f_q_aud = "file-q-aud"
    f_q_pass_aud = "file-q-pass-aud"
    f_q_img = "file-q-img"
    f_docx = "file-doc-docx"
    f_weird = "file-weird-kind"
    f_orphan = "file-real-orphan"

    rich_q: dict[str, Any] = {
        "id": "q-rich-1",
        "v": 2,
        "type": "mcq",
        "topic": "Hàm số",
        "level": 1,
        "points": 0.5,
        "stem": "Cho đồ thị hàm số.",
        "options": ["A", "B", "C", "D"],
        "answer": 0,
        "explanation": "Lời giải chi tiết.",
        "blockIds": {"stem": "b1", "options": "b2", "answer": "b3", "explanation": "b4"},
        "images": [{"fileId": f_q_img, "name": "graph.png"}],
        "choiceGroup": "Nhánh A",
        "track": "python",
        "solutionSteps": ["Bước 1", "Bước 2"],
        "solutionStepsDoc": {"type": "doc", "content": []},
        "passageId": "pass-1",
        "passage": "Đoạn đọc hiểu.",
        "passageRichDoc": {"type": "doc", "content": [{"type": "paragraph"}]},
        "passageAudio": {"fileId": f_q_pass_aud, "filename": "q-passage.mp3"},
        "groupTitle": "Nhóm câu đọc",
        "groupLead": "Đọc đoạn văn sau.",
        "audio": {"fileId": f_q_aud, "filename": "q-audio.mp3"},
        "scoringMode": "partial",
        "subLevels": [0, 1, 1, 2],
        "lockPosition": True,
        "dataRefs": ["tbl-1"],
        "requirement": "YCCĐ 1",
        "independentCheck": {"status": "consistent", "version": 2},
    }
    plain_q: dict[str, Any] = {
        "id": "q-plain-2",
        "v": 1,
        "type": "essay",
        "topic": "Tự luận",
        "level": 0,
        "points": 1.0,
        "stem": "Trình bày định nghĩa.",
        "explanation": "Nêu đủ ý.",
        "blockIds": {"stem": "p1", "explanation": "p2", "rubric": "p3"},
    }
    exam_rich: dict[str, Any] = {
        "id": "exam-rich",
        "title": "Đề mở rộng Wave 9",
        "subject": "Toán",
        "grade": "10",
        "minutes": 45,
        "revision": 1,
        "questions": [rich_q, plain_q],
        "docs": [
            {"id": "d-docx", "fileId": f_docx, "name": "de-cuong.docx", "kind": "docx"},
            {"id": "d-weird", "fileId": f_weird, "name": "note.txt", "kind": "x-custom-bad"},
        ],
        "audio": [{"fileId": f_exam_aud, "filename": "exam-listening.mp3"}],
        "passages": [{"id": "pass-1", "audio": {"fileId": f_pass_aud, "filename": "pass.mp3"}}],
        "assistantSources": ["d-docx"],
        "assistantSourcePages": {"d-docx": [1, 2]},
        "strictTeacherOnly": True,
        "curriculumMode": "custom_source",
    }
    exam_plain: dict[str, Any] = {
        "id": "exam-plain",
        "title": "Đề chuẩn tối giản",
        "subject": "Toán",
        "grade": "10",
        "minutes": 45,
        "revision": 1,
        "questions": [],
        "docs": [],
    }
    state = {"version": 1, "current": "exam-rich", "exams": [exam_rich, exam_plain], "prefs": []}

    raw_audio_b64 = base64.b64encode(b"ID3fake-mp3-data").decode("ascii")
    raw_docx_b64 = base64.b64encode(b"PK\x03\x04fake-docx").decode("ascii")
    raw_png_b64 = base64.b64encode(b"\x89PNG\r\n\x1a\nfake").decode("ascii")
    raw_txt_b64 = base64.b64encode(b"plain text").decode("ascii")

    src_db = tmp_path / "src.sqlite"
    dst_db = tmp_path / "dst.sqlite"
    blobs_dir = tmp_path / "blobs"
    _create_kv_db(
        src_db,
        [
            ("state", state, 1, now_ms),
            (f"file:{f_exam_aud}", f"data:audio/mpeg;base64,{raw_audio_b64}", 1, now_ms),
            (f"file:{f_pass_aud}", f"data:audio/mpeg;base64,{raw_audio_b64}", 1, now_ms),
            (f"file:{f_q_aud}", f"data:audio/mpeg;base64,{raw_audio_b64}", 1, now_ms),
            (f"file:{f_q_pass_aud}", f"data:audio/mpeg;base64,{raw_audio_b64}", 1, now_ms),
            (f"file:{f_q_img}", f"data:image/png;base64,{raw_png_b64}", 1, now_ms),
            (
                f"file:{f_docx}",
                "data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;"
                f"base64,{raw_docx_b64}",
                1,
                now_ms,
            ),
            (f"file:{f_weird}", f"data:application/octet-stream;base64,{raw_txt_b64}", 1, now_ms),
            (f"file:{f_orphan}", f"data:image/png;base64,{raw_png_b64}", 1, now_ms),
        ],
    )

    # Tạo dst_db theo schema cũ (chỉ nhận pdf/slides/text/image) ở chế độ WAL + WAL chưa checkpoint
    old_ddl = SCHEMA_DDL.replace(
        "CHECK (kind IN ('pdf', 'slides', 'text', 'image', 'docx', 'audio'))",
        "CHECK (kind IN ('pdf', 'slides', 'text', 'image'))",
    )
    old_conn = sqlite3.connect(dst_db)
    old_conn.executescript(old_ddl)
    with old_conn:
        old_conn.execute(
            "INSERT INTO users(id, email, name, salt, password_hash, created_at) "
            "VALUES ('legacy-user', NULL, 'Cũ', NULL, NULL, 1)"
        )
    old_conn.close()
    # Ghi giả -wal/-shm cũ bên cạnh dst_db để xác nhận được dọn sạch khi ghi đè
    Path(f"{dst_db}-wal").write_bytes(b"stale-wal-garbage")
    Path(f"{dst_db}-shm").write_bytes(b"stale-shm-garbage")

    res = migrate_legacy_store(src_db, dst_db, blobs_dir)
    assert res == {"ok": True}
    assert not Path(f"{dst_db}-wal").exists()
    assert not Path(f"{dst_db}-shm").exists()

    with closing(sqlite3.connect(dst_db)) as conn:
        conn.row_factory = sqlite3.Row
        assert conn.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
        assert (
            conn.execute("SELECT COUNT(*) FROM users WHERE id = 'legacy-user'").fetchone()[0] == 1
        )

        docs_rows = {
            row["id"]: (row["kind"], row["is_orphan"])
            for row in conn.execute("SELECT id, kind, is_orphan FROM source_documents")
        }
        assert docs_rows[f_exam_aud] == ("audio", 0)
        assert docs_rows[f_pass_aud] == ("audio", 0)
        assert docs_rows[f_q_aud] == ("audio", 0)
        assert docs_rows[f_q_pass_aud] == ("audio", 0)
        assert docs_rows[f_q_img] == ("image", 0)
        assert docs_rows[f_docx] == ("docx", 0)
        assert docs_rows[f_weird] == ("text", 0)
        assert docs_rows[f_orphan] == ("image", 1)

        rebuilt = reconstruct_workspace_state(conn, owner_id)
        ex_r = next(e for e in rebuilt["exams"] if e["id"] == "exam-rich")
        ex_p = next(e for e in rebuilt["exams"] if e["id"] == "exam-plain")
        exam_keys = (
            "passages",
            "audio",
            "assistantSourcePages",
            "strictTeacherOnly",
            "curriculumMode",
        )
        for key in exam_keys:
            assert ex_r[key] == exam_rich[key]
            assert key not in ex_p

        q_r, q_p = ex_r["questions"][0], ex_r["questions"][1]
        extended_keys = (
            "choiceGroup",
            "track",
            "solutionSteps",
            "solutionStepsDoc",
            "passageId",
            "passage",
            "passageRichDoc",
            "passageAudio",
            "groupTitle",
            "groupLead",
            "audio",
            "scoringMode",
            "subLevels",
            "lockPosition",
            "dataRefs",
            "requirement",
            "independentCheck",
        )
        for key in extended_keys:
            assert q_r[key] == rich_q[key]
            assert key not in q_p

        qv_hist = get_question_version_history(conn, "q-rich-1")
        assert len(qv_hist) == 1
        for key in extended_keys:
            assert qv_hist[0]["content"][key] == rich_q[key]


# ---------------------------------------------------------------------------
# 2. workspace_store.py
# ---------------------------------------------------------------------------


def test_workspace_store_auto_sources_avoid_false_409_and_write_keeps_only_citable_docs(
    tmp_path: Path,
) -> None:
    app = create_app(tmp_path / "ws")
    with TestClient(app, headers=ORIGIN) as client:
        # Tạo personal lesson trong curriculum_sources cho Toán lớp 9
        created_cs = client.post(
            "/api/lesson-catalog/sources",
            json={
                "grade": 9,
                "subject": "Toán",
                "series": "KNTT",
                "volume": "Tập 1",
                "chapter": "Chương 1",
                "lesson": "Bài 1",
                "title": "Hệ phương trình bậc nhất",
                "license_status": "teacher_owned",
                "content_excerpt": "Hệ hai phương trình bậc nhất hai ẩn ax + by = c.",
            },
        )
        assert created_cs.status_code == 201, created_cs.text
        cs_rec = created_cs.json()

        exam_id = str(uuid4())
        exam = {
            "id": exam_id,
            "revision": 1,
            "title": "Đề Toán 9",
            "subject": "Toán",
            "grade": "9",
            "strictTeacherOnly": False,
            "matrixConfirmed": True,
            "matrix": [{"topic": "hệ phương trình", "type": "mcq", "targets": [1, 0, 0, 0]}],
            "docs": [],
            "questions": [],
            "history": [],
            "undo": [],
            "redo": [],
        }
        client.put(
            "/api/kv",
            json={"key": "state", "value": {"exams": [exam], "prefs": [], "current": exam_id}},
            headers={"If-Match": "0"},
        ).raise_for_status()

        approve_res = client.post(
            f"/api/exams/{exam_id}/matrix/approve",
            json={
                "baseRevision": 1,
                "sourceMode": "auto",
                "sourceName": "Tự động",
                "sourceText": "",
            },
        )
        assert approve_res.status_code == 200, approve_res.text

        store = app.state.store
        with store.connect() as db:
            approved = store.sources(exam_id, db)
            assert any(s.sourceKind == "curriculum_catalog" for s in approved)
            assert any(
                s.sourceKind == "document_page" and str(s.sourceId) == cs_rec["id"]
                for s in approved
            )
            # current_sources phải trả về approved mà không ném 409 stale_snapshot
            resolved = store.current_sources(exam, db)
            assert resolved == approved

        plan = store.plan(exam_id)
        assert plan is not None
        job = GenerateJob(
            jobId=uuid4(),
            examId=UUID(exam_id),
            baseRevision=1,
            ownerId=store.owner,
            sources=approved,
            **plan.model_dump(),
        )
        assert asyncio.run(store.is_current(job)) is True

        # Kiểm tra sửa học liệu cá nhân thật vẫn làm stale_snapshot
        client.patch(
            f"/api/lesson-catalog/sources/{cs_rec['id']}",
            headers={"If-Match": str(cs_rec["updated_at"])},
            json={"content_excerpt": "Nội dung đã cập nhật mới."},
        ).raise_for_status()
        with store.connect() as db:
            with pytest.raises(AIError) as stale_err:
                store.current_sources(exam, db)
            assert stale_err.value.code == "stale_snapshot"


def test_workspace_transaction_write_groups_document_pages_and_excludes_catalog(
    tmp_path: Path,
) -> None:
    store = WorkspaceStore(tmp_path / "tx")
    exam_id = uuid4()
    doc_uuid = uuid4()
    cat_uuid = UUID(lesson_catalog()[0]["id"])
    exam = {
        "id": str(exam_id),
        "revision": 1,
        "title": "Đề thử TX",
        "subject": "Toán",
        "grade": "9",
        "docs": [],
        "questions": [],
        "history": [],
        "undo": [],
        "redo": [],
    }
    store.put("state", {"exams": [exam], "current": str(exam_id)})
    plan = GenerationPlan(
        subject="Toán",
        grade="9",
        slots=(ExamSlot(topic="Hàm số", type="mcq", level=0, points=1.0),),
    )
    store.put(f"matrix:{exam_id}", plan.model_dump(mode="json", exclude_none=True))
    frag_p1 = SourceFragment(
        ownerId="local",
        sourceId=doc_uuid,
        sourceVersion=2,
        locator=Locator(kind="page", index=1),
        text="Nội dung trang 1 tài liệu thật.",
        sourceKind="document_page",
    )
    frag_p3 = SourceFragment(
        ownerId="local",
        sourceId=doc_uuid,
        sourceVersion=2,
        locator=Locator(kind="page", index=3),
        text="Nội dung trang 3 tài liệu thật.",
        sourceKind="document_page",
    )
    frag_cat = SourceFragment(
        ownerId="local",
        sourceId=cat_uuid,
        sourceVersion=1,
        locator=Locator(kind="page", index=1),
        text="YCCĐ mục lục SGK không được phép trích dẫn.",
        sourceKind="curriculum_catalog",
    )
    store.put(
        f"matrix-source:{exam_id}",
        [
            frag_p1.model_dump(mode="json"),
            frag_p3.model_dump(mode="json"),
            frag_cat.model_dump(mode="json"),
        ],
    )
    store.put(f"matrix-source-name:{exam_id}", "Tài liệu hỗn hợp")

    job_id = uuid4()
    q_id = uuid4()
    new_exam = copy.deepcopy(exam)
    new_exam["questions"] = [
        {
            "id": str(q_id),
            "v": 1,
            "type": "mcq",
            "stem": "Câu 1",
            "options": ["A", "B", "C", "D"],
            "answer": 0,
            "evidence": [],
        }
    ]
    receipt = PatchReceipt(
        jobId=job_id,
        examId=exam_id,
        baseRevision=1,
        revision=2,
        changedQuestionIds=(q_id,),
    )
    with store.transaction("local", exam_id, job_id) as tx:
        tx.write(new_exam, receipt)

    saved = store.exam(exam_id)[1]
    assert len(saved["docs"]) == 1
    assert saved["docs"][0]["id"] == str(doc_uuid)
    assert [p["number"] for p in saved["docs"][0]["pages"]] == [1, 3]
    assert "Nội dung trang 1 tài liệu thật." in saved["docs"][0]["text"]
    assert "Nội dung trang 3 tài liệu thật." in saved["docs"][0]["text"]
    assert str(cat_uuid) not in {d["id"] for d in saved["docs"]}
    assert "YCCĐ mục lục SGK" not in saved["quote"]["text"]
    assert "Nội dung trang 1 tài liệu thật." in saved["quote"]["text"]
    assert "Nội dung trang 3 tài liệu thật." in saved["quote"]["text"]
    assert len(saved["quote"]["versions"]) == 1
    assert saved["quote"]["versions"][0]["docId"] == str(doc_uuid)


def test_workspace_transaction_write_catalog_only_leaves_docs_and_quote_empty(
    tmp_path: Path,
) -> None:
    store = WorkspaceStore(tmp_path / "tx-cat")
    exam_id = uuid4()
    cat_uuid = UUID(lesson_catalog()[0]["id"])
    exam = {
        "id": str(exam_id),
        "revision": 1,
        "title": "Đề chỉ có YCCĐ",
        "subject": "Toán",
        "grade": "9",
        "docs": [],
        "questions": [],
        "history": [],
        "undo": [],
        "redo": [],
    }
    store.put("state", {"exams": [exam], "current": str(exam_id)})
    frag_cat = SourceFragment(
        ownerId="local",
        sourceId=cat_uuid,
        sourceVersion=1,
        locator=Locator(kind="page", index=1),
        text="YCCĐ định hướng.",
        sourceKind="curriculum_catalog",
    )
    store.put(f"matrix-source:{exam_id}", [frag_cat.model_dump(mode="json")])
    store.put(f"matrix-source-name:{exam_id}", "Mục lục SGK")

    job_id = uuid4()
    receipt = PatchReceipt(
        jobId=job_id, examId=exam_id, baseRevision=1, revision=2, changedQuestionIds=()
    )
    with store.transaction("local", exam_id, job_id) as tx:
        tx.write(copy.deepcopy(exam), receipt)

    saved = store.exam(exam_id)[1]
    assert saved["docs"] == []
    assert "quote" not in saved


# ---------------------------------------------------------------------------
# 3. ai_cache.py, ai_router.py, workspace_agent.py, poc_scoped_patch.py
# ---------------------------------------------------------------------------


def test_owner_cache_and_connection_stamp_payload_track_models_and_enabled_providers(
    tmp_path: Path,
) -> None:
    owner = SimpleNamespace(
        connection_stamp="fixed-stamp",
        enabled_ai_providers=["agy", "gemini"],
        gemini_model="gemini-3.6-flash",
        review_gemini_model="gemini-3.8-flash",
        model="qwen2.5:7b",
        review_model="qwen2.5:14b",
    )
    c0 = owner_cache(owner)
    assert owner_cache(owner) is c0

    for attr, val in (
        ("enabled_ai_providers", ["gemini"]),
        ("gemini_model", "gemini-4-hydrogen"),
        ("review_gemini_model", "gemini-3.6-flash"),
        ("model", "qwen3:8b"),
        ("review_model", "qwen3:14b"),
    ):
        prev = getattr(owner, attr)
        setattr(owner, attr, val)
        c_new = owner_cache(owner)
        assert c_new is not c0
        c0 = c_new
        setattr(owner, attr, prev)
        c0 = owner_cache(owner)

    agent = AgentGeneration(
        store=None, model="qwen2.5:7b", directory=tmp_path / "ag", job_status=None
    )
    st0 = agent.connection_stamp
    sh0 = agent.shared_connection_stamp
    for attr, val in (
        ("enabled_ai_providers", ["gemini"]),
        ("gemini_model", "gemini-3.8-flash"),
        ("review_gemini_model", "gemini-4-hydrogen"),
        ("model", "qwen3:14b"),
        ("review_model", "qwen3:8b"),
    ):
        setattr(agent, attr, val)
        assert agent.connection_stamp != st0
        assert agent.shared_connection_stamp != sh0
        st0 = agent.connection_stamp
        sh0 = agent.shared_connection_stamp


def test_fixed_task_router_checks_available_before_cache_and_keys_by_channel_models() -> None:
    async def run() -> None:
        calls: list[str] = []

        async def agy(_p: str, _b: dict[str, Any]) -> dict[str, Any]:
            calls.append("agy")
            return {"content": '{"source":"agy"}'}

        async def deepseek(_p: str, _b: dict[str, Any]) -> dict[str, Any]:
            calls.append("deepseek")
            return {"content": '{"source":"deepseek"}'}

        owner = SimpleNamespace(connection_stamp="cfg-1")
        cb = CircuitBreaker()
        router_v1 = FixedTaskRouter(
            {"agy": agy, "deepseek_chat": deepseek},
            circuit_breaker=cb,
            cache_owner=owner,
            provider_models={"agy": "claude-sonnet-4", "deepseek_chat": "deepseek-chat"},
        )
        res1 = await router_v1(M04_GEN_STANDARD, {"messages": [{"role": "user", "content": "q"}]})
        assert res1["providerFamily"] == "agy"
        assert calls == ["agy"]

        # Đổi model của kênh trong provider_models -> không dùng nhầm cache của model cũ
        router_v2 = FixedTaskRouter(
            {"agy": agy, "deepseek_chat": deepseek},
            circuit_breaker=cb,
            cache_owner=owner,
            provider_models={"agy": "gemini-3.6-pro", "deepseek_chat": "deepseek-chat"},
        )
        res2 = await router_v2(M04_GEN_STANDARD, {"messages": [{"role": "user", "content": "q"}]})
        assert not res2.get("cacheHit")
        assert calls == ["agy", "agy"]

        # Ngắt mạch kênh agy -> available đổi sang ["deepseek_chat"], không trả cacheHit từ agy
        cb.record_failure("agy", reason="provider_timeout")
        res3 = await router_v1(M04_GEN_STANDARD, {"messages": [{"role": "user", "content": "q"}]})
        assert res3["providerFamily"] == "deepseek_chat"
        assert calls == ["agy", "agy", "deepseek"]

        # Ngắt mạch cả deepseek_chat -> ném provider_unavailable TRƯỚC khi tra cache.get
        cb.record_failure("deepseek_chat", reason="provider_timeout")
        with pytest.raises(AIError) as err:
            await router_v1(M04_GEN_STANDARD, {"messages": [{"role": "user", "content": "q"}]})
        assert err.value.code == "provider_unavailable"

    asyncio.run(run())


def test_poc_scoped_patch_enforces_page_lock_citable_policy_and_router_validate_result(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(poc_connections, "detect_agy_cli", lambda _custom="": None)
    monkeypatch.setattr(workspace_agent, "detect_agy_cli", lambda _custom="": None)

    q_id = str(uuid4())
    blk_stem, blk_opt, blk_ans, blk_exp = (str(uuid4()) for _ in range(4))
    question = {
        "id": q_id,
        "v": 1,
        "type": "mcq",
        "stem": "Câu hỏi gốc?",
        "options": ["A", "B", "C", "D"],
        "answer": 0,
        "explanation": "Giải thích gốc.",
        "blockIds": {
            "stem": blk_stem,
            "options": blk_opt,
            "answer": blk_ans,
            "explanation": blk_exp,
        },
    }
    doc_id = str(uuid4())
    exam = {
        "id": str(uuid4()),
        "revision": 1,
        "questions": [question],
        "docs": [
            {
                "id": doc_id,
                "name": "Tài liệu GV",
                "licenseStatus": "teacher_owned",
                "selectedPages": [2],
                "pages": [
                    {"number": 1, "text": "TRANG_CAM_KHONG_DUOC_DOC"},
                    {"number": 2, "text": "TRANG_DUOC_PHEP_DOC"},
                ],
            }
        ],
        "assistantSources": [doc_id],
        "assistantSourcePages": {doc_id: [2]},
    }

    captured_prompts: list[dict[str, Any]] = []
    valid_edits = [
        {"blockId": blk_stem, "op": "replace", "content": "Câu hỏi đã viết lại rõ hơn?"},
        {"blockId": blk_opt, "op": "replace", "content": question["options"]},
        {"blockId": blk_ans, "op": "replace", "content": 0},
        {"blockId": blk_exp, "op": "replace", "content": "Giải thích mới."},
    ]

    async def bad_primary(_purpose: str, _body: dict[str, Any]) -> dict[str, Any]:
        return {"content": "not-valid-draft-json"}

    async def good_backup(purpose: str, body: dict[str, Any]) -> dict[str, Any]:
        captured_prompts.append(body)
        if purpose in {M10_SCOPED_PATCH, "scoped_patch"}:
            return {"content": json.dumps({"edits": valid_edits, "message": "Đã sửa."})}
        if purpose in {M06_BLIND_SOLVE, "scoped_patch_blind"}:
            return {
                "content": json.dumps(
                    {
                        "reviews": [
                            {
                                "ordinal": 0,
                                "answer": 0,
                                "uncertain": False,
                                "optionVerdicts": [
                                    "correct",
                                    "incorrect",
                                    "incorrect",
                                    "incorrect",
                                ],
                            }
                        ]
                    }
                )
            }
        assert purpose in {M07_DISTRACTOR_CHECK, "scoped_patch_explanation"}
        return {"content": json.dumps({"reviews": [{"ordinal": 0, "agrees": True}]})}

    app = create_app(tmp_path / "scoped")
    app.state.provider.fixed_router_enabled = True
    app.state.provider.deepseek_key = "sk-fake-wave9-key-1234"
    app.state.store.put("state", {"exams": [exam], "current": exam["id"]})

    # Router giả dùng chính FixedTaskRouter thật để kiểm validate_result kích hoạt fallback
    router = FixedTaskRouter(
        {"deepseek_chat": bad_primary, "gemini_flash": good_backup},
        cache_owner=app.state.provider,
    )
    monkeypatch.setattr(
        "mach_backend.poc_scoped_patch._build_default_patch_router",
        lambda *_a, **_kw: router,
    )
    # Kiểm tra qua install_scoped_patch với FixedTaskRouter + validate_result
    import asyncio as _asyncio

    from mach_backend.poc_scoped_patch import install_scoped_patch

    sub_app = FastAPI()

    @sub_app.exception_handler(AIError)
    async def _err(_req: Any, exc: AIError):
        from fastapi.responses import JSONResponse

        return JSONResponse(
            {"error": str(exc), "code": exc.code},
            status_code=exc.http_status or 409,
        )

    sub_app.state.runner = SimpleNamespace(active=False)
    install_scoped_patch(
        sub_app,
        app.state.store,
        app.state.provider,
        None,
        tmp_path / "scoped",
        _asyncio.Lock(),
        router_factory=lambda *_a, **_kw: router,
    )

    with TestClient(sub_app, headers=ORIGIN) as client:
        req = {
            "exam": {"id": exam["id"], "revision": 1},
            "scopes": [
                {
                    "id": q_id,
                    "version": 1,
                    "blockId": blk_stem,
                    "field": "stem",
                    "wholeField": True,
                }
            ],
            "request": "Làm rõ câu hỏi",
            "consent": True,
        }
        res = client.post("/api/assistant/patch", json=req)
        assert res.status_code == 200, res.text
        prompt_dump = json.dumps(captured_prompts, ensure_ascii=False)
        assert "TRANG_DUOC_PHEP_DOC" in prompt_dump
        assert "TRANG_CAM_KHONG_DUOC_DOC" not in prompt_dump

        # Đổi nguồn sang restricted -> phải bị require_citable_source chặn 403
        restricted_state = app.state.store.get("state")["value"]
        restricted_state["exams"][0]["docs"][0]["licenseStatus"] = "restricted"
        app.state.store.put("state", restricted_state)
        blocked = client.post("/api/assistant/patch", json=req)
        assert blocked.status_code == 403
        assert blocked.json()["code"] == "source_license_restricted"


# ---------------------------------------------------------------------------
# 4. deepseek_model.py, gemini_model.py, ai_safety.py, local_workspace.py
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("raw", "expected_code"),
    [
        (b'{"choices":null}', "invalid_response"),
        (b"[]", "invalid_response"),
        (b"not-json", "invalid_response"),
        (b'{"choices":[null]}', "invalid_response"),
        (
            b'{"choices":[{"finish_reason":"tool_calls","message":{"role":"assistant",'
            b'"tool_calls":[{"id":"call-1","function":null}]}}]}',
            "invalid_response",
        ),
        (
            b'{"choices":[{"finish_reason":"stop","message":{"role":"assistant",'
            b'"content":"   \\n\\t  "}}]}',
            "provider_empty_response",
        ),
    ],
)
def test_deepseek_malformed_or_whitespace_http200_uses_router_backup(
    tmp_path: Path, raw: bytes, expected_code: str
) -> None:
    async def run() -> None:
        calls: list[str] = []

        async def backup(_p: str, _b: dict[str, Any]) -> dict[str, Any]:
            calls.append("backup")
            return {"content": '{"ok":true}'}

        async with httpx.AsyncClient(
            transport=httpx.MockTransport(lambda _req: httpx.Response(200, content=raw))
        ) as client:
            ds = DeepSeekModel(
                client,
                "sk-fake-ds-key-9999",
                RunLog(tmp_path / "ds-bad"),
                auto_fallback=False,
            )
            with pytest.raises(AIError) as direct_err:
                await ds("agent", {"messages": [{"role": "user", "content": "hi"}]})
            assert direct_err.value.code == expected_code

            router = FixedTaskRouter({"deepseek_chat": ds, "agy": backup})
            reply = await router(
                M10_SCOPED_PATCH,
                {"messages": [{"role": "user", "content": "hi"}]},
                provider_order=("deepseek_chat", "agy"),
            )
            assert reply["providerFamily"] == "agy"
            assert calls == ["backup"]

    asyncio.run(run())


@pytest.mark.parametrize(
    "payload",
    [
        {"candidates": [{"finishReason": "STOP", "content": {"parts": []}}]},
        {"candidates": [{"finishReason": "STOP", "content": {"parts": [{"text": "   \n"}]}}]},
        {
            "candidates": [
                {"finishReason": "STOP", "content": {"parts": [{"text": "nháp", "thought": True}]}}
            ]
        },
        {"candidates": [{"finishReason": "STOP", "content": None}]},
    ],
)
def test_gemini_vertex_empty_response_raises_and_falls_back(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, payload: dict[str, Any]
) -> None:
    monkeypatch.setenv("MACH_GEMINI_VERTEX_EXPRESS", "1")

    async def run() -> None:
        async def backup(_p: str, _b: dict[str, Any]) -> dict[str, Any]:
            return {"content": '{"ok":true}'}

        async with httpx.AsyncClient(
            transport=httpx.MockTransport(lambda _req: httpx.Response(200, json=payload))
        ) as client:
            gm = GeminiModel(
                client,
                "AQ.vertex-empty-key-1234",
                RunLog(tmp_path / "gm-vx"),
                auto_fallback=False,
            )
            with pytest.raises(AIError) as err:
                await gm("agent", {"messages": [{"role": "user", "content": "hi"}]})
            assert err.value.code == "provider_empty_response"

            router = FixedTaskRouter({"gemini_flash": gm, "agy": backup})
            reply = await router(
                M10_SCOPED_PATCH,
                {"messages": [{"role": "user", "content": "hi"}]},
                provider_order=("gemini_flash", "agy"),
            )
            assert reply["providerFamily"] == "agy"

    asyncio.run(run())


def test_stream_chat_guards_none_content_incomplete_finish_reason_and_zero_tokens(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("MACH_GEMINI_VERTEX_EXPRESS", "1")

    async def run() -> None:
        # 1. Gemini stream: cand0.content=None + finishReason="MAX_TOKENS" -> incomplete_response
        def gm_incomplete(_req: httpx.Request) -> httpx.Response:
            body = b'data: {"candidates":[{"content":null,"finishReason":"MAX_TOKENS"}]}\n\n'
            return httpx.Response(200, content=body, headers={"content-type": "text/event-stream"})

        async with httpx.AsyncClient(transport=httpx.MockTransport(gm_incomplete)) as c1:
            gm = GeminiModel(c1, "AQ.vertex-stream-key-12", RunLog(tmp_path / "g1"))
            with pytest.raises(AIError) as err1:
                async for _ in gm.stream_chat([{"role": "user", "content": "hi"}]):
                    pass
            assert err1.value.code == "incomplete_response"

        # 2. Gemini stream: content=None + finishReason="STOP" + 0 tokens -> provider_empty_response
        def gm_empty(_req: httpx.Request) -> httpx.Response:
            body = b'data: {"candidates":[{"content":null,"finishReason":"STOP"}]}\n\n'
            return httpx.Response(200, content=body, headers={"content-type": "text/event-stream"})

        async with httpx.AsyncClient(transport=httpx.MockTransport(gm_empty)) as c2:
            gm2 = GeminiModel(
                c2, "AQ.vertex-stream-key-12", RunLog(tmp_path / "g2"), auto_fallback=False
            )
            with pytest.raises(AIError) as err2:
                async for _ in gm2.stream_chat([{"role": "user", "content": "hi"}]):
                    pass
            assert err2.value.code == "provider_empty_response"

        # 3. DeepSeek stream: choices=null + finish_reason="length" -> incomplete_response
        def ds_incomplete(_req: httpx.Request) -> httpx.Response:
            body = (
                'data: {"choices":null}\n\n'
                'data: {"choices":[{"delta":{"content":"Một phần"},"finish_reason":"length"}]}\n\n'
                "data: [DONE]\n\n"
            ).encode()
            return httpx.Response(200, content=body, headers={"content-type": "text/event-stream"})

        async with httpx.AsyncClient(transport=httpx.MockTransport(ds_incomplete)) as c3:
            ds = DeepSeekModel(c3, "sk-fake-ds-key-9999", RunLog(tmp_path / "d1"))
            with pytest.raises(AIError) as err3:
                async for _ in ds.stream_chat([{"role": "user", "content": "hi"}]):
                    pass
            assert err3.value.code == "incomplete_response"

        # 4. DeepSeek stream: 0 tokens -> provider_empty_response
        def ds_empty(_req: httpx.Request) -> httpx.Response:
            body = (
                b'data: {"choices":[{"delta":{"content":"   "},"finish_reason":"stop"}]}\n\n'
                b"data: [DONE]\n\n"
            )
            return httpx.Response(200, content=body, headers={"content-type": "text/event-stream"})

        async with httpx.AsyncClient(transport=httpx.MockTransport(ds_empty)) as c4:
            ds2 = DeepSeekModel(c4, "sk-fake-ds-key-9999", RunLog(tmp_path / "d2"))
            with pytest.raises(AIError) as err4:
                async for _ in ds2.stream_chat([{"role": "user", "content": "hi"}]):
                    pass
            assert err4.value.code == "provider_empty_response"

    asyncio.run(run())


def test_open_shielded_stream_and_local_workspace_shield_aclose(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # 1. Kiểm helper _open_shielded_stream đóng CM an toàn ngay cả khi scope ngoài bị hủy
    closed_cleanly = False

    class FakeCM:
        async def __aenter__(self) -> str:
            return "resp"

        async def __aexit__(self, _exc_type: Any, _exc: Any, _tb: Any) -> bool:
            nonlocal closed_cleanly
            await anyio.sleep(0.01)
            closed_cleanly = True
            return False

    class FakeClient:
        def stream(self, _method: str, _url: str, **_kwargs: Any) -> FakeCM:
            return FakeCM()

    async def run_shield_check() -> None:
        with anyio.CancelScope() as outer:
            async with _open_shielded_stream(FakeClient(), "POST", "https://example.test"):
                outer.cancel()
                await anyio.sleep(0.1)

    anyio.run(run_shield_check)
    assert closed_cleanly is True

    # 2. Kiểm local_workspace bọc shielded aclose() cho ds_inst.stream_chat & gm_inst.stream_chat
    closed_providers: list[str] = []

    class ClosingFakeDS:
        def __init__(self, *_a: Any, **_kw: Any) -> None:
            pass

        async def stream_chat(self, *_a: Any, **_kw: Any) -> AsyncIterator[dict[str, Any]]:
            try:
                yield {"type": "delta", "text": "Từ DS."}
                yield {"type": "done", "model": "deepseek-chat"}
            finally:
                closed_providers.append("deepseek")

    class ClosingFakeGM:
        def __init__(self, *_a: Any, **_kw: Any) -> None:
            pass

        async def stream_chat(self, *_a: Any, **_kw: Any) -> AsyncIterator[dict[str, Any]]:
            try:
                yield {"type": "delta", "text": "Từ GM."}
                yield {"type": "done", "model": "gemini-3.6-flash"}
            finally:
                closed_providers.append("gemini")

    monkeypatch.setattr(local_workspace, "DeepSeekModel", ClosingFakeDS)
    monkeypatch.setattr(local_workspace, "GeminiModel", ClosingFakeGM)
    monkeypatch.setattr(poc_connections, "detect_agy_cli", lambda _p="": None)
    monkeypatch.setattr(workspace_agent, "detect_agy_cli", lambda _p="": None)

    app = create_app(tmp_path / "ws-stream")
    with TestClient(app, headers=ORIGIN) as client:
        client.post(
            "/api/config",
            json={
                "saveLocally": False,
                "enabledProviders": ["deepseek"],
                "routes": {"generate": "deepseek", "check": "deepseek"},
                "deepseek": {"key": "sk-fake-ds-stream-99"},
            },
        ).raise_for_status()
        with client.stream(
            "POST", "/api/assistant/chat/stream", json={"text": "Chào", "consent": True}
        ) as r1:
            assert r1.status_code == 200
            r1.read()

        client.post(
            "/api/config",
            json={
                "saveLocally": False,
                "enabledProviders": ["gemini"],
                "routes": {"generate": "gemini", "check": "gemini"},
                "gemini": {"key": "AIza-fake-gm-stream-99", "freeTierConfirmed": True},
            },
        ).raise_for_status()
        with client.stream(
            "POST", "/api/assistant/chat/stream", json={"text": "Chào", "consent": True}
        ) as r2:
            assert r2.status_code == 200
            r2.read()

    assert closed_providers == ["deepseek", "gemini"]


# ---------------------------------------------------------------------------
# 5. hybrid_retrieval.py & curriculum_sources.py
# ---------------------------------------------------------------------------


def test_hybrid_retrieval_diacritic_stopwords_keep_textbook_terms_and_ro_sqlite(
    tmp_path: Path,
) -> None:
    assert "đó" in VI_DIACRITIC_STOPWORDS and "đồ" not in VI_DIACRITIC_STOPWORDS
    assert "do" not in VI_STOPWORDS and "co" not in VI_STOPWORDS

    terms = ["đồ thị", "đô thị", "dạ dày", "cơ thể", "bào tử", "mã đề", "vị thế"]
    db_file = tmp_path / "rag_ro.sqlite"
    with closing(sqlite3.connect(db_file)) as rw_conn:
        pages = [
            {
                "number": idx + 1,
                "text": f"Chủ đề bài học về {term} trong chương trình phổ thông.",
            }
            for idx, term in enumerate(terms)
        ]
        index_document_chunks(rw_conn, "teacher-1", "doc-sgk", pages, version=1, title="SGK")

    # Mở DB chỉ đọc ?mode=ro và chạy search_hybrid_chunks -> 0 DDL / 0 conn.commit()
    with closing(sqlite3.connect(f"{db_file.as_uri()}?mode=ro", uri=True)) as ro_conn:
        for term in terms:
            hits = search_hybrid_chunks(ro_conn, "teacher-1", term, ["doc-sgk"])
            assert hits, f"Thuật ngữ SGK bị mất trong tìm kiếm: {term}"
            assert term in hits[0]["text"]
            frags = [
                SourceFragment(
                    ownerId="teacher-1",
                    sourceId=uuid4(),
                    sourceVersion=1,
                    locator=Locator(kind="page", index=1),
                    text=f"Kiến thức trọng tâm về {term} lớp 10.",
                )
            ]
            assert len(rank_source_fragments(term, frags, top_k=3)) == 1

        # Câu toàn hư từ vẫn trả []
        assert (
            search_hybrid_chunks(ro_conn, "teacher-1", "của và là như thế nào", ["doc-sgk"]) == []
        )
        assert rank_source_fragments("của và là như thế nào", frags, top_k=3) == []

    # DB ?mode=ro chưa từng có bảng source_chunks cũng không lỗi DDL
    empty_db = tmp_path / "empty.sqlite"
    with closing(sqlite3.connect(empty_db)) as c:
        c.execute("CREATE TABLE kv(k TEXT PRIMARY KEY)")
        c.commit()
    with closing(sqlite3.connect(f"{empty_db.as_uri()}?mode=ro", uri=True)) as empty_ro:
        assert search_hybrid_chunks(empty_ro, "teacher-1", "đồ thị", ["doc-sgk"]) == []

    assert tokenize_vi_search("đồ thị") == ["do", "thi"]


def test_curriculum_sources_nfc_excerpt_and_if_match_quotes_weak(tmp_path: Path) -> None:
    nfd_excerpt = unicodedata.normalize("NFD", "Định nghĩa đồ thị hàm số bậc nhất.")
    nfc_excerpt = unicodedata.normalize("NFC", nfd_excerpt)
    assert nfd_excerpt != nfc_excerpt

    created_model = CurriculumSourceCreate(
        grade=10,
        subject="Toán",
        title="Đồ thị hàm số",
        content_excerpt=nfd_excerpt,
    )
    assert created_model.content_excerpt == nfc_excerpt

    updated_model = CurriculumSourceUpdate(content_excerpt=nfd_excerpt)
    assert updated_model.content_excerpt == nfc_excerpt

    payload_nfd = {
        "grade": 10,
        "subject": "Toán",
        "series": "",
        "volume": "",
        "chapter": "",
        "lesson": "",
        "title": "Đồ thị hàm số",
        "license_status": "allowed",
        "license_note": "",
        "source_origin": "",
        "locator": "",
        "content_excerpt": nfd_excerpt,
    }
    payload_nfc = {**payload_nfd, "content_excerpt": nfc_excerpt}
    assert compute_source_sha256(payload_nfd) == compute_source_sha256(payload_nfc)

    app = FastAPI()
    install_curriculum_sources(app, tmp_path / "cs.sqlite", owner_resolver=lambda _r: "teacher-1")
    with TestClient(app) as client:
        res = client.post("/api/lesson-catalog/sources", json=payload_nfd)
        assert res.status_code == 201, res.text
        rec = res.json()
        assert rec["content_excerpt"] == nfc_excerpt
        assert rec["sha256"] == compute_source_sha256(payload_nfc)

        # If-Match bọc ngoặc kép
        p1 = client.patch(
            f"/api/lesson-catalog/sources/{rec['id']}",
            headers={"If-Match": f'"{rec["updated_at"]}"'},
            json={"content_excerpt": unicodedata.normalize("NFD", "Đoạn mới lần 1.")},
        )
        assert p1.status_code == 200, p1.text
        assert p1.json()["content_excerpt"] == "Đoạn mới lần 1."

        # If-Match dạng weak ETag W/"..."
        p2 = client.patch(
            f"/api/lesson-catalog/sources/{rec['id']}",
            headers={"If-Match": f'W/"{p1.json()["updated_at"]}"'},
            json={"content_excerpt": "Đoạn mới lần 2."},
        )
        assert p2.status_code == 200, p2.text

        # If-Match sai vẫn trả 409 stale_snapshot
        stale = client.patch(
            f"/api/lesson-catalog/sources/{rec['id']}",
            headers={"If-Match": f'W/"{rec["updated_at"]}"'},
            json={"title": "Cũ"},
        )
        assert stale.status_code == 409
        assert stale.json()["code"] == "stale_snapshot"
