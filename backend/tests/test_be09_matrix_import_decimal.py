"""Kiểm thử BE09: nhập ma trận ảnh/PDF, giữ nguyên điểm thập phân (0,40/9,60) và dạng câu."""

from __future__ import annotations

import asyncio
import base64
import io
import json
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

from fastapi.testclient import TestClient
from PIL import Image

from mach_backend.ai_questions import points_p100
from mach_backend.local_workspace import create_app
from mach_backend.matrix_import import (
    _matrix_from_sections,
    checked_matrix,
    matrix_slots,
    read_matrix,
)
from mach_backend.pdf_matrix import read_pdf_matrix

ORIGIN = {"Origin": "http://testserver"}


def _data_url(raw: bytes) -> str:
    return "data:application/octet-stream;base64," + base64.b64encode(raw).decode("ascii")


def test_saved_template_roundtrips_108_cells_with_statement_levels(tmp_path):
    # Chép tay 12 × 9 ô đếm từ ảnh Toán 2025. Ca này kiểm sau bước đọc ảnh.
    rows = [
        ("Lượng giác", [0, 0, 0, 2, 2, 0, 0, 0, 0]),
        ("Dãy số", [1, 0, 0, 0, 0, 0, 0, 0, 0]),
        ("Mũ và logarit", [2, 0, 0, 0, 0, 0, 0, 0, 0]),
        ("Hình học không gian", [1, 0, 0, 0, 0, 0, 0, 0, 1]),
        ("Lí thuyết đồ thị", [0, 0, 0, 0, 0, 0, 0, 0, 1]),
        ("Xác suất cổ điển", [0, 0, 0, 1, 0, 0, 0, 0, 1]),
        ("Xác suất", [0, 0, 0, 0, 1, 2, 0, 0, 0]),
        ("Hàm số", [2, 0, 0, 0, 0, 0, 0, 0, 1]),
        ("Vectơ trong không gian", [0, 1, 0, 0, 0, 0, 0, 0, 0]),
        ("Nguyên hàm và tích phân", [2, 0, 0, 1, 3, 0, 0, 0, 1]),
        ("Mẫu số liệu ghép nhóm", [0, 1, 0, 0, 0, 0, 0, 0, 0]),
        ("Hình học Oxyz", [2, 0, 0, 0, 3, 1, 0, 0, 1]),
    ]
    preview = _matrix_from_sections(
        {
            "rows": [{"topic": topic, "counts": counts} for topic, counts in rows],
            "totals": [10, 2, 0, 4, 9, 3, 0, 0, 6],
            "partPoints": [3, 4, 3],
        },
        "",
    )["matrix"]
    preview[0].update(chapter="Toán 11", requirements=["Xác định đúng cơ số."])
    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        saved = client.post(
            "/api/matrix-templates",
            json={
                "name": "Đề Toán 2025",
                "grade": "12",
                "subject": "Toán",
                "rows": preview,
            },
        )
        assert saved.status_code == 201, saved.text
        template = client.get("/api/matrix-templates/" + saved.json()["id"]).json()
        bad = {
            "topic": "Xác suất",
            "type": "truefalse",
            "targets": [2, 0, 0],
            "subLevels": [[0, 1, 1, 2], 1],
        }
        invalid = client.patch("/api/matrix-templates/" + saved.json()["id"], json={"rows": [bad]})
        assert invalid.status_code == 422
        assert client.get("/api/matrix-templates/" + saved.json()["id"]).json() == template
    assert template["total_questions"] == 22
    assert template["total_points"] == 10
    assert template["rows"][0]["chapter"] == "Toán 11"
    assert template["rows"][0]["requirements"] == ["Xác định đúng cơ số."]
    before, after = matrix_slots(preview), matrix_slots(template["rows"])
    assert before == after
    tf = [s for s in after if s.type == "truefalse"]
    assert len(tf) == 4
    assert all(s.scoringMode == "cv7991_graduated" and len(s.subLevels) == 4 for s in tf)


def _pdf_line(*cells: tuple[int, str], width: int = 160) -> str:
    buf = [" "] * width
    for at, text in cells:
        buf[at : at + len(text)] = list(text)
    return "".join(buf)


