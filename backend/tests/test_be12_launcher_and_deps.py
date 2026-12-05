"""Kiểm thử BE12: vá L05 ở mo-app-local.py, bật app sạch và độ bền của web_sources.py."""

from __future__ import annotations

import asyncio
import importlib.util
import json
import shutil
import socket
from pathlib import Path
from types import SimpleNamespace
from urllib.parse import urlsplit

import httpx
from fastapi.testclient import TestClient

from mach_backend import web_sources
from mach_backend.local_workspace import create_app

ROOT = Path(__file__).resolve().parents[2]
ORIGIN = {"Origin": "http://testserver"}
PUBLIC_IP = "93.184.216.34"


def _load_launcher():
    path = ROOT / "scripts" / "mo-app-local.py"
    spec = importlib.util.spec_from_file_location("be12_mo_app_local", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _install_mock_web(monkeypatch, handler):
    async def resolve(_loop, _host, port, **_kwargs):
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (PUBLIC_IP, port))]

    monkeypatch.setattr(asyncio.BaseEventLoop, "getaddrinfo", resolve)
    monkeypatch.setattr(
        web_sources,
        "_web_client",
        lambda: httpx.AsyncClient(transport=httpx.MockTransport(handler), trust_env=False),
    )


def test_be12_priority_ui_files_match_active_index_html_stylesheets():
    launcher = _load_launcher()
    priority = tuple(launcher.PRIORITY_UI_FILES)
    assert "style.css" not in priority
    assert "assets/usability.css" not in priority
    for active_css in ("assets/tokens.css", "assets/layout.css", "assets/paper.css"):
        assert active_css in priority
        assert (ROOT / active_css).is_file()

    index_html = (ROOT / "index.html").read_text(encoding="utf-8")
    for active_css in ("assets/tokens.css", "assets/layout.css", "assets/paper.css"):
        assert f'href="{active_css}"' in index_html


def test_be12_windows_venv_recognizes_only_recorded_parent(monkeypatch):
    launcher = _load_launcher()
    monkeypatch.setattr(launcher.sys, "platform", "win32")
    monkeypatch.setattr(launcher.subprocess, "check_output", lambda *_, **__: "700")
    assert launcher.matches_recorded_process(900, 700)
    assert launcher.matches_recorded_process(700, 700)
    assert not launcher.matches_recorded_process(900, 800)
    assert not launcher.matches_recorded_process(900, None)
    monkeypatch.setattr(launcher.subprocess, "check_output", lambda *_, **__: "")
    assert not launcher.matches_recorded_process(900, 700)


def test_be12_expected_asset_markers_and_verify_served_ui_against_live_app(tmp_path, monkeypatch):
    launcher = _load_launcher()
    markers = launcher.expected_asset_markers(ROOT)
    assert any(m.startswith("/assets/tokens.css?v=") for m in markers)
    assert any(m.startswith("/assets/layout.css?v=") for m in markers)
    assert any(m.startswith("/assets/paper.css?v=") for m in markers)
    assert all("style.css" not in m and "usability.css" not in m for m in markers)

    app = create_app(tmp_path / "ws")
    with TestClient(app, headers=ORIGIN) as client:
        launch_url = launcher.build_launch_url("http://testserver", ROOT)
        parsed = urlsplit(launch_url)
        target = f"{parsed.path or '/'}?{parsed.query}"
        resp = client.get(target)
        assert resp.status_code == 200
        live_html = resp.text
        for marker in markers:
            assert marker in live_html, f"Thiếu marker trong HTML sống: {marker}"

        monkeypatch.setattr(
            launcher,
            "read_text",
            lambda url: client.get(f"{urlsplit(url).path or '/'}?{urlsplit(url).query}").text,
        )
        ok, reason = launcher.verify_served_ui("http://testserver", ROOT)
        assert ok is True
        assert reason == "OK"

        # Phát hiện bản cũ khi server không trả đủ marker hiện hành
        monkeypatch.setattr(launcher, "read_text", lambda _url: "<html><body>old</body></html>")
        stale_ok, stale_reason = launcher.verify_served_ui("http://testserver", ROOT)
        assert stale_ok is False
        assert "Server đang phục vụ bản cũ" in stale_reason


