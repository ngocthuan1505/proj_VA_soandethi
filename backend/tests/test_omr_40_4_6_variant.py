"""Kiểm thử OMR mẫu 40 MCQ + 4 Đúng/Sai + 6 Trả lời ngắn: 1 mặt A4 và ánh xạ mã đề."""

from __future__ import annotations

import io
import os
import re
import shutil
import subprocess
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient
from pypdf import PdfReader

from mach_backend.local_documents import chrome_path, exam_variant, preview_exam_variant
from mach_backend.local_workspace import create_app
from mach_backend.omr_sheet import (
    SHORT_MAX_COLUMNS,
    OmrSheetRequest,
    export_omr_sheet,
    render_omr_sheet_html,
)

ORIGIN = {"Origin": "http://testserver"}


def test_long_omr_code_printed_for_manual_matching(tmp_path):
    code = "A123456789B123456789"
    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        for teacher in (True, False):
            payload = {"exam": _build_40_4_6_exam(), "variantCode": code, "teacher": teacher}
            meta = (
                client.post("/api/exports/omr-sheet", json={**payload, "format": "html"})
                .raise_for_status()
                .json()
            )
            html = client.get(meta["downloadUrl"]).raise_for_status().text
            assert code in html and "Đối chiếu mã in ở đầu phiếu." in html
            if chrome_path():
                pdf = (
                    client.post("/api/exports/omr-sheet", json={**payload, "format": "pdf"})
                    .raise_for_status()
                    .json()
                )
                reader = PdfReader(
                    io.BytesIO(client.get(pdf["downloadUrl"]).raise_for_status().content)
                )
                assert len(reader.pages) == 1
                assert code in reader.pages[0].extract_text()


def _find_pdftoppm() -> str | None:
    custom = os.environ.get("MACH_PDFTOPPM", "").strip()
    if custom and Path(custom).is_file():
        return custom
    return shutil.which("pdftoppm")


def _build_40_4_6_exam() -> dict[str, Any]:
    questions: list[dict[str, Any]] = []
    for idx in range(1, 41):
        ans = (idx - 1) % 4
        verdicts = [
            {
                "option": "ABCD"[opt_idx],
                "verdict": "correct" if opt_idx == ans else "incorrect",
            }
            for opt_idx in range(4)
        ]
        q: dict[str, Any] = {
            "id": f"mcq-{idx:02d}",
            "v": 1,
            "type": "mcq",
            "level": (idx - 1) % 4,
            "topic": "Giải tích 12",
            "points": 0.25,
            "stem": f"Mục trắc nghiệm M{idx}: Tìm giá trị biểu thức $x + {idx}$.",
            "options": [
                f"Phương án {idx}-1",
                f"Phương án {idx}-2",
                f"Phương án {idx}-3",
                f"Phương án {idx}-4",
            ],
            "answer": ans,
            "answerKnown": True,
            "explanation": f"BI_MAT_GIAI_THICH_MCQ_{idx}",
            "independentCheck": {
                "verdict": "matched",
                "matched": True,
                "answer": ans,
                "optionVerdicts": verdicts,
                "solution": f"BI_MAT_INDEPENDENT_{idx}",
            },
        }
        if idx in (5, 6):
            q["passageId"] = "p-doc-hieu-1"
            if idx == 5:
                q["passageTitle"] = "Ngữ liệu đọc hiểu 1"
                q["passageText"] = "Cho hàm số liên tục trên R."
        questions.append(q)

    tf_patterns = (
        [True, False, True, False],
        [False, True, False, True],
        [True, True, False, False],
        [False, False, True, True],
    )
    for idx in range(1, 5):
        questions.append(
            {
                "id": f"tf-{idx:02d}",
                "v": 1,
                "type": "truefalse",
                "level": 1,
                "topic": "Hàm số & Đạo hàm",
                "points": 1.0,
                "stem": f"Mệnh đề đúng sai T{idx}: Xét các phát biểu sau.",
                "options": [
                    f"Ý a phần {idx}",
                    f"Ý b phần {idx}",
                    f"Ý c phần {idx}",
                    f"Ý d phần {idx}",
                ],
                "truthValues": list(tf_patterns[idx - 1]),
                "answerKnown": True,
                "explanation": f"BI_MAT_GIAI_THICH_TF_{idx}",
            }
        )

    short_answers = ("-12,5", "3/4", "0", "-123,5", "2025", "9,75")
    for idx, ans_text in enumerate(short_answers, 1):
        questions.append(
            {
                "id": f"short-{idx:02d}",
                "v": 1,
                "type": "short",
                "level": 2,
                "topic": "Hình học không gian",
                "points": 0.5,
                "stem": f"Bài toán trả lời ngắn S{idx}: Tính kết quả.",
                "answerText": ans_text,
                "answerKnown": True,
                "explanation": f"BI_MAT_GIAI_THICH_SHORT_{idx}",
            }
        )

    return {
        "id": "exam-40-4-6-omr",
        "revision": 2,
        "title": "Đề Toán · Mã đề 108",
        "variantCode": "108",
        "examCode": "108",
        "department": "SỞ GD&ĐT TP. HỒ CHÍ MINH",
        "school": "TRƯỜNG THPT CHUYÊN LÊ HỒNG PHONG",
        "teacherTeam": "TỔ TOÁN - TIN",
        "examPeriod": "THI THỬ TỐT NGHIỆP THPT",
        "academicYear": "2025 - 2026",
        "subject": "Toán học",
        "grade": "12",
        "minutes": 90,
        "questions": questions,
    }


