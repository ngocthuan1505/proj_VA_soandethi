"""Xóa cache từ thread HTTP không được làm lỗi lượt AI đang đọc trong event loop."""

import threading
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor, TimeoutError

from mach_backend.ai_cache import AIResponseCache


def test_clear_during_cache_hit_returns_snapshot_without_key_error():
    selected, release = threading.Event(), threading.Event()

    class PausedEntries(OrderedDict):
        def move_to_end(self, key, last=True):
            super().move_to_end(key, last)
            selected.set()
            assert release.wait(2)

    cache = AIResponseCache()
    cache.entries = PausedEntries()
    expected = {"content": '{"answer":1}'}
    cache.put("one", expected)
    with ThreadPoolExecutor(max_workers=2) as pool:
        reading = pool.submit(cache.get, "one")
        assert selected.wait(2)
        clearing = pool.submit(cache.clear)
        try:
            # Trước sửa, clear hoàn tất ở đây làm get ném KeyError. Sau sửa, nó chờ reader.
            try:
                clearing.result(timeout=0.05)
            except TimeoutError:
                pass
        finally:
            release.set()
        assert reading.result(timeout=2) == expected
        clearing.result(timeout=2)
    assert cache.get("one") is None and cache.size == 0


def test_concurrent_cache_writes_clear_and_reads_keep_size_accounting():
    cache = AIResponseCache(max_entries=8, max_bytes=4096)
    start = threading.Barrier(3)

    def write():
        start.wait()
        for i in range(500):
            cache.put(str(i % 12), {"content": '{"answer":1}'})

    def clear():
        start.wait()
        for _ in range(500):
            cache.clear()

    def read():
        start.wait()
        for i in range(500):
            result = cache.get(str(i % 12))
            assert result is None or result == {"content": '{"answer":1}'}

    with ThreadPoolExecutor(max_workers=3) as pool:
        jobs = [pool.submit(fn) for fn in (write, clear, read)]
        for job in jobs:
            job.result(timeout=5)
    assert cache.size == sum(entry[2] for entry in cache.entries.values())
    assert 0 <= cache.size <= cache.max_bytes
    assert len(cache.entries) <= cache.max_entries
