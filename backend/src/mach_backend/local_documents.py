"""Nhập nguồn văn bản và xuất bản đề local, không gọi dịch vụ bên ngoài."""

import base64
import binascii
import html
import io
import json
import logging
import os
import posixpath
import re
import shutil
import subprocess
import tempfile
import unicodedata
import zipfile
from copy import deepcopy
from pathlib import Path
from typing import Any, NotRequired, TypedDict
from uuid import uuid4
from xml.etree import ElementTree as ET

from pypdf import PdfReader, apply_configuration
from pypdf.errors import LimitReachedError, PyPdfError

from mach_backend.ai_contract import AIError, strip_option_label_prefix
from mach_backend.ai_questions import (
    resolve_independent_verdict,
    saved_answer,
    saved_answer_label,
)
from mach_backend.ai_router import attach_error_diagnostic
from mach_backend.exam_analytics import exam_choice_groups
from mach_backend.exam_paper_format import (
    build_exam_parts_plan,
    build_teacher_answer_summary,
    effective_page_geometry,
    essay_blank_line_count,
    question_points_value,
    resolve_exam_paper_config,
    student_identity_lines,
)
from mach_backend.export_assets import chrome_render_slot, headless_browser_args, render_assets
from mach_backend.export_preflight import audit_export_preflight
from mach_backend.matrix_import import validate_raster
from mach_backend.page_geometry import page_geometry
from mach_backend.presentation import PRESENTATION_CONTROLS, PRESENTATION_CSS, PRESENTATION_SCRIPT
from mach_backend.word_export import (
    DRAFT_BANNER_TITLE,
    build_choice_track_plan,
    build_passages_catalog,
    cell_span_value,
    choose_mcq_columns,
    export_docx,
    export_inputs,
    field_document,
    format_draft_warning,
    format_option_verdict_text,
    format_points_vi,
    header_font_sizes,
    heading_level,
    image_bytes_transformed,
    inline_code_parts,
    match_question_warnings,
    math_parts,
    math_tokens,
    node_attrs,
    normalize_draft_warnings,
    normalize_text_mark_attrs,
    ordered_list_start,
    recipient_line,
    resolve_linked_data_labels,
    resolve_question_passage,
    solution_document,
    solution_step_fields,
    uppercase_outside_math,
    uses_table,
    watermark_image_bytes,
)
from mach_backend.word_math_read import M, paragraph_text

MAX_DOCUMENT = 15 * 1024 * 1024
W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
DRAWING = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
PRESENTATION = "{http://schemas.openxmlformats.org/presentationml/2006/main}"
OFFICE_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
PACKAGE_REL = "{http://schemas.openxmlformats.org/package/2006/relationships}"
SLIDE_PART = re.compile(r"ppt/slides/slide\d+\.xml")
_PAGE_LABEL_PREFIX_RE = re.compile(r"(?i)\b(?:trang|tr|pages?|pp?)\s*\.?\s*")
_PAGE_RANGE_JOIN_RE = re.compile(r"(?i)\s*(?:đến|tới|to)\s*")
_MAX_UNBOUNDED_PAGE_SPAN = 1000


def parse_page_range(raw: Any, *, max_page: int | None = None) -> list[int]:
    """Chuẩn hóa phạm vi trang ('tr. 12–18', '2-4, 7', int hoặc list) thành danh sách tăng dần."""
    if raw is None or isinstance(raw, bool):
        return []
    if max_page is not None and max_page < 1:
        return []

    pages: set[int] = set()

    def _add_page(num: int) -> None:
        if num >= 1 and (max_page is None or num <= max_page):
            pages.add(num)

    def _add_span(start: int, end: int) -> None:
        if start > end:
            return
        lo = max(1, start)
        hi = min(end, max_page) if max_page is not None else min(end, lo + _MAX_UNBOUNDED_PAGE_SPAN)
        if lo <= hi:
            pages.update(range(lo, hi + 1))

    if isinstance(raw, int):
        _add_page(raw)
        return sorted(pages)

    if isinstance(raw, float):
        if raw.is_integer():
            _add_page(int(raw))
        return sorted(pages)

    if isinstance(raw, (list, tuple, set)):
        for item in raw:
            pages.update(parse_page_range(item, max_page=max_page))
        return sorted(pages)

    if isinstance(raw, str):
        cleaned = raw.strip()
        if not cleaned:
            return []
        cleaned = cleaned.replace("–", "-").replace("—", "-").replace("−", "-")
        cleaned = _PAGE_LABEL_PREFIX_RE.sub(" ", cleaned)
        cleaned = _PAGE_RANGE_JOIN_RE.sub("-", cleaned)
        cleaned = cleaned.replace(";", ",").replace("|", ",")
        for part in cleaned.split(","):
            token = part.strip()
            if not token:
                continue
            range_match = re.fullmatch(r"(\d+)\s*-\s*(\d+)", token)
            if range_match:
                _add_span(int(range_match.group(1)), int(range_match.group(2)))
                continue
            if token.isdigit():
                _add_page(int(token))
        return sorted(pages)

    return []


class _PdfWhitespaceFilter(logging.Filter):
    def filter(self, record):
        # Chỉ bỏ cảnh báo khoảng trắng vô hại; giữ lỗi/cảnh báo PDF khác.
        return not str(record.msg).startswith("Superfluous whitespace found in object header")


logging.getLogger("pypdf._reader").addFilter(_PdfWhitespaceFilter())


class Page(TypedDict):
    number: int
    text: str
    title: NotRequired[str]
    needsOCR: NotRequired[bool]
    optionMarks: NotRequired[list[dict[str, Any]]]


def pdf_pages(data):
    if not data.startswith(b"%PDF-"):
        raise AIError("invalid_document", "Nội dung tệp không phải PDF.")
    try:
        with apply_configuration(
            maximum_declared_stream_length=8_000_000,
            zlib_maximum_output_length=8_000_000,
            array_based_stream_maximum_output_length=8_000_000,
            lzw_maximum_output_length=8_000_000,
            run_length_maximum_output_length=8_000_000,
            brotli_maximum_output_length=8_000_000,
            jbig2_maximum_output_length=8_000_000,
            image_maximum_buffer_size=8_000_000,
            stream_decoding_work_maximum_length=16_000_000,
        ):
            reader = PdfReader(io.BytesIO(data), strict=True, xref_stream_maximum_entries=100000)
            if reader.is_encrypted and reader.decrypt("") == 0:
                raise AIError(
                    "encrypted_document",
                    "PDF có mật khẩu. Hãy mở và lưu bản không khóa trước khi nhập.",
                )
            if not 1 <= len(reader.pages) <= 100:
                raise AIError("document_limit", "Chọn PDF từ1đến100trang; hãy tách tệp lớn.")
            pages, size = [], 0
            for number, page in enumerate(reader.pages, 1):
                contents = page.get_contents()
                if contents is not None and len(contents.get_data()) > 8_000_000:
                    raise AIError(
                        "document_limit", "Trang PDF quá phức tạp; hãy tách hoặc làm nhẹ tệp."
                    )
                text = page.extract_text() or ""
                size += len(text)
                if size > 200000:
                    raise AIError(
                        "document_limit",
                        "Văn bản vượt200.000ký tự. Tách phần cần dùng trước khi nhập.",
                    )
                pages.append({"number": number, "text": text, "needsOCR": not bool(text.strip())})
            return pages
    except AIError:
        raise
    except LimitReachedError:
        raise AIError("document_limit", "Trang quá phức tạp. Hãy chọn ít trang hơn.") from None
    except (PyPdfError, ValueError, OSError, RecursionError):
        raise AIError(
            "invalid_document", "Không đọc được PDF hoặc tệp quá phức tạp. Hãy lưu lại PDF rồi thử."
        ) from None


def xlsx_pages(data: bytes) -> list[Page]:
    """Đọc workbook Excel thành các trang văn bản theo từng worksheet, không thực thi macro."""

    def local_name(element: ET.Element) -> str:
        return element.tag.rsplit("}", 1)[-1]

    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            names = set(archive.namelist())
            if "xl/workbook.xml" not in names:
                raise ValueError
            if sum(info.file_size for info in archive.infolist()) > MAX_DOCUMENT:
                raise AIError("document_limit", "Workbook giải nén vượt giới hạn 15 MB.")
            strings: list[str] = []
            if "xl/sharedStrings.xml" in names:
                root = ET.fromstring(archive.read("xl/sharedStrings.xml"))
                strings = [
                    "".join(part.text or "" for part in item.iter() if local_name(part) == "t")
                    for item in root.iter()
                    if local_name(item) == "si"
                ]
            workbook = ET.fromstring(archive.read("xl/workbook.xml"))
            relations = ET.fromstring(archive.read("xl/_rels/workbook.xml.rels"))
            targets = {
                item.attrib["Id"]: item.attrib["Target"]
                for item in relations
                if item.get("TargetMode") != "External"
            }
            pages: list[Page] = []
            total_chars = 0
            sheets = [item for item in workbook.iter() if local_name(item) == "sheet"]
            if not 1 <= len(sheets) <= 100:
                raise AIError("document_limit", "Workbook cần có từ 1 đến 100 trang tính.")
            for number, sheet in enumerate(sheets, 1):
                relation_id = next(
                    (value for key, value in sheet.attrib.items() if key.endswith("}id")), None
                )
                target = targets.get(relation_id or "")
                if not target:
                    continue
                part = posixpath.normpath(
                    target.lstrip("/") if target.startswith("/") else "xl/" + target
                )
                if not part.startswith("xl/worksheets/") or part not in names:
                    continue
                root = ET.fromstring(archive.read(part))
                rows: list[str] = []
                for row in root.iter():
                    if local_name(row) != "row":
                        continue
                    values: list[str] = []
                    for cell in row.iter():
                        if local_name(cell) != "c":
                            continue
                        value = next((item for item in cell if local_name(item) == "v"), None)
                        inline = next((item for item in cell if local_name(item) == "is"), None)
                        raw = "" if value is None else value.text or ""
                        if cell.get("t") == "s" and raw.isdigit():
                            index = int(raw)
                            raw = strings[index] if index < len(strings) else ""
                        elif inline is not None:
                            raw = "".join(
                                text.text or "" for text in inline.iter() if local_name(text) == "t"
                            )
                        values.append(raw.strip())
                    while values and not values[-1]:
                        values.pop()
                    if values and any(values):
                        rows.append("\t".join(values))
                text = "\n".join(rows)
                total_chars += len(text)
                if total_chars > 200000:
                    raise AIError(
                        "document_limit",
                        "Workbook vượt 200.000 ký tự. Chia nhỏ tệp trước khi nhập.",
                    )
                pages.append(
                    {
                        "number": number,
                        "title": str(sheet.get("name") or f"Trang tính {number}"),
                        "text": text,
                    }
                )
            return pages
    except AIError:
        raise
    except (zipfile.BadZipFile, ET.ParseError, KeyError, ValueError, OSError):
        raise AIError("invalid_document", "Không đọc được workbook Excel (.xlsx).") from None


def pptx_slides(archive):
    manifest = "ppt/presentation.xml"
    if manifest not in archive.namelist():
        # Một số gói cũ chỉ chứa phần văn bản các slide, không có thứ tự trình chiếu.
        slides = [
            (int(Path(name).stem.removeprefix("slide")), name)
            for name in archive.namelist()
            if SLIDE_PART.fullmatch(name)
        ]
        return sorted(slides)

    relationships = "ppt/_rels/presentation.xml.rels"
    if sum(archive.getinfo(name).file_size for name in (manifest, relationships)) > MAX_DOCUMENT:
        raise ValueError
    relation_xml = ET.fromstring(archive.read(relationships))
    targets = {
        item.attrib["Id"]: item.attrib["Target"]
        for item in relation_xml.findall(PACKAGE_REL + "Relationship")
        if item.get("TargetMode", "Internal") == "Internal"
        and item.get("Type") == OFFICE_REL + "/slide"
    }
    presentation = ET.fromstring(archive.read(manifest))
    slides = []
    path = f"{PRESENTATION}sldIdLst/{PRESENTATION}sldId"
    for position, slide in enumerate(presentation.findall(path), 1):
        target = targets[slide.attrib[f"{{{OFFICE_REL}}}id"]]
        name = posixpath.normpath(target.lstrip("/") if target.startswith("/") else "ppt/" + target)
        if not SLIDE_PART.fullmatch(name):
            raise ValueError
        slides.append((position, name))
    return slides


def _count_docx_images_outside_objects(node: ET.Element) -> int:
    """Đếm số ảnh nhúng (`a:blip`, `w:pict`) nằm ngoài `<w:object>` của OLE/MathType."""
    if node.tag == W + "object":
        return 0
    if node.tag in {DRAWING + "blip", W + "pict"}:
        return 1
    return sum(_count_docx_images_outside_objects(child) for child in node)


def _extract_zip_warnings(ext: str, slide_roots: list[tuple[int, ET.Element, str]]) -> list[dict]:
    warnings: list[dict] = []
    if ext == ".docx":
        ole_count = sum(
            1
            for _, root, _ in slide_roots
            for obj in root.iter(W + "object")
            if any(
                "Equation" in str(el.attrib) or el.tag.endswith("OLEObject") for el in obj.iter()
            )
        )
        if ole_count:
            warnings.append(
                {
                    "code": "mathtype_ole_formulas",
                    "count": ole_count,
                    "message": (
                        f"Phát hiện {ole_count} công thức MathType OLE (Equation.DSMT4) dạng đối "
                        "tượng nhúng nên chữ đọc trực tiếp có thể thiếu; "
                        "hãy kiểm tra hoặc dùng OCR ảnh."
                    ),
                }
            )
        img_count = sum(_count_docx_images_outside_objects(root) for _, root, _ in slide_roots)
        if img_count:
            warnings.append(
                {
                    "code": "docx_embedded_images_skipped",
                    "count": img_count,
                    "message": (
                        f"Tệp Word có {img_count} ảnh nhúng chưa tự đưa vào văn bản nguồn; "
                        "hệ thống đã giữ chữ, bảng và công thức OMML — "
                        "thầy cô có thể chèn ảnh riêng nếu cần."
                    ),
                }
            )
    elif ext == ".pptx":
        image_only_slides = [
            number
            for number, root, text in slide_roots
            if not text.strip()
            and any(el.tag in {PRESENTATION + "pic", DRAWING + "blip"} for el in root.iter())
        ]
        if image_only_slides:
            warnings.append(
                {
                    "code": "image_only_slides",
                    "slides": image_only_slides,
                    "message": (
                        "Slide chỉ có ảnh, không đọc được chữ trực tiếp: "
                        + ", ".join(str(number) for number in image_only_slides)
                        + ". Hãy đối chiếu bản gốc hoặc đọc bằng OCR."
                    ),
                }
            )
    return warnings


_RunMark = tuple[bool, bool, bool, str | None]
_DOCX_TABLE_CHOICE_CELL_RE = re.compile(r"^(?:[A-F][.)]\s*|[a-d][.)]\s*|(?:Câu|Bài)\s+\d+\b)")
_DOCX_OPTION_LABEL_RE = re.compile(r"(?:^|\n[^\S\r\n]*|\t+|[^\S\r\n]{2,})\*?([A-F])[.)]")


def _docx_rpr_mark(r_pr: ET.Element | None) -> _RunMark | None:
    """Đọc định dạng `<w:rPr>` dùng để nhận diện phương án được đánh dấu trong DOCX."""
    if r_pr is None:
        return None
    underline = False
    u_el = r_pr.find(W + "u")
    if u_el is not None:
        u_raw = u_el.get(W + "val")
        u_val = "single" if u_raw is None else u_raw.strip().lower()
        if u_val and u_val != "none":
            underline = True

    bold = False
    b_el = r_pr.find(W + "b")
    if b_el is not None:
        b_val = b_el.get(W + "val")
        if b_val is None or b_val.strip().lower() not in {"", "0", "false", "off"}:
            bold = True

    highlight = False
    hl_el = r_pr.find(W + "highlight")
    if hl_el is not None:
        hl_val = (hl_el.get(W + "val") or "").strip().lower()
        if hl_val and hl_val != "none":
            highlight = True
    if not highlight:
        shd_el = r_pr.find(W + "shd")
        if shd_el is not None:
            shd_val = (shd_el.get(W + "val") or "").strip().lower()
            shd_fill = (shd_el.get(W + "fill") or "").strip().lstrip("#").lower()
            if (shd_fill and shd_fill not in {"auto", "ffffff"}) or (
                shd_val and shd_val not in {"nil", "none", "clear"}
            ):
                highlight = True

    color: str | None = None
    color_el = r_pr.find(W + "color")
    if color_el is not None:
        c_val = (color_el.get(W + "val") or "").strip().lstrip("#").upper()
        if c_val and c_val not in {"AUTO", "000000"}:
            color = c_val

    if not (underline or bold or highlight or color):
        return None
    return (underline, bold, highlight, color)


def _docx_paragraph_segments_with_marks(
    node: ET.Element,
    active_mark: _RunMark | None = None,
) -> tuple[list[str], list[list[_RunMark | None]]]:
    """Tách đoạn Word theo ngắt trang và giữ ánh xạ định dạng theo từng ký tự."""
    if node.tag == M + "oMath":
        txt = paragraph_text(node)
        return [txt], [[None] * len(txt)]
    if node.tag == M + "oMathPara":
        parts_text = [""]
        parts_marks: list[list[_RunMark | None]] = [[]]
        for child in node:
            child_texts, child_marks = _docx_paragraph_segments_with_marks(child, active_mark)
            first_txt, first_mks = child_texts[0], child_marks[0]
            if first_txt:
                if parts_text[-1] and child.tag == M + "oMath" and parts_text[-1].endswith("$"):
                    parts_text[-1] += "\n" + first_txt
                    parts_marks[-1].append(None)
                    parts_marks[-1].extend(first_mks)
                elif parts_text[-1].endswith("$") and first_txt.startswith("$"):
                    parts_text[-1] += " " + first_txt
                    parts_marks[-1].append(None)
                    parts_marks[-1].extend(first_mks)
                else:
                    parts_text[-1] += first_txt
                    parts_marks[-1].extend(first_mks)
            if len(child_texts) > 1:
                parts_text.extend(child_texts[1:])
                parts_marks.extend(child_marks[1:])
        return parts_text, parts_marks
    if node.tag in {W + "del", W + "delText"}:
        return [""], [[]]
    if node.tag in {W + "t", M + "t"}:
        txt = node.text or ""
        return [txt], [[active_mark] * len(txt)]
    if node.tag == W + "br":
        if node.get(W + "type") == "page":
            return ["", ""], [[], []]
        return ["\n"], [[None]]
    if node.tag == W + "cr":
        return ["\n"], [[None]]
    if node.tag == W + "lastRenderedPageBreak":
        return ["", ""], [[], []]
    if node.tag == W + "tab":
        return ["\t"], [[None]]
    current_mark = _docx_rpr_mark(node.find(W + "rPr")) if node.tag == W + "r" else active_mark
    parts_text = [""]
    parts_marks: list[list[_RunMark | None]] = [[]]
    for child in node:
        child_texts, child_marks = _docx_paragraph_segments_with_marks(child, current_mark)
        first_txt, first_mks = child_texts[0], child_marks[0]
        if first_txt:
            if parts_text[-1].endswith("$") and first_txt.startswith("$"):
                parts_text[-1] += " " + first_txt
                parts_marks[-1].append(None)
                parts_marks[-1].extend(first_mks)
            else:
                parts_text[-1] += first_txt
                parts_marks[-1].extend(first_mks)
        if len(child_texts) > 1:
            parts_text.extend(child_texts[1:])
            parts_marks.extend(child_marks[1:])
    return parts_text, parts_marks


def _docx_paragraph_segments(node: ET.Element) -> list[str]:
    """Tách đoạn Word theo ngắt trang `w:br[@w:type='page']` hoặc `w:lastRenderedPageBreak`."""
    return _docx_paragraph_segments_with_marks(node)[0]


def _strip_text_marks(text: str, marks: list[_RunMark | None]) -> tuple[str, list[_RunMark | None]]:
    if not text:
        return "", []
    start = 0
    end = len(text)
    while start < end and text[start].isspace():
        start += 1
    while end > start and text[end - 1].isspace():
        end -= 1
    return text[start:end], marks[start:end]


def _join_text_marks(
    items: list[tuple[str, list[_RunMark | None]]], sep: str
) -> tuple[str, list[_RunMark | None]]:
    if not items:
        return "", []
    out_text: list[str] = []
    out_marks: list[_RunMark | None] = []
    sep_marks: list[_RunMark | None] = [None] * len(sep)
    for idx, (txt, mks) in enumerate(items):
        if idx > 0 and sep:
            out_text.append(sep)
            out_marks.extend(sep_marks)
        out_text.append(txt)
        out_marks.extend(mks)
    return "".join(out_text), out_marks


