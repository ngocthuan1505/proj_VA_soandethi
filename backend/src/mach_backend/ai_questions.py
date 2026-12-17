"""Kiểu dữ liệu và kiểm tra câu hỏi sinh mới hoặc giải lại."""

import math
import re
import threading
import unicodedata
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from fractions import Fraction
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import Field, field_validator, model_serializer, model_validator

from mach_backend.ai_contract import (
    AIError,
    AIJob,
    BlockText,
    ContractModel,
    Evidence,
    JobIdentity,
    Revision,
    normalize_question_type,
    option_text_key,
    read_result,
    validate_ai_text,
    validate_evidence,
)

MAX_MATRIX_QUESTIONS = 60
SOLUTION_GUIDANCE = (
    " Trả hai mức lời giải khác nhau: explanation chỉ nêu phương pháp, công thức quyết định "
    "và kết quả, 1–2 câu mỗi ý; không chép toàn bộ phép tính từ solutionSteps. "
    "Nếu có a/b/c/d, mỗi ý thành đoạn riêng; tách kết luận khỏi công thức bằng dòng trống. "
    "Trong chuỗi công thức toán dùng \u21d2 (LaTeX \\Rightarrow) thay cụm suy ra; "
    "Áp dụng cách trình bày công thức/ký hiệu cho Toán, Vật lí, Hóa học, Sinh học, "
    "Tin học và Khoa học tự nhiên khi phù hợp nội dung. Văn, Sử, Địa và môn xã hội/"
    "ngôn ngữ giữ câu văn đầy đủ, chỉ chia đoạn; không thay lập luận bằng mũi tên. "
    "solutionSteps là bản hướng dẫn đầy đủ để học sinh tự làm lại, không phải tóm tắt dài hơn. "
    "Bài nhiều phép biến đổi thường cần 5–10 bước; bài đơn giản dùng ít bước hơn, "
    "ít nhất 2, tối đa 12; không thêm bước rỗng để đủ số lượng. "
    "Mỗi bước có tiêu đề ngắn rồi giải thích bằng các câu hoàn chỉnh và phép tính cụ thể. "
    "Nêu rõ vì sao chọn phương pháp, điều kiện áp dụng định lý/công thức, "
    "thay từng dữ kiện vào công thức trước khi tính; viết các biến đổi trung gian "
    "và lý do chuyển từ dòng trước sang dòng sau, không bỏ qua phép biến đổi quyết định. "
    "Khi có nhiều ý, giải đủ từng ý; với trắc nghiệm, tìm kết quả rồi đối chiếu phương án, "
    "phân tích phương án sai khi cần để phân biệt; không chỉ viết Chọn A/B/C/D. "
    "Kiểm tra điều kiện nghiệm, dấu, đơn vị hoặc thay ngược khi phù hợp và nêu kết quả kiểm tra. "
    "Bài đọc hiểu/ngôn ngữ phải chỉ ra câu hoặc chi tiết làm căn cứ, giải thích liên hệ "
    "giữa căn cứ và kết luận; không bịa trích dẫn. Mức độ giải thích phù hợp lớp học. "
    "Mỗi bước nêu việc làm, công thức/kiến thức áp dụng, lý do và kết quả trung gian cụ thể. "
    "Bắt đầu bằng xác định dữ kiện, điều kiện hoặc phương pháp; tiếp theo trình bày phép "
    "biến đổi/lập luận không nhảy bước; cuối cùng đối chiếu điều kiện và kết luận. "
    "Với đúng/sai, giải rõ từng ý a–d; môn xã hội/ngôn ngữ dẫn căn cứ rồi phân tích. "
    "Không sao chép explanation hoặc chỉ tách câu của bản tóm tắt thành các bước; "
    "không thêm bước chung chung hoặc tự nhận là đã kiểm chứng. Dùng LaTeX $...$ "
    "cho công thức, không viết mã ^ hay dấu * ngoài vùng toán. "
    "Công thức chính đặt thành dòng riêng trong $$...$$; chuỗi biến đổi dùng "
    r"$$\begin{aligned}...\end{aligned}$$, căn dấu bằng và xuống dòng bằng \\. "
    "Tách đoạn lập luận bằng dòng trống, không dồn cả lời giải vào một đoạn. "
    "Mỗi phần tử solutionSteps là một bước độc lập, không nhét cả danh sách bước vào một chuỗi."
)


def solution_content_key(text: str) -> str:
    text = unicodedata.normalize("NFC", str(text)).casefold()
    for marker in ("$", r"\(", r"\)", r"\[", r"\]", "**", "#"):
        text = text.replace(marker, "")
    text = re.sub(
        r"(?m)^\s*(?:[-*]\s*)?(?:(?:bước|step)\s*\d+\s*[:.)-]?|\d+[.)](?=\s))\s*", "", text
    )
    return re.sub(r"\s+", "", text).strip()


def validate_solution_content(explanation: str, steps: Sequence[str] | None) -> None:
    if not str(explanation).strip() or not steps or not 2 <= len(steps) <= 12:
        raise AIError("invalid_result", "Cần giải thích đáp án và ít nhất hai bước giải chi tiết.")
    keys = [solution_content_key(step) for step in steps]
    if any(not key for key in keys) or len(set(keys)) != len(keys):
        raise AIError("invalid_result", "Các bước lời giải phải có nội dung riêng, không lặp lại.")
    summary = solution_content_key(explanation)
    if summary == solution_content_key("\n".join(steps)) or all(key in summary for key in keys):
        raise AIError(
            "invalid_result",
            "Giải thích đáp án đang trùng lời giải chi tiết. Cần tóm tắt căn cứ chọn đáp án "
            "ở explanation và triển khai phép biến đổi/lập luận cụ thể trong solutionSteps.",
        )


QuestionType = Literal["mcq", "essay", "short", "truefalse"]
CurriculumMode = Literal["gdpt2018", "custom_source"]
Choice = Annotated[int, Field(ge=0, le=3)]
ShortAnswer = Annotated[str, Field(min_length=1, max_length=1000)]
type Answer = Choice | ShortAnswer | tuple[bool, bool, bool, bool] | None
type SavedAnswer = int | tuple[int, ...] | str | tuple[bool, ...] | None
PointsQ4 = Annotated[int, Field(ge=1, le=40)]
EvidenceList = Annotated[tuple[Evidence, ...], Field(max_length=12)]


@dataclass(frozen=True)
class CurriculumRule:
    """Quy tắc nội dung có phạm vi và nguồn chương trình để truy vết."""

    rule_id: str
    subject: str
    grades: tuple[int, ...]
    curriculum_version: str
    reference_document: str
    reference_locator: str
    reference_url: str
    terms: tuple[tuple[str, re.Pattern[str]], ...]


_GDPT2018_MATH12_REFERENCE = (
    "Thông tư 32/2018/TT-BGDĐT, Phụ lục Chương trình môn Toán; "
    "đối chiếu văn bản hợp nhất của Bộ GDĐT gồm các sửa đổi TT20/2021 và TT13/2022."
)
_GDPT2018_MATH12_REFERENCE_URL = (
    "https://moet.gov.vn/content/vanban/Lists/VBPQ/Attachments/1453/"
    "vbhn-ttu-322018-202021-132022-ttbgddt.pdf"
)

