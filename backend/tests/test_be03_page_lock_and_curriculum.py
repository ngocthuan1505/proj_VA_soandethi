"""Kiểm thử BE03: khóa trang nguồn 5 trang, bác trích dẫn ngoài trang và quy tắc GDPT 2018."""

from __future__ import annotations

import re
from uuid import uuid4

import pytest

from mach_backend.ai_contract import AIError, AIJob, Evidence, Locator, validate_evidence
from mach_backend.ai_questions import (
    _OUTDATED_GDPT2018_MATH_RULES,
    CURRICULUM_REDUCTION_RULES,
    find_gdpt2018_outdated_terms,
)
from mach_backend.ai_sources import classify_question_grounding, workspace_page_sources
from mach_backend.auto_create import AutoCreateRequest, _collect_sources_for_request
from mach_backend.matrix_sources import automatic_matrix_sources
from mach_backend.workspace_store import WorkspaceStore


def _five_page_doc(doc_id: str, *, selected_pages: list[int] | None = None) -> dict:
    doc = {
        "id": doc_id,
        "name": "Tai_lieu_5_trang_Toan_11.pdf",
        "subject": "Toán",
        "grade": "11",
        "version": 2,
        "licenseStatus": "teacher_owned",
        "pages": [
            {"number": i, "text": f"Chủ đề lượng giác TRANG_{i}_NOI_DUNG_RIENG_{i * 111}"}
            for i in range(1, 6)
        ],
    }
    if selected_pages is not None:
        doc["selectedPages"] = selected_pages
    return doc


def test_be03_matrix_sources_page_lock_intersection_and_strict_assistant_sources(tmp_path) -> None:
    store = WorkspaceStore(tmp_path / "ws-be03-matrix")
    doc_a = str(uuid4())
    doc_b = str(uuid4())
    exam = {
        "id": str(uuid4()),
        "subject": "Toán",
        "grade": "11",
        "strictTeacherOnly": True,
        "matrix": [{"topic": "lượng giác", "type": "mcq", "targets": [1, 0, 0, 0]}],
        "docs": [
            _five_page_doc(doc_a, selected_pages=[2, 3, 4]),
            _five_page_doc(doc_b, selected_pages=[1, 2, 3, 4, 5]),
        ],
        "assistantSources": [doc_a],
        "assistantSourcePages": {doc_a: [1, 2, 3]},
    }
    with store.connect() as db:
        frags, names = automatic_matrix_sources(exam, "local", db)
        assert {f.locator.index for f in frags} == {2, 3}
        assert all(str(f.sourceId) == doc_a for f in frags)
        joined = "\n".join(f.text for f in frags)
        for forbidden in ("TRANG_1_", "TRANG_4_", "TRANG_5_"):
            assert forbidden not in joined
        assert "TRANG_2_" in joined and "TRANG_3_" in joined
        assert "Tai_lieu_5_trang_Toan_11.pdf" in names

        # Giao rỗng giữa assistantSourcePages=[1, 2] và selectedPages=[4, 5] -> 0 nguồn
        disjoint_exam = {
            **exam,
            "docs": [_five_page_doc(doc_a, selected_pages=[4, 5])],
            "assistantSourcePages": {doc_a: [1, 2]},
        }
        empty_frags, _ = automatic_matrix_sources(disjoint_exam, "local", db)
        assert empty_frags == ()

        # strictTeacherOnly=True + assistantSources=[] -> không tự lấy doc_b
        none_selected = {**exam, "assistantSources": []}
        none_frags, _ = automatic_matrix_sources(none_selected, "local", db)
        assert none_frags == ()


def test_be03_collect_sources_enforces_selected_pages_in_both_branches(tmp_path) -> None:
    store = WorkspaceStore(tmp_path / "ws-be03-collect")
    doc_a = str(uuid4())
    exam = {
        "id": str(uuid4()),
        "subject": "Toán",
        "grade": "11",
        "strictTeacherOnly": True,
        "docs": [_five_page_doc(doc_a, selected_pages=[2, 3])],
        "assistantSources": [doc_a],
    }

    with store.connect() as db:
        # 1. Nhánh exam_docs (body.sources rỗng) -> chỉ lấy trang 2 & 3
        frags_docs = _collect_sources_for_request(
            AutoCreateRequest(prompt="Soạn đề Toán 11"),
            exam,
            db=db,
        )
        assert [f["page"] for f in frags_docs] == [2, 3]

        # 2. Nhánh exam_docs giao assistantSourcePages=[3, 4] và selectedPages=[2, 3] -> chỉ trang 3
        exam_inter = {**exam, "assistantSourcePages": {doc_a: [3, 4]}}
        frags_inter = _collect_sources_for_request(
            AutoCreateRequest(prompt="Soạn đề Toán 11"),
            exam_inter,
            db=db,
        )
        assert [f["page"] for f in frags_inter] == [3]

        # 3. Nhánh body.sources -> trang 1 & trang 5 bị loại, chỉ giữ trang 2
        body = AutoCreateRequest(
            prompt="Soạn đề Toán 11",
            sources=[
                {"docId": doc_a, "page": 1, "text": "TRANG_1_NGOAI_PHAM_VI"},
                {"docId": doc_a, "page": 2, "text": "TRANG_2_NOI_DUNG_RIENG_222"},
                {"docId": doc_a, "page": 5, "text": "TRANG_5_NGOAI_PHAM_VI"},
            ],
        )
        frags_body = _collect_sources_for_request(body, exam, db=db)
        assert [f["page"] for f in frags_body] == [2]
        assert frags_body[0]["text"] == "TRANG_2_NOI_DUNG_RIENG_222"


