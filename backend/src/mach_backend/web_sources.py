"""Tìm và đọc nguồn web công khai sau khi người dùng đồng ý."""

import asyncio
import ipaddress
import json
import re
import socket
import unicodedata
from dataclasses import dataclass, field
from datetime import UTC, datetime
from html import unescape
from html.parser import HTMLParser
from xml.etree import ElementTree

import httpx
from fastapi import HTTPException

MAX_BODY = 3_000_000
MAX_REDIRECTS = 3
HIDDEN_TAGS = {"head", "script", "style", "nav", "header", "footer", "title"}
BREAK_TAGS = {"p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "article", "section", "li"}


@dataclass(frozen=True)
class SearchConfig:
    provider: str = "bing"
    url: str = ""
    key: str = field(default="", repr=False)


DEFAULT_SEARCH = SearchConfig()


def public_url(raw: str) -> httpx.URL:
    try:
        url = httpx.URL(raw)
    except (ValueError, httpx.InvalidURL):
        raise HTTPException(400, "URL nguồn không hợp lệ.") from None
    if url.scheme not in {"http", "https"} or not url.host or url.userinfo:
        raise HTTPException(400, "URL nguồn không hợp lệ.")
    return url


def _is_public(address: str) -> bool:
    ip = ipaddress.ip_address(address)
    if isinstance(ip, ipaddress.IPv6Address):
        if ip.ipv4_mapped is not None:
            return _is_public(str(ip.ipv4_mapped))
        if ip.scope_id or ip.is_site_local or ip.sixtofour or ip.teredo:
            return False
    return ip.is_global and not (ip.is_multicast or ip.is_reserved)


def _ascii_host_and_netloc(url: httpx.URL) -> tuple[str, str]:
    raw_host = (url.host or "").strip().rstrip(".")
    if not raw_host:
        raise HTTPException(400, "URL nguồn không hợp lệ.")
    if ":" in raw_host:
        ascii_host = raw_host
        netloc_host = f"[{ascii_host}]"
    else:
        try:
            ascii_host = raw_host.encode("idna").decode("ascii")
        except UnicodeError:
            raise HTTPException(400, "URL nguồn không hợp lệ.") from None
        netloc_host = ascii_host
    host_header = f"{netloc_host}:{url.port}" if url.port else netloc_host
    return ascii_host, host_header


def _is_blocked_hostname(host: str) -> bool:
    lowered = host.rstrip(".").casefold()
    return lowered == "localhost" or lowered.endswith(".localhost")


async def _pinned_url(url: httpx.URL) -> httpx.URL:
    ascii_host, _ = _ascii_host_and_netloc(url)
    if _is_blocked_hostname(ascii_host):
        raise HTTPException(400, "Chỉ được mở địa chỉ web công khai.")
    try:
        literal = ipaddress.ip_address(ascii_host)
    except ValueError:
        answers = await asyncio.get_running_loop().getaddrinfo(
            ascii_host, url.port or (443 if url.scheme == "https" else 80), type=socket.SOCK_STREAM
        )
        addresses = [str(answer[4][0]) for answer in answers]
    else:
        addresses = [str(literal)]
    if not addresses or not all(_is_public(address) for address in addresses):
        raise HTTPException(400, "Chỉ được mở địa chỉ web công khai.")
    first_ip = addresses[0]
    pinned_host = f"[{first_ip}]" if ":" in first_ip else first_ip
    return url.copy_with(host=pinned_host)


def _web_client() -> httpx.AsyncClient:
    # Giữ TLS theo tên miền gốc và tránh tái dùng kết nối giữa các tên miền chung IP.
    return httpx.AsyncClient(trust_env=False, limits=httpx.Limits(max_keepalive_connections=0))


async def _fetch(
    url: httpx.URL, *, headers: dict[str, str] | None = None
) -> tuple[httpx.URL, str, bytes]:
    initial_host, _ = _ascii_host_and_netloc(url)
    initial_origin = (url.scheme, initial_host.casefold(), url.port)
    try:
        async with asyncio.timeout(15), _web_client() as client:
            for hop in range(MAX_REDIRECTS + 1):
                ascii_host, host_header = _ascii_host_and_netloc(url)
                pinned = await _pinned_url(url)
                request_headers = {
                    "User-Agent": "Mozilla/5.0 (compatible; ExamWorkspace/2.0)",
                    "Accept-Encoding": "identity",
                    "Host": host_header,
                }
                if (url.scheme, ascii_host.casefold(), url.port) == initial_origin:
                    request_headers.update(headers or {})
                client.cookies.clear()
                # Kết nối thẳng tới IP đã kiểm để DNS không thể đổi đích giữa hai bước.
                async with client.stream(
                    "GET",
                    pinned,
                    headers=request_headers,
                    extensions={"sni_hostname": ascii_host},
                    follow_redirects=False,
                ) as response:
                    if response.has_redirect_location:
                        if hop == MAX_REDIRECTS:
                            break
                        url = public_url(str(url.join(response.headers["Location"])))
                        continue
                    response.raise_for_status()
                    if response.headers.get("content-encoding", "identity").lower() != "identity":
                        raise HTTPException(502, "Nguồn web trả định dạng nén chưa hỗ trợ.")
                    body = bytearray()
                    async for chunk in response.aiter_bytes():
                        if len(body) + len(chunk) > MAX_BODY:
                            raise HTTPException(502, "Trang nguồn quá lớn.")
                        body.extend(chunk)
                    return url, response.headers.get("content-type", ""), bytes(body)
    except httpx.HTTPStatusError as exc:
        raise HTTPException(502, f"Nguồn web trả HTTP {exc.response.status_code}.") from None
    except TimeoutError:
        raise HTTPException(504, "Nguồn web phản hồi quá thời gian chờ.") from None
    except (OSError, httpx.HTTPError, httpx.InvalidURL):
        raise HTTPException(502, "Không kết nối được với nguồn web.") from None
    raise HTTPException(502, "Nguồn web chuyển hướng quá nhiều lần.")


def _clean(text: object) -> str:
    return " ".join(re.sub(r"<[^<>]+>", " ", unescape(str(text or ""))).split())


class _RSSBuilder(ElementTree.TreeBuilder):
    def doctype(self, name: str, pubid: str | None, system: str | None) -> None:
        raise ElementTree.ParseError("RSS không hỗ trợ DTD.")


def _has_xml_dtd(body: bytes) -> bool:
    if re.search(rb"<!(?:DOCTYPE|ENTITY)\b", body, re.I):
        return True
    if body.startswith((b"\xff\xfe", b"\xfe\xff")) or b"\x00" in body[:64]:
        for enc in ("utf-16", "utf-16-le", "utf-16-be"):
            try:
                decoded = body.decode(enc, errors="ignore")
            except LookupError:
                continue
            if re.search(r"<!(?:DOCTYPE|ENTITY)\b", decoded, re.I):
                return True
    return False


def _rss_items(body: bytes) -> list[dict]:
    if _has_xml_dtd(body):
        raise ElementTree.ParseError("RSS không hỗ trợ DTD hoặc ENTITY.")
    root = ElementTree.fromstring(body, parser=ElementTree.XMLParser(target=_RSSBuilder()))
    return [
        {tag: item.findtext(tag, "") for tag in ("title", "link", "description")}
        for item in root.iterfind("channel/item")
    ]


async def search_web(config: SearchConfig, query: str, consent: bool) -> dict:
    if not consent:
        raise HTTPException(400, "Cần đồng ý gửi đoạn tìm kiếm ra web.")
    if not query.strip() or len(query) > 2000:
        raise HTTPException(400, "Nhập đoạn cần tìm, tối đa 2.000 ký tự.")
    provider = config.provider
    headers = {}
    if provider == "bing":
        url = httpx.URL("https://www.bing.com/search", params={"format": "rss", "q": query})
        link_field, snippet_field = "link", "description"
    elif provider == "brave":
        if not config.key:
            raise HTTPException(400, "Chưa nhập khóa tìm kiếm Brave.")
        url = httpx.URL(
            "https://api.search.brave.com/res/v1/web/search", params={"q": query, "count": 6}
        )
        headers = {"X-Subscription-Token": config.key, "Accept": "application/json"}
        link_field, snippet_field = "url", "description"
    elif provider == "searxng":
        if not config.url:
            raise HTTPException(400, "Chưa cấu hình máy chủ tìm kiếm.")
        url = public_url(config.url.rstrip("/") + "/search").copy_merge_params(
            {"format": "json", "q": query}
        )
        link_field, snippet_field = "url", "content"
    else:
        raise HTTPException(400, "Chưa chọn dịch vụ tìm kiếm.")
    _, _, body = await _fetch(url, headers=headers)
    try:
        if provider == "bing":
            items = _rss_items(body)
        else:
            data = json.loads(body)
            items = (data.get("web", {}) if provider == "brave" else data).get("results", [])
            if not isinstance(items, list):
                raise ValueError
    except (AttributeError, ValueError, ElementTree.ParseError):
        raise HTTPException(502, "Dịch vụ tìm kiếm trả dữ liệu không hợp lệ.") from None
    results = []
    for item in items[:8]:
        if not isinstance(item, dict) or not isinstance(item.get(link_field), str):
            continue
        try:
            link = public_url(item[link_field].strip())
        except HTTPException:
            continue
        link_host = (link.host or "").strip().rstrip(".")
        if not link_host or _is_blocked_hostname(link_host):
            continue
        try:
            is_non_public_ip = not _is_public(link_host)
        except ValueError:
            is_non_public_ip = False
        if is_non_public_ip:
            continue
        results.append(
            {
                "title": unicodedata.normalize("NFC", _clean(item.get("title"))),
                "url": str(link),
                "snippet": unicodedata.normalize("NFC", _clean(item.get(snippet_field))),
            }
        )
    return {
        "provider": provider,
        "at": datetime.now(UTC).isoformat(),
        "query": query,
        "results": results,
    }


class _PageText(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.hidden: list[str] = []
        self.title: list[str] = []
        self.text: list[str] = []

    def _pop_hidden_tag(self, tag: str) -> None:
        for idx in range(len(self.hidden) - 1, -1, -1):
            if self.hidden[idx] == tag:
                del self.hidden[idx:]
                return

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag = tag.lower()
        if tag == "body":
            self._pop_hidden_tag("head")
            self._pop_hidden_tag("title")
        elif tag in HIDDEN_TAGS:
            self.hidden.append(tag)
        elif tag == "br" and not self.hidden:
            self.text.append("\n")

    def handle_endtag(self, tag: str) -> None:
        tag = tag.lower()
        if tag in self.hidden:
            self._pop_hidden_tag(tag)
        elif tag in BREAK_TAGS and not self.hidden:
            self.text.append("\n")

    def handle_data(self, data: str) -> None:
        if not self.hidden:
            self.text.append(data)
        elif self.hidden[-1] == "title":
            self.title.append(data)


async def read_web(raw_url: str, consent: bool) -> dict:
    if not consent:
        raise HTTPException(400, "Cần xác nhận mở nguồn web.")
    url, content_type, body = await _fetch(public_url(raw_url.strip()))
    media_type = content_type.partition(";")[0].strip().lower()
    title = url.host
    text = httpx.Response(200, headers={"content-type": content_type}, content=body).text
    if media_type in {"text/html", "application/xhtml+xml"}:
        page = _PageText()
        try:
            page.feed(text)
            page.close()
        except (AssertionError, ValueError):
            raise HTTPException(502, "Nguồn web trả HTML không hợp lệ.") from None
        title = " ".join("".join(page.title).split()) or title
        text = "".join(page.text)
    elif media_type != "text/plain":
        raise HTTPException(415, "Nguồn chưa hỗ trợ đọc văn bản. Dùng nhập PDF hoặc dán đoạn.")
    title = unicodedata.normalize("NFC", str(title or ""))
    text = unicodedata.normalize(
        "NFC", "\n".join(filter(None, (" ".join(line.split()) for line in text.splitlines())))
    )[:50000]
    if not text:
        raise HTTPException(502, "Trang không có văn bản đọc được.")
    return {
        "url": str(url),
        "title": title,
        "text": text,
        "fetchedAt": datetime.now(UTC).isoformat(),
    }
