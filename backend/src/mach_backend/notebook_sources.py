"""Đọc link nguồn công khai cho sổ học liệu của đề (web, YouTube phụ đề, Google Docs/Drive)."""

from __future__ import annotations

import asyncio
import base64
import html
import json
import re
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlencode
from xml.etree import ElementTree

import httpx
from fastapi import HTTPException
from pydantic import BaseModel, Field, StrictBool

from mach_backend.local_documents import extract_text, pdf_pages
from mach_backend.web_sources import _fetch, _PageText, public_url

MAX_SOURCE_CHARS = 100_000
MAX_CAPTION_BYTES = 2 * 1024 * 1024
_YOUTUBE_CAPTION_ROOT_HOSTS = ("youtube.com", "googlevideo.com")


class NotebookSourceRequest(BaseModel):
    """Payload yêu cầu nhập nguồn từ đường dẫn công khai."""

    url: str = Field(min_length=8, max_length=8192)
    consent: StrictBool = False


def _youtube_id(url: httpx.URL) -> str | None:
    host = (url.host or "").casefold()
    if host in {"youtu.be", "www.youtu.be"}:
        value = url.path.strip("/").split("/", 1)[0]
    elif host in {"youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"}:
        parts = [part for part in url.path.split("/") if part]
        if url.path == "/watch":
            value = url.params.get("v", "")
        elif len(parts) >= 2 and parts[0] in {"embed", "shorts", "live"}:
            value = parts[1]
        else:
            return None
    else:
        return None
    return value if re.fullmatch(r"[A-Za-z0-9_-]{11}", value) else None


def _is_allowed_youtube_caption_host(host: str) -> bool:
    clean = host.strip().rstrip(".").casefold()
    if not clean:
        return False
    return any(clean == root or clean.endswith("." + root) for root in _YOUTUBE_CAPTION_ROOT_HOSTS)


def _validate_youtube_caption_url(raw_base_url: Any) -> httpx.URL:
    """Whitelist chặt track['baseUrl'] thuộc *.youtube.com / *.googlevideo.com và qua public_url."""
    if not isinstance(raw_base_url, str) or not raw_base_url.strip():
        raise HTTPException(400, "Đường dẫn phụ đề YouTube không hợp lệ.")
    parsed = public_url(raw_base_url.strip())
    if not _is_allowed_youtube_caption_host(parsed.host or ""):
        raise HTTPException(
            400,
            "Đường dẫn phụ đề YouTube không thuộc tên miền hợp lệ "
            "(*.youtube.com / *.googlevideo.com).",
        )
    caption_url = parsed.copy_merge_params({"fmt": "srv3"})
    return public_url(str(caption_url))


def _title_from_video(html_text: str) -> str:
    match = re.search(r'<meta\s+name="title"\s+content="([^"]{1,300})"', html_text)
    if not match:
        match = re.search(r"<title>(.*?)</title>", html_text, flags=re.IGNORECASE | re.DOTALL)
    return "Video YouTube" if not match else html_module_unescape(match.group(1))


def html_module_unescape(value: str) -> str:
    return html.unescape(value).strip() or "Video YouTube"


