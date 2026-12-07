"""Dạng truyền gọn cho đề hỗn hợp; Python vẫn kiểm đáp án và barem theo từng ô."""

from typing import Annotated, Any, cast

from pydantic import Field, field_validator

from mach_backend.ai_contract import AIError, BlockText, ContractModel, normalize_question_type
from mach_backend.ai_questions import (
    MAX_MATRIX_QUESTIONS,
    Answer,
    QuestionType,
    RubricStep,
    is_unsure_answer,
    validate_answer,
)

TRUEFALSE_ANSWER_GUIDE = (
    "truefalse dùng đúng bốn ký tự 1/0 theo thứ tự nhận định (1010 là đúng,sai,đúng,sai); "
)
ANSWER_GUIDE = (
    "Đề hỗn hợp: làm đúng type của từng slot, không đổi loại câu. "
    "answer là CHUỖI: mcq dùng '0'/'1'/'2'/'3'; "
    + TRUEFALSE_ANSWER_GUIDE
    + "short ghi đáp án ngắn; essay dùng ''. "
    "Đáp án short phải theo yêu cầu trong stem: nếu đề yêu cầu điền số hoặc đã ghi đơn vị "
    "ở ô trả lời thì chỉ ghi số, giữ đơn vị và phép tính trong lời giải; nếu đề yêu cầu "
    "đơn vị trong đáp án thì ghi đủ đơn vị. Không tự bỏ đơn vị khi đề chưa xác định. "
    "mcq và truefalse có bốn options khác nhau; short/essay có options=[]. "
    "Với truefalse, stem yêu cầu xét đúng/sai; mỗi option là một mệnh đề đầy đủ "
    "có thể đánh giá độc lập, không viết bốn phương án để chọn một. "
    "Mỗi câu có rubric gồm text và điểm từng bước. Dùng pointsQ4 (đơn vị 0,25 điểm) "
    "nếu slot có pointsQ4, hoặc points (điểm thập phân) nếu slot có points. "
    "Tổng barem phải đúng điểm của slot. "
    "Tự luận có lời giải hoàn chỉnh và barem từng bước; không thay bằng 'chọn đúng'."
)


class MixedDraftQuestion(ContractModel):
    stem: BlockText
    options: Annotated[tuple[BlockText, ...], Field(max_length=4)]
    answer: Annotated[str, Field(max_length=1000)]
    explanation: BlockText
    solutionSteps: Annotated[tuple[BlockText, ...], Field(max_length=12)] | None = Field(
        default=None, exclude_if=lambda v: v is None
    )
    rubric: Annotated[tuple[RubricStep, ...], Field(min_length=1, max_length=40)]
    evidenceIds: Annotated[tuple[int, ...], Field(max_length=12)]

    @field_validator("solutionSteps", mode="before")
    @classmethod
    def _coerce_solution_steps(cls, value: Any) -> Any:
        if value is None:
            return None
        if isinstance(value, (list, tuple)):
            cleaned = tuple(str(s).strip() for s in value if isinstance(s, str) and str(s).strip())
            return cleaned or None
        return value


class MixedDraftBatch(ContractModel):
    questions: Annotated[
        tuple[MixedDraftQuestion, ...], Field(min_length=1, max_length=MAX_MATRIX_QUESTIONS * 2)
    ]


_VALID_MIXED_TYPES: frozenset[str] = frozenset({"mcq", "truefalse", "short", "essay"})


def decode_answer(kind, value, *, uncertain=False) -> Answer:
    if not isinstance(value, str):
        raise AIError("invalid_answer", "Đáp án trong lượt truyền hỗn hợp cần là chuỗi.")
    q_type = normalize_question_type(kind, default="") if isinstance(kind, str) else ""
    if q_type == "choice":
        q_type = "mcq"
    if q_type not in _VALID_MIXED_TYPES:
        raise AIError("invalid_answer", "Dạng câu hỏi trong lượt truyền hỗn hợp không hợp lệ.")
    if uncertain and (not value.strip() or is_unsure_answer(value)):
        return None
    answer: Answer
    if q_type == "mcq":
        if value not in {"0", "1", "2", "3"}:
            raise AIError("invalid_answer", "Đáp án trắc nghiệm cần chỉ số 0..3.")
        answer = int(value)
    elif q_type == "truefalse":
        if len(value) != 4 or any(c not in "01" for c in value):
            raise AIError("invalid_answer", "Đáp án đúng-sai cần đủ bốn ký tự 1/0.")
        answer = (value[0] == "1", value[1] == "1", value[2] == "1", value[3] == "1")
    elif q_type == "essay":
        if value != "":
            raise AIError("invalid_answer", "Câu tự luận cần answer rỗng và có lời giải/barem.")
        answer = None
    else:
        answer = value
    validate_answer(cast(QuestionType, q_type), answer)
    return answer
