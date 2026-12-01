"""Nguồn tự tạo: PDF có chữ/scan/mật khẩu; nhận dạng dùng fixture, không gọi AI."""

import asyncio
import base64
import io
import json
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from pypdf import PdfReader, PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject, NumberObject

from mach_backend.ai_contract import (
    AIError,
    AIJob,
    Evidence,
    Locator,
    SourceFragment,
    validate_evidence,
)
from mach_backend.local_documents import extract_text
from mach_backend.local_workspace import create_app
from mach_backend.source_ocr import read_source


def data_url(data, mime="application/pdf"):
    return "data:" + mime + ";base64," + base64.b64encode(data).decode()


def pdf(*texts, password=None):
    writer = PdfWriter()
    for text in texts:
        page = writer.add_blank_page(width=600, height=800)
        if text:
            font = DictionaryObject(
                {
                    NameObject("/Type"): NameObject("/Font"),
                    NameObject("/Subtype"): NameObject("/Type1"),
                    NameObject("/BaseFont"): NameObject("/Helvetica"),
                }
            )
            page[NameObject("/Resources")] = DictionaryObject(
                {NameObject("/Font"): DictionaryObject({NameObject("/F1"): font})}
            )
            stream = DecodedStreamObject()
            stream.set_data(f"BT /F1 12 Tf 50 700 Td ({text}) Tj ET".encode())
            page[NameObject("/Contents")] = writer._add_object(stream)
        elif text is None:
            image = DecodedStreamObject()
            image.update(
                {
                    NameObject("/Type"): NameObject("/XObject"),
                    NameObject("/Subtype"): NameObject("/Image"),
                    NameObject("/Width"): NumberObject(8),
                    NameObject("/Height"): NumberObject(8),
                    NameObject("/ColorSpace"): NameObject("/DeviceGray"),
                    NameObject("/BitsPerComponent"): NumberObject(1),
                }
            )
            # Chữ số 2 dưới dạng bitmap 8×8, mỗi byte là một hàng ảnh.
            image.set_data(bytes.fromhex("ff c3 bd fd f3 cf 81 ff"))
            page[NameObject("/Resources")] = DictionaryObject(
                {
                    NameObject("/XObject"): DictionaryObject(
                        {NameObject("/Scan"): writer._add_object(image)}
                    )
                }
            )
            stream = DecodedStreamObject()
            stream.set_data(b"q 96 0 0 96 50 600 cm /Scan Do Q")
            page[NameObject("/Contents")] = writer._add_object(stream)
    if password:
        writer.encrypt(password)
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


@pytest.fixture
def mixed_pdf():
    return pdf("Page one", None, "Page three")


def test_mixed_pdf_local_preserves_text_and_marks_only_scan_for_ocr(mixed_pdf):
    result = extract_text("mixed.pdf", data_url(mixed_pdf))

    assert result["sentToAI"] is False
    assert result["pages"] == [
        {"number": 1, "text": "Page one", "needsOCR": False},
        {"number": 2, "text": "", "needsOCR": True},
        {"number": 3, "text": "Page three", "needsOCR": False},
    ]


def test_mixed_pdf_ocr_preserves_original_page_order(mixed_pdf):
    expected_pages = [(1, "Page one"), (2, "2"), (3, "Page three")]

    async def model(purpose, body):
        assert purpose == "source_ocr"
        assert body["document"]["mimeType"] == "application/pdf"
        assert base64.b64decode(body["document"]["data"]) == mixed_pdf
        return {
            "content": json.dumps(
                {
                    "pages": [
                        {"number": number, "text": text, "uncertain": False}
                        for number, text in expected_pages
                    ],
                    "notes": "",
                }
            )
        }

    result = asyncio.run(
        read_source({"name": "mixed.pdf", "consent": True}, data_url(mixed_pdf), model)
    )

    assert [(page["number"], page["text"]) for page in result["pages"]] == expected_pages


def test_pdf_text_local_preserves_pages_without_ai():
    result = extract_text("source.pdf", data_url(pdf("Page one", "Page two")))
    assert result["method"] == "pypdf_local_text" and result["sentToAI"] is False
    assert [p["number"] for p in result["pages"]] == [1, 2]
    assert "Page one" in result["pages"][0]["text"] and "Page two" in result["pages"][1]["text"]


