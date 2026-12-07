"""Xuất gói khóa đáp án & QR chuẩn chung (.xlsx 1 sheet DapAn dạng chuỗi + QR PNG ISO 18004)."""

from __future__ import annotations

import io
import json
import math
import re
import zipfile
from collections.abc import Sequence
from pathlib import Path
from typing import Any
from uuid import uuid4
from xml.sax.saxutils import escape as xml_escape

from PIL import Image

from mach_backend.ai_contract import AIError, normalize_question_type
from mach_backend.ai_questions import saved_answer

# ISO 18004, ECC L. Khối dài có thêm một codeword dữ liệu so với khối ngắn.
# (version, size, align_centers, short_blocks, short_data, long_blocks, ecc)
_QR_SPECS: tuple[tuple[int, int, tuple[int, ...], int, int, int, int], ...] = (
    (1, 21, (), 1, 19, 0, 7),
    (2, 25, (6, 18), 1, 34, 0, 10),
    (3, 29, (6, 22), 1, 55, 0, 15),
    (4, 33, (6, 26), 1, 80, 0, 20),
    (5, 37, (6, 30), 1, 108, 0, 26),
    (6, 41, (6, 34), 2, 68, 0, 18),
    (7, 45, (6, 22, 38), 2, 78, 0, 20),
    (8, 49, (6, 24, 42), 2, 97, 0, 24),
    (9, 53, (6, 26, 46), 2, 116, 0, 30),
    (10, 57, (6, 28, 50), 2, 68, 2, 18),
    (11, 61, (6, 30, 54), 4, 81, 0, 20),
    (12, 65, (6, 32, 58), 2, 92, 2, 24),
    (13, 69, (6, 34, 62), 4, 107, 0, 26),
    (14, 73, (6, 26, 46, 66), 3, 115, 1, 30),
    (15, 77, (6, 26, 48, 70), 5, 87, 1, 22),
    (16, 81, (6, 26, 50, 74), 5, 98, 1, 24),
    (17, 85, (6, 30, 54, 78), 1, 107, 5, 28),
    (18, 89, (6, 30, 56, 82), 5, 120, 1, 30),
    (19, 93, (6, 30, 58, 86), 3, 113, 4, 28),
    (20, 97, (6, 34, 62, 90), 3, 107, 5, 28),
    (21, 101, (6, 28, 50, 72, 94), 4, 116, 4, 28),
    (22, 105, (6, 26, 50, 74, 98), 2, 111, 7, 28),
    (23, 109, (6, 30, 54, 78, 102), 4, 121, 5, 30),
    (24, 113, (6, 28, 54, 80, 106), 6, 117, 4, 30),
    (25, 117, (6, 32, 58, 84, 110), 8, 106, 4, 26),
    (26, 121, (6, 30, 58, 86, 114), 10, 114, 2, 28),
)


def _qr_byte_capacity(version: int, short_blocks: int, short_data: int, long_blocks: int) -> int:
    header_bytes = 2 if version < 10 else 3
    return short_blocks * short_data + long_blocks * (short_data + 1) - header_bytes


_QR_MAX_BYTES = _qr_byte_capacity(_QR_SPECS[-1][0], *_QR_SPECS[-1][3:6])

_GF_EXP = [1] * 512
_GF_LOG = [0] * 256
_x = 1
for _i in range(1, 256):
    _x <<= 1
    if _x & 0x100:
        _x ^= 0x11D
    _GF_EXP[_i] = _GF_EXP[_i + 255] = _x
    _GF_LOG[_x] = _i


def _gf_mul(a: int, b: int) -> int:
    return 0 if a == 0 or b == 0 else _GF_EXP[_GF_LOG[a] + _GF_LOG[b]]


def _rs_encode(data: Sequence[int], ec_len: int) -> list[int]:
    gen = [1]
    for i in range(ec_len):
        root = _GF_EXP[i]
        nxt = [0] * (len(gen) + 1)
        for j, coef in enumerate(gen):
            nxt[j] ^= coef
            nxt[j + 1] ^= _gf_mul(coef, root)
        gen = nxt
    rem = list(data) + [0] * ec_len
    for i in range(len(data)):
        coef = rem[i]
        if coef != 0:
            for j in range(len(gen)):
                rem[i + j] ^= _gf_mul(gen[j], coef)
    return rem[len(data) :]


