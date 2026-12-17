"""Chỉ đưa nội dung được chọn vào bản chia sẻ; không sao chép toàn workspace."""

import base64
import json
import math
import re
import unicodedata
from typing import Any

from mach_backend.ai_contract import AIError, normalize_question_type
from mach_backend.ai_questions import saved_answer
from mach_backend.exam_analytics import exam_choice_groups
from mach_backend.word_export import (
    _strip_empty_text_nodes,
    build_passages_catalog,
    field_document,
    image_bytes,
    uses_table,
)


def fields(value, names):
    result = {}
    for name in names.split():
        if name in value:
            item = value[name]
            if item is not None and type(item) not in {str, int, float, bool}:
                raise AIError("invalid_document", "Trường nội dung chưa hợp lệ: " + name)
            if isinstance(item, float) and not math.isfinite(item):
                raise AIError("invalid_document", "Số trong nội dung phải hữu hạn.")
            result[name] = item
    return result


def rich_copy(node, *, depth=0, budget=None):
    if node is None:
        return None
    budget = budget if budget is not None else [50000]
    budget[0] -= 1
    if not isinstance(node, dict) or depth > 64 or budget[0] < 0:
        raise AIError("export_limit", "Rich document không hợp lệ hoặc lồng quá sâu.")
    result = fields(node, "type text")
    attrs = node.get("attrs")
    if result.get("type") == "image":
        img_attrs: dict[str, Any] = {}
        raw_src = (attrs.get("src") or attrs.get("data")) if isinstance(attrs, dict) else None
        binary, _, _ = image_bytes(raw_src)
        img_attrs["src"] = "data:image/png;base64," + base64.b64encode(binary).decode()
        if isinstance(attrs, dict):
            img_attrs.update(fields(attrs, "alt caption align"))
            if "width" in attrs and attrs["width"] is not None:
                width = attrs["width"]
                if isinstance(width, (int, float)) and not isinstance(width, bool):
                    if not math.isfinite(float(width)) or float(width) <= 0:
                        raise AIError("invalid_document", "Chiều rộng ảnh chưa hợp lệ.")
                    img_attrs["width"] = width
                elif isinstance(width, str) and re.fullmatch(
                    r"\d{1,4}(?:\.\d+)?(?:px|%)?", width.strip()
                ):
                    img_attrs["width"] = width.strip()
                else:
                    raise AIError("invalid_document", "Chiều rộng ảnh chưa hợp lệ.")
        result["attrs"] = img_attrs
    elif attrs:
        result["attrs"] = fields(
            attrs,
            "textAlign level start colspan rowspan latex display indentLeft indentRight firstLine "
            "lineHeight spaceBefore spaceAfter keepNext keepLines widowControl breakBefore",
        )
        if "colwidth" in attrs and attrs["colwidth"] is not None:
            widths = attrs["colwidth"]
            if (
                not isinstance(widths, list)
                or len(widths) > 20
                or any(type(n) is not int or not 0 <= n <= 10000 for n in widths)
            ):
                raise AIError("invalid_table", "Độ rộng cột chưa hợp lệ.")
            result["attrs"]["colwidth"] = widths[:]
    if "content" in node and node["content"] is not None:
        raw_content = node["content"]
        if not isinstance(raw_content, list):
            raise AIError("invalid_document", "Nội dung soạn thảo chưa hợp lệ.")
        result["content"] = [
            rich_copy(child, depth=depth + 1, budget=budget)
            for child in raw_content
            if child is not None
            and not (
                isinstance(child, dict) and child.get("type") == "text" and child.get("text") == ""
            )
        ]
    if "marks" in node and node["marks"] is not None:
        raw_marks = node["marks"]
        if not isinstance(raw_marks, list):
            raise AIError("invalid_document", "Định dạng văn bản chưa hợp lệ.")
        result["marks"] = []
        for mark in raw_marks:
            if not isinstance(mark, dict) or not isinstance(mark.get("type"), str):
                raise AIError("invalid_document", "Định dạng văn bản chưa hợp lệ.")
            kind = mark["type"]
            if kind not in {
                "bold",
                "italic",
                "underline",
                "strike",
                "code",
                "textStyle",
                "highlight",
                "link",
            }:
                raise AIError(
                    "unsupported_document", "Kiểu định dạng chưa chia sẻ được: " + str(kind)
                )
            names = {
                "textStyle": "color fontFamily fontSize",
                "highlight": "color",
                "link": "href",
            }.get(kind, "")
            attrs = fields(mark.get("attrs") or {}, names)
            if "color" in attrs and (
                not isinstance(attrs["color"], str)
                or not re.fullmatch(r"#[0-9a-fA-F]{6}", attrs["color"])
            ):
                raise AIError("invalid_document", "Màu chữ hoặc nền chưa hợp lệ để chia sẻ.")
            if "fontSize" in attrs and (
                not isinstance(attrs["fontSize"], str)
                or not re.fullmatch(r"\d{1,2}(?:\.\d)?(?:px|pt)", attrs["fontSize"])
            ):
                raise AIError("invalid_document", "Cỡ chữ chưa hợp lệ để chia sẻ.")
            if kind == "link" and (
                not isinstance(attrs.get("href"), str)
                or not re.match(r"^https?://\S+$", attrs["href"], re.I)
            ):
                raise AIError(
                    "invalid_document", "Liên kết trong nội dung cần bắt đầu bằng http/https."
                )
            result["marks"].append({"type": kind, **({"attrs": attrs} if attrs else {})})
    return result


