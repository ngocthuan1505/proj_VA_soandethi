"""Kiểm thử vòng lặp QA Vòng 3: Studio đọc nội dung đề khi chưa chọn nguồn ngoài."""

from __future__ import annotations

from copy import deepcopy
from pathlib import Path
from typing import Any
from uuid import uuid4

from fastapi.testclient import TestClient

from mach_backend.exam_spec_export import redact_exam_for_student
from mach_backend.latex_export import export_exam_latex
from mach_backend.local_documents import exam_html
from mach_backend.local_workspace import create_app

ORIGIN = {"Origin": "http://testserver"}


def _seed_exam_without_docs(
    client: TestClient,
    *,
    questions: list[dict[str, Any]] | None = None,
) -> tuple[str, dict[str, Any]]:
    exam_id = str(uuid4())
    current_rev = client.get("/api/kv?key=state").json().get("revision", 0)
    default_questions = [
        {
            "id": str(uuid4()),
            "v": 1,
            "type": "mcq",
            "level": 0,
            "points": 0.25,
            "stem": "Cho hàm số $f(x) = x^3 - 3x^2 + 2$. Điểm cực đại của hàm số đạt tại $x = 0$.",
            "options": [
                "Đạo hàm $f'(x) = 3x^2 - 6x$ đổi dấu từ dương sang âm qua $x = 0$.",
                "Hàm số đồng biến trên toàn bộ khoảng $(0; 2)$.",
                "Giá trị cực tiểu của hàm số bằng $2$ tại $x = 2$.",
                "Đồ thị hàm số không có điểm uốn trên tập xác định.",
            ],
            "answer": 0,
            "answerKnown": True,
            "explanation": (
                "BÍ_MẬT_GIẢI_V3: Tính $f'(x) = 3x^2 - 6x = 0$ tại $x = 0$ hoặc $x = 2$."
            ),
        },
        {
            "id": str(uuid4()),
            "v": 1,
            "type": "short",
            "level": 1,
            "points": 0.5,
            "stem": (
                "Tìm giá trị nhỏ nhất của hàm số $y = x + \\frac{4}{x}$ "
                "trên khoảng $(0; +\\infty)$."
            ),
            "options": [],
            "answerText": "4",
            "answerKnown": True,
            "explanation": (
                "Áp dụng bất đẳng thức AM-GM cho hai số dương thu được giá trị nhỏ nhất bằng 4."
            ),
        },
    ]
    exam = {
        "id": exam_id,
        "revision": 3,
        "title": "Đề ôn tập Hàm số Toán 12",
        "subject": "Toán",
        "grade": "12",
        "minutes": 45,
        "docs": [],
        "questions": default_questions if questions is None else questions,
    }
    client.put(
        "/api/kv",
        headers={"If-Match": str(current_rev)},
        json={"key": "state", "value": {"exams": [exam], "prefs": [], "current": exam_id}},
    ).raise_for_status()
    return exam_id, exam


