"""Đọc dần trường trả lời công khai của AGY; không phát JSON hay suy luận nội bộ."""

import asyncio
import json
import re

import anyio


def partial_chat_message(raw: str) -> str:
    text = re.sub(r"^```(?:json)?\s*", "", raw.lstrip())
    if not text.startswith("{"):
        return ""
    decoder = json.JSONDecoder()
    pos = 1
    try:
        while pos < len(text):
            while pos < len(text) and text[pos] in " \r\n\t,":
                pos += 1
            key, pos = decoder.raw_decode(text, pos)
            if not isinstance(key, str):
                return ""
            while pos < len(text) and text[pos].isspace():
                pos += 1
            if pos >= len(text) or text[pos] != ":":
                return ""
            pos += 1
            while pos < len(text) and text[pos].isspace():
                pos += 1
            if key != "message":
                _, pos = decoder.raw_decode(text, pos)
                continue
            if pos >= len(text) or text[pos] != '"':
                return ""
            start = pos + 1
            pos = start
            while pos < len(text) and text[pos] != '"':
                if text[pos] == "\\":
                    if pos + 1 >= len(text):
                        break
                    if text[pos + 1] == "u":
                        if not re.fullmatch(r"[0-9a-fA-F]{4}", text[pos + 2 : pos + 6]):
                            break
                        pos += 6
                    elif text[pos + 1] in '"\\/bfnrt':
                        pos += 2
                    else:
                        return ""
                else:
                    if ord(text[pos]) < 32:
                        return ""
                    pos += 1
            value = json.loads('"' + text[start:pos] + '"')
            if value and 0xD800 <= ord(value[-1]) <= 0xDBFF:
                value = value[:-1]
            if any(0xD800 <= ord(char) <= 0xDFFF for char in value):
                return ""
            # Các payload lồng nhau được bộ đọc kết quả cuối kiểm tra riêng.
            return "" if value.lstrip().startswith("{") else value
    except (ValueError, IndexError):
        pass
    return ""


async def stream_agy_chat(call, body, sanitize, *, heartbeat_seconds=10.0):
    queue: asyncio.Queue[str | None] = asyncio.Queue(maxsize=64)

    async def run():
        try:
            result = await call("chat", body, stream=True, on_delta=queue.put)
        except asyncio.CancelledError:
            raise
        except Exception:
            await queue.put(None)
            raise
        await queue.put(None)
        return result

    task = asyncio.create_task(run())
    raw, sent = "", ""
    try:
        while True:
            try:
                chunk = await asyncio.wait_for(queue.get(), timeout=heartbeat_seconds)
            except TimeoutError:
                yield {"type": "status", "phase": "waiting"}
                continue
            if chunk is None:
                break
            raw = (raw + chunk)[:100_000]
            public_text = sanitize(partial_chat_message(raw))[:12000]
            if public_text.startswith(sent) and len(public_text) > len(sent):
                yield {"type": "delta", "text": public_text[len(sent) :]}
                sent = public_text
        yield {"type": "result", "response": await task, "sent": sent}
    finally:
        with anyio.CancelScope(shield=True):
            if not task.done():
                task.cancel()
            await asyncio.gather(task, return_exceptions=True)