def figure_copy(spec):
    if isinstance(spec, dict) and spec.get("kind") == "graph2d":
        result = fields(
            spec,
            "kind variable xLabel yLabel caption width align xMin xMax yMin yMax grid shadeBetween",
        )
        exprs = spec.get("expressions")
        result["expressions"] = (
            [str(e) for e in exprs[:4] if isinstance(e, str) and e.strip()]
            if isinstance(exprs, list)
            else []
        )
        return result
    if isinstance(spec, dict) and spec.get("kind") == "graph3d":
        return fields(
            spec,
            "kind expression style caption width align "
            "xMin xMax yMin yMax zMin zMax yaw pitch showCritical",
        )
    if isinstance(spec, dict) and spec.get("kind") == "chart":
        result = fields(spec, "kind chartType unit caption width align")
        raw_items = spec.get("items")
        result["items"] = [
            {"label": str(it.get("label") or "").strip(), "value": float(it["value"])}
            for it in (raw_items[:12] if isinstance(raw_items, list) else [])
            if isinstance(it, dict)
            and str(it.get("label") or "").strip()
            and isinstance(it.get("value"), (int, float))
        ]
        return result
    result = fields(spec, "caption width align")
    result["points"] = {
        name: fields(point, "x y") if isinstance(point, dict) else point
        for name, point in spec["points"].items()
    }
    for key, allowed in (("constraints", "name type point"), ("objects", "type dashed")):
        result[key] = []
        for item in spec.get(key, []):
            if isinstance(item, str):
                result[key].append(item)
            else:
                entry = fields(item, allowed)
                for ref in ("points", "line"):
                    if ref in item:
                        if not isinstance(item[ref], list) or any(
                            not isinstance(n, str) for n in item[ref]
                        ):
                            raise AIError("invalid_document", "Tên điểm chưa hợp lệ.")
                        entry[ref] = item[ref][:]
                result[key].append(entry)
    result["conditions"] = list(spec.get("conditions", []))
    result["labels"] = {
        name: position
        for name, position in spec.get("labels", {}).items()
        if re.fullmatch(r"[A-Z][A-Za-z0-9_]{0,8}", name)
        and position in {"above", "below", "left", "right"}
    }
    return result


FILE_ID_RE = re.compile(r"[A-Za-z0-9_-]{1,128}")


def _audio_item_copy(item):
    if not isinstance(item, dict):
        raise AIError("invalid_document", "Thông tin tệp âm thanh chưa hợp lệ.")
    out = fields(item, "fileId filename mimeType sizeBytes maxPlays title")
    fid = out.get("fileId")
    if not isinstance(fid, str) or not FILE_ID_RE.fullmatch(fid):
        raise AIError("invalid_document", "Mã tệp âm thanh chưa hợp lệ.")
    if "maxPlays" in out and out["maxPlays"] is not None:
        raw_plays = out["maxPlays"]
        if isinstance(raw_plays, bool) or not isinstance(raw_plays, (int, float)):
            raise AIError("invalid_document", "Số lượt nghe chưa hợp lệ.")
        out["maxPlays"] = max(1, min(20, int(raw_plays)))
    return out