def _format_bits(mask: int) -> int:
    # ECC L = 0b01 -> 5-bit data = (01 << 3) | mask
    data = (0b01 << 3) | mask
    rem = data << 10
    for shift in range(4, -1, -1):
        if rem & (1 << (shift + 10)):
            rem ^= 0b10100110111 << shift
    return ((data << 10) | rem) ^ 0b101010000010010


def _version_bits(version: int) -> int:
    rem = version << 12
    for shift in range(5, -1, -1):
        if rem & (1 << (shift + 12)):
            rem ^= 0b1111100100101 << shift
    return (version << 12) | rem


def _build_qr_matrix(payload: str) -> tuple[list[list[bool]], int]:
    raw = payload.encode("utf-8")
    if len(raw) > _QR_MAX_BYTES:
        raise ValueError(f"Dữ liệu vượt dung lượng QR Version 26 ({_QR_MAX_BYTES} byte).")
    version, size, aligns, short_blocks, short_data, long_blocks, block_ec = next(
        spec for spec in _QR_SPECS if len(raw) <= _qr_byte_capacity(spec[0], *spec[3:6])
    )

    bits: list[int] = [0, 1, 0, 0]  # Byte mode
    count_bits = 8 if version < 10 else 16
    for shift in range(count_bits - 1, -1, -1):
        bits.append((len(raw) >> shift) & 1)
    for b in raw:
        for shift in range(7, -1, -1):
            bits.append((b >> shift) & 1)

    block_lengths = [short_data] * short_blocks + [short_data + 1] * long_blocks
    total_data_bytes = sum(block_lengths)
    max_bits = total_data_bytes * 8
    for _ in range(min(4, max_bits - len(bits))):
        bits.append(0)
    while len(bits) % 8:
        bits.append(0)
    codewords = [sum(bits[i + k] << (7 - k) for k in range(8)) for i in range(0, len(bits), 8)]
    pad = (0xEC, 0x11)
    pad_idx = 0
    while len(codewords) < total_data_bytes:
        codewords.append(pad[pad_idx])
        pad_idx ^= 1

    blocks = []
    start = 0
    for length in block_lengths:
        blocks.append(codewords[start : start + length])
        start += length
    ec_blocks = [_rs_encode(blk, block_ec) for blk in blocks]
    stream = [blk[i] for i in range(max(block_lengths)) for blk in blocks if i < len(blk)]
    stream.extend(word for column in zip(*ec_blocks, strict=True) for word in column)

    stream_bits = [(cw >> shift) & 1 for cw in stream for shift in range(7, -1, -1)]
    grid: list[list[bool | None]] = [[None] * size for _ in range(size)]
    fixed = [[False] * size for _ in range(size)]

    def put_fixed(r: int, c: int, val: bool) -> None:
        grid[r][c] = val
        fixed[r][c] = True

    for r0, c0 in ((0, 0), (0, size - 7), (size - 7, 0)):
        for dr in range(-1, 8):
            for dc in range(-1, 8):
                rr, cc = r0 + dr, c0 + dc
                if 0 <= rr < size and 0 <= cc < size:
                    inside = (
                        0 <= dr <= 6
                        and 0 <= dc <= 6
                        and (dr in {0, 6} or dc in {0, 6} or (2 <= dr <= 4 and 2 <= dc <= 4))
                    )
                    put_fixed(rr, cc, inside)

    for i in range(8, size - 8):
        put_fixed(6, i, i % 2 == 0)
        put_fixed(i, 6, i % 2 == 0)

    for ar in aligns:
        for ac in aligns:
            if (ar, ac) in {(6, 6), (6, size - 7), (size - 7, 6)}:
                continue
            for dr in range(-2, 3):
                for dc in range(-2, 3):
                    put_fixed(ar + dr, ac + dc, max(abs(dr), abs(dc)) in {0, 2})

    put_fixed(size - 8, 8, True)
    for i in range(9):
        if not fixed[8][i]:
            put_fixed(8, i, False)
        if not fixed[i][8]:
            put_fixed(i, 8, False)
    for i in range(size - 8, size):
        put_fixed(8, i, False)
        if not fixed[i][8]:
            put_fixed(i, 8, False)

    if version >= 7:
        v_bits = _version_bits(version)
        for i in range(18):
            bit = bool((v_bits >> i) & 1)
            r, c = i // 3, size - 11 + (i % 3)
            put_fixed(r, c, bit)
            put_fixed(c, r, bit)

    coords: list[tuple[int, int]] = []
    col = size - 1
    upward = True
    while col > 0:
        if col == 6:
            col -= 1
        rows = range(size - 1, -1, -1) if upward else range(size)
        for r in rows:
            for dc in (0, -1):
                if not fixed[r][col + dc]:
                    coords.append((r, col + dc))
        upward = not upward
        col -= 2

    mask_fns = (
        lambda r, c: (r + c) % 2 == 0,
        lambda r, c: r % 2 == 0,
        lambda r, c: c % 3 == 0,
        lambda r, c: (r + c) % 3 == 0,
        lambda r, c: ((r // 2) + (c // 3)) % 2 == 0,
        lambda r, c: (r * c) % 2 + (r * c) % 3 == 0,
        lambda r, c: ((r * c) % 2 + (r * c) % 3) % 2 == 0,
        lambda r, c: ((r + c) % 2 + (r * c) % 3) % 2 == 0,
    )

    def apply_mask(mask_id: int) -> list[list[bool]]:
        fn = mask_fns[mask_id]
        mat = [[bool(grid[r][c]) for c in range(size)] for r in range(size)]
        for idx, (r, c) in enumerate(coords):
            raw_bit = bool(stream_bits[idx]) if idx < len(stream_bits) else False
            mat[r][c] = raw_bit ^ fn(r, c)
        fb = _format_bits(mask_id)
        for i in range(15):
            bit = bool((fb >> (14 - i)) & 1)
            # ngang quanh top-left/top-right
            if i < 6:
                mat[8][i] = bit
            elif i == 6:
                mat[8][7] = bit
            elif i == 7:
                mat[8][8] = bit
            elif i == 8:
                mat[7][8] = bit
            else:
                mat[14 - i][8] = bit
            # dọc ở bottom-left & top-right
            if i < 7:
                mat[size - 1 - i][8] = bit
            else:
                mat[8][size - 15 + i] = bit
        return mat

    def penalty(mat: list[list[bool]]) -> int:
        score = 0
        for row in mat:
            run = 1
            for k in range(1, size):
                run = run + 1 if row[k] == row[k - 1] else 1
                if run == 5:
                    score += 3
                elif run > 5:
                    score += 1
        for c in range(size):
            run = 1
            for r in range(1, size):
                run = run + 1 if mat[r][c] == mat[r - 1][c] else 1
                if run == 5:
                    score += 3
                elif run > 5:
                    score += 1
        dark = sum(1 for row in mat for v in row if v)
        score += abs((dark * 100) // (size * size) - 50) // 5 * 10
        return score

    best_mat = min((apply_mask(mid) for mid in range(8)), key=penalty)
    return best_mat, size


def encode_qr_png(payload: str, *, box_size: int = 8, border: int = 4) -> bytes:
    """Sinh ảnh PNG mã QR chuẩn ISO 18004 (ECC L) thuần Python + PIL."""
    if isinstance(box_size, bool) or not isinstance(box_size, int) or box_size < 1:
        raise ValueError("box_size phải là số nguyên >= 1.")
    if isinstance(border, bool) or not isinstance(border, int) or border < 0:
        raise ValueError("border phải là số nguyên >= 0.")
    mat, size = _build_qr_matrix(payload)
    dim = (size + 2 * border) * box_size
    img = Image.new("L", (dim, dim), 255)
    px = img.load()
    assert px is not None
    for r, row in enumerate(mat):
        for c, dark in enumerate(row):
            if not dark:
                continue
            y0, x0 = (r + border) * box_size, (c + border) * box_size
            for dy in range(box_size):
                for dx in range(box_size):
                    px[x0 + dx, y0 + dy] = 0
    out = io.BytesIO()
    img.save(out, format="PNG")
    return out.getvalue()


def _col_ref(col_idx: int, row_idx: int) -> str:
    label = ""
    n = col_idx + 1
    while n > 0:
        n, rem = divmod(n - 1, 26)
        label = chr(65 + rem) + label
    return f"{label}{row_idx}"


_INVALID_XML_CHARS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")
_INVALID_SHEET_CHARS = re.compile(r"[\\/?*\[\]:]")


def _clean_xml_text(text: str) -> str:
    return _INVALID_XML_CHARS.sub("", text)


def _sanitize_sheet_names(raw_names: Sequence[str]) -> list[str]:
    used: set[str] = set()
    cleaned: list[str] = []
    for idx, raw in enumerate(raw_names, 1):
        base = _INVALID_SHEET_CHARS.sub("_", _clean_xml_text(str(raw or ""))).strip(" '")
        if not base:
            base = f"Sheet{idx}"
        candidate = base[:31]
        if candidate.casefold() in used:
            suffix = f"_{idx}"
            candidate = f"{base[: 31 - len(suffix)]}{suffix}"
        counter = 2
        while candidate.casefold() in used:
            suffix = f"_{counter}"
            candidate = f"{base[: 31 - len(suffix)]}{suffix}"
            counter += 1
        used.add(candidate.casefold())
        cleaned.append(candidate)
    return cleaned


def _xlsx_cell_xml(col_idx: int, row_idx: int, val: Any) -> str:
    if val is None:
        return ""
    ref = _col_ref(col_idx, row_idx)
    if isinstance(val, bool):
        return f'<c r="{ref}" t="b"><v>{1 if val else 0}</v></c>'
    if isinstance(val, (int, float)):
        if math.isfinite(val):
            return f'<c r="{ref}"><v>{val}</v></c>'
        return f'<c r="{ref}" t="inlineStr"><is><t></t></is></c>'
    escaped = xml_escape(_clean_xml_text(str(val)))
    space_attr = (
        ' xml:space="preserve"'
        if escaped != escaped.strip() or any(ch in escaped for ch in ("\n", "\r", "\t"))
        else ""
    )
    return f'<c r="{ref}" t="inlineStr"><is><t{space_attr}>{escaped}</t></is></c>'


def build_xlsx_workbook(sheets: Sequence[tuple[str, Sequence[Sequence[Any]]]]) -> bytes:
    """Tạo file OOXML .xlsx thuần Python hỗ trợ nhiều sheet, chuỗi inlineStr và ô số."""
    if not sheets:
        raise ValueError("Cần ít nhất một trang tính (sheet) để tạo workbook XLSX.")
    sheet_names = _sanitize_sheet_names([name for name, _ in sheets])
    sheet_xml_map: dict[str, str] = {}
    sheet_tags: list[str] = []
    wb_rels: list[str] = []
    ct_overrides: list[str] = []

    for idx, (sheet_name, rows) in enumerate(
        zip(sheet_names, [r for _, r in sheets], strict=True), 1
    ):
        sheet_rows: list[str] = []
        for r_idx, row in enumerate(rows, 1):
            cells = "".join(_xlsx_cell_xml(c_idx, r_idx, val) for c_idx, val in enumerate(row))
            sheet_rows.append(f'<row r="{r_idx}">{cells}</row>')
        sheet_xml = (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            f"<sheetData>{''.join(sheet_rows)}</sheetData>"
            "</worksheet>"
        )
        part_path = f"xl/worksheets/sheet{idx}.xml"
        sheet_xml_map[part_path] = sheet_xml
        sheet_tags.append(
            f'<sheet name="{xml_escape(sheet_name)}" sheetId="{idx}" r:id="rId{idx}"/>'
        )
        wb_rels.append(
            f'<Relationship Id="rId{idx}" '
            'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" '
            f'Target="worksheets/sheet{idx}.xml"/>'
        )
        ct_overrides.append(
            f'<Override PartName="/{part_path}" '
            'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        )

    workbook_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        f"<sheets>{''.join(sheet_tags)}</sheets>"
        "</workbook>"
    )
    workbook_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        f"{''.join(wb_rels)}"
        "</Relationships>"
    )
    root_rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
        'Target="xl/workbook.xml"/>'
        "</Relationships>"
    )
    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" '
        'ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/xl/workbook.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        f"{''.join(ct_overrides)}"
        "</Types>"
    )

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", root_rels)
        zf.writestr("xl/workbook.xml", workbook_xml)
        zf.writestr("xl/_rels/workbook.xml.rels", workbook_rels)
        for part_path, xml_text in sheet_xml_map.items():
            zf.writestr(part_path, xml_text)
    return buf.getvalue()


