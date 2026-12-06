"""Kiểm thử BE01: sửa gói PDF trả 409, tách lỗi gốc render vs preflight và kiểm PDF thật."""

from __future__ import annotations

import asyncio
import base64
import html
import io
import json
import re
import struct
import subprocess
import zipfile
import zlib
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient
from pypdf import PdfReader

from mach_backend import export_assets, local_documents
from mach_backend.ai_contract import AIError
from mach_backend.ai_router import get_error_diagnostic
from mach_backend.export_preflight import audit_export_preflight
from mach_backend.local_documents import chrome_path, exam_html
from mach_backend.local_workspace import create_app
from mach_backend.rich_patch import project

ORIGIN = {"Origin": "http://testserver"}


def _render_fake(run):
    def render(chrome, _module, _payload):
        result = run([chrome])
        raw = result.stdout.decode() if isinstance(result.stdout, bytes) else result.stdout
        match = re.search(r'<pre id="result">(.*?)</pre>', raw, re.S)
        if not match or not match[1].strip():
            raise ValueError("empty_render_result")
        return json.loads(html.unescape(match[1]))

    return render


def _pdf_fake(run):
    return lambda chrome, _source, target: run([chrome, "--print-to-pdf=" + str(target)])


def _make_png_data_url(width: int = 100, height: int = 64, *, seed: int = 1) -> str:
    raw = bytearray()
    for y in range(height):
        raw.append(0)
        for x in range(width):
            raw.extend(
                (
                    (30 + x * 2 + seed * 41) % 256,
                    (80 + y * 3 + seed * 23) % 256,
                    (150 + x + y + seed * 17) % 256,
                )
            )

    def chunk(tag: bytes, data: bytes) -> bytes:
        return (
            struct.pack(">I", len(data))
            + tag
            + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    png = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(bytes(raw), 1))
        + chunk(b"IEND", b"")
    )
    return "data:image/png;base64," + base64.b64encode(png).decode("ascii")


