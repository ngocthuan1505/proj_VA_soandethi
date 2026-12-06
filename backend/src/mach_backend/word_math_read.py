"""Đọc phương trình OMML do exporter ghi, giữ cấu trúc khi dùng Word làm nguồn."""

import re

from mach_backend.ai_contract import AIError
from mach_backend.math_word import M

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"

_MATH_FUNCTIONS = frozenset(
    {
        "sin",
        "cos",
        "tan",
        "cot",
        "sec",
        "csc",
        "arcsin",
        "arccos",
        "arctan",
        "sinh",
        "cosh",
        "tanh",
        "coth",
        "log",
        "ln",
        "lg",
        "lim",
        "max",
        "min",
        "sup",
        "inf",
        "det",
        "gcd",
        "exp",
        "arg",
        "deg",
        "dim",
        "hom",
        "ker",
    }
)

_NARY_OPERATORS = {
    "∑": r"\sum",
    "∏": r"\prod",
    "∫": r"\int",
    "∮": r"\oint",
    "⋃": r"\bigcup",
    "⋂": r"\bigcap",
}

_ACCENT_COMMANDS = {
    "→": r"\vec",
    "\u20d7": r"\vec",
    "¯": r"\bar",
    "ˉ": r"\bar",
    "\u0304": r"\bar",
    "^": r"\hat",
    "ˆ": r"\hat",
    "\u0302": r"\hat",
    "~": r"\tilde",
    "˜": r"\tilde",
    "\u0303": r"\tilde",
    "˙": r"\dot",
    "\u0307": r"\dot",
    "¨": r"\ddot",
    "\u0308": r"\ddot",
    "←": r"\overleftarrow",
    "\u20d6": r"\overleftarrow",
    "↔": r"\overleftrightarrow",
    "\u20e1": r"\overleftrightarrow",
    "⏞": r"\overbrace",
}


def _is_hidden(el) -> bool:
    """Kiểm tra thuộc tính ẩn OOXML (subHide/supHide)."""
    if el is None:
        return False
    val = el.get(M + "val")
    return val is None or val.strip().lower() in {"1", "on", "true"}


