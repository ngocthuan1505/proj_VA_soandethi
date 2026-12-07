"""Khám phá nguồn bằng LangSearch và xếp hạng bằng quy tắc, không gọi AI."""

import re
import unicodedata
from urllib.parse import parse_qsl, unquote, urlencode, urlsplit, urlunsplit

from fastapi import HTTPException
from pydantic import BaseModel, Field, StrictBool

from mach_backend.langsearch import search_langsearch
from mach_backend.web_sources import _is_blocked_hostname, _is_public, public_url


class DiscoveryRequest(BaseModel):
    query: str = Field(min_length=2, max_length=500)
    consent: StrictBool = False


def normalize(text: str) -> str:
    text = unicodedata.normalize("NFD", unquote(text).casefold().replace("đ", "d"))
    text = "".join(c for c in text if not unicodedata.combining(c))
    text = re.sub(r"\bsgk\b", "sach giao khoa", text)
    text = re.sub(r"[^a-z0-9]+", " ", text).strip()
    return re.sub(r"\b(vat|dia) ly\b", r"\1 li", text)


_NON_GRADE_NUMBER_RE = re.compile(
    r"\b(?:tap|hoc\s+k[iy]|k[iy]|bac|chuong|bai(?:\s+hoc)?|phan|muc|de(?:\s+so)?|tiet|lan)"
    r"\s+(?:1[0-2]|[1-9])\b"
)
_HOA_NON_SUBJECT_RE = re.compile(
    r"\b(?:minh|chuyen|van|bien|tieu|oxi)\s+hoa\b|\bhoa\s+(?:hoc\s+sinh|chat|dong|giai|hop)\b"
)
_SINH_NON_SUBJECT_RE = re.compile(r"\b(?:hoc|thi|tuyen|phat|ve|vi)\s+sinh\b|\bsinh\s+vien\b")


def _extract_query_grade(normalized_query: str) -> str | None:
    explicit = re.search(r"\b(?:lop|khoi)\s*(1[0-2]|[1-9])\b", normalized_query)
    if explicit:
        return explicit.group(1)
    cleaned = _NON_GRADE_NUMBER_RE.sub(" ", normalized_query)
    fallback = re.search(r"\b(1[0-2]|[1-9])\b", cleaned)
    return fallback.group(1) if fallback else None


def _strip_subject_false_positives(normalized_text: str) -> str:
    cleaned = _HOA_NON_SUBJECT_RE.sub(" ", normalized_text)
    return _SINH_NON_SUBJECT_RE.sub(" ", cleaned)


def relevance_score(query: str, item: dict) -> float:
    q = normalize(query)
    if not q:
        return 0
    title = normalize(str(item.get("title", "")))
    text = normalize(" ".join(str(item.get(k, "")) for k in ("title", "snippet", "url")))
    grade = _extract_query_grade(q)
    if grade:
        text_for_grade = _NON_GRADE_NUMBER_RE.sub(" ", text)
        if not re.search(rf"\b{grade}\b", text_for_grade):
            return 0
    subjects = (
        "toan",
        "hoa",
        "vat li",
        "sinh",
        "ngu van",
        "tieng anh",
        "lich su",
        "dia li",
        "tin hoc",
        "cong nghe",
    )
    q_subj = _strip_subject_false_positives(q)
    text_subj = _strip_subject_false_positives(text)
    matched_subjects = 0
    for subject in subjects:
        target_q = q_subj if subject in {"hoa", "sinh"} else q
        target_t = text_subj if subject in {"hoa", "sinh"} else text
        if re.search(rf"\b{subject}\b", target_q):
            matched_subjects += 1
            if not re.search(rf"\b{subject}\b", target_t):
                return 0
    stop = {"sach", "giao", "khoa", "pdf", "lop", "khoi", "file", "tai", "lieu", "tim", "cho", "ve"}
    tokens = set(q.split()) - stop
    if not tokens and not grade and not matched_subjects:
        return 0
    overlap = len(tokens & set(text.split())) / max(1, len(tokens))
    if tokens and overlap < 0.4:
        return 0
    if "sach giao" in q and not any(t in text for t in ("sach", "textbook", "pdf")):
        return 0
    # Trang cửa hàng tổng quát không chứa tên tài liệu sẽ thiếu từ khóa và bị loại ở trên.
    score = 1 + overlap * 5 + len(tokens & set(title.split())) * 0.5
    if "pdf" in q and ".pdf" in str(item.get("url", "")).lower():
        score += 2
    if any(t in text for t in ("edu vn", "thu vien", "nha xuat ban")):
        score += 0.5
    return score


def canonical_url(raw: str) -> str:
    try:
        validated = public_url(str(raw or "").strip())
        parts = urlsplit(str(validated))
        _ = parts.port
        host = parts.hostname
    except (ValueError, HTTPException):
        return ""
    if parts.scheme.lower() not in {"http", "https"} or not host or _is_blocked_hostname(host):
        return ""
    try:
        if not _is_public(host):
            return ""
    except ValueError:
        pass
    params = [
        (k, v)
        for k, v in parse_qsl(parts.query, keep_blank_values=True)
        if not k.lower().startswith("utm_") and k.lower() not in {"fbclid", "gclid"}
    ]
    return urlunsplit(
        (parts.scheme.lower(), parts.netloc.lower(), parts.path, urlencode(params), "")
    )


def rank_candidates(query: str, candidates: list[dict]) -> list[dict]:
    ranked = []
    seen = set()
    for item in candidates:
        if not isinstance(item, dict):
            continue
        try:
            url = canonical_url(str(item.get("url", "")))
            if not url:
                continue
            parsed = urlsplit(url)
            if parsed.scheme not in {"http", "https"} or not parsed.hostname:
                continue
        except (ValueError, HTTPException):
            continue
        score = relevance_score(query, item)
        if score <= 0 or url in seen:
            continue
        seen.add(url)
        ranked.append(
            (
                score,
                {
                    "title": str(item.get("title", "")),
                    "url": url,
                    "snippet": str(item.get("snippet", "")),
                    "verified": False,
                },
            )
        )
    ranked.sort(key=lambda entry: entry[0], reverse=True)
    return [item for _, item in ranked[:30]]


async def discover_sources(body: DiscoveryRequest, provider=None) -> dict:
    if not body.consent:
        raise HTTPException(400, "Cần đồng ý gửi từ khóa tìm nguồn tới LangSearch.")
    query = re.sub(r"sách giáo(?! khoa)", "sách giáo khoa", body.query.strip(), flags=re.I)
    if not normalize(query):
        raise HTTPException(400, "Từ khóa tìm nguồn chưa có chữ hoặc số hợp lệ.")
    candidates = await search_langsearch(query)
    results = rank_candidates(query, candidates)
    return {
        "query": body.query,
        "results": results,
        "status": "complete" if results else "empty",
        "summary": (
            f"Tìm thấy {len(results)} nguồn liên quan qua LangSearch. "
            "Nội dung và khả năng nhập sẽ được kiểm tra khi bạn chọn Nhập."
            if results
            else "Chưa có nguồn phù hợp. Thử thêm tên bộ sách hoặc bài học."
        ),
    }
