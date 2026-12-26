"""Validated models for sticker plans and API responses."""
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from services.pack_layout import PACK_SIZE


class RequestedAssignment(BaseModel):
    model_config = ConfigDict(extra="forbid")
    scene: str = Field(min_length=3, max_length=500)
    sticker_number: Optional[int] = Field(default=None, ge=1, le=PACK_SIZE)
    target_count: int = Field(default=1, ge=1, le=PACK_SIZE)


class StickerPlanItem(BaseModel):
    model_config = ConfigDict(extra="forbid")
    number: int = Field(ge=1, le=PACK_SIZE)
    scene: str = Field(min_length=3, max_length=500)
    expression: str = Field(min_length=1, max_length=100)
    action: str = Field(min_length=1, max_length=160)
    background: str = Field(min_length=1, max_length=160)
    generation_prompt: str = Field(min_length=20, max_length=1800)
    # Exact user phrase that this sticker is honoring; blank for auto-invented scenes.
    preserved_user_requirement: str = ""


class StickerPlan(BaseModel):
    model_config = ConfigDict(extra="forbid")
    clarification_required: bool = False
    clarification_message: str = ""
    character_description: str = ""
    overall_style: str = ""
    overall_theme: str = ""
    color_palette: list[str] = Field(default_factory=list)
    consistency_rules: list[str] = Field(default_factory=list)
    requested_assignments: list[RequestedAssignment] = Field(default_factory=list)
    stickers: list[StickerPlanItem] = Field(default_factory=list)

    @field_validator("color_palette", "consistency_rules")
    @classmethod
    def clean_string_lists(cls, values: list[str]) -> list[str]:
        return [value.strip() for value in values if value and value.strip()]

    @model_validator(mode="after")
    def validate_plan_shape(self):
        if self.clarification_required:
            if not self.clarification_message.strip():
                raise ValueError("A clarification message is required when clarification_required is true.")
            return self
        if len(self.stickers) not in (1, PACK_SIZE):
            raise ValueError(f"The planner must return exactly {PACK_SIZE} stickers (or 1 for a single sticker); received {len(self.stickers)}.")
        numbers = [sticker.number for sticker in self.stickers]
        if sorted(numbers) != list(range(1, len(self.stickers) + 1)):
            raise ValueError(f"Sticker numbers must be unique and cover every number from 1 to {len(self.stickers)}.")
        if not self.character_description.strip() or not self.overall_style.strip() or not self.overall_theme.strip():
            raise ValueError("Character description, overall style and overall theme are required.")
        return self


class GenerateRequest(BaseModel):
    prompt: str = Field(min_length=3, max_length=3000)

    @field_validator("prompt")
    @classmethod
    def trim_prompt(cls, value: str) -> str:
        value = value.strip()
        if len(value) < 3:
            raise ValueError("Please enter a more detailed sticker idea.")
        return value


class GenerateResponse(BaseModel):
    job_id: str
    status: str
    message: str


class StickerPreview(BaseModel):
    number: int
    scene: str
    image_url: str
    download_url: str


class FailedSticker(BaseModel):
    number: int
    scene: str
    message: str


class JobStatusResponse(BaseModel):
    job_id: str
    status: str
    total: int
    completed: int
    failed: int
    progress: float
    current_step: str
    message: str
    plan_ready: bool
    previews: list[StickerPreview] = Field(default_factory=list)
    failed_stickers: list[FailedSticker] = Field(default_factory=list)
    provider_used: str = ""
    provider_notice: str = ""
