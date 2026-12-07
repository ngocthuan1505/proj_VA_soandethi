"""Sửa tài liệu định dạng theo vùng gốc và kiểm lại văn bản chiếu ra."""

from copy import deepcopy
from dataclasses import dataclass
from typing import Any
from uuid import uuid4

from pydantic import JsonValue

from mach_backend.ai_contract import (
    MATH_DELIMITERS,
    AIError,
    BlockTarget,
    selection_parts,
    validate_math_markers,
)

JOIN_LINES = {
    "doc",
    "blockquote",
    "listItem",
    "bulletList",
    "orderedList",
    "table",
    "tableCell",
    "tableHeader",
}
PARAGRAPH_PARENTS = {"doc", "blockquote", "listItem", "tableCell", "tableHeader"}


@dataclass
class Leaf:
    node: dict[str, JsonValue]
    siblings: list[JsonValue]
    index: int
    start: int
    end: int


def rich_error() -> AIError:
    return AIError("rich_document_conflict", "Hãy chọn một đoạn nhỏ để giữ định dạng và công thức.")


def child_separator(kind: str) -> str:
    return " | " if kind == "tableRow" else "\n" if kind in JOIN_LINES else ""


def project(
    node: JsonValue,
    leaves: list[Leaf],
    *,
    offset: int = 0,
    siblings: list[JsonValue] | None = None,
    index: int = 0,
    depth: int = 0,
) -> str:
    if not isinstance(node, dict) or depth > 64:
        raise rich_error()
    kind = node.get("type")
    if not isinstance(kind, str):
        raise rich_error()
    if kind == "hardBreak":
        return "\n"
    if kind in ("text", "mathInline"):
        if kind == "text":
            text = node.get("text")
            if not isinstance(text, str) or not text:
                raise rich_error()
        else:
            attrs = node.get("attrs")
            if not isinstance(attrs, dict):
                raise rich_error()
            latex = attrs.get("latex")
            if not isinstance(latex, str) or not latex:
                raise rich_error()
            marker = "$$" if attrs.get("display") else "$"
            text = marker + latex + marker
        if siblings is not None:
            leaves.append(Leaf(node, siblings, index, offset, offset + len(text)))
        return text

    children = node.get("content", [])
    if not isinstance(children, list):
        raise rich_error()
    separator = child_separator(kind)
    parts: list[str] = []
    for child_index, child in enumerate(children):
        part = project(
            child, leaves, offset=offset, siblings=children, index=child_index, depth=depth + 1
        )
        parts.append(part)
        offset += len(part) + len(separator)
    return separator.join(parts)


def _has_code_mark(node: JsonValue) -> bool:
    if not isinstance(node, dict):
        return False
    marks = node.get("marks")
    return isinstance(marks, list) and any(
        isinstance(mark, dict) and mark.get("type") == "code" for mark in marks
    )


def _split_outside_math(text: str) -> list[str]:
    """Tách theo \\n nhưng giữ nguyên \\n bên trong cặp công thức cân bằng."""
    closing = {"$": "$", "$$": "$$", r"\(": r"\)", r"\[": r"\]"}
    matches = list(MATH_DELIMITERS.finditer(text))
    spans: list[tuple[int, int]] = []
    idx = 0
    while idx < len(matches):
        delim = matches[idx].group(1)
        expected = closing.get(delim)
        if expected is None:
            idx += 1
            continue
        close_idx = idx + 1
        while close_idx < len(matches) and matches[close_idx].group(1) != expected:
            close_idx += 1
        if close_idx < len(matches):
            spans.append((matches[idx].start(1), matches[close_idx].end(1)))
            idx = close_idx + 1
        else:
            idx += 1
    parts: list[str] = []
    start = 0
    span_i = 0
    for pos, ch in enumerate(text):
        if ch != "\n":
            continue
        while span_i < len(spans) and spans[span_i][1] <= pos:
            span_i += 1
        if span_i < len(spans) and spans[span_i][0] < pos < spans[span_i][1]:
            continue
        parts.append(text[start:pos])
        start = pos + 1
    parts.append(text[start:])
    return parts


