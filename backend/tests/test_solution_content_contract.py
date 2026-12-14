"""Two distinct answer sections are required for newly generated questions."""

import pytest

from mach_backend.ai_contract import AIError
from mach_backend.ai_questions import (
    GeneratedQuestion,
    solution_content_key,
    validate_solution_content,
)
from mach_backend.matrix_agent import DraftQuestion
from mach_backend.matrix_provider import QuestionDraft
from mach_backend.mixed_questions import MixedDraftQuestion
from mach_backend.solution_generation import SolutionResult


@pytest.mark.parametrize(
    "model", [GeneratedQuestion, DraftQuestion, QuestionDraft, MixedDraftQuestion, SolutionResult]
)
def test_both_sections_are_required_in_provider_schema(model):
    schema = model.model_json_schema()
    assert {"explanation", "solutionSteps"} <= set(schema["required"])
    assert schema["properties"]["solutionSteps"]["minItems"] == 2


@pytest.mark.parametrize(
    "explanation,steps",
    [
        ("", ["Dữ kiện", "Kết luận"]),
        ("Tóm tắt", []),
        ("Tóm tắt", ["Chỉ một bước"]),
        ("Thay x=2. Kết quả là 3.", ["**Bước 1:** Thay $x=2$.", "**Bước 2:** Kết quả là $3$."]),
        ("Thay x=2. Kết quả là 3.", ["1. Thay $x=2$.", "2. Kết quả là $3$."]),
        ("Tóm tắt", ["Bước 1: $x=2$", r"Bước 2: \(x=2\)"]),
        ("Thay x=2. Kết quả là 3.", ["Bước 1: Thay $x=2$.", "Bước 2: Kết quả là $3$."]),
    ],
)
def test_missing_or_copied_sections_are_rejected(explanation, steps):
    with pytest.raises(AIError) as error:
        validate_solution_content(explanation, steps)
    assert error.value.code == "invalid_result"


def test_math_work_can_share_conclusion_without_copying_summary():
    validate_solution_content(
        "Nghiệm của phương trình là $x=2$.",
        ["Chuyển vế:\n\n$$2x=5-1=4.$$", "Chia hai vế cho $2$, suy ra $x=2$."],
    )


def test_content_key_preserves_decimal_at_start_of_math_line():
    assert solution_content_key("2.5 là kết quả.") != solution_content_key("5 là kết quả.")


def test_reordered_summary_sentences_do_not_count_as_detailed_work():
    with pytest.raises(AIError):
        validate_solution_content(
            "Chuyển vế được 2x=4. Chia hai vế được x=2.",
            ["Chia hai vế được x=2.", "Chuyển vế được 2x=4."],
        )


def test_shared_prompt_requests_worked_reasoning_instead_of_more_summary():
    from mach_backend.ai_questions import SOLUTION_GUIDANCE

    assert "không phải tóm tắt dài hơn" in SOLUTION_GUIDANCE
    assert "biến đổi trung gian" in SOLUTION_GUIDANCE
    assert "điều kiện áp dụng" in SOLUTION_GUIDANCE
    assert "không thêm bước rỗng" in SOLUTION_GUIDANCE