def test_be09_decimal_points_040_and_960_preserved_with_float_noise_and_3level_points():
    """Giữ đúng 0,40 và 9,60 (kể cả nhiễu IEEE-754) và hỗ trợ pointsByLevel 3 mức."""
    raw = {
        "matrix": [
            {
                "topic": "Chủ đề A (0,40 điểm)",
                "type": "mcq",
                "targets": [1, 0, 0],
                "points": 0.1 + 0.3,  # 0.40000000000000002 trong IEEE-754
            },
            {
                "topic": "Chủ đề B (9,60 điểm phân theo mức)",
                "type": "essay",
                "targets": [0, 1, 1],
                "pointsByLevel": [None, 4.0, 10.0 - 4.4],  # 5.60 -> tổng 9,60
            },
        ],
        "notes": "Ma trận điểm thập phân 0,40 và 9,60.",
    }
    preview = checked_matrix(raw)
    assert preview["count"] == 3
    assert preview["matrix"][0]["points"] == 0.4
    assert preview["matrix"][1]["pointsByLevel"] == [None, 4.0, 5.6, None]

    slots = matrix_slots(preview["matrix"])
    assert len(slots) == 3
    assert [points_p100(s) for s in slots] == [40, 400, 560]
    assert sum(points_p100(s) for s in slots) == 1000


def test_be09_exact_040_plus_960_two_and_three_question_budgets():
    """Tổng 0,40 + 9,60 = 10,00 điểm giữ nguyên không làm tròn về 0,25/0,50."""
    # Trường hợp 1: 1 câu 0,40 + 1 câu 9,60 = 10,00 điểm
    two_row = checked_matrix(
        {
            "matrix": [
                {"topic": "Nhận diện nhanh", "type": "mcq", "targets": [1, 0, 0], "points": 0.40},
                {"topic": "Bài tập lớn", "type": "essay", "targets": [0, 0, 1], "points": 9.60},
            ],
            "notes": "",
        }
    )
    slots_2 = matrix_slots(two_row["matrix"])
    assert len(slots_2) == 2
    assert [points_p100(s) for s in slots_2] == [40, 960]
    assert slots_2[0].points == 0.4
    assert slots_2[1].points == 9.6
    assert sum(points_p100(s) for s in slots_2) == 1000

    # Trường hợp 2: 1 câu 0,40 + 2 câu (4,00 + 5,60 = 9,60) dùng pointsByLevel 3 mức
    three_q = checked_matrix(
        {
            "matrix": [
                {"topic": "Mở đầu", "type": "mcq", "targets": [1, 0, 0], "points": 0.1 + 0.3},
                {
                    "topic": "Chuyên đề chính",
                    "type": "essay",
                    "targets": [0, 1, 1],
                    "pointsByLevel": [None, 4.0, 5.6],
                },
            ],
            "notes": "",
        }
    )
    slots_3 = matrix_slots(three_q["matrix"])
    assert len(slots_3) == 3
    assert [points_p100(s) for s in slots_3] == [40, 400, 560]
    assert sum(points_p100(s) for s in slots_3) == 1000


def test_be09_image_sections_34_counts_to_22_questions_and_decimal_part_points():
    """Ảnh ma trận 9 cột: 34 lượt đếm -> 22 câu, tổng 10,00 điểm và điểm thập phân 0,40/câu."""
    # 12 MCQ (4,80đ -> 0,40đ/câu) + 16 ý ĐS = 4 câu (4,00đ) + 6 TLN (1,20đ -> 0,20đ/câu)
    # Tổng lượt đếm = 12 + 16 + 6 = 34; tổng số câu = 12 + 4 + 6 = 22; tổng điểm = 10,00
    counts = [
        [6, 2, 0, 2, 2, 0, 0, 1, 1],
        [4, 0, 0, 1, 3, 2, 0, 1, 1],
        [0, 0, 0, 1, 4, 1, 0, 0, 2],
    ]
    totals = [10, 2, 0, 4, 9, 3, 0, 2, 4]
    assert sum(totals) == 34

    async def read_fixture(purpose: str, body: dict):
        assert purpose == "matrix_import"
        sys_prompt = body["messages"][0]["content"]
        assert "0,40" in sys_prompt and "pointsByLevel" in sys_prompt
        return {
            "content": json.dumps(
                {
                    "matrix": [],
                    "notes": "Ma trận chuẩn sở GD.",
                    "sections": {
                        "rows": [
                            {"topic": t, "counts": c}
                            for t, c in zip(["Hàm số", "Hình học", "Xác suất"], counts, strict=True)
                        ],
                        "totals": totals,
                        "partPoints": [4.8, 4.0, 1.2],
                    },
                }
            )
        }

    buf = io.BytesIO()
    Image.new("RGB", (24, 12), "white").save(buf, format="PNG")
    result = asyncio.run(
        read_matrix(
            {"name": "ma-tran-tinh.png", "data": _data_url(buf.getvalue()), "consent": True},
            read_fixture,
        )
    )
    assert result["count"] == 22
    assert result["sentToAI"] is True
    assert result["manualEditSuggested"] is True
    assert "34 lượt đếm thành 22 câu" in result["notes"]

    slots = matrix_slots(result["matrix"])
    assert len(slots) == 22
    assert sum(points_p100(s) for s in slots) == 1000
    mcq_slots = [s for s in slots if s.type == "mcq"]
    tf_slots = [s for s in slots if s.type == "truefalse"]
    short_slots = [s for s in slots if s.type == "short"]
    assert len(mcq_slots) == 12 and all(s.points == 0.4 for s in mcq_slots)
    assert len(tf_slots) == 4 and all(points_p100(s) == 100 for s in tf_slots)
    assert len(short_slots) == 6 and all(s.points == 0.2 for s in short_slots)


