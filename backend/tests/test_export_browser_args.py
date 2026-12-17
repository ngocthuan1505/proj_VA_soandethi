"""Chặn hồi quy Edge Windows tự relaunch làm mất stdout/PDF của tiến trình xuất."""

from types import SimpleNamespace

import pytest

from mach_backend import export_assets


@pytest.mark.parametrize(
    ("platform", "browser", "edge_flag"),
    [
        ("win32", "C:/Edge/msedge.exe", True),
        ("win32", "C:/Edge/MSEDGE.EXE", True),
        ("win32", "C:/Chrome/chrome.exe", False),
        ("linux", "/usr/bin/chromium", False),
        ("linux", "/usr/bin/msedge", False),
    ],
)
def test_headless_args_keep_edge_output_without_changing_other_browsers(
    monkeypatch, platform, browser, edge_flag
):
    monkeypatch.setattr(export_assets.sys, "platform", platform)
    expected = [browser, "--headless"]
    if edge_flag:
        expected.append("--edge-skip-compat-layer-relaunch")
    assert export_assets.headless_browser_args(browser) == expected


def test_asset_renderer_passes_edge_relaunch_guard_to_subprocess(monkeypatch):
    calls = []

    def run(args, **kwargs):
        calls.append((args, kwargs))
        return SimpleNamespace(stdout=b'<pre id="result">{"math":{},"figures":[]}</pre>')

    monkeypatch.setattr(export_assets.sys, "platform", "win32")
    monkeypatch.setattr(export_assets.subprocess, "run", run)
    export_assets.render_assets(["x"], [], "C:/Edge/msedge.exe")
    assert len(calls) == 1
    args, kwargs = calls[0]
    assert "--edge-skip-compat-layer-relaunch" in args
    assert "--no-sandbox" not in args
    assert "--host-resolver-rules=MAP * ~NOTFOUND" in args
    assert kwargs["timeout"] == 90
    assert kwargs["check"] is True


@pytest.mark.parametrize("payload", [b"[1]", b'"wrong"', b"42", b"true", b"null"])
def test_renderer_rejects_non_object_result_without_attribute_error(monkeypatch, payload):
    from mach_backend.ai_contract import AIError

    monkeypatch.setattr(
        export_assets.subprocess,
        "run",
        lambda *_args, **_kwargs: SimpleNamespace(
            stdout=b'<pre id="result">' + payload + b"</pre>"
        ),
    )
    with pytest.raises(AIError) as caught:
        export_assets.render_assets(["x"], [], "fixture-browser")
    assert caught.value.code == "export_render_failed"
    assert caught.value.http_status == 502
    assert caught.value.diagnostic["kind"] == "invalid_render_payload"