def _escape_markdown_table_pipes_with_marks(
    cell: str, marks: list[_RunMark | None]
) -> tuple[str, list[_RunMark | None]]:
    """Escape dấu `|` ngoài vùng toán thành `\\|` trong hàng bảng Markdown."""
    if "|" not in cell:
        return cell, marks
    out_chars: list[str] = []
    out_marks: list[_RunMark | None] = []
    i = 0
    n = len(cell)
    math_delim: str | None = None
    while i < n:
        ch = cell[i]
        if ch == "\\":
            pair = cell[i : i + 2]
            if pair in {r"\(", r"\["} and math_delim is None:
                math_delim = r"\)" if pair == r"\(" else r"\]"
            elif pair in {r"\)", r"\]"} and math_delim == pair:
                math_delim = None
            step = 2 if i + 1 < n else 1
            out_chars.append(cell[i : i + step])
            out_marks.extend(marks[i : i + step])
            i += step
            continue
        if cell[i : i + 2] == "$$":
            if math_delim is None:
                math_delim = "$$"
            elif math_delim == "$$":
                math_delim = None
            out_chars.append("$$")
            out_marks.extend(marks[i : i + 2])
            i += 2
            continue
        if ch == "$":
            if math_delim is None:
                math_delim = "$"
            elif math_delim == "$":
                math_delim = None
            out_chars.append("$")
            out_marks.append(marks[i])
            i += 1
            continue
        if ch == "|" and math_delim is None:
            out_chars.append(r"\|")
            out_marks.extend([None, marks[i]])
        else:
            out_chars.append(ch)
            out_marks.append(marks[i])
        i += 1
    return "".join(out_chars), out_marks


def _docx_normalize_cell_line_with_marks(
    text: str, marks: list[_RunMark | None]
) -> tuple[str, list[_RunMark | None]]:
    text, marks = _strip_text_marks(text, marks)
    if not text:
        return "", []
    out_chars: list[str] = []
    out_marks: list[_RunMark | None] = []
    for match in re.finditer(r"[\r\n\t]+|[^\r\n\t]+", text):
        chunk = match.group(0)
        if chunk[0] in "\r\n\t":
            out_chars.append(" ")
            out_marks.append(None)
        else:
            out_chars.append(chunk)
            out_marks.extend(marks[match.start() : match.end()])
    return "".join(out_chars), out_marks


def _docx_normalize_cell_line(text: str) -> str:
    return re.sub(r"[\r\n\t]+", " ", text).strip()


def _docx_format_table_row_with_marks(
    cells: list[tuple[str, list[_RunMark | None]]],
) -> tuple[str, list[_RunMark | None]] | None:
    if not any(txt for txt, _ in cells):
        return None
    if len(cells) == 1:
        return cells[0]
    choice_hits = sum(1 for txt, _ in cells if txt and _DOCX_TABLE_CHOICE_CELL_RE.match(txt))
    if choice_hits >= 2:
        return _join_text_marks([(txt, mks) for txt, mks in cells if txt], "\t")
    non_empty = [(txt, mks) for txt, mks in cells if txt]
    if len(cells) == 2 and len(non_empty) == 1 and choice_hits == 1:
        return non_empty[0]
    escaped = [_escape_markdown_table_pipes_with_marks(txt, mks) for txt, mks in cells]
    joined_txt, joined_mks = _join_text_marks(escaped, " | ")
    return ("| " + joined_txt + " |", [None, None, *joined_mks, None, None])


def _docx_format_table_row(cells: list[str]) -> str | None:
    row = _docx_format_table_row_with_marks([(cell, [None] * len(cell)) for cell in cells])
    return row[0] if row is not None else None


def _docx_cell_pages_with_marks(tc: ET.Element) -> list[tuple[str, list[_RunMark | None]]]:
    """Đọc các đoạn trong `<w:tc>`, giữ định dạng và tách theo ngắt trang nếu có."""
    cell_pages: list[list[tuple[str, list[_RunMark | None]]]] = [[]]

    def walk_cell(el: ET.Element) -> None:
        if el.tag == W + "p":
            seg_texts, seg_marks = _docx_paragraph_segments_with_marks(el)
            s0_txt, s0_mks = _strip_text_marks(seg_texts[0], seg_marks[0])
            if s0_txt:
                cell_pages[-1].append((s0_txt, s0_mks))
            for seg_txt, seg_mks in zip(seg_texts[1:], seg_marks[1:], strict=True):
                cell_pages.append([])
                st_txt, st_mks = _strip_text_marks(seg_txt, seg_mks)
                if st_txt:
                    cell_pages[-1].append((st_txt, st_mks))
            return
        if el.tag == W + "tbl":
            nested_pages = _docx_table_pages_with_marks(el)
            if nested_pages[0]:
                cell_pages[-1].extend(nested_pages[0])
            for page_lines in nested_pages[1:]:
                cell_pages.append(list(page_lines))
            return
        if el.tag == W + "lastRenderedPageBreak" or (
            el.tag == W + "br" and el.get(W + "type") == "page"
        ):
            cell_pages.append([])
            return
        for child in el:
            walk_cell(child)

    for child in tc:
        walk_cell(child)
    normalized_pages: list[tuple[str, list[_RunMark | None]]] = []
    for lines in cell_pages:
        joined_txt, joined_mks = _join_text_marks(lines, " ")
        normalized_pages.append(_docx_normalize_cell_line_with_marks(joined_txt, joined_mks))
    return normalized_pages


def _docx_cell_pages(tc: ET.Element) -> list[str]:
    """Đọc các đoạn trong một `<w:tc>`, gom cùng trang thành 1 dòng và giữ ngắt trang nếu có."""
    return [txt for txt, _ in _docx_cell_pages_with_marks(tc)]


def _docx_table_pages_with_marks(tbl: ET.Element) -> list[list[tuple[str, list[_RunMark | None]]]]:
    """Chuyển `<w:tbl>` thành danh sách dòng theo trang kèm định dạng theo ký tự."""
    table_pages: list[list[tuple[str, list[_RunMark | None]]]] = [[]]
    for tr in tbl.findall(W + "tr"):
        row_cells_pages = [_docx_cell_pages_with_marks(tc) for tc in tr.findall(W + "tc")]
        if not row_cells_pages:
            continue
        max_pages = max(len(chunks) for chunks in row_cells_pages)
        for page_idx in range(max_pages):
            if page_idx > 0:
                table_pages.append([])
            cells = [
                chunks[page_idx] if page_idx < len(chunks) else ("", [])
                for chunks in row_cells_pages
            ]
            line = _docx_format_table_row_with_marks(cells)
            if line is not None and line[0]:
                table_pages[-1].append(line)
    return table_pages


def _docx_table_pages(tbl: ET.Element) -> list[list[str]]:
    """Chuyển `<w:tbl>` thành danh sách dòng theo trang (giữ bảng Markdown hoặc đáp án cột)."""
    return [[txt for txt, _ in page_lines] for page_lines in _docx_table_pages_with_marks(tbl)]


def _extract_docx_option_marks(text: str, marks: list[_RunMark | None]) -> list[dict[str, Any]]:
    """Trích xuất dấu định dạng ở đúng offset ký tự nhãn `[A-F]` đầu phương án."""
    option_marks: list[dict[str, Any]] = []
    for match in _DOCX_OPTION_LABEL_RE.finditer(text):
        offset = match.start(1)
        mark = marks[offset] if offset < len(marks) else None
        if mark is None:
            continue
        underline, bold, highlight, color = mark
        entry: dict[str, Any] = {"offset": offset, "label": match.group(1)}
        if underline:
            entry["underline"] = True
        if bold:
            entry["bold"] = True
        if highlight:
            entry["highlight"] = True
        if color:
            entry["color"] = color
        option_marks.append(entry)
    return option_marks


def _docx_pages_from_root(root: ET.Element) -> list[Page]:
    """Tách văn bản `.docx` theo ngắt trang Word; không có ngắt trang thì giữ 1 trang."""
    pages_lines: list[list[tuple[str, list[_RunMark | None]]]] = [[]]

    def walk(el: ET.Element) -> None:
        if el.tag == W + "p":
            seg_texts, seg_marks = _docx_paragraph_segments_with_marks(el)
            if len(seg_texts) == 1:
                pages_lines[-1].append((seg_texts[0], seg_marks[0]))
            else:
                if seg_texts[0]:
                    pages_lines[-1].append((seg_texts[0], seg_marks[0]))
                for seg_txt, seg_mks in zip(seg_texts[1:], seg_marks[1:], strict=True):
                    pages_lines.append([])
                    if seg_txt:
                        pages_lines[-1].append((seg_txt, seg_mks))
            return
        if el.tag == W + "tbl":
            tbl_pages = _docx_table_pages_with_marks(el)
            pages_lines[-1].extend(tbl_pages[0])
            for extra_page in tbl_pages[1:]:
                pages_lines.append(list(extra_page))
            return
        if el.tag == W + "lastRenderedPageBreak" or (
            el.tag == W + "br" and el.get(W + "type") == "page"
        ):
            pages_lines.append([])
            return
        for child in el:
            walk(child)

    body = root.find(W + "body")
    walk(body if body is not None else root)
    while len(pages_lines) > 1 and not any(line_txt.strip() for line_txt, _ in pages_lines[-1]):
        pages_lines.pop()
    pages: list[Page] = []
    for idx, line_pairs in enumerate(pages_lines, 1):
        text, page_marks = _join_text_marks(line_pairs, "\n")
        page: Page = {"number": idx, "text": text}
        found_marks = _extract_docx_option_marks(text, page_marks)
        if found_marks:
            page["optionMarks"] = found_marks
        pages.append(page)
    return pages


def _decode_plain_text(data: bytes) -> str:
    """Giải mã văn bản `.txt`/`.md` hỗ trợ UTF-16 BOM, UTF-8-SIG và fallback `cp1258` + NFC."""
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        return unicodedata.normalize("NFC", data.decode("utf-16"))
    try:
        return unicodedata.normalize("NFC", data.decode("utf-8-sig"))
    except UnicodeDecodeError:
        has_printable_ascii = any(32 <= byte <= 126 for byte in data)
        has_binary_ctrl = any(byte < 32 and byte not in (9, 10, 12, 13) for byte in data)
        if not has_printable_ascii or has_binary_ctrl:
            raise
        return unicodedata.normalize("NFC", data.decode("cp1258"))


def extract_text(name, data_url, *, keep_scan=False):
    if not isinstance(name, str) or not isinstance(data_url, str):
        raise AIError("invalid_document", "Tệp nguồn chưa hợp lệ.")
    if len(data_url) > MAX_DOCUMENT * 4 // 3 + 200:
        raise AIError("invalid_document", "Tệp nguồn vượt giới hạn 15 MB.")
    warnings: list[dict] = []
    try:
        header, encoded = data_url.split(",", 1)
        if not header.startswith("data:") or not header.endswith(";base64"):
            raise ValueError
        data = base64.b64decode(encoded, validate=True)
        if len(data) > MAX_DOCUMENT:
            raise AIError("invalid_document", "Tệp nguồn vượt giới hạn 15 MB.")
        ext = Path(name).suffix.lower()
        pages: list[Page]
        if ext in {".txt", ".md"}:
            pages = [{"number": 1, "text": _decode_plain_text(data)}]
        elif ext == ".pdf":
            pages = pdf_pages(data)
            if not keep_scan and not any(p["text"].strip() for p in pages):
                raise AIError(
                    "document_ai_consent",
                    "PDF này là bản scan hoặc không có chữ. Cần cho phép gửi "
                    "tới Gemini để đọc; chưa gửi tệp.",
                )
        elif ext in {".png", ".jpg", ".jpeg", ".webp"}:
            validate_raster(data, ext)
            if not keep_scan:
                raise AIError(
                    "document_ai_consent",
                    "Ảnh cần được nhận dạng. Cần cho phép gửi tới Gemini để đọc; chưa gửi tệp.",
                )
            pages = [{"number": 1, "text": ""}]
        elif ext == ".xlsx":
            pages = xlsx_pages(data)
        elif ext in {".docx", ".pptx"}:
            try:
                with zipfile.ZipFile(io.BytesIO(data)) as archive:
                    parts = pptx_slides(archive) if ext == ".pptx" else [(1, "word/document.xml")]
                    if not parts:
                        raise KeyError("missing_parts")
                    if sum(archive.getinfo(part_name).file_size for _, part_name in parts) > (
                        MAX_DOCUMENT
                    ):
                        raise AIError(
                            "invalid_document",
                            "Nội dung giải nén của tệp vượt giới hạn 15 MB.",
                        )
                    parsed_parts = [
                        (number, ET.fromstring(archive.read(part_name)))
                        for number, part_name in parts
                    ]
                    pages = []
                    slide_roots: list[tuple[int, ET.Element, str]] = []
                    if ext == ".docx":
                        _, doc_root = parsed_parts[0]
                        pages = _docx_pages_from_root(doc_root)
                        slide_roots.append((1, doc_root, "\n".join(p["text"] for p in pages)))
                    else:
                        for number, root in parsed_parts:
                            text = "\n".join(
                                "".join(t.text or "" for t in p.iter(DRAWING + "t"))
                                for p in root.iter()
                                if p.tag in {W + "p", DRAWING + "p"}
                            )
                            pages.append({"number": number, "text": text})
                            slide_roots.append((number, root, text))
                    warnings = _extract_zip_warnings(ext, slide_roots)
            except AIError:
                raise
            except (zipfile.BadZipFile, ET.ParseError, KeyError, ValueError):
                if ext == ".docx":
                    raise AIError(
                        "invalid_document",
                        "Tệp Word (.docx) bị hỏng hoặc không đúng định dạng Word hiện đại. "
                        "Hãy mở tệp trong Word và lưu lại dạng .docx rồi thử lại.",
                    ) from None
                raise AIError(
                    "invalid_document",
                    "Tệp trình chiếu (.pptx) bị hỏng hoặc thiếu cấu trúc slide hợp lệ.",
                ) from None
        else:
            raise AIError(
                "unsupported_document",
                "Chọn TXT, MD, DOCX, PPTX, PDF hoặc ảnh PNG/JPEG/WebP.",
            )
    except AIError:
        raise
    except (ValueError, UnicodeError, binascii.Error, zipfile.BadZipFile, ET.ParseError, KeyError):
        raise AIError("invalid_document", "Không đọc được nội dung tệp nguồn.") from None
    if not any(page["text"].strip() for page in pages):
        if keep_scan and (ext == ".pdf" or ext in {".png", ".jpg", ".jpeg", ".webp"}):
            return {
                "pages": [dict(page, needsOCR=True, needsReview=True) for page in pages],
                "method": "original_only",
                "needsReview": True,
                "sentToAI": False,
                "warnings": [],
            }
        if warnings:
            raise AIError("empty_document", warnings[0]["message"])
        raise AIError("empty_document", "Không tìm thấy chữ trong tệp. Hãy dán nội dung nguồn.")
    if sum(len(page["text"]) for page in pages) > 200000:
        raise AIError("document_limit", "Văn bản vượt 200.000 ký tự. Hãy tách phần cần dùng.")
    return {
        "pages": pages,
        "method": "pypdf_local_text" if ext == ".pdf" else "python_local_text",
        "sentToAI": False,
        "warnings": warnings,
    }


def plain(value):
    return html.escape(str(value or "")).replace("\n", "<br>")


def points(value):
    return str(value).replace(".", ",") + " điểm" if value is not None else ""


def _item_points_label(item: dict[str, Any]) -> str:
    if item.get("points") is not None:
        return points(item["points"])
    resolved = question_points_value(item)
    if resolved is None:
        return ""
    if abs(resolved - round(resolved)) < 0.001:
        return f"{int(round(resolved))} điểm"
    return f"{resolved:.2f}".rstrip("0").rstrip(".").replace(".", ",") + " điểm"


def _inline_text_html(text):
    unescaped = str(text or "").replace(r"\$", "$")
    return "".join(
        f"<code>{plain(chunk)}</code>" if is_code else plain(chunk)
        for is_code, chunk in inline_code_parts(unescaped)
    )


def inline_html(text):
    out: list[str] = []
    for is_math, is_display, value in math_tokens(str(text or "")):
        if is_math:
            disp_attr = ' data-display="true"' if is_display else ""
            out.append(f'<span class="math"{disp_attr}>{html.escape(value)}</span>')
        else:
            out.append(_inline_text_html(value))
    return "".join(out)


def _image_html(
    data: Any,
    caption: Any = "",
    *,
    in_cell: bool = False,
    align: Any = "center",
    width_px: Any = None,
    attrs: dict[str, Any] | None = None,
) -> str:
    if (
        not isinstance(data, str)
        or len(data) > MAX_DOCUMENT * 2
        or not re.fullmatch(r"data:image/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+", data)
    ):
        raise AIError("invalid_image", "Hình trong câu chưa có dữ liệu hợp lệ để xuất.")
    binary, _, _, eff_w = image_bytes_transformed(data, attrs=attrs, width_px=width_px)
    encoded = "data:image/png;base64," + base64.b64encode(binary).decode()
    alt = html.escape(str(caption or "Hình câu hỏi"), quote=True)
    safe_align = (
        align if isinstance(align, str) and align in {"left", "center", "right"} else "center"
    )
    w_css = f"width:{int(round(eff_w))}px;" if eff_w is not None else ""
    if in_cell:
        caption_text = str(caption or "").strip()
        caption_html = (
            f'<small class="cell-caption">{inline_html(caption_text)}</small>'
            if caption_text
            else ""
        )
        img_style = f' style="{w_css}max-width:100%;height:auto"' if w_css else ""
        return (
            f'<img{img_style} src="{html.escape(encoded, quote=True)}" alt="{alt}">{caption_html}'
        )
        img_style = f' style="{w_css}max-width:100%;height:auto"' if w_css else ""
        return (
            f'<img{img_style} src="{html.escape(encoded, quote=True)}" alt="{alt}">{caption_html}'
        )
    cap_text = str(caption or "").strip()
    cap_html = f"<figcaption>{inline_html(cap_text)}</figcaption>" if cap_text else ""
    img_style = f"{w_css}max-width:100%;height:auto" if w_css else "max-width:100%;max-height:250px"
    return (
        f'<figure style="text-align:{safe_align}"><img style="{img_style}" '
        f'src="{html.escape(encoded, quote=True)}" alt="{alt}">'
        f"{cap_html}</figure>"
    )


def rich(node, depth=0, *, in_cell: bool = False):
    if not isinstance(node, dict) or depth > 64:
        return ""
    kind = node.get("type")
    if kind == "text":
        text = inline_html(node.get("text"))
        for mark in node.get("marks") or []:
            tag = {
                "bold": "strong",
                "italic": "em",
                "underline": "u",
                "strike": "s",
                "code": "code",
            }.get(mark.get("type"))
            if tag:
                text = f"<{tag}>{text}</{tag}>"
            norm = normalize_text_mark_attrs(mark)
            if mark.get("type") in {"highlight", "textStyle"}:
                styles = []
                if norm["color"]:
                    styles.append(
                        ("background-color:" if mark["type"] == "highlight" else "color:")
                        + norm["color"]
                    )
                if norm["fontFamily"]:
                    styles.append("font-family:" + norm["fontFamily"])
                if norm["fontSize"]:
                    styles.append("font-size:" + norm["fontSize"])
                if styles:
                    text = (
                        '<span style="'
                        + html.escape(";".join(styles), quote=True)
                        + '">'
                        + text
                        + "</span>"
                    )
            if mark.get("type") == "link" and re.match(r"https?://", norm["href"], re.I):
                text = '<a href="' + html.escape(norm["href"], quote=True) + '">' + text + "</a>"
        return text
    if kind == "mathInline":
        attrs = node_attrs(node)
        return (
            '<span class="math" data-display="'
            + str(bool(attrs.get("display"))).lower()
            + '">'
            + html.escape(str(attrs.get("latex") or ""))
            + "</span>"
        )
    if kind == "hardBreak":
        return "<br>"
    if kind == "horizontalRule":
        return "<hr>"
    if kind == "image":
        attrs = node_attrs(node)
        return _image_html(
            attrs.get("src") or attrs.get("data"),
            attrs.get("alt") or attrs.get("caption") or "",
            in_cell=in_cell,
            align=attrs.get("align") or "center",
            width_px=attrs.get("width"),
            attrs=attrs,
        )
    if kind == "codeBlock":
        parts = [
            "<br>" if child.get("type") == "hardBreak" else plain(child.get("text"))
            for child in node.get("content") or []
        ]
        return f'<pre class="code-block"><code>{"".join(parts)}</code></pre>'
    child_in_cell = in_cell or kind in {"tableCell", "tableHeader"}
    children = "".join(rich(n, depth + 1, in_cell=child_in_cell) for n in node.get("content") or [])
    tag = {
        "paragraph": "p",
        "heading": "h3",
        "blockquote": "blockquote",
        "bulletList": "ul",
        "orderedList": "ol",
        "listItem": "li",
        "table": "table",
        "tableRow": "tr",
        "tableCell": "td",
        "tableHeader": "th",
    }.get(kind)
    attrs = node_attrs(node)
    if kind == "doc":
        return children
    if tag is None:
        raise AIError("unsupported_document", "Cấu trúc chưa xuất được: " + str(kind))
    if kind == "heading":
        tag = "h" + str(heading_level(attrs))
    raw_align = attrs.get("textAlign")
    style = (
        f' style="text-align:{raw_align}"'
        if isinstance(raw_align, str) and raw_align in {"left", "center", "right", "justify"}
        else ""
    )
    if kind in {"paragraph", "heading"}:
        extra = []
        for key, css in (
            ("indentLeft", "margin-left"),
            ("indentRight", "margin-right"),
            ("firstLine", "text-indent"),
        ):
            value = attrs.get(key)
            if (
                isinstance(value, (int, float))
                and not isinstance(value, bool)
                and -120 <= value <= 240
            ):
                extra.append(f"{css}:{value}px")
        for key, css in (
            ("spaceBefore", "margin-top"),
            ("spaceAfter", "margin-bottom"),
            ("lineHeight", "line-height"),
        ):
            value = attrs.get(key)
            if isinstance(value, (int, float)) and not isinstance(value, bool) and 0 <= value <= 96:
                extra.append(f"{css}:{value}" + ("" if key == "lineHeight" else "px"))
        for key, css in (
            ("keepNext", "break-after"),
            ("keepLines", "break-inside"),
            ("breakBefore", "break-before"),
        ):
            if attrs.get(key):
                extra.append(css + (":page" if key == "breakBefore" else ":avoid"))
        if attrs.get("widowControl") is not None:
            extra.append("orphans:2;widows:2" if attrs["widowControl"] else "orphans:1;widows:1")
        if extra:
            style = (style[:-1] + ";" if style else ' style="') + ";".join(extra) + '"'
    spans = ""
    if kind == "orderedList":
        spans += f' start="{ordered_list_start(attrs)}"'
    if kind in {"tableCell", "tableHeader"}:
        for key in ("colspan", "rowspan"):
            spans += f' {key}="{cell_span_value(attrs, key, 200)}"'
    return f"<{tag}{style}{spans}>{children}</{tag}>" if tag else children


