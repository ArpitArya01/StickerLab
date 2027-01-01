"""Logo Maker: four logo ideas from a business name (Seedream 4.5 text-to-image)."""
import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from services.tools.base import ToolRequest, ToolSpec
from services.tools.fal_tool import run_fal

STYLE_WORDS = {
    "modern": "clean, modern, geometric",
    "playful": "friendly, playful, rounded, colorful",
    "elegant": "elegant, refined, thin serif lettering",
    "bold": "bold, strong, heavy lettering, high contrast",
    "minimal": "minimal, simple, one or two colors",
    "vintage": "vintage, retro badge style, classic lettering",
}
LOGO_COUNT = 4


def clean_text(value: str) -> str:
    """Removes quotes, line breaks and control characters, and squeezes spaces."""
    value = re.sub(r"[\"'`“”‘’]", "", value)
    value = re.sub(r"[\x00-\x1f\x7f]", " ", value)
    return re.sub(r"\s+", " ", value).strip()


class LogoOptions(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=40)
    about: str = Field(default="", max_length=500)
    specifications: str = Field(default="", max_length=500)
    style: Literal["modern", "playful", "elegant", "bold", "minimal", "vintage"] = "modern"
    color: str = Field(default="", pattern=r"^(#[0-9a-fA-F]{6})?$")

    @field_validator("name", "about", "specifications", mode="before")
    @classmethod
    def _clean(cls, value):
        return clean_text(value) if isinstance(value, str) else value


def sentence(text: str) -> str:
    """Ends the text with a period unless it already ends with . ! or ?"""
    return text if text.endswith((".", "!", "?")) else f"{text}."


def build_prompt(options: LogoOptions) -> str:
    parts = [f'A {STYLE_WORDS[options.style]} logo for a business called "{options.name}".']
    if options.about:
        parts.append(f"The business: {sentence(options.about)}")
    parts.append(f'The logo shows the name "{options.name}" spelled exactly like this, in clear readable letters, with a simple matching icon.')
    if options.color:
        parts.append(f"Main color: {options.color}.")
    if options.specifications:
        parts.append(f"Follow these specifications: {sentence(options.specifications)}")
    parts.append("Flat vector style, centered, plain white background, lots of empty space. Only the logo. No mockup, no photo, no extra text.")
    return " ".join(parts)


def payload(request: ToolRequest) -> dict:
    return {"prompt": build_prompt(request.options), "image_size": {"width": 2048, "height": 2048}, "num_images": LOGO_COUNT}


async def run(request: ToolRequest):
    return await run_fal(request.settings.fal_image_model, payload(request), request.settings)


SPEC = ToolSpec(id="logo", min_images=0, max_images=0, input_max_side=0, needs_fal=True, options_model=LogoOptions,
                handler=run, processing_message="Making your logos…")