def test_be12_clean_cold_start_and_reuse_without_false_stale_warning(tmp_path, monkeypatch, capsys):
    launcher = _load_launcher()
    repo = tmp_path / "repo"
    (repo / "assets").mkdir(parents=True)
    (repo / "backend" / "src" / "mach_backend").mkdir(parents=True)
    (repo / "index.html").write_text(
        "<!doctype html><html><head>"
        '<link rel="stylesheet" href="assets/tokens.css">'
        '<link rel="stylesheet" href="assets/layout.css">'
        '<link rel="stylesheet" href="assets/paper.css">'
        '</head><body><script type="module" src="app.js"></script></body></html>',
        encoding="utf-8",
    )
    (repo / "assets" / "tokens.css").write_text(":root{--ok:1;}", encoding="utf-8")
    (repo / "assets" / "layout.css").write_text("body{margin:0;}", encoding="utf-8")
    (repo / "assets" / "paper.css").write_text(".paper{background:#fff;}", encoding="utf-8")
    (repo / "app.js").write_text("export const ready = true;", encoding="utf-8")
    (repo / "backend" / "src" / "mach_backend" / "__init__.py").write_text("", encoding="utf-8")

    # Dữ liệu runtime cũ còn sót từ phiên tắt đột ngột không cản khởi động lạnh
    runtime_dir = repo / ".runtime" / "demo-local"
    runtime_dir.mkdir(parents=True)
    (runtime_dir / "app.pid").write_text("999999", encoding="utf-8")
    (runtime_dir / "app.meta.json").write_text("{broken", encoding="utf-8")

    from mach_backend.local_workspace import ui_entry

    served_html = ui_entry(repo)
    monkeypatch.setattr(launcher, "ROOT", repo)
    monkeypatch.setattr(launcher, "RUNTIME", runtime_dir)
    monkeypatch.setattr(shutil, "which", lambda _cmd: None)
    monkeypatch.delenv("OLLAMA_EXE", raising=False)
    monkeypatch.delenv("MACH_MODEL", raising=False)

    # Giả lập cổng 4182 trống ở lần mở đầu -> khởi động server mới -> xác minh UI sống OK
    server_up = {"ready": False}
    started = []
    opened = []

    def fake_read(url):
        if url.endswith("/api/status"):
            return {"localPoC": True} if server_up["ready"] else None
        return None

    def fake_start(args, name, env):
        started.append((args, name, env))
        (runtime_dir / f"{name}.pid").write_text("4242", encoding="utf-8")
        return SimpleNamespace(pid=4242)

    def fake_wait(url, _proc):
        assert url.endswith("/api/status")
        server_up["ready"] = True
        return {"localPoC": True}

    monkeypatch.setattr(launcher, "read", fake_read)
    monkeypatch.setattr(
        launcher, "read_text", lambda _url: served_html if server_up["ready"] else None
    )
    monkeypatch.setattr(launcher, "start", fake_start)
    monkeypatch.setattr(launcher, "wait", fake_wait)
    monkeypatch.setattr(launcher.webbrowser, "open", opened.append)

    launcher.main()
    out_first = capsys.readouterr().out
    assert "Cảnh báo xác minh UI" not in out_first
    assert len(started) == 1
    assert "mach_backend.local_workspace:app" in started[0][0]
    meta = json.loads((runtime_dir / "app.meta.json").read_text(encoding="utf-8"))
    assert meta["pid"] == 4242
    assert meta["uiVersion"] == launcher.compute_ui_version(repo)
    assert meta["backendVersion"] == launcher.compute_backend_version(repo)
    assert len(opened) == 1

    # Lần gọi thứ 2: server đang sống khớp marker -> tái sử dụng sạch, không diệt/bật lại
    monkeypatch.setattr(launcher, "find_listening_pid", lambda _port=launcher.PORT: 4242)
    monkeypatch.setattr(
        launcher,
        "start",
        lambda *_a, **_kw: (_ for _ in ()).throw(
            AssertionError("Không được khởi động lại server sạch")
        ),
    )
    launcher.main()
    out_second = capsys.readouterr().out
    assert "Đang dùng server hiện hành" in out_second
    assert len(opened) == 2

    # Lần 3 với open_browser=False (--no-browser): dùng lại server, không mở tab mới
    launcher.main(open_browser=False)
    assert len(opened) == 2

    # Khi shortcut chạy bằng pythonw.exe nhưng cùng thư mục có python.exe -> chọn python.exe
    fake_venv = tmp_path / "venv" / "Scripts"
    fake_venv.mkdir(parents=True)
    fake_py = fake_venv / "python.exe"
    fake_pyw = fake_venv / "pythonw.exe"
    fake_py.write_text("", encoding="utf-8")
    fake_pyw.write_text("", encoding="utf-8")
    monkeypatch.setattr(launcher.sys, "executable", str(fake_pyw))
    assert Path(launcher._resolve_server_python()) == fake_py