def _contains_image_node(node: JsonValue) -> bool:
    if not isinstance(node, dict):
        return False
    if node.get("type") == "image":
        return True
    children = node.get("content")
    return isinstance(children, list) and any(_contains_image_node(child) for child in children)


def inline_slice(paragraph, start, end, *, include_start_zero: bool = True):
    result = []
    offset = 0
    for node in paragraph.get("content", []):
        if isinstance(node, dict) and node.get("type") == "image":
            if (offset > start or (include_start_zero and offset == start)) and offset <= end:
                result.append(node)
            continue
        text = project(node, [])
        next_offset = offset + len(text)
        left, right = max(start, offset), min(end, next_offset)
        if left < right:
            if left == offset and right == next_offset:
                result.append(node)
            elif node["type"] == "text":
                result.append({**node, "text": text[left - offset : right - offset]})
            else:
                raise rich_error()
        offset = next_offset
    return result


def replacement_lines(changed, marks, formulas: list[Leaf]):
    try:
        validate_math_markers(changed)
    except AIError:
        raise rich_error() from None
    originals = [project(leaf.node, []) for leaf in formulas]
    lines = []
    count = 0
    for line in _split_outside_math(changed):
        nodes = []
        cursor = 0
        matches = list(MATH_DELIMITERS.finditer(line))
        if len(matches) % 2:
            raise rich_error()
        for left, right in zip(matches[::2], matches[1::2], strict=True):
            marker = left.group(1)
            if marker not in ("$", "$$") or right.group(1) != marker:
                raise rich_error()
            if left.start(1) > cursor:
                nodes.append(marked_text(line[cursor : left.start(1)], marks))
            latex = line[left.end(1) : right.start(1)]
            if not latex.strip() or (formulas and count >= len(formulas)):
                raise rich_error()
            original: dict[str, JsonValue] = (
                formulas[count].node if formulas else {"type": "mathInline", "attrs": {}}
            )
            formula = marker + latex + marker
            if formulas and originals[count] == formula:
                nodes.append(original)
            else:
                # Công thức cũ xuất hiện ở vị trí khác có thể đã đổi chỗ.
                if formula in originals:
                    raise rich_error()
                attrs = original.get("attrs")
                if not isinstance(attrs, dict):
                    raise rich_error()
                updated = {**attrs, "latex": latex, "display": marker == "$$"}
                if not formulas:
                    updated["id"] = str(uuid4())
                nodes.append({**original, "attrs": updated})
            count += 1
            cursor = right.end(1)
        if cursor < len(line):
            nodes.append(marked_text(line[cursor:], marks))
        lines.append(nodes)
    if formulas and count != len(formulas):
        raise rich_error()
    return lines


def marked_text(text, marks):
    node = {"type": "text", "text": text}
    if marks:
        node["marks"] = marks
    return node