async def _read_youtube(raw_url: str, consent: bool) -> dict[str, Any]:
    _ = consent
    video_url = public_url(raw_url)
    video_id = _youtube_id(video_url)
    if not video_id:
        raise HTTPException(400, "Link YouTube chưa đúng định dạng video.")
    canonical = f"https://www.youtube.com/watch?v={video_id}"
    _, content_type, body = await _fetch(public_url(canonical))
    if "html" not in content_type.casefold():
        raise HTTPException(502, "Không đọc được trang video YouTube.")
    page_html = body.decode("utf-8", errors="replace")
    player_match = re.search(r"ytInitialPlayerResponse\s*=\s*", page_html)
    tracks: list[Any] = []
    if player_match:
        try:
            player, _ = json.JSONDecoder().raw_decode(page_html[player_match.end() :])
            captions = player.get("captions", {})
            renderer = captions.get("playerCaptionsTracklistRenderer", {})
            tracks = renderer.get("captionTracks", [])
        except (json.JSONDecodeError, AttributeError):
            tracks = []
    if not tracks:
        raise HTTPException(
            422,
            "Video này không có phụ đề công khai để đọc. "
            "Hãy chọn video có phụ đề hoặc dán nội dung.",
        )
    track = next(
        (
            item
            for item in tracks
            if isinstance(item, dict) and str(item.get("languageCode", "")).startswith("vi")
        ),
        None,
    )
    track = track or next(
        (item for item in tracks if isinstance(item, dict) and item.get("kind") != "asr"),
        tracks[0] if isinstance(tracks[0], dict) else None,
    )
    if not isinstance(track, dict):
        raise HTTPException(422, "Phụ đề video YouTube không đúng định dạng.")
    safe_caption_url = _validate_youtube_caption_url(track.get("baseUrl"))
    _, _, caption_body = await _fetch(safe_caption_url)
    if len(caption_body) > MAX_CAPTION_BYTES:
        raise HTTPException(413, "Tệp phụ đề YouTube vượt giới hạn kích thước cho phép (2 MB).")
    lowered_head = caption_body[:4096].lower()
    if b"<!doctype" in lowered_head or b"<!entity" in lowered_head:
        raise HTTPException(422, "Phụ đề YouTube chứa khai báo XML không an toàn.")
    try:
        root = ElementTree.fromstring(caption_body)
        text = "\n".join(
            " ".join("".join(node.itertext()).split())
            for node in root.iter()
            if node.tag.rsplit("}", 1)[-1] in {"text", "p"}
        )
    except ElementTree.ParseError:
        raise HTTPException(502, "Phụ đề YouTube trả định dạng chưa hỗ trợ.") from None
    text = text[:MAX_SOURCE_CHARS].strip()
    if not text:
        raise HTTPException(422, "Không tìm thấy nội dung trong phụ đề video.")
    return {
        "title": _title_from_video(page_html),
        "url": canonical,
        "sourceType": "youtube",
        "pages": [{"number": 1, "title": "Phụ đề", "text": text}],
        "fetchedAt": datetime.now(UTC).isoformat(),
    }


def _google_export(url: httpx.URL) -> tuple[str, str] | None:
    host = (url.host or "").casefold()
    parts = [part for part in url.path.split("/") if part]
    if host not in {"docs.google.com", "drive.google.com"}:
        return None
    if len(parts) >= 3 and parts[0] in {"document", "spreadsheets", "presentation"}:
        if parts[1] != "d" or not re.fullmatch(r"[-\w]{8,200}", parts[2]):
            return None
        source_id = parts[2]
        kind = parts[0]
        if kind == "document":
            return (
                f"https://docs.google.com/document/d/{source_id}/export?format=txt",
                "google_doc",
            )
        if kind == "spreadsheets":
            return (
                f"https://docs.google.com/spreadsheets/d/{source_id}/export?format=csv",
                "google_sheet",
            )
        raise HTTPException(415, "Google Slides chưa hỗ trợ nhập trực tiếp; hãy tải về dạng PDF.")
    match = re.search(r"/(?:file|document)/d/([-\w]{8,200})", url.path)
    source_id = match.group(1) if match else parse_qs(url.query).get("id", [""])[0]
    if source_id and re.fullmatch(r"[-\w]{8,200}", str(source_id)):
        return (
            f"https://drive.google.com/uc?{urlencode({'export': 'download', 'id': source_id})}",
            "google_drive",
        )
    return None


