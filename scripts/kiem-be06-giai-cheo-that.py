"""BE06: chạy thủ công với hai dịch vụ thật trên bài toán tự tạo, tối đa bốn lượt."""

import argparse
import asyncio
import json
from pathlib import Path
from time import monotonic

import httpx
from mach_backend.agy_cli_model import DEFAULT_AGY_FAST_MODEL, AgyCliModel
from mach_backend.ai_contract import AIError
from mach_backend.ai_questions import infer_model_family
from mach_backend.ai_router import M04_GEN_STANDARD, M06_BLIND_SOLVE, FixedTaskRouter
from mach_backend.ai_safety import load_local_secrets_env
from mach_backend.auto_create import (
    _extract_questions_from_response,
    _run_auto_independent_checks,
)
from mach_backend.deepseek_model import FLASH_ONLY_MODEL, DeepSeekModel
from mach_backend.poc_policy import ExtendedCallBudget

PASSAGE = "Kho sách lớp 5 có 36 quyển truyện và 18 quyển thơ."
PROMPT = (
    "Dựa vào ngữ liệu sau, viết một câu hỏi bằng tiếng Việt yêu cầu tính tổng số sách. "
    "Đề bài không tiết lộ kết quả. Trả một đối tượng JSON với mảng questions gồm đúng "
    "một đối tượng có stem, answerText (chỉ chữ số) và explanation (lời giải). "
    + PASSAGE
)


async def run_direction(client, cfg, generator):
    budget = ExtendedCallBudget(max_calls=2, seconds=240)
    services = {
        "agy": AgyCliModel(
            None, model=DEFAULT_AGY_FAST_MODEL, budget=budget, timeout_seconds=130
        ),
        "deepseek_chat": DeepSeekModel(
            client,
            cfg["gatewayApiKey"],
            None,
            model=FLASH_ONLY_MODEL,
            base_url=cfg["gatewayBaseUrl"],
            budget=budget,
        ),
    }
    blind_calls = []

    def observe(channel):
        async def call(purpose, body):
            if purpose == M06_BLIND_SOLVE:
                payload = json.loads(body["messages"][-1]["content"])
                questions = payload["questions"]
                for question in questions:
                    assert {"answer", "answerText", "explanation", "rubric"}.isdisjoint(
                        question
                    )
                    assert question["passageText"] == PASSAGE
                blind_calls.append(channel)
            return await services[channel](purpose, body)

        return call

    router = FixedTaskRouter({channel: observe(channel) for channel in services})
    started = monotonic()
    response = await router(
        M04_GEN_STANDARD,
        {
            "messages": [{"role": "user", "content": PROMPT}],
            "format": "json",
            "forceFresh": True,
        },
        provider_order=(generator,),
        remaining_time=budget.remaining,
    )
    generated = _extract_questions_from_response(response)
    if not generated or len(generated) != 1:
        raise ValueError("generator_schema")
    q = generated[0]
    gen_model = response["model"]
    family = infer_model_family(generator, gen_model)
    expected = "deepseek_chat" if generator == "agy" else "agy"
    original = str(q["answerText"]).strip()
    # Bản đối chứng chỉ thay đáp án lưu. Cả hai bản gửi cùng đề và ngữ liệu cho người giải mù.
    pair = [
        {
            "type": "short",
            "stem": q["stem"],
            "options": [],
            "passageText": PASSAGE,
            "answerKnown": True,
            "answerText": a,
            "explanation": q["explanation"],
        }
        for a in (original, "55")
    ]
    await _run_auto_independent_checks(
        pair,
        [],
        subject="Toán",
        grade="5",
        curriculum_mode="gdpt2018",
        generator_family=family,
        active_agent_call=None,
        router=router,
        has_live=True,
        budget=budget,
        record_model=lambda _: None,
    )
    checks = [item["independentCheck"] for item in pair]
    ok = (
        original == "54"
        and blind_calls == [expected]
        and budget.calls == 2
        and all(item["modelFamily"] != family and item["model"] for item in checks)
        and [item["verdict"] for item in checks] == ["matched", "mismatch"]
    )
    return {
        "passed": ok,
        "generator": generator,
        "model": gen_model,
        "family": family,
        "stem": q["stem"],
        "passage": PASSAGE,
        "originalAnswer": original,
        "editedControlAnswer": "55",
        "blindCalls": blind_calls,
        "reviews": checks,
        "calls": budget.calls,
        "seconds": round(monotonic() - started, 2),
    }


async def run(path):
    cfg = load_local_secrets_env()
    if not cfg.get("gatewayApiKey") or not cfg.get("gatewayBaseUrl"):
        raise SystemExit("Chưa cấu hình cổng DeepSeek.")
    results = {}
    async with httpx.AsyncClient(timeout=70, trust_env=False) as client:
        for generator in ("agy", "deepseek_chat"):
            try:
                results[generator] = await run_direction(client, cfg, generator)
            except (
                AIError,
                httpx.HTTPError,
                OSError,
                TimeoutError,
                ValueError,
                KeyError,
                AssertionError,
            ) as error:
                results[generator] = {
                    "passed": False,
                    "error": getattr(error, "code", type(error).__name__),
                }
            path.write_text(
                json.dumps(results, ensure_ascii=False, indent=2), encoding="utf8"
            )
            print(generator, results[generator]["passed"], flush=True)
    return all(result["passed"] for result in results.values())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    raise SystemExit(0 if asyncio.run(run(args.output)) else 1)
