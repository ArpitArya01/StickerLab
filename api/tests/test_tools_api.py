"""Photo tool endpoints. No real image service is called."""
import asyncio
import json
import os
import time
import uuid
from datetime import datetime, timedelta, timezone
from io import BytesIO
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from pydantic import BaseModel, ConfigDict

import app as app_module
from config import Settings, get_settings
from services import tool_jobs, tools
from services.tool_images import ToolResult
from services.tools.base import ToolRequest, ToolSpec
from utils.error_handler import IntegrationError

client = TestClient(app_module.app)


@pytest.fixture(autouse=True)
def isolated_outputs(tmp_path, monkeypatch):
    monkeypatch.setenv("OUTPUTS_DIR", str(tmp_path))
    monkeypatch.setenv("FAL_KEY", "")
    get_settings.cache_clear()
    yield tmp_path
    get_settings.cache_clear()
    tool_jobs.TOOL_JOBS.clear()


def _png(size=(40, 30)) -> bytes:
    buffer = BytesIO()
    Image.new("RGB", size, (220, 40, 40)).save(buffer, format="PNG")
    return buffer.getvalue()


def _post(tool="vectorize", images=1, options=None, content_type="image/png", data=None):
    files = [("images", (f"photo{n}.png", data if data is not None else _png(), content_type)) for n in range(images)]
    form = {"options": json.dumps(options)} if options is not None else {}
    return client.post(f"/api/tools/{tool}", files=files or None, data=form)


def test_vectorize_runs_and_saves_an_svg(isolated_outputs):
    response = _post(options={"detail": "detailed", "colors": "color"})
    assert response.status_code == 202
    body = response.json()
    assert body["status"] == "queued"
    status = client.get(f"/api/tools/jobs/{body['job_id']}").json()
    assert status["status"] == "completed"
    assert status["message"] == "Your picture is ready."
    [output] = status["outputs"]
    assert output == {"url": f"/outputs/tools/{body['job_id']}/result_1.svg", "mime": "image/svg+xml", "width": 40, "height": 30}
    saved = isolated_outputs / "tools" / body["job_id"] / "result_1.svg"
    assert saved.read_text(encoding="utf-8").lstrip().startswith("<?xml")


def test_vectorize_works_without_fal_key():
    assert _post().status_code == 202


def test_unknown_tool_is_404():
    assert _post(tool="nope").json()["detail"] == "This tool was not found."


def test_unknown_job_is_404():
    for job_id in (str(uuid.uuid4()), "not-a-uuid"):
        response = client.get(f"/api/tools/jobs/{job_id}")
        assert response.status_code == 404
        assert response.json()["detail"] == "This job was not found. It may have expired."


def test_wrong_photo_count_is_422():
    assert _post(images=0).json()["detail"] == "This tool needs exactly 1 photo."
    assert _post(images=2).json()["detail"] == "This tool needs exactly 1 photo."


def test_bad_photo_is_422():
    response = _post(data=b"not an image")
    assert response.status_code == 422
    assert response.json()["detail"] == "Upload a JPG, PNG or WEBP photo."
    assert _post(content_type="image/gif").json()["detail"] == "Upload a JPG, PNG or WEBP photo."


def test_bad_options_are_422():
    response = _post(options={"detail": "huge"})
    assert response.status_code == 422
    assert response.json()["detail"] == "detail: Input should be 'simple', 'medium' or 'detailed'"
    assert _post(options={"extra": 1}).status_code == 422
    bad_json = client.post("/api/tools/vectorize", files=[("images", ("p.png", _png(), "image/png"))], data={"options": "{not json"})
    assert bad_json.json()["detail"] == "Options must be a JSON object."
    not_object = client.post("/api/tools/vectorize", files=[("images", ("p.png", _png(), "image/png"))], data={"options": "[1]"})
    assert not_object.json()["detail"] == "Options must be a JSON object."


class _NoOptions(BaseModel):
    model_config = ConfigDict(extra="forbid")


def _fake_spec(handler, *, needs_fal=False, min_images=1, max_images=1):
    return ToolSpec(id="fake", min_images=min_images, max_images=max_images, input_max_side=512,
                    needs_fal=needs_fal, options_model=_NoOptions, handler=handler)


