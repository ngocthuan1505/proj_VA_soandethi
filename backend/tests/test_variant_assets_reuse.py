import copy
import io
import zipfile

import pytest
from docx import Document

from mach_backend import exam_shuffle, word_export
from mach_backend.ai_contract import AIError


def test_word_pack_renders_once_and_keeps_math_and_teacher_content(monkeypatch, tmp_path):
    exam = {
        "id": "assets-fixture",
        "title": "Đề kiểm tra dùng chung hình công thức",
        "subject": "Toán",
        "questions": [
            {
                "id": "q1",
                "type": "mcq",
                "stem": "Tính $x^2$.",
                "options": ["1", "2", "3", "4"],
                "answer": 0,
                "answerKnown": True,
                "explanation": "Lời giải riêng giáo viên: $x^2$.",
                "points": 1,
            }
        ],
    }
    before = copy.deepcopy(exam)
    calls = []

    def render(formulas, figures, chrome):
        calls.append((formulas, figures))
        assert not figures
        return {
            "math": {
                f: '<math xmlns="http://www.w3.org/1998/Math/MathML"><msup><mi>x</mi><mn>2</mn></msup></math>'
                for f in formulas
            },
            "figures": [],
        }

    def unexpected(*args, **kwargs):
        raise AssertionError("Không được mở trình dựng riêng cho từng tệp Word")

    monkeypatch.setattr(exam_shuffle, "render_assets", render)
    monkeypatch.setattr(word_export, "render_assets", unexpected)
    result = exam_shuffle.export_custom_variant_pack(
        {
            "exam": exam,
            "config": {"codes": ["101", "102"]},
            "format": "docx",
            "includeTeacherCopies": True,
            "allowDraft": True,
        },
        tmp_path,
        "http://testserver",
    )
    assert len(calls) == 1
    assert exam == before
    with zipfile.ZipFile(tmp_path / result["filename"]) as archive:
        for code in ("101", "102"):
            student = Document(io.BytesIO(archive.read(f"HOC_SINH/Ma_{code}.docx")))
            teacher = Document(io.BytesIO(archive.read(f"GIAO_VIEN/Ma_{code}_GV.docx")))
            assert student.element.xpath(".//m:oMath")
            assert teacher.element.xpath(".//m:oMath")
            assert "Lời giải riêng giáo viên" not in " ".join(p.text for p in student.paragraphs)
            assert "Lời giải riêng giáo viên" in " ".join(p.text for p in teacher.paragraphs)


@pytest.mark.parametrize("code", ["export_limit", "export_render_failed"])
def test_shared_asset_limit_keeps_per_document_validation(monkeypatch, tmp_path, code):
    exam = {
        "id": "limit-fixture",
        "title": "Đề mẫu",
        "questions": [
            {
                "id": "q1",
                "type": "mcq",
                "stem": "Tính 1 + 1.",
                "options": ["2", "3", "4", "5"],
                "answer": 0,
                "answerKnown": True,
                "explanation": "Một cộng một bằng hai.",
                "points": 1,
            }
        ],
    }
    calls = []

    def shared(*args, **kwargs):
        raise AIError(code, "Lỗi dựng mô phỏng.")

    def individual(formulas, figures, chrome):
        calls.append((formulas, figures))
        return {"math": {}, "figures": []}

    monkeypatch.setattr(exam_shuffle, "render_assets", shared)
    monkeypatch.setattr(word_export, "render_assets", individual)
    payload = {"exam": exam, "config": {"codes": ["101", "102"]}, "format": "docx"}
    if code != "export_limit":
        with pytest.raises(AIError) as error:
            exam_shuffle.export_custom_variant_pack(payload, tmp_path, "http://testserver")
        assert error.value.code == code
        assert calls == []
        return
    result = exam_shuffle.export_custom_variant_pack(payload, tmp_path, "http://testserver")
    assert len(calls) == 2
    with zipfile.ZipFile(tmp_path / result["filename"]) as archive:
        for variant in ("101", "102"):
            doc = Document(io.BytesIO(archive.read(f"HOC_SINH/Ma_{variant}.docx")))
            assert any("Tính 1 + 1" in p.text for p in doc.paragraphs)
