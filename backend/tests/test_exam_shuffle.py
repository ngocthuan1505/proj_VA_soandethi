"""Kiểm thử engine trộn đề Fisher-Yates (Python) và API xuất gói mã đề + bảng đáp án."""

from __future__ import annotations

import copy
import io
import zipfile
from pathlib import Path

import pytest
from docx import Document
from docx.enum.section import WD_ORIENT
from fastapi.testclient import TestClient

from mach_backend.exam_shuffle import (
    build_answer_key_docx_bytes,
    build_answer_key_html,
    detect_position_dependent_options,
    format_question_answer,
    shuffle_exam_variants,
)
from mach_backend.local_workspace import create_app


def _sample_exam() -> dict:
    return {
        "id": "py-shuffle-exam-1",
        "title": "Đề kiểm tra Giữa kì I — Toán 12",
        "subject": "Toán",
        "grade": "12",
        "minutes": 45,
        "school": "TRƯỜNG THPT MẪU",
        "department": "SỞ GD&ĐT",
        "workflowStatus": "approved",
        "revision": 1,
        "questions": [
            {
                "id": "q1",
                "v": 1,
                "type": "mcq",
                "level": 0,
                "stem": "Giá trị của $2 + 3$ bằng bao nhiêu?",
                "options": ["3", "4", "5", "6"],
                "optionDocs": [
                    {
                        "type": "doc",
                        "content": [
                            {"type": "paragraph", "content": [{"type": "text", "text": s}]}
                        ],
                    }
                    for s in ("3", "4", "5", "6")
                ],
                "answer": 2,
                "answerKnown": True,
                "explanation": "LỜI GIẢI BÍ MẬT Q1: 2 + 3 = 5.",
            },
            {
                "id": "q2",
                "v": 1,
                "type": "mcq",
                "level": 0,
                "stem": "Cho tam giác ABC vuông tại A, góc B = 30°. Góc C bằng?",
                "options": ["30°", "45°", "60°", "90°"],
                "answer": 2,
                "answerKnown": True,
                "explanation": "LỜI GIẢI BÍ MẬT Q2: 90 - 30 = 60.",
            },
            {
                "id": "q3",
                "v": 1,
                "type": "mcq",
                "level": 1,
                "stem": "Khẳng định nào đúng?",
                "options": [
                    "1 là số lẻ",
                    "3 là số lẻ",
                    "Cả A và B đều đúng",
                    "Không có đáp án đúng",
                ],
                "answer": 2,
                "answerKnown": True,
                "explanation": "Cả A và B đều đúng.",
            },
            {
                "id": "q4",
                "v": 1,
                "type": "truefalse",
                "level": 1,
                "stem": "Xét tính đúng sai của các phát biểu:",
                "options": [
                    "2 là số nguyên tố",
                    "4 là số nguyên tố",
                    "5 là số lẻ",
                    "0 là số dương",
                ],
                "truthValues": [True, False, True, False],
                "answerKnown": True,
                "explanation": "LỜI GIẢI BÍ MẬT TF.",
            },
            {
                "id": "q5",
                "v": 1,
                "type": "short",
                "level": 2,
                "stem": "Tính $3^2$.",
                "options": [],
                "answerText": "=9",
                "answerKnown": True,
                "explanation": "LỜI GIẢI BÍ MẬT SHORT.",
            },
            {
                "id": "q6",
                "v": 1,
                "type": "essay",
                "level": 3,
                "stem": "Chứng minh $x^2 \\ge 0$ với mọi $x \\in \\mathbb{R}$.",
                "options": [],
                "points": 2,
                "rubric": [{"text": "Lập luận đầy đủ", "points": 2}],
                "explanation": "LỜI GIẢI BÍ MẬT ESSAY.",
            },
        ],
    }


