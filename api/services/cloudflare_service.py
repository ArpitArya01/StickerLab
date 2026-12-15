"""Cloudflare Workers AI image generation using FLUX.1 [schnell]."""
import asyncio
import base64
import binascii
import logging
import time
import httpx

from collections.abc import Mapping

try:
    from cloudflare import Cloudflare
except ImportError:  # dependency is installed from requirements.txt on setup
    Cloudflare = None

from config import Settings
from utils.error_handler import IntegrationError

logger = logging.getLogger("stickerlab.cloudflare")

# Hard deadline from request start until the generated image bytes are decoded.
IMAGE_REQUEST_TIMEOUT_SECONDS = 30.0
MODEL_ID = "@cf/black-forest-labs/flux-1-schnell"


def _decode_image(payload: dict) -> bytes:
    """Decode the base64 image returned by the Cloudflare Workers AI REST API."""
    result = payload.get("result") if isinstance(payload.get("result"), dict) else payload
    encoded = result.get("image") if isinstance(result, dict) else None
    if not isinstance(encoded, str) or not encoded:
        errors = payload.get("errors") or []
        detail = "; ".join(
            str(item.get("message", "")) for item in errors if isinstance(item, dict)
        )
        raise ValueError(detail or "Cloudflare returned no image data in its response.")
    if encoded.startswith("data:") and "," in encoded:
        encoded = encoded.split(",", 1)[1]
    try:
        return base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise ValueError("Cloudflare returned invalid base64 image data.") from exc


def _read_field(value, key: str):
    """Read a field from either an SDK model object or a mapping."""
    if isinstance(value, Mapping):
        return value.get(key)
    return getattr(value, key, None)


def _sdk_response_to_bytes(response) -> bytes:
    """Extract FLUX's base64 image from the official SDK response."""
    # SDK response models may expose model_dump(), while some versions return
    # mapping-like objects. Support both without depending on one SDK version.
    if hasattr(response, "model_dump"):
        response = response.model_dump()
    result = _read_field(response, "result")
    if result is None:
        result = response
    if hasattr(result, "model_dump"):
        result = result.model_dump()
    encoded = _read_field(result, "image")
    if not isinstance(encoded, str) or not encoded:
        errors = _read_field(response, "errors") or []
        detail = "; ".join(
            str(_read_field(item, "message") or "")
            for item in errors
            if _read_field(item, "message")
        )
        raise ValueError(detail or "Cloudflare returned no image data in its response.")
    if encoded.startswith("data:") and "," in encoded:
        encoded = encoded.split(",", 1)[1]
    try:
        return base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise ValueError("Cloudflare returned invalid base64 image data.") from exc


async def _request_image(prompt: str, seed: int, settings: Settings) -> bytes:
    """Call Workers AI through Cloudflare's official Python SDK.

    The seed argument remains in this internal function signature for
    compatibility, but only the supported prompt field is sent to the SDK.
    """
    if not settings.cloudflare_account_id.strip() or not settings.cloudflare_api_token.strip():
        raise IntegrationError(
            "Cloudflare credentials are missing.",
            user_message="Add CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN to your .env file.",
        )

    def run_model():
        if Cloudflare is None:
            raise RuntimeError("Cloudflare Python SDK is not installed. Run: pip install -r requirements.txt")
        client = Cloudflare(
            api_token=settings.cloudflare_api_token.strip(),
            timeout=IMAGE_REQUEST_TIMEOUT_SECONDS,
            max_retries=0,
        )
        return client.ai.run(
            model_name=MODEL_ID,
            account_id=settings.cloudflare_account_id.strip(),
            prompt=prompt[:2048],
        )

    try:
        response = await asyncio.to_thread(run_model)
        image_bytes = _sdk_response_to_bytes(response)
        if not image_bytes:
            raise ValueError("Cloudflare returned an empty image.")
        return image_bytes
    except IntegrationError:
        raise
    except Exception as exc:
        # Avoid logging credentials or request headers. SDK exceptions usually
        # include a useful Cloudflare status/message for diagnosis.
        message = str(exc)[:500] or type(exc).__name__
        logger.warning("Cloudflare SDK request failed (%s): %s", type(exc).__name__, message)
        raise IntegrationError(
            f"Cloudflare Workers AI SDK request failed: {message}",
            user_message=(
                "Cloudflare image generation failed. Check your Account ID, API token "
                "permissions, Workers AI availability, and usage limits."
            ),
        ) from exc