_GDPT2018_CURRICULUM_RULES: tuple[CurriculumRule, ...] = (
    CurriculumRule(
        rule_id="gdpt2018.toan.lop12.so_phuc",
        subject="Toán",
        grades=(12,),
        curriculum_version="GDPT2018",
        reference_document=_GDPT2018_MATH12_REFERENCE,
        reference_locator="Chương trình môn Toán – Mục V. Nội dung giáo dục – Lớp 12",
        reference_url=_GDPT2018_MATH12_REFERENCE_URL,
        terms=(
            (
                "phương trình bậc hai trên tập số phức",
                re.compile(
                    r"\b(?:phương\s+trình\s+bậc\s+hai\s+(?:với\s+hệ\s+số\s+thực\s+)?trên\s+tập"
                    r"(?:\s+hợp)?\s+số\s+phức|"
                    r"phuong\s+trinh\s+bac\s+hai\s+tren\s+tap"
                    r"(?:\s+hop)?\s+so\s+phuc)\b",
                    re.IGNORECASE,
                ),
            ),
            (
                "môđun số phức",
                re.compile(
                    r"\b(?:mô[\s-]*đun|modun|module)\s+(?:của\s+)?số\s+phức\b|"
                    r"\b(?:mo[\s-]*dun|modun)\s+(?:cua\s+)?so\s+phuc\b",
                    re.IGNORECASE,
                ),
            ),
            (
                "số phức liên hợp",
                re.compile(r"\b(?:số\s+phức\s+liên\s+hợp|so\s+phuc\s+lien\s+hop)\b", re.IGNORECASE),
            ),
            (
                "số phức",
                re.compile(r"\b(?:số\s+phức(?!\s+tạp)|so\s+phuc(?!\s+tap))\b", re.IGNORECASE),
            ),
            (
                "số ảo",
                re.compile(
                    r"\b(?:số\s+ảo|đơn\s+vị\s+ảo|phần\s+ảo|so\s+ao|don\s+vi\s+ao)\b",
                    re.IGNORECASE,
                ),
            ),
        ),
    ),
)


_REDUCTION_TERM_IDS: dict[str, str] = {
    "phương trình bậc hai trên tập số phức": "gdpt2018-math-complex-quadratic",
    "môđun số phức": "gdpt2018-math-complex-modulus",
    "số phức liên hợp": "gdpt2018-math-complex-conjugate",
    "số phức": "gdpt2018-math-complex-number",
    "số ảo": "gdpt2018-math-imaginary-number",
}

CURRICULUM_REDUCTION_RULES: tuple[dict[str, Any], ...] = tuple(
    {
        "id": _REDUCTION_TERM_IDS.get(label, f"{rule.rule_id}.{idx}"),
        "subject": rule.subject,
        "grades": rule.grades,
        "programVersion": "GDPT-2018",
        "referenceDoc": "Thông tư 32/2018/TT-BGDĐT Chương trình GDPT môn Toán",
        "label": label,
        "pattern": pattern,
    }
    for rule in _GDPT2018_CURRICULUM_RULES
    for idx, (label, pattern) in enumerate(rule.terms, start=1)
)

_OUTDATED_GDPT2018_MATH_RULES: tuple[tuple[str, re.Pattern[str]], ...] = tuple(
    (str(rule["label"]), rule["pattern"]) for rule in CURRICULUM_REDUCTION_RULES
)


def gdpt2018_curriculum_rules() -> tuple[dict[str, Any], ...]:
    """Trả metadata quy tắc để UI/log/test có thể truy vết môn, lớp, phiên bản và văn bản."""
    return tuple(
        {
            "ruleId": rule.rule_id,
            "subject": rule.subject,
            "grades": rule.grades,
            "curriculumVersion": rule.curriculum_version,
            "referenceDocument": rule.reference_document,
            "referenceLocator": rule.reference_locator,
            "referenceUrl": rule.reference_url,
        }
        for rule in _GDPT2018_CURRICULUM_RULES
    )


def _grade_number(value: Any) -> int | None:
    match = re.search(r"(?<!\d)(1[0-2]|[1-9])(?!\d)", str(value or ""))
    return int(match.group(1)) if match else None


def _curriculum_version_key(value: Any) -> str:
    token = str(value or "GDPT2018").strip().casefold().replace("_", "").replace("-", "")
    return "GDPT2018" if token == "gdpt2018" else token.upper()


_CHECK_SOLVER_META_LOCK = threading.Lock()
_CHECK_SOLVER_META: dict[UUID, dict[str, Any]] = {}


def normalize_curriculum_mode(value: Any, *, strict: bool = False) -> CurriculumMode:
    """Chuẩn hóa chế độ chương trình: 'gdpt2018' (mặc định) hoặc 'custom_source'."""
    if value is None or (isinstance(value, str) and not value.strip()):
        return "gdpt2018"
    if isinstance(value, str):
        token = value.strip().casefold()
        if token == "gdpt2018":
            return "gdpt2018"
        if token == "custom_source":
            return "custom_source"
    if strict:
        raise AIError(
            "invalid_curriculum_mode",
            "Chế độ chương trình chỉ nhận 'gdpt2018' hoặc 'custom_source'.",
        )
    return "gdpt2018"


def _is_math_subject(subject: str) -> bool:
    norm = unicodedata.normalize("NFD", str(subject or "").strip().casefold().replace("đ", "d"))
    ascii_subj = "".join(ch for ch in norm if not unicodedata.combining(ch))
    return not ascii_subj or "toan" in ascii_subj or "math" in ascii_subj


def find_gdpt2018_outdated_terms(
    text: str,
    *,
    subject: str = "",
    grade: Any = None,
    curriculum_version: Any = "GDPT2018",
) -> list[str]:
    """Phát hiện nội dung thuộc quy tắc có đủ môn, lớp và phiên bản chương trình."""
    cleaned = unicodedata.normalize("NFC", str(text or ""))
    if not cleaned.strip() or not str(subject or "").strip() or not _is_math_subject(subject):
        return []
    grade_num = _grade_number(grade)
    version = _curriculum_version_key(curriculum_version)
    if grade_num is None:
        return []
    found: list[str] = []
    for rule in _GDPT2018_CURRICULUM_RULES:
        if (
            rule.subject != "Toán"
            or grade_num not in rule.grades
            or version != rule.curriculum_version
        ):
            continue
        for label, pattern in rule.terms:
            if pattern.search(cleaned):
                if label == "số phức" and any("số phức" in item for item in found):
                    continue
                found.append(label)
    return found


def validate_gdpt2018_text(
    text: str,
    *,
    subject: str = "",
    grade: Any = None,
    curriculum_mode: Any = "gdpt2018",
    curriculum_version: Any = "GDPT2018",
    context_label: str = "",
) -> None:
    """Chặn kiến thức cũ đã bỏ khỏi GDPT 2018 khi không bật chế độ nguồn ngoài SGK."""
    if normalize_curriculum_mode(curriculum_mode) == "custom_source":
        return
    terms = find_gdpt2018_outdated_terms(
        text, subject=subject, grade=grade, curriculum_version=curriculum_version
    )
    if not terms:
        return
    prefix = f"{context_label}: " if context_label else ""
    joined = ", ".join(terms)
    raise AIError(
        "outdated_curriculum",
        f"{prefix}phát hiện nội dung cũ đã bỏ khỏi chương trình GDPT 2018 ({joined}). "
        "Vui lòng thay nội dung thuộc GDPT 2018 hoặc bật chế độ 'Dùng tài liệu ngoài thay SGK' "
        "(custom_source).",
    )


