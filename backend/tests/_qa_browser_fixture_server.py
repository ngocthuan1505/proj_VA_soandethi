"""Máy chủ FastAPI kèm phản hồi AI giả lập tường minh cho 7 kịch bản Chrome Browser QA."""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import uvicorn
from fastapi import Request

ROOT = Path(__file__).resolve().parents[2]
SRC_DIR = ROOT / "backend" / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from mach_backend.ai_contract import AIError  # noqa: E402
from mach_backend.ai_router import (  # noqa: E402
    M03_EXAM_BLUEPRINT,
    M04_GEN_STANDARD,
    M05_GEN_HARD,
    M06_BLIND_SOLVE,
    M07_DISTRACTOR_CHECK,
    M09_SURGICAL_REPAIR,
    M10_SCOPED_PATCH,
)
from mach_backend.local_workspace import create_app  # noqa: E402
from mach_backend.team_workspace import create_team_app  # noqa: E402


@dataclass
class FixtureState:
    ai_enabled: bool = True
    delay_ms: int = 80
    force_bad_block_id_count: int = 0
    bad_distractor_once: bool = False
    calls: list[dict[str, Any]] = field(default_factory=list)
    patch_answers: list[Any] = field(default_factory=list)
    last_slots: list[dict[str, Any]] = field(default_factory=list)


def _triangle_figure_spec() -> dict[str, Any]:
    return {
        "kind": "triangle_altitude_circumcenter",
        "labels": ["A", "B", "C", "H", "O", "D"],
        "points": {
            "A": {"x": 0.36, "y": 0.14},
            "B": {"x": 0.16, "y": 0.8},
            "C": {"x": 0.84, "y": 0.8},
        },
        "caption": "Tam giác nhọn ABC, đường cao AD và tâm ngoại tiếp O",
    }


def _extract_user_message(body: dict[str, Any]) -> str:
    messages = body.get("messages")
    if not isinstance(messages, list):
        return ""
    for msg in reversed(messages):
        if isinstance(msg, dict) and msg.get("role") == "user":
            content = msg.get("content")
            if isinstance(content, str):
                return content
    return ""


def _parse_json_content(text: str) -> dict[str, Any]:
    try:
        parsed = json.loads(text)
        return parsed if isinstance(parsed, dict) else {}
    except ValueError:
        return {}


def _apply_scoped_replacement(
    question: dict[str, Any],
    scope: dict[str, Any],
    req_text: str,
) -> Any:
    field_name = str(scope.get("field") or "")
    content = question.get(field_name)
    first_line = req_text.splitlines()[0] if req_text else ""
    if "RÚT GỌN" in first_line:
        replacement = "RÚT GỌN"
    elif "HAI ĐOẠN" in first_line:
        replacement = "Ý mới.\nMột ý khác."
    elif "đề bài 2" in first_line.lower():
        replacement = "Đọc đoạn văn và nêu nội dung chính."
    elif "Viết lại câu đang chọn" in first_line or "giả lập" in first_line.lower():
        replacement = "Câu được sửa bởi dịch vụ giả lập kiểm thử?"
    elif "x=5" in first_line or "2x+3=13" in req_text or "check đáp án" in first_line.lower():
        replacement = "Đã cập nhật theo bản hiện tại: $x=5$."
    elif first_line.startswith("Sửa bước đang chọn"):
        replacement = "Nêu "
    else:
        replacement = str(scope.get("text") or "Nội dung") + " (đã sửa)"

    if field_name == "rubric" and isinstance(content, list):
        updated = [dict(row) if isinstance(row, dict) else row for row in content]
        idx = int(scope.get("index") or 0)
        if 0 <= idx < len(updated) and isinstance(updated[idx], dict):
            row_text = str(updated[idx].get("text") or "")
            if not scope.get("wholeField") and int(scope.get("end") or 0) > int(
                scope.get("start") or 0
            ):
                s_i, e_i = int(scope["start"]), int(scope["end"])
                updated[idx]["text"] = row_text[:s_i] + replacement + row_text[e_i:]
            elif "x=5" in replacement:
                updated = [
                    {"text": "Biến đổi theo số vừa sửa", "points": 1},
                    {"text": "Kết luận mới", "points": 1},
                ]
            else:
                updated[idx]["text"] = replacement
        return updated

    if isinstance(content, str):
        if "x=5" in replacement and field_name == "explanation":
            return replacement
        if "đề bài 2" in first_line.lower() and field_name == "stem":
            return replacement
        if not scope.get("wholeField") and int(scope.get("end") or 0) > int(
            scope.get("start") or 0
        ):
            s_i, e_i = int(scope["start"]), int(scope["end"])
            return content[:s_i] + replacement + content[e_i:]
        return replacement

    return content