def replace_paragraphs(doc, start, end, changed, formulas):
    blocks = doc.get("content", [])
    first = last = None
    offset = 0
    separator_length = len(child_separator(doc["type"]))
    for i, block in enumerate(blocks):
        stop = offset + len(project(block, []))
        if offset <= start <= end <= stop and block["type"] in JOIN_LINES | {"tableRow"}:
            replace_paragraphs(block, start - offset, end - offset, changed, formulas)
            return
        if offset <= start <= stop:
            first = (i, start - offset)
        if offset <= end <= stop:
            last = (i, end - offset, stop - offset)
        offset = stop + separator_length
    if doc["type"] not in PARAGRAPH_PARENTS or first is None or last is None:
        raise rich_error()
    i, left = first
    j, right, length = last
    span = blocks[i : j + 1]
    if not all(block["type"] == "paragraph" for block in span):
        raise rich_error()
    head, tail = span[0], span[-1]
    for block_idx, block in enumerate(span, i):
        if i < block_idx < j:
            if _contains_image_node(block):
                raise rich_error()
            continue
        block_offset = 0
        for child in block.get("content", []):
            if isinstance(child, dict) and child.get("type") == "image":
                if (
                    (i == j and left < block_offset < right)
                    or (i != j and block_idx == i and block_offset > left)
                    or (i != j and block_idx == j and block_offset < right)
                ):
                    raise rich_error()
                continue
            block_offset += len(project(child, []))
    prefix = inline_slice(head, 0, left)
    suffix = inline_slice(tail, right, length, include_start_zero=(i != j or right > left))
    raw_marks = prefix[-1].get("marks") if prefix else None
    if isinstance(raw_marks, list) and MATH_DELIMITERS.search(changed):
        marks = [
            mark
            for mark in raw_marks
            if not (isinstance(mark, dict) and mark.get("type") == "code")
        ] or None
    else:
        marks = raw_marks
    result = []
    lines = replacement_lines(changed, marks, formulas)
    for index, nodes in enumerate(lines):
        content = list(prefix) if index == 0 else []
        content.extend(nodes)
        if index == len(lines) - 1:
            content.extend(suffix)
        if index == 0:
            block = {**head, "content": content}
        elif index == len(lines) - 1 and i != j:
            block = {**tail, "content": content}
        else:
            attrs = {**head.get("attrs", {}), "id": str(uuid4())}
            block = {"type": "paragraph", "attrs": attrs, "content": content}
        result.append(block)
    blocks[i : j + 1] = result


def _strip_empty_text_in_doc(node: Any, depth: int = 0) -> Any:
    if not isinstance(node, dict) or depth > 64:
        return node
    children = node.get("content")
    if not isinstance(children, list):
        return node
    cleaned_children = [
        _strip_empty_text_in_doc(child, depth + 1)
        for child in children
        if not (isinstance(child, dict) and child.get("type") == "text" and child.get("text") == "")
    ]
    return {**node, "content": cleaned_children}


def update_rich(doc: JsonValue, target: BlockTarget, replacement: str) -> JsonValue:
    """Sửa một nút hoặc các đoạn văn liền nhau."""
    if not isinstance(doc, dict) or doc.get("type") != "doc":
        raise rich_error()
    result = _strip_empty_text_in_doc(deepcopy(doc))
    leaves: list[Leaf] = []
    if project(result, leaves) != target.text:
        raise rich_error()

    prefix, suffix = selection_parts(target)
    if (
        len(replacement) < len(prefix) + len(suffix)
        or not replacement.startswith(prefix)
        or not replacement.endswith(suffix)
    ):
        raise rich_error()
    start, end = len(prefix), len(target.text) - len(suffix)
    original = target.text[start:end]
    revised = replacement[start : len(replacement) - len(suffix)]
    left = 0
    while left < min(len(original), len(revised)) and original[left] == revised[left]:
        left += 1
    right = 0
    while (
        right < min(len(original), len(revised)) - left
        and original[-1 - right] == revised[-1 - right]
    ):
        right += 1
    start += left
    end -= right
    changed = revised[left : len(revised) - right]
    candidates = [leaf for leaf in leaves if leaf.start <= start <= end <= leaf.end]
    if (
        len(candidates) != 1
        or ("\n" in changed and candidates[0].node["type"] != "mathInline")
        or (candidates[0].node["type"] == "text" and MATH_DELIMITERS.search(changed))
    ):
        touched_leaves = [
            leaf
            for leaf in leaves
            if (
                leaf.start <= start <= leaf.end
                if start == end
                else leaf.start < end and start < leaf.end
            )
        ]
        if any(
            _has_code_mark(leaf.node)
            and (
                MATH_DELIMITERS.search(target.text[leaf.start : leaf.end])
                or MATH_DELIMITERS.search(changed)
            )
            for leaf in touched_leaves
        ):
            raise rich_error()
        formulas = [
            leaf
            for leaf in leaves
            if leaf.node["type"] == "mathInline" and leaf.start < end and start < leaf.end
        ]
        if formulas:
            lower, upper = min(start, formulas[0].start), max(end, formulas[-1].end)
            changed = target.text[lower:start] + changed + target.text[end:upper]
            start, end = lower, upper
        replace_paragraphs(result, start, end, changed, formulas)
    elif (leaf := candidates[0]).node["type"] == "text":
        value = target.text[leaf.start : start] + changed + target.text[end : leaf.end]
        has_code = _has_code_mark(leaf.node)
        had_delims = MATH_DELIMITERS.search(target.text[leaf.start : leaf.end])
        if MATH_DELIMITERS.search(value) and (has_code or not had_delims):
            raise rich_error()
        if value:
            leaf.node["text"] = value
        else:
            del leaf.siblings[leaf.index]
    else:
        value = target.text[leaf.start : start] + changed + target.text[end : leaf.end]
        attrs = leaf.node["attrs"]
        if not isinstance(attrs, dict):
            raise rich_error()
        marker = "$$" if attrs.get("display") else "$"
        if (
            len(value) <= 2 * len(marker)
            or not value.startswith(marker)
            or not value.endswith(marker)
        ):
            raise rich_error()
        latex = value[len(marker) : -len(marker)]
        if not latex.strip() or MATH_DELIMITERS.search(latex):
            raise rich_error()
        try:
            validate_math_markers(value)
        except AIError:
            raise rich_error() from None
        attrs["latex"] = latex

    if project(result, []) != replacement:
        raise rich_error()
    return result


