"""Nghiệm thu BE03: phân biệt YCCĐ với trang nguồn có thể trích dẫn."""

from uuid import UUID, uuid4

import pytest

from mach_backend.ai_contract import AIError, AIJob, Evidence, Locator, validate_evidence
from mach_backend.ai_questions import (
    find_gdpt2018_outdated_terms,
    gdpt2018_curriculum_rules,
    gdpt2018_prompt_guard,
    validate_gdpt2018_text,
)
from mach_backend.ai_sources import (
    SelectedSource,
    SourceKey,
    SourceSelection,
    read_selected_sources,
    selected_source_keys,
    workspace_page_sources,
)
from mach_backend.lesson_catalog import lesson_catalog
from mach_backend.matrix_provider import anchors


def _job(sources=(), *, require_evidence=False):
    return AIJob(
        jobId=uuid4(),
        examId=uuid4(),
        baseRevision=1,
        ownerId="teacher-1",
        sources=tuple(sources),
        requireEvidence=require_evidence,
    )


def test_lesson_catalog_is_curriculum_context_not_real_page_citation(tmp_path):
    collection = lesson_catalog()[0]
    source_id = collection["id"]
    lesson_number = collection["lessons"][0]["number"]
    keys: tuple[SourceKey, ...] = ((UUID(source_id), Locator(kind="page", index=lesson_number)),)
    exam = {
        "docs": [
            {
                "id": source_id,
                "version": collection["version"],
                "catalog": True,
                "licenseStatus": collection["licenseStatus"],
            }
        ]
    }

    from mach_backend.workspace_store import WorkspaceStore

    store = WorkspaceStore(tmp_path)
    with store.connect() as db:
        fragments = workspace_page_sources(exam, "teacher-1", keys, db)
    assert len(fragments) == 1
    assert fragments[0].sourceKind == "curriculum_catalog"

    job = _job(fragments)
    assert anchors(job) == []

    citation = Evidence(
        sourceId=fragments[0].sourceId,
        sourceVersion=fragments[0].sourceVersion,
        locator=fragments[0].locator,
        quote=fragments[0].text[:40],
    )
    with pytest.raises(AIError) as error:
        validate_evidence(job, (citation,))
    assert error.value.code == "invalid_evidence"


def test_teacher_uploaded_document_page_remains_citable():
    source_id = uuid4()
    exam = {
        "docs": [
            {
                "id": str(source_id),
                "name": "Cambridge teacher notes",
                "version": 3,
                "licenseStatus": "teacher_owned",
                "pages": [
                    {"number": 1, "text": "Trang một không được chọn."},
                    {
                        "number": 2,
                        "text": "A complex number has a real part and an imaginary part.",
                    },
                ],
            }
        ]
    }
    key = (source_id, Locator(kind="page", index=2))
    fragments = workspace_page_sources(exam, "teacher-1", (key,), None)

    assert len(fragments) == 1
    assert fragments[0].locator.index == 2
    assert fragments[0].sourceKind == "document_page"

    job = _job(fragments, require_evidence=True)
    evidence = anchors(job)
    assert len(evidence) == 1
    validate_evidence(job, (evidence[0],))


@pytest.mark.parametrize("flag", ["needsOCR", "needsReview"])
def test_flagged_page_requires_review_even_when_text_exists(flag):
    source_id = uuid4()
    page = {"number": 1, "text": "OCR has text but may contain incorrect formulas.", flag: True}
    exam = {"docs": [{"id": str(source_id), "version": 1, "pages": [page]}]}
    keys = ((source_id, Locator(kind="page", index=1)),)
    with pytest.raises(AIError) as error:
        workspace_page_sources(exam, "teacher-1", keys, None)
    assert error.value.code == "invalid_source"
    page.update({flag: False, "method": "manual"})
    assert workspace_page_sources(exam, "teacher-1", keys, None)[0].text == page["text"]


