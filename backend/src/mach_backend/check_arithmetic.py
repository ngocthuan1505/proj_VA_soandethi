"""Kiểm trắc nghiệm bằng phép thay số cho dạng đề nhận diện được."""

import re
import unicodedata
from fractions import Fraction
from operator import add, mul, sub, truediv

from mach_backend.ai_questions import BlindQuestion

_FRAC_PART = r"[+\-−]?\s*[0-9]{1,9}(?:(?:\{,\}|[.,])[0-9]{1,9})?"
FRAC_LATEX = rf"[+\-−]?\s*\\[dt]?frac\s*\{{\s*{_FRAC_PART}\s*\}}\s*\{{\s*{_FRAC_PART}\s*\}}"
PLAIN_FRAC = r"[+\-−]?[0-9]{1,9}/[+\-−]?[0-9]{1,9}"
PLAIN_DEC = r"[+\-−]?[0-9]{1,9}(?:(?:\{,\}|[.,])[0-9]{1,9})?"
NUMBER = rf"(?:{FRAC_LATEX}|{PLAIN_FRAC}|{PLAIN_DEC})"
_FRAC_MATCH = re.compile(
    rf"([+\-−]?)\s*\\[dt]?frac\s*\{{\s*({_FRAC_PART})\s*\}}\s*\{{\s*({_FRAC_PART})\s*\}}"
)
OPERAND = rf"(?:x|\(\s*{NUMBER}\s*\)|{NUMBER})"
EXPRESSION = re.compile(
    rf"\s*({OPERAND})\s*(\+|-|−|\*|×|/|÷|\\times|\\cdot|\\div)\s*({OPERAND})\s*"
)
STEM = re.compile(rf"Tính\s+\$([^$]+)\$\s+khi\s+\$\s*x\s*=\s*({NUMBER})\s*\$\s*[.?]?\s*")
OPTION = re.compile(rf"(?:(\(\s*{NUMBER}\s*\)|{NUMBER})|\$\s*(\(\s*{NUMBER}\s*\)|{NUMBER})\s*\$)")
OPERATORS = {
    "+": (add, "+"),
    "-": (sub, "−"),
    "−": (sub, "−"),
    "*": (mul, "×"),
    "×": (mul, "×"),
    r"\times": (mul, "×"),
    r"\cdot": (mul, "×"),
    "/": (truediv, "÷"),
    "÷": (truediv, "÷"),
    r"\div": (truediv, "÷"),
}


def _normalize_arith_text(text: str) -> str:
    return unicodedata.normalize("NFC", text).replace("\u2013", "-").replace("\u2014", "-")


def _parse_decimal_token(token: str) -> Fraction:
    cleaned = (
        _normalize_arith_text(token)
        .replace("−", "-")
        .replace(" ", "")
        .replace("{,}", ".")
        .replace(",", ".")
    )
    return Fraction(cleaned)


def number(text: str) -> Fraction:
    cleaned = _normalize_arith_text(text).strip().replace("−", "-")
    while len(cleaned) >= 2 and cleaned[0] == "(" and cleaned[-1] == ")":
        cleaned = cleaned[1:-1].strip()
    if m := _FRAC_MATCH.fullmatch(cleaned):
        sign = -1 if m.group(1) == "-" else 1
        num = _parse_decimal_token(m.group(2))
        den = _parse_decimal_token(m.group(3))
        if den == 0:
            raise ZeroDivisionError("division by zero")
        return sign * (num / den)
    if "/" in cleaned:
        parts = cleaned.split("/")
        if len(parts) == 2:
            num = _parse_decimal_token(parts[0])
            den = _parse_decimal_token(parts[1])
            if den == 0:
                raise ZeroDivisionError("division by zero")
            return num / den
    return _parse_decimal_token(cleaned)


def check_substitution(question: BlindQuestion) -> tuple[int | None, str] | None:
    # shortcut: chỉ khớp toàn bộ mẫu một phép tính, mở rộng khi có bộ ca cho dạng mới.
    norm_stem = _normalize_arith_text(question.stem).strip()
    if question.type != "mcq" or not (stem := STEM.fullmatch(norm_stem)):
        return None
    if not (expression := EXPRESSION.fullmatch(stem[1])):
        return None
    left, symbol, right = expression.groups()
    if "x" not in (left, right):
        return None
    options = []
    for text in question.options:
        option = OPTION.fullmatch(_normalize_arith_text(text).strip())
        if option is None:
            return None
        try:
            options.append(number(option[1] or option[2]))
        except ZeroDivisionError:
            return None, "Phương án chứa phân số có mẫu bằng 0. Cần xem lại đề."
        except ValueError:
            return None

    try:
        value = number(stem[2])
        lhs, rhs = (value if operand == "x" else number(operand) for operand in (left, right))
        operation, display = OPERATORS[symbol]
        result = operation(lhs, rhs)
    except ZeroDivisionError:
        return None, "Thay giá trị x thì phép chia hoặc phân số có mẫu bằng 0. Cần xem lại đề."
    except ValueError:
        return None
    explanation = f"Thay x = {value}, tính ({lhs}) {display} ({rhs}) = {result}."
    matches = [index for index, option in enumerate(options) if option == result]
    if not matches:
        return None, explanation + " Không có phương án mang giá trị này."
    if len(matches) != 1:
        return None, explanation + " Có nhiều phương án mang cùng giá trị."
    return matches[0], explanation
