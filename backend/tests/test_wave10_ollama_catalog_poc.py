"""Kiểm thử Wave 10: Ollama, MatrixProvider, PoC Review, Lesson Catalog & Stream Shield."""

from __future__ import annotations

import asyncio
import io
import json
import zipfile
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any
from uuid import uuid4

import anyio
import httpx
import pytest
from fastapi.testclient import TestClient

from mach_backend import local_workspace, poc_connections, poc_matrix, workspace_agent
from mach_backend.ai_contract import (
    AIError,
    BlockTarget,
    Locator,
    PatchJob,
    SourceFragment,
)
from mach_backend.ai_questions import BlindQuestion, CheckJob, ExamSlot, GenerateJob
from mach_backend.ai_service import MAX_RESPONSE_BYTES, OllamaProvider, check_question
from mach_backend.lesson_catalog import search_lesson_catalog
from mach_backend.local_workspace import create_app
from mach_backend.matrix_agent import candidate_proposal, sha256_json
from mach_backend.matrix_provider import MatrixProvider
from mach_backend.ollama_protocol import evidence_format, generation_format, rebuild_patch
from mach_backend.patch_confirmation import PendingGeneration
from mach_backend.poc_matrix import LocalModel, RunLog, _is_loopback
from mach_backend.poc_review import review_pack

ORIGIN = {"Origin": "http://testserver"}


def _doc_source(
    owner_id: str = "teacher-1",
    *,
    text: str = "Đoạn nguồn hợp lệ từ trang tài liệu thật dùng trích dẫn.",
    kind: str = "document_page",
) -> SourceFragment:
    return SourceFragment(
        ownerId=owner_id,
        sourceId=uuid4(),
        sourceVersion=1,
        locator=Locator(kind="page", index=1),
        text=text,
        sourceKind=kind,  # type: ignore[arg-type]
    )


def _generate_job(
    sources: tuple[SourceFragment, ...],
    *,
    require_evidence: bool = True,
    slots: tuple[ExamSlot, ...] | None = None,
) -> GenerateJob:
    return GenerateJob(
        jobId=uuid4(),
        examId=uuid4(),
        baseRevision=1,
        ownerId="teacher-1",
        subject="Toán",
        grade="9",
        requireEvidence=require_evidence,
        slots=slots or (ExamSlot(type="mcq", topic="Phương trình", level=0, pointsQ4=40),),
        sources=sources,
    )


def _check_job(sources: tuple[SourceFragment, ...], *, require_evidence: bool = False) -> CheckJob:
    return CheckJob(
        jobId=uuid4(),
        examId=uuid4(),
        baseRevision=1,
        ownerId="teacher-1",
        requireEvidence=require_evidence,
        sources=sources,
        question=BlindQuestion(
            questionId=uuid4(),
            questionVersion=1,
            type="mcq",
            stem="Giá trị đúng là bao nhiêu?",
            options=("1", "2", "3", "4"),
        ),
    )


# ---------------------------------------------------------------------------
# 1. poc_matrix.py & local_workspace.py
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("url", "expected"),
    [
        ("http://127.0.0.1:11434", True),
        ("http://localhost:11434", True),
        ("http://[::1]:11434", True),
        ("http://example.com:11434", False),
        ("", False),
        ("http://[::1", False),
        ("://bad-url", False),
        ("http://bad:port", False),
    ],
)
def test_is_loopback_handles_invalid_urls_without_raising(url: str, expected: bool) -> None:
    assert _is_loopback(url) is expected


@pytest.mark.parametrize(
    ("raw_body", "expected_code"),
    [
        (b"not-valid-json", "invalid_response"),
        (b"[1, 2, 3]", "invalid_response"),
        (b"null", "invalid_response"),
        (
            b'{"done": true, "message": {"role": "assistant", "content": "   \\n\\t  "}}',
            "provider_empty_response",
        ),
        (
            (
                b'{"done": true, "done_reason": "length", '
                b'"message": {"role": "assistant", "content": "ok"}}'
            ),
            "incomplete_response",
        ),
    ],
)
def test_local_model_call_guards_json_shape_and_empty_content(
    tmp_path: Path, raw_body: bytes, expected_code: str
) -> None:
    async def run() -> None:
        async with httpx.AsyncClient(
            transport=httpx.MockTransport(lambda _req: httpx.Response(200, content=raw_body))
        ) as client:
            model = LocalModel(client, "qwen2.5:7b", RunLog(tmp_path / "log"))
            with pytest.raises(AIError) as err:
                await model("chat", {"messages": [{"role": "user", "content": "Chào"}]})
            assert err.value.code == expected_code

    asyncio.run(run())


