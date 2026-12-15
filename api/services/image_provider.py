"""Chooses the image provider: fal.ai Seedream 4.5 first, Cloudflare FLUX as backup."""
import logging

from config import Settings
from services import cloudflare_service
from services.fal_service import fal_is_configured, generate_image_bytes_fal
from utils.error_handler import IntegrationError

logger = logging.getLogger("stickerlab.provider")

FAL_LABEL = "Seedream 4.5 (fal.ai)"


def cloudflare_is_configured(settings: Settings) -> bool:
    return bool(settings.cloudflare_account_id.strip() and settings.cloudflare_api_token.strip())


def missing_provider_settings(settings: Settings) -> list[str]:
    """Names of settings to add when no image provider can be used. Empty list means ready."""
    if fal_is_configured(settings) or cloudflare_is_configured(settings):
        return []
    return ["FAL_KEY"]


def _is_policy_block(exc: Exception) -> bool:
    detail = str(exc).lower()
    return any(term in detail for term in ("nsfw", "safety", "moderation", "content policy", "content_policy", "flagged"))


async def generate_pack_image(prompt: str, seed: int, settings: Settings, reference_image: bytes | None = None, reference_mode: str = "none", grid_template: bytes | None = None, fallback_prompt: str | None = None) -> tuple[bytes, str, str]:
    """Return (image_bytes, provider_label, notice).

    grid_template is only used for fal. If fal fails and Cloudflare takes over, fallback_prompt
    (a prompt that does not mention the grid image) is used instead of prompt.
    """
    if fal_is_configured(settings):
        try:
            return await generate_image_bytes_fal(prompt, settings, reference_image, grid_template), FAL_LABEL, ""
        except IntegrationError as exc:
            if _is_policy_block(exc) or not cloudflare_is_configured(settings):
                raise
            logger.warning("fal.ai failed; falling back to Cloudflare: %s", exc)
            image, provider, notice = await cloudflare_service.generate_pack_image(fallback_prompt or prompt, seed, settings, reference_image, reference_mode)
            return image, provider, "fal.ai was unavailable, so Cloudflare generated this pack. " + notice
    return await cloudflare_service.generate_pack_image(fallback_prompt or prompt, seed, settings, reference_image, reference_mode)


async def generate_image_bytes(prompt: str, seed: int, settings: Settings) -> bytes:
    """Text-only single image (used for single-sticker regeneration)."""
    image, _provider, _notice = await generate_pack_image(prompt, seed, settings)
    return image