def test_be09_pdf_matrix_preserves_question_types_and_mixed_decimal_points(monkeypatch):
    """PDF nhiều phần giữ đúng dạng câu và ô điểm hỗn hợp 0,40 + 0,50 trên cùng một dòng."""
    layout_lines = [
        _pdf_line(
            (30, "Nội dung/Đơn vị kiến thức"),
            (74, "Nhận biết"),
            (92, "Thông hiểu"),
            (110, "Vận dụng"),
            (128, "Vận dụng cao"),
        ),
        _pdf_line((74, "TN"), (92, "TN"), (110, "TN"), (128, "TN")),
        _pdf_line((30, "Phần I. Trắc nghiệm nhiều lựa chọn")),
        # Dòng hỗn hợp: NB 1 câu 0,40đ (thập phân) + TH 2 câu tổng 1,00đ (0,50đ/câu)
        _pdf_line((30, "Chủ đề 1: Hàm số"), (76, "1 câu"), (94, "2 câu")),
        _pdf_line((73, "(0,40 điểm)"), (91, "(1,00 điểm)")),
        _pdf_line((30, "Phần II. Trắc nghiệm Đúng - Sai")),
        _pdf_line((30, "Chủ đề 2: Mệnh đề"), (94, "2 câu")),
        _pdf_line((91, "(2,00 điểm)")),
        _pdf_line((30, "Phần III. Trả lời ngắn")),
        _pdf_line((30, "Chủ đề 3: Tọa độ Oxyz"), (112, "2 câu")),
        _pdf_line((109, "(1,60 điểm)")),
        _pdf_line((30, "Phần IV. Tự luận")),
        _pdf_line((30, "Chủ đề 4: Tối ưu □"), (129, "2 câu")),
        _pdf_line((126, "(5,00 điểm)")),
        _pdf_line(
            (30, "Tổng"),
            (76, "1 Câu"),
            (94, "4 Câu"),
            (112, "2 Câu"),
            (129, "2 Câu"),
            (145, "9 Câu"),
        ),
    ]
    layout_text = "\n".join(layout_lines)

    monkeypatch.setattr(
        "mach_backend.pdf_matrix.pdf_pages", lambda _: [{"text": "Thời gian: 90 phút"}]
    )
    monkeypatch.setattr(
        "mach_backend.pdf_matrix.PdfReader",
        lambda *_a, **_kw: SimpleNamespace(
            pages=[SimpleNamespace(extract_text=lambda **_kw: layout_text)]
        ),
    )

    result = read_pdf_matrix(b"pdf-fixture")
    assert result is not None
    assert result["count"] == 9
    assert result["manualEditSuggested"] is True  # do ký tự '□' kích cảnh báo font toán OCR
    assert [row["type"] for row in result["matrix"]] == ["mcq", "truefalse", "short", "essay"]
    # Kiểm tra ô điểm hỗn hợp 0,40 + 0,50 trong cùng 1 dòng không bị trả None hay làm tròn
    assert result["matrix"][0]["pointsByLevel"] == [0.4, 0.5, None, None]
    assert result["matrix"][2]["pointsByLevel"] == [None, None, 0.8, None]

    slots = matrix_slots(result["matrix"])
    assert len(slots) == 9
    assert sum(points_p100(s) for s in slots) == 1000
    assert [points_p100(s) for s in slots if s.type == "mcq"] == [40, 50, 50]
    assert [points_p100(s) for s in slots if s.type == "short"] == [80, 80]


