"""Kiểm thử endpoint AI chuyển đổi / tạo câu dạng mới giữ nguyên mức độ khó trong Chia mã đề."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from mach_backend.local_workspace import create_app

ORIGIN = {"Origin": "http://testserver"}


def _make_app_with_fixture(tmp_path: Path, responder):
    async def fixture_call(stage: str, payload: dict[str, Any]) -> dict[str, Any]:
        assert stage == "variant_transform"
        return responder(payload)

    return create_app(tmp_path, agent_call=fixture_call)


def test_variant_ai_requires_consent(tmp_path: Path) -> None:
    app = _make_app_with_fixture(tmp_path, lambda _p: {"content": "{}"})
    with TestClient(app, headers=ORIGIN) as client:
        res = client.post(
            "/api/variants/ai-transform-question",
            json={
                "question": {
                    "id": "q1",
                    "type": "essay",
                    "stem": "Tính $I = \\int_0^1 x\\,dx$.",
                    "level": 2,
                },
                "targetCategory": "mcq",
                "targetLevel": 2,
                "consent": False,
            },
        )
        assert res.status_code in (400, 403, 409, 422)
        assert res.json().get("code") == "consent_required"


def test_variant_ai_transforms_essay_to_mcq_keeping_difficulty_level(tmp_path: Path) -> None:
    captured: list[dict[str, Any]] = []

    def responder(payload: dict[str, Any]) -> dict[str, Any]:
        captured.append(payload)
        return {
            "provider": "fixture",
            "model": "fixture-model",
            "content": json.dumps(
                {
                    "stem": (
                        "Tính tích phân $I = \\int_0^1 (3x^2 + 2x)\\,dx$. "
                        "Giá trị của $I$ bằng bao nhiêu?"
                    ),
                    "options": ["A. $2$", "B. $1$", "C. $3$", "D. $4$"],
                    "answer": 0,
                    "explanation": "Ta có $I = [x^3 + x^2]_0^1 = 1 + 1 = 2$.",
                },
                ensure_ascii=False,
            ),
        }

    app = _make_app_with_fixture(tmp_path, responder)
    with TestClient(app, headers=ORIGIN) as client:
        res = client.post(
            "/api/variants/ai-transform-question",
            json={
                "question": {
                    "id": "b1",
                    "type": "essay",
                    "stem": "Tính tích phân kép $I = \\iint_D (x + 2y)\\,dx\\,dy$.",
                    "points": 2.5,
                    "level": 2,
                    "topic": "Tích phân",
                },
                "targetCategory": "mcq",
                "targetLevel": 2,
                "subject": "Toán",
                "grade": 12,
                "variantCode": "101",
                "instruction": "Đổi sang câu trắc nghiệm tính trực tiếp",
                "consent": True,
            },
        )
        assert res.status_code == 200, res.text
        data = res.json()
        assert data["keptLevel"] == 2
        assert data["keptLevelLabel"] == "Vận dụng"
        assert data["targetCategory"] == "mcq"
        q = data["question"]
        assert q["type"] == "mcq"
        assert q["level"] == 2
        assert q["points"] == 2.5
        assert q["answer"] == 0
        assert q["answerKnown"] is True
        # Tự bỏ tiền tố A./B./C./D. nếu AI sinh thừa
        assert q["options"] == ["$2$", "$1$", "$3$", "$4$"]
        assert "Vận dụng" in captured[0]["messages"][0]["content"]
        user_json = json.loads(captured[0]["messages"][1]["content"])
        assert user_json["requiredCognitiveLevel"] == {"index": 2, "label": "Vận dụng"}
        assert user_json["teacherInstruction"] == "Đổi sang câu trắc nghiệm tính trực tiếp"


def test_variant_ai_supports_truefalse_short_multi_and_essay(tmp_path: Path) -> None:
    cases = [
        (
            "truefalse",
            1,
            {
                "stem": (
                    "Cho hàm số $f(x) = x^2 - 4x + 3$. Xét tính đúng sai của các nhận định sau:"
                ),
                "options": [
                    "a) $f(1) = 0$.",
                    "b) Đỉnh parabol có hoành độ bằng $4$.",
                    "c) Hàm số đồng biến trên $(2; +\\infty)$.",
                    "d) Giá trị nhỏ nhất bằng $0$.",
                ],
                "truthValues": [True, False, True, False],
                "explanation": "Đỉnh tại $x = 2$, $f(2) = -1$.",
            },
            lambda q: (
                q["type"] == "truefalse"
                and q["truthValues"] == [True, False, True, False]
                and q["answer"] == "ĐSĐS"
                and q["options"][0] == "$f(1) = 0$."
            ),
        ),
        (
            "short",
            3,
            {
                "stem": "Tìm giá trị lớn nhất của $f(x) = -x^2 + 6x - 5$.",
                "answerText": "4",
                "explanation": "Đạt cực đại tại $x = 3$ với $f(3) = 4$.",
            },
            lambda q: q["type"] == "short" and q["answerText"] == "4" and q["options"] == [],
        ),
        (
            "multi",
            2,
            {
                "stem": "Chọn các khẳng định đúng về số nguyên tố:",
                "options": [
                    "$2$ là số nguyên tố chẵn duy nhất",
                    "$9$ là số nguyên tố",
                    "$11$ là số nguyên tố",
                    "$1$ là số nguyên tố",
                ],
                "answers": [0, 2],
                "explanation": "Chỉ có $2$ và $11$ là số nguyên tố.",
            },
            lambda q: (
                q["type"] == "mcq" and q.get("multiSelect") is True and q["answers"] == [0, 2]
            ),
        ),
        (
            "essay",
            3,
            {
                "stem": (
                    "Chứng minh bất đẳng thức $a^2 + b^2 \\ge 2ab$ với mọi $a, b \\in \\mathbb{R}$."
                ),
                "rubric": [
                    {"text": "Biến đổi về $(a - b)^2 \\ge 0$.", "points": 1.0},
                    {"text": "Kết luận dấu bằng xảy ra khi $a = b$.", "points": 0.5},
                ],
                "explanation": "Ta có $a^2 + b^2 - 2ab = (a - b)^2 \\ge 0$.",
            },
            lambda q: (
                q["type"] == "essay" and len(q["rubric"]) == 2 and q["rubric"][0]["points"] == 1.0
            ),
        ),
    ]

    for target_cat, target_lvl, resp_body, check_fn in cases:
        sub_dir = tmp_path / f"case_{target_cat}"
        app = _make_app_with_fixture(
            sub_dir,
            lambda _p, body=resp_body: {
                "provider": "fixture",
                "model": "m",
                "content": json.dumps(body, ensure_ascii=False),
            },
        )
        with TestClient(app, headers=ORIGIN) as client:
            res = client.post(
                "/api/variants/ai-transform-question",
                json={
                    "question": {
                        "id": "q1",
                        "type": "mcq",
                        "stem": "Câu gốc minh họa $x + 1 = 2$.",
                        "level": target_lvl,
                        "points": 1.5,
                    },
                    "targetCategory": target_cat,
                    "targetLevel": target_lvl,
                    "subject": "Toán",
                    "grade": 10,
                    "consent": True,
                },
            )
            assert res.status_code == 200, f"{target_cat}: {res.text}"
            q = res.json()["question"]
            assert q["level"] == target_lvl
            assert check_fn(q), f"{target_cat} check failed: {q}"


def test_variant_ai_rejects_unbalanced_latex(tmp_path: Path) -> None:
    app = _make_app_with_fixture(
        tmp_path,
        lambda _p: {
            "provider": "fixture",
            "model": "m",
            "content": json.dumps(
                {
                    "stem": "Tính giá trị $x^2 + 1 chưa đóng ngoặc đô la",
                    "answerText": "5",
                    "explanation": "Lời giải mẫu.",
                },
                ensure_ascii=False,
            ),
        },
    )
    with TestClient(app, headers=ORIGIN) as client:
        res = client.post(
            "/api/variants/ai-transform-question",
            json={
                "question": {"id": "q1", "type": "mcq", "stem": "Câu gốc $x = 2$.", "level": 0},
                "targetCategory": "short",
                "targetLevel": 0,
                "consent": True,
            },
        )
        assert res.status_code >= 400
