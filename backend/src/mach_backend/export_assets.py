"""Dùng Chrome/KaTeX cục bộ để trình bày công thức/hình, không dùng Node API hoặc AI."""

import html
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
from collections import OrderedDict
from pathlib import Path
from typing import Any

from mach_backend.ai_contract import AIError

ROOT = Path(__file__).resolve().parents[3]
_DEFAULT_SUBPROCESS_RUN = subprocess.run
_ASSET_CACHE_LOCK = threading.Lock()
_CHROME_RENDER_SEMAPHORE = threading.BoundedSemaphore(2)
_MATH_CACHE: OrderedDict[tuple[str, str, int], str] = OrderedDict()
_FIGURE_CACHE: OrderedDict[tuple[str, str, int], dict[str, Any]] = OrderedDict()
_MAX_MATH_CACHE = 512
_MAX_FIGURE_CACHE = 128
_KATEX_ALIGN_TAG_RE = re.compile(r"\\(begin|end)\{align\*?\}")
_KATEX_GATHER_TAG_RE = re.compile(r"\\(begin|end)\{gather\*?\}")
_KATEX_EQUATION_TAG_RE = re.compile(r"\\(?:begin|end)\{equation\*?\}")


def normalize_latex_for_katex(latex: str) -> str:
    """Chuẩn hóa môi trường display (`align*?`, `gather*?`, `equation*?`) sang dạng KaTeX hỗ trợ."""
    if not isinstance(latex, str):
        return ""
    text = _KATEX_ALIGN_TAG_RE.sub(lambda m: f"\\{m.group(1)}{{aligned}}", latex)
    text = _KATEX_GATHER_TAG_RE.sub(lambda m: f"\\{m.group(1)}{{gathered}}", text)
    if _KATEX_EQUATION_TAG_RE.search(text):
        text = _KATEX_EQUATION_TAG_RE.sub("", text).strip()
    return text


def headless_browser_args(chrome: str) -> list[str]:
    """Giữ stdout và tiến trình xuất khi Edge Windows có lớp tương thích khởi chạy lại."""
    args = [chrome, "--headless"]
    if sys.platform == "win32" and Path(chrome).name.lower() == "msedge.exe":
        args.append("--edge-skip-compat-layer-relaunch")
    return args


def chrome_render_slot() -> threading.BoundedSemaphore:
    """Giới hạn số tiến trình Chrome/Edge xuất bản chạy đồng thời để tránh nghẽn hoặc lỗi 409."""
    return _CHROME_RENDER_SEMAPHORE


def _stderr_snippet(exc: BaseException | None, *, limit: int = 400) -> str:
    raw = getattr(exc, "stderr", None)
    if isinstance(raw, bytes):
        text = raw.decode("utf-8", errors="replace").strip()
    elif isinstance(raw, str):
        text = raw.strip()
    else:
        text = ""
    if not text:
        return ""
    return text[:limit]


def _render_error_diagnostic(
    stage: str,
    kind: str,
    *,
    chrome: str | None = None,
    exc: BaseException | None = None,
    cause: str | None = None,
    attempt: int | None = None,
) -> dict[str, Any]:
    diag: dict[str, Any] = {"stage": stage, "kind": kind}
    if chrome:
        diag["browser"] = Path(chrome).name
    if attempt is not None:
        diag["attempts"] = attempt
    if exc is not None:
        diag["errorType"] = type(exc).__name__
        rc = getattr(exc, "returncode", None)
        if isinstance(rc, int):
            diag["returncode"] = rc
        stderr = _stderr_snippet(exc)
        if stderr:
            diag["stderr"] = stderr
        elif str(exc).strip():
            diag["cause"] = str(exc).strip()[:350]
    if cause and "cause" not in diag:
        diag["cause"] = cause[:350]
    return diag


def _attach_diagnostic(err: AIError, diag: dict[str, Any]) -> AIError:
    err.__dict__["diagnostic"] = diag
    return err


def _cache_get(cache: OrderedDict[Any, Any], key: Any) -> Any:
    with _ASSET_CACHE_LOCK:
        value = cache.get(key)
        if value is not None:
            cache.move_to_end(key)
        return value