def _full_variant_sections(exam: dict[str, Any], offset: int) -> dict[str, Any]:
    mcq_ids = [q["id"] for q in exam["questions"] if q["type"] == "mcq"]
    tf_ids = [q["id"] for q in exam["questions"] if q["type"] == "truefalse"]
    short_ids = [q["id"] for q in exam["questions"] if q["type"] == "short"]
    return {
        "questionIds": [*mcq_ids, *tf_ids, *short_ids],
        "shuffleOptions": True,
        "sections": [
            {"questionIds": mcq_ids, "shuffleOptions": True},
            {"questionIds": tf_ids, "shuffleOptions": False},
            {"questionIds": short_ids, "shuffleOptions": False},
        ],
        "offset": offset,
    }


def _extract_mcq_marks(omr_html: str) -> dict[int, list[str]]:
    marks: dict[int, list[str]] = {}
    for match in re.finditer(
        r'<div class="mcq-row" data-q="(\d+)">.*?<span class="mcq-bubbles[^"]*">(.*?)</span></div>',
        omr_html,
        flags=re.DOTALL,
    ):
        marks[int(match.group(1))] = re.findall(
            r'data-filled="true">([A-F])</span>', match.group(2)
        )
    return marks


def _extract_tf_marks(omr_html: str) -> dict[int, list[bool | None]]:
    marks: dict[int, list[bool | None]] = {}
    for match in re.finditer(
        r'<div class="tf-card" data-tf-q="(\d+)">.*?<tbody>(.*?)</tbody>',
        omr_html,
        flags=re.DOTALL,
    ):
        rows = re.findall(r"<tr>(.*?)</tr>", match.group(2))
        vals: list[bool | None] = []
        for row in rows:
            filled = re.findall(r'data-filled="true">(Đ|S)</span>', row)
            if filled == ["Đ"]:
                vals.append(True)
            elif filled == ["S"]:
                vals.append(False)
            else:
                vals.append(None)
        marks[int(match.group(1))] = vals
    return marks


def _extract_short_cells(omr_html: str) -> dict[int, list[str]]:
    result: dict[int, list[str]] = {}
    for match in re.finditer(
        (
            r'<div class="short-card" data-short-q="(\d+)">.*?'
            r'<table class="short-table"><tbody>(.*?)</tbody>'
        ),
        omr_html,
        flags=re.DOTALL,
    ):
        first_row = re.search(r"<tr>(.*?)</tr>", match.group(2))
        assert first_row is not None
        result[int(match.group(1))] = re.findall(r'class="write-cell">(.*?)</td>', first_row[1])
    return result


