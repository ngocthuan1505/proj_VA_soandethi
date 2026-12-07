"""Đọc bảng PDF có lớp chữ và cột rõ; chỉ nhận khi tổng câu/điểm khớp."""

import io
import re
import unicodedata
from decimal import Decimal, InvalidOperation
from typing import Any, TypedDict

from pypdf import PdfReader

from mach_backend.ai_contract import AIError
from mach_backend.local_documents import pdf_pages
from mach_backend.matrix_import import checked_matrix, normalized


class PDFRow(TypedDict, total=False):
    topic: str
    type: str
    targets: list[int]
    pointsByLevelQ4: list[int | None]
    pointsByLevel: list[float | None]


_PLACEHOLDER_PATTERNS = (
    re.compile(r"[\ufffd\ue000-\uf8ff\u25a1\u25af]"),
    re.compile(r"(?:[=≠≤≥]\s{2,}(?:\(|$)|[=≠≤≥]\s*$)"),
    re.compile(r"\[\s*\]|\{\s*\}"),
)


def _has_math_placeholder(raw_label: str) -> bool:
    return any(pat.search(raw_label) for pat in _PLACEHOLDER_PATTERNS)


_SUBHEADER_TYPE_TOKEN_RE = re.compile(r"\b(TLN|TNKQ|TN|ĐS|DS|TL)\b")
_INLINE_TYPE_MARKER_RE = re.compile(r"\((TLN|TNKQ|TN|ĐS|DS|TL)\)", re.I)
_TOKEN_TO_QTYPE: dict[str, str] = {
    "TN": "mcq",
    "TNKQ": "mcq",
    "ĐS": "truefalse",
    "DS": "truefalse",
    "TLN": "short",
    "TL": "essay",
}


def _detect_section_type(label: str) -> str | None:
    """Nhận diện dòng tiêu đề phần (Phần I/II/III/IV hoặc A/B) chỉ định dạng câu hỏi."""
    norm = normalized(label)
    if not norm:
        return None
    is_heading = bool(
        re.match(r"^(?:phan\s+(?:[ivx]+|\d+)|[ivx]+\.|[ab]\.)\b", norm)
        or norm
        in {
            "trac nghiem",
            "trac nghiem khach quan",
            "trac nghiem nhieu lua chon",
            "dung sai",
            "trac nghiem dung sai",
            "tra loi ngan",
            "trac nghiem tra loi ngan",
            "tu luan",
        }
    )
    if not is_heading:
        return None
    if any(k in norm for k in ("dung sai", "dung - sai", "dung/sai")):
        return "truefalse"
    if "tra loi ngan" in norm or "tln" in norm.split():
        return "short"
    if "tu luan" in norm:
        return "essay"
    if any(k in norm for k in ("trac nghiem", "nhieu lua chon", "tnkq")):
        return "mcq"
    return None


def _detect_inline_row_type(topic: str) -> str | None:
    match = _INLINE_TYPE_MARKER_RE.search(topic)
    if match:
        return _TOKEN_TO_QTYPE.get(match.group(1).upper())
    return None


def _extract_subheader_level_types(
    line: str, bounds: list[float], first_level_x: int, n_levels: int
) -> list[str | None]:
    level_types: list[str | None] = [None] * n_levels
    for match in _SUBHEADER_TYPE_TOKEN_RE.finditer(line):
        if match.start() < first_level_x - 8:
            continue
        lvl = sum(match.start() > bound for bound in bounds)
        if 0 <= lvl < n_levels:
            level_types[lvl] = _TOKEN_TO_QTYPE.get(match.group(1).upper())
    return level_types


def _is_pdf_subheader_line(line: str) -> bool:
    norm = normalized(line)
    if not norm:
        return True
    if re.search(r"\d+\s*cau", norm):
        return False
    if re.search(r"\b(?:TL|TN|TNKQ|TLN|ĐS|DS)\b", line):
        return True
    tokens = set(norm.split())
    return bool(tokens) and tokens <= {
        "cao",
        "so",
        "cau",
        "diem",
        "muc",
        "do",
        "tt",
        "stt",
        "chu",
        "de",
        "noi",
        "dung",
        "kien",
        "thuc",
        "don",
        "vi",
        "loai",
        "ti",
        "le",
        "%",
    }