def test_python_shuffle_immutability_locking_and_answer_accuracy() -> None:
    exam = _sample_exam()
    before = copy.deepcopy(exam)

    # Không khóa nhầm câu tam giác ABC
    assert detect_position_dependent_options(exam["questions"][1])[0] is False
    # Tự động khóa câu "Cả A và B đều đúng"
    assert detect_position_dependent_options(exam["questions"][2])[0] is True

    result = shuffle_exam_variants(
        exam,
        {
            "codes": ["101", "102", "DE-03"],
            "shuffleQuestions": True,
            "groupMode": "by-part",
            "shuffleOptions": True,
            "autoLockPositionalOptions": True,
            "lockedQuestionIds": ["q1"],
            "seed": "pytest-seed-1",
        },
    )

    assert exam == before
    assert len(result["variants"]) == 3
    assert result["answerKeyMatrix"]["codes"] == ["101", "102", "DE-03"]

    for variant in result["variants"]:
        qs = variant["exam"]["questions"]
        assert qs[0]["id"] == "q1"
        assert [q["type"] for q in qs] == ["mcq", "mcq", "mcq", "truefalse", "short", "essay"]
        for q in qs:
            orig = next(item for item in before["questions"] if item["id"] == q["id"])
            if q["type"] == "mcq":
                assert q["options"][q["answer"]] == orig["options"][orig["answer"]]
                if "optionDocs" in orig:
                    assert (
                        q["optionDocs"][q["answer"]]["content"][0]["content"][0]["text"]
                        == orig["options"][orig["answer"]]
                    )
            if q["id"] == "q3":
                assert q["options"] == orig["options"]
                assert q["answer"] == orig["answer"]


def test_fastapi_variant_shuffle_pack_and_answer_key_endpoints(tmp_path: Path) -> None:
    app = create_app(tmp_path)
    client = TestClient(app)
    headers = {"Origin": "http://testserver"}
    exam = _sample_exam()

    # 1. /api/variants/shuffle
    shuf_res = client.post(
        "/api/variants/shuffle",
        json={"exam": exam, "config": {"codes": ["101", "205"], "seed": "api-test"}},
        headers=headers,
    )
    assert shuf_res.status_code == 200
    shuf_data = shuf_res.json()
    assert len(shuf_data["variants"]) == 2
    assert shuf_data["variants"][1]["code"] == "205"

    # 2. /api/variants/export-pack (HTML + teacher copies) -> verify 0 leak in HOC_SINH
    pack_res = client.post(
        "/api/variants/export-pack",
        json={
            "exam": exam,
            "variants": shuf_data["variants"],
            "format": "html",
            "includeTeacherCopies": True,
            "includeAnswerKey": True,
            "allowDraft": True,
        },
        headers=headers,
    )
    assert pack_res.status_code == 200
    pack_data = pack_res.json()
    assert pack_data["codes"] == ["101", "205"]
    assert pack_data["variantCount"] == 2

    dl = client.get(pack_data["url"])
    assert dl.status_code == 200
    with zipfile.ZipFile(io.BytesIO(dl.content)) as zf:
        names = set(zf.namelist())
        assert "HOC_SINH/Ma_101.html" in names
        assert "HOC_SINH/Ma_205.html" in names
        assert "GIAO_VIEN/Ma_101_GV.html" in names
        assert "GIAO_VIEN/Ma_205_GV.html" in names
        assert "GIAO_VIEN/Bang_dap_an_tong_hop.html" in names
        assert "GIAO_VIEN/Bang_dap_an_tong_hop.docx" in names
        assert "GIAO_VIEN/Bang_dap_an_tong_hop.csv" in names

        student_html = zf.read("HOC_SINH/Ma_205.html").decode("utf-8")
        assert "205" in student_html
        assert "LỜI GIẢI BÍ MẬT" not in student_html

        teacher_html = zf.read("GIAO_VIEN/Ma_205_GV.html").decode("utf-8")
        assert "LỜI GIẢI BÍ MẬT" in teacher_html

        csv_text = zf.read("GIAO_VIEN/Bang_dap_an_tong_hop.csv").decode("utf-8-sig")
        assert "'=9" in csv_text  # Formula injection neutralized

        key_doc = Document(io.BytesIO(zf.read("GIAO_VIEN/Bang_dap_an_tong_hop.docx")))
        assert len(key_doc.tables) == 3  # 1 master matrix + 2 per-code tables

    # 3. /api/variants/export-answer-key (.docx)
    key_res = client.post(
        "/api/variants/export-answer-key",
        json={"exam": exam, "variants": shuf_data["variants"], "format": "docx"},
        headers=headers,
    )
    assert key_res.status_code == 200
    key_data = key_res.json()
    assert key_data["filename"].endswith(".docx")
    key_dl = client.get(key_data["url"])
    assert key_dl.status_code == 200
    parsed = Document(io.BytesIO(key_dl.content))
    assert any("BẢNG ĐÁP ÁN TỔNG HỢP" in p.text for p in parsed.paragraphs)