def _two_passage_table_image_exam() -> dict:
    img_rich_uri = _make_png_data_url(100, 64, seed=1)
    img_table_uri = _make_png_data_url(96, 60, seed=2)
    q1_doc = {
        "type": "doc",
        "content": [
            {
                "type": "paragraph",
                "content": [
                    {"type": "text", "text": "Quan sát bảng có ảnh và tính "},
                    {
                        "type": "mathInline",
                        "attrs": {"latex": r"T = \frac{2\pi}{\omega}", "display": False},
                    },
                    {"type": "text", "text": ":"},
                ],
            },
            {
                "type": "table",
                "content": [
                    {
                        "type": "tableRow",
                        "content": [
                            {
                                "type": "tableCell",
                                "content": [
                                    {
                                        "type": "paragraph",
                                        "content": [{"type": "text", "text": "Mẫu 1"}],
                                    }
                                ],
                            },
                            {
                                "type": "tableCell",
                                "content": [
                                    {
                                        "type": "image",
                                        "attrs": {
                                            "src": img_rich_uri,
                                            "alt": "Hình trong ô richDoc",
                                        },
                                    }
                                ],
                            },
                            {
                                "type": "tableCell",
                                "content": [
                                    {
                                        "type": "paragraph",
                                        "content": [
                                            {
                                                "type": "mathInline",
                                                "attrs": {
                                                    "latex": r"\omega = 2\pi",
                                                    "display": False,
                                                },
                                            }
                                        ],
                                    }
                                ],
                            },
                        ],
                    }
                ],
            },
        ],
    }
    return {
        "id": "be01-two-passage-table-img",
        "title": "Đề BE01 hai ngữ liệu ảnh ô bảng",
        "subject": "Vật lí",
        "grade": "11",
        "minutes": 45,
        "passages": [
            {
                "id": "p1",
                "title": "Ngữ liệu 1 (câu 1–2): Dao động điều hòa",
                "text": r"Xét dao động $x = 4\cos(2\pi t)$ dùng cho từ câu 1 đến câu 2.",
            },
            {
                "id": "p2",
                "title": "Ngữ liệu 2 (câu 3–4): Điện trường đều",
                "text": r"Xét điện trường $E = \frac{U}{d}$ dùng cho câu 3 và câu 4.",
            },
        ],
        "questions": [
            {
                "id": "q1",
                "v": 1,
                "type": "mcq",
                "passageId": "p1",
                "points": 2.5,
                "stem": project(q1_doc, []),
                "richDoc": q1_doc,
                "tables": [
                    {
                        "caption": r"Bảng đo chu kì $t_0$",
                        "headers": ["Lần đo", "Ảnh thí nghiệm", r"Tần số $\omega$"],
                        "rows": [
                            [
                                "1",
                                {"data": img_table_uri, "caption": "Đồ thị mẫu"},
                                r"$2\pi$ rad/s",
                            ],
                        ],
                    }
                ],
                "options": [
                    r"$T = 1\text{ s}$",
                    r"$T = 2\text{ s}$",
                    r"$T = 0{,}5\text{ s}$",
                    r"$T = 4\text{ s}$",
                ],
                "answer": 0,
                "answerKnown": True,
                "explanation": "BÍ_MẬT_BE01_Q1",
            },
            {
                "id": "q2",
                "v": 1,
                "type": "mcq",
                "passageId": "p1",
                "points": 2.5,
                "stem": "Biên độ dao động ở Ngữ liệu 1 là:",
                "options": ["2 cm", "4 cm", "6 cm", "8 cm"],
                "answer": 1,
                "answerKnown": True,
                "explanation": "BÍ_MẬT_BE01_Q2",
            },
            {
                "id": "q3",
                "v": 1,
                "type": "mcq",
                "passageId": "p2",
                "pageBreak": True,
                "points": 2.5,
                "stem": r"Tính cường độ điện trường khi $U = 100\text{ V}, d = 0{,}05\text{ m}$:",
                "options": ["1000 V/m", "2000 V/m", "500 V/m", "50 V/m"],
                "answer": 1,
                "answerKnown": True,
                "explanation": "BÍ_MẬT_BE01_Q3",
            },
            {
                "id": "q4",
                "v": 1,
                "type": "mcq",
                "passageId": "p2",
                "points": 2.5,
                "stem": "Đơn vị của cường độ điện trường là:",
                "options": ["V/m", "A", "W", "J"],
                "answer": 0,
                "answerKnown": True,
                "explanation": "BÍ_MẬT_BE01_Q4",
            },
        ],
    }


def test_be01_preflight_does_not_inflate_table_image_base64_height() -> None:
    exam = _two_passage_table_image_exam()
    report = audit_export_preflight(exam)
    assert report["ready"] is True, report["blockingIssues"]
    warning_codes = [w.get("code") for w in report.get("warnings", [])]
    assert "oversize_page" not in warning_codes


def test_be01_page_break_attaches_to_passage_wrapper_not_orphaned_section() -> None:
    exam = _two_passage_table_image_exam()
    html_out = exam_html(exam, False, "http://127.0.0.1:8000")
    assert 'class="passage page-break"' in html_out
    assert ".passage{break-inside:avoid;break-after:avoid}" in html_out
    # Câu 3 có passage phía trên nên section không gắn thêm page-break tách khỏi ngữ liệu.
    assert '<section class="page-break"><b>Câu 3' not in html_out