def gdpt2018_prompt_guard(
    curriculum_mode: Any = "gdpt2018",
    *,
    subject: str = "",
    grade: Any = None,
    curriculum_version: Any = "GDPT2018",
) -> str:
    """Tạo chỉ dẫn theo môn/lớp/phiên bản; không suy đoán giảm tải khi thiếu phạm vi."""
    mode = normalize_curriculum_mode(curriculum_mode)
    if mode == "custom_source":
        return (
            " CHẾ ĐỘ TÀI LIỆU NGOÀI SGK (custom_source): Giáo viên dùng giáo trình/tài liệu ngoài "
            "(như Cambridge, IB hoặc tài liệu chuyên đề riêng) thay cho SGK GDPT 2018. "
            "Bám sát phạm vi và tài liệu giáo viên đã cung cấp; "
            "không áp quy tắc giảm tải GDPT 2018 lên nội dung của tài liệu riêng."
        )
    grade_num = _grade_number(grade)
    version = _curriculum_version_key(curriculum_version)
    is_explicit_math = bool(str(subject or "").strip()) and _is_math_subject(subject)
    if is_explicit_math and grade_num == 12 and version == "GDPT2018":
        return (
            " BỘ LỌC CHƯƠNG TRÌNH GDPT 2018: Môn Toán, lớp 12, phiên bản GDPT2018. "
            "Không đưa số phức, số ảo, môđun số phức hoặc phương trình bậc hai trên tập số phức "
            "vào câu hỏi/lời giải theo chương trình này. Quy tắc được truy vết tới "
            "Thông tư 32/2018/TT-BGDĐT, Phụ lục Chương trình môn Toán, Mục V – Lớp 12; "
            "không suy rộng sang lớp hoặc môn khác."
        )
    if is_explicit_math and grade_num is None:
        return (
            " Chưa xác định được lớp học. Không tự áp dụng hoặc khẳng định nội dung giảm tải "
            "theo lớp; chỉ dùng quy tắc khi đã xác định môn, lớp, phiên bản và văn bản đối chiếu."
        )
    return (
        " BỘ LỌC CHƯƠNG TRÌNH: Chỉ dùng kiến thức đúng môn, lớp và phiên bản chương trình đã chọn. "
        "Không tự suy đoán nội dung giảm tải/ngoài chương trình nếu chưa có văn bản đối chiếu "
        "tương ứng."
    )


def strict_teacher_prompt_guard(strict_teacher_only: bool) -> str:
    """Tạo chỉ dẫn khóa nguồn giáo viên khi strictTeacherOnly=true."""
    if not strict_teacher_only:
        return ""
    return (
        " CHẾ ĐỘ KHÓA NGUỒN GIÁO VIÊN (strictTeacherOnly=true): CHỈ được sinh câu hỏi, đáp án và "
        "lời giải bám trực tiếp tài liệu nguồn giáo viên đã chọn kèm trích dẫn hợp lệ; "
        "TUYỆT ĐỐI KHÔNG bịa kiến thức hoặc trích dẫn ngoài nguồn."
    )


def format_batch_matrix_labels(
    slots: Sequence[Any],
    level_names: Sequence[str] = ("Nhận biết", "Thông hiểu", "Vận dụng", "Vận dụng cao"),
) -> tuple[str, str]:
    """Rút gọn nhãn chủ đề ma trận và mức nhận thức cho sự kiện tiến độ SSE."""
    topics: list[str] = []
    levels: list[int] = []
    for slot in slots:
        raw_topic = (
            slot.get("topic") if isinstance(slot, dict) else getattr(slot, "topic", "")
        ) or ""
        topic = str(raw_topic).strip()
        if topic and topic not in topics:
            topics.append(topic)
        raw_level = slot.get("level") if isinstance(slot, dict) else getattr(slot, "level", None)
        if type(raw_level) is int and 0 <= raw_level < len(level_names) and raw_level not in levels:
            levels.append(raw_level)
    if not topics:
        topic_label = "Chủ đề ma trận"
    elif len(topics) <= 3:
        topic_label = ", ".join(topics)
    else:
        topic_label = f"{', '.join(topics[:3])} (+{len(topics) - 3})"
    level_label = (
        " / ".join(level_names[idx] for idx in sorted(levels)) if levels else level_names[0]
    )
    return topic_label, level_label


def register_check_solver_meta(
    job_id: UUID,
    *,
    provider: str = "",
    model: str = "",
    option_verdicts: Sequence[str] = (),
    generator_family: str = "",
    generator_model: str = "",
    same_family_fallback: bool | None = None,
) -> None:
    """Lưu tạm metadata kênh giải độc lập theo jobId để validate_check gắn vào CheckReport."""
    with _CHECK_SOLVER_META_LOCK:
        if len(_CHECK_SOLVER_META) >= 256:
            _CHECK_SOLVER_META.pop(next(iter(_CHECK_SOLVER_META)))
        _CHECK_SOLVER_META[job_id] = {
            "provider": str(provider or "").strip(),
            "model": str(model or "").strip(),
            "optionVerdicts": tuple(option_verdicts),
            "generatorFamily": str(generator_family or "").strip(),
            "generatorModel": str(generator_model or "").strip(),
            "sameFamilyFallback": same_family_fallback,
        }


def _pop_check_solver_meta(job_id: UUID) -> dict[str, Any]:
    with _CHECK_SOLVER_META_LOCK:
        return _CHECK_SOLVER_META.pop(job_id, {})


def points_p100(item: Any) -> int:
    """Quy đổi điểm của slot/câu/barem về đơn vị nguyên 0,01 điểm."""
    q4 = getattr(item, "pointsQ4", None)
    pts = getattr(item, "points", None)
    if q4 is not None and pts is not None:
        if q4 * 25 != round(pts * 100):
            raise ValueError("pointsQ4 và points không khớp.")
        return q4 * 25
    if q4 is not None:
        return q4 * 25
    if pts is not None:
        p100 = round(float(pts) * 100)
        if not 5 <= p100 <= 1000 or abs(float(pts) * 100 - p100) > 1e-6:
            raise ValueError("Điểm phải từ 0,05 đến 10,00 điểm (tối đa 2 chữ số thập phân).")
        return p100
    raise ValueError("Cần chỉ định pointsQ4 hoặc points.")


