"""Cache AI trong RAM, giới hạn dung lượng và tách theo đối tượng kho người dùng."""

import hashlib
import json
import time
from collections import OrderedDict
from copy import deepcopy


class AIResponseCache:
    def __init__(
        self, *, ttl=900, max_entries=128, max_bytes=4 * 1024 * 1024, clock=time.monotonic
    ):
        self.ttl = ttl
        self.max_entries = max_entries
        self.max_bytes = max_bytes
        self.clock = clock
        self.entries = OrderedDict()
        self.size = 0

    def key(self, *parts):
        raw = json.dumps(parts, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
        return hashlib.sha256(raw.encode()).hexdigest()

    def clear(self):
        self.entries.clear()
        self.size = 0

    def get(self, key):
        now = self.clock()
        for old in list(self.entries):
            if self.entries[old][0] <= now:
                self.size -= self.entries.pop(old)[2]
        if key not in self.entries:
            return None
        self.entries.move_to_end(key)
        return deepcopy(self.entries[key][1])

    def put(self, key, value):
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
    stamp = repr(getattr(owner, "connection_stamp", None))
    stamp = hashlib.sha256(stamp.encode()).hexdigest()
    if getattr(owner, "_response_cache_stamp", None) != stamp:
        owner._response_cache = AIResponseCache()
        owner._response_cache_stamp = stamp
    return owner._response_cache