def test_fastapi_variant_pack_rejects_duplicate_codes(tmp_path: Path) -> None:
    app = create_app(tmp_path)
    client = TestClient(app)
    res = client.post(
        "/api/variants/shuffle",
        json={"exam": _sample_exam(), "config": {"codes": ["101", "101"]}},
        headers={"Origin": "http://testserver"},
    )
    assert res.status_code == 400
    assert "trùng" in res.json().get("error", "").lower()


@pytest.mark.parametrize("fmt", ["docx"])
def test_fastapi_variant_pack_docx_bundle(tmp_path: Path, fmt: str) -> None:
    app = create_app(tmp_path)
    client = TestClient(app)
    res = client.post(
        "/api/variants/export-pack",
        json={"exam": _sample_exam(), "config": {"codes": ["001", "002"]}, "format": fmt},
        headers={"Origin": "http://testserver"},
    )
    assert res.status_code == 200
    dl = client.get(res.json()["url"])
    assert dl.status_code == 200
    with zipfile.ZipFile(io.BytesIO(dl.content)) as zf:
        assert "HOC_SINH/Ma_001.docx" in zf.namelist()
        assert "HOC_SINH/Ma_002.docx" in zf.namelist()
        assert "GIAO_VIEN/Bang_dap_an_tong_hop.docx" in zf.namelist()


