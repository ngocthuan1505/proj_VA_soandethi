"""Cache AI trong RAM, giới hạn dung lượng và tách theo đối tượng kho người dùng."""

import asyncio
import hashlib
import json
import threading
import time
from collections import OrderedDict
from contextlib import asynccontextmanager
from copy import deepcopy
from typing import NotRequired, TypedDict

from mach_backend.ai_contract import AIError


class _InflightSlot(TypedDict):
    lock: asyncio.Lock
    users: int
    error: NotRequired[Exception]


class AIResponseCache:
    def __init__(
        self, *, ttl=900, max_entries=128, max_bytes=4 * 1024 * 1024, clock=time.monotonic
    ):
        self.ttl = ttl
        self.max_entries = max_entries
        self.max_bytes = max_bytes
        self.clock = clock
        self._lock = threading.RLock()
        self.entries = OrderedDict()
        self.size = 0
        self.inflight = {}

    def key(self, *parts):
        raw = json.dumps(parts, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
        return hashlib.sha256(raw.encode()).hexdigest()

    def clear(self):
        with self._lock:
            # Lượt mới sau thao tác xóa không nhập vào nhóm yêu cầu đang chạy trước đó.
            self.inflight.clear()
            self.entries.clear()
            self.size = 0

    def discard(self, key):
        with self._lock:
            entry = self.entries.pop(key, None)
            if entry is not None:
                self.size -= entry[2]

    def get(self, key):
        with self._lock:
            now = self.clock()
            for old in list(self.entries):
                if self.entries[old][0] <= now:
                    self.size -= self.entries.pop(old)[2]
            if key not in self.entries:
                return None
            self.entries.move_to_end(key)
            return deepcopy(self.entries[key][1])

    def put(self, key, value):
        with self._lock:
            # Không giữ lỗi, phản hồi rỗng hoặc JSON sai cú pháp.
            if not isinstance(value, dict) or value.get("error") or value.get("ok") is False:
                return
            content = value.get("content")
            if isinstance(content, str):
                try:
                    if not isinstance(json.loads(content), (dict, list)):
                        return
                except ValueError:
                    return
            elif not isinstance(content, (dict, list)):
                return
            size = len(json.dumps(value, ensure_ascii=False).encode())
            if size > self.max_bytes or self.max_entries <= 0 or self.ttl <= 0:
                return
            if key in self.entries:
                self.size -= self.entries.pop(key)[2]
            self.entries[key] = (self.clock() + self.ttl, deepcopy(value), size)
            self.size += size
            while len(self.entries) > self.max_entries or self.size > self.max_bytes:
                self.size -= self.entries.popitem(last=False)[1][2]


def owner_cache(owner):
    """Đổi kết nối/model làm mất hiệu lực cache; không ghi prompt hay key xuống đĩa."""
    if owner is None:
        return None
    raw_enabled = getattr(owner, "enabled_ai_providers", None)
    if isinstance(raw_enabled, (set, frozenset)):
        enabled_key: object = tuple(sorted(str(item) for item in raw_enabled))
    elif isinstance(raw_enabled, (list, tuple)):
        enabled_key = tuple(raw_enabled)
    else:
        enabled_key = raw_enabled
    stamp_payload = (
        getattr(owner, "connection_stamp", None),
        enabled_key,
        getattr(owner, "gemini_model", None),
        getattr(owner, "review_gemini_model", None),
        getattr(owner, "model", None),
        getattr(owner, "review_model", None),
    )
    stamp = hashlib.sha256(repr(stamp_payload).encode()).hexdigest()
    if getattr(owner, "_response_cache_stamp", None) != stamp:
        owner._response_cache = AIResponseCache()
        owner._response_cache_stamp = stamp
    return owner._response_cache


@asynccontextmanager
async def cached_request_slot(cache, key, remaining_time=None):
    """Yêu cầu trùng trong cùng kho/loop chờ kết quả cache thay vì gọi model lần nữa."""
    if (
        cache is None
        or key is None
        or cache.ttl <= 0
        or cache.max_entries <= 0
        or cache.max_bytes <= 0
    ):
        yield
        return
    token = (asyncio.get_running_loop(), key)
    slot: _InflightSlot | None = cache.inflight.get(token)
    if slot is None or "error" in slot:
        slot = {"lock": asyncio.Lock(), "users": 0}
        cache.inflight[token] = slot
    slot["users"] += 1
    acquired = False
    try:
        if remaining_time is None:
            await slot["lock"].acquire()
        else:
            seconds = remaining_time()
            if seconds <= 0:
                raise AIError("timeout", "Đã hết thời gian toàn tác vụ; bản đề giữ nguyên.")
            try:
                async with asyncio.timeout(seconds):
                    await slot["lock"].acquire()
            except TimeoutError:
                raise AIError(
                    "timeout", "Đã hết thời gian chờ kết quả AI dùng chung; bản đề giữ nguyên."
                ) from None
        acquired = True
        if remaining_time is not None:
            remaining_time()
        # Chia sẻ lỗi cho các người gọi đã cùng chờ, không cache lỗi cho lượt sau.
        if "error" in slot:
            raise slot["error"]
        try:
            yield
        except Exception as error:
            # Hạn thời gian/ngân sách của người dẫn đầu không được làm hỏng người chờ.
            if not isinstance(error, AIError) or error.code not in {
                "timeout",
                "call_budget",
                "provider_timeout",
            }:
                slot["error"] = error
            raise
    finally:
        if acquired:
            slot["lock"].release()
        slot["users"] -= 1
        if not slot["users"] and cache.inflight.get(token) is slot:
            cache.inflight.pop(token, None)
