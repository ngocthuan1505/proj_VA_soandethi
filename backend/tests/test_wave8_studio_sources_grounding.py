"""Kiểm thử Wave 8: bảo mật XML/redirect/Drive, DDL đường đọc, Studio, khóa trang & NFC."""

from __future__ import annotations

import asyncio
import sqlite3
import unicodedata
from pathlib import Path
from uuid import uuid4

import httpx
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from mach_backend import langsearch, notebook_sources
from mach_backend import notebook_discovery_pipeline as discovery
from mach_backend.ai_contract import (
    AIError,
    AIJob,
    Evidence,
    Locator,
    SourceFragment,
    validate_evidence,
)
from mach_backend.ai_sources import workspace_page_sources
from mach_backend.local_workspace import create_app
from mach_backend.matrix_sources import automatic_matrix_sources
from mach_backend.notebook_chat import (
    _best_excerpt,
    _fold_ascii,
    finalize_grounded_reply,
    list_chat_turns,
    list_owner_chat_turns,
    prepare_turn_source_grounding,
    save_chat_turn,
)
from mach_backend.studio_artifacts import (
    _build_draft_quiz_local,
    _build_question_from_studio_item,
    _build_source_and_citation,
    _extract_exam_question_facts,
    _validate_generated_payload,
    list_owner_studio_artifacts,
    list_studio_artifacts,
    validate_and_restore_studio_artifacts,
)
from mach_backend.web_sources import _PageText

ORIGIN = {"Origin": "http://testserver"}