def test_local_model_call_allows_empty_content_when_native_tool_calls_present(
    tmp_path: Path,
) -> None:
    payload = {
        "done": True,
        "done_reason": "stop",
        "message": {
            "role": "assistant",
            "content": "",
            "tool_calls": [{"function": {"name": "check_exam", "arguments": {"questions": []}}}],
        },
    }

    async def run() -> dict[str, Any]:
        async with httpx.AsyncClient(
            transport=httpx.MockTransport(lambda _req: httpx.Response(200, json=payload))
        ) as client:
            model = LocalModel(
                client, "qwen2.5:7b", RunLog(tmp_path / "native-tool"), protocol="native"
            )
            return await model(
                "agent",
                {"messages": [{"role": "user", "content": "Chào"}], "tools": []},
            )

    msg = asyncio.run(run())
    assert msg["tool_calls"][0]["function"]["name"] == "check_exam"


def test_local_model_call_structured_empty_content_raises_provider_empty_response(
    tmp_path: Path,
) -> None:
    async def run() -> None:
        async with httpx.AsyncClient(
            transport=httpx.MockTransport(
                lambda _req: httpx.Response(
                    200,
                    json={"done": True, "message": {"role": "assistant", "content": "   "}},
                )
            )
        ) as client:
            model = LocalModel(
                client, "qwen2.5:7b", RunLog(tmp_path / "struct-empty"), protocol="structured"
            )
            with pytest.raises(AIError) as err:
                await model("agent", {"messages": [{"role": "user", "content": "Chào"}]})
            assert err.value.code == "provider_empty_response"

    asyncio.run(run())


