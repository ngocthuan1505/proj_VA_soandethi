"""Kiểm thử Wave 12: TNMaker optionDocs/QR/XLSX, PDF matrix, Web Sources & LangSearch."""

from __future__ import annotations

import asyncio
import io
import socket
import unicodedata
import zipfile
from types import SimpleNamespace
from xml.etree import ElementTree

import httpx
import pytest
from fastapi import HTTPException

from mach_backend import langsearch, pdf_matrix, tnmaker_export, web_sources
from mach_backend.ai_contract import AIError


def _row_line(*cells: tuple[int, str], width: int = 155) -> str:
    buf = [" "] * width
    for at, text in cells:
        buf[at : at + len(text)] = text
    return "".join(buf)


def test_tnmaker_supports_rich_option_docs_when_plain_text_empty(tmp_path):
    rich_opt = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "content": [{"type": "mathInline", "attrs": {"latex": r"\frac{1}{2}"}}],
            }
        ],
    }
    plain_opt = {
        "type": "doc",
        "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Sai"}]}],
    }
    img_opt = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "content": [{"type": "image", "attrs": {"src": "file:opt.png"}}],
            }
        ],
    }
    exam = {
        "title": "Đề thử công thức",
        "questions": [
            {
                "id": "q-rich-opt",
                "type": "mcq",
                "options": ["", "Sai"],
                "optionDocs": [rich_opt, plain_opt],
                "answer": 0,
            },
            {
                "id": "q-img-opt",
                "type": "mcq",
                "options": ["Sai", ""],
                "optionDocs": [None, img_opt],
                "answer": 1,
            },
        ],
    }
    res = tnmaker_export.export_tnmaker_pack({"exam": exam}, tmp_path)
    assert res["codes"] == ["101"]
    assert res["qrPayload"] == "KEY|V1|101:AB"
    assert res["bytes"] > 0


def test_tnmaker_handles_malformed_answer_and_empty_option_docs(tmp_path):
    bad_ans_exam = {
        "questions": [{"id": "q1", "type": "mcq", "options": ["A", "B"], "answer": "bad"}]
    }
    with pytest.raises(AIError) as exc_missing:
        tnmaker_export.export_tnmaker_pack({"exam": bad_ans_exam}, tmp_path)
    assert exc_missing.value.code == "missing_answer_key"
    assert exc_missing.value.http_status == 400

    empty_doc = {"type": "doc", "content": [{"type": "paragraph", "content": []}]}
    empty_doc_exam = {
        "questions": [
            {
                "id": "q2",
                "type": "mcq",
                "options": ["   ", "B"],
                "optionDocs": [empty_doc, None],
                "answer": 0,
            }
        ]
    }
    with pytest.raises(AIError) as exc_empty:
        tnmaker_export.export_tnmaker_pack({"exam": empty_doc_exam}, tmp_path)
    assert exc_empty.value.code == "empty_selected_option"


def test_tnmaker_qr_validation_and_xlsx_whitespace_preserve():
    with pytest.raises(ValueError, match="box_size"):
        tnmaker_export.encode_qr_png("KEY|V1|101|1:A", box_size=0)
    with pytest.raises(ValueError, match="border"):
        tnmaker_export.encode_qr_png("KEY|V1|101|1:A", border=-1)
    with pytest.raises(ValueError, match="box_size"):
        tnmaker_export.encode_qr_png("KEY|V1|101|1:A", box_size=True)

    workbook = tnmaker_export.build_xlsx_workbook(
        [("DapAn", [[" MaDe ", "Line1\nLine2", "Normal"]])]
    )
    with zipfile.ZipFile(io.BytesIO(workbook)) as zf:
        sheet_xml = zf.read("xl/worksheets/sheet1.xml").decode("utf-8")
    assert '<t xml:space="preserve"> MaDe </t>' in sheet_xml
    assert '<t xml:space="preserve">Line1\nLine2</t>' in sheet_xml
    assert "<t>Normal</t>" in sheet_xml