def test_ai_tool_without_fal_key_is_503(monkeypatch):
    async def handler(request):
        return []
    monkeypatch.setitem(tools.TOOLS, "fake", _fake_spec(handler, needs_fal=True))
    response = _post(tool="fake")
    assert response.status_code == 503
    assert "FAL_KEY" in response.json()["detail"]


def test_photo_number_is_named_when_several_photos(monkeypatch):
    async def handler(request):
        return []
    monkeypatch.setitem(tools.TOOLS, "fake", _fake_spec(handler, min_images=2, max_images=3))
    files = [("images", ("a.png", _png(), "image/png")), ("images", ("b.png", b"bad", "image/png"))]
    response = client.post("/api/tools/fake", files=files)
    assert response.status_code == 422
    assert response.json()["detail"].startswith("Photo 2: ")
    assert _post(tool="fake", images=1).json()["detail"] == "Add between 2 and 3 photos."


def test_integration_error_message_is_shown(monkeypatch):
    async def handler(request):
        raise IntegrationError("secret detail", user_message="The image service took too long. Please try again.")
    monkeypatch.setitem(tools.TOOLS, "fake", _fake_spec(handler))
    job_id = _post(tool="fake").json()["job_id"]
    status = client.get(f"/api/tools/jobs/{job_id}").json()
    assert status["status"] == "failed"
    assert status["message"] == "The image service took too long. Please try again."


def test_unexpected_error_gives_a_generic_message(monkeypatch):
    async def handler(request):
        raise RuntimeError("internal path C:/secret")
    monkeypatch.setitem(tools.TOOLS, "fake", _fake_spec(handler))
    job_id = _post(tool="fake").json()["job_id"]
    status = client.get(f"/api/tools/jobs/{job_id}").json()
    assert status == {"job_id": job_id, "tool": "fake", "status": "failed", "message": "Something went wrong. Please try again.", "outputs": []}


def test_several_results_are_saved(monkeypatch, isolated_outputs):
    async def handler(request):
        return [ToolResult(data=_png((2, 2)), mime="image/png", ext="png", width=2, height=2) for _ in range(4)]
    monkeypatch.setitem(tools.TOOLS, "fake", _fake_spec(handler))
    job_id = _post(tool="fake").json()["job_id"]
    status = client.get(f"/api/tools/jobs/{job_id}").json()
    assert status["message"] == "Your 4 pictures are ready."
    assert [o["url"] for o in status["outputs"]] == [f"/outputs/tools/{job_id}/result_{n}.png" for n in range(1, 5)]
    assert len(list((isolated_outputs / "tools" / job_id).iterdir())) == 4


def test_concurrency_limit():
    settings = Settings(_env_file=None, max_concurrent_image_requests=2)
    running = 0
    peak = 0

    async def handler(request):
        nonlocal running, peak
        running += 1
        peak = max(peak, running)
        await asyncio.sleep(0.02)
        running -= 1
        return [ToolResult(data=b"x", mime="image/png", ext="png", width=1, height=1)]

    spec = _fake_spec(handler)

    async def main():
        jobs = [tool_jobs.create_tool_job("fake") for _ in range(5)]
        request = ToolRequest(images=[], options=_NoOptions(), settings=settings)
        await asyncio.gather(*(tool_jobs.run_tool_job(job.job_id, spec, request, settings) for job in jobs))
        return jobs

    jobs = asyncio.run(main())
    assert peak == 2
    assert all(job.status == "completed" for job in jobs)


def test_cleanup_removes_old_jobs_and_folders(isolated_outputs):
    settings = get_settings()
    old_job = tool_jobs.create_tool_job("vectorize")
    old_job.created_at = datetime.now(timezone.utc) - timedelta(hours=7)
    new_job = tool_jobs.create_tool_job("vectorize")
    root = isolated_outputs / "tools"
    old_folder, new_folder, other = root / str(uuid.uuid4()), root / str(uuid.uuid4()), root / "keep-me"
    for folder in (old_folder, new_folder, other):
        folder.mkdir(parents=True)
    old_time = time.time() - 7 * 3600
    os.utime(old_folder, (old_time, old_time))
    os.utime(other, (old_time, old_time))

    tool_jobs.cleanup_old_tool_jobs(settings)

    assert old_job.job_id not in tool_jobs.TOOL_JOBS
    assert new_job.job_id in tool_jobs.TOOL_JOBS
    assert not old_folder.exists()
    assert new_folder.exists()
    assert other.exists()  # only UUID-named folders are touched


