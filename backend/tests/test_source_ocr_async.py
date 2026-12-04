"""PDF OCR không chặn tiến độ các yêu cầu khác khi đọc hoặc tạo tệp con."""

import asyncio
import base64
import io
import json
import threading

import pytest
from pypdf import PdfReader, PdfWriter

from mach_backend import source_ocr


@pytest.mark.parametrize("stage", ["reader", "writer"])
def test_pdf_preparation_keeps_event_loop_responsive(monkeypatch, stage):
    writer = PdfWriter()
    writer.add_blank_page(width=100, height=100)
    writer.add_blank_page(width=100, height=100)
    binary = io.BytesIO()
    writer.write(binary)
    data = "data:application/pdf;base64," + base64.b64encode(binary.getvalue()).decode()

    async def run():
        loop = asyncio.get_running_loop()
        progressed = threading.Event()

        def slow_pdf_step():
            # An unrelated event-loop callback must run while PDF work waits.
            loop.call_soon_threadsafe(progressed.set)
            assert progressed.wait(2), "PDF preparation blocked the event loop"

        def reader(*args, **kwargs):
            slow_pdf_step()
            return PdfReader(*args, **kwargs)

        class Writer(PdfWriter):
            def write(self, stream):
                slow_pdf_step()
                return super().write(stream)

        monkeypatch.setattr(
            source_ocr,
            "PdfReader" if stage == "reader" else "PdfWriter",
            reader if stage == "reader" else Writer,
        )

        async def model(purpose, body):
            assert purpose == "source_ocr"
            attachment = PdfReader(io.BytesIO(base64.b64decode(body["document"]["data"])))
            assert len(attachment.pages) == 1
            return {
                "content": json.dumps(
                    {
                        "pages": [
                            {"number": 1, "text": "Fixture OCR page two", "uncertain": False}
                        ],
                        "notes": "",
                    }
                )
            }

        result = await source_ocr.read_source(
            {"name": "fixture.pdf", "consent": True}, data, model, page_numbers=[2]
        )
        assert progressed.is_set()
        assert [(p["number"], p["text"]) for p in result["pages"]] == [(2, "Fixture OCR page two")]

    asyncio.run(run())