def field(text, document=None, runs=None):
    return rich(field_document(text, document, runs))


def _norm_qtype(raw_type: Any) -> str:
    """Chuẩn hóa loại câu hỏi cho HTML, trộn mã đề và bản xuất."""
    from mach_backend.ai_contract import normalize_question_type

    return normalize_question_type(raw_type)


def _audio_html(
    audio: Any, *, scope: str, label: str, audio_urls: dict[str, str] | None = None
) -> str:
    items = audio if isinstance(audio, list) else [audio]
    parts: list[str] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        fid = str(item.get("fileId") or "").strip()
        src = (audio_urls or {}).get(fid, "") if fid else ""
        if not src:
            raw_url = str(item.get("url") or "").strip()
            if raw_url.startswith("/api/"):
                src = raw_url
        title = str(item.get("title") or item.get("filename") or "").strip()
        if not src and not title and not fid:
            continue
        display_title = title or "Bài nghe"
        max_plays = item.get("maxPlays")
        plays_note = (
            f" · Tối đa {int(max_plays)} lượt nghe"
            if isinstance(max_plays, (int, float)) and not isinstance(max_plays, bool)
            else ""
        )
        cls = "exam-audio-bar" if scope == "exam" else "question-audio-card"
        player_html = (
            f'<audio controls preload="metadata" src="{html.escape(src, quote=True)}"></audio>'
            if src
            else (
                '<div class="audio-paper-note">'
                "<i>Tệp âm thanh phát riêng cho phần thi nghe.</i></div>"
            )
        )
        parts.append(
            f'<div class="{cls}" data-audio-scope="{html.escape(scope, quote=True)}">'
            f"<div><b>🔊 {plain(label)}: {plain(display_title)}</b>"
            f"<span>{plain(plays_note)}</span></div>"
            f"{player_html}</div>"
        )
    return "".join(parts)


_STUDENT_REDACTED_QUESTION_FIELDS = frozenset(
    {
        "answer",
        "answerText",
        "truthValues",
        "explanation",
        "explanationDoc",
        "solution",
        "solutionDoc",
        "solutionSteps",
        "solutionStepsDoc",
        "rubric",
        "evidence",
        "check",
        "approval",
        "independentCheck",
        "variantOptionNote",
        "comments",
        "comment",
        "teacherNote",
        "reviewNotes",
        "graderNote",
        "draftWarnings",
        "isDraft",
        "aiNotes",
        "verification",
        "source",
        "sourceCitation",
        "fromStudioArtifactId",
    }
)
_STUDENT_REDACTED_EXAM_FIELDS = frozenset(
    {
        "chat",
        "history",
        "undo",
        "redo",
        "draftWarnings",
        "isDraft",
        "markingGuidance",
        "notes",
        "comments",
        "comment",
        "teacherNote",
        "reviewNotes",
        "graderNote",
        "aiNotes",
        "aiPendingPatch",
        "aiPlan",
        "aiClarification",
        "activeAIJob",
        "aiConfig",
        "apiKey",
        "secret",
        "token",
        "answerKey",
        "studio",
        "studioArtifacts",
        "draftQuiz",
    }
)


def _sanitize_exam_for_student(exam: dict[str, Any]) -> dict[str, Any]:
    """Tạo bản sao đề học sinh đã xóa sạch đáp án, lời giải, barem và independentCheck."""
    sanitized: dict[str, Any] = {
        k: v for k, v in exam.items() if k not in _STUDENT_REDACTED_EXAM_FIELDS
    }
    raw_questions = exam.get("questions")
    if isinstance(raw_questions, list):
        clean_questions: list[Any] = []
        for q in raw_questions:
            if not isinstance(q, dict):
                clean_questions.append(q)
                continue
            clean_q = {k: v for k, v in q.items() if k not in _STUDENT_REDACTED_QUESTION_FIELDS}
            clean_q["answerKnown"] = False
            clean_questions.append(clean_q)
        sanitized["questions"] = clean_questions
    return sanitized


def _exam_header_html(exam, teacher, header_config=None, *, paper_cfg=None):
    cfg = paper_cfg or resolve_exam_paper_config(exam, header_config)
    official = bool(cfg["official"])
    suppress = bool(cfg["suppress_admin"])
    department = str(cfg["department"])
    school = str(cfg["school"])
    code = str(cfg["variant_code"])
    is_school_preset = cfg["preset"] != "classic"

    title = str(exam.get("title") or "Đề thi")
    subject_text = str(exam.get("subject") or "").strip()
    grade_text = str(exam.get("grade") or "").strip()
    class_label = str(cfg["class_label"] or "").strip()
    minutes_text = str(exam.get("minutes") or "").strip()
    grade_part = (
        f"Lớp {grade_text}"
        if grade_text
        else (f"Khối/Lớp {class_label}" if is_school_preset and class_label else "")
    )
    metadata = " · ".join(
        inline_html(text)
        for text in (
            f"Môn: {subject_text}" if subject_text else "",
            grade_part,
        )
        if text
    )
    if code and re.search(rf"\s*[·•\-–—]\s*Mã\s+đề\s+{re.escape(code)}\s*$", title, re.IGNORECASE):
        title = re.sub(
            rf"\s*[·•\-–—]\s*Mã\s+đề\s+{re.escape(code)}\s*$",
            "",
            title,
            flags=re.IGNORECASE,
        ).strip()
    details_parts: list[str] = []
    if is_school_preset and not suppress and cfg["exam_period"]:
        details_parts.append(
            f'<p class="exam-period">{inline_html(uppercase_outside_math(cfg["exam_period"]))}</p>'
        )
    details_parts.append(
        f'<h1 class="exam-title">'
        f"{inline_html(uppercase_outside_math(title) if official else title)}</h1>"
    )
    if is_school_preset and not suppress and cfg["academic_year"]:
        yr = cfg["academic_year"]
        yr_text = yr if yr.upper().startswith("NĂM HỌC") else f"NĂM HỌC {yr}"
        details_parts.append(
            f'<p class="exam-year">{inline_html(uppercase_outside_math(yr_text))}</p>'
        )
    if metadata:
        details_parts.append(f'<p class="exam-meta">{metadata}</p>')
    if minutes_text:
        time_str = (
            f"Thời gian làm bài: {plain(minutes_text)} phút (không kể thời gian phát đề)"
            if is_school_preset
            else f"Thời gian làm bài: {plain(minutes_text)} phút"
        )
        details_parts.append(f'<p class="exam-time">{time_str}</p>')
    if code and f"Mã đề {code}" not in title:
        details_parts.append(
            f'<p class="exam-code exam-variant exam-code-boxed"><b>Mã đề {plain(code)}</b></p>'
        )
    details = "".join(details_parts)

    if official:
        admin_parts: list[str] = []
        if department:
            admin_parts.append(
                f'<p class="exam-dept">{inline_html(uppercase_outside_math(department))}</p>'
            )
        if school:
            admin_parts.append(
                f'<p class="exam-school">{inline_html(uppercase_outside_math(school))}</p>'
            )
        if is_school_preset and cfg["teacher_team"]:
            admin_parts.append(
                '<p class="exam-team">'
                f"{inline_html(uppercase_outside_math(cfg['teacher_team']))}</p>"
            )
        if department or school or (is_school_preset and cfg["teacher_team"]):
            admin_parts.append('<div class="exam-admin-rule" aria-hidden="true"></div>')
        if is_school_preset and cfg["official_label"]:
            admin_parts.append(
                '<p class="exam-official-label">'
                f"{inline_html(uppercase_outside_math(cfg['official_label']))}</p>"
            )
        if cfg["show_page_count"] and (not teacher or is_school_preset):
            total_pages = cfg.get("total_pages")
            pages_txt = (
                f"{total_pages:02d}" if isinstance(total_pages, int) and total_pages >= 1 else "..."
            )
            admin_parts.append(
                f'<p class="exam-page-count"><i>(Đề thi có {pages_txt} trang)</i></p>'
            )
        block = (
            f'<div class="exam-header exam-header-official">'
            f'<div class="exam-admin">{"".join(admin_parts)}</div>'
            f'<div class="exam-heading">{details}</div></div>'
        )
    else:
        institution = (
            f'<p class="exam-school">{inline_html(school)}</p>' if school and not suppress else ""
        )
        block = f'<div class="exam-header">{institution}{details}</div>'

    if teacher:
        role_text = "ĐÁP ÁN VÀ HƯỚNG DẪN CHẤM" if is_school_preset else recipient_line(teacher)
        return block + f'<p class="exam-recipient exam-teacher">{plain(role_text)}</p>'
    if not is_school_preset:
        return block + f'<p class="exam-recipient">{plain(recipient_line(False))}</p>'

    id_html = "".join(
        f'<p class="exam-recipient exam-student-line">{plain(line)}</p>'
        for line in student_identity_lines(cfg)
    )
    score_box_html = ""
    if cfg["show_score_box"]:
        comment_lbl = (
            "NHẬN XÉT CỦA GIÁO VIÊN"
            if cfg["preset"] == "primary_tt27"
            else "LỜI PHÊ CỦA THẦY, CÔ GIÁO"
        )
        score_box_html = (
            '<table class="exam-score-box" aria-label="Khung điểm và lời phê">'
            f"<thead><tr><th>ĐIỂM</th><th>{plain(comment_lbl)}</th></tr></thead>"
            '<tbody><tr><td class="score-cell"></td><td class="comment-cell"></td></tr></tbody>'
            "</table>"
        )
    return block + id_html + score_box_html


def _teacher_answer_summary_html(exam: dict[str, Any], part_plan: dict[str, Any] | None) -> str:
    summary = build_teacher_answer_summary(exam.get("questions") or [], part_plan=part_plan)
    if not (summary["mcq"] or summary["truefalse"] or summary["short"]):
        return ""
    parts = ['<section class="teacher-answer-summary"><h2>BẢNG ĐÁP ÁN NHANH</h2>']
    if summary["mcq"]:
        chunk_size = 10
        items = summary["mcq"]
        for start in range(0, len(items), chunk_size):
            chunk = items[start : start + chunk_size]
            row_q = "".join(f"<th>{plain(it['num'])}</th>" for it in chunk)
            row_a = "".join(f"<td><b>{plain(it['answer'])}</b></td>" for it in chunk)
            parts.append(
                '<table class="answer-summary-grid">'
                f"<tr><th>Câu</th>{row_q}</tr>"
                f"<tr><th>Đáp án</th>{row_a}</tr>"
                "</table>"
            )
    if summary["truefalse"]:
        tf_rows = "".join(
            f"<tr><th>{plain(it['num'])}</th>"
            + "".join(f"<td><b>{plain(c)}</b></td>" for c in it["cells"])
            + "</tr>"
            for it in summary["truefalse"]
        )
        parts.append(
            '<table class="answer-summary-tf">'
            "<thead><tr><th>Câu (Đ/S)</th><th>Ý a)</th><th>Ý b)</th>"
            "<th>Ý c)</th><th>Ý d)</th></tr></thead>"
            f"<tbody>{tf_rows}</tbody></table>"
        )
    if summary["short"]:
        sh_rows = "".join(
            f"<tr><th>{plain(it['num'])}</th><td><b>{inline_html(it['answer'])}</b></td></tr>"
            for it in summary["short"]
        )
        parts.append(
            '<table class="answer-summary-short">'
            "<thead><tr><th>Câu (TL ngắn)</th><th>Đáp án / Đáp số</th></tr></thead>"
            f"<tbody>{sh_rows}</tbody></table>"
        )
    parts.append("</section>")
    return "".join(parts)


def _write_answer_lines_html(q: dict[str, Any], q_type: str) -> str:
    if q_type == "short":
        return (
            '<p class="write-answer-short"><i>Trả lời / Đáp số:</i> '
            '<span class="write-blank-span"></span></p>'
        )
    if q_type == "essay":
        count = essay_blank_line_count(q)
        lines = "".join('<div class="write-dotted-line"></div>' for _ in range(count))
        return f'<div class="write-answer-essay"><p><i>Bài làm:</i></p>{lines}</div>'
    return ""


_LEADING_P_OPEN_RE = re.compile(r"^<p(?:\s[^>]*)?>")


def _prepend_html_prefix(prefix_html: str, block_html: str) -> str:
    """Chèn nhãn in đậm vào đầu đoạn `<p>` đầu tiên thay vì tạo thẻ `<p>` lồng nhau."""
    if not block_html:
        return f"<p>{prefix_html.rstrip()}</p>"
    match = _LEADING_P_OPEN_RE.match(block_html)
    if match:
        end = match.end()
        return block_html[:end] + prefix_html + block_html[end:]
    return f"<p>{prefix_html.rstrip()}</p>" + block_html


def _is_export_question_approved(question: dict[str, Any], exam: dict[str, Any]) -> bool:
    """Xác định câu hỏi đã duyệt bản hiện tại (kể cả khi đề ở trạng thái Bản duyệt/Bản đã in)."""
    version = question.get("v")
    raw_app = question.get("approval")
    approval: dict[str, Any] = raw_app if isinstance(raw_app, dict) else {}
    raw_ver = question.get("check")
    verification: dict[str, Any] = raw_ver if isinstance(raw_ver, dict) else {}
    if approval.get("status") == "approved" and (
        version is None or approval.get("version") == version
    ):
        return True
    if verification.get("status") == "approved" and (
        version is None or verification.get("version") == version
    ):
        return True
    has_stale_approval = (
        version is not None
        and isinstance(approval.get("version"), int)
        and approval.get("version") != version
    )
    if has_stale_approval:
        return False
    q_status = str(question.get("approvalStatus") or "").strip().casefold()
    if q_status == "approved":
        return True
    if q_status == "rejected":
        return False
    if q_status != "draft" and question.get("approved") is True:
        return True
    exam_wf = str(exam.get("workflowStatus") or "").strip().casefold()
    exam_app = str(exam.get("approvalStatus") or "").strip().casefold()
    exam_draft = str(exam.get("draftStatus") or "").strip().casefold()
    return (
        exam_wf in {"approved", "printed"}
        or exam_app == "approved"
        or exam_draft in {"approved", "finalized"}
    )