def test_selective_ocr_maps_attachment_positions_to_citation_pages():
    binary = pdf("Page one", None, "Page three", None, "Page five", None)

    async def model(purpose, body):
        assert purpose == "source_ocr"
        attachment = PdfReader(io.BytesIO(base64.b64decode(body["document"]["data"])))
        assert len(attachment.pages) == 2
        assert all("/Scan" in page["/Resources"]["/XObject"] for page in attachment.pages)
        instruction = body["messages"][0]["content"]
        assert "vị trí vật lý trong tệp đính kèm, bắt đầu từ 1" in instruction
        return {
            "content": json.dumps(
                {
                    "pages": [
                        {"number": 1, "text": "Printed page 2: $x^2$", "uncertain": False},
                        {"number": 2, "text": "Printed page 4: $y^2$", "uncertain": True},
                    ],
                    "notes": "",
                }
            )
        }

    response = asyncio.run(
        read_source(
            {"name": "mixed.pdf", "consent": True},
            data_url(binary),
            model,
            page_numbers=[4, 3, 2, 2],
            only_needs_ocr=True,
        )
    )

    assert [page["number"] for page in response["pages"]] == [2, 4]
    structured = response["structured"]
    assert [(block["page"], block["latex"]) for block in structured["math_blocks"]] == [
        (2, "x^2"),
        (4, "y^2"),
    ]
    assert {region["page"] for region in structured["uncertain_regions"]} == {4}
    assert "--- Trang 4 ---\nPrinted page 4" in structured["full_text"]
    source_id = uuid4()
    sources = tuple(
        SourceFragment(
            ownerId="fixture",
            sourceId=source_id,
            sourceVersion=1,
            locator=Locator(kind="page", index=page["number"]),
            text=page["text"],
        )
        for page in response["pages"]
    )
    job = AIJob(jobId=uuid4(), examId=uuid4(), baseRevision=1, ownerId="fixture", sources=sources)
    citation = Evidence(
        sourceId=source_id,
        sourceVersion=1,
        locator=Locator(kind="page", index=4),
        quote="Printed page 4: $y^2$",
    )
    validate_evidence(job, (citation,))
    with pytest.raises(AIError, match="vị trí nguồn"):
        validate_evidence(job, (citation.model_copy(update={"locator": sources[0].locator}),))


@pytest.mark.parametrize(
    "binary,code",
    [
        (b"not a pdf", "invalid_document"),
        (pdf("", password="secret"), "encrypted_document"),
        (pdf(*[""] * 101), "document_limit"),
        (pdf(""), "document_ai_consent"),
    ],
)
def test_bad_encrypted_oversized_scan_pdf_never_silently_succeeds(binary, code):
    with pytest.raises(AIError) as e:
        extract_text("test.pdf", data_url(binary))
    assert e.value.code == code


@pytest.mark.parametrize("name", ["scan.pdf", "scan.png"])
def test_ocr_consent_preview_and_original_page_are_preserved(tmp_path, name):
    if name.endswith(".pdf"):
        content = pdf("", "")
    else:
        output = io.BytesIO()
        Image.new("RGB", (8, 8), "white").save(output, "PNG")
        content = output.getvalue()
    calls = []

    async def model(purpose, body):
        calls.append((purpose, body))
        return {
            "content": json.dumps(
                {
                    "pages": [
                        {
                            "number": 1,
                            "text": r"Nguồn tự viết $\sqrt{49}$ [không rõ] cần đối chiếu.",
                            "uncertain": True,
                        },
                        *(
                            [
                                {
                                    "number": 2,
                                    "text": "Trang thứ hai để đối chiếu.",
                                    "uncertain": False,
                                }
                            ]
                            if name.endswith(".pdf")
                            else []
                        ),
                    ],
                    "notes": "Đối chiếu chữ mờ.",
                }
            ).replace(r"\\sqrt", r"\sqrt")
        }

    with TestClient(
        create_app(tmp_path, agent_call=model), headers={"Origin": "http://testserver"}
    ) as client:
        client.put(
            "/api/kv", json={"key": "file:sample", "value": data_url(content)}
        ).raise_for_status()
        request = {"fileId": "sample", "name": name}
        result = client.post("/api/extract", json=request)
        assert (
            result.status_code == 409
            and result.json()["code"] == "document_ai_consent"
            and not calls
        )
        result = client.post("/api/extract", json={**request, "keepScan": True})
        assert result.status_code == 200, result.text
        kept = result.json()
        assert kept["method"] == "original_only"
        assert kept["needsReview"] and not kept["sentToAI"] and not calls
        assert [page["number"] for page in kept["pages"]] == (
            [1, 2] if name.endswith(".pdf") else [1]
        )
        assert all(page["needsOCR"] and page["needsReview"] for page in kept["pages"])
        assert all(not page["text"].strip() for page in kept["pages"])
        result = client.post("/api/extract", json={**request, "consent": True, "keepScan": True})
        assert result.status_code == 200, result.text
        assert result.json()["needsReview"] and result.json()["sentToAI"]
        assert result.json()["pages"][0]["uncertain"] and result.json()["pages"][0]["number"] == 1
        assert r"$\sqrt{49}$" in result.json()["pages"][0]["text"]
        assert len(calls) == 1 and calls[0][0] == "source_ocr"
        assert client.get("/api/kv?key=state").json()["value"] is None
        if name.endswith("pdf"):
            original = client.get("/api/source-file/sample")
            assert (
                original.content == content
                and original.headers["content-type"] == "application/pdf"
            )