def test_be09_end_to_end_open_edit_approve_and_generate_preserves_040_and_960(tmp_path: Path):
    """Bằng chứng luồng mở ma trận -> chỉnh tay -> lưu mẫu -> duyệt -> sinh giữ 0,40 & 9,60."""
    captured_slots: list[dict] = []

    async def capture_model(purpose: str, body: dict):
        if purpose == "matrix_import":
            return {
                "content": json.dumps(
                    {
                        "matrix": [
                            {
                                "topic": "Nhận diện công thức",
                                "type": "mcq",
                                "targets": [1, 0, 0],
                                "points": 0.4,
                            },
                            {
                                "topic": "Bài toán tổng hợp",
                                "type": "essay",
                                "targets": [0, 1, 1],
                                "pointsByLevel": [None, 4.0, 5.6, None],
                            },
                        ],
                        "notes": "Đọc từ ảnh mẫu có điểm thập phân.",
                    }
                )
            }
        # Ghi nhận slot sinh đề thực tế mà backend gửi xuống agent
        if isinstance(body, dict) and "messages" in body:
            captured_slots.append(body)
        return {"content": "{}"}

    app = create_app(tmp_path, agent_call=capture_model)
    buf = io.BytesIO()
    Image.new("RGB", (20, 10), "white").save(buf, format="PNG")

    with TestClient(app, headers=ORIGIN) as client:
        # 1) Mở / đọc ma trận từ ảnh
        imported = client.post(
            "/api/ai/matrix",
            json={"name": "mau-tinh.png", "data": _data_url(buf.getvalue()), "consent": True},
        )
        assert imported.status_code == 200, imported.text
        imported_data = imported.json()
        assert imported_data["manualEditSuggested"] is True
        assert imported_data["matrix"][0]["points"] == 0.4
        assert imported_data["matrix"][1]["pointsByLevel"] == [None, 4.0, 5.6, None]

        # 2) Giáo viên chỉnh tay tên chủ đề & lưu vào kho mẫu cá nhân (/api/matrix-templates)
        edited_matrix = imported_data["matrix"]
        edited_matrix[0]["topic"] = "Nhận diện công thức (đã sửa tay)"
        tpl_res = client.post(
            "/api/matrix-templates",
            json={
                "name": "Mẫu thập phân 0,40 + 9,60",
                "subject": "Toán",
                "grade": "12",
                "rows": edited_matrix,
            },
        )
        assert tpl_res.status_code == 201, tpl_res.text
        reopened = client.get("/api/matrix-templates/" + tpl_res.json()["id"])
        assert reopened.status_code == 200
        tpl = reopened.json()
        assert tpl["total_points"] == 10.0
        assert tpl["rows"][0]["points"] == 0.4
        assert tpl["rows"][1]["pointsByLevel"] == [None, 4.0, 5.6]

        # 3) Lưu đề với ma trận đã sửa tay và duyệt (/api/exams/{id}/matrix/approve)
        exam_id = str(uuid4())
        exam = {
            "id": exam_id,
            "revision": 1,
            "title": "Đề kiểm thử BE09",
            "subject": "Toán",
            "grade": "12",
            "minutes": 90,
            "matrixConfirmed": True,
            "matrix": tpl["rows"],
            "questions": [],
        }
        client.put(
            "/api/kv",
            headers={"If-Match": "0"},
            json={"key": "state", "value": {"exams": [exam], "prefs": [], "current": exam_id}},
        ).raise_for_status()

        approved = client.post(
            f"/api/exams/{exam_id}/matrix/approve",
            json={
                "baseRevision": 1,
                "sourceName": "Tài liệu ôn tập Toán 12",
                "sourceText": (
                    "Hàm số đồng biến, cực trị, giá trị lớn nhất nhỏ nhất và bài toán tối ưu."
                ),
            },
        )
        assert approved.status_code == 200, approved.text
        plan = approved.json()["plan"]
        slots = plan["slots"]
        assert len(slots) == 3
        assert slots[0]["points"] == 0.4
        assert slots[1]["pointsQ4"] == 16  # 4.00đ
        assert slots[2]["points"] == 5.6  # 5.60đ -> 4.00 + 5.60 = 9.60đ
        total_p100 = sum(
            s["pointsQ4"] * 25 if "pointsQ4" in s else round(s["points"] * 100) for s in slots
        )
        assert total_p100 == 1000

        # 4) Gửi lệnh sinh đề (/api/exams/{id}/proposals/generate) từ plan đã duyệt
        cfg = client.get("/api/config").json()
        gen_res = client.post(
            f"/api/exams/{exam_id}/proposals/generate",
            json={
                **{
                    k: v
                    for k, v in approved.json().items()
                    if k not in {"sourceMode", "sourceNotice"}
                },
                "requestId": str(uuid4()),
                "consent": True,
                "requireEvidence": True,
            },
            headers={"X-PoC-Config": cfg["fingerprint"]},
        )
        assert gen_res.status_code == 202, gen_res.text
        job_id = gen_res.json()["jobId"]
        client.post(f"/api/exams/{exam_id}/proposals/{job_id}/cancel", json={})
