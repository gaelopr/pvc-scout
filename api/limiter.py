"""In-process sliding-window rate limiter.

Deliberately small: the inference service runs as a single process on one CPU,
so a per-process window is enough to stop a runaway client. If this ever runs
with several workers or behind a load balancer, move the counter to Redis —
the interface (`allow`, `reset`) is the only thing callers see.
"""
from __future__ import annotations

import os
import threading
import time
from collections import deque

LIMIT = int(os.environ.get("PVC_RATE_LIMIT", "40"))
WINDOW_SECONDS = float(os.environ.get("PVC_RATE_WINDOW", "60"))
MAX_CLIENTS = 4096

_lock = threading.Lock()
_hits: dict[str, deque[float]] = {}


def allow(key: str, now: float | None = None) -> tuple[bool, float]:
    """Record one hit for `key`. Returns (allowed, seconds_until_a_slot_frees)."""
    moment = time.monotonic() if now is None else now
    with _lock:
        bucket = _hits.setdefault(key, deque())
        while bucket and moment - bucket[0] > WINDOW_SECONDS:
            bucket.popleft()
        if len(bucket) >= LIMIT:
            return False, max(0.0, WINDOW_SECONDS - (moment - bucket[0]))
        bucket.append(moment)
        if len(_hits) > MAX_CLIENTS:
            for stale in list(_hits)[: MAX_CLIENTS // 4]:
                _hits.pop(stale, None)
        return True, 0.0


def reset() -> None:
    with _lock:
        _hits.clear()


def describe() -> dict:
    return {"limit": LIMIT, "windowSeconds": WINDOW_SECONDS}