def test_be12_web_sources_search_resilience_on_rss_and_json_format_changes(tmp_path, monkeypatch):
    app = create_app(tmp_path / "ws-search")
    with TestClient(app, headers=ORIGIN) as client:
        # 1. Bing RSS bị đổi sang trang HTML hoặc XML hỏng -> 502 rõ ràng, không 500
        for bad_rss in (
            "<!doctype html><html><head><meta charset='utf-8'></head>"
            "<body>Blocked<br></body></html>",
            "<rss><channel><item><title>Thiếu thẻ đóng</channel></rss>",
        ):
            _install_mock_web(
                monkeypatch,
                lambda _req, body=bad_rss: httpx.Response(
                    200,
                    headers={"content-type": "text/html"},
                    text=body,
                ),
            )
            res_html = client.post("/api/search", json={"query": "toan 12", "consent": True})
            assert res_html.status_code == 502
            assert "không hợp lệ" in res_html.json()["error"]

        # 2. RSS chứa <!DOCTYPE ...> bị chặn parser XML an toàn -> 502
        _install_mock_web(
            monkeypatch,
            lambda _req: httpx.Response(
                200,
                text="<!DOCTYPE rss><rss><channel><item><title>x</title></item></channel></rss>",
            ),
        )
        res_dtd = client.post("/api/search", json={"query": "toan 12", "consent": True})
        assert res_dtd.status_code == 502

        # 3. RSS XML đổi cấu trúc (Atom/thiếu channel) hoặc link không phải http(s) -> 200 rỗng
        for changed_rss in (
            "<feed><entry><title>Atom</title></entry></feed>",
            (
                "<rss><channel>"
                "<item><title>Bad</title><link>javascript:alert(1)</link></item>"
                "<item><title>Data</title><link>data:text/plain,abc</link></item>"
                "</channel></rss>"
            ),
        ):
            _install_mock_web(
                monkeypatch,
                lambda _req, body=changed_rss: httpx.Response(200, text=body),
            )
            res_empty = client.post("/api/search", json={"query": "toan 12", "consent": True})
            assert res_empty.status_code == 200
            assert res_empty.json()["results"] == []

        # 4. Brave/SearXNG đổi schema JSON (list / null / thiếu results list) -> 502
        cfg = client.post(
            "/api/config",
            json={
                "saveLocally": False,
                "search": {"provider": "brave", "key": "fixture-brave-key"},
            },
        )
        assert cfg.status_code == 200
        bad_payloads = ("[]", '{"web": null}', '{"web": {"results": "not-a-list"}}', "{broken")
        for bad_json in bad_payloads:
            _install_mock_web(
                monkeypatch,
                lambda _req, body=bad_json: httpx.Response(200, text=body),
            )
            res_drift = client.post("/api/search", json={"query": "vat li", "consent": True})
            assert res_drift.status_code == 502


def test_be12_web_sources_read_web_resilience_502_415_504(tmp_path, monkeypatch):
    app = create_app(tmp_path / "ws-read")
    with TestClient(app, headers=ORIGIN) as client:
        # 1. Định dạng không phải text/html hay text/plain -> 415
        for content_type in ("application/json", "application/pdf", "application/octet-stream"):
            _install_mock_web(
                monkeypatch,
                lambda _req, ct=content_type: httpx.Response(
                    200, headers={"content-type": ct}, content=b"{}"
                ),
            )
            res_415 = client.post(
                "/api/read-web", json={"url": "https://source.example/doc", "consent": True}
            )
            assert res_415.status_code == 415

        # 2. Trang chỉ có JS/thẻ ẩn (không có văn bản đọc được) -> 502
        _install_mock_web(
            monkeypatch,
            lambda _req: httpx.Response(
                200,
                headers={"content-type": "text/html; charset=utf-8"},
                text=(
                    "<html><head><title>SPA</title></head>"
                    "<body><script>boot()</script><nav>Menu</nav></body></html>"
                ),
            ),
        )
        res_empty = client.post(
            "/api/read-web", json={"url": "https://source.example/spa", "consent": True}
        )
        assert res_empty.status_code == 502
        assert "không có văn bản" in res_empty.json()["error"]

        # 3. Upstream trả HTTP 503 hoặc nén không hỗ trợ -> 502
        _install_mock_web(monkeypatch, lambda _req: httpx.Response(503, text="Service Unavailable"))
        res_503 = client.post(
            "/api/read-web", json={"url": "https://source.example/down", "consent": True}
        )
        assert res_503.status_code == 502

        _install_mock_web(
            monkeypatch,
            lambda _req: httpx.Response(
                200,
                headers={"content-type": "text/html", "content-encoding": "br"},
                content=b"compressed",
            ),
        )
        res_enc = client.post(
            "/api/read-web", json={"url": "https://source.example/br", "consent": True}
        )
        assert res_enc.status_code == 502

        # 4. Quá thời gian chờ -> 504
        def raise_timeout(_req):
            raise TimeoutError("upstream timeout")

        _install_mock_web(monkeypatch, raise_timeout)
        res_504 = client.post(
            "/api/read-web", json={"url": "https://source.example/slow", "consent": True}
        )
        assert res_504.status_code == 504
        assert "quá thời gian chờ" in res_504.json()["error"]
