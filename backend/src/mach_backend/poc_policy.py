"""Ngân sách dùng chung và báo cáo kiểm đúng bản đề của một tác vụ PoC."""

import math
import re
import time
from collections.abc import Iterable, Mapping
from typing import Annotated, Any, Literal

from pydantic import Field

from mach_backend.ai_contract import AIError, ContractModel


class RunPolicy(ContractModel):
    maxModelCalls: Annotated[int, Field(ge=4, le=64)] = 24
    timeoutSeconds: Annotated[int, Field(ge=30, le=900)] = 900


TimePresetName = Literal["fast", "standard", "deep", "extended", "custom"]

TIME_PRESET_POLICIES: dict[str, dict[str, Any]] = {
    "fast": {
        "timePreset": "fast",
        "label": "Nhanh (2 phút)",
        "timeoutSeconds": 120,
        "maxModelCalls": 12,
        "maxRepairRounds": 1,
    },
    "standard": {
        "timePreset": "standard",
        "label": "Tiêu chuẩn (5 phút)",
        "timeoutSeconds": 300,
        "maxModelCalls": 30,
        "maxRepairRounds": 3,
    },
    "deep": {
        "timePreset": "deep",
        "label": "Kỹ sâu (20 phút)",
        "timeoutSeconds": 1200,
        "maxModelCalls": 80,
        "maxRepairRounds": 5,
    },
    "extended": {
        "timePreset": "extended",
        "label": "Chuyên sâu (60 phút)",
        "timeoutSeconds": 3600,
        "maxModelCalls": 200,
        "maxRepairRounds": 8,
    },
}


class ExtendedRunPolicy(ContractModel):
    timePreset: TimePresetName = "standard"
    timeoutSeconds: Annotated[int, Field(ge=30, le=7200)] = 300
    maxModelCalls: Annotated[int, Field(ge=4, le=240)] = 30
    maxRepairRounds: Annotated[int, Field(ge=1, le=10)] = 3

    @classmethod
    def from_preset(
        cls,
        preset: str,
        *,
        timeout_seconds: int | None = None,
        max_calls: int | None = None,
    ) -> "ExtendedRunPolicy":
        if preset in TIME_PRESET_POLICIES:
            spec = TIME_PRESET_POLICIES[preset]
            return cls.model_validate(
                {
                    "timePreset": preset,
                    "timeoutSeconds": (
                        spec["timeoutSeconds"] if timeout_seconds is None else timeout_seconds
                    ),
                    "maxModelCalls": (spec["maxModelCalls"] if max_calls is None else max_calls),
                    "maxRepairRounds": spec["maxRepairRounds"],
                }
            )
        t_sec = 300 if timeout_seconds is None else timeout_seconds
        m_calls = 30 if max_calls is None else max_calls
        r_rounds = (
            8
            if isinstance(t_sec, int) and t_sec >= 3600
            else 5
            if isinstance(t_sec, int) and t_sec >= 1200
            else 3
            if isinstance(t_sec, int) and t_sec >= 300
            else 1
        )
        return cls.model_validate(
            {
                "timePreset": preset,
                "timeoutSeconds": t_sec,
                "maxModelCalls": m_calls,
                "maxRepairRounds": r_rounds,
            }
        )


class CallBudget:
    def __init__(self, max_calls=24, seconds=900):
        if (
            type(max_calls) is not int
            or not 1 <= max_calls <= 64
            or type(seconds) not in (int, float)
            or not math.isfinite(seconds)
            or not 0 < seconds <= 900
        ):
            raise ValueError("Ngân sách gọi AI hoặc thời gian không hợp lệ.")
        self.max_calls, self.seconds, self.calls = max_calls, seconds, 0
        self.started = time.monotonic()

    def remaining(self):
        seconds = self.seconds - (time.monotonic() - self.started)
        if seconds <= 0:
            raise AIError("timeout", "Đã hết thời gian tự xử lý; bản đề giữ nguyên.")
        return seconds

    def spend(self):
        self.remaining()
        if self.calls >= self.max_calls:
            raise AIError("call_budget", "Đã hết ngân sách gọi AI; bản đề giữ nguyên.")
        self.calls += 1


class ExtendedCallBudget(CallBudget):
    def __init__(self, max_calls: int = 30, seconds: int | float = 300):
        if (
            type(max_calls) is not int
            or not 1 <= max_calls <= 240
            or type(seconds) not in (int, float)
            or not math.isfinite(seconds)
            or not 0 < seconds <= 7200
        ):
            raise ValueError("Ngân sách gọi AI mở rộng hoặc thời gian không hợp lệ.")
        self.max_calls, self.seconds, self.calls = max_calls, seconds, 0
        self.started = time.monotonic()

    def near_deadline(self, reserve_seconds: float = 15.0) -> bool:
        if type(reserve_seconds) not in (int, float) or not math.isfinite(reserve_seconds):
            raise ValueError("Thời gian dự trữ không hợp lệ.")
        if self.calls >= self.max_calls:
            return True
        return (self.seconds - (time.monotonic() - self.started)) <= reserve_seconds


