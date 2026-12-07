"""Kiểm thử Wave 15: 3 preset thể thức đề thi trường học VN (Word, PDF, HTML, LaTeX, ZIP)."""

from __future__ import annotations

import io
import zipfile
from copy import deepcopy
from pathlib import Path
from xml.etree import ElementTree as ET

from docx import Document
from pypdf import PdfReader

from mach_backend.exam_paper_format import resolve_exam_paper_config
from mach_backend.latex_export import export_exam_latex
from mach_backend.local_documents import chrome_path, exam_html, export_file
from mach_backend.studio_artifacts import _content_facts
from mach_backend.word_export import export_docx
from mach_backend.workshop_seed import seed_workshop_demo_data
from mach_backend.workspace_store import WorkspaceStore

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def _sample_toan_exam(tmp_path: Path) -> dict:
    store = WorkspaceStore(tmp_path / "seed_data", owner="local")
    seed_workshop_demo_data(store)
    state = store.get("state")["value"]
    return deepcopy(
        next(ex for ex in state["exams"] if ex.get("id") == "88065121-b62b-5f23-b726-1c17052ad924")
    )


def _docx_all_text(docx_bytes: bytes) -> str:
    doc = Document(io.BytesIO(docx_bytes))
    parts = [p.text for p in doc.paragraphs]
    for table in doc.tables:
        for row in table.rows:
            for cell in row.cells:
                parts.append(cell.text)
    for sec in doc.sections:
        parts.extend(p.text for p in sec.header.paragraphs)
        parts.extend(p.text for p in sec.footer.paragraphs)
    return "\n".join(parts)


def test_classic_mode_preserves_legacy_15pt_and_no_auto_parts(tmp_path: Path) -> None:
    exam = _sample_toan_exam(tmp_path)
    cfg = resolve_exam_paper_config(exam)
    assert cfg["preset"] == "classic"
    assert cfg["font_size"] == 15.0
    assert cfg["part_grouping"] == "none"

    plain_classic = {
        "title": "Đề thuần classic",
        "subject": "Ngữ văn",
        "grade": "12",
        "minutes": 90,
        "questions": [
            {"id": "q1", "v": 1, "type": "essay", "stem": "Viết đoạn văn nghị luận.", "points": 2.0}
        ],
    }
    with zipfile.ZipFile(io.BytesIO(export_docx(plain_classic, False, None))) as zf:
        styles_xml = ET.fromstring(zf.read("word/styles.xml"))
    normal_sz = styles_xml.find(f".//{W}style[@{W}styleId='Normal']//{W}sz")
    assert normal_sz is not None and normal_sz.get(W + "val") == "30"