def exam_html(
    exam,
    teacher,
    origin,
    figures=None,
    *,
    rendered_math=None,
    is_draft: bool = False,
    draft_warnings: list[dict[str, Any]] | None = None,
    audio_urls: dict[str, str] | None = None,
    header_config: dict[str, Any] | None = None,
    total_pages: int | None = None,
):
    figures = list(figures or [])
    if (
        not isinstance(exam, dict)
        or not isinstance(exam.get("questions"), list)
        or any(not isinstance(question, dict) for question in exam["questions"])
    ):
        raise AIError("invalid_exam", "Đề xuất chưa hợp lệ.")
    if not teacher:
        exam = _sanitize_exam_for_student(exam)
    paper_cfg = resolve_exam_paper_config(exam, header_config, total_pages=total_pages)
    is_school_preset = paper_cfg["preset"] != "classic"
    clean_teacher = bool(teacher and paper_cfg["teacher_clean_rubric"])
    normalized_warnings = normalize_draft_warnings(draft_warnings)
    show_draft_banner = (
        bool(teacher) and not clean_teacher and (bool(is_draft) or bool(normalized_warnings))
    )
    banner_html = ""
    if show_draft_banner:
        if normalized_warnings:
            items_html_parts: list[str] = []
            for w in normalized_warnings:
                raw_code = str(w.get("code") or "").strip()
                w_attr = (
                    f' data-warning-code="{html.escape(raw_code, quote=True)}"' if raw_code else ""
                )
                items_html_parts.append(f"<li{w_attr}>{plain(format_draft_warning(w))}</li>")
            items_html = "".join(items_html_parts)
            summary_html = (
                f"<p>Phát hiện {len(normalized_warnings)} cảnh báo cần kiểm tra trước khi phát:</p>"
                f"<ul>{items_html}</ul>"
            )
        else:
            summary_html = (
                "<p>Đề thi đang ở trạng thái bản nháp; cần rà soát nội dung và đáp án "
                "trước khi phát.</p>"
            )
        banner_html = (
            '<div class="draft-banner" role="alert">'
            f'<p class="draft-banner-title">{plain(DRAFT_BANNER_TITLE)}</p>'
            f"{summary_html}</div>"
        )
    body = (
        (
            '<div class="exam-custom-header">'
            + plain(str((exam.get("layout") or {}).get("headerText") or "").strip())
            + "</div>"
            if isinstance(exam.get("layout"), dict)
            and str(exam["layout"].get("headerText") or "").strip()
            else ""
        )
        + banner_html
        + _exam_header_html(exam, teacher, header_config, paper_cfg=paper_cfg)
    )
    if str(exam.get("instructions") or "").strip():
        body += f'<p class="exam-instructions">{inline_html(exam["instructions"])}</p>'
    passages_catalog = build_passages_catalog(exam)
    top_audio = exam.get("audio")
    if not top_audio and isinstance(passages_catalog.get("exam-listening"), dict):
        top_audio = passages_catalog["exam-listening"].get("audio")
    top_audio_fids: set[str] = set()
    if top_audio:
        top_audio_html = _audio_html(
            top_audio, scope="exam", label="Audio đề thi", audio_urls=audio_urls
        )
        if top_audio_html:
            body += top_audio_html
            for item in top_audio if isinstance(top_audio, list) else [top_audio]:
                if isinstance(item, dict) and item.get("fileId"):
                    top_audio_fids.add(str(item["fileId"]).strip())
    presenting = not teacher and rendered_math is not None and bool(exam["questions"])
    has_table = any(uses_table(q) for q in exam["questions"])
    has_passage = bool(exam.get("quote", {}).get("text"))
    has_reference = has_passage or has_table
    if presenting:
        body = PRESENTATION_CONTROLS + "<header data-exam-intro>" + body + "</header>"
        if has_reference:
            body += '<div id="exam-reading" role="region" aria-label="Ngữ liệu và dữ kiện của đề">'
    if has_passage:
        body += (
            '<div class="passage"><b>Đọc ngữ liệu sau</b><p>'
            + inline_html(exam["quote"]["text"])
            + "</p></div>"
        )
    if has_table:
        if not figures:
            raise AIError("unsupported_export", "Thiếu bản dựng biểu đồ số liệu; không bỏ dữ kiện.")
        table_title, chart_caption, col_headers = resolve_linked_data_labels(exam)
        body += (
            '<section class="linked-data" data-exam-linked-data>'
            f"<p><b>{inline_html(table_title)}</b></p>"
            f"<table><tr><th>{inline_html(col_headers[0])}</th>"
            f"<th>{inline_html(col_headers[1])}</th></tr>"
        )
        body += "".join(
            f"<tr><td>{inline_html(row['label'])}</td><td>{plain(row['value'])}</td></tr>"
            for row in exam["data"]
        )
        body += (
            "</table><figure>"
            + figures.pop(0)["svg"]
            + f"<figcaption>{inline_html(chart_caption)}</figcaption></figure></section>"
        )
    raw_layout = exam.get("layout")
    layout: dict[str, Any] = raw_layout if isinstance(raw_layout, dict) else {}
    raw_mcq_cols = layout.get("mcqColumns")
    mcq_columns = 4 if raw_mcq_cols == 4 else (2 if raw_mcq_cols == 2 else 1)
    raw_mcq_layout = str(layout.get("mcqLayout") or "").strip().lower()
    if raw_mcq_layout in {"fixed", "auto", "single"}:
        mcq_layout = raw_mcq_layout
    elif raw_mcq_cols in {1, 2, 4}:
        mcq_layout = "fixed"
    else:
        mcq_layout = "single" if presenting else "auto"
    if presenting and has_reference:
        body += "</div>"
    rendered_passages: set[str] = set()
    track_plan = build_choice_track_plan(exam["questions"], matrix=exam.get("matrix"))
    part_plan = build_exam_parts_plan(
        exam["questions"],
        part_grouping=paper_cfg["part_grouping"],
        part_numbering=paper_cfg["part_numbering"],
        write_on_paper=paper_cfg["write_on_paper"],
        preset=paper_cfg["preset"],
        has_track_plan=track_plan is not None,
    )
    if teacher and paper_cfg["show_answer_summary"]:
        body += _teacher_answer_summary_html(exam, part_plan)
    rendered_common = False
    in_common_block = False
    rendered_elective_box = False
    current_track_key: str | None = None
    for i, q in enumerate(exam["questions"]):
        section_id = ""
        q_figs: list[dict[str, Any]] = []
        if isinstance(q.get("figure"), dict):
            q_figs.append(q["figure"])
        if isinstance(q.get("figures"), list):
            q_figs.extend(fig for fig in q["figures"] if isinstance(fig, dict))
        if len(q_figs) > len(figures):
            raise AIError("unsupported_export", "Chưa có bản dựng hình để xuất; không bỏ hình.")
        q_type = _norm_qtype(q.get("type"))
        has_page_break = i > 0 and bool(q.get("pageBreak"))
        if part_plan is not None and i in part_plan["headers_by_index"]:
            p_info = part_plan["headers_by_index"][i]
            part_pb_cls = " page-break" if has_page_break else ""
            has_page_break = False
            instr_html = (
                f'<p class="exam-part-instr"><i>{plain(p_info["instruction"])}</i></p>'
                if p_info.get("instruction")
                else ""
            )
            body += (
                f'<div class="exam-section-part{part_pb_cls}">'
                f'<h2 class="exam-part-title">{plain(p_info["heading"])}</h2>'
                f"{instr_html}</div>"
            )
        if track_plan is not None:
            groups = track_plan.get("question_groups") or ()
            raw_grp = (
                groups[i] if i < len(groups) else (q.get("choiceGroup") or q.get("track") or "")
            )
            grp = unicodedata.normalize("NFC", str(raw_grp)).strip()
            grp_key = grp.casefold() if grp else ""
            if not grp_key:
                section_id = "common"
                current_track_key = None
                if not in_common_block:
                    in_common_block = True
                    pb_cls = " page-break" if has_page_break else ""
                    has_page_break = False
                    if not rendered_common:
                        rendered_common = True
                        pts_suffix = (
                            f" ({format_points_vi(track_plan['common_p100'])})"
                            if track_plan["common_p100"] > 0
                            else ""
                        )
                        body += (
                            f'<h2 class="exam-part-heading{pb_cls}" data-exam-section-header '
                            f'data-section-id="common">PHẦN CHUNG{plain(pts_suffix)}</h2>'
                        )
                    else:
                        body += (
                            f'<h2 class="exam-part-heading{pb_cls}" data-exam-section-header '
                            'data-section-id="common">PHẦN CHUNG (tiếp)</h2>'
                        )
            else:
                in_common_block = False
                t_idx = track_plan["track_index"][grp_key]
                section_id = f"elective track-{t_idx}"
                if not rendered_elective_box:
                    rendered_elective_box = True
                    banner_pb_cls = " page-break" if has_page_break else ""
                    has_page_break = False
                    track_labels = " / ".join(
                        f"Hướng {idx}: {name}"
                        for idx, (_, name) in enumerate(track_plan["tracks"], 1)
                    )
                    body += (
                        f'<div class="choice-track-banner{banner_pb_cls}" role="note" '
                        'data-exam-section-header data-section-id="elective">'
                        "<strong>PHẦN RIÊNG — Thí sinh chỉ chọn làm MỘT "
                        "trong các hướng sau:</strong> "
                        f'<span class="choice-track-list">{plain(track_labels)}.</span></div>'
                    )
                if grp_key != current_track_key:
                    current_track_key = grp_key
                    track_pb_cls = " page-break" if has_page_break else ""
                    has_page_break = False
                    t_name = track_plan["track_names"][grp_key]
                    t_pts = track_plan["track_p100"].get(grp_key, 0)
                    pts_suffix = f" ({format_points_vi(t_pts)})" if t_pts > 0 else ""
                    body += (
                        f'<h3 class="choice-track-heading{track_pb_cls}" data-exam-section-header '
                        f'data-section-id="track-{t_idx}">'
                        f"Hướng {t_idx}: {plain(t_name)}{plain(pts_suffix)}</h3>"
                    )

        pid = str(q.get("passageId") if q.get("passageId") is not None else "").strip()
        gid = str(q.get("groupId") if q.get("groupId") is not None else "").strip()
        passage_key = html.escape(f"p:{pid}" if pid else f"g:{gid}" if gid else f"q:{i}")
        passage = resolve_question_passage(q, passages_catalog, rendered_passages)
        if passage is not None:
            passage_cls = "passage page-break" if has_page_break else "passage"
            body += f'<div class="{passage_cls}" data-exam-passage="{passage_key}">'
            if passage["title"]:
                body += f"<b>{inline_html(passage['title'])}</b>"
            if passage["lead"]:
                body += f'<p class="passage-lead"><em>{inline_html(passage["lead"])}</em></p>'
            if passage["richDoc"] is not None:
                body += f"<div>{rich(passage['richDoc'])}</div>"
            elif passage["text"]:
                body += f"<p>{inline_html(passage['text'])}</p>"
            if passage.get("audio"):
                p_audio_items = (
                    passage["audio"] if isinstance(passage["audio"], list) else [passage["audio"]]
                )
                filtered_p_audio = [
                    item
                    for item in p_audio_items
                    if not (
                        isinstance(item, dict)
                        and str(item.get("fileId") or "").strip() in top_audio_fids
                    )
                ]
                if filtered_p_audio:
                    body += _audio_html(
                        filtered_p_audio,
                        scope="passage",
                        label="Audio ngữ liệu",
                        audio_urls=audio_urls,
                    )
            body += "</div>"
        q_score_str = _item_points_label(q)
        score = f" ({plain(q_score_str)})" if q_score_str else ""
        page_class = ' class="page-break"' if (has_page_break and passage is None) else ""
        slide_attr = ""
        if presenting:
            slide_attr = (
                f' data-exam-question data-section-id="{section_id}"'
                f' data-passage-id="{passage_key}"'
            )
            if uses_table(q):
                slide_attr += " data-uses-linked-data"
        q_prefix = "Bài" if q_type == "essay" else "Câu"
        display_num = (
            part_plan["display_numbers"][i]
            if part_plan is not None and i < len(part_plan["display_numbers"])
            else (i + 1)
        )
        stem_html = field(q.get("stem"), q.get("richDoc"), q.get("runs"))
        body += f"<section{page_class}{slide_attr}>" + _prepend_html_prefix(
            f"<b>{q_prefix} {display_num}{score}.</b> ", stem_html
        )
        if q.get("audio"):
            body += _audio_html(
                q["audio"], scope="question", label=f"Audio câu {i + 1}", audio_urls=audio_urls
            )
        for formula in q.get("formulas", []):
            if not isinstance(formula, dict):
                continue
            is_disp = formula.get("display") is not False
            tag = "div" if is_disp else "span"
            disp_val = "true" if is_disp else "false"
            body += (
                f'<{tag} class="math" data-display="{disp_val}">'
                + html.escape(str(formula.get("latex") or ""))
                + f"</{tag}>"
            )

        def table_cell_html(val: Any) -> str:
            if isinstance(val, dict):
                if val.get("type") == "doc":
                    return rich(val)
                if "data" in val or "src" in val:
                    return _image_html(
                        val.get("data") or val.get("src"), val.get("caption", ""), in_cell=True
                    )
            return inline_html(val)

        for table in q.get("tables", []):
            caption = table.get("caption") or table.get("title")
            headers = table.get("headers")
            t_rows = table.get("rows", [])
            n_cols = max(
                [
                    len(headers) if isinstance(headers, list) else 0,
                    *(len(r) for r in t_rows if isinstance(r, list)),
                ],
                default=0,
            )
            tbl_cls = ' class="dense-table"' if n_cols >= 6 else ""
            body += (
                f"<table{tbl_cls}>"
                + (f"<caption>{inline_html(caption)}</caption>" if caption else "")
                + (
                    "<thead><tr>"
                    + "".join(f'<th scope="col">{inline_html(str(v))}</th>' for v in headers)
                    + "</tr></thead>"
                    if isinstance(headers, list) and headers
                    else ""
                )
                + "<tbody>"
                + "".join(
                    "<tr>" + "".join("<td>" + table_cell_html(v) + "</td>" for v in row) + "</tr>"
                    for row in t_rows
                )
                + "</tbody></table>"
            )
        for image in q.get("images", []):
            body += _image_html(
                image.get("data", ""),
                image.get("caption", ""),
                align=image.get("align") or "center",
                width_px=image.get("width"),
            )
        for fig in q_figs:
            body += (
                '<figure style="text-align:center">'
                + figures.pop(0)["svg"]
                + "<figcaption>"
                + inline_html(fig.get("caption"))
                + "</figcaption></figure>"
            )
        if q.get("options"):
            docs = q.get("optionDocs") or []
            q_type_opt = q_type
            list_type = "a" if q_type_opt == "truefalse" else "A"
            mcq_cols = (
                choose_mcq_columns(
                    q["options"],
                    docs,
                    mcq_layout=mcq_layout,
                    mcq_columns=mcq_columns,
                )
                if q_type_opt == "mcq" and len(q["options"]) == 4
                else 1
            )
            opt_class = f' class="mcq-cols-{mcq_cols}"' if mcq_cols in {2, 4} else ""
            ol_html = (
                f'<ol type="{list_type}"{opt_class}>'
                + "".join(
                    "<li>"
                    + field(
                        *strip_option_label_prefix(
                            o,
                            docs[j] if j < len(docs) else None,
                            q_type=q_type_opt,
                        )
                    )
                    + "</li>"
                    for j, o in enumerate(q["options"])
                )
                + "</ol>"
            )
            body += f'<div class="exam-tf-list">{ol_html}</div>' if list_type == "a" else ol_html
        if not teacher and paper_cfg["write_on_paper"]:
            body += _write_answer_lines_html(q, q_type)
        if teacher:
            if q.get("variantOptionNote"):
                body += "<p><i>" + plain(q["variantOptionNote"]) + "</i></p>"
            label = saved_answer_label(q)
            sol_mode = str((exam.get("layout") or {}).get("solutionMode") or "both").strip().lower()
            raw_steps = solution_step_fields(q)
            show_short = sol_mode != "steps" or not raw_steps
            show_steps = sol_mode in {"both", "steps"} and bool(raw_steps)
            answer_head = (
                "<b>Lời giải tham khảo.</b>"
                if q_type == "essay"
                else "<b>Đáp án " + inline_html(label) + ".</b>"
            )
            if show_short:
                has_expl = bool(str(q.get("explanation") or "").strip() or q.get("explanationDoc"))
                expl_html = (
                    rich(solution_document(q.get("explanation"), q.get("explanationDoc")))
                    if has_expl
                    else ""
                )
                body += _prepend_html_prefix(
                    answer_head + (" " if expl_html else ""),
                    expl_html,
                )
            else:
                body += f"<p>{answer_head}</p>"
            if show_steps:
                body += (
                    '<div class="solution-steps-box"><p><b>Giải từng bước:</b></p><ol>'
                    + "".join(
                        "<li>" + rich(solution_document(step_text, step_doc)) + "</li>"
                        for step_text, step_doc in raw_steps
                    )
                    + "</ol></div>"
                )
            if not clean_teacher:
                for e in q.get("evidence", []):
                    body += "<blockquote>" + inline_html(e.get("quote")) + "</blockquote>"
            if q.get("rubric"):
                body += (
                    '<p class="rubric-title"><b>Hướng dẫn chấm</b></p><ul>'
                    + "".join(
                        "<li>"
                        + field(step.get("text"), step.get("richDoc"))
                        + (f" · {plain(r_pts)}" if (r_pts := _item_points_label(step)) else "")
                        + "</li>"
                        for step in q["rubric"]
                    )
                    + "</ul>"
                )
            ind = q.get("independentCheck")
            if not clean_teacher and isinstance(ind, dict) and ind:
                ind_verdict = resolve_independent_verdict(ind)
                provider = str(ind.get("provider") or "").strip()
                model = str(ind.get("model") or "").strip()
                model_family = str(ind.get("modelFamily") or "").strip()
                source_parts = [p for p in (provider, model) if p]
                if (
                    model_family
                    and model_family.casefold()
                    not in {"unknown", "local_verifier", "local_arithmetic"}
                    and all(model_family.casefold() not in p.casefold() for p in source_parts)
                ):
                    source_parts.append(f"họ {model_family}")
                source_model = " · ".join(source_parts)
                status_label = (
                    "Khớp đáp án"
                    if ind_verdict == "matched"
                    else (
                        "Lệch đáp án"
                        if ind_verdict == "mismatch"
                        else "Chưa đủ căn cứ (cần giáo viên đối chiếu)"
                    )
                )
                ind_parts = [
                    '<p class="ind-check-head"><b>Đối chiếu giải độc lập'
                    + (f" ({plain(source_model)})" if source_model else "")
                    + f":</b> <i>{plain(status_label)}</i></p>"
                ]
                raw_ind_ans = ind.get("answer")
                if raw_ind_ans is not None:
                    q_type_norm = q_type
                    if q_type_norm == "mcq" and type(raw_ind_ans) is int and 0 <= raw_ind_ans < 8:
                        ind_ans_html = plain(chr(65 + raw_ind_ans))
                    elif q_type_norm == "truefalse" and isinstance(raw_ind_ans, (list, tuple)):
                        ind_ans_html = plain(
                            " · ".join(
                                f"{chr(97 + idx)}) {'Đúng' if val else 'Sai'}"
                                for idx, val in enumerate(raw_ind_ans[:4])
                            )
                        )
                    else:
                        ind_ans_text = str(raw_ind_ans).strip()
                        ind_ans_html = field(ind_ans_text, None) if ind_ans_text else ""
                    if ind_ans_html:
                        ind_parts.append(
                            f'<div class="ind-check-row"><b>Kết quả đối chiếu:</b> '
                            f"{ind_ans_html}</div>"
                        )
                ind_sol = str(ind.get("solution") or ind.get("explanation") or "").strip()
                if ind_sol:
                    ind_parts.append(
                        f'<div class="ind-check-row"><b>Lời giải đối chiếu:</b> '
                        f"{field(ind_sol, None)}</div>"
                    )
                ind_reason = str(ind.get("reason") or "").strip()
                if ind_reason and ind_reason not in ind_sol:
                    ind_parts.append(
                        f'<div class="ind-check-reason"><b>Ghi chú đối chiếu:</b> '
                        f"{field(ind_reason, None)}</div>"
                    )
                verdicts = ind.get("optionVerdicts")
                if isinstance(verdicts, list) and verdicts:
                    q_type_norm = q_type
                    verdict_parts = [
                        format_option_verdict_text(v_idx, v, q_type=q_type_norm)
                        for v_idx, v in enumerate(verdicts)
                        if v is not None and str(v).strip()
                    ]
                    verdict_str = "; ".join(part for part in verdict_parts if part)
                    if verdict_str:
                        ind_parts.append(
                            f'<div class="ind-check-row"><b>Nhận định phương án:</b> '
                            f"{field(verdict_str, None)}</div>"
                        )
                body += (
                    f'<div class="independent-check is-{ind_verdict}" '
                    f'data-independent-verdict="{ind_verdict}">' + "".join(ind_parts) + "</div>"
                )
            if not clean_teacher:
                approved = _is_export_question_approved(q, exam)
                body += (
                    "<small>"
                    + (
                        "Giáo viên đã duyệt bản hiện tại."
                        if approved
                        else "Chưa được giáo viên duyệt bản hiện tại."
                    )
                    + "</small>"
                )
            if show_draft_banner:
                for warn in match_question_warnings(q, i + 1, normalized_warnings):
                    w_code = html.escape(str(warn.get("code") or "").strip(), quote=True)
                    code_attr = f' data-warning-code="{w_code}"' if w_code else ""
                    body += (
                        f'<div class="question-draft-note"{code_attr}>'
                        f"<strong>Lưu ý rà soát:</strong> {plain(format_draft_warning(warn))}"
                        "</div>"
                    )
        body += "</section>"
    if paper_cfg["show_end_marker_html"] or paper_cfg["show_signature_block"]:
        body += '<div class="exam-end-block">'
        if paper_cfg["show_end_marker_html"]:
            body += '<p class="exam-end-marker"><b>——— HẾT ———</b></p>'
        if (
            not teacher
            and (paper_cfg["official"] or paper_cfg["show_exam_rule_note"])
            and paper_cfg["show_exam_rule_note"]
            and paper_cfg["rule_note"]
        ):
            body += f'<p class="exam-rule-note"><i>{plain(paper_cfg["rule_note"])}</i></p>'
        if paper_cfg["show_signature_block"]:
            head_nm = plain(paper_cfg["head_teacher"]) if paper_cfg["head_teacher"] else ""
            auth_nm = plain(paper_cfg["author_teacher"]) if paper_cfg["author_teacher"] else ""
            body += (
                '<div class="exam-signature-grid">'
                "<div><p><b>DUYỆT CỦA TỔ CHUYÊN MÔN</b></p>"
                '<p class="sig-hint"><i>(Ký và ghi rõ họ tên)</i></p>'
                + (f'<p class="sig-name"><b>{head_nm}</b></p>' if head_nm else "")
                + "</div><div><p><b>GIÁO VIÊN RA ĐỀ</b></p>"
                '<p class="sig-hint"><i>(Ký và ghi rõ họ tên)</i></p>'
                + (f'<p class="sig-name"><b>{auth_nm}</b></p>' if auth_nm else "")
                + "</div></div>"
            )
        body += "</div>"
    custom_footer_text = (
        str(exam["layout"].get("footerText") or "").strip()
        if isinstance(exam.get("layout"), dict)
        else ""
    )
    if custom_footer_text:
        body += f'<div class="exam-custom-footer">{plain(custom_footer_text)}</div>'
    origin = html.escape(origin.rstrip("/"), quote=True)
    # Dấu câu thuộc văn bản nhưng cần in trên cùng dòng với khối toán đứng trước.
    body = re.sub(
        r'(<span class="math" data-display="true">[^<]*</span>)([.,;:!?]+)',
        r'<span class="punctuated-math">\1<span>\2</span></span>',
        body,
    )
    math_css, math_script = "", ""
    if rendered_math is None:
        math_css = f'<link rel="stylesheet" href="{origin}/assets/katex/katex.min.css">'
        math_script = (
            f'<script type="module">import katex from "{origin}/assets/katex/katex.mjs";'
            f'import "{origin}/assets/katex/contrib/mhchem.mjs";'
            'for(const n of document.querySelectorAll(".math")){'
            'const norm=(n.textContent||"")'
            '.replace(/\\\\(begin|end)\\{align\\*?\\}/g,"\\\\$1{aligned}")'
            '.replace(/\\\\(begin|end)\\{gather\\*?\\}/g,"\\\\$1{gathered}")'
            '.replace(/\\\\(?:begin|end)\\{equation\\*?\\}/g,"")'
            ".trim();"
            "katex.render(norm,n,{throwOnError:false,trust:false,"
            'displayMode:n.dataset.display==="true"});}</script>'
        )
    else:
        body = _embed_rendered_math(body, rendered_math, strict=True)
    font = (
        layout.get("font")
        if layout.get("font")
        in {
            "Times New Roman",
            "Arial",
            "Calibri",
            "Cambria",
            "Georgia",
            "Verdana",
            "Tahoma",
            "Trebuchet MS",
            "Arial Narrow",
            "Courier New",
            "Garamond",
            "Palatino Linotype",
        }
        else "Times New Roman"
    )
    size = float(paper_cfg["font_size"])
    title_size, meta_size, role_size = header_font_sizes(size)
    lh_val = paper_cfg["line_height"]
    line_height_css = (
        f"line-height:{lh_val:g};"
        if isinstance(lh_val, (int, float))
        else ("line-height:1.25;" if is_school_preset else "")
    )
    page_width, page_height, page_margins, page_color = effective_page_geometry(
        layout, paper_cfg, page_geometry
    )
    running_footer_css = ""
    if paper_cfg["show_running_footer"] and not presenting:
        left_footer = (
            f"Mã đề {paper_cfg['variant_code']}"
            if paper_cfg["variant_code"]
            else (paper_cfg["school"] or "")
        )
        left_escaped = left_footer.replace("\\", "\\\\").replace('"', '\\"')
        running_footer_css = (
            '@top-left{content:""}@top-center{content:""}@top-right{content:""}'
            f'@bottom-left{{content:"{left_escaped}";font-family:"{font}",serif;'
            "font-size:9.5pt;font-style:italic;color:#333}"
            '@bottom-center{content:""}'
            f'@bottom-right{{content:"Trang " counter(page) " / " counter(pages);'
            f'font-family:"{font}",serif;font-size:9.5pt;color:#333}}'
        )
    school_preset_css = ""
    if is_school_preset:
        is_primary_student = not teacher and paper_cfg["preset"] == "primary_tt27"
        tf_primary_css = (
            '.exam-tf-list>ol[type="a"]{counter-reset:tf_c;list-style:none;padding-left:64px}'
            '.exam-tf-list>ol[type="a"]>li::marker{'
            r'content:"[\00a0\00a0] " counter(tf_c,lower-alpha) ") ";'
            "font-weight:700}"
            if is_primary_student
            else ""
        )
        justify_css = (
            "section>p:first-child,.passage>p{text-align:justify}"
            if paper_cfg["justify_text"]
            else ""
        )
        school_preset_css = (
            f"{justify_css}"
            "section{margin:4.5pt 0}section p{margin:1.5pt 0}"
            "ol,ul{margin:1.5pt 0}li{margin:0.5pt 0}"
            ".exam-header-official{column-gap:6mm;border-bottom:none;margin-bottom:5pt}"
            ".exam-period,.exam-year{font-weight:700;margin:0 0 2pt}"
            ".exam-team{font-weight:700;margin:0 0 2pt}"
            ".exam-admin-rule{border-top:1px solid #111;width:36%;margin:4pt auto 4pt}"
            ".exam-official-label{font-weight:700;margin:2pt 0 1pt}"
            ".exam-page-count{font-size:9.5pt;margin:1pt 0 0}"
            "p.exam-code-boxed{display:inline-block;border:1.5px solid #111;padding:2pt 10pt;"
            "margin:4pt auto 0}"
            ".exam-student-line{margin:5pt 0 4pt;font-weight:400}"
            ".exam-score-box{border-collapse:collapse;width:100%;margin:4pt 0 8pt;"
            "break-inside:avoid;page-break-inside:avoid}"
            ".exam-score-box th{border:1px solid #111;padding:3pt 6pt;font-size:10.5pt;"
            "text-align:center}"
            ".exam-score-box td{border:1px solid #111;height:18mm;vertical-align:top}"
            ".exam-score-box .score-cell{width:28%}.exam-score-box .comment-cell{width:72%}"
            ".teacher-answer-summary{margin:4pt 0 6pt;break-inside:avoid;page-break-inside:avoid}"
            ".teacher-answer-summary h2{font-size:11pt;margin:0 0 3pt;text-align:center}"
            ".teacher-answer-summary table{margin:3pt 0 4pt;font-size:10pt}"
            ".teacher-answer-summary th,.teacher-answer-summary td{border:1px solid #333;"
            "padding:1.8pt 4pt;text-align:center}"
            ".exam-section-part{margin:10pt 0 4pt;break-inside:avoid;page-break-inside:avoid;"
            "break-after:avoid;page-break-after:avoid}"
            ".exam-part-title{font-size:1em;font-weight:700;margin:0 0 2pt;color:#111;"
            "break-after:avoid;page-break-after:avoid}"
            ".exam-part-instr{font-size:.95em;margin:0 0 4pt;color:#111;"
            "break-after:avoid;page-break-after:avoid}"
            ".mcq-cols-2,.mcq-cols-4{column-gap:32px;padding-left:28px}"
            ':not(.exam-tf-list)>ol[type="A"]{counter-reset:mcq_c;list-style:none;padding-left:28px}'
            ':not(.exam-tf-list)>ol[type="A"]>li{counter-increment:mcq_c;position:relative}'
            ':not(.exam-tf-list)>ol[type="A"]>li::before{content:counter(mcq_c,upper-alpha) ". ";'
            "font-weight:700;"
            "position:absolute;left:-1.55em;width:1.45em;text-align:left}"
            f"{tf_primary_css}"
            ".write-answer-short{margin:4pt 0 6pt}"
            ".write-blank-span{display:inline-block;width:62%;"
            "border-bottom:1px dotted #333;height:1em}"
            ".write-answer-essay{margin:4pt 0 8pt}.write-answer-essay p{margin:0 0 4pt}"
            ".write-dotted-line{border-bottom:1px dotted #444;height:15pt;margin-bottom:3pt}"
            ".exam-end-block{margin:9pt 0 3pt;text-align:center;break-inside:avoid}"
            ".exam-end-marker{margin:0 0 3pt;letter-spacing:0.5pt}"
            ".exam-rule-note{font-size:10pt;margin:0 0 6pt;color:#111}"
            ".exam-signature-grid{display:grid;grid-template-columns:1fr 1fr;"
            "gap:16mm;margin-top:8pt;text-align:center}"
            ".exam-signature-grid .sig-hint{font-size:10pt;margin:1pt 0 22pt}"
            ".exam-signature-grid .sig-name{margin:0}"
        )
    admin_rule_css = (
        ""
        if is_school_preset
        else ".exam-admin:after{content:'';display:block;border-top:1px solid;"
        "width:30mm;margin:6pt auto 0}"
    )
    watermark_html = ""
    raw_wm_text = str(layout.get("watermarkText") or "").strip()
    if raw_wm_text:
        watermark_html += (
            '<div class="watermark-text" aria-hidden="true">'
            f"<span>{plain(raw_wm_text[:80])}</span></div>"
        )
    raw_wm_img = layout.get("watermarkImage")
    if isinstance(raw_wm_img, str) and raw_wm_img.strip():
        wm_png, _, _ = watermark_image_bytes(raw_wm_img, fade_alpha=1.0)
        wm_src = "data:image/png;base64," + base64.b64encode(wm_png).decode()
        watermark_html += (
            '<div class="watermark-img" aria-hidden="true">'
            f'<img src="{html.escape(wm_src, quote=True)}" alt=""></div>'
        )
        if raw_wm_text:
            watermark_html = f'<div class="watermark-pair">{watermark_html}</div>'
    body_wrap_css = (
        "max-width:190mm;margin:14mm auto;color:#111"
        if is_school_preset
        else "max-width:760px;margin:30px auto;color:#111"
    )
    return (
        '<!doctype html><html lang="vi"><meta charset="utf-8"><title>'
        + plain(exam.get("title"))
        + "</title>"
        + (
            '<meta name="viewport" content="width=device-width,initial-scale=1">'
            if presenting
            else ""
        )
        + math_css
        + "<style>"
        f'body{{font:{size:g}pt "{font}",serif;{line_height_css}{body_wrap_css}}}'
        "h1{font-size:18pt;text-align:center}section{margin:7pt 0}"
        "section p{margin:2pt 0}img{max-width:100%;height:auto}"
        "ol,ul{margin:2.5pt 0;padding-left:24px}li{margin:1pt 0}"
        "section>small{display:block;margin-top:1pt;font-size:9.5pt;"
        "line-height:1.25;color:#555;break-before:avoid}"
        ".exam-header{text-align:center;margin:0 0 8pt;break-inside:avoid}"
        '.exam-tf-list>ol[type="a"]{counter-reset:tf_c;padding-left:28px}'
        '.exam-tf-list>ol[type="a"]>li{counter-increment:tf_c}'
        '.exam-tf-list>ol[type="a"]>li::marker{'
        'content:counter(tf_c,lower-alpha) ") ";font-weight:700}'
        ".exam-custom-header{text-align:right;font-size:9.5pt;color:#475569;margin:0 0 6pt}"
        ".exam-custom-footer{text-align:center;font-size:9.5pt;color:#475569;margin:10pt 0 0}"
        ".exam-audio-bar,.question-audio-card{margin:6pt 0;padding:5pt 8pt;"
        "border:1px solid #cbd5e1;border-radius:4px;font-size:10pt;background:#f8fafc}"
        '.math[data-display="true"]{display:block;text-align:center;margin:4pt 0}'
        ".punctuated-math{display:flex;align-items:baseline;justify-content:center;"
        "break-inside:avoid;margin:4pt 0}"
        ".punctuated-math>.math,.punctuated-math .katex-display{margin:0}"
        ".exam-header{text-align:center;margin:0 0 8pt;break-inside:avoid;break-after:avoid}"
        ".exam-header p{margin:0 0 3pt;line-height:1.15}"
        f".exam-header .exam-title{{font-size:{title_size:g}pt;line-height:1.2;font-weight:700;"
        "margin:0 0 3pt;text-wrap:balance;overflow-wrap:anywhere;white-space:pre-line}"
        f".exam-header{{font-size:{meta_size:g}pt}}"
        ".exam-header-official{display:grid;grid-template-columns:minmax(0,46fr) minmax(0,54fr);"
        "column-gap:4mm;align-items:start}.exam-admin,.exam-heading{min-width:0}"
        ".exam-header-official .exam-admin{font-size:10.5pt}"
        ".exam-admin p,.exam-school{overflow-wrap:anywhere}"
        f".exam-school{{font-weight:700}}{admin_rule_css}.exam-code{{font-weight:700}}"
        f".exam-recipient{{font-size:{role_size:g}pt;line-height:1.2;"
        "margin:8pt 0;break-inside:avoid}"
        ".exam-teacher{text-align:center;font-weight:700}"
        ".exam-instructions{margin:8pt 0;line-height:1.35}"
        "p.exam-code-boxed{display:inline-block;border:1.5px solid #111;padding:2pt 10pt;"
        "margin:4pt auto 0}"
        ".exam-section-part{margin:10pt 0 4pt;break-inside:avoid;page-break-inside:avoid;"
        "break-after:avoid;page-break-after:avoid}"
        ".exam-part-title{font-size:1.05em;font-weight:700;margin:0 0 2pt;color:#111;"
        "break-after:avoid;page-break-after:avoid}"
        ".exam-part-instr{font-size:.95em;margin:0 0 4pt;color:#111;"
        "break-after:avoid;page-break-after:avoid}"
        ".write-answer-short{margin:4pt 0 6pt}"
        ".write-blank-span{display:inline-block;width:62%;"
        "border-bottom:1px dotted #333;height:1em}"
        ".write-answer-essay{margin:4pt 0 8pt}.write-answer-essay p{margin:0 0 4pt}"
        ".write-dotted-line{border-bottom:1px dotted #444;height:15pt;margin-bottom:3pt}"
        "section>p:first-child:not(:last-child){break-after:avoid}"
        ".mcq-cols-2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));"
        "gap:2pt 28px;padding-left:28px}"
        ".mcq-cols-4{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));"
        "gap:2pt 28px;padding-left:28px}"
        "ol.mcq-cols-2 li,ol.mcq-cols-4 li{min-width:0;padding-right:4px}"
        f"{school_preset_css}"
        ".watermark-text{position:fixed;inset:0;display:flex;align-items:center;"
        "justify-content:center;pointer-events:none;z-index:-1;opacity:0.12;"
        "font-size:44pt;font-weight:700;color:#475569;transform:rotate(-35deg);text-align:center}"
        ".watermark-img{position:fixed;inset:0;display:flex;align-items:center;"
        "justify-content:center;pointer-events:none;z-index:-1;opacity:0.12}"
        ".watermark-img img{max-width:65%;max-height:65%;object-fit:contain}"
        ".watermark-pair{position:fixed;inset:0;display:flex;flex-direction:column;"
        "align-items:center;justify-content:center;gap:6mm;pointer-events:none;z-index:-1}"
        ".watermark-pair>div{position:static;z-index:auto;transform:none;width:80%}"
        ".watermark-pair>.watermark-text{font-size:26pt;overflow-wrap:anywhere}"
        ".watermark-pair img{max-height:30vh}"
        "table{border-collapse:collapse;width:100%;table-layout:fixed}"
        "td,th{border:1px solid;padding:5px;vertical-align:top;overflow-wrap:anywhere;"
        "word-break:break-word}"
        "table.dense-table{font-size:9pt}"
        "table.dense-table td,table.dense-table th{padding:2px 2.5px;line-height:1.22}"
        "table caption{margin-bottom:4px}"
        "figure svg{max-width:100%;height:auto}"
        "figure{break-inside:avoid;text-align:center;margin:12px 0}"
        "figure img{display:block;margin:auto}"
        "td img{max-width:100%;max-height:180px;display:block;margin:4px auto}"
        ".cell-caption{display:block;text-align:center;margin-top:4px}"
        'code{font-family:"Consolas","Courier New",monospace;font-size:0.93em;'
        "background:#f3f4f6;padding:0 3px;border-radius:3px}"
        ".code-block,pre{background:#f4f6f5;padding:10px 12px;border-radius:6px;"
        'border:1px solid #d7e0dc;font-family:Consolas,"Courier New",monospace;font-size:9.5pt;'
        "line-height:1.45;white-space:pre-wrap;tab-size:4;-moz-tab-size:4;"
        "overflow-wrap:normal;word-break:normal;margin:8px 0}"
        ".code-block code,pre code{font-family:inherit;font-size:inherit;"
        "white-space:inherit;tab-size:inherit;overflow-wrap:normal;word-break:normal}"
        "td .code-block,th .code-block{margin:2px 0;padding:6px 8px;font-size:9.5pt;"
        "white-space:pre-wrap;tab-size:4;overflow-wrap:anywhere;word-break:break-word}"
        ".passage{border:1px solid #cbd5e1;border-left:4px solid #0f4c81;background:#f8fafc;"
        "padding:10px 14px;border-radius:6px;margin:12px 0}"
        + (
            ".independent-check{border:1px solid #cbd5e1;border-left:4px solid #0f4c81;"
            "background:#f8fafc;padding:8px 12px;border-radius:6px;margin:8px 0;"
            "font-size:11.5pt;break-inside:avoid}"
            ".independent-check.is-matched{border-left-color:#15803d;background:#f0fdf4}"
            ".independent-check.is-mismatch{border-left-color:#b45309;background:#fffbeb}"
            ".independent-check.is-inconclusive{border-left-color:#64748b;background:#f8fafc}"
            ".independent-check p{margin:3px 0}"
            ".ind-check-row p,.ind-check-reason p{display:inline;margin:0}"
            ".ind-check-head{color:#0f4c81}"
            ".ind-check-reason{color:#475569;font-size:10.5pt;margin:3px 0}"
            if teacher
            else ""
        )
        + ".passage-lead{margin:4px 0}"
        ".exam-part-heading,.choice-track-heading{font-size:1.08em;font-weight:700;"
        "color:#0f4c81;margin:16px 0 8px;break-after:avoid}"
        ".choice-track-banner{border:2px solid #0f4c81;background:#eff6ff;color:#0f172a;"
        "padding:10px 14px;border-radius:6px;margin:16px 0 10px;"
        "break-inside:avoid;break-after:avoid}"
        "li>p,td>p,th>p{margin:0}tr{break-inside:avoid}"
        "blockquote,small{font-size:11pt;color:#444}"
        f"body{{background:{page_color}}}@page{{size:{page_width:g}mm {page_height:g}mm;margin:"
        + " ".join(f"{m:g}mm" for m in page_margins)
        + (f";{running_footer_css}" if running_footer_css else "")
        + "}"
        ".page-break{break-before:page}"
        "@media print{body{margin:0;max-width:none}"
        + ("ol,ul{break-inside:avoid}" if teacher else "section,ol,ul{break-inside:avoid}")
        + "section:has(.code-block),section:has(table),.code-block,pre{break-inside:auto}"
        ".code-block,pre,.code-block code,pre code{overflow-wrap:anywhere;word-break:break-word}"
        ".exam-audio-bar audio,.question-audio-card audio{display:none}"
        ".passage{break-inside:avoid;break-after:avoid}"
        ".rubric-title{break-after:avoid}.solution-steps-box>p{break-after:avoid}}"
        + (
            ".draft-banner{border:2px solid #b45309;background:#fffbeb;color:#78350f;"
            "padding:10px 14px;margin:12px 0;border-radius:6px}"
            ".draft-banner-title{font-weight:700;margin:0 0 6px}"
            ".draft-banner ul{margin:4px 0 0 18px;padding:0}"
            ".question-draft-note{border-left:3px solid #d97706;background:#fffbeb;"
            "color:#78350f;padding:6px 10px;margin:8px 0;font-size:11pt}"
            if show_draft_banner
            else ""
        )
        + (PRESENTATION_CSS if presenting else "")
        + "</style><body>"
        + watermark_html
        + body
        + math_script
        + (PRESENTATION_SCRIPT if presenting else "")
        + "</body></html>"
    )