async def generate_image_bytes(prompt: str, seed: int, settings: Settings) -> bytes:
    """Generate one sticker; mark it failed if Cloudflare takes more than 30 seconds."""
    deadline = time.monotonic() + IMAGE_REQUEST_TIMEOUT_SECONDS
    attempts = max(1, int(settings.image_retries))
    last_error: Exception | None = None

    for attempt in range(attempts):
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            break
        try:
            image_bytes = await asyncio.wait_for(
                _request_image(prompt, seed, settings),
                timeout=remaining,
            )
            if not image_bytes:
                raise ValueError("Cloudflare returned an empty image.")
            return image_bytes
        except (asyncio.TimeoutError, TimeoutError) as exc:
            logger.warning("Cloudflare did not return this sticker within 30 seconds.")
            raise IntegrationError(
                "Cloudflare image generation exceeded the 30-second deadline.",
                user_message=(
                    "Cloudflare did not return this image within 30 seconds. "
                    "This sticker has been marked as failed. You can retry it."
                ),
            ) from exc
        except IntegrationError:
            raise
        except (RuntimeError, ValueError) as exc:
            last_error = exc
            remaining = deadline - time.monotonic()
            if attempt + 1 < attempts and remaining > 0:
                logger.warning(
                    "Cloudflare attempt %s failed (%s); retrying within the 30-second limit.",
                    attempt + 1,
                    type(exc).__name__,
                )
                await asyncio.sleep(min(2 ** attempt, remaining))

    if time.monotonic() >= deadline:
        raise IntegrationError(
            "Cloudflare image generation exceeded the 30-second deadline.",
            user_message=(
                "Cloudflare did not return this image within 30 seconds. "
                "This sticker has been marked as failed. You can retry it."
            ),
        )

    logger.error(
        "Cloudflare image generation failed: %s",
        type(last_error).__name__ if last_error else "unknown",
    )
    raise IntegrationError(
        f"Cloudflare image generation failed: {last_error}",
        user_message=(
            "Cloudflare could not generate this image. This sticker has been marked "
            "as failed. Check the Cloudflare configuration and retry it."
        ),
    )


async def _request_flux2_image(prompt: str, settings: Settings, reference_image: bytes | None = None) -> bytes:
    """Call FLUX.2 Klein 9B through Cloudflare's multipart REST endpoint."""
    if not settings.cloudflare_account_id.strip() or not settings.cloudflare_api_token.strip():
        raise IntegrationError("Cloudflare credentials are missing.", user_message="Add CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN to your .env file.")
    url = ("https://api.cloudflare.com/client/v4/accounts/" + settings.cloudflare_account_id.strip()
           + "/ai/run/" + settings.flux2_model)
    # Cloudflare requires multipart/form-data for FLUX.2 Klein, even for text-only runs.
    multipart = [
        ("prompt", (None, prompt[:2048])),
        ("width", (None, "1024")),
        ("height", (None, "1024")),
    ]
    if reference_image:
        multipart.append(("input_image_0", ("reference.jpg", reference_image, "image/jpeg")))
    try:
        async with httpx.AsyncClient(timeout=50.0) as client:
            response = await client.post(url, headers={"Authorization": f"Bearer {settings.cloudflare_api_token.strip()}"}, files=multipart)
        try:
            payload = response.json()
        except ValueError:
            payload = {}
        if response.status_code >= 400 or payload.get("success") is False:
            errors = payload.get("errors") or []
            detail = "; ".join(str(e.get("message", "")) for e in errors if isinstance(e, dict))
            raise RuntimeError(f"FLUX.2 Klein failed ({response.status_code}): {detail or response.text[:400]}")
        image_bytes = _decode_image(payload)
        if not image_bytes:
            raise ValueError("FLUX.2 Klein returned an empty image.")
        return image_bytes
    except Exception as exc:
        if isinstance(exc, IntegrationError):
            raise
        message = str(exc)[:500] or type(exc).__name__
        logger.warning("FLUX.2 Klein request failed (%s): %s", type(exc).__name__, message)
        raise IntegrationError(f"FLUX.2 Klein request failed: {message}", user_message="FLUX.2 Klein could not process this request. StickerLab will try its FLUX.1 Schnell fallback.") from exc


async def generate_pack_image(prompt: str, seed: int, settings: Settings, reference_image: bytes | None = None, reference_mode: str = "none") -> tuple[bytes, str, str]:
    """Klein first, Schnell fallback. Schnell is text-only and cannot retain photo identity."""
    try:
        return await _request_flux2_image(prompt, settings, reference_image), "FLUX.2 Klein 9B", ""
    except IntegrationError as exc:
        detail = str(exc).lower()
        if any(term in detail for term in ("nsfw", "safety", "moderation", "content policy", "8007")):
            raise
        try:
            fallback = await generate_image_bytes(prompt, seed, settings)
            notice = ("FLUX.2 Klein was unavailable, so FLUX.1 Schnell generated this pack. The uploaded photo reference was not used in the fallback."
                      if reference_image else "FLUX.2 Klein was unavailable; this pack was generated with FLUX.1 Schnell.")
            return fallback, "FLUX.1 Schnell (fallback)", notice
        except Exception as fallback_exc:
            raise IntegrationError(f"Both image models failed. Klein: {exc}; Schnell: {fallback_exc}", user_message="Both FLUX.2 Klein and FLUX.1 Schnell failed. Check Cloudflare model availability, permissions and usage limits, then retry.") from fallback_exc