@pytest.mark.parametrize("route", ["/api/extract", "/api/ai/matrix"])
def test_invalid_or_disguised_image_is_rejected_before_ocr_and_never_stored(tmp_path, route):
    async def unexpected_call(*_):
        pytest.fail("Không được gọi AI khi tệp không hợp lệ.")

    jpeg = io.BytesIO()
    Image.new("RGB", (8, 8), "white").save(jpeg, "JPEG")
    with TestClient(
        create_app(tmp_path, agent_call=unexpected_call), headers={"Origin": "http://testserver"}
    ) as client:
        before = client.get("/api/kv?key=state").json()
        for name, raw in (
            ("scan.png", b"\x89PNG\r\n\x1a\nfixture"),
            ("scan.png", jpeg.getvalue()),
            ("scan.jpg", jpeg.getvalue()[:-12]),
        ):
            mime = "image/jpeg" if name.endswith(".jpg") else "image/png"
            for consent in (False, True):
                response = client.post(
                    route,
                    json={
                        "name": name,
                        "data": data_url(raw, mime),
                        "consent": consent,
                    },
                )
                assert response.status_code == 409
                assert response.json()["code"] == "invalid_document"
        assert client.get("/api/kv?key=state").json() == before
        with client.app.state.store.connect() as db:
            assert db.execute("SELECT COUNT(*) FROM kv").fetchone() == (0,)


def test_extract_rejects_file_over_15_mib_without_adding_source(tmp_path):
    with TestClient(create_app(tmp_path), headers={"Origin": "http://testserver"}) as client:
        oversized = data_url(b"A" * (15 * 1024 * 1024 + 1), "text/plain")
        response = client.post(
            "/api/extract",
            json={"name": "nguon.txt", "data": oversized},
        )
        assert response.status_code == 409 and response.json()["code"] == "invalid_document"
        with client.app.state.store.connect() as db:
            assert db.execute("SELECT COUNT(*) FROM kv").fetchone() == (0,)


@pytest.mark.parametrize("numbers", [[1, 1], [2], [1, 3]])
def test_ocr_cannot_drop_or_invent_page_numbers(tmp_path, numbers):
    async def model(*_):
        return {
            "content": json.dumps(
                {
                    "pages": [
                        {"number": n, "text": "Nguồn thử", "uncertain": False} for n in numbers
                    ],
                    "notes": "",
                }
            )
        }

    with TestClient(
        create_app(tmp_path, agent_call=model), headers={"Origin": "http://testserver"}
    ) as client:
        client.put("/api/kv", json={"key": "file:sample", "value": data_url(pdf("", ""))})
        result = client.post(
            "/api/extract", json={"fileId": "sample", "name": "scan.pdf", "consent": True}
        )
        assert result.status_code == 409 and result.json()["code"] == "invalid_document_reading"


def test_ocr_rejects_large_pdf_before_ai(tmp_path):
    async def forbidden(*_):
        pytest.fail("Không được gửi PDF quá20trang tớiAI")

    with TestClient(
        create_app(tmp_path, agent_call=forbidden), headers={"Origin": "http://testserver"}
    ) as client:
        client.put("/api/kv", json={"key": "file:sample", "value": data_url(pdf(*[""] * 21))})
        result = client.post(
            "/api/extract", json={"fileId": "sample", "name": "scan.pdf", "consent": True}
        )
        assert result.status_code == 409 and result.json()["code"] == "document_limit"