def _extract_code_digits(omr_html: str) -> list[str]:
    code_box = omr_html.split("<h3>Mã đề thi</h3>", 1)[1].split("</table>", 1)[0]
    first_row = re.search(r"<tr>(.*?)</tr>", code_box)
    assert first_row is not None
    return re.findall(r'class="write-cell">(.*?)</td>', first_row[1])


def test_omr_40_4_6_variant_101_102_mapping_and_single_a4_pdf(tmp_path: Path) -> None:
    exam = _build_40_4_6_exam()
    source_snapshot = deepcopy(exam)

    # 1. Xuất trực tiếp theo mã đề 101 (offset=0) và 102 (offset=1) từ đề gốc mang mã 108
    for offset, expected_code in ((0, "101"), (1, "102")):
        variant_cfg = _full_variant_sections(exam, offset)
        expected_exam = exam_variant(exam, variant_cfg)
        preview = preview_exam_variant({"exam": exam, "variant": variant_cfg})
        mappings = preview["questionMappings"]
        assert len(mappings) == 50

        # Dù payload truyền variantCode="108", khi có variant phải ghi đè bằng 101/102
        teacher_res = export_omr_sheet(
            OmrSheetRequest(
                exam=exam,
                teacher=True,
                variantCode="108",
                format="html",
                variant=variant_cfg,
            ),
            tmp_path,
        )
        student_res = export_omr_sheet(
            OmrSheetRequest(
                exam=exam,
                teacher=False,
                variantCode="108",
                format="html",
                variant=variant_cfg,
            ),
            tmp_path,
        )

        assert teacher_res["questionCounts"] == {
            "mcq": 40,
            "truefalse": 4,
            "short": 6,
            "essay": 0,
            "total": 50,
        }
        assert student_res["questionCounts"] == teacher_res["questionCounts"]

        t_html = teacher_res["html"]
        s_html = student_res["html"]
        for doc_html in (t_html, s_html):
            body_html = doc_html.split("<body>", 1)[1]
            assert f"Mã đề {expected_code}" in body_html
            assert "108" not in doc_html
            assert body_html.count(f"Mã đề {expected_code}") <= 2

        assert 'data-filled="true"' not in s_html
        assert "Bản đáp án giáo viên" not in s_html
        s_body = s_html.split("<body>", 1)[1]
        assert "omr-badge-slot" in s_body
        assert "teacher-badge" not in s_body
        assert _extract_code_digits(t_html) == list(expected_code)
        assert _extract_code_digits(s_html) == ["", "", ""]

        # Cả HS và GV đều có đúng 6 cột cho cả 6 câu Phần III
        s_shorts = _extract_short_cells(s_html)
        t_shorts = _extract_short_cells(t_html)
        assert len(s_shorts) == 6
        assert len(t_shorts) == 6
        for q_idx in range(1, 7):
            assert s_shorts[q_idx] == [""] * SHORT_MAX_COLUMNS
            assert len(t_shorts[q_idx]) == SHORT_MAX_COLUMNS

        # Đối chứng 100% đáp án sau đảo theo questionId từ exam_variant + preview_exam_variant
        t_mcq_marks = _extract_mcq_marks(t_html)
        t_tf_marks = _extract_tf_marks(t_html)
        assert len(t_mcq_marks) == 40
        assert len(t_tf_marks) == 4

        variant_by_id = {q["id"]: q for q in expected_exam["questions"]}
        mcq_num = 0
        tf_num = 0
        for slot_idx, q in enumerate(expected_exam["questions"]):
            mapping = mappings[slot_idx]
            assert mapping["questionId"] == q["id"]
            src_q = variant_by_id[q["id"]]
            if q["type"] == "mcq":
                mcq_num += 1
                expected_letter = "ABCD"[int(src_q["answer"])]
                assert t_mcq_marks[mcq_num] == [expected_letter]
                assert src_q["independentCheck"]["answer"] == src_q["answer"]
                assert (
                    src_q["independentCheck"]["optionVerdicts"][int(src_q["answer"])]["verdict"]
                    == "correct"
                )
                assert mapping["variantAnswer"] == expected_letter
            elif q["type"] == "truefalse":
                tf_num += 1
                assert t_tf_marks[tf_num] == src_q["truthValues"]

        # Khối ngữ liệu p-doc-hieu-1 vẫn đi liền cặp sau khi trộn
        p_positions = [
            idx
            for idx, q in enumerate(expected_exam["questions"])
            if q.get("passageId") == "p-doc-hieu-1"
        ]
        assert len(p_positions) == 2 and p_positions[1] - p_positions[0] == 1

    # Không làm biến đổi đề gốc
    assert exam == source_snapshot

    # 2. Kiểm tra trên HTML render trực tiếp khi title có hậu tố cũ khác variant_code
    cleaned_html, _ = render_omr_sheet_html(
        {**exam, "title": "Đề Toán · Mã đề 108"},
        teacher=False,
        variant_code="102",
    )
    assert "108" not in cleaned_html
    assert cleaned_html.count("Mã đề 102") == 1

    # 3. Xuất PDF bằng Chrome cho mẫu 40+4+6 (GV & HS mã 102) phải vừa khít 1 trang A4
    if chrome_path() is not None:
        variant_102 = _full_variant_sections(exam, 1)
        pdf_teacher = export_omr_sheet(
            OmrSheetRequest(
                exam=exam,
                teacher=True,
                variantCode="108",
                format="pdf",
                variant=variant_102,
            ),
            tmp_path,
        )
        pdf_student = export_omr_sheet(
            OmrSheetRequest(
                exam=exam,
                teacher=False,
                variantCode="108",
                format="pdf",
                variant=variant_102,
            ),
            tmp_path,
        )
        for is_teacher, pdf_meta in ((True, pdf_teacher), (False, pdf_student)):
            pdf_path = tmp_path / pdf_meta["name"]
            assert pdf_path.is_file()
            reader = PdfReader(str(pdf_path))
            assert len(reader.pages) == 1, (
                f"Phiếu OMR 40+4+6 phải nằm gọn 1 trang A4 (hiện {len(reader.pages)} trang)"
            )
            pdf_text = reader.pages[0].extract_text() or ""
            assert "Mã đề 102" in pdf_text
            assert "108" not in pdf_text
            assert "40." in pdf_text
            assert "Câu 4" in pdf_text
            assert "Câu 6" in pdf_text
            if not is_teacher:
                assert "BI_MAT_GIAI_THICH" not in pdf_text
                assert "Bản đáp án giáo viên" not in pdf_text

        pdftoppm_bin = _find_pdftoppm()
        if pdftoppm_bin is not None:
            out_prefix = tmp_path / "omr_40_4_6_page"
            subprocess.run(
                [
                    pdftoppm_bin,
                    "-png",
                    "-r",
                    "150",
                    str(tmp_path / pdf_teacher["name"]),
                    str(out_prefix),
                ],
                check=True,
                capture_output=True,
            )
            png_files = sorted(tmp_path.glob("omr_40_4_6_page-*.png"))
            assert len(png_files) == 1


def test_omr_concurrent_exports_via_fastapi(tmp_path: Path) -> None:
    exam = _build_40_4_6_exam()
    app = create_app(tmp_path)
    variants = [_full_variant_sections(exam, 0), _full_variant_sections(exam, 1)]

    with TestClient(app, headers=ORIGIN) as client:

        def _call(idx: int) -> tuple[int, dict[str, Any]]:
            is_teacher = idx % 2 == 0
            v_cfg = variants[idx % 2]
            res = client.post(
                "/api/exports/omr-sheet",
                json={
                    "exam": exam,
                    "teacher": is_teacher,
                    "variantCode": "108",
                    "format": "html",
                    "variant": v_cfg,
                },
            )
            return res.status_code, res.json()

        with ThreadPoolExecutor(max_workers=4) as pool:
            results = list(pool.map(_call, range(6)))

        for idx, (status, data) in enumerate(results):
            assert status == 200
            expected_code = "101" if idx % 2 == 0 else "102"
            assert f"Mã đề {expected_code}" in data["html"]
            assert "108" not in data["html"]
            assert data["questionCounts"]["total"] == 50
