"""Kiểm thử Wave 3: Export chuẩn NĐ 30/2020 (.docx/HTML) và Circuit Breaker cooldown 60s."""

from __future__ import annotations

import asyncio
import io
import zipfile
from xml.etree import ElementTree as ET

from mach_backend.ai_contract import AIError
from mach_backend.ai_router import CircuitBreaker, FixedTaskRouter
from mach_backend.local_documents import exam_html
from mach_backend.word_export import export_docx

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def _sample_official_exam() -> dict:
    return {
        "id": "exam-w3-official",
        "title": "Đề kiểm tra giữa học kì I",
        "department": "SỞ GIÁO DỤC VÀ ĐÀO TẠO TP.HCM",
        "school": "TRƯỜNG THPT MẪU",
        "subject": "Toán",
        "grade": "10",
        "minutes": 45,
        "variantCode": "101",
        "instructions": "Chọn phương án đúng nhất.",
        "layout": {
            "officialHeader": True,
            "mcqLayout": "auto",
            "solutionMode": "both",
        },
        "questions": [
            {
                "id": "q-short",
                "type": "mcq",
                "stem": "Giá trị của 2 + 3 bằng bao nhiêu?",
                "options": ["4", "5", "6", "7"],
                "answer": 1,
                "points": 2.5,
                "explanation": "Tổng 2 + 3 = 5.",
                "solutionSteps": [
                    "Xác định hai số hạng là 2 và 3.",
                    "Thực hiện phép cộng 2 + 3 = 5.",
                ],
            },
            {
                "id": "q-medium",
                "type": "mcq",
                "stem": "Khẳng định nào sau đây là đúng về tam giác vuông?",
                "options": [
                    "Tổng hai góc nhọn bằng 90 độ",
                    "Ba cạnh luôn bằng nhau tuyệt đối",
                    "Có hai góc tù kề nhau",
                    "Không có cạnh huyền cố định",
                ],
                "answer": 0,
                "points": 2.5,
                "explanation": "Trong tam giác vuông, tổng hai góc nhọn bằng 90 độ.",
                "solutionSteps": [
                    "Tổng ba góc trong một tam giác bằng 180 độ.",
                    "Trừ đi góc vuông 90 độ, tổng hai góc nhọn còn lại là 90 độ.",
                ],
            },
            {
                "id": "q-long",
                "type": "mcq",
                "stem": (
                    "Phát biểu nào mô tả đầy đủ nhất định lí cộng vận tốc trong cơ học cổ điển?"
                ),
                "options": [
                    (
                        "Vận tốc tuyệt đối bằng tổng vectơ của vận tốc tương đối và vận tốc kéo "
                        "theo trong mọi hệ quy chiếu."
                    ),
                    (
                        "Vận tốc tuyệt đối luôn nhỏ hơn vận tốc tương đối bất kể chiều chuyển "
                        "động của vật."
                    ),
                    (
                        "Vận tốc kéo theo không ảnh hưởng tới quỹ đạo quan sát được của chất "
                        "điểm chuyển động."
                    ),
                    (
                        "Không có mối liên hệ đại số hay hình học nào giữa các vectơ vận tốc "
                        "đã cho ở trên."
                    ),
                ],
                "answer": 0,
                "points": 5.0,
                "explanation": "Áp dụng công thức cộng vectơ vận tốc cổ điển.",
            },
        ],
    }


def test_word_export_nd30_margins_official_header_smart_mcq_and_page_numbers():
    exam = _sample_official_exam()
    binary = export_docx(exam, teacher=False, chrome=None)
    with zipfile.ZipFile(io.BytesIO(binary)) as archive:
        assert archive.testzip() is None
        doc_root = ET.fromstring(archive.read("word/document.xml"))
        footer_files = [n for n in archive.namelist() if n.startswith("word/footer")]
        assert footer_files, "Phải tự động tạo footer đánh số Trang X / Y"
        footer_xml = archive.read(footer_files[0]).decode("utf-8")

    # 1. Lề chuẩn Nghị định 30/2020/NĐ-CP: Top 20mm, Right 18mm, Bottom 20mm, Left 28mm
    pg_mar = doc_root.find(".//" + W + "pgMar")
    assert pg_mar is not None
    assert abs(int(pg_mar.get(W + "top", "0")) - round(20.0 / 25.4 * 1440)) <= 3
    assert abs(int(pg_mar.get(W + "right", "0")) - round(18.0 / 25.4 * 1440)) <= 3
    assert abs(int(pg_mar.get(W + "bottom", "0")) - round(20.0 / 25.4 * 1440)) <= 3
    assert abs(int(pg_mar.get(W + "left", "0")) - round(28.0 / 25.4 * 1440)) <= 3

    # 2. Footer có trường PAGE và NUMPAGES
    assert "PAGE" in footer_xml and "NUMPAGES" in footer_xml

    # 3. Bảng header 2 cột + bảng phương án 4 cột (q-short) + bảng phương án 2 cột (q-medium)
    # (q-long > 38 ký tự giữ dạng 1 cột dọc nên tổng đúng 3 bảng)
    tables = doc_root.findall(".//" + W + "tbl")
    assert len(tables) == 3
    col_counts = [len(tbl.findall(f"./{W}tblGrid/{W}gridCol")) for tbl in tables]
    assert col_counts == [2, 4, 2]
    # Mọi hàng bảng đều có cantSplit chống ngắt giữa dòng
    for tr in doc_root.findall(".//" + W + "tr"):
        assert tr.find(f"./{W}trPr/{W}cantSplit") is not None

    # 4. Tiêu đề hành chính, mã đề, kết đề & 0 rò lời giải bản học sinh
    full_text = "".join(doc_root.itertext())
    assert "SỞ GIÁO DỤC VÀ ĐÀO TẠO TP.HCM" in full_text
    assert "Mã đề 101" in full_text
    assert "——— HẾT ———" in full_text
    assert "Tổng 2 + 3 = 5." not in full_text
    assert "Xác định hai số hạng là 2 và 3." not in full_text
    assert "Giải từng bước:" not in full_text


