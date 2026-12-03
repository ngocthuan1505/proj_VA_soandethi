import asyncio

import pytest
from fastapi import HTTPException

from mach_backend import notebook_discovery_pipeline as discovery


def item(title, url="https://example.com/book", snippet=""):
    return {"title": title, "url": url, "snippet": snippet}


def test_consent_required():
    with pytest.raises(HTTPException) as error:
        asyncio.run(discovery.discover_sources(discovery.DiscoveryRequest(query="Toán")))
    assert error.value.status_code == 400


def test_wrong_subject_grade_and_irrelevant_results_rejected():
    query = "sách giáo khoa hóa 11 pdf"
    for title in (
        "Fahasa nhà sách trực tuyến",
        "SGK Toán 11 PDF",
        "SGK Hóa 10 PDF",
        "Trợ giúp Windows 11",
    ):
        assert discovery.relevance_score(query, item(title)) == 0
    assert discovery.relevance_score(query, item("SGK Hóa học 11 Kết nối tri thức")) > 0


def test_ranking_prefers_pdf_but_keeps_reading_pages():
    results = discovery.rank_candidates(
        "sách giáo khoa toán 11 pdf",
        [
            item("SGK Toán 11 đọc online", "https://example.com/read"),
            item("SGK Toán 11", "https://example.com/book.pdf"),
            item("Trợ giúp Windows 11", "https://example.com/help"),
        ],
    )
    assert [r["url"] for r in results] == [
        "https://example.com/book.pdf",
        "https://example.com/read",
    ]
    assert all(r["verified"] is False for r in results)


def test_tracking_duplicates_removed_but_document_ids_preserved():
    results = discovery.rank_candidates(
        "Toán",
        [
            item("Toán", "https://example.com/book?id=1&utm_source=x#page=1"),
            item("Toán", "https://example.com/book?id=1"),
            item("Toán", "https://example.com/book?id=2"),
            item("Toán", "javascript:alert(1)"),
        ],
    )
    assert len(results) == 2


def test_topic_query_matches_without_accents():
    assert discovery.relevance_score("quang hop", item("Quang hợp ở thực vật")) > 0
    assert discovery.relevance_score("quang hop", item("Cấu trúc máy tính")) == 0


def test_discovery_returns_many_sources_without_ai_or_download(monkeypatch):
    async def search(query):
        return [item("SGK Toán 11", f"https://example.com/{i}") for i in range(15)]

    # Provider không được truy cập bởi luồng tìm nguồn.
    class ForbiddenProvider:
        def __getattribute__(self, name):
            pytest.fail("Search must not call AI")

    monkeypatch.setattr(discovery, "search_langsearch", search)
    result = asyncio.run(
        discovery.discover_sources(
            discovery.DiscoveryRequest(query="Toán 11", consent=True), ForbiddenProvider()
        )
    )
    assert len(result["results"]) == 15
    assert result["status"] == "complete"


def test_empty_search_is_explicit(monkeypatch):
    async def search(query):
        return [item("Windows 11 trợ giúp")]

    monkeypatch.setattr(discovery, "search_langsearch", search)
    result = asyncio.run(
        discovery.discover_sources(discovery.DiscoveryRequest(query="SGK Toán 11", consent=True))
    )
    assert result["results"] == []
    assert result["status"] == "empty"


@pytest.mark.parametrize("subject", [("Vật lý", "Vật lí"), ("Địa lý", "Địa lí")])
@pytest.mark.parametrize("reverse", [False, True])
def test_subject_spelling_alias_keeps_correct_grade_and_subject(subject, reverse):
    query_name, title_name = subject[::-1] if reverse else subject
    candidates = [
        item(f"SGK {title_name} 11 PDF", "https://example.com/right.pdf"),
        item(f"SGK {title_name} 10 PDF", "https://example.com/wrong-grade.pdf"),
        item("SGK Toán 11 PDF", "https://example.com/wrong-subject.pdf"),
    ]
    assert [r["url"] for r in discovery.rank_candidates(f"{query_name} 11", candidates)] == [
        "https://example.com/right.pdf"
    ]