def _build_dapan_xlsx(rows: list[list[str]]) -> bytes:
    """Tạo file XLSX 1 sheet tên 'DapAn', toàn bộ ô kiểu chuỗi inlineStr (không ép ngày)."""
    return build_xlsx_workbook([("DapAn", rows)])


def _rich_node_has_content(node: Any) -> bool:
    if not isinstance(node, dict):
        return False
    node_type = node.get("type")
    if node_type == "text":
        return bool(str(node.get("text") or "").strip())
    if node_type == "mathInline":
        attrs = node.get("attrs")
        return isinstance(attrs, dict) and bool(str(attrs.get("latex") or "").strip())
    if node_type == "image":
        attrs = node.get("attrs")
        return isinstance(attrs, dict) and bool(str(attrs.get("src") or "").strip())
    if node_type == "table":
        return True
    content = node.get("content")
    return isinstance(content, list) and any(_rich_node_has_content(child) for child in content)


def _option_has_content(q: dict[str, Any], idx: int) -> bool:
    raw_options = q.get("options")
    options = raw_options if isinstance(raw_options, list) else []
    if idx < len(options) and isinstance(options[idx], str) and options[idx].strip():
        return True
    raw_option_docs = q.get("optionDocs")
    option_docs = raw_option_docs if isinstance(raw_option_docs, list) else []
    return idx < len(option_docs) and _rich_node_has_content(option_docs[idx])