def _cache_put(cache: OrderedDict[Any, Any], key: Any, value: Any, limit: int) -> None:
    with _ASSET_CACHE_LOCK:
        cache[key] = value
        cache.move_to_end(key)
        while len(cache) > limit:
            cache.popitem(last=False)


def render_assets(math, figures, chrome):
    if not math and not figures:
        return {"math": {}, "figures": []}
    if not chrome:
        raise AIError(
            "browser_unavailable",
            "Cần Chrome/Edge để xuất công thức hoặc hình. Đặt BROWSER_PATH rồi thử lại.",
        )
    if (
        not isinstance(math, (list, tuple))
        or not isinstance(figures, (list, tuple))
        or len(math) > 1000
        or len(figures) > 100
        or any(not isinstance(x, str) or len(x) > 12000 for x in math)
    ):
        raise AIError("export_limit", "Đề quá nhiều công thức/hình hoặc có công thức quá dài.")
    unique_math = list(dict.fromkeys(math))
    raw_to_norm = {raw: normalize_latex_for_katex(raw) for raw in unique_math}
    norm_math = list(dict.fromkeys(raw_to_norm.values()))
    try:
        data = json.dumps(
            {"math": norm_math, "figures": figures}, ensure_ascii=False, allow_nan=False
        )
    except (TypeError, ValueError):
        raise AIError("export_limit", "Dữ liệu công thức/hình không hợp lệ.") from None
    if len(data) > 2_000_000:
        raise AIError("export_limit", "Dữ liệu công thức/hình quá lớn; tách đề trước khi xuất.")
    module_path = ROOT / "assets/export-render.mjs"
    use_cache = subprocess.run is _DEFAULT_SUBPROCESS_RUN and Path(chrome).is_file()
    render_mtime = (
        max(
            (
                p.stat().st_mtime_ns
                for p in (
                    module_path,
                    ROOT / "geometry.js",
                    ROOT / "function-graph.js",
                )
                if p.is_file()
            ),
            default=0,
        )
        if use_cache
        else 0
    )
    cached_math: dict[str, str] = {}
    missing_math = norm_math
    fig_keys: list[str] = []
    cached_figures: dict[str, dict[str, Any]] = {}
    missing_figures: list[Any] = []
    missing_fig_keys: list[str] = []
    if use_cache:
        missing_math = []
        for latex in norm_math:
            hit = _cache_get(_MATH_CACHE, (chrome, latex, render_mtime))
            if hit is not None:
                cached_math[latex] = hit
            else:
                missing_math.append(latex)
        seen_missing_figs: set[str] = set()
        for spec in figures:
            fig_key = json.dumps(spec, sort_keys=True, ensure_ascii=False, allow_nan=False)
            fig_keys.append(fig_key)
            if fig_key in cached_figures or fig_key in seen_missing_figs:
                continue
            hit = _cache_get(_FIGURE_CACHE, (chrome, fig_key, render_mtime))
            if hit is not None:
                cached_figures[fig_key] = dict(hit)
            else:
                seen_missing_figs.add(fig_key)
                missing_fig_keys.append(fig_key)
                missing_figures.append(spec)
        if not missing_math and not missing_figures:
            return {
                "math": {
                    raw: cached_math[norm]
                    for raw, norm in raw_to_norm.items()
                    if norm in cached_math
                },
                "figures": [dict(cached_figures[key]) for key in fig_keys],
            }
        data = json.dumps(
            {"math": missing_math, "figures": missing_figures},
            ensure_ascii=False,
            allow_nan=False,
        )
    module = module_path.as_uri()
    html_payload = (
        '<!doctype html><meta charset="utf-8"><pre id="input">'
        + html.escape(data)
        + '</pre><pre id="result"></pre><script type="module">'
        + "import {renderExportAssets} from "
        + json.dumps(module)
        + ";"
        + 'try {const input=JSON.parse(document.querySelector("#input").textContent);'
        + "const result=await renderExportAssets(input);"
        + 'document.querySelector("#result").textContent=JSON.stringify(result);}'
        + 'catch(error){document.querySelector("#result").textContent='
        + "JSON.stringify({error:error.message});}</script>"
    )

    def _run_once(*, use_no_sandbox: bool) -> Any:
        with tempfile.TemporaryDirectory(prefix="exam-assets-", ignore_cleanup_errors=True) as temp:
            source = Path(temp) / "render.html"
            source.write_text(html_payload, encoding="utf-8")
            tail_args = [
                "--disable-gpu",
                "--allow-file-access-from-files",
                "--host-resolver-rules=MAP * ~NOTFOUND",
                "--no-proxy-server",
                "--no-first-run",
                "--no-default-browser-check",
                "--user-data-dir=" + str(Path(temp) / "profile"),
                "--virtual-time-budget=5000",
                "--dump-dom",
                source.as_uri(),
            ]
            args = (
                [
                    *headless_browser_args(chrome),
                    "--no-sandbox",
                    "--disable-dev-shm-usage",
                    *tail_args,
                ]
                if use_no_sandbox
                else [*headless_browser_args(chrome), *tail_args]
            )
            with _CHROME_RENDER_SEMAPHORE:
                return subprocess.run(
                    args,
                    capture_output=True,
                    timeout=90,
                    check=True,
                    creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                )

    attempts = 0
    last_exc: BaseException | None = None
    result: Any = None
    try:
        for attempt_idx in range(2):
            attempts = attempt_idx + 1
            use_no_sandbox = attempt_idx == 1 and os.name != "nt"
            try:
                output = _run_once(use_no_sandbox=use_no_sandbox)
            except subprocess.SubprocessError as exc:
                last_exc = exc
                if attempt_idx == 0:
                    continue
                err = _attach_diagnostic(
                    AIError(
                        "export_render_failed",
                        "Chưa dựng được công thức/hình do lỗi trình duyệt cục bộ. "
                        "Nội dung đề được giữ nguyên.",
                        http_status=502,
                    ),
                    _render_error_diagnostic(
                        "render_assets",
                        "browser_render_error",
                        chrome=chrome,
                        exc=exc,
                        attempt=attempts,
                    ),
                )
                raise err from exc
            raw_stdout = output.stdout
            decoded = (
                raw_stdout.decode("utf-8", errors="replace")
                if isinstance(raw_stdout, bytes)
                else str(raw_stdout or "")
            )
            match = re.search(r'<pre id="result">(.*?)</pre>', decoded, re.S)
            raw_json = html.unescape(match[1]).strip() if match else ""
            if not raw_json:
                last_exc = ValueError("empty_render_result")
                if attempt_idx == 0:
                    continue
                err = _attach_diagnostic(
                    AIError(
                        "export_render_failed",
                        "Chưa dựng được công thức/hình trong thời hạn. "
                        "Nội dung đề được giữ nguyên.",
                        http_status=502,
                    ),
                    _render_error_diagnostic(
                        "render_assets",
                        "empty_render_output",
                        chrome=chrome,
                        exc=last_exc,
                        cause="Trình duyệt kết thúc nhưng chưa ghi dữ liệu #result.",
                        attempt=attempts,
                    ),
                )
                raise err from last_exc
            try:
                result = json.loads(raw_json)
            except ValueError as exc:
                last_exc = exc
                if attempt_idx == 0:
                    continue
                err = _attach_diagnostic(
                    AIError(
                        "export_render_failed",
                        "Chưa dựng được công thức/hình: dữ liệu phản hồi không hợp lệ.",
                        http_status=502,
                    ),
                    _render_error_diagnostic(
                        "render_assets",
                        "malformed_render_output",
                        chrome=chrome,
                        exc=exc,
                        attempt=attempts,
                    ),
                )
                raise err from exc
            break

        if (
            not isinstance(result, dict)
            or result.get("error")
            or set(result) != {"math", "figures"}
        ):
            reason = (
                str(result.get("error", "không có kết quả"))[:350]
                if isinstance(result, dict)
                else "Phản hồi dựng công thức/hình phải là một đối tượng."
            )
            is_input_error = isinstance(result, dict) and bool(result.get("error"))
            err = _attach_diagnostic(
                AIError(
                    "export_render_failed",
                    "Chưa dựng được công thức/hình: " + reason,
                    http_status=422 if is_input_error else 502,
                ),
                _render_error_diagnostic(
                    "render_assets",
                    "render_input_error" if is_input_error else "invalid_render_payload",
                    chrome=chrome,
                    cause=reason,
                    attempt=attempts,
                ),
            )
            raise err
        if not use_cache:
            rendered_math = result.get("math")
            rendered_figures = result.get("figures")
            if (
                not isinstance(rendered_math, dict)
                or not isinstance(rendered_figures, list)
                or any(not isinstance(f, dict) for f in rendered_figures)
                or any(not isinstance(v, str) or not v for v in rendered_math.values())
            ):
                err = _attach_diagnostic(
                    AIError(
                        "export_render_failed",
                        "Chưa dựng đủ công thức/hình cho bản xuất.",
                        http_status=502,
                    ),
                    _render_error_diagnostic(
                        "render_assets",
                        "invalid_render_payload",
                        chrome=chrome,
                        cause="Phản hồi công thức/hình rỗng hoặc không hợp lệ.",
                        attempt=attempts,
                    ),
                )
                raise err
            return {
                "math": {
                    raw: rendered_math[norm]
                    for raw, norm in raw_to_norm.items()
                    if norm in rendered_math
                },
                "figures": rendered_figures,
            }
        fresh_math = result.get("math")
        fresh_figures = result.get("figures")
        if (
            not isinstance(fresh_math, dict)
            or not isinstance(fresh_figures, list)
            or any(not isinstance(f, dict) for f in fresh_figures)
            or any(not isinstance(v, str) or not v for v in fresh_math.values())
        ):
            err = _attach_diagnostic(
                AIError(
                    "export_render_failed",
                    "Chưa dựng đủ công thức/hình cho bản xuất.",
                    http_status=502,
                ),
                _render_error_diagnostic(
                    "render_assets",
                    "invalid_render_payload",
                    chrome=chrome,
                    cause="Phản hồi công thức/hình rỗng hoặc không hợp lệ.",
                    attempt=attempts,
                ),
            )
            raise err
        if len(fresh_figures) != len(missing_fig_keys):
            err = _attach_diagnostic(
                AIError(
                    "export_render_failed",
                    "Chưa dựng đủ hình vẽ cho bản xuất.",
                    http_status=502,
                ),
                _render_error_diagnostic(
                    "render_assets",
                    "missing_figures",
                    chrome=chrome,
                    cause=f"Kỳ vọng {len(missing_fig_keys)} hình, nhận {len(fresh_figures)}.",
                    attempt=attempts,
                ),
            )
            raise err
        for latex, mathml in fresh_math.items():
            _cache_put(_MATH_CACHE, (chrome, latex, render_mtime), mathml, _MAX_MATH_CACHE)
        for fig_key, rendered_fig in zip(missing_fig_keys, fresh_figures, strict=True):
            _cache_put(
                _FIGURE_CACHE,
                (chrome, fig_key, render_mtime),
                dict(rendered_fig),
                _MAX_FIGURE_CACHE,
            )
            cached_figures[fig_key] = dict(rendered_fig)
        combined_math = {**cached_math, **fresh_math}
        return {
            "math": {
                raw: combined_math[norm]
                for raw, norm in raw_to_norm.items()
                if norm in combined_math
            },
            "figures": [dict(cached_figures[key]) for key in fig_keys],
        }
    except AIError:
        raise
    except (OSError, subprocess.SubprocessError, ValueError, TypeError) as exc:
        err = _attach_diagnostic(
            AIError(
                "export_render_failed",
                "Chưa dựng được công thức/hình trong thời hạn. Nội dung đề được giữ nguyên.",
                http_status=502,
            ),
            _render_error_diagnostic(
                "render_assets",
                "unexpected_render_error",
                chrome=chrome,
                exc=exc,
                attempt=attempts or 1,
            ),
        )
        raise err from exc
