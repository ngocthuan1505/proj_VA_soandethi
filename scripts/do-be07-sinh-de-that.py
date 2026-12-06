"""Đo một lượt soạn đề Toán qua API của app với cấu hình AI thật và đề thử riêng."""

import argparse
import asyncio
import json
import os
import tempfile
from collections import Counter
from contextlib import redirect_stdout
from pathlib import Path
from time import monotonic
from uuid import uuid4

import httpx
from mach_backend.auto_create import recommended_budget_for_question_count
from mach_backend.local_workspace import create_app
from mach_backend.poc_policy import ExtendedRunPolicy


def summarize_independent_checks(questions):
    counts = Counter()
    cross_checked = 0
    for question in questions:
        check = question.get("independentCheck") or {}
        verdict = check.get("verdict") or "missing"
        counts[verdict] += 1
        if (
            {check.get("generatorFamily"), check.get("modelFamily")} == {"gemini", "deepseek"}
            and check.get("crossFamily") is True
            and not check.get("sameFamilyFallback")
            and verdict in {"matched", "mismatch"}
        ):
            cross_checked += 1
    return {"verdictCounts": dict(counts), "geminiDeepSeekConclusive": cross_checked}


async def measure(directory, count, network):
    app = create_app(directory)
    provider = app.state.provider
    limits = recommended_budget_for_question_count(count)
    provider.extended_policy = ExtendedRunPolicy(
        timeoutSeconds=limits["recommendedTimeoutSeconds"],
        maxModelCalls=limits["recommendedMaxCalls"],
    )
    exam_id = str(uuid4())
    app.state.store.put(
        "state",
        {
            "current": exam_id,
            "exams": [
                {
                    "id": exam_id,
                    "subject": "Toán",
                    "grade": "5",
                    "revision": 1,
                    "title": "Đo BE07",
                    "questions": [],
                }
            ],
        },
    )
    prompt = (
        f"Soạn đề Toán lớp 5 gồm {count} câu trắc nghiệm về cộng, trừ số thập phân. "
        "Mỗi câu có bốn lựa chọn, một đáp án đúng và lời giải ngắn."
    )
    report = {
        "requested": count,
        "network": network,
        "prompt": prompt,
        "limits": limits,
    }
    start = monotonic()
    try:
        async with (
            asyncio.timeout(provider.extended_policy.timeoutSeconds + 10),
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url="http://testserver"
            ) as client,
        ):
            response = await client.post(
                f"/api/exams/{exam_id}/agent/auto-create",
                headers={"Origin": "http://testserver"},
                json={
                    "prompt": prompt,
                    "expectedRevision": 1,
                    "consentGiven": True,
                    "persistToStore": False,
                },
            )
        report["httpStatus"] = response.status_code
        report["terminal"] = "missing"
        event = ""
        for line in response.text.splitlines():
            if line.startswith("event:"):
                event = line[6:].strip()
            elif line.startswith("data:") and event == "step":
                step = json.loads(line[5:])
                if step.get("phase") == "plan" and step.get("status") == "done":
                    report["planFallback"] = step["fallbackLocal"]
            elif line.startswith("data:") and event in {
                "complete",
                "early_stopped",
                "error",
            }:
                data = json.loads(line[5:])
                report.update(
                    terminal=event,
                    questionCount=len(data.get("questions", [])),
                    questionTypes=dict(
                        Counter(q.get("type", "unknown") for q in data.get("questions", []))
                    ),
                    independentChecks=summarize_independent_checks(data.get("questions", [])),
                    timings=data.get("timings"),
                    code=data.get("code") or data.get("stoppedReason"),
                    fallbackUsed=(data.get("stats") or {}).get("fallbackUsed"),
                )
    except TimeoutError:
        report["terminal"] = "harness_timeout"
    report["wallSeconds"] = round(monotonic() - start, 2)
    starts = Counter()
    ends = Counter()
    failures = Counter()
    completed_roles = Counter()
    routes = Counter()
    for log in directory.rglob("events.jsonl"):
        for line in log.read_text(encoding="utf-8").splitlines():
            record = json.loads(line)
            if record.get("event") == "router_fallback":
                routes[
                    (
                        record.get("purpose"),
                        record.get("fromFamily"),
                        record.get("toFamily"),
                        record.get("reason"),
                    )
                ] += 1
            if record.get("event") == "model_start":
                starts[str(record.get("model") or record.get("provider") or "unknown")] += 1
            if record.get("event") == "model_end" and record.get("ok") is True:
                ends[str(record.get("model") or record.get("provider") or "unknown")] += 1
                completed_roles[str(record.get("purpose") or "unknown")] += 1
            elif record.get("event") == "model_end" and record.get("errorCode"):
                failures[str(record["errorCode"])] += 1
    report["modelStarts"] = dict(starts)
    report["successfulModelCalls"] = dict(ends)
    report["successfulRoles"] = dict(completed_roles)
    report["providerErrors"] = dict(failures)
    report["routerFallbacks"] = [
        dict(purpose=purpose, fromFamily=source, toFamily=target, reason=reason, count=n)
        for (purpose, source, target, reason), n in routes.items()
    ]
    report["storedQuestions"] = len(app.state.store.get("state")["value"]["exams"][0]["questions"])
    batches = (report.get("timings") or {}).get("batchTimings", [])
    report["questionsInModelBatches"] = sum(
        batch["slotCount"]
        for batch in batches
        if batch.get("status") == "ok"
        and batch.get("providerFamily")
        and batch["providerFamily"] != "local_template"
    )
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--count", type=int, choices=(2, 5, 22, 50), required=True)
    parser.add_argument("--network", required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument(
        "--require-cross-family",
        action="store_true",
        help="Yêu cầu mọi câu có kết luận giải chéo thật giữa họ Gemini và DeepSeek.",
    )
    args = parser.parse_args()
    with (
        tempfile.TemporaryDirectory() as temp,
        open(os.devnull, "w", encoding="utf8") as quiet,
    ):
        with redirect_stdout(quiet):
            result = asyncio.run(measure(Path(temp), args.count, args.network))
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf8")
    print(result["terminal"], result["wallSeconds"], result["modelStarts"], flush=True)
    raise SystemExit(
        0
        if result["terminal"] == "complete"
        and any(role in result["successfulRoles"] for role in ("M04_GEN_STANDARD", "M05_GEN_HARD"))
        and result.get("questionCount") == args.count
        and result["questionsInModelBatches"] == args.count
        and result.get("questionTypes") == {"mcq": args.count}
        and result["storedQuestions"] == 0
        and (
            not args.require_cross_family
            or result["independentChecks"]["geminiDeepSeekConclusive"] == args.count
        )
        else 1
    )
