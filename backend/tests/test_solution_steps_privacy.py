"""Tài liệu rich text của lời giải từng bước không đi vào bản học sinh."""

import json
from copy import deepcopy
from uuid import uuid4

import pytest

from mach_backend.latex_export import _sanitize_exam_for_student as latex_student
from mach_backend.local_documents import _sanitize_exam_for_student as html_student
from mach_backend.share_snapshot import snapshot
from mach_backend.word_export import _sanitize_exam_for_student as word_student


@pytest.mark.parametrize(
    "sanitize", [latex_student, html_student, word_student, lambda exam: snapshot(exam, False)]
)
def test_student_copy_excludes_solution_steps_document(sanitize):
    secret = "PRIVATE_SOLUTION_DOCUMENT"
    exam = {
        "id": str(uuid4()),
        "revision": 1,
        "title": "Đề thử",
        "subject": "Toán",
        "grade": "10",
        "minutes": 45,
        "questions": [
            {
                "id": str(uuid4()),
                "v": 1,
                "type": "mcq",
                "stem": "Tính 1+1.",
                "points": 1,
                "options": ["1", "2", "3", "4"],
                "answer": 1,
                "solutionSteps": ["Một cộng một bằng hai."],
                "solutionStepsDoc": {
                    "type": "doc",
                    "content": [
                        {"type": "paragraph", "content": [{"type": "text", "text": secret}]}
                    ],
                },
            }
        ],
    }
    original = deepcopy(exam)
    student = sanitize(exam)
    assert secret not in json.dumps(student)
    assert "solutionStepsDoc" not in student["questions"][0]
    assert exam == original
