"""Dùng Chrome/KaTeX cục bộ để trình bày công thức/hình, không dùng Node API hoặc AI."""

import json
import threading
from collections import OrderedDict
from pathlib import Path
from typing import Any

from mach_backend.ai_contract import AIError
from mach_backend.browser_export import render_local_assets

ROOT = Path(__file__).resolve().parents[3]
_DEFAULT_RENDER = render_local_assets
_ASSET_CACHE_LOCK = threading.Lock()
_MATH_CACHE: OrderedDict[tuple[str, str, int], str] = OrderedDict()
_FIGURE_CACHE: OrderedDict[tuple[str, str, int], dict[str, Any]] = OrderedDict()
_MAX_MATH_CACHE = 512
_MAX_FIGURE_CACHE = 128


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
        len(math) > 1000
        or len(figures) > 100
        or any(not isinstance(x, str) or len(x) > 12000 for x in math)
    ):
        raise AIError("export_limit", "Đề quá nhiều công thức/hình hoặc có công thức quá dài.")
    unique_math = list(dict.fromkeys(math))
    data = json.dumps({"math": unique_math, "figures": figures}, ensure_ascii=False)
    if len(data) > 2_000_000:
        raise AIError("export_limit", "Dữ liệu công thức/hình quá lớn; tách đề trước khi xuất.")
    module_path = ROOT / "assets/export-render.mjs"
    use_cache = render_local_assets is _DEFAULT_RENDER and Path(chrome).is_file()
    render_mtime = module_path.stat().st_mtime_ns if use_cache and module_path.is_file() else 0
    cached_math: dict[str, str] = {}
    missing_math = unique_math
    fig_keys: list[str] = []
    cached_figures: dict[str, dict[str, Any]] = {}
    missing_figures: list[Any] = []
    missing_fig_keys: list[str] = []
    if use_cache:
        missing_math = []
        for latex in unique_math:
            hit = _cache_get(_MATH_CACHE, (chrome, latex, render_mtime))
            if hit is not None:
                cached_math[latex] = hit
            else:
                missing_math.append(latex)
        seen_missing_figs: set[str] = set()
        for spec in figures:
            fig_key = json.dumps(spec, sort_keys=True, ensure_ascii=False)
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
                "math": cached_math,
                "figures": [dict(cached_figures[key]) for key in fig_keys],
            }
        data = json.dumps({"math": missing_math, "figures": missing_figures}, ensure_ascii=False)
    result = render_local_assets(chrome, module_path, json.loads(data))
    if (
        not isinstance(result, dict)
        or result.get("error")
        or set(result) != {"math", "figures"}
        or not isinstance(result.get("math"), dict)
        or not isinstance(result.get("figures"), list)
        or set(result["math"]) != set(missing_math)
        or any(not isinstance(value, str) or not value for value in result["math"].values())
        or len(result["figures"]) != len(missing_figures if use_cache else figures)
    ):
        detail = result.get("error") if isinstance(result, dict) else None
        raise AIError(
            "export_render_failed",
            "Chưa dựng đủ công thức/hình cho bản xuất: "
            + str(detail or "kết quả không hợp lệ")[:350],
        )
    if not use_cache:
        return result
    fresh_math = result.get("math") or {}
    fresh_figures = result.get("figures") or []
    if len(fresh_figures) != len(missing_fig_keys):
        raise AIError(
            "export_render_failed",
            "Chưa dựng đủ hình vẽ cho bản xuất.",
        )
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
    return {
        "math": {**cached_math, **fresh_math},
        "figures": [dict(cached_figures[key]) for key in fig_keys],
    }