async def read_notebook_source(raw_url: str, consent: bool) -> dict[str, Any]:
    """Tải và trích xuất link web/YouTube/Google công khai; không vượt quyền truy cập."""
    if not consent:
        raise HTTPException(400, "Xác nhận quyền truy cập và gửi nội dung nguồn trước khi nhập.")
    url = public_url(raw_url.strip())
    if _youtube_id(url):
        return await _read_youtube(str(url), consent)
    google_export = _google_export(url)
    if google_export:
        target, source_type = google_export
        final_url, content_type, body = await _fetch(public_url(target))
        media_type = content_type.partition(";")[0].strip().casefold()
        if media_type in {"text/html", "application/xhtml+xml"}:
            raise HTTPException(
                403,
                "Google Drive/Docs yêu cầu đăng nhập hoặc chưa bật quyền xem bằng link. "
                "Hãy đặt quyền 'Bất kỳ ai có đường liên kết đều xem được' rồi thử lại.",
            )
        if source_type == "google_sheet" and "csv" in media_type:
            text = body.decode("utf-8-sig", errors="replace")[:MAX_SOURCE_CHARS]
            title = "Google Sheets"
            pages: list[dict[str, Any]] = [{"number": 1, "title": "Trang tính", "text": text}]
        else:
            suffix_by_type = {
                "application/pdf": ".pdf",
                (
                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                ): ".docx",
                ("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"): ".xlsx",
                "text/plain": ".txt",
            }
            suffix = suffix_by_type.get(media_type, "")
            if not suffix:
                raise HTTPException(415, "Tệp Google Drive cần là PDF, Word, Excel hoặc văn bản.")
            extracted = await asyncio.to_thread(
                extract_text,
                f"nguon{suffix}",
                "data:application/octet-stream;base64," + base64.b64encode(body).decode("ascii"),
                keep_scan=True,
            )
            pages = extracted["pages"]
            title = f"Tài liệu Google {suffix[1:].upper()}"
        if not any(str(page.get("text", "")).strip() for page in pages):
            raise HTTPException(
                422, "Tài liệu chưa có lớp chữ đọc được; hãy OCR hoặc dán nội dung."
            )
        return {
            "title": title,
            "url": str(url),
            "sourceType": source_type,
            "pages": pages,
            "fetchedAt": datetime.now(UTC).isoformat(),
            "resolvedUrl": str(final_url),
            "contentType": media_type,
        }
    suffix = Path(url.path).suffix.casefold()
    extension_map = {
        ".pdf": ".pdf",
        ".docx": ".docx",
        ".xlsx": ".xlsx",
        ".txt": ".txt",
        ".md": ".md",
        ".csv": ".txt",
    }
    if suffix in extension_map:
        final_url, content_type, body = await _fetch(url, max_body=50 * 1024 * 1024)
        media_type = content_type.partition(";")[0].strip().casefold()
        if media_type in {"text/html", "application/xhtml+xml"}:
            raise HTTPException(415, "Link này dẫn tới trang web thay vì tệp tải xuống.")
        extracted = (
            {"pages": await asyncio.to_thread(pdf_pages, body, max_pages=600)}
            if suffix == ".pdf"
            else await asyncio.to_thread(
                extract_text,
                f"nguon{extension_map[suffix]}",
                "data:application/octet-stream;base64," + base64.b64encode(body).decode("ascii"),
                keep_scan=True,
            )
        )
        pages = extracted["pages"]
        if not any(str(page.get("text", "")).strip() for page in pages):
            raise HTTPException(422, "Tệp chưa có lớp chữ đọc được; hãy OCR hoặc dán nội dung.")
        return {
            "title": Path(final_url.path).name or "Tài liệu web",
            "url": str(url),
            "sourceType": "web_file",
            "pages": pages,
            "fetchedAt": datetime.now(UTC).isoformat(),
            "resolvedUrl": str(final_url),
            "contentType": media_type,
        }
    final_url, content_type, body = await _fetch(url, max_body=50 * 1024 * 1024)
    media_type = content_type.partition(";")[0].strip().casefold()
    title = final_url.host or "Nguồn web"
    if media_type == "application/pdf" or body.startswith(b"%PDF-"):
        pages = await asyncio.to_thread(pdf_pages, body, max_pages=600)
        if not any(str(page.get("text", "")).strip() for page in pages):
            raise HTTPException(422, "Tệp chưa có lớp chữ đọc được; hãy OCR hoặc dán nội dung.")
        return {
            "url": str(final_url),
            "title": Path(final_url.path).name or title,
            "sourceType": "web_file",
            "contentType": "application/pdf",
            "pages": pages,
            "fetchedAt": datetime.now(UTC).isoformat(),
        }
    text = httpx.Response(200, headers={"content-type": content_type}, content=body).text
    if media_type in {"text/html", "application/xhtml+xml"}:
        page = _PageText()
        page.feed(text)
        title = " ".join("".join(page.title).split()) or title
        text = "\n".join(" ".join(line.split()) for line in "".join(page.text).splitlines())
    elif media_type not in {"text/plain", "text/markdown"}:
        raise HTTPException(415, "Nguồn chưa có định dạng văn bản hoặc PDF đọc được.")
    text = text[:MAX_SOURCE_CHARS].strip()
    if not text:
        raise HTTPException(422, "Nguồn chưa có nội dung đọc được.")
    return {
        "url": str(final_url),
        "title": title,
        "text": text,
        "sourceType": "web",
        "pages": [{"number": 1, "title": title, "text": text}],
        "fetchedAt": datetime.now(UTC).isoformat(),
    }