def _line_to_rich_nodes(line: str) -> list[dict[str, Any]]:
    """Tách 1 dòng văn bản thành các nút TipTap `text` và `mathInline` không rỗng."""
    nodes: list[dict[str, Any]] = []
    plain_chars: list[str] = []

    def flush_plain() -> None:
        if plain_chars:
            nodes.append({"type": "text", "text": "".join(plain_chars)})
            plain_chars.clear()

    n = len(line)
    i = 0
    while i < n:
        ch = line[i]
        if ch == "\\" and i + 1 < n:
            plain_chars.append(line[i : i + 2])
            i += 2
            continue
        if ch == "$":
            is_display = line.startswith("$$", i)
            delim = "$$" if is_display else "$"
            dlen = 2 if is_display else 1
            j = i + dlen
            found = -1
            while j < n:
                if line[j] == "\\" and j + 1 < n:
                    j += 2
                    continue
                if is_display:
                    if line.startswith("$$", j):
                        found = j
                        break
                elif line[j] == "$" and not line.startswith("$$", j):
                    found = j
                    break
                j += 1
            if found != -1:
                latex = line[i + dlen : found]
                if latex.strip():
                    flush_plain()
                    nodes.append(
                        {
                            "type": "mathInline",
                            "attrs": {
                                "id": str(uuid4()),
                                "latex": latex,
                                "display": is_display,
                            },
                        }
                    )
                    i = found + dlen
                    continue
            plain_chars.append(delim)
            i += dlen
            continue
        plain_chars.append(ch)
        i += 1
    flush_plain()
    return nodes


def text_to_rich_doc(text: str) -> dict[str, Any]:
    """Dựng TipTap JSON chuẩn từ văn bản thuần/LaTeX với bất biến `project(doc, []) == text`."""
    raw = "" if text is None else str(text)
    paragraphs = [
        {
            "type": "paragraph",
            "attrs": {"id": str(uuid4())},
            "content": _line_to_rich_nodes(line),
        }
        for line in _split_outside_math(raw)
    ]
    doc: dict[str, Any] = {"type": "doc", "content": paragraphs}
    if project(doc, []) != raw:
        raise rich_error()
    return doc
