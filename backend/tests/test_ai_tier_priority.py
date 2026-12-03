"""Kiểm thử chính sách AI một chạm, dùng provider và tệp thực thi giả."""

import asyncio

import pytest

from mach_backend import agy_cli_model as discovery
from mach_backend.ai_contract import AIError
from mach_backend.ai_router import MICRO_TASKS, FixedTaskRouter


def test_all_text_routes_prioritize_agy_and_keep_ollama_last():
    router = FixedTaskRouter(
        {"agy_fast": lambda *_: {}, "custom": lambda *_: {}}, shared_server=True
    )
    for task in MICRO_TASKS:
        if task in {"M01_OCR", "M06_BLIND_SOLVE"}:
            continue
        for preset in ("fast", "standard", "deep"):
            chain = router.candidate_chain(task, time_preset=preset)
            assert chain[0].startswith("agy")
            assert chain[-1] == "ollama"
            assert chain.index("deepseek_chat") < chain.index("gemini_flash")
            assert chain.index("custom") < chain.index("ollama")

    ocr_chain = router.candidate_chain("M01_OCR")
    assert ocr_chain[0].startswith("gemini")
    assert ocr_chain[-1] == "ollama_vision"
    assert not any(
        name.startswith(("agy", "deepseek")) or name in {"custom", "ollama"} for name in ocr_chain
    )


@pytest.mark.parametrize("generator", ["agy_fast", "agy", "gemini_flash"])
def test_blind_solve_never_reuses_gemini_family(generator):
    router = FixedTaskRouter({"agy_fast": lambda *_: {}, "gemini_flash": lambda *_: {}})
    chain = router.candidate_chain("M06_BLIND_SOLVE", generator_family=generator)
    assert not any(name.startswith(("agy", "gemini")) for name in chain)
    with pytest.raises(AIError):
        asyncio.run(router("solve_blind", {}, generator_family=generator))


def test_network_failures_fall_back_in_order():
    attempted = []

    def caller(name):
        async def call(*_):
            attempted.append(name)
            if name != "ollama":
                raise AIError("provider_unavailable", "Kênh thử không khả dụng.")
            return {"content": "{}"}

        return call

    names = ["ollama", "gemini_flash", "deepseek_chat", "agy"]
    result = asyncio.run(
        FixedTaskRouter({name: caller(name) for name in names}, shared_server=True)("chat", {})
    )
    assert attempted == ["agy", "deepseek_chat", "gemini_flash", "ollama"]
    assert result["providerFamily"] == "ollama"


def test_env_path_change_takes_precedence_over_cached_detection(tmp_path, monkeypatch):
    first, second = tmp_path / "first" / "agy.exe", tmp_path / "second" / "agy.exe"
    for exe in (first, second):
        exe.parent.mkdir()
        exe.write_bytes(b"fixture")
    monkeypatch.setattr(discovery, "_AGY_DETECT_CACHE", None)
    monkeypatch.setenv("AGY_CLI_PATH", str(first))
    assert discovery.detect_agy_cli() == str(first.resolve())
    monkeypatch.setenv("AGY_CLI_PATH", '"' + str(second) + '"')
    assert discovery.detect_agy_cli() == str(second.resolve())
    assert discovery.detect_agy_cli('"' + str(first) + '"') == str(first.resolve())


def test_removed_launcher_is_rediscovered_without_restarting(tmp_path, monkeypatch):
    first, second = tmp_path / "old" / "agy.exe", tmp_path / "new" / "agy.exe"
    for exe in (first, second):
        exe.parent.mkdir()
        exe.write_bytes(b"fixture")
    monkeypatch.delenv("AGY_CLI_PATH", raising=False)
    monkeypatch.delenv("ANTIGRAVITY_CLI_PATH", raising=False)
    monkeypatch.setattr(discovery, "_AGY_DETECT_CACHE", (str(first), 0))
    first.unlink()
    monkeypatch.setattr(discovery.shutil, "which", lambda _: str(second))
    assert discovery.detect_agy_cli() == str(second.resolve())
