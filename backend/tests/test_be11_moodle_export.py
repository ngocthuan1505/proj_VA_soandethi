"""Kiểm thử BE11: xuất Moodle XML (<quiz>) cho giáo viên đủ 4 dạng, MathJax và khóa kênh HS."""

from __future__ import annotations

import xml.etree.ElementTree as ET
from copy import deepcopy
from itertools import product
from pathlib import Path
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from mach_backend.ai_contract import AIError
from mach_backend.local_workspace import create_app
from mach_backend.moodle_export import _cdata, build_moodle_filename, export_exam_moodle_xml

ORIGIN = {"Origin": "http://testserver"}


def _full_four_type_exam() -> dict[str, Any]:
    return {
        "id": str(uuid4()),
        "revision": 4,
        "title": "Kiểm tra giữa kì I — Toán 10 & <XML>",
        "subject": "Toán",
        "grade": "10",
        "minutes": 45,
        "passages": [
            {
                "id": "pass-1",
                "title": "Ngữ liệu đọc hiểu: Hàm số bậc hai",
                "text": "Cho parabol $y = x^2 - 4x + 3$ có đỉnh $I(2; -1)$.",
            }
        ],
        "questions": [
            {
                "id": str(uuid4()),
                "type": "mcq",
                "points": 0.25,
                "topic": "Hàm số bậc hai",
                "level": "Nhận biết",
                "passageId": "pass-1",
                "stem": (
                    "Cho bất đẳng thức $x < 5$ & $y > 0$ và biểu thức "
                    "$$\\frac{a+b}{2} \\ge \\sqrt{ab}$$. "
                    "Tung độ đỉnh là bao nhiêu? (kèm chuỗi CDATA ]]> an toàn)"
                ),
                "options": ["$-1$", "$1$", "$3$", "$-3$"],
                "answer": 0,
                "answerKnown": True,
                "explanation": "Thay $x = 2$ vào $y = x^2 - 4x + 3$ được $y = -1$.",
                "solutionSteps": ["Tính hoành độ đỉnh $x_I = 2$.", "Thay vào tìm $y_I = -1$."],
            },
            {
                "id": str(uuid4()),
                "type": "truefalse",
                "points": 1.0,
                "topic": "Mệnh đề",
                "level": "Thông hiểu",
                "stem": "Xét tính đúng sai của bốn mệnh đề sau về phương trình $x^2 - 1 = 0$:",
                "options": [
                    "Phương trình có hai nghiệm thực phân biệt.",
                    "Tổng hai nghiệm bằng $2$.",
                    "Tích hai nghiệm bằng $-1$.",
                    "Giá trị $x = 3$ là nghiệm của phương trình.",
                ],
                "truthValues": [True, False, True, False],
                "answerKnown": True,
                "explanation": (
                    "Hai nghiệm là $x = 1$ và $x = -1$ nên tổng bằng $0$, tích bằng $-1$."
                ),
            },
            {
                "id": str(uuid4()),
                "type": "short",
                "points": 0.5,
                "topic": "Phương trình",
                "level": "Vận dụng",
                "stem": "Tìm nghiệm dương của $2x - 3 = 0$ (viết dạng thập phân):",
                "answerText": "1,5; 3/2 | 1.5",
                "answerKnown": True,
                "explanation": "Giải $2x = 3 \\Rightarrow x = 1,5$.",
            },
            {
                "id": str(uuid4()),
                "type": "essay",
                "points": 2.5,
                "topic": "Tự luận tối ưu",
                "level": "Vận dụng cao",
                "stem": (
                    "Chứng minh $a^2 + b^2 \\ge 2ab$ với mọi "
                    "$a, b \\in \\mathbb{R}$ và tìm dấu bằng."
                ),
                "explanation": "Biến đổi tương đương $(a - b)^2 \\ge 0$.",
                "rubric": [
                    {"text": "Đưa về hằng đẳng thức $(a - b)^2 \\ge 0$", "points": 1.5},
                    {"text": "Kết luận dấu bằng xảy ra khi $a = b$", "points": 1.0},
                ],
            },
        ],
    }