class ExamSlot(ContractModel):
    type: QuestionType
    topic: Annotated[str, Field(min_length=1, max_length=200)]
    chapter: Annotated[str, Field(max_length=1000)] | None = None
    requirement: BlockText | None = None
    cellId: Annotated[str, Field(min_length=1, max_length=128)] | None = None
    slotId: Annotated[str, Field(min_length=1, max_length=300)] | None = None
    ordinal: Annotated[int, Field(ge=0, lt=MAX_MATRIX_QUESTIONS * 2)] | None = None
    level: Annotated[int, Field(ge=0, le=3)]
    pointsQ4: PointsQ4 | None = None
    points: Annotated[float, Field(gt=0, le=10)] | None = None
    choiceGroup: Annotated[str, Field(min_length=1, max_length=80)] | None = None
    subLevels: tuple[int, int, int, int] | None = None
    scoringMode: Literal["cv7991_graduated", "uniform"] | None = None

    @field_validator("subLevels", mode="before")
    @classmethod
    def _coerce_sub_levels(cls, value: Any) -> Any:
        if isinstance(value, list):
            return tuple(value)
        return value

    @field_validator("subLevels")
    @classmethod
    def _validate_sub_levels_range(
        cls, value: tuple[int, int, int, int] | None
    ) -> tuple[int, int, int, int] | None:
        if value is not None and any(not 0 <= item <= 4 for item in value):
            raise ValueError("Mỗi phần tử trong subLevels phải từ 0 đến 4.")
        return value

    @model_validator(mode="after")
    def validate_points_pair(self):
        points_p100(self)
        return self

    @model_serializer(mode="wrap")
    def _omit_unset_points(self, handler):
        data = handler(self)
        for key in (
            "pointsQ4",
            "points",
            "choiceGroup",
            "subLevels",
            "scoringMode",
            "chapter",
            "requirement",
            "cellId",
            "slotId",
            "ordinal",
        ):
            if key in data and data[key] is None:
                data.pop(key)
        return data


class GenerationPlan(ContractModel):
    subject: Annotated[str, Field(min_length=1, max_length=100)]
    grade: Annotated[str, Field(min_length=1, max_length=80)]
    instructions: Annotated[str, Field(max_length=4000)] = ""
    slots: Annotated[
        tuple[ExamSlot, ...], Field(strict=False, min_length=1, max_length=MAX_MATRIX_QUESTIONS * 2)
    ]


class MatrixRepairTarget(ContractModel):
    ordinal: Annotated[int, Field(ge=0, lt=MAX_MATRIX_QUESTIONS * 2)]
    questionId: Annotated[UUID, Field(strict=False)]
    questionVersion: Revision


class GenerateJob(AIJob, GenerationPlan):
    repairTarget: MatrixRepairTarget | None = Field(default=None, exclude_if=lambda v: v is None)
    curriculumMode: CurriculumMode = Field(default="gdpt2018", exclude_if=lambda v: v == "gdpt2018")
    strictTeacherOnly: bool = Field(default=False, exclude_if=lambda v: not v)

    @property
    def generation_slots(self) -> tuple[ExamSlot, ...]:
        if self.repairTarget is None:
            return self.slots
        ordinal = self.repairTarget.ordinal
        if ordinal >= len(self.slots):
            raise AIError("invalid_plan", "Ô cần sửa nằm ngoài ma trận đã duyệt.")
        return (self.slots[ordinal],)


class RubricStep(ContractModel):
    text: BlockText
    pointsQ4: PointsQ4 | None = None
    points: Annotated[float, Field(gt=0, le=10)] | None = None
    criterion: Annotated[str, Field(max_length=200)] | None = None
    required: bool | None = None
    teacherAdjusted: bool | None = None

    @model_validator(mode="after")
    def validate_step_points(self):
        points_p100(self)
        return self

    @model_serializer(mode="wrap")
    def _omit_unset_points(self, handler):
        data = handler(self)
        for key in ("pointsQ4", "points", "criterion", "required", "teacherAdjusted"):
            if key in data and data[key] is None:
                data.pop(key)
        return data


IndependentVerdict = Literal["matched", "mismatch", "inconclusive"]
IndependentChoice = Annotated[int, Field(ge=0, le=5)]
type IndependentAnswer = IndependentChoice | ShortAnswer | tuple[bool, bool, bool, bool] | None

_SHORT_DECIMAL_RE = re.compile(r"^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$")
_SHORT_LATEX_FRAC_RE = re.compile(
    r"^\s*([+-]?)\s*\\[dt]?frac\s*\{\s*([^{}]+?)\s*\}\s*\{\s*([^{}]+?)\s*\}\s*$"
)
_UNSURE_TOKENS = frozenset(
    {
        "unsure",
        "unknown",
        "inconclusive",
        "uncertain",
        "n/a",
        "không chắc",
        "khong chac",
        "chưa rõ",
        "chua ro",
        "không rõ",
        "khong ro",
        "chưa đủ căn cứ",
        "chua du can cu",
    }
)


def infer_model_family(provider: str = "", model: str = "") -> str:
    """Suy ra họ model thực tế từ tên model trước, sau đó mới rơi về provider."""
    m = str(model or "").strip().casefold()
    p = str(provider or "").strip().casefold()
    if p in {"local_arithmetic", "local_verifier", "fixture"}:
        return p
    if any(tok in m for tok in ("gemini", "hydrogen", "gemma")):
        return "gemini"
    if "deepseek" in m:
        return "deepseek"
    if "qwen" in m:
        return "qwen"
    if "claude" in m:
        return "claude"
    if m.startswith(("gpt-", "o1", "o3", "o4", "chatgpt")):
        return "openai"
    if "llama" in m:
        return "llama"
    if "mistral" in m or "mixtral" in m:
        return "mistral"
    if p.startswith(("agy", "gemini")):
        return "gemini"
    if p.startswith("deepseek"):
        return "deepseek"
    if p.startswith("ollama"):
        return "ollama"
    if p.startswith("openai"):
        return "openai"
    if p.startswith(("anthropic", "claude")):
        return "claude"
    return p or "unknown"


def _normalize_short_token(text: str) -> str:
    cleaned = unicodedata.normalize("NFC", text).strip()
    cleaned = cleaned.replace("\u2212", "-").replace("\u2013", "-").replace("\u2014", "-")
    return cleaned


def _parse_short_fraction(text: str) -> Fraction | None:
    normalized = _normalize_short_token(text)
    if not normalized or len(normalized) > 64:
        return None
    for open_d, close_d in (("$$", "$$"), ("$", "$"), (r"\(", r"\)"), (r"\[", r"\]")):
        if normalized.startswith(open_d) and normalized.endswith(close_d):
            normalized = normalized[len(open_d) : -len(close_d)].strip()
            break
    normalized = normalized.replace(r"\,", "").replace(r"\ ", " ").replace("{,}", ".").strip()
    unit = 1
    if normalized.endswith("%"):
        normalized = normalized[:-1].removesuffix("\\").rstrip()
        unit = 100
    latex_frac = _SHORT_LATEX_FRAC_RE.fullmatch(normalized)
    if latex_frac is not None:
        sign, num_s, den_s = latex_frac.groups()
        normalized = f"{num_s.strip()}/{den_s.strip()}"
        if sign == "-":
            unit = -unit
    compact = re.sub(r"\s*/\s*", "/", normalized)
    compact = re.sub(r"^([+-])\s+", r"\1", compact)
    compact = re.sub(r"/\s*([+-])\s*", r"/\1", compact)
    compact = compact.replace(",", ".")
    if not compact or any(ch.isspace() for ch in compact) or len(compact) > 64:
        return None
    if "/" in compact:
        parts = compact.split("/")
        if len(parts) != 2:
            return None
        num_str, den_str = parts
        if not _SHORT_DECIMAL_RE.fullmatch(num_str) or not _SHORT_DECIMAL_RE.fullmatch(den_str):
            return None
        try:
            den = Fraction(den_str)
            if den == 0:
                return None
            return Fraction(num_str) / (den * unit)
        except (ValueError, ZeroDivisionError):
            return None
    if not _SHORT_DECIMAL_RE.fullmatch(compact):
        return None
    try:
        return Fraction(compact) / unit
    except ValueError:
        return None