def _row_points_complete(row: PDFRow) -> bool:
    targets = row.get("targets", [])
    if not any(targets):
        return False
    q4 = row.get("pointsByLevelQ4", [])
    dec = row.get("pointsByLevel", [])
    for idx, n in enumerate(targets):
        if not n:
            continue
        has_q4 = idx < len(q4) and q4[idx] is not None
        has_dec = idx < len(dec) and dec[idx] is not None
        if not has_q4 and not has_dec:
            return False
    return True


def _nfc_preserve_columns(line: str) -> str:
    """Chuẩn hóa NFD sang NFC theo từng cụm chữ nhưng giữ nguyên cột bằng khoảng trắng bù."""
    out: list[str] = []
    for part in re.split(r"(\s{2,})", line):
        if not part or part.isspace():
            out.append(part)
            continue
        nfc = unicodedata.normalize("NFC", part)
        pad = len(part) - len(nfc)
        out.append(nfc + (" " * pad if pad > 0 else ""))
    return "".join(out)


def read_pdf_matrix(data):
    try:
        raw_pages = pdf_pages(data)
    except Exception:
        return None
    pages = [
        {**p, "text": unicodedata.normalize("NFC", str(p.get("text") or ""))} for p in raw_pages
    ]
    if len(pages) > 12:
        return None
    try:
        reader = PdfReader(io.BytesIO(data), strict=True)
    except Exception:
        try:
            reader = PdfReader(io.BytesIO(data), strict=False)
        except Exception:
            return None
    if getattr(reader, "is_encrypted", False):
        try:
            if reader.decrypt("") == 0:
                return None
        except Exception:
            return None
    metadata: dict[str, Any] = {}
    total: list[int] | None = None
    active_starts: list[int] | None = None
    active_bounds: list[float] | None = None
    active_topic_start: int | None = None
    active_level_types: list[str | None] = []
    body_entries: list[dict[str, Any]] = []
    warnings: list[dict[str, Any]] = []
    seen_placeholder_warning = False

    for page in reader.pages:
        try:
            layout = str(page.extract_text(extraction_mode="layout") or "")
        except Exception:
            return None
        if len(layout) > 40000:
            return None
        layout = "\n".join(_nfc_preserve_columns(line) for line in layout.splitlines())
        if re.search(r"II\s*\.\s*ĐẶC TẢ", layout, re.I):
            layout = re.split(r"II\s*\.\s*ĐẶC TẢ", layout, maxsplit=1, flags=re.I)[0]

        lines = layout.splitlines()
        header_idx = next(
            (i for i, line in enumerate(lines) if "Nhận biết" in line and "Thông hiểu" in line),
            None,
        )
        if header_idx is not None:
            header = lines[header_idx]
            levels = list(re.finditer(r"Nhận biết|Thông hiểu|Vận dụng(?:\s+cao)?", header))
            norm_header = normalized(header)
            if len(levels) not in (3, 4) or not any(
                k in norm_header for k in ("noi dung", "chu de", "don vi kien thuc")
            ):
                continue
            active_starts = [m.start() for m in levels]
            active_topic_start = None
            chapter_header = re.search(r"\bChương/?", header[: active_starts[0]], re.I)
            unit_header = re.search(r"\bNội dung\b", header[: active_starts[0]], re.I)
            if chapter_header and unit_header and unit_header.start() - chapter_header.end() >= 6:
                active_topic_start = (chapter_header.end() + unit_header.start() + 1) // 2
            active_bounds = [
                (active_starts[i] + active_starts[i + 1]) / 2 for i in range(len(active_starts) - 1)
            ]
            active_level_types = [None] * len(active_starts)
            scan_start = header_idx + 1
            while scan_start < len(lines) and scan_start <= header_idx + 2:
                if _is_pdf_subheader_line(lines[scan_start]):
                    found_types = _extract_subheader_level_types(
                        lines[scan_start], active_bounds, active_starts[0], len(active_starts)
                    )
                    for idx_t, t_val in enumerate(found_types):
                        if t_val is not None:
                            active_level_types[idx_t] = t_val
                    scan_start += 1
                else:
                    break
        elif active_starts is not None and active_bounds is not None:
            scan_start = 0
        else:
            continue

        assert active_starts is not None and active_bounds is not None
        first_level_x = active_starts[0]
        last_level_x = active_starts[-1]

        for line in lines[scan_start:]:
            if not line.strip():
                continue
            counts = list(re.finditer(r"(\d+)\s+câu", line, re.I))
            points = list(re.finditer(r"\(([\d,.]+)\s*điểm\)", line, re.I))
            level_matches = [
                m.start() for m in (*counts, *points) if m.start() >= first_level_x - 8
            ]
            if level_matches:
                cutoff = min(level_matches)
            else:
                # Dòng chữ thuần (tiêu đề hoặc toán học xuống dòng): không cắt cột/công thức.
                trailing_pct = re.search(r"\s+\d+(?:[,.]\d+)?\s*%\s*$", line)
                if trailing_pct and trailing_pct.start() >= last_level_x:
                    cutoff = trailing_pct.start()
                else:
                    cutoff = len(line)
            raw_label = line[:cutoff]
            label = " ".join(raw_label.split())
            if active_topic_start is not None and normalized(label) not in {
                "tong",
                "tong cong",
                "tong so",
                "total",
            }:
                # Tên chương ở ô gộp không phải phần tiếp theo của tên đơn vị kiến thức.
                if (
                    active_topic_start < len(raw_label)
                    and not raw_label[active_topic_start - 1].isspace()
                ):
                    raw_label = re.sub(r"^\S+", "", raw_label[active_topic_start:])
                else:
                    raw_label = raw_label[active_topic_start:]
                label = " ".join(raw_label.split())
            if not seen_placeholder_warning and _has_math_placeholder(raw_label):
                seen_placeholder_warning = True
                warnings.append(
                    {
                        "code": "pdf_math_font_placeholder",
                        "message": (
                            "Phát hiện ký hiệu hoặc khoảng trống công thức có thể bị thiếu do font "
                            "toán/vector trong PDF; hãy đối chiếu lại với bản gốc."
                        ),
                    }
                )
            body_entries.append(
                {
                    "label": label,
                    "raw_label": raw_label,
                    "line": line,
                    "counts": counts,
                    "points": points,
                    "bounds": active_bounds,
                    "first_level_x": first_level_x,
                    "level_count": len(active_starts),
                    "level_types": list(active_level_types),
                }
            )

    rows: list[PDFRow] = []
    pending: PDFRow | None = None
    pre_label_parts: list[str] = []
    active_section_type: str | None = None

    for idx, entry in enumerate(body_entries):
        label = entry["label"]
        line = entry["line"]
        counts = entry["counts"]
        points = entry["points"]
        bounds = entry["bounds"]
        first_level_x = entry["first_level_x"]
        n_levels = entry["level_count"]
        level_types: list[str | None] = entry["level_types"]

        if normalized(label) in {"tong", "tong cong", "tong so", "total"}:
            total_counts = list(re.finditer(r"(\d+)\s*[Cc]âu", line))
            if len(total_counts) not in {n_levels, n_levels + 1}:
                return None
            total = [int(m[1]) for m in total_counts]
            break

        if not counts and not points and label:
            section_kind = _detect_section_type(label)
            if section_kind is not None:
                if pending is not None and _row_points_complete(pending):
                    rows.append(pending)
                    pending = None
                active_section_type = section_kind
                pre_label_parts = []
                continue

        if counts:
            if pending is not None:
                rows.append(pending)
            topic_parts = [*pre_label_parts, label]
            pre_label_parts = []
            topic = " ".join(p for p in topic_parts if p).strip()
            targets_init = [0] * n_levels
            for match in counts:
                level = sum(match.start() > bound for bound in bounds)
                if match.start() < first_level_x - 8 or targets_init[level]:
                    return None
                targets_init[level] = int(match[1])
            populated_types = {
                level_types[lvl]
                for lvl, cnt in enumerate(targets_init)
                if cnt > 0 and lvl < len(level_types) and level_types[lvl] is not None
            }
            all_col_types = {t for t in level_types if t is not None}
            row_type = (
                _detect_inline_row_type(topic)
                or active_section_type
                or (next(iter(populated_types)) if len(populated_types) == 1 else None)
                or (next(iter(all_col_types)) if len(all_col_types) == 1 else None)
                or "essay"
            )
            pending = {
                "topic": topic,
                "type": row_type,
                "targets": targets_init,
                "pointsByLevelQ4": [None] * n_levels,
            }
        elif label and not label.startswith(("Tỉ lệ", "Mức độ")):
            if re.fullmatch(r"(?:Trang\s*)?\d+", label, re.I):
                continue
            if pending is None:
                pre_label_parts.append(label)
            elif not points and _row_points_complete(pending):
                next_count_entry = next(
                    (
                        e
                        for e in body_entries[idx + 1 :]
                        if e["counts"]
                        or normalized(e["label"]) in {"tong", "tong cong", "tong so", "total"}
                    ),
                    None,
                )
                starts_new = bool(re.match(r"^(?:Chủ đề|Chương|Bài|Phần|\d+[.)])\s", label, re.I))
                if next_count_entry is not None and (not next_count_entry["label"] or starts_new):
                    rows.append(pending)
                    pending = None
                    pre_label_parts.append(label)
                else:
                    pending["topic"] = (pending["topic"] + " " + label).strip()
            else:
                pending["topic"] = (pending["topic"] + " " + label).strip()

        for match in points:
            level = sum(match.start() > bound for bound in bounds)
            if pending is None or not pending["targets"][level]:
                return None
            try:
                total_cell = Decimal(match[1].replace(",", "."))
                per_q = total_cell / Decimal(pending["targets"][level])
                if per_q <= 0:
                    return None
                scaled_q4 = per_q * Decimal("4")
                scaled_p100 = per_q * Decimal("100")
            except (InvalidOperation, ZeroDivisionError):
                return None
            if scaled_q4 == scaled_q4.to_integral_value():
                if pending.get("pointsByLevel") is not None:
                    dec_list = pending["pointsByLevel"]
                    if dec_list[level] is not None or pending["pointsByLevelQ4"][level] is not None:
                        return None
                    dec_list[level] = round(float(per_q), 2)
                else:
                    if pending["pointsByLevelQ4"][level] is not None:
                        return None
                    pending["pointsByLevelQ4"][level] = int(scaled_q4)
            elif scaled_p100 == scaled_p100.to_integral_value() and Decimal(
                "0.05"
            ) <= per_q <= Decimal("10"):
                dec_list = pending.setdefault("pointsByLevel", [None] * n_levels)
                if dec_list[level] is not None or pending["pointsByLevelQ4"][level] is not None:
                    return None
                dec_list[level] = round(float(per_q), 2)
            else:
                return None

    if pending is not None:
        rows.append(pending)

    for row in rows:
        if "pointsByLevel" in row:
            q4_vals = row.pop("pointsByLevelQ4", [])
            dec_vals = row["pointsByLevel"]
            merged_dec: list[float | None] = []
            for q4_v, dec_v in zip(q4_vals, dec_vals, strict=True):
                if dec_v is not None:
                    merged_dec.append(dec_v)
                elif q4_v is not None:
                    merged_dec.append(q4_v / 4)
                else:
                    merged_dec.append(None)
            row["pointsByLevel"] = merged_dec

    if not total or not rows:
        return None
    n_levels = len(rows[0]["targets"])
    if any(len(r["targets"]) != n_levels for r in rows):
        return None
    col_sums = [sum(r["targets"][i] for r in rows) for i in range(n_levels)]
    if col_sums != total[:n_levels]:
        return None
    if len(total) == n_levels + 1 and sum(total[:n_levels]) != total[n_levels]:
        return None

    for r in rows:
        if not r["topic"]:
            return None
        pts_list = r.get("pointsByLevel") or r.get("pointsByLevelQ4") or []
        if any(n and p is None for n, p in zip(r["targets"], pts_list, strict=True)):
            return None
        if n_levels == 3:
            pts_list.append(None)

    text = "\n".join(p["text"] for p in pages)
    minutes = re.search(r"thoi gian.*?(\d+)\s*phut", normalized(text))
    if minutes:
        metadata["minutes"] = int(minutes[1])
    if re.search(r"TUYỂN SINH.*LỚP\s*10", text, re.I):
        metadata.update(
            subject="Toán" if re.search(r"môn\s*:?\s*toán\b", text, re.I) else "",
            grade="9",
            title="Đề thi tuyển sinh lớp 10",
        )
    notes = (
        "Đọc bảng ma trận có lớp chữ tại máy; đối chiếu tên chủ đề/ký "
        "hiệu với PDF gốc. Không cộng lặp phần đặc tả. Tổng câu và điểm "
        "đã khớp."
    )
    if warnings:
        notes += " " + warnings[0]["message"]
    try:
        checked = checked_matrix({"matrix": rows, "notes": notes})
    except AIError:
        return None
    return {
        **checked,
        "metadata": metadata,
        **({"warnings": warnings, "manualEditSuggested": True} if warnings else {}),
    }
