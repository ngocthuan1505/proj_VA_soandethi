"""Adapter Marker local tùy chọn; không nhập model vào tiến trình FastAPI."""

import asyncio
import importlib.util
import json
import os
import shutil
import sys
import unicodedata
from html.parser import HTMLParser
from pathlib import Path


class MarkerError(Exception):
    pass


class _Text(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self.hidden = 0
        self.math = []

    def handle_starttag(self, tag, attrs):
        if tag in {"script", "style"}:
            self.hidden += 1
        if self.hidden:
            return
        if tag == "math":
            delimiter = "$$" if dict(attrs).get("display") == "block" else "$"
            self.math.append((delimiter, len(self.parts)))
            self.parts.append(delimiter)
        elif tag in {"sup", "sub"}:
            self.parts.append("^{" if tag == "sup" else "_{")
        elif tag == "br":
            self.parts.append("\n")
        elif tag in {"td", "th"}:
            self.parts.append("\t")

    def handle_endtag(self, tag):
        if tag in {"script", "style"}:
            self.hidden = max(0, self.hidden - 1)
            return
        if self.hidden:
            return
        if tag == "math" and self.math:
            delimiter, start = self.math.pop()
            content = "".join(self.parts[start + 1 :]).strip()
            for opening, closing in (("$$", "$$"), ("$", "$"), (r"\(", r"\)"), (r"\[", r"\]")):
                if content.startswith(opening) and content.endswith(closing):
                    content = content[len(opening) : -len(closing)].strip()
                    break
            self.parts[start:] = [delimiter, content, delimiter]
        elif tag in {"sup", "sub"}:
            self.parts.append("}")
        elif tag in {"p", "div", "tr", "li", "h1", "h2", "h3", "table"}:
            self.parts.append("\n")

    def handle_data(self, data):
        if not self.hidden:
            self.parts.append(data)


def marker_page(raw, number):
    pages = raw.get("children") if isinstance(raw, dict) else None
    if (
        not isinstance(pages, list)
        or len(pages) != 1
        or not isinstance(pages[0], dict)
        or pages[0].get("block_type") != "Page"
    ):
        raise MarkerError("Kết quả đọc không khớp trang gốc. Thử đọc lại trang này.")
    root = pages[0]
    blocks = []

    def walk(block):
        if not isinstance(block, dict):
            raise MarkerError("Cấu trúc trang đọc không hợp lệ.")
        if block.get("block_type") in {"PageHeader", "PageFooter"}:
            return
        html = block.get("html")
        if html:
            parser = _Text()
            parser.feed(html)
            text = unicodedata.normalize("NFC", "".join(parser.parts).strip())
            if text:
                if block.get("block_type") == "Equation" and not any(
                    mark in text for mark in ("$", r"\(", r"\[")
                ):
                    text = "$$" + text + "$$"
                blocks.append(
                    {"text": text, "bbox": block.get("bbox"), "type": block.get("block_type")}
                )
        else:
            for child in block.get("children") or []:
                walk(child)

    for child in root.get("children") or []:
        walk(child)
    text = "\n\n".join(b["text"] for b in blocks)
    if not text or len(text) > 100_000:
        raise MarkerError("Trang chưa đọc được hoặc có quá nhiều nội dung. Hãy đối chiếu bản gốc.")
    return {
        "number": number,
        "text": text,
        "blocks": blocks,
        "bbox": root.get("bbox"),
        "method": "marker_local",
        "needsReview": True,
        "needsOCR": False,
    }


def worker_environment():
    allowed = {
        "SYSTEMROOT",
        "WINDIR",
        "PATH",
        "PATHEXT",
        "USERPROFILE",
        "APPDATA",
        "LOCALAPPDATA",
        "TEMP",
        "TMP",
        "PROGRAMFILES",
        "PROGRAMFILES(X86)",
        "COMSPEC",
        "NUMBER_OF_PROCESSORS",
        "PROCESSOR_ARCHITECTURE",
    }
    env = {k: v for k, v in os.environ.items() if k.upper() in allowed}
    env.update(
        {
            "HF_HUB_DISABLE_TELEMETRY": "1",
            "DO_NOT_TRACK": "1",
            "PYTHONIOENCODING": "utf-8",
            "TORCH_DEVICE": "cpu",
        }
    )
    return env


async def marker_pages(source, numbers, workdir, *, timeout=600):
    source, workdir = Path(source).resolve(), Path(workdir).resolve()
    interpreter = os.environ.get("MACH_MARKER_PYTHON")
    if not interpreter:
        interpreter = sys.executable
        cli = shutil.which("marker_single")
        if importlib.util.find_spec("marker") is None and cli:
            candidates = [Path(cli).parent / "python", Path(cli).parent.parent / "python.exe"]
            interpreter = next((str(p) for p in candidates if p.is_file()), interpreter)
    worker = Path(__file__).with_name("marker_worker.py")
    with (Path(workdir) / "worker.log").open("wb") as log:
        process = await asyncio.create_subprocess_exec(
            interpreter,
            "-I",
            str(worker),
            str(source),
            json.dumps(numbers),
            env=worker_environment(),
            cwd=workdir,
            stdout=asyncio.subprocess.PIPE,
            stderr=log,
            limit=2_000_000,
        )
        assert process.stdout is not None
        try:
            for number in numbers:
                line = await asyncio.wait_for(process.stdout.readline(), timeout)
                if not line:
                    raise MarkerError(
                        "Máy chưa chạy được bộ đọc local. Kiểm tra cài đặt Marker hoặc thử lại."
                    )
                try:
                    event = json.loads(line)
                    if not isinstance(event, dict) or event.get("page") != number:
                        raise ValueError
                    try:
                        yield marker_page(event["result"], number)
                    except MarkerError:
                        yield {
                            "number": number,
                            "text": "",
                            "needsOCR": True,
                            "needsReview": True,
                            "method": "marker_local",
                            "error": "Trang chưa đọc rõ. Thử lại hoặc gõ đối chiếu bản gốc.",
                        }
                except (ValueError, KeyError, TypeError) as exc:
                    raise MarkerError(
                        "Bộ đọc trả kết quả chưa hợp lệ. Thử đọc lại trang này."
                    ) from exc
            if await asyncio.wait_for(process.wait(), 30):
                raise MarkerError("Bộ đọc local dừng bất thường. Các trang đã đọc vẫn được giữ.")
        finally:
            if process.returncode is None:
                process.kill()
                await process.wait()