def short_answer_options(key: str) -> list[str]:
    """Giữ nguyên tọa độ, khoảng và giá trị tuyệt đối khi tách các đáp án cho phép."""
    numeric_choices = key.split("|")
    if len(numeric_choices) > 1 and all(
        _parse_short_fraction(s) is not None for s in numeric_choices
    ):
        return numeric_choices
    options: list[str] = []
    start = depth = 0
    in_absolute_value = False
    previous = ""
    closing_bar = re.compile(r"[^|;]+\|\s*(?:$|[;+*/=^\-$])")
    for index, char in enumerate(key):
        if char.isspace():
            continue
        if char in "([{":
            depth += 1
        elif char in ")]}":
            depth = max(0, depth - 1)
        elif depth == 0 and char in ";|":
            if char == "|" and in_absolute_value:
                in_absolute_value = False
            elif char == "|" and (
                not previous or previous in "+-*/=^$" or closing_bar.match(key, index + 1)
            ):
                in_absolute_value = True
            elif not in_absolute_value:
                options.append(key[start:index].strip())
                start = index + 1
                previous = ""
                continue
        previous = char
    options.append(key[start:].strip())
    return options


def short_answers_equivalent(candidate: Any, saved: Any) -> bool:
    """So sánh hai đáp án trả lời ngắn theo tương đương số học (thập phân/phân số/%) hoặc chữ."""
    if isinstance(candidate, (int, float)) and not isinstance(candidate, bool):
        cand_str = str(candidate)
    elif isinstance(candidate, str):
        cand_str = candidate
    else:
        return False
    if isinstance(saved, (int, float)) and not isinstance(saved, bool):
        saved_str = str(saved)
    elif isinstance(saved, str):
        saved_str = saved
    else:
        return False
    c_norm = _normalize_short_token(cand_str)
    if not c_norm:
        return False
    keys = short_answer_options(saved_str)
    c_num = _parse_short_fraction(c_norm)
    c_text = " ".join(c_norm.split()).casefold()
    for key_part in keys:
        k_norm = _normalize_short_token(key_part)
        k_num = _parse_short_fraction(k_norm)
        if c_num is not None and k_num is not None:
            if c_num == k_num:
                return True
        elif c_text == " ".join(k_norm.split()).casefold():
            return True
    return False


def is_unsure_answer(value: Any) -> bool:
    if not isinstance(value, str):
        return False
    norm = " ".join(unicodedata.normalize("NFC", value).strip().casefold().split())
    return norm in _UNSURE_TOKENS


class IndependentCheck(ContractModel):
    provider: Annotated[str, Field(max_length=120)] = ""
    model: Annotated[str, Field(max_length=160)] = ""
    modelFamily: Annotated[str, Field(max_length=80)] | None = Field(
        default=None, exclude_if=lambda v: v is None
    )
    generatorFamily: Annotated[str, Field(max_length=80)] | None = Field(
        default=None, exclude_if=lambda v: v is None
    )
    crossFamily: bool | None = Field(default=None, exclude_if=lambda v: v is None)
    sameFamilyFallback: bool | None = Field(default=None, exclude_if=lambda v: v is None)
    answer: IndependentAnswer = None
    solution: Annotated[str, Field(max_length=12000)] = ""
    optionVerdicts: Annotated[
        tuple[Literal["correct", "incorrect", "unknown"], ...], Field(max_length=8)
    ] = ()
    verdict: IndependentVerdict | None = Field(default=None, exclude_if=lambda v: v is None)
    matched: bool | None = None
    uncertain: bool = False
    reason: Annotated[str, Field(max_length=400)] | None = Field(
        default=None, exclude_if=lambda v: v is None
    )

    @field_validator("answer", mode="before")
    @classmethod
    def _coerce_answer(cls, value: Any) -> Any:
        if isinstance(value, list) and len(value) == 4 and all(type(x) is bool for x in value):
            return tuple(value)
        return value

    @field_validator("optionVerdicts", mode="before")
    @classmethod
    def _coerce_verdicts(cls, value: Any) -> Any:
        if isinstance(value, list):
            return tuple(value)
        return value


def resolve_independent_verdict(ind: Mapping[str, Any] | IndependentCheck) -> IndependentVerdict:
    """Đọc trạng thái 3 mức (`matched` / `mismatch` / `inconclusive`), tương thích đề cũ."""
    if isinstance(ind, IndependentCheck):
        raw_verdict = ind.verdict
        uncertain = ind.uncertain
        matched = ind.matched
    else:
        raw_verdict = ind.get("verdict")
        uncertain = ind.get("uncertain") is True
        matched = ind.get("matched")
    if raw_verdict in {"matched", "mismatch", "inconclusive"}:
        return raw_verdict
    if uncertain:
        return "inconclusive"
    if matched is True:
        return "matched"
    if matched is False:
        return "mismatch"
    return "inconclusive"


def compute_cross_family_flags(
    checker_family: str,
    generator_family: str = "",
    generator_model: str = "",
    *,
    forced_same_family_fallback: bool | None = None,
) -> tuple[str | None, bool | None, bool | None]:
    """Xác định (generatorFamily, crossFamily, sameFamilyFallback) một cách tường minh."""
    raw_gen = str(generator_family or "").strip()
    raw_gen_model = str(generator_model or "").strip()
    norm_gen = infer_model_family(raw_gen, raw_gen_model) if (raw_gen or raw_gen_model) else ""
    norm_checker = str(checker_family or "").strip().casefold() or "unknown"
    if not norm_gen and forced_same_family_fallback is None:
        return None, None, None
    out_gen = norm_gen[:80] if norm_gen else None
    if norm_checker in {"local_verifier", "local_arithmetic"}:
        same_fb = True if forced_same_family_fallback is True else False
        return out_gen, False, same_fb
    if forced_same_family_fallback is True:
        return out_gen, False, True
    if not norm_gen or norm_gen == "unknown" or norm_checker == "unknown":
        return out_gen, False, False
    if norm_checker == norm_gen:
        return out_gen, False, True
    return out_gen, True, False