@pytest.mark.parametrize("truths", list(product((True, False), repeat=4)))
def test_graduated_truefalse_grades_every_response(truths):
    exam = _full_four_type_exam()
    question = exam["questions"][1]
    question.update(scoringMode="cv7991_graduated", truthValues=list(truths), points=2)
    exam["questions"] = [question]
    xml = ET.fromstring(export_exam_moodle_xml(exam, teacher=True, audience="teacher"))
    exported = xml.findall("question")[1]
    assert exported.attrib["type"] == "multichoice"
    assert exported.findtext("defaultgrade") == "2"
    assert exported.findtext("shuffleanswers") == "false"
    assert (exported.findtext("questiontext/text") or "").count("<li>") == 4
    scores = {}
    for answer in exported.findall("answer"):
        label = ET.fromstring(answer.findtext("text")).text
        scores[label] = int(answer.attrib["fraction"])
    assert len(scores) == 16
    for response in product((True, False), repeat=4):
        label = " · ".join("Đúng" if value else "Sai" for value in response)
        matches = sum(a == b for a, b in zip(response, truths, strict=True))
        assert scores[label] == (0, 10, 25, 50, 100)[matches]


def test_be11_moodle_xml_valid_structure_all_four_types_grades_and_mathjax():
    exam = _full_four_type_exam()
    xml_text = export_exam_moodle_xml(exam, teacher=True, audience="teacher")

    assert xml_text.startswith('<?xml version="1.0" encoding="UTF-8"?>')
    root = ET.fromstring(xml_text)
    assert root.tag == "quiz"

    questions = root.findall("question")
    # 1 category + 4 questions
    assert len(questions) == 5
    assert [q.attrib["type"] for q in questions] == [
        "category",
        "multichoice",
        "matching",
        "shortanswer",
        "essay",
    ]

    # Category thoát XML hợp lệ
    cat_text = questions[0].findtext("category/text") or ""
    assert "Toán" in cat_text and "<XML>" in cat_text

    # 1) MCQ -> multichoice
    mcq = questions[1]
    assert mcq.findtext("defaultgrade") == "0.25"
    assert mcq.findtext("single") == "true"
    mcq_qtext = mcq.findtext("questiontext/text") or ""
    assert "<blockquote>" in mcq_qtext and "Ngữ liệu đọc hiểu" in mcq_qtext
    assert r"\(x &lt; 5\)" in mcq_qtext
    assert r"$$\frac{a+b}{2} \ge \sqrt{ab}$$" in mcq_qtext
    assert "]]&gt;" in mcq_qtext  # thoát HTML an toàn trong nội dung CDATA
    # Xác nhận bộ tách CDATA xử lý nguyên chuỗi ']]>' không làm vỡ XML
    cdata_doc = ET.fromstring(f"<text>{_cdata('a]]>b')}</text>")
    assert cdata_doc.text == "a]]>b"
    answers = mcq.findall("answer")
    assert len(answers) == 4
    assert [a.attrib["fraction"] for a in answers] == ["100", "0", "0", "0"]
    assert r"\(-1\)" in (answers[0].findtext("text") or "")
    mcq_fb = mcq.findtext("generalfeedback/text") or ""
    assert r"\(y = -1\)" in mcq_fb and "Các bước giải" in mcq_fb
    tags = [t.text for t in mcq.findall("tags/tag/text")]
    assert "Hàm số bậc hai" in tags and "Nhận biết" in tags

    # Moodle nhập tổng điểm của câu matching từ defaultgrade.
    tf = questions[2]
    assert tf.findtext("defaultgrade") == "1"
    assert tf.findtext("shuffleanswers") == "false"
    items = tf.findall("subquestion")
    assert [item.findtext("answer/text") for item in items] == ["Đúng", "Sai", "Đúng", "Sai"]
    for item, letter in zip(items, "abcd", strict=True):
        assert f"<strong>{letter})</strong>" in (item.findtext("text") or "")

    # 3) Short -> shortanswer (tách biến thể ; | và không trùng lặp 1.5)
    short_q = questions[3]
    assert short_q.findtext("defaultgrade") == "0.5"
    assert short_q.findtext("usecase") == "0"
    short_answers = [a.findtext("text") for a in short_q.findall("answer")]
    assert short_answers == ["1,5", "1.5", "3/2"]
    assert all(a.attrib["fraction"] == "100" for a in short_q.findall("answer"))

    # 4) Essay -> essay kèm <graderinfo> barem + công thức MathJax
    essay = questions[4]
    assert essay.findtext("defaultgrade") == "2.5"
    assert essay.findtext("responseformat") == "editor"
    grader = essay.findtext("graderinfo/text") or ""
    assert "Hướng dẫn chấm và barem điểm" in grader
    assert r"\((a - b)^2 \ge 0\)" in grader
    assert "1,5 điểm" in grader and "1 điểm" in grader
    assert r"\(a = b\)" in grader