def test_selected_chapters_reject_outside_pages_but_ignore_unread_other_chapters():
    source_id = uuid4()
    doc = {
        "id": str(source_id),
        "version": 1,
        "selectedChapters": ["Chương 2", "Chương 3"],
        "chapters": [
            {"title": "Chương 2", "pageStart": 2, "pageEnd": 2},
            {"title": "Chương 3", "pageStart": 3, "pageEnd": 3},
        ],
        "pages": [
            {"number": 1, "text": "", "needsOCR": True},
            {"number": 2, "text": "Nội dung chương hai đầy đủ."},
            {"number": 3, "text": "Nội dung chương ba đầy đủ."},
            {"number": 4, "text": "Nội dung chương ngoài phạm vi."},
        ],
    }
    exam = {"docs": [doc]}

    def keys(*numbers):
        return tuple((source_id, Locator(kind="page", index=n)) for n in numbers)

    assert len(workspace_page_sources(exam, "teacher-1", keys(2, 3), None)) == 2
    with pytest.raises(AIError):
        workspace_page_sources(exam, "teacher-1", keys(4), None)
    doc["pages"][2]["needsReview"] = True
    with pytest.raises(AIError):
        workspace_page_sources(exam, "teacher-1", keys(2), None)


def test_selected_page_scope_rejects_missing_page_and_stale_version():
    source_id = uuid4()
    exam = {
        "docs": [
            {
                "id": str(source_id),
                "version": 7,
                "licenseStatus": "teacher_owned",
                "pages": [
                    {"number": 1, "text": "Nội dung trang một."},
                    {"number": 2, "text": "Nội dung trang hai."},
                ],
            }
        ]
    }
    selection = SourceSelection(
        consent=True,
        sources=[
            SelectedSource(
                sourceId=source_id,
                sourceVersion=7,
                locator=Locator(kind="page", index=2),
            )
        ],
    )
    keys = selected_source_keys(selection)
    resolved = workspace_page_sources(exam, "teacher-1", keys, None)
    selected = read_selected_sources("teacher-1", selection, resolved)
    assert [item.locator.index for item in selected] == [2]

    missing_key = ((source_id, Locator(kind="page", index=9)),)
    missing = workspace_page_sources(exam, "teacher-1", missing_key, None)
    with pytest.raises(AIError) as missing_error:
        read_selected_sources("teacher-1", selection, missing)
    assert missing_error.value.code == "source_not_found"

    changed = [item.model_copy(update={"sourceVersion": 8}) for item in resolved]
    with pytest.raises(AIError) as stale_error:
        read_selected_sources("teacher-1", selection, tuple(changed))
    assert stale_error.value.code == "stale_snapshot"


def test_required_evidence_cannot_be_satisfied_by_catalog_only(tmp_path):
    collection = lesson_catalog()[0]
    source_id = UUID(collection["id"])
    key = (source_id, Locator(kind="page", index=collection["lessons"][0]["number"]))
    exam = {
        "docs": [
            {
                "id": collection["id"],
                "version": collection["version"],
                "catalog": True,
                "licenseStatus": collection["licenseStatus"],
            }
        ]
    }
    from mach_backend.workspace_store import WorkspaceStore

    store = WorkspaceStore(tmp_path)
    with store.connect() as db:
        fragments = workspace_page_sources(exam, "teacher-1", (key,), db)
    with pytest.raises(AIError) as error:
        anchors(_job(fragments, require_evidence=True))
    assert error.value.code == "missing_evidence"


def test_curriculum_rule_has_subject_grade_version_and_official_reference():
    rules = gdpt2018_curriculum_rules()
    assert len(rules) == 1
    rule = rules[0]
    assert rule["subject"] == "Toán"
    assert rule["grades"] == (12,)
    assert rule["curriculumVersion"] == "GDPT2018"
    assert "32/2018/TT-BGDĐT" in rule["referenceDocument"]
    assert "Lớp 12" in rule["referenceLocator"]
    assert rule["referenceUrl"].startswith("https://moet.gov.vn/")