def evaluate_independent_check(
    *,
    q_type: str,
    saved_ans: Any,
    checked_ans: Any,
    solution: str,
    option_verdicts: Sequence[str] = (),
    uncertain: bool = False,
    provider: str = "",
    model: str = "",
    raw_verdict: Any = None,
    options_count: int = 4,
    reason: str | None = None,
    generator_family: str = "",
    generator_model: str = "",
    same_family_fallback: bool | None = None,
) -> IndependentCheck:
    """Phân loại kết quả giải mù độc lập thành 3 mức rõ ràng: matched / mismatch / inconclusive."""
    norm_type = normalize_question_type(q_type)
    verdicts: tuple[Literal["correct", "incorrect", "unknown"], ...] = tuple(
        v for v in option_verdicts if v in {"correct", "incorrect", "unknown"}
    )
    model_family = infer_model_family(provider, model)
    raw_v = str(raw_verdict or "").strip().casefold()
    explicit_unsure = (
        bool(uncertain)
        or raw_v in {"unsure", "inconclusive", "uncertain", "unknown", "needs_review"}
        or is_unsure_answer(checked_ans)
    )

    out_answer: Any = None if explicit_unsure and is_unsure_answer(checked_ans) else checked_ans
    if isinstance(out_answer, list):
        out_answer = tuple(out_answer)

    verdict: IndependentVerdict
    matched: bool | None
    final_uncertain: bool
    final_reason = str(reason).strip()[:400] if isinstance(reason, str) and reason.strip() else None

    if explicit_unsure:
        verdict = "inconclusive"
        matched = None
        final_uncertain = True
        final_reason = (
            final_reason or "Bộ giải độc lập đánh dấu chưa chắc chắn; cần giáo viên rà lại."
        )
    elif norm_type == "essay":
        verdict = "inconclusive"
        matched = None
        final_uncertain = True
        final_reason = (
            final_reason
            or "Câu tự luận có lời giải đối chiếu nhưng chưa đủ căn cứ kết luận khớp tự động; "
            "cần giáo viên so sánh theo barem."
        )
    elif norm_type == "mcq":
        valid_opt_count = max(2, min(6, int(options_count or 4)))
        verdict_inconsistent = False
        if verdicts:
            if (
                len(verdicts) != valid_opt_count
                or verdicts.count("correct") != 1
                or "unknown" in verdicts
                or (
                    type(out_answer) is int
                    and (not 0 <= out_answer < len(verdicts) or verdicts[out_answer] != "correct")
                )
            ):
                verdict_inconsistent = True
        if verdict_inconsistent or type(out_answer) is not int or type(saved_ans) is not int:
            verdict = "inconclusive"
            matched = None
            final_uncertain = True
            final_reason = final_reason or (
                "Nhận định phương án chưa nhất quán hoặc thiếu đáp án để đối chiếu."
                if verdict_inconsistent
                else "Chưa đủ căn cứ đối chiếu đáp án trắc nghiệm."
            )
        elif out_answer == saved_ans:
            verdict = "matched"
            matched = True
            final_uncertain = False
        else:
            verdict = "mismatch"
            matched = False
            final_uncertain = False
    elif norm_type == "truefalse":
        saved_tuple = (
            tuple(saved_ans)
            if isinstance(saved_ans, (list, tuple))
            and len(saved_ans) == 4
            and all(type(x) is bool for x in saved_ans)
            else None
        )
        checked_tuple = (
            tuple(out_answer)
            if isinstance(out_answer, (list, tuple))
            and len(out_answer) == 4
            and all(type(x) is bool for x in out_answer)
            else None
        )
        verdict_inconsistent = False
        if verdicts:
            if (
                len(verdicts) != 4
                or "unknown" in verdicts
                or (
                    checked_tuple is not None
                    and tuple(v == "correct" for v in verdicts) != checked_tuple
                )
            ):
                verdict_inconsistent = True
        if verdict_inconsistent or saved_tuple is None or checked_tuple is None:
            verdict = "inconclusive"
            matched = None
            final_uncertain = True
            final_reason = final_reason or (
                "Nhận định mệnh đề Đúng/Sai chưa nhất quán với đáp án đối chiếu."
                if verdict_inconsistent
                else "Thiếu đủ 4 mệnh đề Đúng/Sai để đối chiếu."
            )
        elif checked_tuple == saved_tuple:
            verdict = "matched"
            matched = True
            final_uncertain = False
        else:
            verdict = "mismatch"
            matched = False
            final_uncertain = False
    elif norm_type == "short":
        has_saved = (
            isinstance(saved_ans, (str, int, float))
            and not isinstance(saved_ans, bool)
            and bool(str(saved_ans).strip())
        )
        has_checked = (
            isinstance(out_answer, (str, int, float))
            and not isinstance(out_answer, bool)
            and bool(str(out_answer).strip())
        )
        if not has_saved or not has_checked:
            verdict = "inconclusive"
            matched = None
            final_uncertain = True
            final_reason = final_reason or "Thiếu đáp án trả lời ngắn để đối chiếu."
        elif short_answers_equivalent(out_answer, saved_ans):
            verdict = "matched"
            matched = True
            final_uncertain = False
        else:
            verdict = "mismatch"
            matched = False
            final_uncertain = False
    else:
        verdict = "inconclusive"
        matched = None
        final_uncertain = True
        final_reason = final_reason or "Dạng câu hỏi chưa hỗ trợ kết luận khớp tự động."

    gen_family_out, cross_family_out, same_family_fb_out = compute_cross_family_flags(
        model_family,
        generator_family,
        generator_model,
        forced_same_family_fallback=same_family_fallback,
    )
    return IndependentCheck(
        provider=str(provider or "")[:120],
        model=str(model or "")[:160],
        modelFamily=model_family[:80],
        generatorFamily=gen_family_out,
        crossFamily=cross_family_out,
        sameFamilyFallback=same_family_fb_out,
        answer=out_answer,
        solution=str(solution or "")[:12000],
        optionVerdicts=verdicts,
        verdict=verdict,
        matched=matched,
        uncertain=final_uncertain,
        reason=final_reason,
    )


class GeneratedQuestion(ExamSlot):
    stem: BlockText
    options: Annotated[tuple[BlockText, ...], Field(max_length=4)]
    answer: Answer
    explanation: BlockText
    solutionSteps: Annotated[tuple[BlockText, ...], Field(min_length=2, max_length=12)]
    rubric: Annotated[tuple[RubricStep, ...], Field(min_length=1, max_length=40)]
    acceptAlternativeReasoning: bool | None = Field(default=None, exclude_if=lambda v: v is None)
    alternativeReasoningCriteria: Annotated[str, Field(max_length=1000)] | None = Field(
        default=None, exclude_if=lambda v: v is None
    )
    rubricTeacherAdjusted: bool | None = Field(default=None, exclude_if=lambda v: v is None)
    evidence: EvidenceList
    generatorProvider: Annotated[str, Field(max_length=120)] | None = Field(
        default=None, exclude_if=lambda v: v is None
    )
    generatorModel: Annotated[str, Field(max_length=160)] | None = Field(
        default=None, exclude_if=lambda v: v is None
    )
    generatorFamily: Annotated[str, Field(max_length=80)] | None = Field(
        default=None, exclude_if=lambda v: v is None
    )
    independentCheck: IndependentCheck | None = Field(default=None, exclude_if=lambda v: v is None)

    @field_validator("solutionSteps", mode="before")
    @classmethod
    def _coerce_solution_steps(cls, value: Any) -> Any:
        if value is None:
            return None
        if isinstance(value, (list, tuple)):
            cleaned = tuple(str(s).strip() for s in value if isinstance(s, str) and str(s).strip())
            return cleaned or None
        return value


class GenerateProposal(JobIdentity):
    questions: Annotated[
        tuple[GeneratedQuestion, ...], Field(min_length=1, max_length=MAX_MATRIX_QUESTIONS * 2)
    ]


class BlindQuestion(ContractModel):
    questionId: UUID
    questionVersion: Revision
    type: QuestionType
    stem: BlockText
    options: Annotated[tuple[BlockText, ...], Field(max_length=4)]


class CheckJob(AIJob):
    question: BlindQuestion


class CheckProposal(JobIdentity):
    questionId: UUID
    questionVersion: Revision
    answer: Answer
    explanation: BlockText
    uncertain: bool
    evidence: EvidenceList