def test_pdf_matrix_rejects_corrupt_encrypted_zero_point_and_mismatched_columns(monkeypatch):
    assert pdf_matrix.read_pdf_matrix(b"%PDF-corrupt-binary") is None

    monkeypatch.setattr("mach_backend.pdf_matrix.pdf_pages", lambda _: [{"text": "Đề thử"}])

    class LockedReader:
        is_encrypted = True
        pages = []

        def decrypt(self, _pw):
            return 0

    monkeypatch.setattr("mach_backend.pdf_matrix.PdfReader", lambda *_a, **_kw: LockedReader())
    assert pdf_matrix.read_pdf_matrix(b"%PDF-1.7 locked") is None

    good_page_text = "\n".join(
        [
            _row_line(
                (34, "Nội dung/Đơn vị kiến thức"),
                (74, "Nhận biết"),
                (90, "Thông hiểu"),
                (108, "Vận dụng"),
            ),
            _row_line((74, "TL"), (90, "TL"), (108, "TL")),
            _row_line((30, "Chủ đề A"), (77, "1 câu"), (94, "1 câu"), (111, "0 câu")),
            _row_line((74, "(5 điểm)"), (91, "(5 điểm)")),
            _row_line((30, "Tổng"), (77, "1 Câu"), (94, "1 Câu"), (111, "0 Câu"), (128, "2 Câu")),
        ]
    )

    class FallbackReader:
        def __init__(self, _buf, strict=True):
            if strict:
                raise ValueError("strict xref error")
            self.is_encrypted = False
            self.pages = [SimpleNamespace(extract_text=lambda **_kw: good_page_text)]

    monkeypatch.setattr(
        "mach_backend.pdf_matrix.pdf_pages",
        lambda _: [{"text": "TUYỂN SINH LỚP 10 môn toán thời gian 90 phút"}],
    )
    monkeypatch.setattr("mach_backend.pdf_matrix.PdfReader", FallbackReader)
    ok_res = pdf_matrix.read_pdf_matrix(b"%PDF-fallback")
    assert ok_res is not None
    assert ok_res["metadata"]["subject"] == "Toán"
    assert ok_res["metadata"]["minutes"] == 90

    zero_pt_text = good_page_text.replace("(5 điểm)", "(0 điểm)", 1)
    monkeypatch.setattr(
        "mach_backend.pdf_matrix.PdfReader",
        lambda *_a, **_kw: SimpleNamespace(
            pages=[SimpleNamespace(extract_text=lambda **_kw: zero_pt_text)]
        ),
    )
    assert pdf_matrix.read_pdf_matrix(b"%PDF-zero") is None

    p1 = "\n".join(
        [
            _row_line(
                (34, "Nội dung/Đơn vị kiến thức"),
                (74, "Nhận biết"),
                (90, "Thông hiểu"),
                (108, "Vận dụng"),
                (125, "Vận dụng cao"),
            ),
            _row_line((74, "TL"), (90, "TL"), (108, "TL"), (125, "TL")),
            _row_line((30, "Chủ đề 1"), (77, "1 câu")),
            _row_line((74, "(2 điểm)")),
        ]
    )
    p2 = "\n".join(
        [
            _row_line(
                (34, "Nội dung/Đơn vị kiến thức"),
                (74, "Nhận biết"),
                (90, "Thông hiểu"),
                (108, "Vận dụng"),
            ),
            _row_line((74, "TL"), (90, "TL"), (108, "TL")),
            _row_line((30, "Chủ đề 2"), (77, "1 câu"), (94, "0 câu"), (111, "0 câu")),
            _row_line((74, "(2 điểm)")),
            _row_line((30, "Tổng"), (77, "2 Câu"), (94, "0 Câu"), (111, "0 Câu"), (128, "2 Câu")),
        ]
    )
    monkeypatch.setattr(
        "mach_backend.pdf_matrix.PdfReader",
        lambda *_a, **_kw: SimpleNamespace(
            pages=[
                SimpleNamespace(extract_text=lambda **_kw: p1),
                SimpleNamespace(extract_text=lambda **_kw: p2),
            ]
        ),
    )
    assert pdf_matrix.read_pdf_matrix(b"%PDF-col-mismatch") is None