def test_be03_workspace_page_sources_and_evidence_reject_out_of_range_and_fake_quote() -> None:
    doc_uuid = uuid4()
    doc_id = str(doc_uuid)
    exam = {"docs": [_five_page_doc(doc_id, selected_pages=[2, 3])]}

    # Trang 2 nằm trong selectedPages -> hợp lệ
    valid_frags = workspace_page_sources(
        exam,
        "local",
        ((doc_uuid, Locator(kind="page", index=2)),),
        None,
        teacher_files_only=True,
    )
    assert len(valid_frags) == 1
    assert valid_frags[0].locator.index == 2

    # Trang 5 ngoài selectedPages -> bị từ chối với invalid_source
    with pytest.raises(AIError) as page_err:
        workspace_page_sources(
            exam,
            "local",
            ((doc_uuid, Locator(kind="page", index=5)),),
            None,
            teacher_files_only=True,
        )
    assert page_err.value.code == "invalid_source"

    # selectedPages=[] rỗng -> không khóa trang
    open_exam = {"docs": [_five_page_doc(doc_id, selected_pages=[])]}
    open_frags = workspace_page_sources(
        open_exam,
        "local",
        ((doc_uuid, Locator(kind="page", index=5)),),
        None,
        teacher_files_only=True,
    )
    assert len(open_frags) == 1 and open_frags[0].locator.index == 5

    # validate_evidence: bác bỏ trang ngoài vùng chọn (trang 5) và trích dẫn không tồn tại
    job = AIJob(
        jobId=uuid4(),
        examId=uuid4(),
        baseRevision=1,
        ownerId="local",
        sources=valid_frags,
        requireEvidence=True,
    )
    valid_quote = Evidence(
        sourceId=doc_uuid,
        sourceVersion=2,
        locator=Locator(kind="page", index=2),
        quote="TRANG_2_NOI_DUNG_RIENG_222",
    )
    validate_evidence(job, (valid_quote,))

    out_of_range_ev = Evidence(
        sourceId=doc_uuid,
        sourceVersion=2,
        locator=Locator(kind="page", index=5),
        quote="TRANG_5_NOI_DUNG_RIENG_555",
    )
    with pytest.raises(AIError) as ev_page_err:
        validate_evidence(job, (out_of_range_ev,))
    assert ev_page_err.value.code == "invalid_evidence"

    fake_quote_ev = Evidence(
        sourceId=doc_uuid,
        sourceVersion=2,
        locator=Locator(kind="page", index=2),
        quote="Trích dẫn bịa hoàn toàn không có trong tài liệu",
    )
    with pytest.raises(AIError) as ev_quote_err:
        validate_evidence(job, (fake_quote_ev,))
    assert ev_quote_err.value.code == "invalid_evidence"


def test_be03_classify_question_grounding_three_way() -> None:
    teacher_id = str(uuid4())
    catalog_id = str(uuid4())
    exam = {
        "docs": [
            {"id": teacher_id, "name": "Đề cương GV.pdf", "version": 1},
            {
                "id": catalog_id,
                "name": "SGK Toán 11 KNTT",
                "catalog": True,
                "sourceOrigin": "lesson_catalog",
                "version": 1,
            },
        ]
    }

    q_grounded_src = {
        "stem": "Câu 1",
        "source": {"docId": teacher_id, "page": 2, "quote": "Định lí sin trong tam giác."},
    }
    q_grounded_ev = {
        "stem": "Câu 2",
        "evidence": [
            {
                "sourceId": teacher_id,
                "sourceVersion": 1,
                "locator": {"kind": "page", "index": 2},
                "quote": "Nội dung trích trực tiếp từ tài liệu giáo viên.",
            }
        ],
    }
    q_catalog = {
        "stem": "Câu 3",
        "source": {"docId": catalog_id, "page": 1, "quote": "Mục tiêu: Nhận biết sin x."},
    }
    q_generated = {
        "stem": "Câu 4",
        "source": None,
        "evidence": [],
    }

    assert classify_question_grounding(q_grounded_src, exam) == "grounded_quote"
    assert classify_question_grounding(q_grounded_ev, exam) == "grounded_quote"
    assert classify_question_grounding(q_catalog, exam) == "catalog_outcome"
    assert classify_question_grounding(q_generated, exam) == "generated"


def test_be03_curriculum_reduction_rules_metadata_and_grade5_regression() -> None:
    assert len(CURRICULUM_REDUCTION_RULES) >= 5
    for rule in CURRICULUM_REDUCTION_RULES:
        assert isinstance(rule["id"], str) and rule["id"]
        assert rule["subject"] == "Toán"
        assert isinstance(rule["grades"], tuple) and 12 in rule["grades"]
        assert rule["programVersion"] == "GDPT-2018"
        assert rule["referenceDoc"] == "Thông tư 32/2018/TT-BGDĐT Chương trình GDPT môn Toán"
        assert isinstance(rule["label"], str) and rule["label"]
        assert isinstance(rule["pattern"], re.Pattern)

    assert _OUTDATED_GDPT2018_MATH_RULES == tuple(
        (str(rule["label"]), rule["pattern"]) for rule in CURRICULUM_REDUCTION_RULES
    )

    assert (
        find_gdpt2018_outdated_terms(
            "Tính giá trị biểu thức chứa các phân số phức tạp.",
            subject="Toán",
            grade="5",
        )
        == []
    )
    assert find_gdpt2018_outdated_terms(
        "Giải phương trình bậc hai trên tập số phức và tìm phần ảo của z.",
        subject="Toán",
        grade="12",
    ) == ["phương trình bậc hai trên tập số phức", "số ảo"]