def test_studio_uses_exam_questions_when_no_external_source_selected(tmp_path: Path) -> None:
    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        exam_id, exam = _seed_exam_without_docs(client)

        # (a) Đề có câu hỏi, không có docs, selectedSources=[] & useAi=False -> 201
        res_quiz = client.post(
            f"/api/exams/{exam_id}/studio",
            json={"kind": "draft_quiz", "selectedSources": [], "useAi": False, "count": 2},
        )
        assert res_quiz.status_code == 201, res_quiz.text
        quiz = res_quiz.json()
        assert quiz["kind"] == "draft_quiz"
        assert quiz["sources"] == [
            {
                "sourceId": "exam-questions",
                "name": "Đề ôn tập Hàm số Toán 12",
                "version": 3,
            }
        ]
        assert len(quiz["questions"]) == 2
        assert all(
            len(q["options"]) == 4
            and 0 <= q["answer"] < 4
            and q["sourceId"] == "exam-questions"
            and q["sourceVersion"] == 3
            and q["page"] == 1
            for q in quiz["questions"]
        )

        res_guide = client.post(
            f"/api/exams/{exam_id}/studio",
            json={"kind": "study_guide", "selectedSources": [], "useAi": False},
        )
        assert res_guide.status_code == 201, res_guide.text
        guide = res_guide.json()
        assert guide["kind"] == "study_guide"
        assert "Đề ôn tập Hàm số Toán 12 (v3)" in guide["content"]
        assert guide["sources"] == quiz["sources"]

        res_cards = client.post(
            f"/api/exams/{exam_id}/studio",
            json={"kind": "flashcards", "selectedSources": None, "useAi": False, "count": 2},
        )
        assert res_cards.status_code == 201, res_cards.text
        cards = res_cards.json()
        assert len(cards["items"]) == 2
        assert all(item["sourceId"] == "exam-questions" for item in cards["items"])

        # Khóa tuyệt đối kênh học sinh và 0 rò đáp án / studioArtifacts khi xuất HS
        denied_student = client.post(
            f"/api/exams/{exam_id}/studio",
            json={
                "kind": "draft_quiz",
                "selectedSources": [],
                "teacher": False,
                "audience": "student",
            },
        )
        assert denied_student.status_code == 403
        assert denied_student.json()["code"] == "teacher_only"

        exam_with_studio = deepcopy(exam)
        exam_with_studio["studioArtifacts"] = [quiz, guide]
        exam_with_studio["draftQuiz"] = quiz
        student_redacted = str(redact_exam_for_student(exam_with_studio))
        student_html = exam_html(exam_with_studio, False, "http://testserver")
        student_tex = export_exam_latex(exam_with_studio, teacher=False)
        for blob in (student_redacted, student_html, student_tex):
            assert "BÍ_MẬT_GIẢI_V3" not in blob
            assert "studioArtifacts" not in blob


def test_studio_keeps_422_and_403_guards_for_empty_selected_source_and_ai_consent(
    tmp_path: Path,
) -> None:
    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        exam_id, _ = _seed_exam_without_docs(client)

        # (b) Caller truyền selectedSources rỗng chữ -> KHÔNG fallback, trả 422 missing_source
        bad_source = client.post(
            f"/api/exams/{exam_id}/studio",
            json={
                "kind": "draft_quiz",
                "selectedSources": [{"id": "src-rong", "content": "   "}],
                "useAi": False,
            },
        )
        assert bad_source.status_code == 422
        assert bad_source.json()["code"] == "missing_source"

        # (c) useAi=True thiếu consent -> trả 403 source_consent_required
        no_consent_ai = client.post(
            f"/api/exams/{exam_id}/studio",
            json={"kind": "study_guide", "selectedSources": [], "useAi": True},
        )
        assert no_consent_ai.status_code == 403
        assert no_consent_ai.json()["code"] == "source_consent_required"

        # PR #55: cho phép tạo học liệu cục bộ tại máy khi useAi=False (kể cả chưa cấp consent AI)
        local_only = client.post(
            f"/api/exams/{exam_id}/studio",
            json={
                "kind": "study_guide",
                "selectedSources": [],
                "useAi": False,
                "sourceSendConsent": False,
            },
        )
        assert local_only.status_code == 201

        # Và vẫn chặn 403 khi bật useAi=True kèm sourceSendConsent=False
        denied_ai_consent = client.post(
            f"/api/exams/{exam_id}/studio",
            json={
                "kind": "study_guide",
                "selectedSources": [],
                "useAi": True,
                "sourceSendConsent": False,
            },
        )
        assert denied_ai_consent.status_code == 403
        assert denied_ai_consent.json()["code"] == "source_consent_required"


def test_studio_returns_422_when_both_sources_and_exam_questions_lack_content(
    tmp_path: Path,
) -> None:
    with TestClient(create_app(tmp_path), headers=ORIGIN) as client:
        empty_id, _ = _seed_exam_without_docs(client, questions=[])
        res_empty = client.post(
            f"/api/exams/{empty_id}/studio",
            json={"kind": "study_guide", "selectedSources": [], "useAi": False},
        )
        assert res_empty.status_code == 422
        assert res_empty.json()["code"] == "missing_source"

        short_id, _ = _seed_exam_without_docs(
            client,
            questions=[{"id": str(uuid4()), "type": "short", "stem": "1 + 1 =", "options": []}],
        )
        res_short = client.post(
            f"/api/exams/{short_id}/studio",
            json={"kind": "study_guide", "selectedSources": [], "useAi": False},
        )
        assert res_short.status_code == 422
        assert res_short.json()["code"] == "missing_source"
