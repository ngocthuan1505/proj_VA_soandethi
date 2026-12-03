"""Hồi quy vòng đời browser, dữ liệu kết quả thiếu và caller async."""

import asyncio
import threading
from contextlib import contextmanager
from types import SimpleNamespace

import pytest
from playwright.sync_api import Error

from mach_backend import browser_export, export_assets
from mach_backend.ai_contract import AIError


@pytest.mark.parametrize("system,retries", [("nt", 1), ("posix", 2)])
def test_browser_launch_keeps_sandbox_first_and_retries_only_linux(monkeypatch, system, retries):
    monkeypatch.setattr(browser_export, "os", SimpleNamespace(name=system))
    calls = []
    browser = object()

    def launch(**kwargs):
        calls.append(kwargs)
        if len(calls) == 1:
            raise Error("fixture sandbox unavailable")
        return browser

    chromium = SimpleNamespace(launch=launch)
    if system == "nt":
        with pytest.raises(Error):
            browser_export._launch_browser(chromium, "fixture")
    else:
        assert browser_export._launch_browser(chromium, "fixture") is browser
        assert calls[1]["chromium_sandbox"] is False
    assert len(calls) == retries
    assert calls[0]["chromium_sandbox"] is True
    assert "--host-resolver-rules=MAP * ~NOTFOUND" in calls[0]["args"]


def test_local_page_closes_browser_even_when_render_fails(monkeypatch):
    events = []
    page = SimpleNamespace(
        set_default_timeout=lambda value: events.append("timeout"),
        route=lambda pattern, callback: events.append(callback),
    )
    browser = SimpleNamespace(new_page=lambda: page, close=lambda: events.append("closed"))

    @contextmanager
    def playwright():
        yield SimpleNamespace(chromium=object())

    monkeypatch.setattr(browser_export, "sync_playwright", playwright)
    monkeypatch.setattr(browser_export, "_launch_browser", lambda *_: browser)
    with pytest.raises(ValueError, match="fixture"):
        with browser_export._local_page("fixture"):
            raise ValueError("fixture")
    assert events[-1] == "closed"
    callback = events[1]
    for url, expected in [("https://example.com", "abort"), ("file:///test.js", "allow")]:
        route = SimpleNamespace(
            request=SimpleNamespace(url=url),
            abort=lambda: events.append("abort"),
            continue_=lambda: events.append("allow"),
        )
        callback(route)
        assert events[-1] == expected


def test_async_caller_uses_worker_and_propagates_error():
    async def caller():
        main_thread = threading.get_ident()
        assert browser_export._run(threading.get_ident) != main_thread

        def fail():
            raise AIError("export_failed", "fixture")

        with pytest.raises(AIError):
            browser_export._run(fail)

    asyncio.run(caller())


@pytest.mark.parametrize(
    "result",
    [
        None,
        [],
        {"math": {}, "figures": []},
        {"math": {"x": ""}, "figures": []},
        {"math": {"x": "<math/>"}, "figures": [None]},
        {"math": [], "figures": []},
    ],
)
def test_incomplete_render_is_rejected_and_never_cached(tmp_path, monkeypatch, result):
    browser = tmp_path / "browser.exe"
    browser.touch()
    calls = []

    def render(*args):
        calls.append(args)
        return result

    monkeypatch.setattr(export_assets, "render_local_assets", render)
    monkeypatch.setattr(export_assets, "_DEFAULT_RENDER", render)
    monkeypatch.setattr(export_assets, "_MATH_CACHE", {})
    for _ in range(2):
        with pytest.raises(AIError) as error:
            export_assets.render_assets(["x"], [], str(browser))
        assert error.value.code == "export_render_failed"
    assert len(calls) == 2
    assert not export_assets._MATH_CACHE


def test_real_browser_waits_for_async_render_and_handles_async_caller(tmp_path):
    from mach_backend.local_documents import chrome_path

    chrome = chrome_path()
    if not chrome:
        pytest.skip("Không có Chrome/Edge cục bộ")
    module = tmp_path / "delayed.mjs"
    module.write_text(
        "export async function renderExportAssets(input) {"
        "await new Promise(r => setTimeout(r, 800));"
        "return {math:{x:input.math[0]},figures:[]};}",
        encoding="utf-8",
    )

    async def caller():
        return browser_export.render_local_assets(chrome, module, {"math": ["x"]})

    assert asyncio.run(caller()) == {"math": {"x": "x"}, "figures": []}