def test_python_shuffle_all_question_types_truefalse_multi_essay_and_landscape_10_codes(
    tmp_path: Path,
) -> None:
    mixed_exam = {
        "id": "py-all-types",
        "title": "Đề hỗn hợp 4 phần + nhiều đáp án",
        "subject": "Toán",
        "grade": "12",
        "minutes": 90,
        "workflowStatus": "approved",
        "questions": [
            {
                "id": "m1",
                "type": "multi",
                "level": 0,
                "stem": "Chọn các số nguyên tố:",
                "options": ["2", "4", "5", "9"],
                "answers": [0, 2],
                "answerKnown": True,
                "explanation": "BÍ MẬT MULTI",
            },
            {
                "id": "tf1",
                "type": "truefalse",
                "level": 1,
                "stem": "Các nhận định độc lập:",
                "options": ["2 chẵn", "3 chẵn", "5 lẻ", "8 chia hết 4"],
                "truthValues": [True, False, True, True],
                "answerKnown": True,
            },
            {
                "id": "tf2_dep",
                "type": "truefalse",
                "level": 1,
                "stem": "Các nhận định phụ thuộc:",
                "options": ["Đặt x = 2", "Từ ý a suy ra x^2 = 4", "x^3 = 8", "x < 0"],
                "truthValues": [True, True, True, False],
                "answerKnown": True,
            },
            {
                "id": "s1",
                "type": "short",
                "level": 2,
                "stem": "Tính 2 - 2.",
                "answerText": 0,
                "answerKnown": True,
            },
            {
                "id": "e1",
                "type": "essay",
                "level": 3,
                "stem": "Bài 1 tự luận.",
                "rubric": [{"text": "Bước 1", "pointsQ4": 4}, {"text": "Bước 2", "pointsQ4": 6}],
            },
            {
                "id": "e2",
                "type": "essay",
                "level": 3,
                "stem": "Bài 2 tự luận.",
                "points": 3,
                "rubric": [{"text": "Chứng minh", "points": 3}],
            },
        ],
    }

    assert detect_position_dependent_options(mixed_exam["questions"][1])[0] is False
    assert detect_position_dependent_options(mixed_exam["questions"][2])[0] is True
    assert format_question_answer(mixed_exam["questions"][0]) == "A, C"
    assert format_question_answer(mixed_exam["questions"][3]) == "0"
    assert format_question_answer(mixed_exam["questions"][4]) == "Tự luận (2,5đ)"

    codes_10 = [str(101 + i) for i in range(10)]
    res = shuffle_exam_variants(
        mixed_exam,
        {
            "codes": codes_10,
            "shuffleQuestions": True,
            "shuffleOptions": True,
            "shuffleTrueFalseStatements": True,
            "autoLockPositionalOptions": True,
            "seed": "py-mixed-10",
        },
    )
    assert res["stats"]["typeCounts"] == {
        "mcq": 0,
        "multi": 1,
        "truefalse": 2,
        "short": 1,
        "essay": 2,
    }
    assert res["stats"]["uniqueVariantCount"] == 10
    assert res["stats"]["duplicateVariantCount"] == 0

    tf1_shuffled = False
    for v in res["variants"]:
        qs = v["exam"]["questions"]
        m1 = qs[0]
        assert m1["id"] == "m1"
        assert {m1["options"][i] for i in m1["answers"]} == {"2", "5"}

        tf1 = next(q for q in qs if q["id"] == "tf1")
        orig_tf1 = mixed_exam["questions"][1]
        orig_map = dict(zip(orig_tf1["options"], orig_tf1["truthValues"], strict=True))
        for opt_txt, truth in zip(tf1["options"], tf1["truthValues"], strict=True):
            assert truth is orig_map[opt_txt]
        if tf1["options"] != orig_tf1["options"]:
            tf1_shuffled = True

        tf2 = next(q for q in qs if q["id"] == "tf2_dep")
        assert tf2["options"] == mixed_exam["questions"][2]["options"]
        assert tf2["truthValues"] == mixed_exam["questions"][2]["truthValues"]

    assert tf1_shuffled is True

    # 10-code Word & HTML answer keys MUST switch to A4 Landscape
    docx_bytes = build_answer_key_docx_bytes(mixed_exam, res["variants"], res["answerKeyMatrix"])
    doc = Document(io.BytesIO(docx_bytes))
    assert doc.sections[0].orientation == WD_ORIENT.LANDSCAPE
    assert doc.sections[0].page_width > doc.sections[0].page_height

    html_10 = build_answer_key_html(mixed_exam, res["variants"], res["answerKeyMatrix"])
    assert "A4 landscape" in html_10
    assert "Không áp dụng (Trả lời ngắn)" in html_10
    assert "Hướng dẫn chấm (2 ý · 2,5đ)" in html_10

    # Student pack HTML must leak ZERO answers (including multi-select)
    app = create_app(tmp_path)
    client = TestClient(app)
    pack_res = client.post(
        "/api/variants/export-pack",
        json={
            "exam": mixed_exam,
            "variants": res["variants"][:2],
            "format": "html",
            "includeTeacherCopies": False,
            "includeAnswerKey": True,
            "allowDraft": True,
        },
        headers={"Origin": "http://testserver"},
    )
    assert pack_res.status_code == 200
    dl = client.get(pack_res.json()["url"])
    with zipfile.ZipFile(io.BytesIO(dl.content)) as zf:
        student_html = zf.read("HOC_SINH/Ma_101.html").decode("utf-8")
        assert "BÍ MẬT MULTI" not in student_html
        key_html = zf.read("GIAO_VIEN/Bang_dap_an_tong_hop.html").decode("utf-8")
        assert "Đảo ý:" in key_html or "Giữ nguyên a–d" in key_html

    # 100% Essay exam with 2 problems & 6 codes MUST report duplicateVariantCount == 4
    essay_only = {
        "id": "py-essay-only",
        "title": "Đề Tự luận 100%",
        "questions": [
            {"id": "e1", "type": "essay", "level": 2, "stem": "Bài 1", "points": 4},
            {"id": "e2", "type": "essay", "level": 3, "stem": "Bài 2", "points": 6},
        ],
    }
    e_res = shuffle_exam_variants(
        essay_only, {"codes": ["01", "02", "03", "04", "05", "06"], "seed": "py-essay-6"}
    )
    assert e_res["stats"]["uniqueVariantCount"] == 2
    assert e_res["stats"]["duplicateVariantCount"] == 4

    # Reading passage with mixed cognitive levels MUST stay indivisible in by-level mode
    passage_exam = {
        "id": "py-passage-level",
        "title": "Đọc hiểu đa mức độ",
        "questions": [
            {
                "id": "s0",
                "type": "mcq",
                "level": 0,
                "stem": "Lẻ",
                "options": ["A", "B", "C", "D"],
                "answer": 0,
            },
            {
                "id": "p1",
                "type": "mcq",
                "level": 0,
                "passageId": "P1",
                "stem": "P1",
                "options": ["A", "B", "C", "D"],
                "answer": 0,
            },
            {
                "id": "p2",
                "type": "mcq",
                "level": 1,
                "passageId": "P1",
                "stem": "P2",
                "options": ["A", "B", "C", "D"],
                "answer": 1,
            },
            {
                "id": "p3",
                "type": "mcq",
                "level": 2,
                "passageId": "P1",
                "stem": "P3",
                "options": ["A", "B", "C", "D"],
                "answer": 2,
            },
        ],
    }
    p_res = shuffle_exam_variants(
        passage_exam,
        {
            "codes": ["101", "102", "103"],
            "groupMode": "by-level",
            "shuffleOptions": False,
            "seed": "p-lvl",
        },
    )
    for v in p_res["variants"]:
        ids = [q["id"] for q in v["exam"]["questions"]]
        idx = ids.index("p1")
        assert ids[idx : idx + 3] == ["p1", "p2", "p3"]


