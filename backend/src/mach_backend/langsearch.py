"""Tìm nguồn bằng LangSearch; khóa chỉ tồn tại trên backend."""

import asyncio
import hashlib
import time
import unicodedata
from collections import OrderedDict

import httpx
from fastapi import HTTPException

from mach_backend.ai_safety import load_local_secrets_env
from mach_backend.web_sources import _is_public, public_url

_cache: OrderedDict[str, tuple[float, list[dict]]] = OrderedDict()
_pending: dict[str, asyncio.Task] = {}
SEARCH_TIMEOUT_SECONDS = 180


async def search_langsearch(query: str) -> list[dict]:
    key = load_local_secrets_env().get("langsearchApiKey", "")
    if not key:
        raise HTTPException(503, "Chưa cấu hình LANGSEARCH_API_KEY trên máy backend.")
    if not isinstance(query, str):
        raise HTTPException(400, "Nhập đoạn cần tìm, tối đa 2.000 ký tự.")
    query = " ".join(unicodedata.normalize("NFC", query).split())
    if not query or len(query) > 2000:
        raise HTTPException(400, "Nhập đoạn cần tìm, tối đa 2.000 ký tự.")
    cache_key = hashlib.sha256((key + "\0" + query.casefold()).encode()).hexdigest()
    cached = _cache.get(cache_key)
    if cached and cached[0] > time.monotonic():
        _cache.move_to_end(cache_key)
        return [dict(item) for item in cached[1]]
    task = _pending.get(cache_key)
    if task is None or task.get_loop() is not asyncio.get_running_loop():

        async def fetch():
            try:
                results = await asyncio.wait_for(
                    _request_langsearch(query, key), timeout=SEARCH_TIMEOUT_SECONDS
                )
            except TimeoutError:
                raise HTTPException(
                    504, "Tìm tài liệu đã quá 180 giây. Vui lòng thử lại."
                ) from None
            _cache[cache_key] = (time.monotonic() + (300 if results else 30), results)
            _cache.move_to_end(cache_key)
            while len(_cache) > 128:
                _cache.popitem(last=False)
            return results

        task = asyncio.create_task(fetch())
        _pending[cache_key] = task

        def done(completed):
            if _pending.get(cache_key) is completed:
                _pending.pop(cache_key, None)
            if not completed.cancelled():
                completed.exception()  # Thu nhận lỗi kể cả khi người gọi đã rời trang.

        task.add_done_callback(done)
    return [dict(item) for item in await asyncio.shield(task)]


async def _request_langsearch(query: str, key: str) -> list[dict]:
    timeout = httpx.Timeout(SEARCH_TIMEOUT_SECONDS, connect=min(5.0, float(SEARCH_TIMEOUT_SECONDS)))
    try:
        async with httpx.AsyncClient(timeout=timeout, trust_env=False) as client:
            response = await client.post(
                "https://api.langsearch.com/v1/web-search",
                headers={"Authorization": f"Bearer {key}"},
                json={"query": query, "count": 30},
            )
        if response.status_code in (401, 403):
            raise HTTPException(
                503, "LangSearch từ chối khóa hoặc quyền truy cập. Quản trị viên cần kiểm tra khóa."
            )
        if response.status_code == 429:
            raise HTTPException(
                503, "LangSearch đang giới hạn lượt tìm kiếm. Vui lòng thử lại sau."
            )
        response.raise_for_status()
        payload = response.json()
        if not isinstance(payload, dict) or str(payload.get("code")) != "200":
            raise ValueError("LangSearch rejected request")
        data_obj = payload.get("data")
        web_pages = data_obj.get("webPages") if isinstance(data_obj, dict) else None
        pages = web_pages.get("value", []) if isinstance(web_pages, dict) else None
        if not isinstance(pages, list):
            raise ValueError("Invalid search response")
    except (httpx.HTTPError, ValueError, TypeError, AttributeError):
        raise HTTPException(
            502, "Chưa nhận được kết quả hợp lệ từ LangSearch. Vui lòng thử lại."
        ) from None
    results = {}
    for page in pages[:30]:
        if not isinstance(page, dict):
            continue
        try:
            target = public_url(str(page.get("url", "")))
            host = (target.host or "").rstrip(".").casefold()
            if host == "localhost" or host.endswith(".localhost"):
                continue
            try:
                is_non_public_ip = not _is_public(host)
            except ValueError:
                is_non_public_ip = False
            if is_non_public_ip:
                continue
            url = str(target).split("#")[0]
        except (HTTPException, ValueError):
            continue
        title = unicodedata.normalize("NFC", str(page.get("name") or "").strip())[:300]
        if not title:
            continue
        snippet = unicodedata.normalize(
            "NFC", str(page.get("snippet") or page.get("text") or page.get("summary") or "")
        )[:1000]
        results[url] = {
            "title": title,
            "url": url,
            "snippet": snippet,
        }
    return list(results.values())