def test_word_and_html_teacher_export_supports_both_and_steps_solution_modes():
    exam = _sample_official_exam()
    # Mode both (mặc định): có cả giải ngắn gọn và từng bước
    doc_both = export_docx(exam, teacher=True, chrome=None)
    with zipfile.ZipFile(io.BytesIO(doc_both)) as archive:
        text_both = "".join(ET.fromstring(archive.read("word/document.xml")).itertext())
    assert "Tổng 2 + 3 = 5." in text_both
    assert "Giải từng bước:" in text_both
    assert "Bước 1. Xác định hai số hạng là 2 và 3." in text_both

    # Mode steps: chỉ in giải từng bước cho câu có solutionSteps
    exam_steps = {**exam, "layout": {**exam["layout"], "solutionMode": "steps"}}
    doc_steps = export_docx(exam_steps, teacher=True, chrome=None)
    with zipfile.ZipFile(io.BytesIO(doc_steps)) as archive:
        text_steps = "".join(ET.fromstring(archive.read("word/document.xml")).itertext())
    assert "Tổng 2 + 3 = 5." not in text_steps
    assert "Bước 1. Xác định hai số hạng là 2 và 3." in text_steps

    # HTML giáo viên có solution-steps-box, HTML học sinh 0 rò rỉ
    html_teacher = exam_html(exam, True, "http://127.0.0.1")
    html_student = exam_html(exam, False, "http://127.0.0.1")
    assert "solution-steps-box" in html_teacher
    assert "Xác định hai số hạng là 2 và 3." in html_teacher
    assert "Xác định hai số hạng là 2 và 3." not in html_student
    assert "Tổng 2 + 3 = 5." not in html_student


def test_circuit_breaker_immediate_cooldown_on_hard_provider_errors(monkeypatch):
    clock = [1000.0]
    monkeypatch.setattr("mach_backend.ai_router.time.monotonic", lambda: clock[0])

    cb = CircuitBreaker(failure_threshold=3, cooldown_seconds=120.0, fast_cooldown_seconds=60.0)
    calls: list[str] = []

    async def primary_429(_purpose, _body):
        calls.append("deepseek_chat")
        raise AIError("rate_limited", "HTTP 429 quota exceeded", http_status=429)

    async def fallback_ok(_purpose, _body):
        calls.append("gemini_flash")
        return {"content": "OK"}

    router = FixedTaskRouter(
        {"deepseek_chat": primary_429, "gemini_flash": fallback_ok},
        circuit_breaker=cb,
    )

    # Lần 1: primary gặp 429 -> tự chuyển sang gemini_flash và bật cooldown 60s ngay lập tức
    res1 = asyncio.run(router("generate", {"messages": []}))
    assert res1["providerFamily"] == "gemini_flash"
    assert res1["fallbackFrom"] == "deepseek_chat"
    assert cb.is_open("deepseek_chat") is True
    snap = cb.snapshot()
    assert snap["deepseek_chat"]["open"] is True
    assert 55 <= snap["deepseek_chat"]["cooldownRemainingSeconds"] <= 60

    # Lần 2 (sau 10s): bỏ qua deepseek_chat ngay lập tức, gọi thẳng gemini_flash!
    clock[0] += 10.0
    calls.clear()
    res2 = asyncio.run(router("generate", {"messages": []}))
    assert res2["providerFamily"] == "gemini_flash"
    assert calls == ["gemini_flash"]

    # Sau 61s: circuit tự hồi phục
    clock[0] += 55.0
    assert cb.is_open("deepseek_chat") is False
    assert cb.snapshot() == {}