def test_tool_folder_rejects_non_uuid_ids(isolated_outputs):
    from utils.file_utils import ensure_tool_job_dir
    for bad in ("../x", "tools", "12345678-1234-1234-1234-123456789ABC"):
        with pytest.raises(ValueError):
            ensure_tool_job_dir(isolated_outputs, bad)
    assert ensure_tool_job_dir(isolated_outputs, str(uuid.uuid4())).parent == Path(isolated_outputs).resolve() / "tools"


def _fake_fal(monkeypatch, pictures=1):
    calls = []

    async def fake(model, payload, settings):
        calls.append((model, payload))
        return [_png((8, 8)) for _ in range(pictures)]

    from services import fal_service
    monkeypatch.setattr(fal_service, "call_fal_model", fake)
    monkeypatch.setenv("FAL_KEY", "test-key")
    get_settings.cache_clear()
    return calls


def test_logo_runs_without_photos_and_saves_four(monkeypatch):
    calls = _fake_fal(monkeypatch, pictures=4)
    response = client.post("/api/tools/logo", data={"options": json.dumps({"name": "Sunny Bakery", "style": "playful"})})
    assert response.status_code == 202
    status = client.get(f"/api/tools/jobs/{response.json()['job_id']}").json()
    assert status["status"] == "completed"
    assert status["message"] == "Your 4 pictures are ready."
    assert [o["mime"] for o in status["outputs"]] == ["image/png"] * 4
    assert calls[0][0] == "fal-ai/bytedance/seedream/v4.5/text-to-image"
    assert _post(tool="logo", options={"name": "Sunny"}).json()["detail"] == "This tool doesn't use photos."
    assert client.post("/api/tools/logo", data={"options": "{}"}).status_code == 422


def test_remove_object_needs_a_painted_mask(monkeypatch):
    calls = _fake_fal(monkeypatch)
    photo = ("images", ("p.png", _png(), "image/png"))
    assert client.post("/api/tools/remove-object", files=[photo]).json()["detail"] == "Paint over the thing you want to remove."
    blank = BytesIO()
    Image.new("L", (40, 30), 0).save(blank, format="PNG")
    response = client.post("/api/tools/remove-object", files=[photo, ("mask", ("m.png", blank.getvalue(), "image/png"))])
    assert response.json()["detail"] == "Paint over the thing you want to remove."
    painted = BytesIO()
    Image.new("L", (20, 15), 255).save(painted, format="PNG")
    response = client.post("/api/tools/remove-object", files=[photo, ("mask", ("m.png", painted.getvalue(), "image/png"))])
    assert response.status_code == 202
    assert client.get(f"/api/tools/jobs/{response.json()['job_id']}").json()["status"] == "completed"
    assert calls[0][1]["mask_url"].startswith("data:image/png;base64,")


def test_upscale_accepts_the_largest_photo(monkeypatch):
    # The server shrinks photos to 4096 px, so 8K (7680 px) and 2x (8192 px) still fit.
    _fake_fal(monkeypatch)
    big = BytesIO()
    Image.new("RGB", (4096, 2048)).save(big, format="JPEG")
    response = client.post("/api/tools/upscale", files=[("images", ("b.jpg", big.getvalue(), "image/jpeg"))], data={"options": json.dumps({"size": "8k"})})
    assert response.status_code == 202
    response = client.post("/api/tools/upscale", files=[("images", ("b.jpg", big.getvalue(), "image/jpeg"))], data={"options": json.dumps({"size": "2x"})})
    assert response.status_code == 202


def test_collage_photo_count(monkeypatch):
    _fake_fal(monkeypatch)
    options = {"prompt": "birthday collage"}
    assert _post(tool="collage", images=1, options=options).json()["detail"] == "Add between 2 and 10 photos."
    assert _post(tool="collage", images=11, options=options).status_code in (400, 422)
    assert _post(tool="collage", images=3, options=options).status_code == 202


def test_every_ai_tool_answers_503_without_a_key():
    for slug in ("enhance", "upscale", "restore", "colorize", "remove-object", "cartoon", "logo", "collage"):
        response = client.post(f"/api/tools/{slug}")
        assert response.status_code == 503, slug