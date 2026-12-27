"""fal.ai image generation using ByteDance Seedream 4.5."""
import base64
import logging

import httpx

from config import Settings
from utils.error_handler import IntegrationError

logger = logging.getLogger("stickerlab.fal")

FAL_RUN_BASE_URL = "https://fal.run"
SHEET_SIZE = 2048  # square sheet, 3x3 cells of ~683px each


def fal_is_configured(settings: Settings) -> bool:
    return bool(settings.fal_key.strip())


def _error_detail(response: httpx.Response) -> str:
    """Pull a short, safe message out of a fal error response."""
    try:
        payload = response.json()
    except ValueError:
        return response.text[:300]
    detail = payload.get("detail") if isinstance(payload, dict) else None
    if isinstance(detail, list):
        detail = "; ".join(str(item.get("msg", item)) if isinstance(item, dict) else str(item) for item in detail)
    return str(detail or payload)[:300]


async def generate_image_bytes_fal(prompt: str, settings: Settings, reference_image: bytes | None = None, grid_template: bytes | None = None) -> bytes:
    """Generate one square image with Seedream 4.5.

    Text-to-image by default. The edit endpoint is used when a reference photo and/or a grid
    template is given. Image order sent to fal: 1 = grid template (if any), then the reference photo.
    """
    key = settings.fal_key.strip()
    if not key:
        raise IntegrationError("FAL_KEY is missing.", user_message="Add FAL_KEY to your .env file.")

    payload: dict = {
        "prompt": prompt[:12000],
        "image_size": {"width": SHEET_SIZE, "height": SHEET_SIZE},
        "num_images": 1,
    }
    if reference_image or grid_template:
        model = settings.fal_edit_model
        images = []
        if grid_template:
            images.append("data:image/png;base64," + base64.b64encode(grid_template).decode("ascii"))
        if reference_image:
            images.append("data:image/jpeg;base64," + base64.b64encode(reference_image).decode("ascii"))
        payload["image_urls"] = images
    else:
        model = settings.fal_image_model

    timeout = httpx.Timeout(settings.fal_timeout_seconds, connect=15.0)
    try:
        async with httpx.AsyncClient(timeout=timeout, follow_redirects=True) as client:
            response = await client.post(
                f"{FAL_RUN_BASE_URL}/{model}",
                headers={"Authorization": f"Key {key}", "Content-Type": "application/json"},
                json=payload,
            )
            if response.status_code >= 400:
                raise RuntimeError(f"fal returned {response.status_code}: {_error_detail(response)}")
            images = response.json().get("images") or []
            url = images[0].get("url") if images and isinstance(images[0], dict) else None
            if not url:
                raise RuntimeError("fal returned no image URL.")
            download = await client.get(url)
            download.raise_for_status()
            if not download.content:
                raise RuntimeError("fal returned an empty image.")
            return download.content
    except IntegrationError:
        raise
    except httpx.TimeoutException as exc:
        logger.warning("fal request timed out after %ss", settings.fal_timeout_seconds)
        raise IntegrationError(
            "fal.ai request timed out.",
            user_message="The image service took too long to respond. Please retry the sticker pack.",
        ) from exc
    except Exception as exc:
        message = str(exc)[:400] or type(exc).__name__
        logger.warning("fal request failed (%s): %s", type(exc).__name__, message)
        raise IntegrationError(
            f"fal.ai request failed: {message}",
            user_message="fal.ai could not generate this image. Check FAL_KEY, your fal balance and usage limits, then retry.",
        ) from exc


# ---------- Photo tools ----------

MAX_RESULT_BYTES = 150 * 1024 * 1024
TOOL_FAILED = "fal.ai could not process this photo. Check FAL_KEY, your fal balance and usage limits, then retry."
TOOL_REFUSED = "The image service refused this photo because of its content rules. Try a different photo."
TOOL_TIMEOUT = "The image service took too long. Please try again."
_CONTENT_WORDS = ("content_policy", "content policy", "nsfw", "safety", "moderation", "inappropriate")


def _result_urls(payload: dict) -> list[str]:
    """Some models answer {"image": {...}}, others {"images": [...]}."""
    items = payload.get("images")
    if not isinstance(items, list):
        items = [payload.get("image")]
    return [item["url"] for item in items if isinstance(item, dict) and isinstance(item.get("url"), str) and item["url"]]


async def _download(client: httpx.AsyncClient, url: str) -> bytes:
    async with client.stream("GET", url) as response:
        response.raise_for_status()
        data = bytearray()
        async for chunk in response.aiter_bytes():
            data.extend(chunk)
            if len(data) > MAX_RESULT_BYTES:
                raise RuntimeError("fal result is larger than 150 MB.")
    if not data:
        raise RuntimeError("fal returned an empty image.")
    return bytes(data)


async def call_fal_model(model: str, payload: dict, settings: Settings) -> list[bytes]:
    """Runs one fal.ai model and downloads every picture it returns.

    Failures become IntegrationError with a message that is safe to show. The key is only
    ever sent in the Authorization header, never logged or put in a message.
    """
    key = settings.fal_key.strip()
    if not key:
        raise IntegrationError("FAL_KEY is missing.", user_message="Missing server configuration: FAL_KEY. Set FAL_KEY in the server environment.")
    timeout = httpx.Timeout(settings.fal_tool_timeout_seconds, connect=15.0)
    try:
        async with httpx.AsyncClient(timeout=timeout, follow_redirects=True) as client:
            response = await client.post(
                f"{FAL_RUN_BASE_URL}/{model}",
                headers={"Authorization": f"Key {key}", "Content-Type": "application/json"},
                json=payload,
            )
            if response.status_code >= 400:
                detail = _error_detail(response)
                if any(word in detail.lower() for word in _CONTENT_WORDS):
                    raise IntegrationError(f"fal refused {model}: {detail}", user_message=TOOL_REFUSED)
                raise RuntimeError(f"fal returned {response.status_code}: {detail}")
            urls = _result_urls(response.json())
            if not urls:
                raise RuntimeError("fal returned no image URL.")
            return [await _download(client, url) for url in urls]
    except IntegrationError:
        raise
    except httpx.TimeoutException as exc:
        logger.warning("fal %s timed out after %ss", model, settings.fal_tool_timeout_seconds)
        raise IntegrationError(f"fal {model} timed out.", user_message=TOOL_TIMEOUT) from exc
    except Exception as exc:
        message = str(exc)[:400] or type(exc).__name__
        logger.warning("fal %s failed (%s): %s", model, type(exc).__name__, message)
        raise IntegrationError(f"fal {model} failed: {message}", user_message=TOOL_FAILED) from exc