def test_youtube_caption_rejects_redirect_off_whitelist_and_late_or_utf16_dtd(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    valid_page = (
        b'ytInitialPlayerResponse = {"captions":{"playerCaptionsTracklistRenderer":'
        b'{"captionTracks":[{"languageCode":"vi",'
        b'"baseUrl":"https://www.youtube.com/api/timedtext?v=abcdefghijk"}]}}};'
    )

    # 1) Redirect ra ngoài whitelist *.youtube.com / *.googlevideo.com -> 400
    async def fetch_evil_redirect(url, **_kwargs):
        if "timedtext" in str(url):
            return (
                httpx.URL("https://evil.example/xxe.xml"),
                "text/xml",
                b"<transcript><text>ok</text></transcript>",
            )
        return httpx.URL(str(url)), "text/html", valid_page

    monkeypatch.setattr(notebook_sources, "_fetch", fetch_evil_redirect)
    with pytest.raises(HTTPException) as err_redir:
        asyncio.run(notebook_sources.read_notebook_source("https://youtu.be/abcdefghijk", True))
    assert err_redir.value.status_code == 400

    # 2) Redirect sang googlevideo.com hợp lệ + UTF-16 XML hợp lệ -> đọc thành công
    utf16_ok = (
        '<?xml version="1.0" encoding="utf-16"?>'
        "<transcript><text>Xin chào học sinh</text></transcript>"
    ).encode("utf-16")

    async def fetch_googlevideo_ok(url, **_kwargs):
        if "timedtext" in str(url):
            return (
                httpx.URL("https://r1---sn.googlevideo.com/api/timedtext?v=abcdefghijk"),
                "text/xml",
                utf16_ok,
            )
        return httpx.URL(str(url)), "text/html", valid_page

    monkeypatch.setattr(notebook_sources, "_fetch", fetch_googlevideo_ok)
    ok = asyncio.run(notebook_sources.read_notebook_source("https://youtu.be/abcdefghijk", True))
    assert ok["pages"][0]["text"] == "Xin chào học sinh"

    # 3) DOCTYPE/ENTITY sau byte 4096 hoặc mã hóa UTF-16 -> đều chặn 422
    late_dtd = (
        b"<!-- "
        + b"a" * 5000
        + b' --><!DOCTYPE foo [<!ENTITY xxe "boom">]><transcript><text>&xxe;</text></transcript>'
    )
    utf16_dtd = (
        '<?xml version="1.0" encoding="utf-16"?>'
        '<!DOCTYPE foo [<!ENTITY xxe "boom">]><transcript><text>&xxe;</text></transcript>'
    ).encode("utf-16")
    for payload in (late_dtd, utf16_dtd):

        async def fetch_dtd(url, *_args, body=payload, **_kwargs):
            if "timedtext" in str(url):
                return httpx.URL(str(url)), "text/xml", body
            return httpx.URL(str(url)), "text/html", valid_page

        monkeypatch.setattr(notebook_sources, "_fetch", fetch_dtd)
        with pytest.raises(HTTPException) as err_dtd:
            asyncio.run(notebook_sources.read_notebook_source("https://youtu.be/abcdefghijk", True))
        assert err_dtd.value.status_code == 422


def test_google_export_supports_account_index_paths_and_drive_query_id() -> None:
    doc_id = "abcdefgh12345678"
    assert notebook_sources._google_export(
        httpx.URL(f"https://docs.google.com/document/u/0/d/{doc_id}/edit")
    ) == (
        f"https://docs.google.com/document/d/{doc_id}/export?format=txt",
        "google_doc",
    )
    assert notebook_sources._google_export(
        httpx.URL(f"https://docs.google.com/spreadsheets/u/1/d/{doc_id}/edit")
    ) == (
        f"https://docs.google.com/spreadsheets/d/{doc_id}/export?format=csv",
        "google_sheet",
    )
    with pytest.raises(HTTPException) as slides_err:
        notebook_sources._google_export(
            httpx.URL(f"https://docs.google.com/presentation/u/2/d/{doc_id}/edit")
        )
    assert slides_err.value.status_code == 415

    for drive_url in (
        f"https://drive.google.com/file/u/0/d/{doc_id}/view",
        f"https://drive.google.com/u/1/d/{doc_id}/view",
        f"https://drive.google.com/open?id={doc_id}",
        f"https://drive.google.com/uc?id={doc_id}&export=download",
    ):
        res = notebook_sources._google_export(httpx.URL(drive_url))
        assert res == (
            f"https://drive.google.com/uc?export=download&id={doc_id}",
            "google_drive",
        )


def test_sqlite_read_paths_never_run_ddl_and_save_chat_turn_skips_invalid() -> None:
    with sqlite3.connect(":memory:") as db:

        def deny_ddl(action: int, *_args: object) -> int:
            if action in (sqlite3.SQLITE_CREATE_TABLE, sqlite3.SQLITE_CREATE_INDEX):
                return sqlite3.SQLITE_DENY
            return sqlite3.SQLITE_OK

        db.set_authorizer(deny_ddl)
        assert list_chat_turns(db, owner_id="local", exam_id="e1") == []
        assert list_owner_chat_turns(db, "local") == []
        assert list_studio_artifacts(db, owner_id="local", exam_id="e1") == []
        assert list_owner_studio_artifacts(db, "local") == []
        db.set_authorizer(None)

        tables = db.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
        assert tables == []

        # save_chat_turn bỏ qua dòng lỗi / rỗng / exam_id > 128 ký tự
        assert (
            save_chat_turn(
                db,
                owner_id="local",
                exam_id="",
                turn_id="t1",
                user_text="Hỏi?",
                assistant_message="Đáp.",
                selected_sources=[],
                citations=[],
                missing_evidence=False,
            )
            == ""
        )
        assert (
            save_chat_turn(
                db,
                owner_id="local",
                exam_id="x" * 129,
                turn_id="t2",
                user_text="Hỏi?",
                assistant_message="Đáp.",
                selected_sources=[],
                citations=[],
                missing_evidence=False,
            )
            == ""
        )
        assert (
            save_chat_turn(
                db,
                owner_id="local",
                exam_id="e1",
                turn_id="t3",
                user_text="   ",
                assistant_message="Đáp.",
                selected_sources=[],
                citations=[],
                missing_evidence=False,
            )
            == ""
        )
        assert (
            save_chat_turn(
                db,
                owner_id="local",
                exam_id="e1",
                turn_id="t4",
                user_text="Hỏi?",
                assistant_message="   ",
                selected_sources=[],
                citations=[],
                missing_evidence=False,
            )
            == ""
        )
        assert list_owner_chat_turns(db, "local") == []

        # Khi bảng đã tồn tại và có dữ liệu, hàm đọc cũng tuyệt đối không chạy DDL
        assert (
            save_chat_turn(
                db,
                owner_id="local",
                exam_id="e1",
                turn_id="t-ok",
                user_text="Hỏi hợp lệ?",
                assistant_message="Trả lời hợp lệ.",
                selected_sources=[],
                citations=[],
                missing_evidence=False,
            )
            == "t-ok"
        )
        db.set_authorizer(deny_ddl)
        assert len(list_chat_turns(db, owner_id="local", exam_id="e1")) == 1
        assert len(list_owner_chat_turns(db, "local")) == 1
        db.set_authorizer(None)


def test_restore_studio_artifacts_remaps_id_across_owners_in_shared_db() -> None:
    with sqlite3.connect(":memory:") as db:
        art_id = str(uuid4())
        exam_id = str(uuid4())
        item = {
            "id": art_id,
            "exam_id": exam_id,
            "kind": "study_guide",
            "title": "Đề cương dùng chung",
            "payload": {"content": "Nội dung ôn tập chi tiết", "sections": []},
            "sources": [{"sourceId": "s1", "name": "S1", "version": 1}],
            "created_at": 100.0,
            "updated_at": 100.0,
        }
        assert validate_and_restore_studio_artifacts(db, "owner-a", [item]) == 1
        assert validate_and_restore_studio_artifacts(db, "owner-b", [item]) == 1

        a_items = list_owner_studio_artifacts(db, "owner-a")
        b_items = list_owner_studio_artifacts(db, "owner-b")
        assert len(a_items) == 1 and len(b_items) == 1
        assert a_items[0]["id"] == art_id
        assert b_items[0]["id"] != art_id


def test_studio_question_facts_option_limits_dedup_and_no_fake_exam_doc_id() -> None:
    nfd_true = unicodedata.normalize("NFD", "Hà Nội là thủ đô của nước Việt Nam.")
    nfd_false = unicodedata.normalize("NFD", "Phương án nhiễu sai hoàn toàn không trích.")
    exam = {
        "title": unicodedata.normalize("NFD", "Đề Địa lí"),
        "revision": 2,
        "questions": [
            {
                "type": "mcq",
                "stem": "Thủ đô của Việt Nam nằm ở thành phố nào?",
                "options": [nfd_true, nfd_false],
                "answer": 0,
                "answerKnown": True,
                "explanation": "Đáp án đúng là Hà Nội.",
            },
            {
                "type": "mcq",
                "stem": "Câu hỏi trắc nghiệm chưa xác nhận đáp án đúng.",
                "options": ["Phương án chưa xác nhận không được trích."],
                "answer": 0,
                "answerKnown": False,
            },
            {
                "type": "truefalse",
                "stem": "Xét các nhận định về châu Á sau đây:",
                "options": [
                    "Châu Á là châu lục có diện tích lớn nhất.",
                    "Châu Á hoàn toàn không có hoang mạc nào.",
                ],
                "truthValues": [True, False],
                "answerKnown": True,
            },
            {
                "type": "short",
                "stem": "Viết tên dòng sông chảy qua Hà Nội.",
                "answerText": "Sông Hồng chảy qua thành phố Hà Nội.",
                "answerKnown": True,
            },
            {
                "type": "short",
                "stem": "Câu trả lời ngắn chưa khóa đáp án.",
                "answerText": "Giá trị phỏng đoán chưa xác nhận đáp án.",
                "answerKnown": False,
            },
        ],
    }
    extracted = _extract_exam_question_facts(exam)
    assert extracted is not None
    sources_meta, facts = extracted
    joined = "\n".join(f["text"] for f in facts)
    assert unicodedata.normalize("NFC", nfd_true) in joined
    assert unicodedata.normalize("NFC", nfd_false) not in joined
    assert "Phương án chưa xác nhận không được trích." not in joined
    assert "Châu Á là châu lục có diện tích lớn nhất." in joined
    assert "Châu Á hoàn toàn không có hoang mạc nào." not in joined
    assert "Sông Hồng chảy qua thành phố Hà Nội." in joined
    assert "Giá trị phỏng đoán chưa xác nhận đáp án." not in joined
    assert all(unicodedata.is_normalized("NFC", f["text"]) for f in facts)

    # _build_draft_quiz_local khử trùng qua option_text_key & _detect_multiple_valid_options
    num_facts = [
        {
            "sourceId": "s1",
            "sourceName": "Nguồn số",
            "sourceVersion": 1,
            "page": 1,
            "heading": "Tỉ lệ",
            "text": "0,5",
        },
        {
            "sourceId": "s1",
            "sourceName": "Nguồn số",
            "sourceVersion": 1,
            "page": 1,
            "heading": "Tỉ lệ",
            "text": "50%",
        },
        {
            "sourceId": "s1",
            "sourceName": "Nguồn số",
            "sourceVersion": 1,
            "page": 1,
            "heading": "Tỉ lệ",
            "text": "1/2",
        },
        {
            "sourceId": "s1",
            "sourceName": "Nguồn số",
            "sourceVersion": 1,
            "page": 1,
            "heading": "Tỉ lệ",
            "text": unicodedata.normalize("NFD", "Tỉ số một phần hai."),
        },
        {
            "sourceId": "s1",
            "sourceName": "Nguồn số",
            "sourceVersion": 1,
            "page": 1,
            "heading": "Tỉ lệ",
            "text": "tỉ số  một phần hai.",
        },
    ]
    quiz = _build_draft_quiz_local(num_facts, count=1)
    q0 = quiz["questions"][0]
    assert "50%" not in q0["options"] and "1/2" not in q0["options"]
    assert _validate_generated_payload("draft_quiz", quiz)

    # Bắt buộc 2 <= len(options) <= 6 và không trùng giá trị số
    seven_opts = [f"Phương án {i}" for i in range(7)]
    with pytest.raises(AIError) as err_7:
        _validate_generated_payload(
            "draft_quiz",
            {"questions": [{"stem": "Câu 7 lựa chọn?", "options": seven_opts, "answer": 0}]},
        )
    assert err_7.value.code == "generation_failed"

    with pytest.raises(AIError) as err_num:
        _validate_generated_payload(
            "draft_quiz",
            {"questions": [{"stem": "Chọn?", "options": ["0,5", "50%"], "answer": 0}]},
        )
    assert err_num.value.code == "generation_failed"

    with pytest.raises(AIError) as err_apply_7:
        _build_question_from_studio_item(
            "draft_quiz",
            {"stem": "Câu 7 phương án?", "options": seven_opts, "answer": 0},
            artifact_id="art-1",
            sources_meta=sources_meta,
            points=0.25,
            default_level=0,
        )
    assert err_apply_7.value.code == "invalid_options"

    six_opts = [f"Lựa chọn {i}" for i in range(6)]
    built_6 = _build_question_from_studio_item(
        "draft_quiz",
        {"stem": "Câu 6 phương án?", "options": six_opts, "answer": 5, "sourceId": "fake-id"},
        artifact_id="art-1",
        sources_meta=sources_meta,
        points=0.25,
        default_level=0,
    )
    assert len(built_6["options"]) == 6
    # Từ chối raw_sid giả không nằm trong by_id và không gắn docId/sourceId giả "exam-questions"
    assert "docId" not in built_6["source"]
    assert "sourceId" not in built_6["source"]

    real_meta = [{"sourceId": "doc-real-1", "name": "Sách 1", "version": 2}]
    src_obj, cit_obj, _ = _build_source_and_citation(
        {"sourceId": "hallucinated-id", "page": 1},
        real_meta,
    )
    assert "docId" not in src_obj
    assert cit_obj["sourceId"] == ""
    assert "page" not in cit_obj
    assert cit_obj["quote"] == ""
    valid_src, valid_cit, _ = _build_source_and_citation(
        {"sourceId": "doc-real-1", "page": 3, "quote": "Trích dẫn đã đối chiếu."}, real_meta
    )
    assert valid_src["docId"] == valid_cit["sourceId"] == "doc-real-1"
    assert valid_cit["page"] == 3 and valid_cit["sourceVersion"] == 2
    assert valid_cit["quote"] == "Trích dẫn đã đối chiếu."


def test_chat_and_studio_page_lock_intersection_version_direct_text_iy_and_markers(
    tmp_path: Path,
) -> None:
    # 1) server_doc["selectedPages"] == [] là mở; server_doc khóa [1, 2] giao item "2-3" -> chỉ {2}
    doc_locked = {
        "id": "doc-1",
        "name": "Tài liệu Vật lí",
        "version": 5,
        "selectedPages": [1, 2],
        "pages": [
            {"number": 1, "text": "Vật lí trang một về cơ học chất điểm."},
            {"number": 2, "text": "Vật lí trang hai về dao động điều hòa."},
            {"number": 3, "text": "Vật lí trang ba về sóng cơ học."},
        ],
    }
    grounded_inter = prepare_turn_source_grounding(
        "Vật lý dao động điều hòa là gì?",
        [{"id": "doc-1", "version": 1, "pageRange": "tr. 2-3"}],
        exam_docs_by_id={"doc-1": doc_locked},
        status_map=None,
        strict_teacher=False,
        source_send_consent=True,
        fallback_consent=False,
    )
    assert grounded_inter["selectedSources"][0]["sourceVersion"] == 5
    assert grounded_inter["selectedSources"][0]["selectedPages"] == [2]
    assert [c["page"] for c in grounded_inter["citations"]] == [2]

    # Disjoint server_doc [1, 2] vs pageRange "3-3" -> không rò trang 3
    grounded_disjoint = prepare_turn_source_grounding(
        "Sóng cơ học trang ba",
        [{"id": "doc-1", "pageRange": "3-3"}],
        exam_docs_by_id={"doc-1": doc_locked},
        status_map=None,
        strict_teacher=False,
        source_send_consent=True,
        fallback_consent=False,
    )
    assert grounded_disjoint["missingEvidence"] is True
    assert grounded_disjoint["citations"] == []

    # server_doc["selectedPages"] == [] là mở (không khóa)
    doc_open = {**doc_locked, "selectedPages": []}
    grounded_open = prepare_turn_source_grounding(
        "Sóng cơ học trang ba",
        [{"id": "doc-1"}],
        exam_docs_by_id={"doc-1": doc_open},
        status_map=None,
        strict_teacher=False,
        source_send_consent=True,
        fallback_consent=False,
    )
    assert grounded_open["citations"][0]["page"] == 3

    # direct_text nhiều đoạn vẫn giữ page = 1 (không bị gán p_idx = 2, 3)
    direct_doc = {
        "id": "doc-direct",
        "name": "Ghi chú",
        "version": 3,
        "selectedPages": [1],
        "text": "Đoạn mở đầu không khớp.\n\nĐoạn thứ hai nói về quang hợp tạo tinh bột.",
    }
    grounded_direct = prepare_turn_source_grounding(
        "Quang hợp tạo tinh bột?",
        [{"id": "doc-direct", "version": 1}],
        exam_docs_by_id={"doc-direct": direct_doc},
        status_map=None,
        strict_teacher=False,
        source_send_consent=True,
        fallback_consent=False,
    )
    assert grounded_direct["citations"][0]["page"] == 1
    assert grounded_direct["citations"][0]["sourceVersion"] == 3

    # _best_excerpt chuẩn NFC và không thêm "..."
    nfd_long = unicodedata.normalize(
        "NFD",
        "Đây là câu thứ nhất nói về kĩ thuật và vật lý hạt nhân. " + ("Từ ngữ bổ sung " * 25),
    )
    excerpt = _best_excerpt("vật lí", nfd_long, max_chars=80)
    assert "..." not in excerpt
    assert unicodedata.is_normalized("NFC", excerpt)
    assert len(excerpt) <= 80

    # _fold_ascii dùng normalize_vi_search chuẩn i/y
    assert _fold_ascii("Vật lý tỷ lệ kỹ thuật") == _fold_ascii("Vật lí tỉ lệ kĩ thuật")

    # finalize_grounded_reply gỡ marker [n] không hợp lệ
    clean_miss, cits_miss = finalize_grounded_reply(
        "Theo nguồn [1] và [2], không rõ.",
        citations=[],
        missing_evidence=True,
    )
    assert "[1]" not in clean_miss and "[2]" not in clean_miss and cits_miss == []

    clean_ok, cits_ok = finalize_grounded_reply(
        "Theo nguồn [1], kết quả đúng [9].",
        citations=[{"index": 1, "sourceId": "d1"}],
        missing_evidence=False,
    )
    assert "[1]" in clean_ok and "[9]" not in clean_ok
    assert [c["index"] for c in cits_ok] == [1]

    # Studio: server_doc selectedPages=[1, 2] giao assistantSourcePages=[2, 3] -> trang 2, v5
    exam_id = str(uuid4())
    exam = {
        "id": exam_id,
        "revision": 1,
        "title": "Đề thử Studio Wave 8",
        "docs": [doc_locked],
        "assistantSourcePages": {"doc-1": [2, 3]},
        "questions": [],
    }
    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        client.put(
            "/api/kv",
            headers={"If-Match": "0"},
            json={"key": "state", "value": {"exams": [exam], "prefs": [], "current": exam_id}},
        ).raise_for_status()
        res = client.post(
            f"/api/exams/{exam_id}/studio",
            json={"kind": "study_guide", "selectedSources": None},
        )
        assert res.status_code == 201, res.text
        guide = res.json()
        assert guide["sources"][0]["version"] == 5
        assert "dao động điều hòa" in guide["content"]
        assert "cơ học chất điểm" not in guide["content"]
        assert "sóng cơ học" not in guide["content"]


def test_matrix_sources_ai_sources_and_validate_evidence_edge_cases() -> None:
    doc_uuid = uuid4()
    doc_id = str(doc_uuid)
    nfd_text = unicodedata.normalize(
        "NFD", "Quá trình quang hợp tại lục lạp tạo ra hợp chất hữu cơ."
    )
    exam = {
        "subject": "Sinh học",
        "grade": "Lớp 11",
        "strictTeacherOnly": False,
        "matrix": [{"topic": "quang hợp"}],
        "assistantSourcePages": {doc_id: [2, 3]},
        "docs": [
            {
                "id": doc_id,
                "name": "Tài liệu Sinh 11",
                "subject": "Sinh học",
                "grade": "Lớp 11",
                "version": 2,
                "licenseStatus": "Teacher_Owned",
                "selectedPages": "1-2",
                "pages": [
                    {"number": 1, "text": "Trang một không nằm trong giao assistantSourcePages."},
                    {"number": 2, "text": nfd_text},
                    {"number": 3, "text": "Trang ba nằm ngoài selectedPages."},
                ],
            }
        ],
    }

    # DB chưa có curriculum_sources & grade lỗi -> không vỡ; selectedPages="1-2" hiệu lực
    with sqlite3.connect(":memory:") as db:
        frags, _names = automatic_matrix_sources(exam, "teacher-1", db)
        assert len(frags) == 1
        assert frags[0].locator.index == 2
        for bad_grade in ("", "0", "13", "Lớp 11"):
            bad_grade_exam = {**exam, "grade": bad_grade, "docs": []}
            assert automatic_matrix_sources(bad_grade_exam, "teacher-1", db) == ((), "")

    # workspace_page_sources giao selectedPages ("1-2") với assistantSourcePages ([2, 3])
    valid = workspace_page_sources(
        exam, "teacher-1", ((doc_uuid, Locator(kind="page", index=2)),), None
    )
    assert len(valid) == 1
    assert unicodedata.is_normalized("NFC", valid[0].text)

    for forbidden_page in (1, 3):
        with pytest.raises(AIError) as page_err:
            workspace_page_sources(
                exam,
                "teacher-1",
                ((doc_uuid, Locator(kind="page", index=forbidden_page)),),
                None,
            )
        assert page_err.value.code == "invalid_source"

    # assistantSourcePages rỗng [] không khóa thêm
    open_asp_exam = {**exam, "assistantSourcePages": {doc_id: []}}
    p1 = workspace_page_sources(
        open_asp_exam, "teacher-1", ((doc_uuid, Locator(kind="page", index=1)),), None
    )
    assert len(p1) == 1

    # validate_evidence chuẩn NFC hai phía (nguồn NFD <-> trích dẫn NFC và ngược lại)
    nfd_frag = SourceFragment(
        ownerId="teacher-1",
        sourceId=doc_uuid,
        sourceVersion=2,
        locator=Locator(kind="page", index=2),
        text=nfd_text,
    )
    job = AIJob(
        jobId=uuid4(),
        examId=uuid4(),
        baseRevision=1,
        ownerId="teacher-1",
        sources=(nfd_frag,),
        requireEvidence=True,
    )
    nfc_quote = Evidence(
        sourceId=doc_uuid,
        sourceVersion=2,
        locator=Locator(kind="page", index=2),
        quote=unicodedata.normalize("NFC", "Quá trình quang hợp tại lục lạp"),
    )
    validate_evidence(job, (nfc_quote,))

    nfc_frag = SourceFragment(
        ownerId="teacher-1",
        sourceId=doc_uuid,
        sourceVersion=2,
        locator=Locator(kind="page", index=2),
        text=unicodedata.normalize("NFC", nfd_text),
    )
    job_nfc = AIJob(
        jobId=uuid4(),
        examId=uuid4(),
        baseRevision=1,
        ownerId="teacher-1",
        sources=(nfc_frag,),
        requireEvidence=True,
    )
    nfd_quote = Evidence(
        sourceId=doc_uuid,
        sourceVersion=2,
        locator=Locator(kind="page", index=2),
        quote=unicodedata.normalize("NFD", "Quá trình quang hợp tại lục lạp"),
    )
    validate_evidence(job_nfc, (nfd_quote,))


def test_html5_missing_head_end_discovery_grades_and_langsearch_public_ip(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # 1) HTML5 thiếu </head> và thẻ <nav><header> lồng chưa đóng </header>
    parser = _PageText()
    parser.feed(
        "<html><head><title>Tiêu đề trang</title><body>"
        "<nav>Menu<header>Logo</nav>"
        "<p>Nội dung bài học chính xác.</p>"
        "</body></html>"
    )
    parser.close()
    assert " ".join(parser.title) == "Tiêu đề trang"
    assert "Nội dung bài học chính xác." in "".join(parser.text)
    assert "Menu" not in "".join(parser.text)
    assert "Logo" not in "".join(parser.text)

    # Đóng cả head/title khi handle_starttag("body") gặp stack ẩn chưa đóng
    direct_parser = _PageText()
    direct_parser.hidden = ["head", "title"]
    direct_parser.handle_starttag("body", [])
    assert direct_parser.hidden == []

    # 2) Discovery không nhầm Tập 2 / Học kì 1 / Bậc 2 thành lớp học và không vỡ vì URL hỏng
    assert (
        discovery.relevance_score(
            "SGK Toán Tập 2 lớp 11",
            {"title": "SGK Toán 11 Tập 2 Kết nối tri thức", "url": "https://example.com/1"},
        )
        > 0
    )
    assert (
        discovery.relevance_score(
            "Đề thi học kì 1 Toán 10",
            {"title": "Đề thi học kì 1 môn Toán 10", "url": "https://example.com/2"},
        )
        > 0
    )
    assert (
        discovery.relevance_score(
            "Phương trình bậc 2 Toán 9",
            {"title": "Chuyên đề phương trình bậc hai Toán 9", "url": "https://example.com/3"},
        )
        > 0
    )
    assert discovery.canonical_url("http://[::1") == ""
    assert discovery.canonical_url("https://example.com:99999/book") == ""
    ranked = discovery.rank_candidates(
        "Toán 11",
        [
            {"title": "SGK Toán 11", "url": "http://[::1"},
            {"title": "SGK Toán 11", "url": "https://example.com:99999/bad"},
            {"title": "SGK Toán 11", "url": "https://example.com/ok?utm_source=test"},
        ],
    )
    assert [item["url"] for item in ranked] == ["https://example.com/ok"]

    # 3) LangSearch dùng _is_public chặn IPv4-mapped IPv6, 6to4, multicast & localhost.
    langsearch._cache.clear()
    langsearch._pending.clear()
    monkeypatch.setattr(
        langsearch, "load_local_secrets_env", lambda: {"langsearchApiKey": "fixture"}
    )
    original_client = httpx.AsyncClient

    def handle(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "code": 200,
                "data": {
                    "webPages": {
                        "value": [
                            {"name": "mapped", "url": "http://[::ffff:127.0.0.1]/a"},
                            {"name": "sixtofour", "url": "http://[2002:0101:0101::]/a"},
                            {"name": "multicast", "url": "http://[ff02::1]/a"},
                            {"name": "localdot", "url": "http://localhost./a"},
                            {"name": "public", "url": "https://example.edu.vn/sgk.pdf"},
                        ]
                    }
                },
            },
        )

    monkeypatch.setattr(
        langsearch.httpx,
        "AsyncClient",
        lambda **kw: original_client(transport=httpx.MockTransport(handle), **kw),
    )
    results = asyncio.run(langsearch.search_langsearch("SGK Toán"))
    assert [r["url"] for r in results] == ["https://example.edu.vn/sgk.pdf"]
