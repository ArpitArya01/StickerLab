"""In-memory job state models. Restarting the process clears these jobs."""
from datetime import datetime, timezone
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field
from .sticker_models import StickerPlan
from services.pack_layout import PACK_SIZE


class StickerFailure(BaseModel):
    number: int
    scene: str
    message: str


class StickerJob(BaseModel):
    model_config = ConfigDict(arbitrary_types_allowed=True)
    job_id: str
    prompt: str
    mode: str = "pack"  # "pack" (PACK_SIZE stickers from one sheet) or "single" (one sticker)
    reference_mode: str = "none"
    reference_path: Optional[str] = None
    provider_used: str = ""
    provider_notice: str = ""
    status: str = "queued"
    total: int = PACK_SIZE
    completed: int = 0
    failed: int = 0
    current_step: str = "Waiting to start"
    message: str = "Your sticker pack is queued."
    plan: Optional[StickerPlan] = None
    image_paths: dict[int, str] = Field(default_factory=dict)
    failures: list[StickerFailure] = Field(default_factory=list)
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

    @property
    def progress(self) -> float:
        # Progress tracks successful images only, never a cosmetic timer.
        return round((self.completed / self.total) * 100, 2) if self.total else 0.0
