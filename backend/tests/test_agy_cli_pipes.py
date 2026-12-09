import asyncio
import json
import os
import subprocess
import sys
from types import SimpleNamespace

import pytest

from mach_backend.agy_cli_model import AgyCliModel
from mach_backend.ai_contract import AIError


@pytest.mark.parametrize("selected", [None, "gemini-4-hydrogen-medium"])
def test_router_selected_model_is_not_overwritten_by_payload(monkeypatch, selected):
    monkeypatch.setattr("mach_backend.agy_cli_model.detect_agy_cli", lambda _: "agy.exe")
    commands = []

    def runner(cmd, **_kwargs):
        commands.append(cmd)
        return SimpleNamespace(returncode=0, stdout=json.dumps({"message": "OK"}).encode())

    model = AgyCliModel(log=None, runner=runner, model=selected)
    asyncio.run(
        model(
            "solution_steps",
            {
                "model": "gemini-pro-orchestrator-neon",
                "messages": [{"role": "user", "content": "Test"}],
            },
        )
    )
    assert commands[0][commands[0].index("--model") + 1] == (
        selected or "gemini-pro-orchestrator-neon"
    )


def fake_agy_process(monkeypatch, script: str) -> list[asyncio.subprocess.Process]:
    spawn = asyncio.create_subprocess_exec
    processes: list[asyncio.subprocess.Process] = []

    async def launch(_exe, *args, **kwargs):
        process = await spawn(sys.executable, "-c", script, *args, **kwargs)
        processes.append(process)
        return process

    monkeypatch.setattr("mach_backend.agy_cli_model.detect_agy_cli", lambda _: "agy.exe")
    monkeypatch.setattr("mach_backend.agy_cli_model.asyncio.create_subprocess_exec", launch)
    return processes


@pytest.mark.parametrize("stream", [True, False])
def test_long_prompt_streams_while_stderr_pipe_is_full(monkeypatch, tmp_path, stream):
    prompt = "Yêu cầu cần đạt: Tính diện tích.\n" * 8_000
    secret = "AIza" + "x" * 35
    marker = tmp_path / "delta-seen"
    processes = fake_agy_process(
        monkeypatch,
        f"""
import json
import sys
import time
from pathlib import Path

args = sys.argv[1:]
assert args[args.index("--input-format") + 1] == "stream-json"
assert args[args.index("--output-format") + 1] == "stream-json"
assert "-p" not in args
sys.stderr.buffer.write(b"." * (1024 * 1024))
sys.stderr.buffer.flush()
print(json.dumps({{"event":"step_update","step_update":{{
    "step_type":"agent_response","text_delta":"Bắt đầu {secret}"
}}}}), flush=True)

lines = sys.stdin.buffer.read().decode("utf-8").splitlines()
assert len(lines) == 1
message = json.loads(lines[0])
assert message["event"] == "user"
received = message["message"]["content"]
assert received.endswith({prompt[-1024:]!r})
assert received.count("Yêu cầu cần đạt:") == 8000
while {stream!r} and not Path({str(marker)!r}).exists():
    time.sleep(0.01)

print(json.dumps({{"type": "delta", "text": "Hoàn tất"}}), flush=True)
print(json.dumps({{"event":"result","result":{{"status":"SUCCESS","response":"Đề đã sinh"}}}}),
      flush=True)
""",
    )
    deltas: list[str] = []

    async def receive(delta: str) -> None:
        deltas.append(delta)
        # Xác nhận callback chạy trước khi tiến trình đóng stdout.
        marker.touch()

    model = AgyCliModel(log=None, timeout_seconds=5)
    result = asyncio.run(
        model("matrix", {"messages": [{"content": prompt}]}, stream=stream, on_delta=receive)
    )

    assert result["content"] == "Đề đã sinh"
    assert deltas == (["Bắt đầu [REDACTED]", "Hoàn tất"] if stream else [])
    assert processes[0].returncode == 0


@pytest.mark.parametrize("stream", [True, False], ids=["stream", "json"])
@pytest.mark.parametrize(
    ("stdout", "stderr", "code"),
    [
        ("", "x" * 300 + " HTTP 429", "provider_quota"),
        ("", "RESOURCE_EXHAUSTED", "provider_quota"),
        ("", "quota exceeded", "provider_quota"),
        ("", "HTTP 401", "provider_auth"),
        ("", "HTTP 403", "provider_auth"),
        ("", "login required", "provider_auth"),
        ("", "authentication failed", "provider_auth"),
        ('{"type":"error","message":"Model abc is not supported"}', "", "unsupported_model"),
        ("", "unexpected CLI failure", "provider_unavailable"),
    ],
)
def test_nonzero_exit_classifies_errors_without_exposing_output(
    monkeypatch, stream, stdout, stderr, code
):
    secret = "fixture-password-do-not-expose"
    if stderr:
        stderr += " " + secret
    else:
        stdout += "\n" + secret

    if stream:
        fake_agy_process(
            monkeypatch,
            f"import sys; sys.stdout.write({stdout!r}); sys.stderr.write({stderr!r}); sys.exit(1)",
        )
        model = AgyCliModel(log=None)
    else:
        monkeypatch.setattr("mach_backend.agy_cli_model.detect_agy_cli", lambda _: "agy.exe")

        def runner(cmd, **_kwargs):
            raise subprocess.CalledProcessError(
                1, cmd, output=stdout.encode(), stderr=stderr.encode()
            )

        model = AgyCliModel(log=None, runner=runner)

    body = {"messages": [{"content": "Yêu cầu dài. " * 15_000}]}
    with pytest.raises(AIError) as error:
        asyncio.run(model("matrix", body, stream=stream))

    assert error.value.code == code
    assert secret not in str(error.value)