def test_curriculum_filter_is_scoped_by_subject_grade_and_version():
    topic = "Tìm số phức z và tính môđun số phức."
    assert find_gdpt2018_outdated_terms(topic, subject="Toán", grade=12)
    assert find_gdpt2018_outdated_terms(topic, subject="Toán", grade=11) == []
    assert find_gdpt2018_outdated_terms(topic, subject="Vật lí", grade=12) == []
    assert (
        find_gdpt2018_outdated_terms(topic, subject="Toán", grade=12, curriculum_version="custom")
        == []
    )
    assert find_gdpt2018_outdated_terms(topic, subject="Toán", grade=None) == []
    assert find_gdpt2018_outdated_terms(topic, subject="", grade=12) == []


def test_selected_source_requires_consent_and_required_source():
    with pytest.raises(AIError) as consent_error:
        selected_source_keys(SourceSelection(consent=False))
    assert consent_error.value.code == "consent_required"

    with pytest.raises(AIError) as missing_error:
        selected_source_keys(SourceSelection(consent=True, requireEvidence=True))
    assert missing_error.value.code == "missing_source"


def test_manually_edited_catalog_page_is_citable_but_unedited_catalog_page_is_not(tmp_path):
    collection = lesson_catalog()[0]
    source_id = collection["id"]
    exam = {
        "docs": [
            {
                "id": source_id,
                "catalog": True,
                "version": 2,
                "licenseStatus": collection["licenseStatus"],
                "pages": [
                    {
                        "number": 1,
                        "method": "manual",
                        "text": "Đoạn do giáo viên tự nhập và xác nhận.",
                    },
                    {
                        "number": 2,
                        "method": "catalog",
                        "text": "Nội dung mục lục và yêu cầu cần đạt.",
                    },
                ],
            }
        ]
    }
    keys = (
        (UUID(source_id), Locator(kind="page", index=1)),
        (UUID(source_id), Locator(kind="page", index=2)),
    )
    from mach_backend.workspace_store import WorkspaceStore

    store = WorkspaceStore(tmp_path)
    with store.connect() as db:
        fragments = workspace_page_sources(exam, "teacher-1", keys, db)

    by_page = {fragment.locator.index: fragment for fragment in fragments}
    assert by_page[1].sourceKind == "document_page"
    assert by_page[2].sourceKind == "curriculum_catalog"


def test_automatic_retrieval_prioritizes_real_pages_over_catalog_context(tmp_path):
    from mach_backend.lesson_catalog import lesson_catalog
    from mach_backend.matrix_sources import automatic_matrix_sources
    from mach_backend.workspace_store import WorkspaceStore

    assert any(item["subject"] == "Toán" and str(item["grade"]) == "9" for item in lesson_catalog())
    teacher_doc_id = str(uuid4())
    exam = {
        "subject": "Toán",
        "grade": "9",
        "strictTeacherOnly": False,
        "matrix": [{"topic": "phân số"}],
        "docs": [
            {
                "id": teacher_doc_id,
                "name": "Tài liệu giáo viên",
                "subject": "Toán",
                "grade": "9",
                "version": 1,
                "licenseStatus": "teacher_owned",
                "pages": [
                    {
                        "number": 1,
                        "text": "Phân số biểu diễn một phần của đơn vị và có tử số, mẫu số.",
                    }
                ],
            }
        ],
    }
    store = WorkspaceStore(tmp_path)
    with store.connect() as db:
        db.execute(
            "CREATE TABLE curriculum_sources (id TEXT PRIMARY KEY, owner_id TEXT, grade INTEGER, "
            "subject TEXT, title TEXT, content_excerpt TEXT, updated_at INTEGER, "
            "license_status TEXT)"
        )
        sources, _ = automatic_matrix_sources(exam, "teacher-1", db)

    assert sources
    assert sources[0].sourceKind == "document_page"
    assert any(source.sourceKind == "curriculum_catalog" for source in sources)
    assert sum(source.sourceKind == "document_page" for source in sources) <= 8