def build_agent_call(state: FixtureState):
    async def fixture_agent_call(purpose: str, body: dict[str, Any]) -> dict[str, Any]:
        user_msg = _extract_user_message(body)
        data = _parse_json_content(user_msg)
        state.calls.append(
            {
                "purpose": purpose,
                "preview": user_msg[:8000] if isinstance(user_msg, str) else "",
                "keys": sorted(data.keys()) if isinstance(data, dict) else [],
            }
        )
        if state.delay_ms > 0:
            await asyncio.sleep(state.delay_ms / 1000.0)
        if not state.ai_enabled:
            raise AIError(
                "provider_unconfigured",
                "Chưa chọn mô hình AI hoặc chưa thiết lập kết nối tại máy.",
                http_status=400,
            )

        if purpose == "chat":
            if "question" in data or "context" in user_msg:
                msg = (
                    "**Kết quả kiểm thử**: $x=4$.\n"
                    "Giải thích kiểm thử theo đúng bài và đoạn đã chọn. "
                    "Đây là trả lời giả lập, chưa sửa tài liệu."
                )
            else:
                msg = (
                    "**Kết quả kiểm thử**: $x=4$.\n"
                    "Mình có thể hỗ trợ soạn, sửa và kiểm tra đề "
                    "(trả lời giả lập, chưa sửa tài liệu)."
                )
            return {
                "providerFamily": "agy",
                "model": "qa-fixture-chat",
                "content": json.dumps({"message": msg}, ensure_ascii=False),
            }

        if purpose == "source_ocr":
            return {
                "providerFamily": "gemini",
                "model": "qa-fixture-ocr",
                "content": json.dumps(
                    {
                        "pages": [
                            {
                                "number": 1,
                                "text": (
                                    "Câu 1: Kết quả của phép tính 2 + 3 là bao nhiêu?\n"
                                    "A. 4\nB. 5\nC. 6\nD. 7"
                                ),
                                "uncertain": False,
                            }
                        ],
                        "notes": "OCR giả lập kiểm thử từ ảnh cục bộ.",
                    },
                    ensure_ascii=False,
                ),
            }

        if purpose == "question_check":
            q_raw = data.get("question")
            q: dict[str, Any] = q_raw if isinstance(q_raw, dict) else {}
            q_type = str(q.get("type") or "mcq").strip().lower()
            ans_map: dict[str, Any] = {
                "mcq": 0,
                "essay": None,
                "short": "5",
                "truefalse": [True, False, True, False],
            }
            payload = {
                **{k: data[k] for k in ("jobId", "examId", "baseRevision") if k in data},
                "questionId": q.get("questionId"),
                "questionVersion": q.get("questionVersion"),
                "answer": ans_map.get(q_type, 0),
                **(
                    {"optionVerdicts": ["correct", "incorrect", "incorrect", "incorrect"]}
                    if q_type == "mcq"
                    else {}
                ),
                "explanation": "Lời giải GIẢ LẬP để kiểm giao diện, không phải AI thật.",
                "uncertain": False,
                "evidence": [
                    {
                        "sourceId": src.get("sourceId"),
                        "sourceVersion": src.get("sourceVersion"),
                        "locator": src.get("locator"),
                        "quote": str(src.get("text") or "")[:300],
                    }
                    for src in (data.get("sources") or [])[:1]
                    if isinstance(src, dict)
                ],
            }
            return {
                "providerFamily": "agy",
                "model": "qa-fixture-check",
                "content": json.dumps(payload, ensure_ascii=False),
            }

        if purpose in {"exam_planning", M03_EXAM_BLUEPRINT}:
            req_lower = user_msg.casefold()
            if "5 bài" in req_lower or "tự luận" in req_lower:
                slots = [
                    {
                        "ordinal": i,
                        "topic": "Phương trình bậc nhất" if i < 3 else "Hình học phẳng",
                        "type": "essay",
                        "level": min(2, i % 3),
                        "points": 2.0,
                        "figure": i == 3,
                    }
                    for i in range(5)
                ]
            else:
                slots = [
                    {
                        "ordinal": 0,
                        "topic": "Kiểm thử",
                        "type": "mcq",
                        "level": 0,
                        "points": 10.0,
                    }
                ]
            state.last_slots = slots
            return {
                "providerFamily": "agy_fast",
                "model": "qa-fixture-planner",
                "content": json.dumps(
                    {"slots": slots, "notes": "Kế hoạch giả lập.", "minutes": 45},
                    ensure_ascii=False,
                ),
            }

        if purpose in {M04_GEN_STANDARD, M05_GEN_HARD, M09_SURGICAL_REPAIR}:
            slots = (
                data.get("slots")
                or state.last_slots
                or [{"ordinal": 0, "type": "mcq", "points": 2.0}]
            )
            generated = []
            for idx, slot in enumerate(slots):
                ord_num = int(slot.get("ordinal", idx))
                q_type = str(slot.get("type") or "mcq").lower()
                pts = float(slot.get("points") or 2.0)
                if q_type == "essay":
                    generated.append(
                        {
                            "stem": (
                                "Cho tam giác nhọn $ABC$ có $AB<AC$. Dựng đường cao $AD$ và tâm "
                                "ngoại tiếp $O$. Giải thích vì sao $AD\\perp BC$."
                                if slot.get("figure") or ord_num == 3
                                else (
                                    f"Bài {ord_num + 1}: Giải phương trình "
                                    f"$2x + {ord_num + 3} = {ord_num + 11}$."
                                )
                            ),
                            "options": [],
                            "answer": None,
                            "explanation": "Lời giải kiểm thử: $2x=8$, suy ra $x=4$.",
                            "rubric": [
                                {"text": "Biến đổi đúng", "points": round(pts / 2, 2)},
                                {"text": "Kết luận đúng", "points": round(pts / 2, 2)},
                            ],
                            **({"figure": _triangle_figure_spec()} if slot.get("figure") else {}),
                        }
                    )
                else:
                    generated.append(
                        {
                            "stem": (
                                f"Câu {ord_num + 1}: Giải phương trình "
                                f"$x + {ord_num} = {ord_num + 4}$."
                            ),
                            "options": ["4", "5", "6", "7"],
                            "answer": 0,
                            "explanation": "Suy ra $x = 4$ (phản hồi giả lập kiểm thử).",
                        }
                    )
            return {
                "providerFamily": "agy_fast",
                "model": "qa-fixture-gen",
                "content": json.dumps({"questions": generated}, ensure_ascii=False),
            }

        if purpose == M06_BLIND_SOLVE:
            items = data.get("questions") or []
            reviews = []
            for item in items:
                q_type = str(item.get("type") or "mcq").lower()
                reviews.append(
                    {
                        "ordinal": int(item.get("ordinal", 0)),
                        "answer": None if q_type == "essay" else 0,
                        "solution": "Lời giải độc lập kiểm thử: x = 4.",
                        "optionVerdicts": (
                            ["correct", "incorrect", "incorrect", "incorrect"]
                            if q_type == "mcq"
                            else []
                        ),
                        "uncertain": False,
                    }
                )
            return {
                "providerFamily": "deepseek",
                "model": "qa-fixture-blind",
                "content": json.dumps({"reviews": reviews}, ensure_ascii=False),
            }

        if purpose == M07_DISTRACTOR_CHECK:
            return {
                "providerFamily": "deepseek",
                "model": "qa-fixture-distractor",
                "content": json.dumps({"issues": [], "notes": "OK"}, ensure_ascii=False),
            }

        if purpose in {M10_SCOPED_PATCH, "scoped_patch", "scoped_patch_repair"}:
            if state.force_bad_block_id_count > 0:
                state.force_bad_block_id_count -= 1
                return {
                    "providerFamily": "agy",
                    "model": "qa-fixture-patch",
                    "content": json.dumps(
                        {
                            "edits": [
                                {
                                    "op": "replace",
                                    "blockId": "bad-id",
                                    "content": "không được áp dụng",
                                }
                            ],
                            "message": "fixture invalid",
                        },
                        ensure_ascii=False,
                    ),
                }
            questions = data.get("questions") or []
            scopes = data.get("scopes") or []
            req_text = str(data.get("request") or "")
            state.patch_answers = [q.get("answer") for q in questions]
            edits: list[dict[str, Any]] = []
            for q in questions:
                q_scopes = [s for s in scopes if s.get("id") == q.get("id")]
                if not q_scopes:
                    continue
                scope = q_scopes[0]
                s_field = str(scope.get("field") or "stem")
                new_val = _apply_scoped_replacement(q, scope, req_text)
                block_ids = q.get("blockIds") or {}
                if "2x+3=13" in req_text or "check đáp án" in req_text.lower():
                    if "explanation" in block_ids:
                        edits.append(
                            {
                                "op": "replace",
                                "blockId": block_ids["explanation"],
                                "content": "Đã cập nhật theo bản hiện tại: $x=5$.",
                            }
                        )
                    if "rubric" in block_ids and q.get("type") == "essay":
                        edits.append(
                            {
                                "op": "replace",
                                "blockId": block_ids["rubric"],
                                "content": [
                                    {"text": "Biến đổi theo số vừa sửa", "points": 1},
                                    {"text": "Kết luận mới", "points": 1},
                                ],
                            }
                        )
                elif s_field == "stem":
                    q_type = str(q.get("type") or "mcq").strip().lower()
                    dep_fields = (
                        ("stem", "explanation", "rubric")
                        if q_type == "essay"
                        else (
                            ("stem", "answerText", "explanation", "rubric")
                            if q_type == "short"
                            else (
                                ("stem", "options", "truthValues", "explanation", "rubric")
                                if q_type == "truefalse"
                                else ("stem", "options", "answer", "explanation")
                            )
                        )
                    )
                    for df in dep_fields:
                        if df not in block_ids:
                            continue
                        if df == "stem":
                            val = new_val
                        elif df == "explanation":
                            val = q.get("explanation") or "Lời giải kiểm thử."
                        elif df == "answer":
                            val = q.get("answer") if isinstance(q.get("answer"), int) else 0
                        elif df == "options":
                            opts = list(q.get("options") or [])
                            val = opts if len(opts) == 4 else ["Một", "Hai", "Ba", "Bốn"]
                        elif df == "rubric" and not q.get("rubric"):
                            val = [{"text": "Đạt yêu cầu.", "points": float(q.get("points") or 1)}]
                        else:
                            val = q.get(df)
                        edits.append(
                            {
                                "op": "replace",
                                "blockId": block_ids[df],
                                "content": val,
                            }
                        )
                elif s_field in block_ids:
                    edits.append(
                        {
                            "op": "replace",
                            "blockId": block_ids[s_field],
                            "content": new_val,
                        }
                    )
            return {
                "providerFamily": "agy",
                "model": "qa-fixture-patch",
                "content": json.dumps(
                    {"edits": edits, "message": "Đã chuẩn bị đề xuất đúng phần cần sửa."},
                    ensure_ascii=False,
                ),
            }

        if purpose == "scoped_patch_blind":
            items = data.get("questions") or []
            reviews = []
            for idx, question in enumerate(items):
                q_type = str(question.get("type") or "mcq").lower()
                ans = (
                    state.patch_answers[idx]
                    if idx < len(state.patch_answers) and state.patch_answers[idx] is not None
                    else 0
                )
                reviews.append(
                    {
                        "ordinal": idx,
                        "uncertain": False,
                        **(
                            {"solution": "Lời giải tự luận mẫu."}
                            if q_type == "essay"
                            else {
                                "answer": ans,
                                "optionVerdicts": [
                                    "correct" if j == ans else "incorrect" for j in range(4)
                                ],
                            }
                        ),
                    }
                )
            return {
                "providerFamily": "deepseek",
                "model": "qa-fixture-patch-blind",
                "content": json.dumps({"reviews": reviews}, ensure_ascii=False),
            }

        if purpose in {"scoped_patch_explanation", "scoped_patch_explain", M07_DISTRACTOR_CHECK}:
            items = data.get("questions") or []
            return {
                "providerFamily": "deepseek",
                "model": "qa-fixture-patch-explain",
                "content": json.dumps(
                    {"reviews": [{"ordinal": i, "agrees": True} for i in range(len(items))]},
                    ensure_ascii=False,
                ),
            }

        if purpose == "agent":
            messages = body.get("messages") or []
            last = messages[-1] if messages else {}
            if isinstance(last, dict) and last.get("role") == "tool":
                tool_data = _parse_json_content(str(last.get("content") or ""))
                if tool_data.get("ok"):
                    return {"tool_calls": [{"function": {"name": "finish_exam", "arguments": {}}}]}
            matrix_raw = data.get("matrix")
            matrix_obj: dict[str, Any] = matrix_raw if isinstance(matrix_raw, dict) else {}
            slots = matrix_obj.get("slots") or state.last_slots or []
            if not slots:
                slots = [{"topic": "Kiểm thử", "type": "mcq", "level": 0, "points": 2.0}]
            state.last_slots = slots
            source_list = data.get("source") or data.get("sources") or []
            has_sources = bool(source_list)
            first_source_id = (
                source_list[0].get("id", 0)
                if has_sources and isinstance(source_list[0], dict)
                else 0
            )
            is_mixed_batch = any(str(slot.get("type") or "mcq").lower() != "mcq" for slot in slots)
            q_list = []
            for i, slot in enumerate(slots):
                s_type = str(slot.get("type") or "mcq").lower()
                s_pts = (
                    float(slot["pointsQ4"]) / 4.0
                    if slot.get("pointsQ4") is not None
                    else float(slot.get("points") or 2.0)
                )
                coef = 2 + i
                ev_ids = [int(first_source_id)] if has_sources else []
                if s_type == "essay":
                    q_list.append(
                        {
                            "stem": (
                                "Cho tam giác nhọn $ABC$ có $AB<AC$. Dựng đường cao $AD$ và tâm "
                                "ngoại tiếp $O$. Giải thích vì sao $AD\\perp BC$."
                                if slot.get("figure") or i == 3
                                else f"Giải phương trình bậc nhất ${coef}x + 3 = {4 * coef + 3}$."
                            ),
                            "options": [],
                            "answer": "",
                            "explanation": (
                                "Kẻ đường cao $AD \\perp BC$ nên khẳng định đúng."
                                if slot.get("figure") or i == 3
                                else f"Lời giải kiểm thử: ${coef}x = {4 * coef}$, suy ra $x = 4$."
                            ),
                            "solutionSteps": (
                                ["Xác định AD là đường cao từ A.", "Suy ra AD vuông góc BC."]
                                if slot.get("figure") or i == 3
                                else [
                                    f"Trừ 3 ở hai vế, được {coef}x = {4 * coef}.",
                                    f"Chia hai vế cho {coef}, được x = 4.",
                                ]
                            ),
                            "rubric": [
                                {"text": "Biến đổi đúng", "points": round(s_pts / 2, 2)},
                                {"text": "Kết luận đúng", "points": round(s_pts / 2, 2)},
                            ],
                            "evidenceIds": ev_ids,
                        }
                    )
                else:
                    ans_token: str | int = "0" if is_mixed_batch else 0
                    if s_type == "truefalse":
                        ans_token = "1010"
                    elif s_type == "short":
                        ans_token = "4"
                    opts = ["Một", "Hai", "Ba", "Bốn"] if s_type in {"mcq", "truefalse"} else []
                    item_dict: dict[str, Any] = {
                        "stem": f"Câu sinh bởi dịch vụ giả lập kiểm thử {i + 1}?",
                        "options": opts,
                        "answer": ans_token,
                        "explanation": "Căn cứ từ tư liệu chọn (giả lập).",
                        "solutionSteps": [
                            "Xác định dữ kiện liên quan trong tài liệu.",
                            "Đối chiếu dữ kiện với yêu cầu của câu hỏi.",
                        ],
                        "evidenceIds": ev_ids,
                    }
                    if is_mixed_batch:
                        item_dict["rubric"] = [
                            {"text": "Đáp án đúng", "points": round(s_pts, 2)},
                        ]
                    q_list.append(item_dict)
            return {
                "tool_calls": [
                    {"function": {"name": "check_exam", "arguments": {"questions": q_list}}}
                ]
            }

        if purpose in {"blind_content_check", "explanation_check", "level_recheck"}:
            level_names = ("Nhận biết", "Thông hiểu", "Vận dụng", "Vận dụng cao")
            if purpose == "level_recheck":
                return {
                    "content": json.dumps(
                        {"observedLevel": level_names[0], "reason": "Fixture khớp mức nhận thức."},
                        ensure_ascii=False,
                    )
                }
            questions = data.get("questions") or []
            is_mixed = any(str(item.get("type") or "mcq").lower() != "mcq" for item in questions)
            reviews = []
            for q in questions:
                ord_val = int(q.get("ordinal", 0))
                q_type = str(q.get("type") or "mcq").lower()
                lvl_raw = (
                    state.last_slots[ord_val].get("level") if ord_val < len(state.last_slots) else 0
                )
                lvl_idx = int(lvl_raw) if isinstance(lvl_raw, (int, float)) else 0
                lvl_name = level_names[max(0, min(3, lvl_idx))]
                if purpose == "blind_content_check":
                    if is_mixed:
                        if q_type == "essay":
                            ans_val: str | int = ""
                        elif q_type == "truefalse":
                            ans_val = "1010"
                        elif q_type == "short":
                            ans_val = "4"
                        else:
                            ans_val = "0"
                        verdicts = (
                            ["correct", "incorrect", "incorrect", "incorrect"]
                            if q_type in {"mcq", "truefalse"}
                            else []
                        )
                    else:
                        ans_val = 0
                        verdicts = ["correct", "incorrect", "incorrect", "incorrect"]
                    reviews.append(
                        {
                            "ordinal": ord_val,
                            "answer": ans_val,
                            "solution": "Lời giải độc lập kiểm thử: x=4.",
                            "observedLevel": lvl_name,
                            "supported": True,
                            "topicMatches": True,
                            "uncertain": False,
                            "optionVerdicts": verdicts,
                            "duplicateWith": [],
                            "duplicateUncertain": False,
                            "reason": "Nhãn fixture kiểm tích hợp.",
                        }
                    )
                else:
                    reviews.append(
                        {"ordinal": ord_val, "consistent": True, "reason": "Fixture nhất quán."}
                    )
            return {"content": json.dumps({"reviews": reviews}, ensure_ascii=False)}

        if purpose == "studio_artifact":
            return {
                "providerFamily": "agy_fast",
                "model": "qa-fixture-studio",
                "content": json.dumps(
                    {"title": "Học liệu kiểm thử", "summary": "Tóm tắt nội dung nguồn đã chọn."},
                    ensure_ascii=False,
                ),
            }

        if purpose == "solution_steps":
            return {
                "providerFamily": "agy_fast",
                "model": "qa-fixture-steps",
                "content": json.dumps(
                    {
                        "steps": ["Bước 1: Chuyển vế.", "Bước 2: Kết luận nghiệm."],
                        "explanation": "Lời giải từng bước từ fixture.",
                    },
                    ensure_ascii=False,
                ),
            }

        return {
            "providerFamily": "agy_fast",
            "model": "qa-fixture-generic",
            "content": json.dumps(
                {"message": "Phản hồi kiểm thử tự động.", "matrix": []}, ensure_ascii=False
            ),
        }

    return fixture_agent_call


