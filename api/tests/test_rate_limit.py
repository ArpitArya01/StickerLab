"""Request limits: per visitor per hour, and for the whole site per day."""
from fastapi.testclient import TestClient

import app as app_module
from config import Settings
from services import rate_limit
from services.rate_limit import HOUR, SlidingWindowLimiter

client = TestClient(app_module.app)


def test_limiter_allows_up_to_the_limit_then_reports_the_wait():
    limiter = SlidingWindowLimiter()
    for second in range(3):
        assert limiter.retry_after("1.2.3.4", 3, HOUR, now=1000.0 + second) == 0
        limiter.record("1.2.3.4", now=1000.0 + second)
    # The oldest request (at 1000 s) leaves the window at 1000 + 3600 s.
    assert limiter.retry_after("1.2.3.4", 3, HOUR, now=1010.0) == 3590
    assert limiter.retry_after("5.6.7.8", 3, HOUR, now=1010.0) == 0


def test_limiter_frees_a_slot_once_the_oldest_request_is_an_hour_old():
    limiter = SlidingWindowLimiter()
    for second in range(3):
        limiter.record("1.2.3.4", now=1000.0 + second)
    assert limiter.retry_after("1.2.3.4", 3, HOUR, now=1000.0 + HOUR) == 0


def test_limiter_forgets_old_visitors_when_it_tracks_too_many(monkeypatch):
    monkeypatch.setattr(rate_limit, "MAX_TRACKED_KEYS", 10)
    limiter = SlidingWindowLimiter()
    for number in range(25):
        limiter.record(f"10.0.0.{number}", now=1.0)
    assert len(limiter._hits) <= 10
    assert "10.0.0.24" in limiter._hits


def _start_generation(monkeypatch, ip: str, **settings):
    monkeypatch.setattr(app_module, "get_settings", lambda: Settings(fal_key="test-key", **settings))

    async def fake_run_generation_job(_job_id, _settings):
        return None

    monkeypatch.setattr(app_module, "run_generation_job", fake_run_generation_job)
    return client.post("/api/generate", json={"prompt": "A happy monkey"}, headers={"X-Forwarded-For": ip})


def test_generate_blocks_a_visitor_after_the_hourly_limit(monkeypatch):
    for _ in range(2):
        assert _start_generation(monkeypatch, "1.1.1.1", generation_limit_per_hour=2).status_code == 202
    blocked = _start_generation(monkeypatch, "1.1.1.1", generation_limit_per_hour=2)
    assert blocked.status_code == 429
    assert "2 requests an hour" in blocked.json()["detail"]
    assert int(blocked.headers["Retry-After"]) > 0
    # Another visitor is not affected.
    assert _start_generation(monkeypatch, "2.2.2.2", generation_limit_per_hour=2).status_code == 202


def test_site_daily_limit_applies_even_when_the_ip_changes(monkeypatch):
    limits = {"generation_limit_per_hour": 100, "paid_requests_per_day": 3}
    for number in range(3):
        assert _start_generation(monkeypatch, f"3.3.3.{number}", **limits).status_code == 202
    blocked = _start_generation(monkeypatch, "4.4.4.4", **limits)
    assert blocked.status_code == 429
    assert "daily limit" in blocked.json()["detail"]


def test_a_limit_of_zero_turns_the_limit_off(monkeypatch):
    limits = {"generation_limit_per_hour": 0, "paid_requests_per_day": 0}
    for _ in range(5):
        assert _start_generation(monkeypatch, "5.5.5.5", **limits).status_code == 202


def test_rejected_requests_are_not_counted_against_the_site(monkeypatch):
    limits = {"generation_limit_per_hour": 1, "paid_requests_per_day": 2}
    assert _start_generation(monkeypatch, "6.6.6.6", **limits).status_code == 202
    assert _start_generation(monkeypatch, "6.6.6.6", **limits).status_code == 429
    # The blocked request above did not use up the site's daily budget.
    assert _start_generation(monkeypatch, "7.7.7.7", **limits).status_code == 202


def test_photo_tools_have_their_own_hourly_limit(monkeypatch):
    monkeypatch.setattr(app_module, "get_settings", lambda: Settings(fal_key="test-key", tool_limit_per_hour=1))
    headers = {"X-Forwarded-For": "8.8.8.8"}
    # A request that fails validation still counts as a try, so a bot can't hammer the server.
    first = client.post("/api/tools/cartoon", headers=headers, files={"options": (None, "{}")})
    assert first.status_code == 422
    second = client.post("/api/tools/cartoon", headers=headers, files={"options": (None, "{}")})
    assert second.status_code == 429