def test_python_essay_first_uses_sequential_part_i_ii_and_exports_custom_variant_edits(
    tmp_path: Path,
) -> None:
    exam = {
        "id": "py-essay-first",
        "title": "Kiểm tra Giải tích",
        "subject": "Toán",
        "grade": "12",
        "minutes": 90,
        "workflowStatus": "approved",
        "questions": [
            {
                "id": "b1",
                "type": "essay",
                "points": 3,
                "stem": "Tìm cực trị hàm số f(x,y) = x^3 + y^3 - 3xy.",
                "rubric": [{"text": "Đạo hàm", "points": 3}],
            },
            {
                "id": "b2",
                "type": "essay",
                "points": 3.5,
                "stem": "Tính tích phân kép trên D.",
                "rubric": [{"text": "Tính đúng", "points": 3.5}],
            },
            {
                "id": "c3",
                "type": "mcq",
                "points": 0.25,
                "stem": "Đơn vị SI của nhiệt nóng chảy riêng là:",
                "options": ["J/kg", "J/K", "W/m", "N/m"],
                "answer": 0,
                "answerKnown": True,
            },
        ],
    }

    res = shuffle_exam_variants(exam, {"codes": ["101", "102"], "seed": "essay-first-py"})
    assert res["sections"][0]["title"].startswith("PHẦN I. TỰ LUẬN")
    assert res["sections"][1]["title"].startswith("PHẦN II. TRẮC NGHIỆM NHIỀU LỰA CHỌN")

    # Sửa số liệu riêng cho Mã 102 rồi gửi lên /api/variants/export-pack
    custom_variants = copy.deepcopy(res["variants"])
    for q in custom_variants[1]["exam"]["questions"]:
        if q["id"] == "b1":
            q["stem"] = "Tìm cực trị hàm số f(x,y) = x^3 + y^3 - 6xy."
            q["points"] = 4.0
            q["rubric"] = [{"text": "Đạo hàm", "points": 4.0}]
    app = create_app(tmp_path)
    client = TestClient(app)
    pack_res = client.post(
        "/api/variants/export-pack",
        json={
            "exam": exam,
            "variants": custom_variants,
            "format": "html",
            "includeTeacherCopies": True,
            "allowDraft": True,
        },
        headers={"Origin": "http://testserver"},
    )
    assert pack_res.status_code == 200
    dl = client.get(pack_res.json()["url"])
    assert dl.status_code == 200
    with zipfile.ZipFile(io.BytesIO(dl.content)) as zf:
        html_101 = zf.read("HOC_SINH/Ma_101.html").decode("utf-8")
        html_102 = zf.read("HOC_SINH/Ma_102.html").decode("utf-8")
        key_html = zf.read("GIAO_VIEN/Bang_dap_an_tong_hop.html").decode("utf-8")
        assert "3xy" in html_101
        assert "6xy" in html_102
        assert "Bài 1" in key_html
        assert "4đ" in key_html


