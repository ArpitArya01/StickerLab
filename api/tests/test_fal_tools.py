"""The fal.ai caller used by the photo tools. HTTP is mocked; no network calls are made."""
import asyncio
import json

import httpx
import pytest

from config import Settings
from services import fal_service
from utils.error_handler import IntegrationError

PICTURE = b"\x89PNG-result"


def _settings(**overrides):
    values = dict(fal_key="secret-test-key", cloudflare_account_id="", cloudflare_api_token="")
    values.update(overrides)
    return Settings(_env_file=None, **values)


def _mock(monkeypatch, handler):
    real_client = httpx.AsyncClient

    def factory(*args, **kwargs):
        kwargs["transport"] = httpx.MockTransport(handler)
        return real_client(*args, **kwargs)

    monkeypatch.setattr(fal_service.httpx, "AsyncClient", factory)


def _call(model="fal-ai/some-model", payload=None, **settings):
    return asyncio.run(fal_service.call_fal_model(model, payload or {"image_url": "data:x"}, _settings(**settings)))


def test_posts_to_the_model_with_the_key_and_reads_image(monkeypatch):
    seen = {}

    def handler(request: httpx.Request):
        if request.url.host == "fal.run":
            seen["url"] = str(request.url)
            seen["auth"] = request.headers["authorization"]
            seen["body"] = json.loads(request.content)
            return httpx.Response(200, json={"image": {"url": "https://cdn.fal.media/a.png"}})
        return httpx.Response(200, content=PICTURE)

    _mock(monkeypatch, handler)
    assert _call(payload={"image_url": "data:abc"}) == [PICTURE]
    assert seen == {"url": "https://fal.run/fal-ai/some-model", "auth": "Key secret-test-key", "body": {"image_url": "data:abc"}}


def test_reads_every_picture_in_images(monkeypatch):
    def handler(request: httpx.Request):
        if request.url.host == "fal.run":
            return httpx.Response(200, json={"images": [{"url": f"https://cdn.fal.media/{n}.png"} for n in range(4)]})
        return httpx.Response(200, content=request.url.path.encode())

    _mock(monkeypatch, handler)
    assert _call() == [b"/0.png", b"/1.png", b"/2.png", b"/3.png"]


@pytest.mark.parametrize("status", [403, 500])
def test_errors_give_a_safe_message_without_the_key(monkeypatch, status):
    _mock(monkeypatch, lambda request: httpx.Response(status, json={"detail": "Bad key secret-test-key"}))
    with pytest.raises(IntegrationError) as info:
        _call()
    assert info.value.user_message == fal_service.TOOL_FAILED
    assert "secret-test-key" not in info.value.user_message


def test_content_rules_get_their_own_message(monkeypatch):
    _mock(monkeypatch, lambda request: httpx.Response(422, json={"detail": [{"msg": "Content policy violation", "type": "content_policy_violation"}]}))
    with pytest.raises(IntegrationError) as info:
        _call()
    assert info.value.user_message == fal_service.TOOL_REFUSED


def test_timeout_message(monkeypatch):
    def handler(request):
        raise httpx.ReadTimeout("slow", request=request)

    _mock(monkeypatch, handler)
    with pytest.raises(IntegrationError) as info:
        _call()
    assert info.value.user_message == fal_service.TOOL_TIMEOUT


def test_no_result_url_is_an_error(monkeypatch):
    _mock(monkeypatch, lambda request: httpx.Response(200, json={"images": []}))
    with pytest.raises(IntegrationError):
        _call()


def test_missing_key_is_an_error():
    with pytest.raises(IntegrationError) as info:
        _call(fal_key="")
    assert "FAL_KEY" in info.value.user_message