def build_qa_app(mode: str, data_dir: Path) -> Any:
    if os.environ.get("MACH_QA_LOCAL_OCR") == "1":
        import mach_backend.local_ocr_jobs as local_ocr

        async def fixture_marker_pages(source, numbers, workdir):
            while not (data_dir / "ocr-release").exists():
                await asyncio.sleep(0.05)
            for number in numbers:
                yield {
                    "number": number,
                    "text": "Câu 1. $2+3=5$",
                    "needsReview": True,
                    "needsOCR": False,
                    "method": "marker_local",
                    "blocks": [],
                }

        local_ocr.marker_pages = fixture_marker_pages
    state = FixtureState()
    agent_call = build_agent_call(state)
    if mode == "team":
        os.environ.setdefault("MACH_TEAM_BOOTSTRAP_ADMIN", "1")
        app = create_team_app(data_dir, agent_call=agent_call)
    else:
        app = create_app(data_dir, agent_call=agent_call)

    @app.get("/__qa/calls")
    def qa_calls() -> dict[str, Any]:
        return {"calls": state.calls, "count": len(state.calls)}

    @app.post("/__qa/control")
    async def qa_control(request: Request) -> dict[str, Any]:
        payload = await request.json()
        if not isinstance(payload, dict):
            return {"ok": False}
        if payload.get("reset"):
            state.calls.clear()
            state.patch_answers.clear()
            state.force_bad_block_id_count = 0
            state.ai_enabled = True
            state.delay_ms = 80
        if "aiEnabled" in payload:
            state.ai_enabled = bool(payload["aiEnabled"])
        if "delayMs" in payload:
            state.delay_ms = max(0, int(payload["delayMs"]))
        if "forceBadBlockIdCount" in payload:
            state.force_bad_block_id_count = max(0, int(payload["forceBadBlockIdCount"]))
        return {
            "ok": True,
            "aiEnabled": state.ai_enabled,
            "delayMs": state.delay_ms,
            "forceBadBlockIdCount": state.force_bad_block_id_count,
        }

    # Đưa route kiểm thử lên đầu để không bị catch-all tệp tĩnh hoặc /{path} chặn.
    qa_routes = app.router.routes[-2:]
    del app.router.routes[-2:]
    for idx, route in enumerate(qa_routes):
        app.router.routes.insert(idx, route)

    return app


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Máy chủ FastAPI giả lập AI cho Browser QA.")
    parser.add_argument("--mode", choices=("local", "team"), default="local")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=4199)
    parser.add_argument("--data-dir", required=True)
    args = parser.parse_args(argv)

    data_path = Path(args.data_dir)
    data_path.mkdir(parents=True, exist_ok=True)
    os.environ["MACH_DATA_DIR"] = str(data_path)
    app = build_qa_app(args.mode, data_path)
    uvicorn.run(app, host=args.host, port=args.port, log_level="warning")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