def test_be01_render_and_pdf_errors_preserve_cause_and_distinguish_from_preflight_409(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    exam = _two_passage_table_image_exam()
    app = create_app(tmp_path)
    with TestClient(app, headers=ORIGIN) as client:
        # 1) Preflight chặn vẫn trả đúng HTTP 409 export_preflight_blocked.
        bad_preflight = {
            **exam,
            "questions": [{**exam["questions"][0], "answer": None, "answerKnown": False}],
        }
        r_pre = client.post(
            "/api/save-export",
            json={"type": "exam", "exam": bad_preflight, "format": "pdf", "teacher": False},
        )
        assert r_pre.status_code == 409
        assert r_pre.json()["code"] == "export_preflight_blocked"
        assert r_pre.json()["requiresDraftConfirmation"] is True

        # 2) Lỗi Chrome ở render_assets trả HTTP 502 (không lẫn 409 preflight), giữ stderr.
        monkeypatch.setattr(local_documents, "chrome_path", lambda: "fake-chrome.exe")

        def fail_render_run(args, **_kwargs):
            raise subprocess.CalledProcessError(139, args, stderr=b"Chrome render crash SIGSEGV")

        monkeypatch.setattr(export_assets, "render_local_assets", _render_fake(fail_render_run))
        r_render = client.post(
            "/api/save-export",
            json={
                "type": "variant-pack",
                "exam": exam,
                "format": "pdf",
                "questionIds": ["q1", "q2", "q3", "q4"],
            },
        )
        assert r_render.status_code == 502, r_render.text
        body_render = r_render.json()
        assert body_render["code"] == "export_render_failed"
        assert body_render["detail"]["stage"] == "render_assets"
        assert body_render["detail"]["returncode"] == 139
        assert "Chrome render crash SIGSEGV" in body_render["detail"]["stderr"]

        # 3) Lỗi công thức từ export-render.mjs trả HTTP 422 (không retry, không lẫn 409).
        bad_math_calls = 0

        def bad_math_run(_args, **_kwargs):
            nonlocal bad_math_calls
            bad_math_calls += 1
            return SimpleNamespace(
                stdout=b'<pre id="result">{"error":"KaTeX parse error: \\\\unknowncmd"}</pre>'
            )

        monkeypatch.setattr(export_assets, "render_local_assets", _render_fake(bad_math_run))
        r_math = client.post(
            "/api/save-export",
            json={"type": "exam", "exam": exam, "format": "pdf", "teacher": False},
        )
        assert r_math.status_code == 422, r_math.text
        assert bad_math_calls == 1
        assert r_math.json()["code"] == "export_render_failed"
        assert r_math.json()["detail"]["kind"] == "render_input_error"

        # 4) Lỗi Chrome ở bước --print-to-pdf của Mã 102 trả HTTP 502 và giữ nguyên mã đề + stderr.
        monkeypatch.setattr(
            local_documents, "render_assets", lambda _m, _f, _c: {"math": {}, "figures": []}
        )
        pdf_calls = 0

        def fail_second_variant_pdf(args, **_kwargs):
            nonlocal pdf_calls
            pdf_calls += 1
            pdf_arg = next(a for a in args if a.startswith("--print-to-pdf="))
            if pdf_calls == 1:
                Path(pdf_arg.split("=", 1)[1]).write_bytes(b"%PDF-1.4\n%Ma101OK\n")
                return SimpleNamespace(returncode=0)
            raise subprocess.CalledProcessError(21, args, stderr=b"PDF print engine failure")

        monkeypatch.setattr(local_documents, "print_local_pdf", _pdf_fake(fail_second_variant_pdf))
        r_pdf = client.post(
            "/api/save-export",
            json={
                "type": "variant-pack",
                "exam": exam,
                "format": "pdf",
                "questionIds": ["q1", "q2", "q3", "q4"],
            },
        )
        assert r_pdf.status_code == 502, r_pdf.text
        body_pdf = r_pdf.json()
        assert body_pdf["code"] == "export_failed"
        assert body_pdf["detail"]["stage"] == "pdf_print"
        assert body_pdf["detail"]["variantCode"] == "102"
        assert body_pdf["detail"]["returncode"] == 21
        assert "PDF print engine failure" in body_pdf["detail"]["stderr"]


def test_be01_transient_windows_chrome_failure_recovers_on_retry(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    exam = _two_passage_table_image_exam()
    monkeypatch.setattr(local_documents, "chrome_path", lambda: "fake-chrome.exe")

    # Lần 1 render_assets trả rỗng (cắt ngân sách), lần 2 trả đúng JSON -> tự phục hồi.
    render_attempts = 0

    def flaky_render(_args, **_kwargs):
        nonlocal render_attempts
        render_attempts += 1
        if render_attempts == 1:
            return SimpleNamespace(stdout=b'<pre id="result"></pre>')
        return SimpleNamespace(
            stdout=b'<pre id="result">{"math":{"x":"<math>x</math>"},"figures":[]}</pre>'
        )

    monkeypatch.setattr(export_assets, "render_local_assets", _render_fake(flaky_render))
    out_assets = export_assets.render_assets(["x"], [], "fake-chrome.exe")
    assert out_assets == {"math": {"x": "<math>x</math>"}, "figures": []}
    assert render_attempts == 2

    # Lần 1 --print-to-pdf lỗi transient, lần 2 thành công -> tự phục hồi.
    monkeypatch.setattr(
        local_documents, "render_assets", lambda _m, _f, _c: {"math": {}, "figures": []}
    )
    pdf_attempts = 0

    def flaky_pdf(args, **_kwargs):
        nonlocal pdf_attempts
        pdf_attempts += 1
        if pdf_attempts == 1:
            raise subprocess.CalledProcessError(1, args, stderr=b"transient profile lock")
        pdf_arg = next(a for a in args if a.startswith("--print-to-pdf="))
        Path(pdf_arg.split("=", 1)[1]).write_bytes(b"%PDF-1.4\n%Recovered\n")
        return SimpleNamespace(returncode=0)

    monkeypatch.setattr(local_documents, "print_local_pdf", _pdf_fake(flaky_pdf))
    res = local_documents.export_file(
        {"type": "exam", "exam": exam, "format": "pdf", "teacher": False},
        tmp_path,
        "http://127.0.0.1:8000",
    )
    assert (tmp_path / res["filename"]).read_bytes().startswith(b"%PDF-1.4")
    assert pdf_attempts == 2

    # Lỗi kéo dài giữ __cause__ gốc cho chẩn đoán nội bộ.
    def always_fail(args, **_kwargs):
        raise subprocess.CalledProcessError(9, args, stderr=b"fatal stderr")

    monkeypatch.setattr(local_documents, "print_local_pdf", _pdf_fake(always_fail))
    with pytest.raises(AIError) as exc_info:
        local_documents.export_file(
            {"type": "exam", "exam": exam, "format": "pdf", "teacher": False},
            tmp_path,
            "http://127.0.0.1:8000",
        )
    assert exc_info.value.http_status == 502
    assert isinstance(exc_info.value.__cause__, subprocess.CalledProcessError)
    diag = get_error_diagnostic(exc_info.value)
    assert diag is not None and diag["returncode"] == 9


@pytest.mark.skipif(not chrome_path(), reason="Cần Chrome/Edge cục bộ để kiểm PDF thật")
def test_be01_real_pdf_single_vs_variant_pack_sequential_and_concurrent(tmp_path: Path) -> None:
    exam = _two_passage_table_image_exam()
    export_assets._MATH_CACHE.clear()
    export_assets._FIGURE_CACHE.clear()
    app = create_app(tmp_path)

    async def _run() -> None:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(
            transport=transport, base_url="http://testserver", timeout=120.0
        ) as client:
            # 1) Chạy riêng: bản đơn Mã 102 vs gói bộ mã PDF
            r_single = await client.post(
                "/api/save-export",
                headers=ORIGIN,
                json={
                    "type": "exam",
                    "exam": exam,
                    "format": "pdf",
                    "teacher": False,
                    "variant": {
                        "questionIds": ["q1", "q2", "q3", "q4"],
                        "offset": 1,
                        "shuffleOptions": True,
                    },
                },
            )
            assert r_single.status_code == 200, r_single.text
            single_bytes = (await client.get(r_single.json()["url"])).content

            r_pack = await client.post(
                "/api/save-export",
                headers=ORIGIN,
                json={
                    "type": "variant-pack",
                    "exam": exam,
                    "format": "pdf",
                    "questionIds": ["q1", "q2", "q3", "q4"],
                    "shuffleOptions": True,
                },
            )
            assert r_pack.status_code == 200, r_pack.text
            pack_bytes = (await client.get(r_pack.json()["url"])).content

            with zipfile.ZipFile(io.BytesIO(pack_bytes)) as zf:
                assert "HOC_SINH/Ma_101.pdf" in zf.namelist()
                assert "HOC_SINH/Ma_102.pdf" in zf.namelist()
                ma101_bytes = zf.read("HOC_SINH/Ma_101.pdf")
                ma102_bytes = zf.read("HOC_SINH/Ma_102.pdf")

            # Kiểm chứng PDF thật cho cả bản đơn Mã 102 và gói Mã 102:
            # - ảnh trong ô bảng có mặt (>= 2 ảnh: richDoc + tables),
            # - công thức không lộ LaTeX thô,
            # - thứ tự ngữ liệu đảo đúng (Điện trường đều trước Dao động điều hòa),
            # - ngắt trang giữ ngữ liệu dính cùng câu đầu (không mồ côi ngữ liệu trên trang riêng),
            # - 0% rò lời giải bản học sinh.
            for pdf_bytes in (single_bytes, ma102_bytes):
                assert pdf_bytes.startswith(b"%PDF-")
                reader = PdfReader(io.BytesIO(pdf_bytes))
                assert len(reader.pages) == 2
                p1_text = reader.pages[0].extract_text() or ""
                p2_text = reader.pages[1].extract_text() or ""
                full_text = p1_text + "\n" + p2_text
                assert "BÍ_MẬT_BE01_" not in full_text
                assert r"\frac" not in full_text and r"\cos" not in full_text
                assert "Điện trường đều" in p1_text and "Câu 1" in p1_text
                assert "câu 1 và câu 2" in p1_text
                assert "Dao động điều hòa" in p2_text and "Câu 3" in p2_text
                assert "từ câu 3 đến câu 4" in p2_text
                assert "Dao động điều hòa" not in p1_text
                assert len(list(reader.pages[1].images)) >= 2

            # Kiểm chứng Mã 101: mỗi ngữ liệu nằm cùng trang với câu đầu của nó (không mồ côi).
            r101 = PdfReader(io.BytesIO(ma101_bytes))
            assert len(r101.pages) >= 2
            r101_texts = [p.extract_text() or "" for p in r101.pages]
            p_nl1 = next(idx for idx, txt in enumerate(r101_texts) if "Dao động điều hòa" in txt)
            p_q1 = next(idx for idx, txt in enumerate(r101_texts) if "Câu 1" in txt)
            p_nl2 = next(idx for idx, txt in enumerate(r101_texts) if "Điện trường đều" in txt)
            p_q3 = next(idx for idx, txt in enumerate(r101_texts) if "Câu 3" in txt)
            assert p_nl1 == p_q1
            assert p_nl2 == p_q3
            assert p_nl1 < p_nl2
            assert len(list(r101.pages[p_q1].images)) >= 2

            # 2) Chạy đồng thời bản đơn + 2 gói bộ mã PDF -> đều trả 200 OK
            concurrent_res = await asyncio.gather(
                client.post(
                    "/api/save-export",
                    headers=ORIGIN,
                    json={
                        "type": "exam",
                        "exam": exam,
                        "format": "pdf",
                        "teacher": False,
                        "variant": {
                            "questionIds": ["q1", "q2", "q3", "q4"],
                            "offset": 1,
                            "shuffleOptions": True,
                        },
                    },
                ),
                client.post(
                    "/api/save-export",
                    headers=ORIGIN,
                    json={
                        "type": "variant-pack",
                        "exam": exam,
                        "format": "pdf",
                        "questionIds": ["q1", "q2", "q3", "q4"],
                        "shuffleOptions": True,
                    },
                ),
                client.post(
                    "/api/save-export",
                    headers=ORIGIN,
                    json={
                        "type": "variant-pack",
                        "exam": exam,
                        "format": "pdf",
                        "questionIds": ["q1", "q2", "q3", "q4"],
                        "shuffleOptions": True,
                    },
                ),
            )
            for resp in concurrent_res:
                assert resp.status_code == 200, resp.text

    asyncio.run(_run())


def test_be01_embed_math_missing_formula_returns_502_not_409() -> None:
    exam = _two_passage_table_image_exam()
    with pytest.raises(AIError) as exc_info:
        exam_html(exam, False, "http://testserver", rendered_math={})
    err = exc_info.value
    assert err.code == "export_render_failed"
    assert err.http_status == 502
    diag = get_error_diagnostic(err)
    assert diag is not None
    assert diag["stage"] == "embed_math"
    assert diag["missingLatex"]
