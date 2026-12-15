"""fal.ai Seedream 4.5 tests; HTTP is mocked, no network calls are made."""
import asyncio
import json

import httpx
import pytest

from config import Settings
from services import fal_service, image_provider
from utils.error_handler import IntegrationError

IMAGE = b"\x89PNG-fake-image"


def _settings(**overrides):
    values = dict(fal_key="test-key", cloudflare_account_id="", cloudflare_api_token="")
    values.update(overrides)
    return Settings(_env_file=None, **values)


def _install_mock(monkeypatch, handler):
    real_client = httpx.AsyncClient

    def factory(*args, **kwargs):
        kwargs["transport"] = httpx.MockTransport(handler)
        return real_client(*args, **kwargs)

    monkeypatch.setattr(fal_service.httpx, "AsyncClient", factory)


def _fal_ok(captured):
    def handler(request: httpx.Request):
        if request.url.host == "fal.run":
            captured["url"] = str(request.url)
            captured["auth"] = request.headers.get("authorization")
            captured["body"] = json.loads(request.content)
            return httpx.Response(200, json={"images": [{"url": "https://cdn.fal.media/out.png"}]})
        return httpx.Response(200, content=IMAGE)
    return handler


def test_text_to_image_uses_seedream_text_endpoint(monkeypatch):
    captured = {}
    _install_mock(monkeypatch, _fal_ok(captured))
    result = asyncio.run(fal_service.generate_image_bytes_fal("a cat sheet", _settings()))
    assert result == IMAGE
    assert captured["url"] == "https://fal.run/fal-ai/bytedance/seedream/v4.5/text-to-image"
    assert captured["auth"] == "Key test-key"
    assert captured["body"]["image_size"] == {"width": 2048, "height": 2048}
    assert "image_urls" not in captured["body"]


def test_reference_photo_uses_edit_endpoint(monkeypatch):
    captured = {}
    _install_mock(monkeypatch, _fal_ok(captured))
    asyncio.run(fal_service.generate_image_bytes_fal("a cat sheet", _settings(), b"photo"))
    assert captured["url"].endswith("/seedream/v4.5/edit")
    assert captured["body"]["image_urls"][0].startswith("data:image/jpeg;base64,")


def test_fal_error_becomes_integration_error_without_leaking_key(monkeypatch):
    _install_mock(monkeypatch, lambda request: httpx.Response(403, json={"detail": "Exhausted balance"}))
    with pytest.raises(IntegrationError) as info:
        asyncio.run(fal_service.generate_image_bytes_fal("x", _settings()))
    assert "test-key" not in str(info.value)
    assert "balance" in info.value.user_message.lower()


def test_missing_key_raises_clear_error():
    with pytest.raises(IntegrationError):
        asyncio.run(fal_service.generate_image_bytes_fal("x", _settings(fal_key="")))


def test_provider_prefers_fal_and_labels_it(monkeypatch):
    _install_mock(monkeypatch, _fal_ok({}))
    image, provider, notice = asyncio.run(image_provider.generate_pack_image("x", 0, _settings()))
    assert (image, provider, notice) == (IMAGE, image_provider.FAL_LABEL, "")


def test_provider_falls_back_to_cloudflare_when_fal_fails(monkeypatch):
    _install_mock(monkeypatch, lambda request: httpx.Response(500, json={"detail": "boom"}))

    async def fake_cf(prompt, seed, settings, reference_image=None, reference_mode="none"):
        return b"cf-image", "FLUX.2 Klein 9B", ""

    monkeypatch.setattr(image_provider.cloudflare_service, "generate_pack_image", fake_cf)
    settings = _settings(cloudflare_account_id="acc", cloudflare_api_token="tok")
    image, provider, notice = asyncio.run(image_provider.generate_pack_image("x", 0, settings))
    assert image == b"cf-image"
    assert "fal.ai was unavailable" in notice


def test_provider_raises_when_fal_fails_and_no_backup(monkeypatch):
    _install_mock(monkeypatch, lambda request: httpx.Response(500, json={"detail": "boom"}))
    with pytest.raises(IntegrationError):
        asyncio.run(image_provider.generate_pack_image("x", 0, _settings()))