def _mcq_keys_for_exam(exam_obj: dict[str, Any]) -> list[tuple[int, str]]:
    keys: list[tuple[int, str]] = []
    missing: list[int] = []
    for idx, q in enumerate(exam_obj.get("questions") or [], 1):
        if normalize_question_type(q.get("type")) != "mcq":
            continue
        if q.get("answerKnown") is False:
            missing.append(idx)
            continue
        try:
            ans = saved_answer(q)
        except AIError:
            ans = None
        raw_options = q.get("options")
        options = raw_options if isinstance(raw_options, list) else []
        raw_option_docs = q.get("optionDocs")
        option_docs = raw_option_docs if isinstance(raw_option_docs, list) else []
        opt_len = max(len(options), len(option_docs))
        if type(ans) is not int or not 0 <= ans < opt_len or ans >= 26:
            missing.append(idx)
            continue
        if not _option_has_content(q, ans):
            raise AIError(
                "empty_selected_option",
                f"Câu {idx} đang chọn đáp án {chr(65 + ans)} nhưng phương án bị trống.",
                http_status=400,
            )
        keys.append((idx, chr(65 + ans)))
    if missing:
        raise AIError(
            "missing_answer_key",
            f"Câu {', '.join(map(str, missing))} chưa xác nhận đáp án đúng; "
            "cần chốt đáp án trước khi xuất gói khóa đáp án & QR (không xuất dấu ?).",
            http_status=400,
        )
    if not keys:
        raise AIError(
            "missing_answer_key",
            "Đề chưa có câu trắc nghiệm có đáp án để tạo gói khóa đáp án & QR.",
            http_status=400,
        )
    return keys


