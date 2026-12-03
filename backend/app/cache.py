"""OWNER: B3. In-memory result cache.

Key: (underlying, trading_date, callWallMethod, topN). Each entry remembers the
fixture file's mtime; a different mtime is a miss and drops the old entry.
"""

from __future__ import annotations

import threading
from typing import Any

CacheKey = tuple[str, str, str, int]


class ResultCache:
    def __init__(self) -> None:
        self._entries: dict[CacheKey, tuple[int, dict[str, Any]]] = {}
        self._lock = threading.Lock()
        self.hits = 0
        self.misses = 0

    def get(self, key: CacheKey, mtime_ns: int) -> dict[str, Any] | None:
        with self._lock:
            entry = self._entries.get(key)
            if entry is not None and entry[0] == mtime_ns:
                self.hits += 1
                return entry[1]
            if entry is not None:
                del self._entries[key]  # file changed since this result was built
            self.misses += 1
            return None

    def put(self, key: CacheKey, mtime_ns: int, body: dict[str, Any]) -> None:
        with self._lock:
            self._entries[key] = (mtime_ns, body)

    def clear(self) -> None:
        with self._lock:
            self._entries.clear()