def test_bgd_thpt_2025_word_html_pdf_latex_and_clean_rubric(tmp_path: Path) -> None:
    chrome = chrome_path()
    exam = _sample_toan_exam(tmp_path)
    exam["sample"] = False
    exam["workflowStatus"] = "approved"
    exam["department"] = "SỞ GIÁO DỤC VÀ ĐÀO TẠO TP. HỒ CHÍ MINH"
    exam["school"] = "TRƯỜNG THPT NGUYỄN THƯỢNG HIỀN"
    exam["teacherTeam"] = "TỔ TOÁN - TIN"
    exam["examPeriod"] = "KỲ THI THỬ TỐT NGHIỆP THPT"
    exam["academicYear"] = "2025 - 2026"
    exam["classLabel"] = "12A1"
    exam["variantCode"] = "101"
    exam["layout"] = {
        **(exam.get("layout") or {}),
        "examPreset": "bgd_thpt_2025",
        "showSignatureBlock": True,
        "authorTeacher": "Nguyễn Văn A",
        "headTeacher": "Trần Thị B",
    }

    if chrome:
        # 1. Word Học sinh: Times New Roman 12pt, 4 PHẦN, Mã đề, page count, HẾT, 0 rò đáp án
        student_docx = export_docx(exam, False, chrome)
        with zipfile.ZipFile(io.BytesIO(student_docx)) as zf:
            styles_xml = ET.fromstring(zf.read("word/styles.xml"))
            footer_xml = zf.read("word/footer1.xml").decode("utf-8")
        normal_sz = styles_xml.find(f".//{W}style[@{W}styleId='Normal']//{W}sz")
        assert normal_sz is not None and normal_sz.get(W + "val") == "24"
        assert "Mã đề 101" in footer_xml
        assert "PAGE" in footer_xml and "NUMPAGES" in footer_xml

        st_doc_text = _docx_all_text(student_docx)
        for expected in (
            "SỞ GIÁO DỤC VÀ ĐÀO TẠO TP. HỒ CHÍ MINH",
            "TRƯỜNG THPT NGUYỄN THƯỢNG HIỀN",
            "TỔ TOÁN - TIN",
            "ĐỀ CHÍNH THỨC",
            "KỲ THI THỬ TỐT NGHIỆP THPT",
            "NĂM HỌC 2025 - 2026",
            "Mã đề 101",
            "Họ, tên thí sinh:",
            "PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn",
            "PHẦN II. Câu trắc nghiệm đúng sai",
            "PHẦN III. Câu trắc nghiệm trả lời ngắn",
            "PHẦN IV. Tự luận",
            "——— HẾT ———",
            "DUYỆT CỦA TỔ CHUYÊN MÔN",
            "GIÁO VIÊN RA ĐỀ",
        ):
            assert expected in st_doc_text
        assert "BẢNG ĐÁP ÁN NHANH" not in st_doc_text
        assert "Đáp án đúng" not in st_doc_text

    # 2. Word Giáo viên sạch nộp Tổ chuyên môn vs bản đầy đủ đối chiếu
    clean_exam = deepcopy(exam)
    clean_exam["layout"]["teacherCleanRubric"] = True
    clean_exam["questions"][0]["independentCheck"] = {
        "verdict": "matched",
        "solution": "LOG_NOI_BO_AI_KHONG_IN_CLEAN",
    }
    if chrome:
        clean_docx_text = _docx_all_text(export_docx(clean_exam, True, chrome))
        assert "BẢNG ĐÁP ÁN NHANH" in clean_docx_text
        assert "ĐÁP ÁN VÀ HƯỚNG DẪN CHẤM" in clean_docx_text
        assert "LOG_NOI_BO_AI_KHONG_IN_CLEAN" not in clean_docx_text

    # 3. HTML sạch & LaTeX
    html_clean = exam_html(clean_exam, True, "http://127.0.0.1")
    assert "BẢNG ĐÁP ÁN NHANH" in html_clean
    assert "PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn" in html_clean
    assert "Giáo viên đã duyệt bản hiện tại." not in html_clean
    assert "LOG_NOI_BO_AI_KHONG_IN_CLEAN" not in html_clean
    assert '<ol type="a">' in html_clean
    assert '<div class="exam-tf-list"><ol type="a">' in html_clean
    assert '.exam-tf-list>ol[type="a"]' in html_clean
    assert ".exam-section-part{margin:10pt 0 4pt;break-inside:avoid;" in html_clean
    assert "——— HẾT ———" in html_clean

    tex_student = export_exam_latex(exam, teacher=False)
    assert tex_student.count(r"\begin{minipage}") == 2
    assert "TỔ TOÁN - TIN" in tex_student
    assert "PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn" in tex_student
    assert "BẢNG ĐÁP ÁN NHANH" not in tex_student

    # 4. Chrome PDF thật: 2-pass exact page count + footer + zero leaks
    if chrome:
        out_dir = tmp_path / "exports"
        res_st = export_file(
            {"type": "exam", "exam": exam, "teacher": False, "format": "pdf"},
            out_dir,
            "http://127.0.0.1:4182",
        )
        pdf_path = out_dir / res_st["filename"]
        reader = PdfReader(str(pdf_path))
        total_pages = len(reader.pages)
        assert total_pages >= 2
        pdf_text = "\n".join((p.extract_text() or "") for p in reader.pages)
        assert f"(Đề thi có {total_pages:02d} trang)" in pdf_text
        assert f"Trang 1 / {total_pages}" in pdf_text
        assert "PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn" in pdf_text
        assert "——— HẾT ———" in pdf_text
        assert "BẢNG ĐÁP ÁN NHANH" not in pdf_text