def matrix_run_policy(
    policy: RunPolicy | ExtendedRunPolicy, *, slot_count: int, batch_count: int
) -> RunPolicy | ExtendedRunPolicy:
    """Tính ngân sách toàn lượt cho ma trận dài theo chi phí sinh, rà và sửa."""
    if slot_count <= 6 or (
        isinstance(policy, ExtendedRunPolicy) and policy.timePreset in {"fast", "custom"}
    ):
        return policy
    # Dự trù rà riêng từng câu trên Ollama và chừa lượt sửa/chuyển kênh cho batch.
    spec = policy.model_dump()
    spec.update(
        maxModelCalls=min(240, max(policy.maxModelCalls, 6 * batch_count + 3 * slot_count)),
        timeoutSeconds=max(policy.timeoutSeconds, min(3600, 75 * batch_count + 6 * slot_count)),
    )
    return ExtendedRunPolicy.model_validate(spec)


CHECK_NAMES = (
    "validate_schema",
    "check_matrix_and_scoring",
    "retrieve_evidence",
    "check_evidence",
    "solve_blind",
    "verify_options",
    "review_level",
    "check_duplicates",
    "check_explanation",
    "aggregate_checks",
)


class CheckReport(ContractModel):
    toolName: Annotated[str, Field(pattern="^(" + "|".join(CHECK_NAMES) + ")$")]
    candidateHash: Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]
    status: Literal["PASS", "FAIL", "UNKNOWN"]
    findings: tuple[dict[str, Any], ...] = ()
    durationMs: Annotated[int, Field(ge=0)] = 0


class CandidateChecks:
    def __init__(self, candidate_hash, emit):
        self.candidate_hash, self.emit = candidate_hash, emit
        self.reports = {
            name: CheckReport(toolName=name, candidateHash=candidate_hash, status="UNKNOWN")
            for name in CHECK_NAMES
        }

    def record(self, name, *, status="PASS", findings=(), started=None):
        report = CheckReport(
            toolName=name,
            candidateHash=self.candidate_hash,
            status=status,
            findings=tuple(findings),
            durationMs=max(0, round((time.perf_counter() - started) * 1000)) if started else 0,
        )
        self.reports[name] = report
        self.emit("check_report", **report.model_dump(mode="json"))

    def finish(self, errors):
        required = [v for k, v in self.reports.items() if k != "aggregate_checks"]
        status = (
            "FAIL"
            if errors or any(r.status == "FAIL" for r in required)
            else "UNKNOWN"
            if any(r.status == "UNKNOWN" for r in required)
            else "PASS"
        )
        self.record("aggregate_checks", status=status, findings=errors)
        return {
            "ok": status == "PASS",
            "candidateHash": self.candidate_hash,
            "errors": errors,
            "checks": [r.model_dump(mode="json") for r in self.reports.values()],
        }


_CANDIDATE_HASH_RE = re.compile(r"^[a-f0-9]{64}$")


def report_from_trace(events):
    if not isinstance(events, Iterable) or isinstance(events, (str, bytes, Mapping)):
        return {}
    safe_events = [e for e in events if isinstance(e, Mapping)]
    start = next(
        (
            i
            for i in range(len(safe_events) - 1, -1, -1)
            if safe_events[i].get("event") == "tool_call"
            and safe_events[i].get("tool") == "check_exam"
        ),
        None,
    )
    if start is None:
        return {}
    current = safe_events[start + 1 :]
    complete = next((e for e in reversed(current) if e.get("event") == "generation_result"), None)
    if complete:
        return dict(complete)
    errors: list[Any] = []
    for e in current:
        if e.get("event") == "blind_content_check":
            raw_errors = e.get("errors")
            if isinstance(raw_errors, (list, tuple)):
                errors.extend(raw_errors)
    rows = [e for e in current if e.get("event") == "check_report"]
    candidate = next(
        (
            str(row.get("candidateHash"))
            for row in reversed(rows)
            if isinstance(row.get("candidateHash"), str)
            and _CANDIDATE_HASH_RE.fullmatch(row["candidateHash"])
        ),
        None,
    )
    if not rows or candidate is None:
        base: dict[str, Any] = {"generationAttempt": safe_events[start].get("generationAttempt")}
        if errors:
            base["errors"] = errors
        return base
    checks = {
        name: CheckReport(toolName=name, candidateHash=candidate, status="UNKNOWN").model_dump(
            mode="json"
        )
        for name in CHECK_NAMES
    }
    for row in rows:
        if row.get("candidateHash") == candidate and row.get("toolName") in checks:
            tool_name = str(row["toolName"])
            updated = {
                **checks[tool_name],
                **{k: row[k] for k in CheckReport.model_fields if k in row},
            }
            if isinstance(updated.get("findings"), list):
                updated["findings"] = tuple(updated["findings"])
            try:
                checks[tool_name] = CheckReport.model_validate(updated).model_dump(mode="json")
            except Exception:
                continue
    missing = [name for name, row in checks.items() if row["status"] == "UNKNOWN"]
    if missing:
        errors.append({"code": "check_not_completed", "checks": missing})
    return {
        "generationAttempt": safe_events[start].get("generationAttempt"),
        "candidateHash": candidate,
        "checks": list(checks.values()),
        "errors": errors,
    }
