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
