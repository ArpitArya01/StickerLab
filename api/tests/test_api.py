"""FastAPI smoke tests; they do not make external image-generation requests."""
from fastapi.testclient import TestClient

import app as app_module
from config import Settings, get_settings
from models.job_models import StickerFailure, StickerJob
from models.sticker_models import StickerPlan
from tests.conftest import make_plan_data

client = TestClient(app_module.app)


def test_health_endpoint_reports_cloudflare_configuration_state(monkeypatch):
    monkeypatch.setenv("FAL_KEY", "")
    monkeypatch.setenv("CLOUDFLARE_ACCOUNT_ID", "")
    monkeypatch.setenv("CLOUDFLARE_API_TOKEN", "")
    get_settings.cache_clear()
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"
    assert response.json()["planner"] == "built-in"
    assert response.json()["cloudflare_configured"] is False
    assert response.json()["fal_configured"] is False
    assert response.json()["image_model"] == "@cf/black-forest-labs/flux-1-schnell"
    get_settings.cache_clear()


def test_health_endpoint_reports_fal_model_when_key_is_set(monkeypatch):
    monkeypatch.setenv("FAL_KEY", "test-key")
    get_settings.cache_clear()
    body = client.get("/api/health").json()
    assert body["fal_configured"] is True
    assert body["image_model"] == "fal-ai/bytedance/seedream/v4.5/text-to-image"
    get_settings.cache_clear()


def test_generate_requires_an_image_provider_key(monkeypatch):
    monkeypatch.setenv("FAL_KEY", "")
    monkeypatch.setenv("CLOUDFLARE_ACCOUNT_ID", "")
    monkeypatch.setenv("CLOUDFLARE_API_TOKEN", "")
    get_settings.cache_clear()
    response = client.post("/api/generate", json={"prompt": "A happy monkey"})
    assert response.status_code == 503
    assert "FAL_KEY" in response.json()["detail"]
    get_settings.cache_clear()


def test_generate_rejects_too_short_prompt():
    response = client.post("/api/generate", json={"prompt": "  "})
    assert response.status_code == 422


def test_unknown_job_returns_404():
    response = client.get("/api/status/00000000-0000-0000-0000-000000000000")
    assert response.status_code == 404


def test_status_returns_real_job_progress():
    job_id = "abcdef12-1234-1234-1234-123456789abc"
    job = StickerJob(job_id=job_id, prompt="A monkey", status="processing", completed=5)
    app_module.JOBS[job_id] = job
    try:
        response = client.get(f"/api/status/{job_id}")
        assert response.status_code == 200
        assert response.json()["completed"] == 5
        assert response.json()["progress"] == 31.25
    finally:
        app_module.JOBS.pop(job_id, None)


def test_zip_endpoint_for_unknown_job_returns_404():
    response = client.get("/api/download-zip/00000000-0000-0000-0000-000000000000")
    assert response.status_code == 404


def test_retry_requires_existing_failed_stickers(monkeypatch):
    job_id = "abcdef12-9999-1234-1234-123456789abc"
    plan = StickerPlan.model_validate(make_plan_data())
    job = StickerJob(job_id=job_id, prompt="A monkey", status="partially_completed", plan=plan)
    job.failures = [StickerFailure(number=4, scene="Monkey waves", message="Temporary failure")]
    job.failed = 1
    app_module.JOBS[job_id] = job
    monkeypatch.setattr(
        app_module,
        "get_settings",
        lambda: Settings(cloudflare_account_id="test-account", cloudflare_api_token="test-token"),
    )

    async def fake_retry(_job_id, _settings):
        current = app_module.JOBS[_job_id]
        current.failures = []
        current.failed = 0
        current.status = "completed"

    monkeypatch.setattr(app_module, "retry_failed_generation_job", fake_retry)
    try:
        response = client.post(f"/api/retry/{job_id}")
        assert response.status_code == 202
        assert response.json()["job_id"] == job_id
    finally:
        app_module.JOBS.pop(job_id, None)


def test_generate_accepts_cloudflare_credentials_with_local_planner(monkeypatch):
    monkeypatch.setattr(
        app_module,
        "get_settings",
        lambda: Settings(cloudflare_account_id="test-account", cloudflare_api_token="test-token"),
    )

    async def fake_run_generation_job(_job_id, _settings):
        return None

    monkeypatch.setattr(app_module, "run_generation_job", fake_run_generation_job)
    response = client.post("/api/generate", json={"prompt": "A happy monkey in a yellow hoodie"})
    assert response.status_code == 202
    assert response.json()["status"] == "queued"


def test_generate_uses_browser_key_without_saving_it_to_the_job(monkeypatch):
    monkeypatch.setattr(
        app_module,
        "get_settings",
        lambda: Settings(_env_file=None, fal_key="", cloudflare_account_id="", cloudflare_api_token=""),
    )
    captured = {}

    async def fake_run_generation_job(_job_id, settings):
        captured["fal_key"] = settings.fal_key

    monkeypatch.setattr(app_module, "run_generation_job", fake_run_generation_job)
    response = client.post(
        "/api/generate",
        json={"prompt": "A happy monkey"},
        headers={"X-Fal-Key": "browser-only-key"},
    )
    assert response.status_code == 202
    assert captured["fal_key"] == "browser-only-key"
    job = app_module.JOBS[response.json()["job_id"]]
    try:
        assert "browser-only-key" not in job.model_dump_json()
    finally:
        app_module.JOBS.pop(job.job_id, None)
