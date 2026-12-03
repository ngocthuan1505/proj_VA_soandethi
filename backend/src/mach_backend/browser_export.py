"""Điều khiển browser cục bộ; chờ tác vụ thật và đóng browser trước khi dọn profile."""

import asyncio
import os
import threading
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from pathlib import Path

from playwright.sync_api import Error, sync_playwright

from mach_backend.ai_contract import AIError

_SLOTS = threading.BoundedSemaphore(2)
_TIMEOUT_MS = 90_000


def _launch_browser(chromium, chrome):
    kwargs = {
        "executable_path": chrome,
        "headless": True,
        "chromium_sandbox": True,
        "timeout": _TIMEOUT_MS,
        "args": [
            "--allow-file-access-from-files",
            "--host-resolver-rules=MAP * ~NOTFOUND",
            "--no-proxy-server",
        ],
    }
    try:
        return chromium.launch(**kwargs)
    except Error:
        if os.name == "nt":
            raise
        # Giữ tương thích container Linux vốn đã có nhánh --no-sandbox.
        return chromium.launch(**{**kwargs, "chromium_sandbox": False})


@contextmanager
def _local_page(chrome):
    with _SLOTS, sync_playwright() as playwright:
        browser = _launch_browser(playwright.chromium, chrome)
        try:
            page = browser.new_page()
            page.set_default_timeout(_TIMEOUT_MS)
            # Các module/ảnh của bản xuất phải là file cục bộ hoặc data/blob URL.
            page.route(
                "**/*",
                lambda route: (
                    route.abort()
                    if route.request.url.startswith(("http://", "https://", "ws://", "wss://"))
                    else route.continue_()
                ),
            )
            yield page
        finally:
            browser.close()


def _run(work):
    # Một số caller đang trong coroutine FastAPI; sync Playwright cần thread riêng.
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        return work()
    with ThreadPoolExecutor(max_workers=1, thread_name_prefix="export-browser") as pool:
        return pool.submit(work).result()


def render_local_assets(chrome, module: Path, payload):
    def work():
        try:
            with _local_page(chrome) as page:
                page.goto(module.as_uri(), wait_until="load")
                return page.evaluate(
                    """async ({moduleUrl,input}) => Promise.race([
                        import(moduleUrl).then(m => m.renderExportAssets(input)),
                        new Promise((_,reject) => setTimeout(() =>
                            reject(new Error('Quá thời hạn dựng công thức/hình.')), 90000))
                    ])""",
                    {"moduleUrl": module.as_uri(), "input": payload},
                )
        except (Error, OSError) as error:
            raise AIError(
                "export_render_failed",
                "Chưa dựng được công thức/hình: " + str(error).split("Call log:")[0][:350],
            ) from None

    return _run(work)


def print_local_pdf(chrome, source: Path, target: Path):
    def work():
        try:
            with _local_page(chrome) as page:
                page.goto(source.resolve().as_uri(), wait_until="load")
                page.evaluate("() => document.fonts.ready.then(() => true)")
                page.pdf(
                    path=str(target.resolve()),
                    prefer_css_page_size=True,
                    print_background=True,
                    display_header_footer=False,
                )
        except (Error, OSError):
            raise AIError(
                "export_failed", "Chưa tạo được PDF. Hãy thử lại hoặc xuất HTML."
            ) from None

    return _run(work)
