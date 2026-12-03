"""Thông tin dạy học đi cùng dòng ma trận khi nhập, lưu mẫu và áp dụng lại."""

from collections.abc import Sequence
from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field, field_validator


class MatrixRowDetails(BaseModel):
    subLevels: tuple[int, int, int, int] | tuple[tuple[int, int, int, int], ...] | None = None
    statementLevels: tuple[int, int, int, int] | tuple[tuple[int, int, int, int], ...] | None = None
    scoringMode: Literal["cv7991_graduated", "uniform"] | None = None
    chapter: Annotated[str, Field(max_length=1000)] = Field(default="", exclude_if=lambda v: not v)
    requirements: Annotated[
        tuple[Annotated[str, Field(max_length=12000)], ...], Field(max_length=4)
    ] = Field(default=(), exclude_if=lambda v: not v)

    @field_validator("subLevels", "statementLevels", mode="before")
    @classmethod
    def _coerce_sub_levels(cls, value: Any) -> Any:
        if isinstance(value, list):
            if value and isinstance(value[0], list):
                return tuple(tuple(item) if isinstance(item, list) else item for item in value)
            return tuple(value)
        return value

    @field_validator("subLevels", "statementLevels")
    @classmethod
    def _validate_sub_levels_range(cls, value: Any) -> Any:
        if value is None:
            return None
        if isinstance(value, tuple) and len(value) == 4 and all(type(x) is int for x in value):
            if any(not 0 <= x <= 4 for x in value):
                raise ValueError("Mỗi phần tử trong subLevels phải từ 0 đến 4.")
            return value
        if isinstance(value, tuple) and value:
            for item in value:
                if (
                    not isinstance(item, tuple)
                    or len(item) != 4
                    or any(type(x) is not int or not 0 <= x <= 4 for x in item)
                ):
                    raise ValueError("Mỗi bộ subLevels phải gồm đúng 4 số nguyên từ 0 đến 4.")
            return value
        raise ValueError("subLevels phải gồm 4 mức nguyên (0..4) cho mỗi câu Đúng-Sai.")

    def validate_statement_count(self, question_type: str, targets: Sequence[int]) -> None:
        effective = self.subLevels if self.subLevels is not None else self.statementLevels
        if effective is not None:
            if question_type != "truefalse":
                raise ValueError("subLevels chỉ áp dụng cho câu Đúng-Sai.")
            total_q = sum(targets)
            if isinstance(effective[0], int):
                if total_q != 1:
                    raise ValueError("Số bộ subLevels phải khớp số câu Đúng-Sai trong dòng.")
            elif len(effective) != total_q:
                raise ValueError("Số bộ subLevels phải khớp số câu Đúng-Sai trong dòng.")