def test_web_sources_ipv6_idna_localhost_dtd_and_xhtml(monkeypatch):
    async def no_dns(*_a, **_kw):
        pytest.fail("Không được gọi DNS cho localhost hoặc IP literal.")

    monkeypatch.setattr(asyncio.BaseEventLoop, "getaddrinfo", no_dns)
    for blocked in (
        "https://localhost/admin",
        "https://sub.localhost./secret",
        "http://[::1]:8080/status",
    ):
        with pytest.raises(HTTPException) as exc:
            asyncio.run(web_sources._pinned_url(web_sources.public_url(blocked)))
        assert exc.value.status_code == 400

    v6_url = web_sources.public_url("https://[2606:4700:4700::1111]/v1")
    pinned_v6 = asyncio.run(web_sources._pinned_url(v6_url))
    assert str(pinned_v6).startswith("https://[2606:4700:4700::1111]/v1")

    captured: list[tuple[str, str]] = []

    async def resolve_idn(_loop, host, port, **_kw):
        assert host == "xn--ton-fla.example"
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", port))]

    def handle_xhtml(request):
        captured.append((request.headers["Host"], request.extensions["sni_hostname"]))
        title_nfd = unicodedata.normalize("NFD", "Bài học Toán")
        body_nfd = unicodedata.normalize("NFD", "Đạo hàm và tích phân")
        html = f"<html><head><title>{title_nfd}</title></head><body><p>{body_nfd}</p></body></html>"
        return httpx.Response(
            200,
            headers={"content-type": "application/xhtml+xml; charset=utf-8"},
            text=html,
        )

    monkeypatch.setattr(asyncio.BaseEventLoop, "getaddrinfo", resolve_idn)
    monkeypatch.setattr(
        web_sources,
        "_web_client",
        lambda: httpx.AsyncClient(transport=httpx.MockTransport(handle_xhtml), trust_env=False),
    )
    page = asyncio.run(web_sources.read_web("https://toán.example/bai-1", consent=True))
    assert captured == [("xn--ton-fla.example", "xn--ton-fla.example")]
    assert page["title"] == "Bài học Toán"
    assert unicodedata.is_normalized("NFC", page["title"])
    assert unicodedata.is_normalized("NFC", page["text"])

    late_doctype = (
        b"<rss><channel><item><title>Ok</title></item></channel></rss><!-- filler --><!DOCTYPE foo>"
    )
    with pytest.raises(ElementTree.ParseError):
        web_sources._rss_items(late_doctype)
    utf16_entity = '<?xml version="1.0"?><!ENTITY x "boom"><rss/>'.encode("utf-16")
    with pytest.raises(ElementTree.ParseError):
        web_sources._rss_items(utf16_entity)


def test_web_sources_search_filters_localhost_and_private_ips(monkeypatch):
    async def resolve_public(_loop, host, port, **_kw):
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", port))]

    nfd_title = unicodedata.normalize("NFD", "Nguồn chuẩn")
    rss_xml = (
        "<rss><channel>"
        "<item><title>Localhost</title>"
        "<link>http://localhost/admin</link><description>x</description></item>"
        "<item><title>PrivateV6</title>"
        "<link>http://[::1]/meta</link><description>x</description></item>"
        "<item><title>PrivateV4</title>"
        "<link>http://10.0.0.1/internal</link><description>x</description></item>"
        f"<item><title>{nfd_title}</title>"
        "<link>https://edu.example/toan</link><description>Bài tập</description></item>"
        "</channel></rss>"
    ).encode()

    monkeypatch.setattr(asyncio.BaseEventLoop, "getaddrinfo", resolve_public)
    monkeypatch.setattr(
        web_sources,
        "_web_client",
        lambda: httpx.AsyncClient(
            transport=httpx.MockTransport(lambda _req: httpx.Response(200, content=rss_xml)),
            trust_env=False,
        ),
    )
    cfg = web_sources.SearchConfig(provider="bing")
    out = asyncio.run(web_sources.search_web(cfg, "toan", consent=True))
    assert len(out["results"]) == 1
    assert out["results"][0]["url"] == "https://edu.example/toan"
    assert unicodedata.is_normalized("NFC", out["results"][0]["title"])


def test_langsearch_guards_query_and_null_payload(monkeypatch):
    langsearch._cache.clear()
    langsearch._pending.clear()
    monkeypatch.setattr(
        langsearch, "load_local_secrets_env", lambda: {"langsearchApiKey": "fixture"}
    )
    for bad_query in ("", "   ", "a" * 2001, None):
        with pytest.raises(HTTPException) as exc:
            asyncio.run(langsearch.search_langsearch(bad_query))  # type: ignore[arg-type]
        assert exc.value.status_code == 400

    original = httpx.AsyncClient
    monkeypatch.setattr(
        langsearch.httpx,
        "AsyncClient",
        lambda **kw: original(
            transport=httpx.MockTransport(
                lambda _req: httpx.Response(200, json={"code": 200, "data": None})
            ),
            **kw,
        ),
    )
    with pytest.raises(HTTPException) as exc_bad:
        asyncio.run(langsearch.search_langsearch("Toán 12"))
    assert exc_bad.value.status_code == 502