class CheckReport(CheckProposal):
    comparison: Literal["agrees", "disagrees", "needs_review"]
    method: Literal["local_arithmetic", "model"] = "model"
    independentCheck: IndependentCheck | None = Field(default=None, exclude_if=lambda v: v is None)


def _plan_totals_ok(slots: tuple[ExamSlot, ...]) -> bool:
    common_p100 = 0
    common_count = 0
    track_p100: dict[str, int] = {}
    track_count: dict[str, int] = {}
    for slot in slots:
        grp = (slot.choiceGroup or "").strip().casefold()
        p100 = points_p100(slot)
        if grp:
            track_p100[grp] = track_p100.get(grp, 0) + p100
            track_count[grp] = track_count.get(grp, 0) + 1
        else:
            common_p100 += p100
            common_count += 1
    active_count = common_count + (max(track_count.values()) if track_count else 0)
    if not 1 <= active_count <= MAX_MATRIX_QUESTIONS:
        return False
    if not track_p100:
        return common_p100 == 1000
    return all(common_p100 + pts == 1000 for pts in track_p100.values())


def validate_generation_plan(job: GenerateJob) -> None:
    if (
        not job.subject.strip()
        or not job.grade.strip()
        or any(not slot.topic.strip() for slot in job.slots)
        or not _plan_totals_ok(job.slots)
    ):
        raise AIError("invalid_plan", "Ma trận cần môn, lớp, chủ đề và tổng đúng 10 điểm.")
    if any(slot.ordinal not in (None, i) for i, slot in enumerate(job.slots)):
        raise AIError("invalid_plan", "Ordinal không khớp thứ tự của ma trận đã duyệt.")
    ids = [slot.slotId for slot in job.slots if slot.slotId is not None]
    if len(set(ids)) != len(ids):
        raise AIError("invalid_plan", "Mã slot phải duy nhất trong ma trận đã duyệt.")
    if job.strictTeacherOnly and not job.sources:
        raise AIError(
            "missing_source",
            "Đang bật chế độ chỉ bám tài liệu giáo viên (strictTeacherOnly); "
            "cần chọn tài liệu nguồn của giáo viên trước khi sinh đề.",
        )
    if normalize_curriculum_mode(job.curriculumMode) == "gdpt2018":
        for idx, slot in enumerate(job.slots, 1):
            combined = " ".join(
                part for part in (slot.topic, slot.chapter or "", slot.requirement or "") if part
            )
            validate_gdpt2018_text(
                combined,
                subject=job.subject,
                grade=job.grade,
                curriculum_mode=job.curriculumMode,
                context_label=f"Mục ma trận {idx}",
            )
    if job.repairTarget is not None:
        _ = job.generation_slots


def validate_options(question_type: QuestionType, options: tuple[str, ...]) -> None:
    expected = 4 if question_type in ("mcq", "truefalse") else 0
    if len(options) != expected:
        raise AIError("invalid_options", "Số phương án chưa khớp dạng câu hỏi.")
    for option in options:
        validate_ai_text(option)
    if len({option_text_key(option) for option in options}) != len(options):
        raise AIError("invalid_options", "Các phương án hoặc nhận định bị lặp.")


def validate_answer(
    question_type: QuestionType,
    answer: SavedAnswer,
    option_count: int | None = None,
) -> None:
    max_mcq = 4 if option_count is None else max(4, min(option_count, 8))
    expected_tf = option_count if (option_count is not None and 2 <= option_count <= 6) else 4
    mcq_valid = (type(answer) is int and 0 <= answer < max_mcq) or (
        isinstance(answer, tuple)
        and 1 <= len(answer) <= max_mcq
        and all(type(v) is int and 0 <= v < max_mcq for v in answer)
    )
    valid = {
        "mcq": mcq_valid,
        "truefalse": isinstance(answer, tuple)
        and len(answer) == expected_tf
        and all(type(value) is bool for value in answer),
        "short": isinstance(answer, str) and bool(answer.strip()),
        "essay": answer is None,
    }
    if not valid[question_type]:
        raise AIError("invalid_answer", "Đáp án chưa khớp dạng câu hỏi.")
    if isinstance(answer, str):
        validate_ai_text(answer)


def _parse_mcq_indices(raw: Any, max_mcq: int) -> list[int]:
    letters = "ABCDEFGH"[:max_mcq]
    indices: list[int] = []
    if type(raw) is int and 0 <= raw < max_mcq:
        return [raw]
    if isinstance(raw, (list, tuple)):
        for item in raw:
            if type(item) is int and 0 <= item < max_mcq:
                if item not in indices:
                    indices.append(item)
            elif isinstance(item, str):
                tok = item.strip().upper()
                if len(tok) == 1 and tok in letters:
                    idx = letters.index(tok)
                    if idx not in indices:
                        indices.append(idx)
                elif tok.isdigit():
                    idx = int(tok)
                    if 0 <= idx < max_mcq and idx not in indices:
                        indices.append(idx)
        return sorted(indices)
    if isinstance(raw, str):
        s = raw.strip()
        if not s:
            return []
        upper = s.upper()
        if len(upper) == 1 and upper in letters:
            return [letters.index(upper)]
        parts = [p.strip().upper() for p in re.split(r"[,;/+&]|\bvà\b", s, flags=re.I) if p.strip()]
        if parts and all(len(p) == 1 and p in letters for p in parts):
            for p in parts:
                idx = letters.index(p)
                if idx not in indices:
                    indices.append(idx)
            return sorted(indices)
    return []


def saved_answer(question: dict) -> SavedAnswer:
    raw_type = str(question.get("type", "mcq") or "mcq").strip().lower()
    kind = normalize_question_type(raw_type)
    if kind == "essay" or question.get("answerKnown") is False:
        return None
    options = question.get("options")
    option_count = len(options) if isinstance(options, (list, tuple)) else None
    max_mcq = 4 if option_count is None else max(4, min(option_count, 8))
    answer: Any = question.get("answer")
    if kind == "short":
        answer_text = question.get("answerText")
        if isinstance(answer_text, str) and answer_text.strip():
            answer = answer_text
        elif (
            isinstance(answer_text, (int, float))
            and not isinstance(answer_text, bool)
            and math.isfinite(float(answer_text))
        ):
            answer = str(answer_text)
        elif (
            isinstance(answer, (int, float))
            and not isinstance(answer, bool)
            and math.isfinite(float(answer))
        ):
            # Giữ nguyên quy tắc từ chối answer=0 legacy nếu chưa đánh dấu answerKnown=True
            is_legacy_zero = (
                type(answer) is int and answer == 0 and question.get("answerKnown") is not True
            )
            if not is_legacy_zero:
                answer = str(answer)
    elif kind == "truefalse":
        expected_tf = option_count if (option_count is not None and 2 <= option_count <= 6) else 4
        truth_values = question.get("truthValues")
        raw_truth = truth_values if truth_values is not None else answer
        if (
            isinstance(raw_truth, (list, tuple))
            and len(raw_truth) == expected_tf
            and all(v is None or type(v) is bool for v in raw_truth)
        ):
            if any(v is None for v in raw_truth):
                return None
            answer = tuple(raw_truth)
        elif (
            isinstance(raw_truth, str)
            and len(raw_truth.strip()) == expected_tf
            and all(ch in "ĐSđsTFtf" for ch in raw_truth.strip())
        ):
            answer = tuple(ch in "ĐđTt" for ch in raw_truth.strip())
        else:
            answer = raw_truth
            if isinstance(answer, list):
                answer = tuple(answer)
    elif kind == "mcq":
        is_multi = (
            question.get("multiSelect") is True
            or raw_type in {"multi", "mcq_multi", "multiple", "multi_select"}
            or isinstance(question.get("answers"), list)
            or isinstance(question.get("correctAnswers"), list)
            or isinstance(answer, list)
        )
        multi_indices: list[int] = []
        if is_multi:
            for field_name in ("answers", "correctAnswers", "answer"):
                multi_indices = _parse_mcq_indices(question.get(field_name), max_mcq)
                if multi_indices:
                    break
        if multi_indices and (len(multi_indices) > 1 or is_multi):
            answer = tuple(multi_indices) if len(multi_indices) > 1 else multi_indices[0]
        elif isinstance(answer, str):
            parsed = _parse_mcq_indices(answer, max_mcq)
            if len(parsed) == 1:
                answer = parsed[0]
            elif len(parsed) > 1:
                answer = tuple(parsed)
    if answer is not None:
        if kind not in {"mcq", "short", "truefalse"}:
            raise AIError("invalid_answer", "Dạng câu hỏi đang lưu chưa hợp lệ.")
        validate_answer(kind, answer, option_count=option_count)
    return answer