def test_school_periodic_and_primary_tt27_score_box_and_write_on_paper() -> None:
    base_exam = {
        "title": "Kiểm tra giữa học kỳ I",
        "department": "PHÒNG GD&ĐT QUẬN 3",
        "school": "TRƯỜNG THCS LÊ QUÝ ĐÔN",
        "teacherTeam": "TỔ TỰ NHIÊN",
        "academicYear": "2025 - 2026",
        "subject": "Toán",
        "grade": "8",
        "minutes": 45,
        "layout": {
            "examPreset": "school_periodic",
            "showScoreBox": True,
            "writeOnPaper": True,
        },
        "questions": [
            {
                "id": "q1",
                "v": 1,
                "type": "mcq",
                "points": 2.0,
                "stem": "Giá trị của x thỏa mãn 2x = 6 là",
                "options": ["1", "2", "3", "4"],
                "answer": 2,
            },
            {
                "id": "q2",
                "v": 1,
                "type": "short",
                "points": 2.0,
                "stem": "Tính 15 + 27.",
                "options": [],
                "answer": "42",
                "answerKnown": True,
            },
            {
                "id": "q3",
                "v": 1,
                "type": "essay",
                "points": 2.0,
                "stem": "Giải bài toán lập phương trình sau.",
                "options": [],
                "rubric": [{"text": "Lập đúng phương trình", "points": 2.0}],
            },
        ],
    }
    doc = Document(io.BytesIO(export_docx(base_exam, False, None)))
    full_txt = "\n".join(
        [p.text for p in doc.paragraphs]
        + [c.text for t in doc.tables for r in t.rows for c in r.cells]
    )
    assert "LỜI PHÊ CỦA THẦY, CÔ GIÁO" in full_txt
    assert "ĐIỂM" in full_txt
    assert "Trả lời / Đáp số:" in full_txt
    assert "Bài làm:" in full_txt

    html_out = exam_html(base_exam, False, "http://127.0.0.1")
    assert 'class="exam-score-box"' in html_out
    assert "LỜI PHÊ CỦA THẦY, CÔ GIÁO" in html_out
    assert 'class="write-dotted-line"' in html_out

    # Preset Tiểu học TT27: 13pt (w:val="26"), [  ] a), NHẬN XÉT CỦA GIÁO VIÊN
    primary_exam = deepcopy(base_exam)
    primary_exam["grade"] = "5"
    primary_exam["layout"] = {"examPreset": "primary_tt27", "examDate": "12/12/2026"}
    primary_exam["questions"].append(
        {
            "id": "q4",
            "v": 1,
            "type": "truefalse",
            "points": 1.0,
            "stem": "Xét tính đúng sai các nhận định sau:",
            "options": ["1 + 1 = 2", "2 + 2 = 5", "3 x 3 = 9", "4 : 2 = 1"],
            "truthValues": [True, False, True, False],
        }
    )
    p_bytes = export_docx(primary_exam, False, None)
    with zipfile.ZipFile(io.BytesIO(p_bytes)) as zf:
        styles_xml = ET.fromstring(zf.read("word/styles.xml"))
    normal_sz = styles_xml.find(f".//{W}style[@{W}styleId='Normal']//{W}sz")
    assert normal_sz is not None and normal_sz.get(W + "val") == "26"
    p_txt = _docx_all_text(p_bytes)
    assert "NHẬN XÉT CỦA GIÁO VIÊN" in p_txt
    assert "Ngày kiểm tra: 12/12/2026" in p_txt
    assert "[  ] a)" in p_txt
    p_html = exam_html(primary_exam, False, "http://127.0.0.1")
    assert (
        '.exam-tf-list>ol[type="a"]{counter-reset:tf_c;list-style:none;padding-left:64px}' in p_html
    )


def test_variant_pack_preserves_school_header_preset_and_frontmatter_filter(
    tmp_path: Path,
) -> None:
    exam = {
        "title": "Kiểm tra Học kỳ I",
        "department": "SỞ GD&ĐT HÀ NỘI",
        "school": "TRƯỜNG THPT CHU VĂN AN",
        "variantCode": "201",
        "subject": "Vật lí",
        "grade": "12",
        "minutes": 50,
        "layout": {"examPreset": "bgd_thpt_2025"},
        "questions": [
            {
                "id": "q1",
                "v": 1,
                "type": "mcq",
                "points": 0.25,
                "stem": "Đơn vị tần số là",
                "options": ["Hz", "m/s", "J", "N"],
                "answer": 0,
            },
            {
                "id": "q2",
                "v": 1,
                "type": "mcq",
                "points": 0.25,
                "stem": "Đơn vị công là",
                "options": ["W", "J", "N", "V"],
                "answer": 1,
            },
        ],
    }
    res = export_file(
        {
            "type": "variant-pack",
            "exam": exam,
            "questionIds": ["q1", "q2"],
            "format": "html",
            "headerConfig": {"examPreset": "bgd_thpt_2025"},
        },
        tmp_path / "pack",
        "http://127.0.0.1:4182",
    )
    zip_path = tmp_path / "pack" / res["filename"]
    with zipfile.ZipFile(zip_path) as zf:
        ma_101 = zf.read("HOC_SINH/Ma_101.html").decode("utf-8")
    assert "TRƯỜNG THPT CHU VĂN AN" in ma_101
    assert "Mã đề 101" in ma_101
    assert "Mã đề 201" not in ma_101
    assert "PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn" in ma_101

    # Lọc front-matter tổng quát trong Studio
    facts = [
        {"sourceId": "s1", "page": 1, "text": "Copyright 2025 Example Press. All rights reserved."},
        {"sourceId": "s1", "page": 2, "text": "Hàm số đồng biến trên khoảng (0; +∞)."},
    ]
    filtered = _content_facts(facts)
    assert len(filtered) == 1 and "Hàm số đồng biến" in filtered[0]["text"]