@pytest.mark.parametrize("truth", [True, False])
def test_matching_keeps_both_choices_when_all_statements_have_same_key(truth):
    exam = _full_four_type_exam()
    question = exam["questions"][1]
    question.update(points=0.4, truthValues=[truth] * 4)
    exam["questions"] = [question]
    root = ET.fromstring(export_exam_moodle_xml(exam, teacher=True))
    exported = root.find("question[@type='matching']")
    assert exported is not None and exported.findtext("defaultgrade") == "0.4"
    items = exported.findall("subquestion")
    assert len([item for item in items if item.findtext("text")]) == 4
    assert [item.findtext("answer/text") for item in items[:4]] == ["Đúng" if truth else "Sai"] * 4
    assert items[-1].findtext("text") == ""
    assert items[-1].findtext("answer/text") == ("Sai" if truth else "Đúng")


@pytest.mark.parametrize(
    ("key", "pattern"), [("(1;2)", "(1;2)"), ("|x|", "|x|"), (0, "0"), ("2*x", r"2\*x")]
)
def test_short_answer_keeps_the_entire_mathematical_key(key, pattern):
    exam = _full_four_type_exam()
    question = exam["questions"][2]
    question.pop("answerText")
    question["answer"] = key
    exam["questions"] = [question]
    root = ET.fromstring(export_exam_moodle_xml(exam, teacher=True))
    assert [node.text for node in root.findall(".//answer/text")] == [pattern]


def test_be11_blocks_student_channel_and_missing_answer_key():
    exam = _full_four_type_exam()

    with pytest.raises(AIError) as exc1:
        export_exam_moodle_xml(exam, teacher=False)
    assert exc1.value.code == "teacher_only"
    assert exc1.value.http_status == 403

    with pytest.raises(AIError) as exc2:
        export_exam_moodle_xml(exam, teacher=True, audience="student")
    assert exc2.value.code == "teacher_only"
    assert exc2.value.http_status == 403

    unconfirmed = deepcopy(exam)
    unconfirmed["questions"][0]["answerKnown"] = False
    with pytest.raises(AIError) as exc3:
        export_exam_moodle_xml(unconfirmed, teacher=True)
    assert exc3.value.code == "missing_answer_key"
    assert exc3.value.http_status == 422


def test_be11_http_endpoint_teacher_xml_json_store_lookup_and_student_403(tmp_path: Path):
    exam = _full_four_type_exam()
    assert build_moodle_filename(exam, class_label="10A1").endswith("_10A1_v4_GV.xml")

    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        # 1) Khóa cứng kênh học sinh: cả teacher=False lẫn audience="student" đều trả 403
        r_student_flag = client.post(
            "/api/export/moodle",
            json={"exam": exam, "teacher": False, "format": "xml"},
        )
        assert r_student_flag.status_code == 403
        assert r_student_flag.json()["code"] == "teacher_only"
        assert "<quiz>" not in r_student_flag.text

        r_student_aud = client.post(
            "/api/export/moodle",
            json={"exam": exam, "teacher": True, "audience": "student", "format": "json"},
        )
        assert r_student_aud.status_code == 403
        assert r_student_aud.json()["code"] == "teacher_only"

        # 2) Xuất XML trực tiếp cho giáo viên
        r_xml = client.post(
            "/api/export/moodle",
            json={"exam": exam, "teacher": True, "classLabel": "10A1"},
        )
        assert r_xml.status_code == 200, r_xml.text
        assert "application/xml" in r_xml.headers["content-type"]
        assert "_10A1_v4_GV.xml" in r_xml.headers["content-disposition"]
        root = ET.fromstring(r_xml.text)
        assert root.tag == "quiz" and len(root.findall("question")) == 5

        # 3) Lưu đề vào store rồi xuất JSON theo examId
        client.put(
            "/api/kv",
            json={
                "key": "state",
                "value": {"exams": [exam], "prefs": [], "current": exam["id"]},
            },
        ).raise_for_status()
        r_json = client.post(
            "/api/export/moodle",
            json={"examId": exam["id"], "teacher": True, "format": "json"},
        )
        assert r_json.status_code == 200, r_json.text
        payload = r_json.json()
        assert payload["questionCount"] == 4
        assert payload["filename"].endswith("_GV.xml")
        assert ET.fromstring(payload["xml"]).tag == "quiz"