def audio_copy(value):
    if isinstance(value, list):
        return [_audio_item_copy(item) for item in value]
    return _audio_item_copy(value)


def _copy_independent_check(raw: Any) -> dict[str, Any] | None:
    """Chỉ sao chép các trường hợp lệ của independentCheck cho bản giáo viên."""
    if not isinstance(raw, dict):
        return None
    out: dict[str, Any] = fields(
        raw,
        "provider model modelFamily generatorFamily crossFamily sameFamilyFallback "
        "solution verdict matched uncertain reason",
    )
    ans = raw.get("answer")
    if ans is None or type(ans) in {str, int, float, bool}:
        out["answer"] = ans
    elif isinstance(ans, list) and len(ans) <= 8 and all(type(x) is bool for x in ans):
        out["answer"] = list(ans)
    verdicts = raw.get("optionVerdicts")
    if (
        isinstance(verdicts, list)
        and len(verdicts) <= 8
        and all(isinstance(v, str) for v in verdicts)
    ):
        out["optionVerdicts"] = list(verdicts)
    return out


def _copy_quote(raw_quote: Any) -> dict[str, Any]:
    if not isinstance(raw_quote, dict):
        return {"text": "", "chosen": None, "versions": []}
    quote_text = str(raw_quote.get("text") or "")
    chosen = None
    if quote_text.strip():
        raw_chosen = raw_quote.get("chosen")
        if isinstance(raw_chosen, dict):
            chosen = fields(raw_chosen, "id text author source label title")
        elif isinstance(raw_chosen, (str, bool, int, float)):
            if isinstance(raw_chosen, float) and not math.isfinite(raw_chosen):
                raise AIError("invalid_document", "Trích dẫn được chọn không hợp lệ.")
            chosen = raw_chosen
    return {"text": quote_text, "chosen": chosen, "versions": []}