def export_tnmaker_pack(payload: dict[str, Any], directory: Path) -> dict[str, Any]:
    """Xuất gói .zip gồm DapAn.xlsx (1 sheet DapAn) + QR PNG chuẩn chung; chặn nếu thiếu đáp án."""
    from mach_backend.local_documents import (
        _plan_variant_units,
        exam_variant,
        variant_section_unit_counts,
    )

    exam = payload.get("exam")
    if not isinstance(exam, dict) or not isinstance(exam.get("questions"), list):
        raise AIError("invalid_exam", "Đề cần danh sách câu hỏi hợp lệ.")

    ids = payload.get("questionIds")
    sections = payload.get("sections")
    if isinstance(sections, list) and sections:
        settings = {"sections": sections}
        count = min(
            6,
            max(
                variant_section_unit_counts(exam["questions"], sections, matrix=exam.get("matrix"))
            ),
        )
    elif isinstance(ids, list) and len(ids) >= 2:
        settings = {"questionIds": ids, "shuffleOptions": bool(payload.get("shuffleOptions"))}
        plan = _plan_variant_units(exam["questions"], ids, matrix=exam.get("matrix"))
        count = min(6, len(plan["units"]))
    else:
        settings = {}
        count = 1

    if settings:
        variant_pairs = [
            (str(101 + offset), exam_variant(exam, {**settings, "offset": offset}))
            for offset in range(count)
        ]
    else:
        variant_pairs = [("101", exam)]

    excel_rows: list[list[str]] = [["MaDe", "Cau", "DapAn"]]
    keys_per_variant: list[tuple[str, list[tuple[int, str]]]] = []
    for code, var_exam in variant_pairs:
        keys = _mcq_keys_for_exam(var_exam)
        keys_per_variant.append((code, keys))
        for q_num, letter in keys:
            excel_rows.append([code, str(q_num), letter])

    is_contiguous = all(
        [q_num for q_num, _ in keys] == list(range(1, len(keys) + 1))
        for _, keys in keys_per_variant
    )
    if is_contiguous:
        qr_format = "V1_contiguous"
        prefix = "KEY|V1|"
        qr_chunks = [
            f"{code}:{''.join(letter for _, letter in keys)}" for code, keys in keys_per_variant
        ]
    else:
        qr_format = "V2_indexed"
        prefix = "KEY|V2|"
        qr_chunks = [
            f"{code}:{','.join(f'{q_num}{letter}' for q_num, letter in keys)}"
            for code, keys in keys_per_variant
        ]
    qr_payload = prefix + "|".join(qr_chunks)
    codes = [code for code, _ in variant_pairs]
    warnings: list[str] = []
    if len(qr_payload.encode("utf-8")) <= _QR_MAX_BYTES:
        qr_files = [("QR_DapAn.png", qr_payload, codes)]
    else:
        warnings.append(
            f"Khóa đáp án vượt dung lượng một QR Version 26 ({_QR_MAX_BYTES} byte). "
            "Đã tách ảnh QR theo từng mã đề. DapAn.xlsx chứa đầy đủ khóa đáp án."
        )
        qr_files = []
        for code, chunk in zip(codes, qr_chunks, strict=True):
            single_payload = prefix + chunk
            if len(single_payload.encode("utf-8")) > _QR_MAX_BYTES:
                raise AIError(
                    "answer_key_qr_too_large",
                    f"Khóa đáp án mã {code} vượt dung lượng QR Version 26 "
                    f"({_QR_MAX_BYTES} byte) ngay cả khi xuất riêng.",
                    http_status=400,
                )
            qr_files.append((f"QR_DapAn_Ma{code}.png", single_payload, [code]))

    xlsx_bytes = _build_dapan_xlsx(excel_rows)
    qr_images = [(filename, encode_qr_png(data)) for filename, data, _ in qr_files]
    qr_metadata = [{"filename": filename, "codes": codes} for filename, _, codes in qr_files]

    directory.mkdir(parents=True, exist_ok=True)
    name = "De_thi_" + str(uuid4()) + ".zip"
    target = directory / name
    with zipfile.ZipFile(target, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("DapAn.xlsx", xlsx_bytes)
        for filename, image in qr_images:
            archive.writestr(filename, image)
        if warnings:
            archive.writestr(
                "QR_DapAn.json",
                json.dumps(
                    {"qrFormat": qr_format, "qrFiles": qr_metadata, "warnings": warnings},
                    ensure_ascii=False,
                    indent=2,
                ),
            )
            archive.writestr("README.txt", "\n".join([*warnings, "", *(f for f, _ in qr_images)]))
    return {
        "filename": name,
        "bytes": target.stat().st_size,
        "url": "/api/exports/" + name,
        "codes": codes,
        "qrPayload": qr_payload,
        "qrFormat": qr_format,
        "qrFiles": qr_metadata,
        "warnings": warnings,
        "label": "Gói khóa đáp án & QR chuẩn chung",
        "formatId": "generic_answer_key_qr_v1",
        "tnmakerVerified": False,
        "note": (
            "Gói gồm DapAn.xlsx (cột MaDe, Cau, DapAn) và mã QR chuẩn chung; "
            "chưa xác minh tương thích trực tiếp với ứng dụng chấm thi bên thứ ba."
        ),
    }
