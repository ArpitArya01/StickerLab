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
        assert response.json()["progress"] == 55.56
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


def _job_with_files(tmp_path, total, count):
    job_id = "12345678-1234-1234-1234-123456789abc"
    paths = {}
    for n in range(1, count + 1):
        p = tmp_path / f"StickerLab_Sticker_{n:02d}.png"
        p.write_bytes(b"png")
        paths[n] = str(p)
    job = StickerJob(job_id=job_id, prompt="A monkey", status="completed", total=total, completed=count, image_paths=paths)
    app_module.JOBS[job_id] = job
    return job_id


def test_download_sticker_10_is_404_on_new_nine_sticker_job(tmp_path):
    job_id = _job_with_files(tmp_path, 9, 9)
    try:
        assert client.get(f"/api/download/{job_id}/9").status_code == 200
        assert client.get(f"/api/download/{job_id}/10").status_code == 404
    finally:
        app_module.JOBS.pop(job_id, None)



def _png_bytes(color):
    from io import BytesIO
    from PIL import Image
    buffer = BytesIO()
    Image.new("RGBA", (8, 8), color).save(buffer, format="PNG")
    return buffer.getvalue()


def _outputs_with_sticker(tmp_path, monkeypatch):
    monkeypatch.setenv("OUTPUTS_DIR", str(tmp_path))
    get_settings.cache_clear()
    job_id = "12345678-1234-1234-1234-123456789abc"
    sticker = tmp_path / job_id / "StickerLab_Sticker_01.png"
    sticker.parent.mkdir()
    sticker.write_bytes(_png_bytes((255, 0, 0, 255)))
    return job_id, sticker


def test_replace_sticker_overwrites_the_png(tmp_path, monkeypatch):
    from io import BytesIO
    from PIL import Image
    job_id, sticker = _outputs_with_sticker(tmp_path, monkeypatch)
    try:
        response = client.put(f"/api/stickers/{job_id}/StickerLab_Sticker_01.png", content=_png_bytes((0, 0, 255, 128)))
        assert response.status_code == 200
        assert response.json()["image_url"].startswith(f"/outputs/{job_id}/StickerLab_Sticker_01.png?v=")
        with Image.open(BytesIO(sticker.read_bytes())) as saved:
            assert saved.convert("RGBA").getpixel((0, 0)) == (0, 0, 255, 128)
        assert sorted(path.name for path in sticker.parent.iterdir()) == ["StickerLab_Sticker_01.png"]
    finally:
        get_settings.cache_clear()


def test_replace_sticker_rejects_bad_input(tmp_path, monkeypatch):
    job_id, sticker = _outputs_with_sticker(tmp_path, monkeypatch)
    original = sticker.read_bytes()
    try:
        assert client.put(f"/api/stickers/{job_id}/StickerLab_Sticker_01.png", content=b"not an image").status_code == 422
        assert client.put(f"/api/stickers/{job_id}/StickerLab_Sticker_02.png", content=_png_bytes((0, 0, 0, 255))).status_code == 404
        assert client.put(f"/api/stickers/{job_id}/reference_temp.jpg", content=_png_bytes((0, 0, 0, 255))).status_code == 404
        assert client.put("/api/stickers/not-a-job/StickerLab_Sticker_01.png", content=_png_bytes((0, 0, 0, 255))).status_code == 404
        assert sticker.read_bytes() == original
        assert sorted(path.name for path in sticker.parent.iterdir()) == ["StickerLab_Sticker_01.png"]
    finally:
        get_settings.cache_clear()

def test_replace_sticker_rejects_huge_picture(tmp_path, monkeypatch):
    from io import BytesIO
    from PIL import Image
    job_id, sticker = _outputs_with_sticker(tmp_path, monkeypatch)
    original = sticker.read_bytes()
    buffer = BytesIO()
    Image.new("1", (8000, 6000), 1).save(buffer, format="PNG")
    try:
        response = client.put(f"/api/stickers/{job_id}/StickerLab_Sticker_01.png", content=buffer.getvalue())
        assert response.status_code == 422
        assert sticker.read_bytes() == original
    finally:
        get_settings.cache_clear()


def _generate_with_photo(monkeypatch, photo: bytes, **request_kwargs):
    monkeypatch.setattr(app_module, "get_settings", lambda: Settings(fal_key="test-key", max_reference_upload_mb=1))

    async def fake_run_generation_job(_job_id, _settings):
        return None

    monkeypatch.setattr(app_module, "run_generation_job", fake_run_generation_job)
    return client.post(
        "/api/generate",
        data={"prompt": "A happy monkey", "reference_mode": "same_character"},
        files={"reference_photo": ("photo.png", photo, "image/png")},
        **request_kwargs,
    )


def test_generate_rejects_oversized_upload_before_reading_it(monkeypatch):
    response = _generate_with_photo(monkeypatch, b"x" * (2 * 1024 * 1024))
    assert response.status_code == 413
    assert "1 MB" in response.json()["detail"]


def test_generate_rejects_huge_reference_picture(monkeypatch):
    from io import BytesIO
    from PIL import Image
    buffer = BytesIO()
    Image.new("1", (8000, 6000), 1).save(buffer, format="PNG")
    response = _generate_with_photo(monkeypatch, buffer.getvalue())
    assert response.status_code == 422
    assert "40 megapixels" in response.json()["detail"]
