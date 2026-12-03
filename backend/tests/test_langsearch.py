import asyncio

import httpx
import pytest
from fastapi import HTTPException

from mach_backend import langsearch


@pytest.fixture(autouse=True)
def reset_search_cache():
    langsearch._cache.clear()
    langsearch._pending.clear()
    yield
    langsearch._cache.clear()
    langsearch._pending.clear()


def test_cache_coalesces_requests_and_returns_independent_copies(monkeypatch):
    monkeypatch.setattr(
        langsearch, "load_local_secrets_env", lambda: {"langsearchApiKey": "fixture"}
    )
    calls = []

    async def request(query, key):
        calls.append(query)
        await asyncio.sleep(0)
        return [{"title": "Toán", "url": "https://example.com/book"}]

    monkeypatch.setattr(langsearch, "_request_langsearch", request)

    async def run():
        a, b = await asyncio.gather(
            langsearch.search_langsearch("Toán 11"), langsearch.search_langsearch("Toán  11")
        )
        a[0]["title"] = "changed"
        assert b[0]["title"] == "Toán"
        assert (await langsearch.search_langsearch("toán 11"))[0]["title"] == "Toán"

    asyncio.run(run())
    assert len(calls) == 1


def test_expiry_key_change_and_failure_not_cached(monkeypatch):
    secrets = {"langsearchApiKey": "one"}
    monkeypatch.setattr(langsearch, "load_local_secrets_env", lambda: secrets)
    clock = [0]
    monkeypatch.setattr(langsearch.time, "monotonic", lambda: clock[0])
    calls = []

    async def request(query, key):
        calls.append(key)
        if query == "fail":
            raise HTTPException(502, "fixture")
        return [{"title": "Toán"}]

    monkeypatch.setattr(langsearch, "_request_langsearch", request)

    async def run():
        await langsearch.search_langsearch("Toán")
        clock[0] = 301
        await langsearch.search_langsearch("Toán")
        secrets["langsearchApiKey"] = "two"
        await langsearch.search_langsearch("Toán")
        for _ in range(2):
            with pytest.raises(HTTPException):
                await langsearch.search_langsearch("fail")

    asyncio.run(run())
    assert calls == ["one", "one", "two", "two", "two"]


def test_search_contract_and_public_urls(monkeypatch):
    monkeypatch.setattr(
        langsearch, "load_local_secrets_env", lambda: {"langsearchApiKey": "fixture"}
    )
    original = httpx.AsyncClient

    def handle(request):
        assert request.url == "https://api.langsearch.com/v1/web-search"
        assert request.headers["Authorization"] == "Bearer fixture"
        return httpx.Response(
            200,
            json={
                "code": 200,
                "data": {
                    "webPages": {
                        "value": [
                            {
                                "name": "SGK Toán 11",
                                "url": "https://example.com/book.pdf",
                                "text": "Nội dung",
                            },
                            {"name": "private", "url": "http://127.0.0.1/book"},
                        ]
                    }
                },
            },
        )

    monkeypatch.setattr(
        langsearch.httpx,
        "AsyncClient",
        lambda **kw: original(transport=httpx.MockTransport(handle), **kw),
    )
    results = asyncio.run(langsearch.search_langsearch("SGK Toán 11"))
    assert len(results) == 1
    assert results[0]["snippet"] == "Nội dung"


def test_missing_key_is_actionable(monkeypatch):
    monkeypatch.setattr(langsearch, "load_local_secrets_env", lambda: {})
    with pytest.raises(HTTPException) as error:
        asyncio.run(langsearch.search_langsearch("SGK"))
    assert error.value.status_code == 503
    assert "LANGSEARCH_API_KEY" in error.value.detail


def test_total_timeout_is_not_cached(monkeypatch):
    monkeypatch.setattr(
        langsearch, "load_local_secrets_env", lambda: {"langsearchApiKey": "fixture"}
    )
    monkeypatch.setattr(langsearch, "SEARCH_TIMEOUT_SECONDS", 0.01)

    async def slow(*args):
        await asyncio.sleep(1)

    monkeypatch.setattr(langsearch, "_request_langsearch", slow)
    with pytest.raises(HTTPException) as error:
        asyncio.run(langsearch.search_langsearch("timeout"))
    assert error.value.status_code == 504
    assert not langsearch._cache