def _embed_rendered_math(
    html_body: str, rendered_math: dict[str, str], *, strict: bool = True
) -> str:
    def embed_math(match: re.Match[str]) -> str:
        latex = html.unescape(match["text"].replace("<br>", "\n"))
        mathml = rendered_math.get(latex)
        if mathml is None:
            if not strict:
                return match.group(0)
            err = AIError(
                "export_render_failed",
                "Thiếu công thức đã dựng; chưa xuất tệp.",
                http_status=502,
            )
            attach_error_diagnostic(
                err,
                {
                    "stage": "embed_math",
                    "missingLatex": latex[:80],
                },
            )
            raise err
        if match["display"] == "true":
            mathml = mathml.replace("<math ", '<math display="block" ', 1)
        return mathml

    return re.sub(
        r'<(?P<tag>span|div) class="math"(?: data-display="(?P<display>true|false)")?>'
        r"(?P<text>.*?)</(?P=tag)>",
        embed_math,
        html_body,
        flags=re.S,
    )


def chrome_path():
    import os

    candidates = [
        os.environ.get("BROWSER_PATH"),
        shutil.which("chrome"),
        shutil.which("chromium"),
        "C:/Program Files/Google/Chrome/Application/chrome.exe",
        "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    ]
    return next((p for p in candidates if p and Path(p).is_file()), None)


# shortcut: recognize common positional wording until the editor can mark an option as fixed.
_POSITION_DEPENDENT = re.compile(
    r"\b[A-D]\b|(?i:(?:cả|hai|ba|bốn|tất cả|mọi|một trong (?:hai|ba))\s*"
    r"(?:hai|ba|bốn|ý|đáp án|phương án|lựa chọn|câu)|"
    r"(?:tất cả|không có).{0,30}(?:trên|sau|đầu|cuối)|"
    r"phương án (?:đầu|cuối|trên|dưới|[a-f]\b)|(?:chọn|đáp án)\s*\(?[a-f]\b|"
    r"(?:câu|bài|hình|bảng)\s*(?:trước|sau|trên|dưới)|all of|none of|both)",
)
_QUESTION_REFERENCE = re.compile(r"\b(?:câu|bài)\s*(?:số\s*)?(\d+)\b", re.IGNORECASE)
_RELATIVE_BACKWARD_REF = re.compile(
    r"\b(?:câu|bài)\s*(?:trước|trên|kế\s*trước|vừa\s*rồi)\b",
    re.IGNORECASE,
)
_RELATIVE_FORWARD_REF = re.compile(
    r"\b(?:câu|bài)\s*(?:sau|dưới)\b",
    re.IGNORECASE,
)
_PLURAL_RELATIVE_BACKWARD_REF = re.compile(
    r"\b(?:các|những|tất\s+cả(?:\s+(?:các|những))?)\s+(?:câu|bài)\s*"
    r"(?:trước|trên|kế\s*trước|vừa\s*rồi)\b",
    re.IGNORECASE,
)
_PLURAL_RELATIVE_FORWARD_REF = re.compile(
    r"\b(?:các|những|tất\s+cả(?:\s+(?:các|những))?)\s+(?:câu|bài)\s*(?:sau|dưới)\b",
    re.IGNORECASE,
)
_RELATIVE_QUESTION_REF = re.compile(
    r"\b(?:câu|bài)\s*(?:trước|sau|trên|dưới|kế\s*trước|vừa\s*rồi)\b",
    re.IGNORECASE,
)
_OPTION_LABELS = "ABCDEF"


def _extract_rich_doc_text(node: Any, depth: int = 0) -> str:
    if not isinstance(node, dict) or depth > 64:
        return ""
    kind = node.get("type")
    if kind == "text":
        text = node.get("text")
        return text if isinstance(text, str) else ""
    if kind == "hardBreak":
        return "\n"
    if kind == "mathInline":
        attrs = node.get("attrs")
        if isinstance(attrs, dict):
            latex = attrs.get("latex")
            if isinstance(latex, str) and latex:
                return f"${latex}$"
        return ""
    children = node.get("content")
    if not isinstance(children, list):
        return ""
    parts = [_extract_rich_doc_text(child, depth + 1) for child in children]
    sep = (
        " | "
        if kind == "tableRow"
        else (
            "\n"
            if kind
            in {
                "doc",
                "bulletList",
                "orderedList",
                "listItem",
                "blockquote",
                "table",
                "tableCell",
                "tableHeader",
            }
            else ""
        )
    )
    return sep.join(part for part in parts if part)


def _question_reference_texts(question: Any) -> list[str]:
    """Thu thập văn bản câu hỏi phục vụ phát hiện tham chiếu vị trí khi trộn mã đề."""
    if not isinstance(question, dict):
        return []
    texts: list[str] = []
    for key in ("stem", "answerText", "explanation", "solution"):
        val = question.get(key)
        if isinstance(val, str) and val:
            texts.append(val)
    options = question.get("options")
    if isinstance(options, list):
        for opt in options:
            if isinstance(opt, str) and opt:
                texts.append(opt)
    for doc_key in ("richDoc", "explanationDoc"):
        doc_text = _extract_rich_doc_text(question.get(doc_key))
        if doc_text:
            texts.append(doc_text)
    option_docs = question.get("optionDocs")
    if isinstance(option_docs, list):
        for doc in option_docs:
            doc_text = _extract_rich_doc_text(doc)
            if doc_text:
                texts.append(doc_text)
    rubric = question.get("rubric")
    if isinstance(rubric, list):
        for step in rubric:
            if isinstance(step, str) and step:
                texts.append(step)
            elif isinstance(step, dict):
                for rkey in ("text", "criterion", "content", "step"):
                    rval = step.get(rkey)
                    if isinstance(rval, str) and rval:
                        texts.append(rval)
                rdoc_text = _extract_rich_doc_text(step.get("richDoc"))
                if rdoc_text:
                    texts.append(rdoc_text)
    return texts


def _normalize_block_token(value):
    if isinstance(value, str):
        cleaned = value.strip()
        return cleaned or None
    if type(value) is int:
        return str(value)
    if value is None:
        return None
    raise AIError("invalid_variant", "Mã nhóm ngữ liệu chưa hợp lệ.", http_status=400)


def _block_identity(question):
    if not isinstance(question, dict):
        return None
    passage_id = _normalize_block_token(question.get("passageId"))
    group_id = _normalize_block_token(question.get("groupId"))
    if passage_id is None and group_id is None:
        return None
    return (passage_id, group_id)


def _singular_q_word(word: str) -> str:
    if word.lower().startswith("questions"):
        return word[:-1]
    return word


def _update_range_in_text(text: str, start: int, end: int) -> str:
    if not isinstance(text, str) or not text.strip():
        return text
    normalized = unicodedata.normalize("NFC", text)

    range_pattern = re.compile(
        r"(?i)\b(từ\s+|from\s+)?(questions?|câu(?:\s+hỏi)?(?:\s+số)?)\s+\d+"
        r"(\s*(?:–|—|-|−|\.\.|đến|tới|to)\s*)"
        r"((?:questions?|câu(?:\s+hỏi)?(?:\s+số)?)\s+)?\d+\b"
    )
    list_pattern = re.compile(
        r"(?i)\b(questions?|câu(?:\s+hỏi)?(?:\s+số)?)\s+\d+"
        r"((?:\s*(?:,|và|and)\s*(?:(?:questions?|câu(?:\s+hỏi)?(?:\s+số)?)\s+)?\d+)+)\b"
    )
    tail_item_pattern = re.compile(
        r"(\s*(?:,|và|and)\s*)((?:questions?|câu(?:\s+hỏi)?(?:\s+số)?)\s+)?(\d+)",
        re.IGNORECASE,
    )

    def _repl_range(m: re.Match[str]) -> str:
        prefix = m.group(1) or ""
        word1 = m.group(2)
        sep = m.group(3)
        word2 = m.group(4) or ""
        if start == end:
            head = _singular_q_word(word1)
            if prefix and prefix.strip()[0].isupper() and head[0].islower():
                head = head[0].upper() + head[1:]
            return f"{head} {start}"
        return f"{prefix}{word1} {start}{sep}{word2}{end}"

    def _repl_list(m: re.Match[str]) -> str:
        word1 = m.group(1)
        tail = m.group(2)
        items = tail_item_pattern.findall(tail)
        if start == end:
            return f"{_singular_q_word(word1)} {start}"
        if not items:
            return m.group(0)
        count = 1 + len(items)
        if end - start + 1 == count:
            out = f"{word1} {start}"
            for idx, (sep, word2, _) in enumerate(items, 1):
                out += f"{sep}{word2}{start + idx}"
            return out
        if len(items) == 1 and end - start > 1:
            sep_char = " to " if word1.lower().startswith("question") else "–"
            return f"{word1} {start}{sep_char}{end}"
        return f"{word1} {start}–{end}"

    updated = range_pattern.sub(_repl_range, normalized)
    updated = list_pattern.sub(_repl_list, updated)
    return text if updated == normalized else updated


def _has_non_empty_header_value(value: Any) -> bool:
    if isinstance(value, str):
        return bool(value.strip())
    if isinstance(value, (dict, list)):
        return bool(value)
    return False


def _update_range_in_rich_doc(doc: Any, start: int, end: int, depth: int = 0) -> Any:
    if not isinstance(doc, dict) or depth > 64:
        return doc
    kind = doc.get("type")
    if kind == "codeBlock":
        return doc
    if kind == "text":
        marks = doc.get("marks")
        has_code = isinstance(marks, list) and any(
            isinstance(mark, dict) and mark.get("type") == "code" for mark in marks
        )
        text = doc.get("text")
        if not has_code and isinstance(text, str) and text.strip():
            updated = _update_range_in_text(text, start, end)
            if updated != text:
                return {**doc, "text": updated}
        return doc
    children = doc.get("content")
    if not isinstance(children, list):
        return doc
    new_children: list[Any] = []
    changed = False
    for child in children:
        updated_child = _update_range_in_rich_doc(child, start, end, depth + 1)
        if updated_child is not child:
            changed = True
        new_children.append(updated_child)
    return {**doc, "content": new_children} if changed else doc


def _block_display_label(block_key, title=None):
    passage_id, group_id = block_key
    if passage_id is not None and group_id is not None and str(passage_id) != str(group_id):
        base = f"Ngữ liệu {passage_id} · Nhóm {group_id}"
    elif passage_id is not None:
        base = f"Ngữ liệu {passage_id}"
    else:
        base = f"Nhóm {group_id}"
    if isinstance(title, str) and title.strip():
        return f"{base} ({title.strip()})"
    return base


def _answer_code(question):
    if not isinstance(question, dict):
        return None
    ans = saved_answer(question)
    if ans is None:
        return None
    return saved_answer_label(question)


def describe_variant_option_mapping(original_question, variant_question):
    """Tính ánh xạ phương án MCQ giữa câu gốc và câu sau hoán vị mà không sửa dữ liệu câu."""
    original_answer = _answer_code(original_question)
    variant_answer = _answer_code(variant_question)
    if (
        not isinstance(original_question, dict)
        or not isinstance(variant_question, dict)
        or _norm_qtype(original_question.get("type")) != "mcq"
        or _norm_qtype(variant_question.get("type")) != "mcq"
    ):
        return {
            "optionsShuffled": False,
            "optionMapping": {},
            "originalAnswer": original_answer,
            "variantAnswer": variant_answer,
        }
    original_options = original_question.get("options")
    variant_options = variant_question.get("options")
    if (
        not isinstance(original_options, list)
        or not isinstance(variant_options, list)
        or not 2 <= len(original_options) <= len(_OPTION_LABELS)
        or len(variant_options) != len(original_options)
        or any(not isinstance(opt, str) or not opt.strip() for opt in original_options)
        or any(not isinstance(opt, str) or not opt.strip() for opt in variant_options)
        or len(set(original_options)) != len(original_options)
        or set(original_options) != set(variant_options)
    ):
        return {
            "optionsShuffled": False,
            "optionMapping": {},
            "originalAnswer": original_answer,
            "variantAnswer": variant_answer,
        }
    option_mapping = {
        _OPTION_LABELS[old_idx]: _OPTION_LABELS[variant_options.index(opt)]
        for old_idx, opt in enumerate(original_options)
    }
    return {
        "optionsShuffled": original_options != variant_options,
        "optionMapping": option_mapping,
        "originalAnswer": original_answer,
        "variantAnswer": variant_answer,
    }


def _summarize_passage_groups(original_questions, variant_questions):
    original_order = []
    original_numbers_by_key = {}
    titles_by_key = {}
    for idx, q in enumerate(original_questions, 1):
        key = _block_identity(q)
        if key is None:
            continue
        if key not in original_numbers_by_key:
            original_order.append(key)
            original_numbers_by_key[key] = []
        original_numbers_by_key[key].append(idx)
        title = q.get("passageTitle")
        if key not in titles_by_key and isinstance(title, str) and title.strip():
            titles_by_key[key] = title.strip()

    variant_numbers_by_key = {}
    for idx, q in enumerate(variant_questions, 1):
        key = _block_identity(q)
        if key is not None:
            variant_numbers_by_key.setdefault(key, []).append(idx)

    groups = []
    for key in original_order:
        v_nums = variant_numbers_by_key.get(key, [])
        contiguous = bool(v_nums) and v_nums == list(range(v_nums[0], v_nums[-1] + 1))
        groups.append(
            {
                "passageId": key[0],
                "groupId": key[1],
                "label": _block_display_label(key, titles_by_key.get(key)),
                "originalNumbers": original_numbers_by_key[key],
                "questionNumbers": v_nums,
                "contiguous": contiguous,
            }
        )
    return groups


def _validate_relative_question_refs(
    questions: list[dict[str, Any]],
    plan: dict[str, Any],
) -> None:
    mode = plan["mode"]
    positions = plan["positions"]
    units = plan["units"]
    unit_of: dict[int, int] = {}
    if mode in ("standalone", "intra_block"):
        unlocked = [i for i in positions if questions[i].get("lockPosition") is not True]
        moving = set(unlocked) if len(unlocked) >= 2 else set()
    else:
        locked_flags = [
            any(questions[idx].get("lockPosition") is True for idx in unit) for unit in units
        ]
        unlocked_units = [
            unit for unit, is_locked in zip(units, locked_flags, strict=True) if not is_locked
        ]
        if any(locked_flags) and len({len(u) for u in unlocked_units}) != 1:
            moving = set()
        elif len(unlocked_units) >= 2:
            moving = {idx for unit in unlocked_units for idx in unit}
        else:
            moving = set()
        for unit_idx, unit in enumerate(units):
            for idx in unit:
                unit_of[idx] = unit_idx

    if not moving:
        return

    def _pair_broken(a: int, b: int) -> bool:
        if a not in moving and b not in moving:
            return False
        if a in moving and b in moving:
            return not (mode == "multi_block" and a in unit_of and unit_of.get(a) == unit_of.get(b))
        return True

    for idx in range(len(questions)):
        texts = _question_reference_texts(questions[idx])
        if not texts:
            continue
        has_plural_backward = any(_PLURAL_RELATIVE_BACKWARD_REF.search(text) for text in texts)
        has_plural_forward = any(_PLURAL_RELATIVE_FORWARD_REF.search(text) for text in texts)
        has_backward = any(_RELATIVE_BACKWARD_REF.search(text) for text in texts)
        has_forward = any(_RELATIVE_FORWARD_REF.search(text) for text in texts)
        if not (has_plural_backward or has_plural_forward or has_backward or has_forward):
            continue

        broken = False
        if has_plural_backward and (any(m < idx for m in moving) or idx in moving):
            broken = True
        if has_plural_forward and (any(m > idx for m in moving) or idx in moving):
            broken = True
        if has_backward and (
            (idx == 0 and idx in moving) or (idx > 0 and _pair_broken(idx - 1, idx))
        ):
            broken = True
        if has_forward and (
            (idx == len(questions) - 1 and idx in moving)
            or (idx + 1 < len(questions) and _pair_broken(idx, idx + 1))
        ):
            broken = True

        if broken:
            raise AIError(
                "invalid_variant",
                f"Câu {idx + 1} có tham chiếu tương đối tới câu liền kề trước/sau trong vùng trộn. "
                "Hãy giữ cố định hoặc bỏ chọn câu liên quan.",
                http_status=400,
            )


def _plan_variant_units(questions, ids, *, matrix=None, choice_groups=None):
    selected = set(ids)
    positions = [i for i, q in enumerate(questions) if q.get("id") in selected]
    if len(positions) != len(ids) or {questions[i]["id"] for i in positions} != selected:
        raise AIError(
            "invalid_variant",
            "Danh sách câu đã thay đổi. Chọn lại câu cần trộn.",
            http_status=400,
        )
    selected_numbers = {str(i + 1) for i in positions}
    if any(
        selected_numbers.intersection(_QUESTION_REFERENCE.findall(text))
        for question in questions
        for text in _question_reference_texts(question)
    ):
        raise AIError(
            "invalid_variant",
            "Có câu được nhắc theo số hoặc vị trí trước/sau trong đề. Hãy bỏ chọn câu đó.",
            http_status=400,
        )
    resolved_groups = (
        list(choice_groups)
        if choice_groups is not None
        else (
            exam_choice_groups(questions, matrix)
            if matrix is not None
            else [str(q.get("choiceGroup") or q.get("track") or "").strip() for q in questions]
        )
    )
    first = questions[positions[0]]
    first_group = resolved_groups[positions[0]].strip().casefold()
    span_indices = list(range(positions[0], positions[-1] + 1))
    if any(
        _norm_qtype(questions[i].get("type")) != _norm_qtype(first.get("type"))
        or uses_table(questions[i]) != uses_table(first)
        or questions[i].get("sectionId") != first.get("sectionId")
        or resolved_groups[i].strip().casefold() != first_group
        for i in span_indices
    ):
        raise AIError(
            "invalid_variant",
            "Chọn câu trong cùng phần, cùng dạng và cùng ngữ liệu bảng.",
            http_status=400,
        )
    span_keys = [_block_identity(questions[i]) for i in span_indices]
    unique_span_keys = set(span_keys)
    if len(unique_span_keys) == 1:
        single_key = next(iter(unique_span_keys))
        plan = {
            "mode": "intra_block" if single_key is not None else "standalone",
            "positions": positions,
            "units": [[i] for i in positions],
            "block_key": single_key,
            "contiguous_span": positions == span_indices,
        }
        _validate_relative_question_refs(questions, plan)
        return plan

    # Khi chọn qua nhiều khối: mỗi khối ngữ liệu/nhóm phải đầy đủ 100% và đứng liên tiếp.
    pos_set = set(positions)
    if any(i not in pos_set and _block_identity(questions[i]) is not None for i in span_indices):
        raise AIError(
            "invalid_variant",
            "Chọn câu trong cùng phần, cùng dạng và cùng ngữ liệu bảng.",
            http_status=400,
        )
    all_key_positions = {}
    for idx, question in enumerate(questions):
        key = _block_identity(question)
        if key is not None:
            all_key_positions.setdefault(key, []).append(idx)

    selected_keys = {_block_identity(questions[i]) for i in positions}
    for key in selected_keys:
        if key is None:
            continue
        full_indices = all_key_positions[key]
        if full_indices != list(range(full_indices[0], full_indices[-1] + 1)):
            raise AIError(
                "invalid_variant",
                "Nhóm ngữ liệu trong đề không liên tiếp; không thể hoán vị nguyên khối.",
                http_status=400,
            )
        if not set(full_indices).issubset(pos_set):
            raise AIError(
                "invalid_variant",
                "Không thể chọn một phần dở dang của nhóm ngữ liệu để trộn với câu ngoài nhóm.",
                http_status=400,
            )

    has_standalone = None in selected_keys
    has_bare_group = any(
        key is not None and key[0] is None and key[1] is not None for key in selected_keys
    )
    if has_standalone and has_bare_group:
        raise AIError(
            "invalid_variant",
            "Chọn câu trong cùng phần, cùng dạng và cùng ngữ liệu bảng.",
            http_status=400,
        )

    units = []
    idx = 0
    while idx < len(positions):
        pos = positions[idx]
        key = _block_identity(questions[pos])
        if key is None:
            units.append([pos])
            idx += 1
        else:
            full_indices = all_key_positions[key]
            units.append(list(full_indices))
            idx += len(full_indices)

    if len(units) < 2:
        raise AIError(
            "invalid_variant",
            "Chọn ít nhất hai câu hoặc hai khối ngữ liệu độc lập để tạo mã đề.",
            http_status=400,
        )
    contiguous_span = positions == span_indices
    if not contiguous_span and len({len(unit) for unit in units}) != 1:
        raise AIError(
            "invalid_variant",
            "Chọn các khối ngữ liệu liền nhau khi kích thước các khối khác nhau.",
            http_status=400,
        )
    plan = {
        "mode": "multi_block",
        "positions": positions,
        "units": units,
        "block_key": None,
        "contiguous_span": contiguous_span,
    }
    _validate_relative_question_refs(questions, plan)
    return plan


def shuffle_variant_question(question, offset):
    options = question.get("options")
    docs = question.get("optionDocs")
    if (
        _norm_qtype(question.get("type")) != "mcq"
        or not isinstance(options, list)
        or not 2 <= len(options) <= len(_OPTION_LABELS)
        or any(not isinstance(option, str) or not option.strip() for option in options)
        or len(set(options)) != len(options)
        or (docs is not None and (not isinstance(docs, list) or len(docs) > len(options)))
    ):
        return question
    texts = [question.get("stem"), question.get("explanation"), *options]
    if any(_POSITION_DEPENDENT.search(text) for text in texts if isinstance(text, str)):
        return question
    size = len(options)
    order = [(i + offset % (size - 1) + 1) % size for i in range(size)]
    answer = saved_answer(question)
    result = {**question, "options": [options[i] for i in order]}
    if docs is not None:
        result["optionDocs"] = [docs[i] if i < len(docs) else None for i in order]
    labels = {old: order.index(old) for old in range(size)}
    if type(answer) is int and answer in labels:
        result["answer"] = labels[answer]
    remap_variant_comparison(result, order, _OPTION_LABELS)
    return result


def _is_check_integer(value):
    return type(value) is int or (type(value) is float and value.is_integer())


def _remap_check_answer(value, mapping, letters):
    if _is_check_integer(value):
        return mapping.get(value, value)
    if isinstance(value, (list, tuple)):
        moved = [_remap_check_answer(item, mapping, letters) for item in value]
        if all(_is_check_integer(item) for item in moved):
            return sorted(moved)
        if all(isinstance(item, str) and re.fullmatch(r"[A-Fa-f]", item) for item in moved):
            return sorted(moved, key=str.upper)
        return moved
    if not isinstance(value, str):
        return value
    text = value.strip()
    if re.fullmatch(r"[0-9]+", text):
        return str(mapping[int(text)]) if int(text) in mapping else value
    match = re.fullmatch(r"([A-Fa-f])([.)]?)", text)
    if match and (old := ord(match[1].upper()) - 65) in mapping:
        letter = letters[mapping[old]]
        return (letter.lower() if match[1].islower() else letter.upper()) + match[2]
    if re.search(r"[,;/+&]|\bvà\b", text, re.I):
        tokens = re.split(r"[\s,;/+&]+|\bvà\b", text, flags=re.I)
        tokens = [token for token in tokens if token]
        if len(tokens) > 1 and all(
            re.fullmatch(r"[A-Fa-f]", token) and ord(token.upper()) - 65 in mapping
            for token in tokens
        ):
            return ", ".join(sorted(letters[mapping[ord(token.upper()) - 65]] for token in tokens))
    return value


def remap_variant_comparison(result, order, letters):
    size = len(order)
    labels = {old: new for new, old in enumerate(order)}
    raw_check = result.get("independentCheck")
    if isinstance(raw_check, dict):
        check = deepcopy(raw_check)
        if _norm_qtype(result.get("type")) == "truefalse":
            for key in ("answer", "correctAnswer"):
                values = check.get(key)
                if isinstance(values, (list, tuple)) and values:
                    check[key] = [values[old] if old < len(values) else None for old in order]
        else:
            for key in ("answer", "answerIndex", "correctAnswer"):
                if key in check:
                    check[key] = _remap_check_answer(check[key], labels, letters)
        verdicts = check.get("optionVerdicts")
        if isinstance(verdicts, (list, tuple)) and verdicts:
            moved = [None] * max(size, len(verdicts))
            for index, verdict in enumerate(verdicts):
                old = index
                if isinstance(verdict, dict):
                    for key in ("option", "label"):
                        match = re.fullmatch(
                            r"([A-Fa-f])([.)]?)", str(verdict.get(key, "")).strip()
                        )
                        if match and ord(match[1].upper()) - 65 in labels:
                            old = ord(match[1].upper()) - 65
                            break
                    if old in labels:
                        for key in ("option", "label"):
                            match = re.fullmatch(
                                r"([A-Fa-f])([.)]?)", str(verdict.get(key, "")).strip()
                            )
                            if match:
                                letter = letters[labels[old]]
                                verdict[key] = (
                                    letter.lower() if match[1].islower() else letter.upper()
                                ) + match[2]
                moved[labels.get(old, index)] = verdict
            check["optionVerdicts"] = moved
        elif isinstance(verdicts, dict):
            moved, extras = {}, {}
            for key, verdict in verdicts.items():
                mapped = _remap_check_answer(str(key), labels, letters)
                if mapped != key or re.fullmatch(r"[A-Fa-f][.)]?|[0-9]+", str(key).strip()):
                    moved[mapped] = verdict
                else:
                    extras[key] = verdict
            check["optionVerdicts"] = {**moved, **extras}
        result["independentCheck"] = check
    if any(old != new for old, new in labels.items()):
        pairs = ", ".join(f"{letters[old]}→{letters[new]}" for old, new in labels.items())
        result["variantOptionNote"] = f"Tra chữ cái trong lời giải gốc theo mã đang in: {pairs}."
    else:
        result.pop("variantOptionNote", None)


_VARIANT_TITLE_SUFFIX_RE = re.compile(
    r"\s*(?:[·•\-–—|:,]\s*|\(\s*)?Mã\s+đề\s+[A-Za-z0-9_-]+\s*\)?\s*$",
    re.IGNORECASE,
)


def _base_exam_title(exam: dict[str, Any]) -> str:
    raw = str(exam.get("title") or "Đề thi").strip()
    cleaned = _VARIANT_TITLE_SUFFIX_RE.sub("", raw).strip()
    return cleaned or "Đề thi"


def _apply_variant_metadata(
    exam: dict[str, Any], code: str, questions: list[Any] | None = None
) -> dict[str, Any]:
    res = {
        **exam,
        "variantCode": code,
        "examCode": code,
        "title": f"{_base_exam_title(exam)} · Mã đề {code}",
    }
    if questions is not None:
        res["questions"] = questions
    raw_layout = exam.get("layout")
    if isinstance(raw_layout, dict):
        layout_copy = dict(raw_layout)
        if "variantCode" in layout_copy:
            layout_copy["variantCode"] = code
        if "examCode" in layout_copy:
            layout_copy["examCode"] = code
        raw_hc = layout_copy.get("headerConfig")
        if isinstance(raw_hc, dict):
            hc_copy = dict(raw_hc)
            if "variantCode" in hc_copy:
                hc_copy["variantCode"] = code
            if "examCode" in hc_copy:
                hc_copy["examCode"] = code
            layout_copy["headerConfig"] = hc_copy
        res["layout"] = layout_copy
    return res


def variant_section_unit_counts(questions, sections, *, matrix=None, choice_groups=None):
    if any(not isinstance(question, dict) for question in questions):
        raise AIError("invalid_variant", "Danh sách câu hỏi không hợp lệ.", http_status=400)
    resolved_groups = (
        list(choice_groups)
        if choice_groups is not None
        else (exam_choice_groups(questions, matrix) if matrix is not None else None)
    )
    counts = []
    seen_ids: set[str] = set()
    for section in sections:
        ids = section.get("questionIds") if isinstance(section, dict) else None
        if (
            not isinstance(ids, list)
            or not 2 <= len(ids) <= 300
            or any(not isinstance(value, str) or not value or value in seen_ids for value in ids)
        ):
            raise AIError(
                "invalid_variant",
                "Mỗi phần trộn phải có ít nhất hai câu và không trùng câu giữa các phần.",
                http_status=400,
            )
        counts.append(
            len(_plan_variant_units(questions, ids, choice_groups=resolved_groups)["units"])
        )
        seen_ids.update(ids)
    return counts


def exam_variant(exam, variant, *, choice_groups=None):
    questions = exam["questions"]
    resolved_groups = (
        list(choice_groups)
        if choice_groups is not None
        else exam_choice_groups(questions, exam.get("matrix"))
    )
    if (
        isinstance(variant, dict)
        and isinstance(variant.get("sections"), list)
        and variant["sections"]
    ):
        offset = variant.get("offset")
        if type(offset) is not int or offset < 0:
            raise AIError(
                "invalid_variant", "Chọn ít nhất hai câu và một mã đề hợp lệ.", http_status=400
            )
        sections = variant["sections"]
        unit_counts = variant_section_unit_counts(
            questions, sections, choice_groups=resolved_groups
        )
        group_by_id = {
            q["id"]: grp
            for q, grp in zip(questions, resolved_groups, strict=True)
            if isinstance(q, dict) and isinstance(q.get("id"), str)
        }
        current_exam = {**exam, "questions": list(questions)}
        for sec, unit_count in zip(sections, unit_counts, strict=True):
            cur_groups = [
                group_by_id.get(q.get("id"), "") if isinstance(q, dict) else ""
                for q in current_exam["questions"]
            ]
            current_exam = exam_variant(
                current_exam,
                {
                    "questionIds": sec["questionIds"],
                    "shuffleOptions": bool(sec.get("shuffleOptions", False)),
                    "offset": offset % min(6, unit_count),
                },
                choice_groups=cur_groups,
            )
        code = str(101 + offset)
        return _apply_variant_metadata(current_exam, code)
    ids = variant.get("questionIds") if isinstance(variant, dict) else None
    offset = variant.get("offset") if isinstance(variant, dict) else None
    shuffle = variant.get("shuffleOptions", False) if isinstance(variant, dict) else False
    if (
        not isinstance(ids, list)
        or not 2 <= len(ids) <= 300
        or any(not isinstance(value, str) or not value for value in ids)
        or len(set(ids)) != len(ids)
        or type(offset) is not int
        or offset < 0
        or type(shuffle) is not bool
        or any(not isinstance(q, dict) for q in questions)
    ):
        raise AIError(
            "invalid_variant", "Chọn ít nhất hai câu và một mã đề hợp lệ.", http_status=400
        )
    plan = _plan_variant_units(questions, ids, choice_groups=resolved_groups)
    units = plan["units"]
    if not 0 <= offset < min(6, len(units)):
        raise AIError(
            "invalid_variant", "Chọn ít nhất hai câu và một mã đề hợp lệ.", http_status=400
        )

    reordered = questions.copy()
    mode = plan["mode"]
    positions = plan["positions"]
    if mode in ("standalone", "intra_block"):
        locked_positions = [i for i in positions if questions[i].get("lockPosition") is True]
        unlocked_positions = [i for i in positions if questions[i].get("lockPosition") is not True]
        for pos in locked_positions:
            question = questions[pos]
            candidate = shuffle_variant_question(question, offset) if shuffle else question
            reordered[pos] = {
                **candidate,
                "pageBreak": questions[pos].get("pageBreak", False),
            }
        if unlocked_positions:
            group = [questions[i] for i in unlocked_positions]
            shift = offset % len(group) if len(group) >= 2 else 0
            rotated_group = group[shift:] + group[:shift]
            for index, question in zip(unlocked_positions, rotated_group, strict=True):
                candidate = shuffle_variant_question(question, offset) if shuffle else question
                reordered[index] = {
                    **candidate,
                    "pageBreak": questions[index].get("pageBreak", False),
                }
        if mode == "intra_block":
            block_key = plan["block_key"]
            block_indices = [i for i, q in enumerate(questions) if _block_identity(q) == block_key]
            head_idx = block_indices[0]
            if head_idx in set(positions):
                orig_head = questions[head_idx]
                orig_head_id = orig_head.get("id")
                moved_idx = next(
                    (idx for idx in positions if reordered[idx].get("id") == orig_head_id),
                    head_idx,
                )
                if moved_idx != head_idx:
                    for header_field in (
                        "passageTitle",
                        "passageLead",
                        "passageText",
                        "groupTitle",
                        "groupLead",
                        "lead",
                        "passageRichDoc",
                        "passageAudio",
                    ):
                        header_value = orig_head.get(header_field)
                        if not _has_non_empty_header_value(header_value):
                            continue
                        all_have_field = all(
                            _has_non_empty_header_value(questions[i].get(header_field))
                            for i in block_indices
                        )
                        if not all_have_field:
                            if not _has_non_empty_header_value(
                                reordered[head_idx].get(header_field)
                            ):
                                reordered[head_idx] = {
                                    **reordered[head_idx],
                                    header_field: header_value,
                                }
                            moved_copy = dict(reordered[moved_idx])
                            moved_copy.pop(header_field, None)
                            reordered[moved_idx] = moved_copy
    else:
        locked_flags = [
            any(questions[idx].get("lockPosition") is True for idx in unit) for unit in units
        ]
        if any(locked_flags):
            unlocked_slot_units = [
                unit for unit, is_locked in zip(units, locked_flags, strict=True) if not is_locked
            ]
            for unit, is_locked in zip(units, locked_flags, strict=True):
                if not is_locked:
                    continue
                for idx in unit:
                    question = questions[idx]
                    candidate = shuffle_variant_question(question, offset) if shuffle else question
                    reordered[idx] = {
                        **candidate,
                        "pageBreak": questions[idx].get("pageBreak", False),
                    }
            if unlocked_slot_units:
                shift = offset % len(unlocked_slot_units) if len(unlocked_slot_units) >= 2 else 0
                rotated_unlocked = unlocked_slot_units[shift:] + unlocked_slot_units[:shift]
                same_sizes = len({len(u) for u in unlocked_slot_units}) == 1
                if same_sizes:
                    for dest_unit, src_unit in zip(
                        unlocked_slot_units, rotated_unlocked, strict=True
                    ):
                        orig_start_break = questions[dest_unit[0]].get("pageBreak", False)
                        for local_idx, (dest_idx, src_idx) in enumerate(
                            zip(dest_unit, src_unit, strict=True)
                        ):
                            question = questions[src_idx]
                            candidate = (
                                shuffle_variant_question(question, offset) if shuffle else question
                            )
                            page_break = (
                                orig_start_break
                                if local_idx == 0
                                else candidate.get("pageBreak", False)
                            )
                            reordered[dest_idx] = {**candidate, "pageBreak": page_break}
                else:
                    # Khối tự do có kích thước khác nhau quanh khối khóa: giữ nguyên vị trí mỗi khối
                    for unit in unlocked_slot_units:
                        for idx in unit:
                            question = questions[idx]
                            candidate = (
                                shuffle_variant_question(question, offset) if shuffle else question
                            )
                            reordered[idx] = {
                                **candidate,
                                "pageBreak": questions[idx].get("pageBreak", False),
                            }
        else:
            rotated_units = units[offset:] + units[:offset]
            if plan["contiguous_span"]:
                cursor = positions[0]
                for unit_pos, src_unit in enumerate(rotated_units):
                    orig_start_break = questions[units[unit_pos][0]].get("pageBreak", False)
                    for local_idx, src_idx in enumerate(src_unit):
                        question = questions[src_idx]
                        candidate = (
                            shuffle_variant_question(question, offset) if shuffle else question
                        )
                        page_break = (
                            orig_start_break
                            if local_idx == 0
                            else candidate.get("pageBreak", False)
                        )
                        reordered[cursor] = {**candidate, "pageBreak": page_break}
                        cursor += 1
            else:
                for dest_unit, src_unit in zip(units, rotated_units, strict=True):
                    orig_start_break = questions[dest_unit[0]].get("pageBreak", False)
                    for local_idx, (dest_idx, src_idx) in enumerate(
                        zip(dest_unit, src_unit, strict=True)
                    ):
                        question = questions[src_idx]
                        candidate = (
                            shuffle_variant_question(question, offset) if shuffle else question
                        )
                        page_break = (
                            orig_start_break
                            if local_idx == 0
                            else candidate.get("pageBreak", False)
                        )
                        reordered[dest_idx] = {**candidate, "pageBreak": page_break}

    block_map: dict[tuple[Any, Any], list[int]] = {}
    for idx, q in enumerate(reordered):
        key = _block_identity(q)
        if key is not None:
            block_map.setdefault(key, []).append(idx)

    for _key, indices in block_map.items():
        if not indices:
            continue
        start_num = indices[0] + 1
        end_num = indices[-1] + 1
        for q_idx in indices:
            q_item = reordered[q_idx]
            updates = {}
            for header_field in (
                "passageTitle",
                "passageText",
                "passageLead",
                "lead",
                "groupLead",
                "groupTitle",
            ):
                val = q_item.get(header_field)
                if isinstance(val, str) and val.strip():
                    new_val = _update_range_in_text(val, start_num, end_num)
                    if new_val != val:
                        updates[header_field] = new_val
            rich_doc = q_item.get("passageRichDoc")
            if isinstance(rich_doc, dict):
                new_doc = _update_range_in_rich_doc(rich_doc, start_num, end_num)
                if new_doc != rich_doc:
                    updates["passageRichDoc"] = new_doc
            if updates:
                reordered[q_idx] = {**q_item, **updates}

    code = str(101 + offset)
    res_exam = _apply_variant_metadata(exam, code, questions=reordered)
    raw_passages = exam.get("passages")
    passage_fields = (
        "title",
        "text",
        "lead",
        "description",
        "passageTitle",
        "passageText",
        "passageLead",
        "groupTitle",
        "groupLead",
    )

    def _passage_range(pid_candidates: list[str]) -> tuple[int, int] | None:
        matched_indices = [
            idx
            for idx, q in enumerate(reordered)
            if q.get("passageId") is not None and str(q.get("passageId")).strip() in pid_candidates
        ]
        if not matched_indices:
            return None
        return matched_indices[0] + 1, matched_indices[-1] + 1

    if isinstance(raw_passages, list):
        updated_passages = []
        for p in raw_passages:
            if not isinstance(p, dict):
                updated_passages.append(p)
                continue
            p_copy = dict(p)
            pid = p_copy.get("id") if p_copy.get("id") is not None else p_copy.get("passageId")
            if pid is not None and str(pid).strip():
                span = _passage_range([str(pid).strip()])
                if span is not None:
                    p_start, p_end = span
                    for k in passage_fields:
                        if isinstance(p_copy.get(k), str):
                            p_copy[k] = _update_range_in_text(p_copy[k], p_start, p_end)
                    for rk in ("richDoc", "passageRichDoc"):
                        if isinstance(p_copy.get(rk), dict):
                            p_copy[rk] = _update_range_in_rich_doc(p_copy[rk], p_start, p_end)
            updated_passages.append(p_copy)
        res_exam["passages"] = updated_passages
    elif isinstance(raw_passages, dict):
        updated_passages_dict: dict[Any, Any] = {}
        for key, p in raw_passages.items():
            key_str = str(key).strip()
            if isinstance(p, dict):
                p_copy = dict(p)
                pid_val = (
                    p_copy.get("id") if p_copy.get("id") is not None else p_copy.get("passageId")
                )
                candidates = [
                    c for c in (key_str, str(pid_val).strip() if pid_val is not None else "") if c
                ]
                span = _passage_range(candidates) if candidates else None
                if span is not None:
                    p_start, p_end = span
                    for k in passage_fields:
                        if isinstance(p_copy.get(k), str):
                            p_copy[k] = _update_range_in_text(p_copy[k], p_start, p_end)
                    for rk in ("richDoc", "passageRichDoc"):
                        if isinstance(p_copy.get(rk), dict):
                            p_copy[rk] = _update_range_in_rich_doc(p_copy[rk], p_start, p_end)
                updated_passages_dict[key] = p_copy
            elif isinstance(p, str):
                span = _passage_range([key_str]) if key_str else None
                if span is not None:
                    updated_passages_dict[key] = _update_range_in_text(p, span[0], span[1])
                else:
                    updated_passages_dict[key] = p
            else:
                updated_passages_dict[key] = p
        res_exam["passages"] = updated_passages_dict
    return res_exam


def preview_exam_variant(payload):
    exam = payload.get("exam")
    if not isinstance(exam, dict) or not isinstance(exam.get("questions"), list):
        raise AIError("invalid_exam", "Đề cần danh sách câu để xem trước.")
    variant_cfg = payload.get("variant")
    variant = exam_variant(exam, variant_cfg)
    max_variants = 1
    if (
        isinstance(variant_cfg, dict)
        and isinstance(variant_cfg.get("sections"), list)
        and variant_cfg["sections"]
    ):
        max_variants = min(
            6,
            max(
                variant_section_unit_counts(
                    exam["questions"], variant_cfg["sections"], matrix=exam.get("matrix")
                )
            ),
        )
    elif isinstance(variant_cfg, dict) and isinstance(variant_cfg.get("questionIds"), list):
        max_variants = min(
            6,
            len(
                _plan_variant_units(
                    exam["questions"], variant_cfg["questionIds"], matrix=exam.get("matrix")
                )["units"]
            ),
        )

    variant_passages_catalog = build_passages_catalog(variant)
    seen_catalog_passages: set[str] = set()
    original_by_id = {
        q["id"]: (i + 1, q) for i, q in enumerate(exam["questions"]) if isinstance(q.get("id"), str)
    }
    questions_out = []
    question_passages = []
    question_mappings = []
    for i, q in enumerate(variant["questions"]):
        qid = q.get("id")
        if isinstance(qid, str) and qid in original_by_id:
            orig_num, orig_q = original_by_id[qid]
        else:
            orig_num, orig_q = i + 1, exam["questions"][i]
        mapping = describe_variant_option_mapping(orig_q, q)
        questions_out.append(
            {
                "originalNumber": orig_num,
                "stem": q.get("stem", ""),
                "options": q.get("options", []),
            }
        )
        passage_meta = {
            field: q[field]
            for field in ("passageTitle", "passageText", "passageId", "groupId")
            if field in q
        }
        raw_pid = q.get("passageId")
        pid_str = str(raw_pid).strip() if raw_pid is not None and str(raw_pid).strip() else None
        if pid_str and pid_str in variant_passages_catalog and pid_str not in seen_catalog_passages:
            seen_catalog_passages.add(pid_str)
            p_cat = variant_passages_catalog[pid_str]
            if not passage_meta.get("passageTitle"):
                cat_title = p_cat.get("title") or p_cat.get("passageTitle")
                if isinstance(cat_title, str) and cat_title.strip():
                    passage_meta["passageTitle"] = cat_title
            if not passage_meta.get("passageText"):
                cat_text = p_cat.get("text") or p_cat.get("passageText") or p_cat.get("description")
                if isinstance(cat_text, str) and cat_text.strip():
                    passage_meta["passageText"] = cat_text
        question_passages.append(passage_meta)
        question_mappings.append(
            {
                "questionNumber": i + 1,
                "questionId": qid,
                "originalNumber": orig_num,
                "locked": bool(q.get("lockPosition") is True),
                "passageId": q.get("passageId"),
                "groupId": q.get("groupId"),
                "optionsShuffled": mapping["optionsShuffled"],
                "optionMapping": mapping["optionMapping"],
                "originalAnswer": mapping["originalAnswer"],
                "variantAnswer": mapping["variantAnswer"],
            }
        )
    draft_warnings = _collect_uc8_uc9_draft_warnings(exam)
    result = {
        "title": variant["title"],
        "maxVariants": max_variants,
        "questions": questions_out,
        "questionPassages": question_passages,
        "questionMappings": question_mappings,
        "passageGroups": _summarize_passage_groups(exam["questions"], variant["questions"]),
    }
    if draft_warnings:
        result["preflightWarnings"] = draft_warnings
    return result


def _ascii_slug(value: Any, *, max_len: int = 24) -> str:
    nfd = unicodedata.normalize("NFD", str(value or ""))
    no_marks = "".join(ch for ch in nfd if unicodedata.category(ch) != "Mn")
    ascii_text = no_marks.replace("đ", "d").replace("Đ", "D")
    cleaned = re.sub(r"[^A-Za-z0-9]+", "_", ascii_text).strip("_")
    return cleaned[:max_len].strip("_")


def build_export_filename(
    exam: dict[str, Any] | None,
    *,
    teacher: bool = False,
    class_label: str = "",
    ext: str = "html",
    suffix_tag: str = "",
) -> str:
    """Tạo tên tệp xuất an toàn, có nghĩa, luôn bắt đầu bằng `De_thi_`."""
    hex8 = uuid4().hex[:8]
    if not isinstance(exam, dict):
        tag = _ascii_slug(suffix_tag, max_len=24) or "Sao_luu"
        return f"De_thi_{tag}_{hex8}.{ext}"
    subj = _ascii_slug(exam.get("subject"), max_len=24)
    grade = _ascii_slug(exam.get("grade"), max_len=12)
    subj_grade = "_".join(part for part in (subj, grade) if part) or "Chung"
    class_slug = _ascii_slug(class_label, max_len=20)
    rev = exam.get("revision")
    rev_part = f"v{rev}" if type(rev) is int and rev >= 1 else ""
    aud_part = suffix_tag or ("GV" if teacher else "HS")
    parts = ["De_thi", subj_grade]
    if class_slug:
        parts.append(class_slug)
    if rev_part:
        parts.append(rev_part)
    parts.append(aud_part)
    stem = "_".join(parts)[:118].strip("_")
    return f"{stem}_{hex8}.{ext}"


def export_variant_pack(payload, directory, origin):
    exam = payload.get("exam")
    ids = payload.get("questionIds")
    format_ = payload.get("format", "docx")
    if not isinstance(exam, dict) or not isinstance(exam.get("questions"), list):
        raise AIError("invalid_exam", "Đề cần danh sách câu để xuất.")
    if format_ not in ("docx", "pdf", "html"):
        raise AIError("unsupported_export", "Chọn Word, PDF hoặc HTML để xuất bộ mã.")
    shuffle_options = payload.get("shuffleOptions", False)
    settings = {"questionIds": ids, "shuffleOptions": shuffle_options}
    sections = payload.get("sections")
    if isinstance(sections, list) and sections:
        settings["sections"] = sections
        shuffle_options = any(
            isinstance(section, dict) and section.get("shuffleOptions") for section in sections
        )
    first = exam_variant(exam, {**settings, "offset": 0})
    if isinstance(sections, list) and sections:
        variant_count = min(
            6,
            max(
                variant_section_unit_counts(exam["questions"], sections, matrix=exam.get("matrix"))
            ),
        )
    else:
        variant_count = min(
            6, len(_plan_variant_units(exam["questions"], ids, matrix=exam.get("matrix"))["units"])
        )
    variants = [
        first,
        *[exam_variant(exam, {**settings, "offset": offset}) for offset in range(1, variant_count)],
    ]
    headings = "".join(f"<th scope='col'>Mã {101 + i}</th>" for i in range(len(variants)))
    original_by_id = {
        question["id"]: (i + 1, question)
        for i, question in enumerate(exam["questions"])
        if isinstance(question.get("id"), str)
    }
    block_titles = {}
    for q in exam["questions"]:
        key = _block_identity(q)
        title = q.get("passageTitle")
        if key is not None and key not in block_titles and isinstance(title, str) and title.strip():
            block_titles[key] = title.strip()
    has_passages = any(_block_identity(q) is not None for q in exam["questions"])
    rows = []
    answer_formulas: list[str] = []
    for i in range(len(exam["questions"])):
        answers = []
        for variant in variants:
            question = variant["questions"][i]
            qid = question.get("id")
            if isinstance(qid, str) and qid in original_by_id:
                source, orig_q = original_by_id[qid]
            else:
                source, orig_q = i + 1, exam["questions"][i]
            answer = (
                "Xem hướng dẫn chấm"
                if _norm_qtype(question.get("type")) == "essay"
                else saved_answer_label(question)
            )
            for is_math, _disp, m_val in math_tokens(str(answer)):
                if is_math:
                    answer_formulas.append(m_val)
            cell = f"{inline_html(answer)} <small>(gốc: {source})</small>"
            if shuffle_options:
                mapping = describe_variant_option_mapping(orig_q, question)
                if mapping["optionsShuffled"]:
                    pairs = ", ".join(
                        f"{old}→{new}" for old, new in mapping["optionMapping"].items()
                    )
                    if mapping["originalAnswer"] and mapping["variantAnswer"]:
                        map_text = (
                            f"PA gốc {mapping['originalAnswer']} → "
                            f"{mapping['variantAnswer']} ({pairs})"
                        )
                    else:
                        map_text = f"PA gốc {pairs}"
                    cell += f'<br><small class="option-mapping">{html.escape(map_text)}</small>'
            block_key = _block_identity(question)
            if block_key is not None:
                block_label = _block_display_label(block_key, block_titles.get(block_key))
                cell += f'<br><small class="passage-tag">{html.escape(block_label)}</small>'
            answers.append(f"<td>{cell}</td>")
        rows.append(f"<tr><th scope='row'>{i + 1}</th>{''.join(answers)}</tr>")

    passage_summary_html = ""
    if has_passages:
        summaries_per_variant = [
            _summarize_passage_groups(exam["questions"], variant["questions"])
            for variant in variants
        ]
        summary_items = []
        for group_idx, base_group in enumerate(summaries_per_variant[0]):
            parts = []
            all_contiguous = True
            for v_idx, groups in enumerate(summaries_per_variant):
                item = groups[group_idx]
                nums = item["questionNumbers"]
                span_label = (
                    f"Câu {nums[0]}–{nums[-1]}"
                    if len(nums) > 1
                    else (f"Câu {nums[0]}" if nums else "—")
                )
                status = "liên tục" if item["contiguous"] else "bị tách"
                if not item["contiguous"]:
                    all_contiguous = False
                parts.append(f"Mã {101 + v_idx}: {span_label} ({status})")
            verdict = (
                "Giữ nguyên liên tục qua tất cả các mã đề."
                if all_contiguous
                else "Cần kiểm tra thứ tự khối ngữ liệu."
            )
            summary_items.append(
                f"<li><strong>{html.escape(base_group['label'])}</strong>: "
                f"{html.escape(' · '.join(parts))} — {html.escape(verdict)}</li>"
            )
        passage_summary_html = (
            '<section class="passage-summary">'
            "<h2>Tóm tắt bảo toàn khối ngữ liệu</h2>"
            f"<ul>{''.join(summary_items)}</ul>"
            "</section>"
        )

    raw_warnings = (
        payload.get("draftWarnings")
        if "draftWarnings" in payload
        else payload.get("draft_warnings")
    )
    if raw_warnings is not None:
        pack_warnings = normalize_draft_warnings(raw_warnings)
    else:
        pack_warnings = _collect_uc8_uc9_draft_warnings(exam)
    draft_banner_html = ""
    if pack_warnings:
        warn_items = "".join(
            f"<li>{html.escape(str(w.get('message') or ''))}</li>" for w in pack_warnings
        )
        draft_banner_html = (
            '<div class="draft-banner" role="alert" '
            'style="border:1px solid #b45309;background:#fffbeb;padding:10px 12px;margin:10px 0">'
            "<strong>BẢN NHÁP — CẦN RÀ SOÁT TRƯỚC KHI PHÁT</strong>"
            f"<ul>{warn_items}</ul></div>"
        )

    title = html.escape(_base_exam_title(exam))
    answer_key = (
        '<!doctype html><html lang="vi"><meta charset="utf-8">'
        '<meta name="math-renderer" content="katex-mathml">'
        "<title>Đối chiếu đáp án · Bản giáo viên</title>"
        "<style>@page{size:A4;margin:18mm}body{font:16px system-ui}"
        "table{border-collapse:collapse}th,td{border:1px solid;padding:8px}"
        ".option-mapping,.passage-tag{color:#444;display:inline-block}</style>"
        f"<h1>Đối chiếu đáp án · Bản giáo viên</h1><p>{title}</p>{draft_banner_html}"
        "<p>Số trong ngoặc chỉ câu tương ứng trên đề gốc; dùng số này để tra hướng dẫn chấm.</p>"
        f'<table><thead><tr><th scope="col">Câu</th>{headings}</tr></thead>'
        f"<tbody>{''.join(rows)}</tbody></table>{passage_summary_html}</html>"
    )
    directory.mkdir(parents=True, exist_ok=True)
    class_label = str(payload.get("classLabel") or payload.get("class_label") or "")
    name = build_export_filename(
        exam,
        teacher=True,
        class_label=class_label,
        ext="zip",
        suffix_tag="BoMa",
    )
    target = directory / name
    student_variants = [_sanitize_exam_for_student(variant) for variant in variants]
    shared_rendered = None
    variant_figures_list: list[list[Any]] = []
    fig_by_key: dict[str, Any] = {}
    if format_ != "docx":
        all_formulas: list[str] = list(answer_formulas)
        unique_figures: list[Any] = []
        unique_fig_keys: list[str] = []
        seen_fig_keys: set[str] = set()
        for variant in student_variants:
            v_formulas, v_figures = _collect_exam_render_inputs(variant, False, format_)
            all_formulas.extend(v_formulas)
            variant_figures_list.append(v_figures)
            for spec in v_figures:
                key = _figure_cache_key(spec)
                if key not in seen_fig_keys:
                    seen_fig_keys.add(key)
                    unique_fig_keys.append(key)
                    unique_figures.append(spec)
        shared_rendered = render_assets(
            list(dict.fromkeys(all_formulas)), unique_figures, chrome_path()
        )
        fig_by_key = dict(zip(unique_fig_keys, shared_rendered.get("figures") or [], strict=True))
    key_rendered_math = (
        shared_rendered["math"]
        if shared_rendered is not None
        else (
            render_assets(list(dict.fromkeys(answer_formulas)), [], chrome_path())["math"]
            if answer_formulas and chrome_path()
            else {}
        )
    )
    if key_rendered_math:
        answer_key = _embed_rendered_math(answer_key, key_rendered_math, strict=False)
    with tempfile.TemporaryDirectory(
        prefix="ma-de-", dir=directory, ignore_cleanup_errors=True
    ) as temp:
        staging = Path(temp)
        bundle = staging / name
        with zipfile.ZipFile(bundle, "w", compression=zipfile.ZIP_DEFLATED) as archive:
            for i, variant in enumerate(student_variants):
                variant_code = str(101 + i)
                variant_rendered = (
                    {
                        "math": shared_rendered["math"],
                        "figures": [
                            fig_by_key[_figure_cache_key(spec)] for spec in variant_figures_list[i]
                        ],
                    }
                    if shared_rendered is not None
                    else None
                )
                variant_hc = {
                    **(
                        payload["headerConfig"]
                        if isinstance(payload.get("headerConfig"), dict)
                        else {}
                    ),
                    "variantCode": variant_code,
                    "examCode": variant_code,
                }
                try:
                    result = export_file(
                        {
                            "type": "exam",
                            "exam": variant,
                            "format": format_,
                            "headerConfig": variant_hc,
                            **(
                                {"officialHeader": payload["officialHeader"]}
                                if "officialHeader" in payload
                                else {}
                            ),
                            **({"classLabel": class_label} if class_label else {}),
                        },
                        staging,
                        origin,
                        _rendered_assets=variant_rendered,
                    )
                except AIError as err:
                    diag = err.__dict__.get("diagnostic")
                    if isinstance(diag, dict):
                        err.__dict__["diagnostic"] = {
                            **diag,
                            "variantCode": variant_code,
                            "packFormat": format_,
                        }
                    else:
                        err.__dict__["diagnostic"] = {
                            "stage": "variant_pack",
                            "variantCode": variant_code,
                            "packFormat": format_,
                            "cause": str(err)[:350],
                        }
                    raise
                archive.write(staging / result["filename"], f"HOC_SINH/Ma_{variant_code}.{format_}")
            archive.writestr("GIAO_VIEN/Doi_chieu_dap_an.html", answer_key)
        bundle.replace(target)
    return {"filename": name, "bytes": target.stat().st_size, "url": "/api/exports/" + name}


_DRAFT_PREFLIGHT_CODES = frozenset(
    {
        "linked_data_explanation_stale",
        "linked_data_mismatch",
        "stale_quote_evidence",
    }
)


def _collect_uc8_uc9_draft_warnings(exam: dict[str, Any]) -> list[dict[str, Any]]:
    try:
        report = audit_export_preflight(exam)
    except AIError:
        return []
    return [
        dict(item)
        for item in (*report.get("blockingIssues", []), *report.get("warnings", []))
        if isinstance(item, dict) and item.get("code") in _DRAFT_PREFLIGHT_CODES
    ]


def _figure_cache_key(spec: Any) -> str:
    return json.dumps(spec, sort_keys=True, ensure_ascii=False)


def _collect_exam_render_inputs(
    exam: dict[str, Any], is_teacher: bool, format_: str
) -> tuple[list[str], list[Any]]:
    formulas, figures = export_inputs(exam, is_teacher)
    if format_ == "html":
        for question in exam["questions"]:
            for table in question.get("tables", []):
                headers = table.get("headers")
                labels = [table.get("caption") or table.get("title") or ""]
                if isinstance(headers, list):
                    labels.extend(headers)
                for label in labels:
                    formulas.extend(value for is_math, value in math_parts(str(label)) if is_math)
    return formulas, figures


def export_file(payload, directory, origin, *, _rendered_assets=None):
    kind = payload.get("type")
    format_ = payload.get("format", "html")
    is_teacher = payload.get("teacher") is True
    is_draft = False
    draft_warnings: list[dict[str, Any]] | None = None
    export_hc: dict[str, Any] = {}
    if kind == "variant-pack":
        return export_variant_pack(payload, directory, origin)
    if kind == "exam":
        if format_ not in {"html", "pdf", "docx"}:
            raise AIError("unsupported_export", "Chọn Word, PDF hoặc HTML để xuất đề.")
        exam = payload.get("exam")
        if not isinstance(exam, dict) or not isinstance(exam.get("questions"), list):
            raise AIError("invalid_exam", "Đề cần danh sách câu để xuất.")
        if "variant" in payload:
            exam = exam_variant(exam, payload["variant"])
        if not is_teacher:
            exam = _sanitize_exam_for_student(exam)
        raw_is_draft = payload.get("isDraft") if "isDraft" in payload else payload.get("is_draft")
        is_draft = (
            bool(raw_is_draft)
            if raw_is_draft is not None
            else bool(exam.get("isDraft") is True or exam.get("saved") is False)
        )
        raw_warnings = (
            payload.get("draftWarnings")
            if "draftWarnings" in payload
            else payload.get("draft_warnings")
        )
        if raw_warnings is None and isinstance(exam.get("draftWarnings"), list):
            raw_warnings = exam.get("draftWarnings")
        if raw_warnings is not None:
            draft_warnings = normalize_draft_warnings(raw_warnings)
        elif is_teacher:
            draft_warnings = _collect_uc8_uc9_draft_warnings(exam)
        raw_hc = (
            payload.get("headerConfig")
            if isinstance(payload.get("headerConfig"), dict)
            else payload.get("header_config")
        )
        export_hc: dict[str, Any] = dict(raw_hc) if isinstance(raw_hc, dict) else {}
        if "variant" in payload:
            export_hc["variantCode"] = exam["variantCode"]
            export_hc["examCode"] = exam["variantCode"]
        if "officialHeader" in payload and payload["officialHeader"] is not None:
            export_hc["officialHeader"] = bool(payload["officialHeader"])
        rendered = {"figures": [], "math": {}}
        if format_ != "docx":
            if _rendered_assets is not None:
                rendered = _rendered_assets
            else:
                formulas, figures = _collect_exam_render_inputs(exam, is_teacher, format_)
                rendered = render_assets(formulas, figures, chrome_path())
        content = (
            exam_html(
                exam,
                is_teacher,
                Path(__file__).resolve().parents[3].as_uri() if format_ == "pdf" else origin,
                rendered["figures"],
                rendered_math=rendered["math"] if format_ == "html" else None,
                is_draft=is_draft,
                draft_warnings=draft_warnings,
                audio_urls=payload.get("audioUrls")
                if isinstance(payload.get("audioUrls"), dict)
                else None,
                header_config=export_hc or None,
            )
            if format_ != "docx"
            else ""
        )
    elif kind in {"backup", "json"}:
        format_, content = (
            "json",
            json.dumps(
                payload.get("backup", payload.get("state", payload.get("data"))),
                ensure_ascii=False,
                indent=2,
            ),
        )
    else:
        raise AIError("unsupported_export", "Chọn xuất đề hoặc sao lưu JSON.")
    directory.mkdir(parents=True, exist_ok=True)
    class_label = str(payload.get("classLabel") or payload.get("class_label") or "")
    name = build_export_filename(
        exam if kind == "exam" else None,
        teacher=payload.get("teacher") is True,
        class_label=class_label,
        ext=format_,
        suffix_tag="Sao_luu" if kind in {"backup", "json"} else "",
    )
    target = directory / name
    if format_ == "html" or format_ == "json":
        target.write_text(content, encoding="utf-8")
    elif format_ == "pdf":
        chrome = chrome_path()
        if not chrome:
            raise AIError(
                "pdf_unavailable",
                "Cần Chrome/Edge để xuất PDF. Có thể mở bản HTML và chọn In.",
                http_status=503,
            )

        def _pdf_stderr_snippet(exc: BaseException | None) -> str:
            raw = getattr(exc, "stderr", None)
            if isinstance(raw, bytes):
                return raw.decode("utf-8", errors="replace").strip()[:400]
            if isinstance(raw, str):
                return raw.strip()[:400]
            return ""

        def _build_pdf_error(
            message: str,
            *,
            kind: str,
            exc: BaseException | None = None,
            attempts: int = 1,
        ) -> AIError:
            diag: dict[str, Any] = {
                "stage": "pdf_print",
                "kind": kind,
                "browser": Path(chrome).name,
                "attempts": attempts,
            }
            if exc is not None:
                diag["errorType"] = type(exc).__name__
                rc = getattr(exc, "returncode", None)
                if isinstance(rc, int):
                    diag["returncode"] = rc
                stderr = _pdf_stderr_snippet(exc)
                if stderr:
                    diag["stderr"] = stderr
                elif str(exc).strip():
                    diag["cause"] = str(exc).strip()[:350]
            err = AIError("export_failed", message, http_status=502)
            err.__dict__["diagnostic"] = diag
            return err

        pdf_origin = Path(__file__).resolve().parents[3].as_uri()
        paper_cfg_pdf = resolve_exam_paper_config(exam, export_hc or None)

        def _render_pdf_from_html(html_str: str) -> None:
            last_exc_inner: BaseException | None = None
            pdf_ok_inner = False
            attempts_inner = 0
            for attempt_idx in range(2):
                attempts_inner = attempt_idx + 1
                use_no_sandbox = attempt_idx == 1 and os.name != "nt"
                with tempfile.TemporaryDirectory(
                    prefix="exam-pdf-", ignore_cleanup_errors=True
                ) as temp:
                    source = Path(temp) / "source.html"
                    source.write_text(html_str, encoding="utf-8")
                    tail_args = [
                        "--disable-gpu",
                        "--allow-file-access-from-files",
                        "--host-resolver-rules=MAP * ~NOTFOUND",
                        "--no-proxy-server",
                        "--no-first-run",
                        "--no-default-browser-check",
                        "--no-pdf-header-footer",
                        "--user-data-dir=" + str(Path(temp) / "profile"),
                        "--print-to-pdf=" + str(target.resolve()),
                        "--virtual-time-budget=5000",
                        source.resolve().as_uri(),
                    ]
                    args = (
                        [
                            *headless_browser_args(chrome),
                            "--no-sandbox",
                            "--disable-dev-shm-usage",
                            *tail_args,
                        ]
                        if use_no_sandbox
                        else [*headless_browser_args(chrome), *tail_args]
                    )
                    try:
                        with chrome_render_slot():
                            subprocess.run(
                                args,
                                check=True,
                                timeout=90,
                                capture_output=True,
                                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                            )
                    except (OSError, subprocess.SubprocessError) as exc:
                        last_exc_inner = exc
                        target.unlink(missing_ok=True)
                        if attempt_idx == 0:
                            continue
                        raise _build_pdf_error(
                            "Chưa tạo được PDF. Hãy thử lại hoặc xuất HTML.",
                            kind="browser_pdf_error",
                            exc=exc,
                            attempts=attempts_inner,
                        ) from exc
                if target.is_file() and target.read_bytes().startswith(b"%PDF-"):
                    pdf_ok_inner = True
                    break
                last_exc_inner = RuntimeError("invalid_or_missing_pdf_output")
                target.unlink(missing_ok=True)
                if attempt_idx == 0:
                    continue
            if not pdf_ok_inner:
                raise _build_pdf_error(
                    "Chưa tạo được PDF. Bản đề được giữ nguyên.",
                    kind="invalid_pdf_output",
                    exc=last_exc_inner,
                    attempts=attempts_inner,
                ) from last_exc_inner

        _render_pdf_from_html(content)
        if paper_cfg_pdf["show_page_count"] and (
            not is_teacher or paper_cfg_pdf["preset"] != "classic"
        ):
            try:
                actual_pages = len(PdfReader(str(target)).pages)
            except (OSError, PyPdfError):
                actual_pages = 0
            if actual_pages >= 1:
                updated_html = exam_html(
                    exam,
                    is_teacher,
                    pdf_origin,
                    rendered["figures"],
                    rendered_math=None,
                    is_draft=is_draft,
                    draft_warnings=draft_warnings,
                    audio_urls=payload.get("audioUrls")
                    if isinstance(payload.get("audioUrls"), dict)
                    else None,
                    header_config=export_hc or None,
                    total_pages=actual_pages,
                )
                _render_pdf_from_html(updated_html)
    elif format_ == "docx":
        target.write_bytes(
            export_docx(
                exam,
                is_teacher,
                chrome_path(),
                is_draft=is_draft,
                draft_warnings=draft_warnings,
                header_config=export_hc or None,
                **({"rendered_assets": _rendered_assets} if _rendered_assets is not None else {}),
            )
        )
    else:
        raise AIError("unsupported_export", "Định dạng xuất chưa được hỗ trợ.")
    return {"filename": name, "bytes": target.stat().st_size, "url": "/api/exports/" + name}