def test_local_model_stream_chat_guards_limits_chunks_errors_and_done_state(tmp_path: Path) -> None:
    async def run() -> None:
        # 1. Vượt MAX_RESPONSE_BYTES -> result_limit
        big_line = (
            json.dumps(
                {"message": {"role": "assistant", "content": "a" * (MAX_RESPONSE_BYTES + 10)}}
            )
            + "\n"
        ).encode()
        async with httpx.AsyncClient(
            transport=httpx.MockTransport(lambda _req: httpx.Response(200, content=big_line))
        ) as c1:
            m1 = LocalModel(c1, "qwen2.5:7b", RunLog(tmp_path / "s-limit"))
            with pytest.raises(AIError) as e1:
                async for _ in m1.stream_chat([{"role": "user", "content": "hi"}]):
                    pass
            assert e1.value.code == "result_limit"

        # 2. Chunk không phải dict bị bỏ qua an toàn, còn luồng hợp lệ vẫn hoàn tất
        mixed_lines = (
            b"123\n"
            b'["ignore-me"]\n'
            b"null\n"
            + json.dumps(
                {"message": {"role": "assistant", "content": "Xin chào"}, "done": False}
            ).encode()
            + b"\n"
            + json.dumps({"done": True, "done_reason": "stop"}).encode()
            + b"\n"
        )
        async with httpx.AsyncClient(
            transport=httpx.MockTransport(lambda _req: httpx.Response(200, content=mixed_lines))
        ) as c2:
            m2 = LocalModel(c2, "qwen2.5:7b", RunLog(tmp_path / "s-ok"))
            events = [ev async for ev in m2.stream_chat([{"role": "user", "content": "hi"}])]
        assert events[0] == {"type": "delta", "text": "Xin chào"}
        assert events[-1]["type"] == "done" and events[-1]["text"] == "Xin chào"

        # 3. chunk.get("error") -> provider_unavailable
        err_lines = json.dumps({"error": "model runner stopped"}).encode() + b"\n"
        async with httpx.AsyncClient(
            transport=httpx.MockTransport(lambda _req: httpx.Response(200, content=err_lines))
        ) as c3:
            m3 = LocalModel(c3, "qwen2.5:7b", RunLog(tmp_path / "s-err"))
            with pytest.raises(AIError) as e3:
                async for _ in m3.stream_chat([{"role": "user", "content": "hi"}]):
                    pass
            assert e3.value.code == "provider_unavailable"

        # 4. done_reason="length" -> incomplete_response
        trunc_lines = (
            json.dumps({"message": {"role": "assistant", "content": "Cắt"}, "done": False}).encode()
            + b"\n"
            + json.dumps({"done": True, "done_reason": "length"}).encode()
            + b"\n"
        )
        async with httpx.AsyncClient(
            transport=httpx.MockTransport(lambda _req: httpx.Response(200, content=trunc_lines))
        ) as c4:
            m4 = LocalModel(c4, "qwen2.5:7b", RunLog(tmp_path / "s-len"))
            with pytest.raises(AIError) as e4:
                async for _ in m4.stream_chat([{"role": "user", "content": "hi"}]):
                    pass
            assert e4.value.code == "incomplete_response"

        # 5. Kết thúc vòng lặp mà not saw_done -> incomplete_response
        no_done_lines = (
            json.dumps(
                {"message": {"role": "assistant", "content": "Thiếu done"}, "done": False}
            ).encode()
            + b"\n"
        )
        async with httpx.AsyncClient(
            transport=httpx.MockTransport(lambda _req: httpx.Response(200, content=no_done_lines))
        ) as c5:
            m5 = LocalModel(c5, "qwen2.5:7b", RunLog(tmp_path / "s-nodone"))
            with pytest.raises(AIError) as e5:
                async for _ in m5.stream_chat([{"role": "user", "content": "hi"}]):
                    pass
            assert e5.value.code == "incomplete_response"

        # 6. Chỉ có khoảng trắng + done=True -> provider_empty_response
        empty_lines = (
            json.dumps(
                {"message": {"role": "assistant", "content": "  \n "}, "done": False}
            ).encode()
            + b"\n"
            + json.dumps({"done": True, "done_reason": "stop"}).encode()
            + b"\n"
        )
        async with httpx.AsyncClient(
            transport=httpx.MockTransport(lambda _req: httpx.Response(200, content=empty_lines))
        ) as c6:
            m6 = LocalModel(c6, "qwen2.5:7b", RunLog(tmp_path / "s-empty"))
            with pytest.raises(AIError) as e6:
                async for _ in m6.stream_chat([{"role": "user", "content": "hi"}]):
                    pass
            assert e6.value.code == "provider_empty_response"

        # 7. Các done_reason hợp lệ ("", "stop", "tool_calls") và thiếu '\n' cuối vẫn thành công
        for ok_reason in ("", "stop", "tool_calls"):
            ok_lines = (
                json.dumps({"message": {"role": "assistant", "content": "Hợp lệ"}, "done": False})
                + "\n"
                + json.dumps({"done": True, "done_reason": ok_reason})
            ).encode()
            async with httpx.AsyncClient(
                transport=httpx.MockTransport(
                    lambda _req, body=ok_lines: httpx.Response(200, content=body)
                )
            ) as c_ok:
                m_ok = LocalModel(c_ok, "qwen2.5:7b")
                evs = [ev async for ev in m_ok.stream_chat([{"role": "user", "content": "hi"}])]
                assert evs[-1]["type"] == "done" and evs[-1]["text"] == "Hợp lệ"

        # 8. done_reason bất thường ("abort") -> incomplete_response
        abort_lines = (
            json.dumps({"message": {"role": "assistant", "content": "Dở"}, "done": False})
            + "\n"
            + json.dumps({"done": True, "done_reason": "abort"})
            + "\n"
        ).encode()
        async with httpx.AsyncClient(
            transport=httpx.MockTransport(lambda _req: httpx.Response(200, content=abort_lines))
        ) as c7:
            m7 = LocalModel(c7, "qwen2.5:7b")
            with pytest.raises(AIError) as e7:
                async for _ in m7.stream_chat([{"role": "user", "content": "hi"}]):
                    pass
            assert e7.value.code == "incomplete_response"

    asyncio.run(run())