def test_pdf_export_does_not_leave_page1_blank_before_essay_questions(tmp_path: Path):
    """Đề tự luận nhiều bài kèm hình ở bài sau không được bị đẩy toàn bộ Bài 1..5 sang trang 2."""
    from pypdf import PdfReader

    from mach_backend.local_documents import chrome_path, exam_html, export_file

    exam = {
        "title": "Đề minh họa AI — Toán 9 · Mã đề 101",
        "subject": "Toán",
        "grade": "9",
        "minutes": 90,
        "school": "TRƯỜNG THCS",
        "instructions": "Thí sinh trình bày lời giải cho từng bài.",
        "questions": [
            {
                "id": "q1",
                "type": "essay",
                "points": 2,
                "pageBreak": True,
                "stem": "Một người đi xe máy từ A đến B với vận tốc 40 km/h rồi quay về 30 km/h.",
            },
            {
                "id": "q2",
                "type": "essay",
                "points": 2,
                "stem": "Giải phương trình $x^2 - 5x + 6 = 0$.",
            },
            {
                "id": "q3",
                "type": "essay",
                "points": 2,
                "stem": "Vẽ đồ thị hàm số $y = -2x + 4$.",
            },
            {
                "id": "q4",
                "type": "essay",
                "points": 2,
                "stem": "Trong tam giác nhọn ABC có đường cao AD.",
                "figure": {
                    "points": {"A": "free", "B": "free", "C": "free"},
                    "constraints": [
                        "D=foot(A,B,C)",
                        "O=circumcenter(A,B,C)",
                        "H=orthocenter(A,B,C)",
                    ],
                    "objects": [
                        "segment(A,B)",
                        "segment(A,C)",
                        "segment(B,C)",
                        {"type": "segment", "points": ["A", "D"], "dashed": True},
                        "circle(O,A)",
                    ],
                    "conditions": ["AB<AC", "acute(A,B,C)"],
                    "labels": {"A": "above", "B": "left", "C": "right", "D": "below"},
                    "caption": "Tam giác ABC và đường cao AD",
                    "width": 480,
                    "align": "center",
                },
            },
            {
                "id": "q5",
                "type": "essay",
                "points": 2,
                "stem": "Một lớp có 40 học sinh thích Toán và Văn.",
            },
        ],
    }
    hc = {
        "examPreset": "classic",
        "officialHeader": True,
        "school": "TRƯỜNG THCS",
        "variantCode": "101",
        "partGrouping": "auto",
        "partNumbering": "continuous",
    }
    html_out = exam_html(
        exam,
        False,
        "http://127.0.0.1:4182",
        figures=[{"svg": '<svg width="480" height="340"></svg>'}],
        header_config=hc,
    )
    assert "section>p:first-child:not(:last-child){break-after:avoid}" in html_out
    assert "exam-code-boxed" in html_out
    assert ".exam-part-title{font-size:1.05em" in html_out
    if chrome_path():
        res = export_file(
            {
                "type": "exam",
                "exam": exam,
                "format": "pdf",
                "teacher": False,
                "headerConfig": hc,
                "allowDraft": True,
            },
            tmp_path,
            "http://127.0.0.1:4182",
        )
        reader = PdfReader(str(tmp_path / res["filename"]))
        page1_text = reader.pages[0].extract_text()
        assert "Bài 1" in page1_text, f"Trang 1 không được trống trước Bài 1:\n{page1_text}"
        assert "Bài 2" in page1_text
        assert "Mã đề 101" in page1_text