def test_stream_timeout_reaps_process_and_reports_provider_timeout(monkeypatch, tmp_path):
    processes = fake_agy_process(monkeypatch, "import time; time.sleep(30)")
    model = AgyCliModel(log=None)

    with pytest.raises(AIError) as error:
        asyncio.run(
            model._run_streaming_subprocess(
                ["agy.exe"],
                stdin_bytes=b"",
                cwd=str(tmp_path),
                env=dict(os.environ),
                timeout=1,
                on_delta=None,
            )
        )

    assert error.value.code == "provider_timeout"
    assert processes[0].returncode is not None


def test_agy_quota_failover_uses_backup_profile_and_cross_family_model(monkeypatch, tmp_path):
    monkeypatch.setattr("mach_backend.agy_cli_model.detect_agy_cli", lambda _: "agy.exe")
    backup_a = tmp_path / "profile-backup-a"
    backup_a.mkdir()
    missing_profile = tmp_path / "does-not-exist"
    monkeypatch.setenv("AGY_BACKUP_PROFILES", f"{missing_profile};{backup_a};{backup_a}")

    seen_calls: list[tuple[str | None, str | None]] = []

    def backup_succeeds_runner(cmd, **kwargs):
        model_used = cmd[cmd.index("--model") + 1] if "--model" in cmd else None
        home_used = kwargs.get("env", {}).get("USERPROFILE")
        seen_calls.append((model_used, home_used))
        if len(seen_calls) == 1:
            raise subprocess.CalledProcessError(1, cmd, output=b"", stderr=b"HTTP 429 quota")
        return SimpleNamespace(returncode=0, stdout=json.dumps({"response": "Backup OK"}).encode())

    model = AgyCliModel(log=None, runner=backup_succeeds_runner, model="gemini-4-hydrogen-medium")
    assert model.backup_profiles == (str(backup_a.resolve()),)
    res = asyncio.run(model("chat", {"messages": [{"role": "user", "content": "Test"}]}))
    assert res["content"] == "Backup OK"
    assert len(seen_calls) == 2
    assert seen_calls[1] == ("gemini-4-hydrogen-medium", str(backup_a.resolve()))

    # Khi hồ sơ chính lẫn dự phòng cùng hết quota Gemini -> tự đổi sang claude-sonnet-5-5-low
    monkeypatch.delenv("AGY_BACKUP_PROFILES", raising=False)
    cross_models: list[str | None] = []

    def cross_model_runner(cmd, **_kwargs):
        chosen = cmd[cmd.index("--model") + 1] if "--model" in cmd else None
        cross_models.append(chosen)
        if chosen == "gemini-4-hydrogen-medium":
            raise subprocess.CalledProcessError(1, cmd, output=b"", stderr=b"RESOURCE_EXHAUSTED")
        return SimpleNamespace(returncode=0, stdout=json.dumps({"response": "Claude OK"}).encode())

    model_cross = AgyCliModel(log=None, runner=cross_model_runner, model="gemini-4-hydrogen-medium")
    res_cross = asyncio.run(
        model_cross("chat", {"messages": [{"role": "user", "content": "Test"}]})
    )
    assert res_cross["content"] == "Claude OK"
    assert res_cross["model"] == "claude-sonnet-5-5-low"
    assert cross_models == ["gemini-4-hydrogen-medium", "claude-sonnet-5-5-low"]

    # Lỗi auth không được nhảy sang model dự phòng
    auth_calls = 0

    def auth_fail_runner(cmd, **_kwargs):
        nonlocal auth_calls
        auth_calls += 1
        raise subprocess.CalledProcessError(1, cmd, output=b"", stderr=b"HTTP 401 unauthorized")

    model_auth = AgyCliModel(log=None, runner=auth_fail_runner, model="gemini-4-hydrogen-medium")
    with pytest.raises(AIError) as auth_err:
        asyncio.run(model_auth("chat", {"messages": [{"role": "user", "content": "Test"}]}))
    assert auth_err.value.code == "provider_auth"
    assert auth_calls == 1