def test_local_model_stream_and_vision_shield_owned_client_aclose(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    closed_calls: list[str] = []

    class FakeResponse:
        status_code = 200

        async def aiter_bytes(self) -> AsyncIterator[bytes]:
            yield (
                json.dumps(
                    {"message": {"role": "assistant", "content": "Một"}, "done": False}
                ).encode()
                + b"\n"
            )
            await anyio.sleep(0.2)

    class FakeStreamCM:
        async def __aenter__(self) -> FakeResponse:
            return FakeResponse()

        async def __aexit__(self, _exc_type: Any, _exc: Any, _tb: Any) -> bool:
            return False

    class FakeAsyncClient:
        def __init__(self, **_kwargs: Any) -> None:
            pass

        def stream(self, *_args: Any, **_kwargs: Any) -> FakeStreamCM:
            return FakeStreamCM()

        async def aclose(self) -> None:
            await anyio.sleep(0.01)
            closed_calls.append("closed")

    monkeypatch.setattr(poc_matrix.httpx, "AsyncClient", FakeAsyncClient)

    async def run_stream_cancel() -> None:
        model = LocalModel(None, "qwen2.5:7b")
        stream_iter = model.stream_chat([{"role": "user", "content": "hi"}])
        with anyio.CancelScope() as outer:
            try:
                async for ev in stream_iter:
                    if ev["type"] == "delta":
                        outer.cancel()
                        await anyio.sleep(0.1)
            finally:
                with anyio.CancelScope(shield=True):
                    await stream_iter.aclose()

    anyio.run(run_stream_cancel)
    assert closed_calls == ["closed"]

    async def run_vision_cancel() -> None:
        model = LocalModel(None, "qwen2.5vl:7b")
        with anyio.CancelScope() as outer:
            outer.cancel()
            await model.vision_ocr(["ZmFrZQ=="], "Đọc")

    anyio.run(run_vision_cancel)
    assert closed_calls == ["closed", "closed"]


@pytest.mark.parametrize(
    ("raw_body", "expected_code"),
    [
        (b"not-json", "invalid_response"),
        (b"[]", "invalid_response"),
        (
            (
                b'{"done": true, "done_reason": "length", '
                b'"message": {"role": "assistant", "content": "a"}}'
            ),
            "incomplete_response",
        ),
        (
            (
                b'{"done": true, "done_reason": "stop", '
                b'"message": {"role": "assistant", "content": "   \\n"}}'
            ),
            "provider_empty_response",
        ),
    ],
)
def test_local_model_vision_ocr_guards_invalid_incomplete_and_empty(
    tmp_path: Path, raw_body: bytes, expected_code: str
) -> None:
    async def run() -> None:
        async with httpx.AsyncClient(
            transport=httpx.MockTransport(lambda _req: httpx.Response(200, content=raw_body))
        ) as client:
            model = LocalModel(client, "qwen2.5vl:7b", RunLog(tmp_path / "ocr"))
            with pytest.raises(AIError) as err:
                await model.vision_ocr(["ZmFrZQ=="], "Đọc trang")
            assert err.value.code == expected_code

    asyncio.run(run())


def test_local_workspace_shields_local_model_stream_iter_aclose(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    closed_ollama = False

    class ClosingFakeOllama:
        def __init__(self, *_args: Any, **_kwargs: Any) -> None:
            pass

        async def stream_chat(self, *_args: Any, **_kwargs: Any) -> AsyncIterator[dict[str, Any]]:
            nonlocal closed_ollama
            try:
                yield {"type": "delta", "text": "Từ Ollama."}
                yield {"type": "done", "model": "qwen2.5:7b"}
            finally:
                await anyio.sleep(0.01)
                closed_ollama = True

    monkeypatch.setattr(local_workspace, "LocalModel", ClosingFakeOllama)
    monkeypatch.setattr(poc_connections, "detect_agy_cli", lambda _p="": None)
    monkeypatch.setattr(workspace_agent, "detect_agy_cli", lambda _p="": None)

    app = create_app(tmp_path / "ws-ollama-shield")
    with TestClient(app, headers=ORIGIN) as client:
        client.post(
            "/api/config",
            json={
                "saveLocally": False,
                "enabledProviders": ["ollama"],
                "routes": {"generate": "ollama", "check": "ollama"},
                "ollama": {"url": "http://127.0.0.1:11434", "model": "qwen2.5:7b"},
            },
        ).raise_for_status()
        with client.stream(
            "POST", "/api/assistant/chat/stream", json={"text": "Chào", "consent": True}
        ) as res:
            assert res.status_code == 200
            body = res.read().decode("utf-8")
            assert "Từ Ollama." in body

    assert closed_ollama is True

    # Kiểm tra thêm kịch bản hủy giữa chừng ASGI stream: aclose() vẫn được shield tới cùng
    closed_on_cancel = False

    class CancellingFakeOllama:
        def __init__(self, *_args: Any, **_kwargs: Any) -> None:
            pass

        async def stream_chat(self, *_args: Any, **_kwargs: Any) -> AsyncIterator[dict[str, Any]]:
            nonlocal closed_on_cancel
            try:
                yield {"type": "delta", "text": "Đang phát"}
                await anyio.sleep(5)
            finally:
                await anyio.sleep(0.01)
                closed_on_cancel = True

    monkeypatch.setattr(local_workspace, "LocalModel", CancellingFakeOllama)

    async def run_early_close() -> None:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://testserver", headers=ORIGIN
        ) as async_client:
            async with async_client.stream(
                "POST", "/api/assistant/chat/stream", json={"text": "Chào", "consent": True}
            ) as resp:
                assert resp.status_code == 200
                async for line in resp.aiter_lines():
                    if "Đang phát" in line:
                        break

    anyio.run(run_early_close)
    assert closed_on_cancel is True


# ---------------------------------------------------------------------------
# 2. ollama_protocol.py, ai_service.py, matrix_provider.py, poc_review.py
# ---------------------------------------------------------------------------


def test_evidence_and_generation_format_filter_only_document_page_sources() -> None:
    doc_src = _doc_source(
        text="Phương trình bậc nhất một ẩn có dạng ax + b = 0.", kind="document_page"
    )
    cat_src = _doc_source(text="Mục lục SGK Toán 9 chỉ để định hướng.", kind="curriculum_catalog")

    fmt_mixed = evidence_format([cat_src, doc_src])
    assert fmt_mixed["properties"]["sourceId"] == {"const": str(doc_src.sourceId)}
    assert str(cat_src.sourceId) not in json.dumps(fmt_mixed)

    fmt_catalog_only = evidence_format([cat_src])
    assert str(cat_src.sourceId) not in json.dumps(fmt_catalog_only)

    gen_mixed = generation_format(_generate_job((cat_src, doc_src), require_evidence=True))
    assert gen_mixed["$defs"]["Evidence"]["properties"]["sourceId"] == {
        "const": str(doc_src.sourceId)
    }
    assert gen_mixed["properties"]["questions"]["items"]["properties"]["evidence"]["maxItems"] == 2

    gen_catalog_only = generation_format(_generate_job((cat_src,), require_evidence=False))
    assert str(cat_src.sourceId) not in json.dumps(gen_catalog_only["$defs"]["Evidence"])
    assert (
        gen_catalog_only["properties"]["questions"]["items"]["properties"]["evidence"]["maxItems"]
        == 0
    )

    gen_no_sources = generation_format(_generate_job((), require_evidence=False))
    assert (
        gen_no_sources["properties"]["questions"]["items"]["properties"]["evidence"]["maxItems"]
        == 0
    )


def test_ollama_provider_check_job_filters_citable_sources_and_sets_finite_timeout() -> None:
    doc_src = _doc_source(text="Đoạn nguồn thật cần đối chiếu đáp án.", kind="document_page")
    cat_src = _doc_source(text="Mục lục YCCĐ không trích dẫn trực tiếp.", kind="curriculum_catalog")
    observed_formats: list[dict[str, Any]] = []
    observed_timeouts: list[dict[str, Any]] = []

    def respond(request: httpx.Request) -> httpx.Response:
        observed_timeouts.append(dict(request.extensions["timeout"]))
        payload = json.loads(request.content)
        observed_formats.append(payload["format"])
        job_id = payload["format"]["properties"]["jobId"]["const"]
        exam_id = payload["format"]["properties"]["examId"]["const"]
        base_rev = payload["format"]["properties"]["baseRevision"]["const"]
        q_id = payload["format"]["properties"]["questionId"]["const"]
        q_ver = payload["format"]["properties"]["questionVersion"]["const"]
        content = {
            "jobId": job_id,
            "examId": exam_id,
            "baseRevision": base_rev,
            "questionId": q_id,
            "questionVersion": q_ver,
            "answer": 0,
            "explanation": "Căn cứ nguồn.",
            "uncertain": len(observed_formats) == 2,
            "evidence": (
                [
                    {
                        "sourceId": str(doc_src.sourceId),
                        "sourceVersion": 1,
                        "locator": {"kind": "page", "index": 1, "regionId": None},
                        "quote": doc_src.text,
                    }
                ]
                if len(observed_formats) == 1
                else []
            ),
        }
        return httpx.Response(
            200,
            json={
                "done": True,
                "done_reason": "stop",
                "message": {"role": "assistant", "content": json.dumps(content)},
            },
        )

    async def current(_job: CheckJob) -> bool:
        return True

    provider = OllamaProvider("qwen2.5:7b", transport=httpx.MockTransport(respond))
    asyncio.run(
        check_question(
            _check_job((cat_src, doc_src)), provider, current, saved_answer=0, timeout_seconds=5
        )
    )
    asyncio.run(
        check_question(_check_job((cat_src,)), provider, current, saved_answer=0, timeout_seconds=5)
    )

    assert observed_timeouts[0]["read"] == 180.0 and observed_timeouts[0]["connect"] == 5.0
    assert observed_formats[0]["$defs"]["Evidence"]["properties"]["sourceId"] == {
        "const": str(doc_src.sourceId)
    }
    assert observed_formats[0]["properties"]["evidence"]["maxItems"] == 2
    assert str(cat_src.sourceId) not in json.dumps(observed_formats[0]["$defs"]["Evidence"])
    assert observed_formats[1]["properties"]["evidence"]["maxItems"] == 0
    assert str(cat_src.sourceId) not in json.dumps(observed_formats[1]["$defs"]["Evidence"])


def test_rebuild_patch_blocks_whitespace_content_and_duplicate_block_ids() -> None:
    doc = _doc_source()
    blk1, blk2 = uuid4(), uuid4()
    job = PatchJob(
        jobId=uuid4(),
        examId=uuid4(),
        baseRevision=1,
        ownerId="teacher-1",
        request="Sửa hai khối",
        targets=(
            BlockTarget(
                questionId=uuid4(),
                questionVersion=1,
                blockId=blk1,
                field="explanation",
                text="Nội dung cũ 1.",
                selection=None,
            ),
            BlockTarget(
                questionId=uuid4(),
                questionVersion=1,
                blockId=blk2,
                field="explanation",
                text="Nội dung cũ 2.",
                selection=None,
            ),
        ),
        sources=(doc,),
        requireEvidence=False,
    )

    ws_raw = json.dumps(
        {
            "jobId": str(job.jobId),
            "examId": str(job.examId),
            "baseRevision": 1,
            "edits": [{"op": "replace", "blockId": str(blk1), "replacement": "   \n\t  "}],
            "evidence": [],
            "message": "Thử khoảng trắng.",
        }
    )
    with pytest.raises(AIError) as err_ws:
        rebuild_patch(job, ws_raw)
    assert err_ws.value.code == "invalid_result"

    dup_raw = json.dumps(
        {
            "jobId": str(job.jobId),
            "examId": str(job.examId),
            "baseRevision": 1,
            "edits": [
                {"op": "replace", "blockId": str(blk1), "replacement": "Bản sửa 1."},
                {"op": "replace", "blockId": str(blk1), "replacement": "Bản sửa lặp."},
            ],
            "evidence": [],
            "message": "Trùng blockId.",
        }
    )
    with pytest.raises(AIError) as err_dup:
        rebuild_patch(job, dup_raw)
    assert err_dup.value.code == "invalid_result"


def test_matrix_provider_guards_timeout_done_reason_and_deduplicates_evidence_ids() -> None:
    doc_src = _doc_source(text="Một câu nguồn duy nhất đủ dài để làm căn cứ.")
    gen_job = _generate_job((doc_src,))
    timeouts: list[dict[str, Any]] = []

    def respond_length(request: httpx.Request) -> httpx.Response:
        timeouts.append(dict(request.extensions["timeout"]))
        draft = {
            "stem": "Câu hỏi trắc nghiệm?",
            "options": ["A", "B", "C", "D"],
            "answer": 0,
            "explanation": "Giải thích ngắn.",
            "solutionSteps": [
                "Xác định dữ kiện và phương pháp theo yêu cầu câu hỏi.",
                "Áp dụng phương pháp, đối chiếu dữ kiện để kết luận.",
            ],
            "evidenceIds": [0],
        }
        return httpx.Response(
            200,
            json={
                "done": True,
                "done_reason": "length",
                "message": {"role": "assistant", "content": json.dumps(draft)},
            },
        )

    p_len = MatrixProvider("qwen2.5:3b", transport=httpx.MockTransport(respond_length))
    with pytest.raises(AIError) as err_len:
        asyncio.run(p_len(gen_job))
    assert err_len.value.code == "invalid_result"
    assert timeouts[0]["read"] == 180.0 and timeouts[0]["connect"] == 5.0

    def respond_dup(request: httpx.Request) -> httpx.Response:
        draft = {
            "stem": "Câu hỏi trắc nghiệm?",
            "options": ["A", "B", "C", "D"],
            "answer": 0,
            "explanation": "Giải thích ngắn.",
            "solutionSteps": [
                "Xác định dữ kiện và phương pháp theo yêu cầu câu hỏi.",
                "Áp dụng phương pháp, đối chiếu dữ kiện để kết luận.",
            ],
            "evidenceIds": [0, 0],
        }
        return httpx.Response(
            200,
            json={
                "done": True,
                "done_reason": "stop",
                "message": {"role": "assistant", "content": json.dumps(draft)},
            },
        )

    p_dup = MatrixProvider("qwen2.5:3b", transport=httpx.MockTransport(respond_dup))
    raw_out = asyncio.run(p_dup(gen_job))
    parsed = json.loads(raw_out)
    assert len(parsed["questions"][0]["evidence"]) == 1
    assert parsed["questions"][0]["evidence"][0]["quote"] == doc_src.text

    def respond_check_dup(_request: httpx.Request) -> httpx.Response:
        draft = {
            "answer": 0,
            "explanation": "Khớp nguồn.",
            "uncertain": False,
            "evidenceIds": [0, 0],
        }
        return httpx.Response(
            200,
            json={
                "done": True,
                "done_reason": "",
                "message": {"role": "assistant", "content": json.dumps(draft)},
            },
        )

    p_check = MatrixProvider("qwen2.5:3b", transport=httpx.MockTransport(respond_check_dup))
    chk_parsed = json.loads(asyncio.run(p_check(_check_job((doc_src,), require_evidence=True))))
    assert len(chk_parsed["evidence"]) == 1
    assert chk_parsed["evidence"][0]["quote"] == doc_src.text


def test_review_pack_uses_lowercase_ol_for_truefalse_uppercase_for_mcq_and_omits_empty_ol(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    doc = _doc_source(text="Mai báo cô Loan về cửa sổ hỏng. Nam mang sách đến thư viện.")
    job = GenerateJob(
        jobId=uuid4(),
        examId=uuid4(),
        baseRevision=1,
        ownerId="fixture",
        subject="Ngữ văn",
        grade="6",
        requireEvidence=True,
        slots=(
            ExamSlot(type="mcq", topic="Đọc hiểu", level=0, pointsQ4=10),
            ExamSlot(type="truefalse", topic="Đọc hiểu", level=1, pointsQ4=10),
            ExamSlot(type="short", topic="Đọc hiểu", level=1, pointsQ4=10),
            ExamSlot(type="essay", topic="Đọc hiểu", level=2, pointsQ4=10),
        ),
        sources=(doc,),
    )
    questions = [
        {
            "stem": "Câu 1 MCQ?",
            "options": ["Lan", "Nam", "Cô Loan", "Hà"],
            "answer": "2",
            "explanation": "Giải thích 1.",
            "solutionSteps": [
                "Xác định dữ kiện và phương pháp theo yêu cầu câu hỏi.",
                "Áp dụng phương pháp, đối chiếu dữ kiện để kết luận.",
            ],
            "rubric": [{"text": "Bước 1", "pointsQ4": 10}],
            "evidenceIds": [0],
        },
        {
            "stem": "Câu 2 TrueFalse?",
            "options": ["Ý a", "Ý b", "Ý c", "Ý d"],
            "answer": "1010",
            "explanation": "Giải thích 2.",
            "solutionSteps": [
                "Xác định dữ kiện và phương pháp theo yêu cầu câu hỏi.",
                "Áp dụng phương pháp, đối chiếu dữ kiện để kết luận.",
            ],
            "rubric": [{"text": "Bước 2", "pointsQ4": 10}],
            "evidenceIds": [0],
        },
        {
            "stem": "Câu 3 Short?",
            "options": [],
            "answer": "Mai",
            "explanation": "Giải thích 3.",
            "solutionSteps": [
                "Xác định dữ kiện và phương pháp theo yêu cầu câu hỏi.",
                "Áp dụng phương pháp, đối chiếu dữ kiện để kết luận.",
            ],
            "rubric": [{"text": "Bước 3", "pointsQ4": 10}],
            "evidenceIds": [0],
        },
        {
            "stem": "Câu 4 Essay?",
            "options": [],
            "answer": "",
            "explanation": "Giải thích 4.",
            "solutionSteps": [
                "Xác định dữ kiện và phương pháp theo yêu cầu câu hỏi.",
                "Áp dụng phương pháp, đối chiếu dữ kiện để kết luận.",
            ],
            "rubric": [{"text": "Bước 4", "pointsQ4": 10}],
            "evidenceIds": [0],
        },
    ]
    proposal = candidate_proposal(job, {"questions": questions})
    monkeypatch.setattr(
        "mach_backend.poc_review.render_assets",
        lambda *_args, **_kwargs: {"math": {}},
    )
    pending = PendingGeneration(job=job, proposal=proposal)
    result = {
        "report": {"candidateHash": "a" * 64},
        "proposalSha256": sha256_json(proposal.model_dump(mode="json")),
    }
    with zipfile.ZipFile(io.BytesIO(review_pack(pending, result, {}))) as archive:
        first = archive.read("1_TU_GIAI_TRUOC.html").decode("utf-8")

    assert first.count("<ol type='A'>") == 1
    assert first.count("<ol type='a'>") == 1
    assert first.count("<ol") == 2
    assert "<ol type='A'></ol>" not in first
    assert "<ol></ol>" not in first


# ---------------------------------------------------------------------------
# 3. lesson_catalog.py (search_lesson_catalog)
# ---------------------------------------------------------------------------


def test_search_lesson_catalog_normalizes_grade_strings_and_rejects_unknown_grades() -> None:
    expected_12 = [c["id"] for c in search_lesson_catalog(grade=12)]
    assert expected_12
    assert [c["id"] for c in search_lesson_catalog(grade="Lớp 12")] == expected_12
    assert [c["id"] for c in search_lesson_catalog(grade="Khối 12")] == expected_12

    expected_5 = [c["id"] for c in search_lesson_catalog(grade=5)]
    assert expected_5
    assert [c["id"] for c in search_lesson_catalog(grade="lop 5")] == expected_5

    assert search_lesson_catalog(grade="Lớp 99") == []
    assert search_lesson_catalog(grade="abc") == []
    assert search_lesson_catalog(grade="Lớp 0") == []


def test_search_lesson_catalog_subject_aliases_and_exact_priority() -> None:
    assert [c["id"] for c in search_lesson_catalog(subject="Toán học", grade="Lớp 12")] == [
        c["id"] for c in search_lesson_catalog(subject="Toán", grade=12)
    ]
    for alias in ("Vật lý", "lí", "lý", "li", "ly"):
        assert [c["id"] for c in search_lesson_catalog(subject=alias, grade=10)] == [
            c["id"] for c in search_lesson_catalog(subject="Vật lí", grade=10)
        ]
    assert [c["id"] for c in search_lesson_catalog(subject="Hóa", grade=10)] == [
        c["id"] for c in search_lesson_catalog(subject="Hóa học", grade=10)
    ]
    assert [c["id"] for c in search_lesson_catalog(subject="Sinh", grade=10)] == [
        c["id"] for c in search_lesson_catalog(subject="Sinh học", grade=10)
    ]
    for tin_alias in ("Tin", "Khoa học máy tính"):
        assert [c["id"] for c in search_lesson_catalog(subject=tin_alias, grade=10)] == [
            c["id"] for c in search_lesson_catalog(subject="Tin học", grade=10)
        ]
    for eng_alias in ("Anh", "English", "Ngoại ngữ"):
        assert [c["id"] for c in search_lesson_catalog(subject=eng_alias, grade=9)] == [
            c["id"] for c in search_lesson_catalog(subject="Tiếng Anh", grade=9)
        ]
    assert [c["id"] for c in search_lesson_catalog(subject="KHTN", grade=8)] == [
        c["id"] for c in search_lesson_catalog(subject="Khoa học tự nhiên", grade=8)
    ]

    # Lịch sử / Địa lí ưu tiên khớp chính xác trước rồi mới tới Lịch sử và Địa lí
    su_exact = search_lesson_catalog(subject="Lịch sử")
    su_subjects = [c["subject"] for c in su_exact]
    assert "Lịch sử" in su_subjects and "Lịch sử và Địa lí" in su_subjects
    assert su_subjects.index("Lịch sử") < su_subjects.index("Lịch sử và Địa lí")
    assert all(
        c["subject"] in {"Lịch sử", "Lịch sử và Địa lí"}
        for c in search_lesson_catalog(subject="Sử")
    )

    dia_exact = search_lesson_catalog(subject="Địa lí")
    dia_subjects = [c["subject"] for c in dia_exact]
    assert "Địa lí" in dia_subjects and "Lịch sử và Địa lí" in dia_subjects
    assert dia_subjects.index("Địa lí") < dia_subjects.index("Lịch sử và Địa lí")
    assert all(
        c["subject"] in {"Địa lí", "Lịch sử và Địa lí"}
        for c in search_lesson_catalog(subject="Địa")
    )

    combo_hits = search_lesson_catalog(subject="Lịch sử - Địa lí")
    assert combo_hits and all(c["subject"] == "Lịch sử và Địa lí" for c in combo_hits)

    # Truy vấn từ khóa 'ngữ văn' không được khớp nhầm sang Toán/Vật lí/Hóa học
    nv_query_subjects = {c["subject"] for c in search_lesson_catalog("ngữ văn")}
    assert "Toán" not in nv_query_subjects
    assert "Vật lí" not in nv_query_subjects