def test_legacy_catalog_snapshot_is_invalidated_before_generation(tmp_path):
    from mach_backend.workspace_store import WorkspaceStore

    collection = lesson_catalog()[0]
    exam_id = uuid4()
    source_id = collection["id"]
    lesson_number = collection["lessons"][0]["number"]
    exam = {
        "id": str(exam_id),
        "strictTeacherOnly": False,
        "docs": [
            {
                "id": source_id,
                "catalog": True,
                "version": collection["version"],
                "licenseStatus": collection["licenseStatus"],
            }
        ],
    }
    # Mô phỏng snapshot cũ được lưu trước khi có trường sourceKind.
    legacy_source = {
        "ownerId": "teacher-1",
        "sourceId": source_id,
        "sourceVersion": collection["version"],
        "locator": {"kind": "page", "index": lesson_number},
        "text": collection["lessons"][0]["text"],
    }
    store = WorkspaceStore(tmp_path)
    with store.connect() as db:
        store.put("state", {"exams": [exam]}, db=db)
        store.put(f"matrix-source:{exam_id}", [legacy_source], db=db)
        with pytest.raises(AIError) as error:
            store.current_sources(exam, db)
    assert error.value.code == "stale_snapshot"


def test_custom_source_bypasses_gdpt_filter_and_prompt_names_scope():
    topic = "Tìm số phức z và tính môđun số phức."
    validate_gdpt2018_text(topic, subject="Toán", grade=12, curriculum_mode="custom_source")
    guard = gdpt2018_prompt_guard("gdpt2018", subject="Toán", grade=12)
    assert "Toán, lớp 12" in guard
    assert "Thông tư 32/2018/TT-BGDĐT" in guard
    assert "không suy rộng sang lớp hoặc môn khác" in guard

    unknown_grade_guard = gdpt2018_prompt_guard("gdpt2018", subject="Toán", grade=None)
    assert "Chưa xác định được lớp" in unknown_grade_guard


def test_source_fragment_wire_serialization_preserves_selected_source_compat():
    from mach_backend.ai_contract import SourceFragment

    doc_frag = SourceFragment(
        ownerId="teacher-1",
        sourceId=uuid4(),
        sourceVersion=2,
        locator=Locator(kind="page", index=1),
        text="Nội dung trang tài liệu thật.",
    )
    wire = doc_frag.model_dump(mode="json", exclude={"ownerId", "text"})
    assert "sourceKind" not in wire
    SelectedSource.model_validate(wire)
    assert SourceFragment.model_validate_json(doc_frag.model_dump_json()) == doc_frag

    cat_frag = SourceFragment(
        ownerId="teacher-1",
        sourceId=uuid4(),
        sourceVersion=2,
        locator=Locator(kind="page", index=1),
        text="Mục lục/YCCĐ bài học.",
        sourceKind="curriculum_catalog",
    )
    assert cat_frag.model_dump(mode="json")["sourceKind"] == "curriculum_catalog"
    assert SourceFragment.model_validate_json(cat_frag.model_dump_json()) == cat_frag


