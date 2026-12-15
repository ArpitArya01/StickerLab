"""Cloudflare Workers AI SDK tests; no network calls are made."""
import asyncio
import base64

import pytest

from config import Settings
from services import cloudflare_service
from utils.error_handler import IntegrationError


class FakeAI:
    response = None
    last_call = None

    def run(self, **kwargs):
        self.last_call = kwargs
        return self.response


class FakeCloudflare:
    ai = FakeAI()
    init_kwargs = None

    def __init__(self, **kwargs):
        type(self).init_kwargs = kwargs


def _settings():
    return Settings(
        cloudflare_account_id="account-123",
        cloudflare_api_token="secret-token",
        cloudflare_steps=4,
        image_retries=1,
    )


def test_cloudflare_sdk_runs_flux_schnell_and_decodes_image(monkeypatch):
    expected = b"fake-jpeg-image"
    encoded = base64.b64encode(expected).decode("ascii")
    FakeCloudflare.ai.response = {"success": True, "result": {"image": encoded}}
    FakeCloudflare.ai.last_call = None
    monkeypatch.setattr(cloudflare_service, "Cloudflare", FakeCloudflare)

    result = asyncio.run(cloudflare_service._request_image("A cartoon orange", 123, _settings()))

    assert result == expected
    assert FakeCloudflare.init_kwargs["api_token"] == "secret-token"
    assert FakeCloudflare.ai.last_call == {
        "model_name": "@cf/black-forest-labs/flux-1-schnell",
        "account_id": "account-123",
        "prompt": "A cartoon orange",
    }
    assert "seed" not in FakeCloudflare.ai.last_call


def test_sdk_response_object_is_supported(monkeypatch):
    expected = b"image-bytes"
    encoded = base64.b64encode(expected).decode("ascii")

    class Result:
        image = encoded

    class Response:
        result = Result()

    FakeCloudflare.ai.response = Response()
    monkeypatch.setattr(cloudflare_service, "Cloudflare", FakeCloudflare)
    assert asyncio.run(cloudflare_service._request_image("Sticker", 5, _settings())) == expected


def test_sdk_error_is_converted_to_integration_error(monkeypatch):
    class BrokenAI:
        def run(self, **kwargs):
            raise RuntimeError("Workers AI unavailable")

    class BrokenCloudflare:
        def __init__(self, **kwargs):
            self.ai = BrokenAI()

    monkeypatch.setattr(cloudflare_service, "Cloudflare", BrokenCloudflare)
    with pytest.raises(IntegrationError, match="Workers AI unavailable"):
        asyncio.run(cloudflare_service._request_image("A sticker", 1, _settings()))


def test_cloudflare_request_fails_after_30_second_deadline(monkeypatch):
    async def slow_request(*args, **kwargs):
        await asyncio.sleep(1)
        return b"too late"

    monkeypatch.setattr(cloudflare_service, "IMAGE_REQUEST_TIMEOUT_SECONDS", 0.01)
    monkeypatch.setattr(cloudflare_service, "_request_image", slow_request)

    with pytest.raises(IntegrationError) as error:
        asyncio.run(cloudflare_service.generate_image_bytes("A sticker", 1, _settings()))
    assert "within 30 seconds" in error.value.user_message
