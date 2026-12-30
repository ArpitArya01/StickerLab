"""Application configuration loaded from environment variables / .env."""
from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "StickerLab"
    environment: str = "development"
    fal_key: str = ""
    fal_image_model: str = "fal-ai/bytedance/seedream/v4.5/text-to-image"
    fal_edit_model: str = "fal-ai/bytedance/seedream/v4.5/edit"
    fal_timeout_seconds: float = 120.0
    # Send a blank 3x3 grid image to fal so the model fills each cell (set false for plain text-to-image).
    use_grid_template: bool = True
    grid_cell_inset: int = 8  # pixels trimmed from each cell edge to drop leftover grid lines
    grid_max_attempts: int = 2  # tries when some cells come back empty
    cloudflare_account_id: str = ""
    cloudflare_api_token: str = ""
    cloudflare_steps: int = 4  # retained for compatibility; not sent to FLUX.1 Schnell
    flux2_model: str = "@cf/black-forest-labs/flux-2-klein-9b"
    max_reference_upload_mb: int = 8
    reference_max_side: int = 511
    image_retries: int = 2

    max_concurrent_image_requests: int = 2
    max_prompt_length: int = 3000
    outputs_dir: str = "outputs"

    # Photo tools (/api/tools/...).
    fal_enhance_model: str = "fal-ai/clarity-upscaler"
    fal_upscale_model: str = "fal-ai/seedvr/upscale/image"
    fal_restore_model: str = "fal-ai/image-editing/photo-restoration"
    fal_colorize_model: str = "fal-ai/ddcolor"
    fal_erase_model: str = "fal-ai/bria/eraser"
    # Cartoon and Collage use fal_edit_model; Logo Maker uses fal_image_model.
    fal_tool_timeout_seconds: float = 300.0
    tool_output_ttl_hours: float = 6.0  # server copies of tool results are deleted after this
    max_tool_upload_mb: int = 8
    max_collage_images: int = 10

    # Request limits (see services/rate_limit.py). 0 turns a limit off.
    # Per visitor (IP address), per hour:
    generation_limit_per_hour: int = 20  # new packs, single stickers, retries and regenerations
    tool_limit_per_hour: int = 40  # photo tool runs
    sticker_save_limit_per_hour: int = 240  # edited stickers saved from the Editing Studio
    # For the whole site, per day: every request that calls the paid image service.
    # This caps the worst-case bill even when someone keeps changing IP address.
    paid_requests_per_day: int = 600


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