def latex(node):
    kind = node.tag.rsplit("}", 1)[-1]

    def child(name):
        found = node.find(M + name)
        return latex(found) if found is not None else ""

    if kind.endswith("Pr") or kind in {"ctrlPr", "degHide", "subHide", "supHide", "sty", "chr"}:
        return ""
    if kind == "r":
        text = "".join(latex(c) for c in node if c.tag == M + "t")
        style = node.find(M + "rPr/" + M + "sty")
        script = node.find(M + "rPr/" + M + "scr")
        if script is not None:
            command = {
                "script": r"\mathcal",
                "fraktur": r"\mathfrak",
                "double-struck": r"\mathbb",
                "sans-serif": r"\mathsf",
                "monospace": r"\mathtt",
            }.get(script.get(M + "val"))
            if command:
                text = command + "{" + text + "}"
        if style is not None and style.get(M + "val") in {"b", "bi"}:
            return (
                (r"\mathbf" if style.get(M + "val") == "b" else r"\boldsymbol") + "{" + text + "}"
            )
        if style is not None and style.get(M + "val") == "p" and text.isascii() and text.isalpha():
            if text in _MATH_FUNCTIONS:
                return "\\" + text + " "
            return r"\mathrm{" + text + "}"
        return text
    if kind == "t":
        text = node.text or ""
        if re.search(r"\s", text):
            return (
                r"\text{"
                + text.replace("\\", r"\backslash ").replace("{", r"\{").replace("}", r"\}")
                + "}"
            )
        return text.replace("%", r"\%")
    if kind == "f":
        num, den = child("num"), child("den")
        style = node.find(M + "fPr/" + M + "type")
        return (
            (
                r"\genfrac{}{}{0pt}{}"
                if style is not None and style.get(M + "val") == "noBar"
                else r"\frac"
            )
            + "{"
            + num
            + "}{"
            + den
            + "}"
        )
    if kind == "rad":
        degree = child("deg")
        return r"\sqrt" + ("[" + degree + "]" if degree else "") + "{" + child("e") + "}"
    if kind in {"sSup", "sSub", "sSubSup"}:
        return (
            "{"
            + child("e")
            + "}"
            + ("_{" + child("sub") + "}" if kind != "sSup" else "")
            + ("^{" + child("sup") + "}" if kind != "sSub" else "")
        )
    if kind == "sPre":
        return (
            "{}"
            + (f"_{{{sub}}}" if (sub := child("sub")) else "")
            + (f"^{{{sup}}}" if (sup := child("sup")) else "")
            + "{"
            + child("e")
            + "}"
        )
    if kind == "m":
        rows = [
            " & ".join(latex(cell) for cell in row.findall(M + "e"))
            for row in node.findall(M + "mr")
        ]
        return r"\begin{matrix}" + r"\\".join(rows) + r"\end{matrix}"
    if kind == "eqArr":
        rows = [latex(row) for row in node.findall(M + "e")]
        return r"\begin{matrix}" + r"\\".join(rows) + r"\end{matrix}"
    if kind == "d":
        left, right = node.find(M + "dPr/" + M + "begChr"), node.find(M + "dPr/" + M + "endChr")
        start = left.get(M + "val", "(") if left is not None else "("
        end = right.get(M + "val", ")") if right is not None else ")"
        e_node = node.find(M + "e")
        value = latex(e_node) if e_node is not None else ""
        is_single_matrix = (
            e_node is not None
            and sum(1 for c in e_node if c.tag in {M + "m", M + "eqArr"}) == 1
            and value.startswith(r"\begin{matrix}")
            and value.endswith(r"\end{matrix}")
        )
        if is_single_matrix:
            case_env = (
                "cases"
                if start == "{" and not end
                else "rcases"
                if not start and end == "}"
                else ""
            )
            if case_env:
                return (
                    value.replace(r"\begin{matrix}", f"\\begin{{{case_env}}}", 1).removesuffix(
                        r"\end{matrix}"
                    )
                    + f"\\end{{{case_env}}}"
                )
        start, end = (
            (r"\{" if start == "{" else start or "."),
            (r"\}" if end == "}" else end or "."),
        )
        delimiters = {
            "∣": "|",
            "‖": r"\Vert",
            "∥": r"\Vert",
            "⟨": r"\langle",
            "⟩": r"\rangle",
            "⌊": r"\lfloor",
            "⌋": r"\rfloor",
            "⌈": r"\lceil",
            "⌉": r"\rceil",
        }
        start, end = delimiters.get(start, start), delimiters.get(end, end)
        return r"\left" + start + value + r"\right" + end
    if kind in {"limLow", "limUpp"}:
        return "{" + child("e") + "}" + ("_{" if kind == "limLow" else "^{") + child("lim") + "}"
    if kind == "nary":
        chr_el = node.find(M + "naryPr/" + M + "chr")
        chr_val = (chr_el.get(M + "val") or "∫") if chr_el is not None else "∫"
        op = _NARY_OPERATORS.get(chr_val, chr_val)
        sub = "" if _is_hidden(node.find(M + "naryPr/" + M + "subHide")) else child("sub")
        sup = "" if _is_hidden(node.find(M + "naryPr/" + M + "supHide")) else child("sup")
        body = child("e")
        return (
            op
            + (f"_{{{sub}}}" if sub else "")
            + (f"^{{{sup}}}" if sup else "")
            + (" " + body if body else "")
        )
    if kind == "func":
        fname = child("fName").strip()
        if fname.isascii() and fname.isalpha() and fname in _MATH_FUNCTIONS:
            fname = "\\" + fname
        return f"{fname}{{{child('e')}}}"
    if kind == "bar":
        pos = node.find(M + "barPr/" + M + "pos")
        cmd = r"\underline{" if pos is not None and pos.get(M + "val") == "bot" else r"\overline{"
        return cmd + child("e") + "}"
    if kind == "acc":
        mark = node.find(M + "accPr/" + M + "chr")
        symbol = mark.get(M + "val", "ˆ") if mark is not None else "ˆ"
        command = _ACCENT_COMMANDS.get(symbol)
        if command is None:
            raise AIError("unsupported_document", "Dấu công thức trong Word chưa đọc được.")
        return command + "{" + child("e") + "}"
    if kind == "borderBox":
        return r"\boxed{" + child("e") + "}"
    if kind == "groupChr":
        position = node.find(M + "groupChrPr/" + M + "pos")
        return (
            (
                r"\overbrace{"
                if position is not None and position.get(M + "val") == "top"
                else r"\underbrace{"
            )
            + child("e")
            + "}"
        )
    if kind in {
        "oMath",
        "oMathPara",
        "r",
        "e",
        "num",
        "den",
        "deg",
        "sub",
        "sup",
        "lim",
        "fName",
    }:
        return "".join(latex(c) for c in node)
    raise AIError("unsupported_document", "Cấu trúc công thức Word chưa hỗ trợ: " + kind)


def paragraph_text(node):
    if node.tag == M + "oMath":
        return "$" + latex(node) + "$"
    if node.tag in {W + "t", M + "t"}:
        return node.text or ""
    if node.tag == W + "br":
        return "\n"
    if node.tag == W + "tab":
        return "\t"
    return "".join(paragraph_text(c) for c in node)
