"""Request limits that stop one visitor, or a bot, from overloading the server or spending
the whole image-provider budget.

Two kinds of limit are used:
  * per visitor: how many requests one IP address may make in an hour;
  * for everyone together: how many paid image requests the whole site may make in a day.
    This one can't be dodged by changing IP address, so it caps the worst-case bill.

Counts are kept in memory. They reset when the server restarts, and each server process
keeps its own counts.
"""
from collections import deque
import math
import time

from fastapi import HTTPException, Request

HOUR = 60 * 60
DAY = 24 * HOUR
# Visitors that are tracked at once. Old entries are dropped first, so a flood of fake
# addresses can't use up memory.
MAX_TRACKED_KEYS = 50_000


class SlidingWindowLimiter:
    """Remembers when each key made a request, for one bucket (such as "generation")."""

    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = {}

    def _recent(self, key: str, window: float, now: float) -> deque[float]:
        hits = self._hits.get(key)
        if hits is None:
            return deque()
        while hits and hits[0] <= now - window:
            hits.popleft()
        if not hits:
            del self._hits[key]
        return hits

    def retry_after(self, key: str, limit: int, window: float, now: float | None = None) -> int:
        """0 when the key may make another request, otherwise the seconds until it may."""
        now = time.monotonic() if now is None else now
        hits = self._recent(key, window, now)
        if len(hits) < limit:
            return 0
        return max(1, math.ceil(hits[0] + window - now))

    def record(self, key: str, now: float | None = None) -> None:
        now = time.monotonic() if now is None else now
        if key not in self._hits and len(self._hits) >= MAX_TRACKED_KEYS:
            # Dicts keep insertion order, so this drops the visitors seen longest ago.
            for old_key in list(self._hits)[: MAX_TRACKED_KEYS // 10]:
                del self._hits[old_key]
        self._hits.setdefault(key, deque()).append(now)

    def clear(self) -> None:
        self._hits.clear()


LIMITERS: dict[str, SlidingWindowLimiter] = {}


def limiter(bucket: str) -> SlidingWindowLimiter:
    return LIMITERS.setdefault(bucket, SlidingWindowLimiter())


def reset_all() -> None:
    for item in LIMITERS.values():
        item.clear()


def client_ip(request: Request) -> str:
    """The visitor's IP address.

    Behind the website's proxy every request comes from the proxy, so the first address in
    X-Forwarded-For is used. Someone calling the API directly can fake that header; the
    site-wide daily limit still applies to them.
    """
    forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    if forwarded:
        return forwarded[:64]
    return request.client.host if request.client else "unknown"


def _wait_text(seconds: int) -> str:
    minutes = max(1, math.ceil(seconds / 60))
    if minutes < 60:
        return f"{minutes} minute" + ("" if minutes == 1 else "s")
    hours = math.ceil(minutes / 60)
    return f"{hours} hour" + ("" if hours == 1 else "s")


def enforce(request: Request, bucket: str, per_hour: int, *, daily_budget: int | None = None) -> None:
    """Raise 429 when this visitor, or the whole site, is over its limit; otherwise count it.

    A limit of 0 or less turns that limit off.
    """
    ip = client_ip(request)
    visitor = limiter(bucket)
    if per_hour > 0:
        wait = visitor.retry_after(ip, per_hour, HOUR)
        if wait:
            raise HTTPException(
                status_code=429,
                detail=f"You've reached the limit of {per_hour} requests an hour. Please try again in {_wait_text(wait)}.",
                headers={"Retry-After": str(wait)},
            )
    site = limiter("site-daily-paid")
    if daily_budget is not None and daily_budget > 0:
        wait = site.retry_after("all", daily_budget, DAY)
        if wait:
            raise HTTPException(
                status_code=429,
                detail="StickerLab has reached its daily limit. Please try again tomorrow.",
                headers={"Retry-After": str(wait)},
            )
    if per_hour > 0:
        visitor.record(ip)
    if daily_budget is not None and daily_budget > 0:
        site.record("all")