def saved_answer_label(question: dict) -> str:
    answer = saved_answer(question)
    if answer is None:
        return "Chưa nhập đáp án"
    if type(answer) is int:
        return chr(65 + answer)
    if isinstance(answer, tuple):
        if answer and all(type(v) is int for v in answer):
            return ", ".join(chr(65 + int(v)) for v in answer)
        return " · ".join(f"{i}. {'Đúng' if value else 'Sai'}" for i, value in enumerate(answer, 1))
    return str(answer)


def validate_generation(job: GenerateJob, raw: str) -> GenerateProposal:
    proposal = read_result(job, raw, GenerateProposal)
    slots = job.generation_slots
    if len(proposal.questions) != len(slots):
        raise AIError("invalid_plan", "Số câu AI trả về chưa khớp ma trận đã duyệt.")
    for index, (slot, question) in enumerate(zip(slots, proposal.questions, strict=True), 1):
        if (slot.type, slot.topic, slot.level, points_p100(slot)) != (
            question.type,
            question.topic,
            question.level,
            points_p100(question),
        ):
            raise AIError("invalid_plan", "Dạng, chủ đề, mức độ hoặc điểm không khớp ma trận.")
        if (slot.chapter, slot.requirement, slot.cellId, slot.slotId, slot.ordinal) != (
            question.chapter,
            question.requirement,
            question.cellId,
            question.slotId,
            question.ordinal,
        ):
            raise AIError("invalid_plan", "Chương, YCCĐ hoặc định danh ô không khớp ma trận.")
        slot_group = str(slot.choiceGroup or "").strip().casefold()
        question_group = str(question.choiceGroup or "").strip().casefold()
        if (slot_group or question_group) and slot_group != question_group:
            raise AIError("invalid_plan", "Nhóm tự chọn của câu hỏi không khớp ma trận.")
        validate_ai_text(question.stem)
        validate_options(question.type, question.options)
        validate_answer(question.type, question.answer)
        validate_ai_text(question.explanation)
        validate_solution_content(question.explanation, question.solutionSteps)
        for step_text in question.solutionSteps or ():
            validate_ai_text(step_text)
        total = sum(points_p100(step) for step in question.rubric)
        expected = points_p100(slot)
        if total != expected:
            if slot.pointsQ4 is not None and total % 25 == 0:
                msg = (
                    f"Câu {index}: tổng barem là {total // 25}, "
                    f"cần {slot.pointsQ4} đơn vị 0,25 điểm. "
                    "Nhân điểm với 4 để được số đơn vị. Ví dụ, 2 điểm bằng 8 đơn vị."
                )
                raise AIError("invalid_rubric", msg)
            raise AIError(
                "invalid_rubric",
                f"Câu {index}: tổng barem là {total / 100:.2f} điểm, "
                f"cần {expected / 100:.2f} điểm.",
            )
        for step in question.rubric:
            validate_ai_text(step.text)
        if (
            any(source.sourceKind == "document_page" for source in job.sources)
            and not question.evidence
        ):
            raise AIError(
                "missing_evidence", f"Câu {index}: chưa trích được câu trong tài liệu đã chọn."
            )
        if job.strictTeacherOnly:
            if not question.evidence:
                raise AIError(
                    "missing_evidence",
                    f"Câu {index}: chưa có trích dẫn từ tài liệu đã chọn để đối chiếu.",
                )
            if not job.sources:
                raise AIError(
                    "missing_source",
                    "Đang bật chế độ chỉ bám tài liệu giáo viên (strictTeacherOnly); "
                    "không thể sinh câu khi thiếu nguồn giáo viên.",
                )
            validate_evidence(job, question.evidence, allow_missing=False)
        else:
            validate_evidence(job, question.evidence)
        if normalize_curriculum_mode(job.curriculumMode) == "gdpt2018":
            full_text = "\n".join(
                [
                    question.topic,
                    question.chapter or "",
                    question.requirement or "",
                    question.stem,
                    *question.options,
                    question.explanation,
                    *(question.solutionSteps or ()),
                    *(step.text for step in question.rubric),
                ]
            )
            validate_gdpt2018_text(
                full_text,
                subject=job.subject,
                grade=job.grade,
                curriculum_mode=job.curriculumMode,
                context_label=f"Câu {index}",
            )
    return proposal


def validate_check(job: CheckJob, raw: str, saved_answer: SavedAnswer) -> CheckReport:
    proposal = read_result(job, raw, CheckProposal)
    question = job.question
    if (proposal.questionId, proposal.questionVersion) != (
        question.questionId,
        question.questionVersion,
    ):
        raise AIError("wrong_job", "Lời giải không khớp câu hoặc phiên bản đã chọn.")
    validate_ai_text(proposal.explanation)
    validate_evidence(job, proposal.evidence, allow_missing=proposal.uncertain)
    if not proposal.uncertain or proposal.answer is not None:
        validate_answer(question.type, proposal.answer)
    comparison = "needs_review"
    if (
        not proposal.uncertain
        and question.type in ("mcq", "truefalse")
        and saved_answer is not None
    ):
        comparison = "agrees" if proposal.answer == saved_answer else "disagrees"
    solver_meta = _pop_check_solver_meta(job.jobId)
    independent_check = evaluate_independent_check(
        q_type=question.type,
        saved_ans=saved_answer,
        checked_ans=proposal.answer,
        solution=proposal.explanation,
        option_verdicts=tuple(solver_meta.get("optionVerdicts") or ()),
        uncertain=bool(proposal.uncertain),
        provider=str(solver_meta.get("provider") or ""),
        model=str(solver_meta.get("model") or ""),
        options_count=len(question.options) or 4,
        generator_family=str(solver_meta.get("generatorFamily") or ""),
        generator_model=str(solver_meta.get("generatorModel") or ""),
        same_family_fallback=solver_meta.get("sameFamilyFallback"),
    )
    return CheckReport.model_validate(
        {
            **proposal.model_dump(),
            "comparison": comparison,
            "independentCheck": independent_check.model_dump(mode="python"),
        }
    )