def snapshot(exam, answers):
    try:
        result = fields(
            exam,
            "id revision title department school teacherTeam examPeriod academicYear "
            "subject grade minutes instructions updated variantCode examCode classLabel "
            "dataTitle dataChartTitle",
        )
        raw_headers = exam.get("dataHeaders")
        if isinstance(raw_headers, (list, tuple)):
            if any(
                not isinstance(h, (str, int, float)) or isinstance(h, bool) for h in raw_headers
            ):
                raise AIError("invalid_document", "Tiêu đề cột số liệu chưa hợp lệ.")
            result["dataHeaders"] = [str(h) for h in raw_headers]
        result.update(
            layout=fields(
                exam.get("layout") or {},
                "font fontSize lineHeight mcqColumns mcqLayout officialHeader "
                "showAdminHeaderOnWeb showPageNumbers solutionMode examPreset "
                "showScoreBox writeOnPaper partGrouping partNumbering "
                "teacherCleanRubric showSignatureBlock",
            ),
            quote=_copy_quote(exam.get("quote")),
            data=[fields(row, "id label value unit") for row in (exam.get("data") or [])]
            if any(uses_table(q) for q in exam["questions"])
            else [],
            questions=[],
            docs=[],
            chat=[],
            history=[],
            undo=[],
            redo=[],
            appliedPrefs=[],
            matrix=[],
            matrixConfirmed=False,
        )
        if exam.get("audio"):
            result["audio"] = audio_copy(exam["audio"])
        passages = build_passages_catalog(exam)
        if passages:
            result["passages"] = []
            for passage_id, p in passages.items():
                entry = fields(
                    p, "title lead text passageTitle passageLead groupLead passageText description"
                )
                entry["id"] = passage_id
                raw_p_doc = p.get("richDoc") or p.get("passageRichDoc")
                if raw_p_doc:
                    entry["richDoc"] = rich_copy(_strip_empty_text_nodes(raw_p_doc))
                if p.get("audio"):
                    entry["audio"] = audio_copy(p["audio"])
                result["passages"].append(entry)
        if len(exam["questions"]) > 300:
            raise AIError("export_limit", "Đề vượt giới hạn 300 câu.")
        resolved_groups = exam_choice_groups(exam["questions"], exam.get("matrix"))
        for original, resolved_grp in zip(exam["questions"], resolved_groups, strict=True):
            q = fields(
                original,
                "id v type stem points pointsQ4 topic level pageBreak choiceGroup sectionId "
                "scoringMode lockPosition passageId groupId passageTitle passageText "
                "passageLead groupTitle groupLead lead",
            )
            q["type"] = normalize_question_type(q.get("type"))
            if resolved_grp and not str(q.get("choiceGroup") or "").strip():
                q["choiceGroup"] = resolved_grp
            if "choiceGroup" in q:
                norm_cg = unicodedata.normalize("NFC", str(q.get("choiceGroup") or "")).strip()
                q["choiceGroup"] = (
                    "" if norm_cg.casefold() in {"phần chung", "phan chung"} else norm_cg
                )
            q.update(
                answer=None,
                answerKnown=False,
                explanation="",
                solutionSteps=[],
                rubric=[],
                check=None,
            )
            for secret_field in (
                "independentCheck",
                "explanationDoc",
                "answerText",
                "truthValues",
                "solution",
                "solutionDoc",
                "solutionStepsDoc",
                "evidence",
                "approval",
                "comments",
                "comment",
                "teacherNote",
                "reviewNotes",
                "graderNote",
                "draftWarnings",
                "isDraft",
                "aiNotes",
                "verification",
            ):
                q.pop(secret_field, None)
            if uses_table(original):
                q["dataLinked"] = True
            if isinstance(original.get("passageRichDoc"), dict):
                q["passageRichDoc"] = rich_copy(_strip_empty_text_nodes(original["passageRichDoc"]))
            if isinstance(original.get("passageAudio"), (dict, list)) and original["passageAudio"]:
                q["passageAudio"] = audio_copy(original["passageAudio"])
            q["options"] = (original.get("options") or [])[:]
            if any(not isinstance(text, str) for text in q["options"]):
                raise AIError("invalid_document", "Phương án cần là văn bản.")
            q["richDoc"] = rich_copy(
                field_document(original.get("stem"), original.get("richDoc"), original.get("runs"))
            )
            if answers and original.get("explanationDoc"):
                q["explanationDoc"] = rich_copy(_strip_empty_text_nodes(original["explanationDoc"]))
            if "optionDocs" in original and original["optionDocs"] is not None:
                if not isinstance(original["optionDocs"], list):
                    raise AIError("invalid_document", "Phương án định dạng chưa hợp lệ.")
                q["optionDocs"] = [
                    rich_copy(_strip_empty_text_nodes(doc))
                    for doc in original["optionDocs"]
                    if doc is not None
                ]
            q["formulas"] = [
                fields(f, "id latex display") for f in (original.get("formulas") or [])
            ]
            q["tables"] = []
            for table in original.get("tables") or []:
                rows = []
                for row in table.get("rows") or []:
                    copied_row = []
                    for cell in row:
                        if isinstance(cell, dict):
                            if cell.get("data") or cell.get("src"):
                                binary, _, _ = image_bytes(cell.get("data") or cell.get("src"))
                                copied_row.append(
                                    {
                                        **fields(cell, "caption alt"),
                                        "data": "data:image/png;base64,"
                                        + base64.b64encode(binary).decode(),
                                    }
                                )
                            elif cell.get("type") == "doc":
                                copied_row.append(rich_copy(_strip_empty_text_nodes(cell)))
                            elif isinstance(cell.get("doc"), dict):
                                copied_row.append(rich_copy(_strip_empty_text_nodes(cell["doc"])))
                            elif type(cell.get("text")) in {str, float, int}:
                                if isinstance(cell["text"], float) and not math.isfinite(
                                    cell["text"]
                                ):
                                    raise AIError("invalid_table", "Số trong bảng phải hữu hạn.")
                                copied_row.append(str(cell["text"]))
                            else:
                                raise AIError("invalid_table", "Ô bảng chưa hợp lệ để chia sẻ.")
                        elif type(cell) in {str, float, int}:
                            if isinstance(cell, float) and not math.isfinite(cell):
                                raise AIError("invalid_table", "Số trong bảng phải hữu hạn.")
                            copied_row.append(str(cell))
                        else:
                            raise AIError("invalid_table", "Ô bảng cần là chữ hoặc số.")
                    rows.append(copied_row)
                entry = {**fields(table, "caption title"), "rows": rows}
                headers = table.get("headers")
                if headers is not None:
                    if not isinstance(headers, list) or any(
                        type(cell) not in {str, float, int} for cell in headers
                    ):
                        raise AIError("invalid_table", "Tiêu đề cột cần là chữ hoặc số.")
                    entry["headers"] = headers[:]
                q["tables"].append(entry)
            q["images"] = []
            for image in original.get("images") or []:
                binary, _, _ = image_bytes(image.get("data"))
                q["images"].append(
                    {
                        **fields(image, "id caption"),
                        "data": "data:image/png;base64," + base64.b64encode(binary).decode(),
                    }
                )
            if original.get("figure"):
                q["figure"] = figure_copy(original["figure"])
            if original.get("audio"):
                q["audio"] = audio_copy(original["audio"])
            if answers:
                if (
                    q["type"] == "short"
                    and original.get("answerKnown") is not True
                    and not (
                        isinstance(original.get("answerText"), str)
                        and original["answerText"].strip()
                    )
                    and type(original.get("answer")) is int
                    and original.get("answer") == 0
                ):
                    answer = None
                else:
                    answer = saved_answer({**original, "type": q["type"]})
                q.update(fields(original, "answerKnown explanation"))
                if isinstance(original.get("solutionSteps"), list):
                    q["solutionSteps"] = [
                        str(step).strip()
                        for step in original["solutionSteps"]
                        if isinstance(step, str) and step.strip()
                    ][:12]
                q["answerKnown"] = answer is not None
                q["answer"] = answer if q["type"] == "mcq" else None
                if q["type"] == "short":
                    q["answerText"] = answer or ""
                elif q["type"] == "truefalse":
                    q["truthValues"] = (
                        list(answer) if isinstance(answer, tuple) else [None, None, None, None]
                    )
                q["rubric"] = [
                    {
                        **fields(step, "id text points pointsQ4"),
                        **(
                            {"richDoc": rich_copy(_strip_empty_text_nodes(step["richDoc"]))}
                            if step.get("richDoc")
                            else {}
                        ),
                    }
                    for step in (original.get("rubric") or [])
                    if isinstance(step, dict)
                ]
                if original.get("approval"):
                    q["approval"] = fields(original["approval"], "version status")
                copied_ind = _copy_independent_check(original.get("independentCheck"))
                if copied_ind is not None:
                    q["independentCheck"] = copied_ind
            else:
                for hidden_key in (
                    "independentCheck",
                    "explanationDoc",
                    "answerText",
                    "truthValues",
                    "solution",
                    "solutionDoc",
                    "solutionStepsDoc",
                    "evidence",
                    "approval",
                    "comments",
                    "comment",
                    "teacherNote",
                    "reviewNotes",
                    "graderNote",
                    "draftWarnings",
                    "isDraft",
                    "aiNotes",
                    "verification",
                ):
                    q.pop(hidden_key, None)
                q["answer"] = None
                q["answerKnown"] = False
                q["explanation"] = ""
                q["solutionSteps"] = []
                q["rubric"] = []
                q["check"] = None
            result["questions"].append(q)
        if not answers:
            for top_secret in (
                "markingGuidance",
                "draftWarnings",
                "isDraft",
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
                "answerKey",
                "studio",
                "studioArtifacts",
                "draftQuiz",
            ):
                result.pop(top_secret, None)
        if len(json.dumps(result, ensure_ascii=False, allow_nan=False)) > 25_000_000:
            raise AIError("export_limit", "Bản chia sẻ vượt 25 MB.")
        return result
    except AIError:
        raise
    except (TypeError, ValueError, KeyError, AttributeError, RecursionError):
        raise AIError("invalid_document", "Nội dung chưa hợp lệ để chia sẻ.") from None