def test_matrix_approve_auto_mode_keeps_wire_schema_and_distinguishes_catalog_notice(tmp_path):
    from fastapi.testclient import TestClient

    from mach_backend.local_workspace import create_app

    exam_id = str(uuid4())
    teacher_doc_id = f"exam-src-{uuid4()}"
    base_exam = {
        "id": exam_id,
        "revision": 1,
        "title": "Đề kiểm tra Toán 9",
        "subject": "Toán",
        "grade": "9",
        "strictTeacherOnly": False,
        "matrixConfirmed": True,
        "matrix": [{"topic": "phương trình", "type": "mcq", "targets": [1, 0, 0, 0]}],
        "docs": [],
        "questions": [],
        "history": [],
        "undo": [],
        "redo": [],
    }
    app = create_app(tmp_path / "approve-scope")
    with TestClient(app, headers={"Origin": "http://testserver"}) as client:
        client.put(
            "/api/kv",
            json={"key": "state", "value": {"exams": [base_exam], "prefs": [], "current": exam_id}},
            headers={"If-Match": "0"},
        ).raise_for_status()
        catalog_res = client.post(
            f"/api/exams/{exam_id}/matrix/approve",
            json={
                "baseRevision": 1,
                "sourceMode": "auto",
                "sourceName": "Tự động",
                "sourceText": "",
            },
        )
        assert catalog_res.status_code == 200, catalog_res.text
        catalog_body = catalog_res.json()
        assert catalog_body["sourceMode"] == "provided"
        assert "mục lục/YCCĐ" in catalog_body["sourceNotice"]
        for item in catalog_body["sources"]:
            assert "sourceKind" not in item
            SelectedSource.model_validate(item)
        assert any(s.sourceKind == "curriculum_catalog" for s in app.state.store.sources(exam_id))

        snap = client.get("/api/kv?key=state").json()
        snap["value"]["exams"][0]["docs"] = [
            {
                "id": teacher_doc_id,
                "name": "Phiếu học tập GV",
                "subject": "Toán",
                "grade": "9",
                "version": 1,
                "licenseStatus": "teacher_owned",
                "pages": [
                    {
                        "number": 1,
                        "text": "Giải phương trình bậc nhất một ẩn và phương trình tích.",
                    }
                ],
            }
        ]
        client.put(
            "/api/kv",
            json={"key": "state", "value": snap["value"]},
            headers={"If-Match": str(snap["revision"])},
        ).raise_for_status()
        doc_res = client.post(
            f"/api/exams/{exam_id}/matrix/approve",
            json={
                "baseRevision": 1,
                "sourceMode": "auto",
                "sourceName": "Tự động",
                "sourceText": "",
            },
        )
        assert doc_res.status_code == 200, doc_res.text
        doc_body = doc_res.json()
        assert "trang tài liệu thật" in doc_body["sourceNotice"]
        personal = next(s for s in doc_body["sources"] if s["sourceId"] == teacher_doc_id)
        request = {
            "baseRevision": 1,
            "sourceMode": "provided",
            "sourceName": "Thư viện cá nhân",
            "sourceText": "",
            "sources": [personal],
        }
        attached = client.post(f"/api/exams/{exam_id}/matrix/approve", json=request)
        assert attached.raise_for_status().json()["sources"] == [personal]
        other = {**personal, "sourceId": f"exam-src-{uuid4()}"}
        denied = client.post(
            f"/api/exams/{exam_id}/matrix/approve", json={**request, "sources": [other]}
        )
        assert denied.json()["code"] == "source_not_found"
        snap = client.get("/api/kv?key=state").json()
        book_id = str(uuid4())
        book = {
            "id": book_id,
            "version": 3,
            "fullBookIndexed": True,
            "pages": [
                {"number": 7, "chunkId": "tb:fixture:p7:c1", "text": "Đoạn đầu trang bảy."},
                {"number": 7, "chunkId": "tb:fixture:p7:c2", "text": "Đoạn sau trang bảy."},
            ],
        }
        snap["value"]["exams"][0]["docs"].append(book)
        client.put(
            "/api/kv",
            json={"key": "state", "value": snap["value"]},
            headers={"If-Match": str(snap["revision"])},
        ).raise_for_status()
        selection = {
            "sourceId": book_id,
            "sourceVersion": 3,
            "locator": {"kind": "page", "index": 7, "regionId": None},
        }
        selected_book = client.post(
            f"/api/exams/{exam_id}/matrix/approve", json={**request, "sources": [selection]}
        )
        assert selected_book.raise_for_status().json()["sources"] == [selection]
        stored = app.state.store.sources(exam_id)
        assert len(stored) == 1 and all(p["text"] in stored[0].text for p in book["pages"])
        for item in doc_body["sources"]:
            assert "sourceKind" not in item
            SelectedSource.model_validate(item)