def test_wave1_to_wave3_multi_tf_csv_zip_slug_and_per_part(tmp_path: Path) -> None:
    """Xác minh vá Đợt 1-2: multi-select, truefalse 3 ý, CSV 200, ZIP không trùng slug, per_part."""
    from mach_backend.ai_questions import saved_answer, saved_answer_label
    from mach_backend.exam_shuffle import _safe_code_slug

    # 1. saved_answer & saved_answer_label hỗ trợ multi-select và truefalse 3 ý
    q_multi = {
        "id": "m1",
        "type": "mcq",
        "multiSelect": True,
        "options": ["1", "2", "3", "4"],
        "answers": [0, 2],
        "answer": 0,
        "answerKnown": True,
    }
    assert saved_answer(q_multi) == (0, 2)
    assert saved_answer_label(q_multi) == "A, C"

    q_tf3 = {
        "id": "tf3",
        "type": "truefalse",
        "options": ["Ý 1", "Ý 2", "Ý 3"],
        "truthValues": [True, False, True],
        "answer": "ĐSĐ",
        "answerKnown": True,
    }
    assert saved_answer(q_tf3) == (True, False, True)

    # 2. _safe_code_slug giữ đúng Đ/đ và ZIP chống trùng slug + CSV trả 200
    assert _safe_code_slug("Đề 1") == "De_1"
    exam = {
        "id": "wave123",
        "title": "Kiểm tra $y=x^2$",
        "subject": "Toán",
        "grade": "12",
        "layout": {"partNumbering": "per_part"},
        "questions": [
            q_multi,
            q_tf3,
            {
                "id": "s1",
                "type": "mcq",
                "stem": "Chất nào sau đây cần cho thị giác?",
                "options": ["Vitamin A và C", "Tinh bột", "Xenlulozơ", "Chất béo"],
                "answer": 0,
                "answerKnown": True,
            },
            {
                "id": "s2",
                "type": "mcq",
                "stem": "Khẳng định đúng:",
                "options": ["Ý 1", "Ý 2", "Ý 3", "Cả (A) và (B) đều đúng"],
                "answer": 3,
                "answerKnown": True,
            },
        ],
    }
    assert detect_position_dependent_options(exam["questions"][2])[0] is False
    assert detect_position_dependent_options(exam["questions"][3])[0] is True

    res = shuffle_exam_variants(
        exam, {"codes": ["Đề 1", "De 1"], "shuffleOptions": True, "seed": "slug-check"}
    )
    assert res["answerKeyMatrix"]["perPart"] is True
    assert res["answerKeyMatrix"]["rows"][1]["displayLabel"].startswith("P.II")

    # Chuỗi answer Đ/S luôn khớp truthValues sau trộn
    for v in res["variants"]:
        v_tf = next(q for q in v["exam"]["questions"] if q["id"] == "tf3")
        expected_str = "".join("Đ" if x else "S" for x in v_tf["truthValues"])
        assert v_tf["answer"] == expected_str

    app = create_app(tmp_path)
    client = TestClient(app)
    pack = client.post(
        "/api/variants/export-pack",
        json={
            "exam": exam,
            "variants": res["variants"],
            "format": "html",
            "includeTeacherCopies": True,
            "includeAnswerKey": True,
            "allowDraft": True,
        },
        headers={"Origin": "http://testserver"},
    )
    assert pack.status_code == 200
    z_dl = client.get(pack.json()["url"])
    assert z_dl.status_code == 200
    with zipfile.ZipFile(io.BytesIO(z_dl.content)) as zf:
        names = zf.namelist()
        assert len(names) == len(set(names)), f"ZIP bị trùng tên file: {names}"
        assert "HOC_SINH/Ma_De_1.html" in names
        assert "HOC_SINH/Ma_De_1_2.html" in names

    # CSV answer key download phải trả 200 (không còn 404)
    csv_res = client.post(
        "/api/variants/export-answer-key",
        json={"exam": exam, "variants": res["variants"], "format": "csv"},
        headers={"Origin": "http://testserver"},
    )
    assert csv_res.status_code == 200
    csv_dl = client.get(csv_res.json()["url"])
    assert csv_dl.status_code == 200
    assert "P.II" in csv_dl.content.decode("utf-8-sig")
