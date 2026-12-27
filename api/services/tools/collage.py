"""Collage Maker: arranges 2 to 10 photos into one picture (Seedream 4.5 edit)."""
import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from services.tool_images import image_data_uri
from services.tools.base import ToolRequest, ToolSpec
from services.tools.fal_tool import run_fal

# All three fit Seedream's size rules (each side 1920 to 4096 px).
SHAPES = {"square": (2048, 2048), "portrait": (1920, 2560), "landscape": (2560, 1920)}
MAX_PHOTOS = 10  # the model takes up to 10 input pictures


class CollageOptions(BaseModel):
    model_config = ConfigDict(extra="forbid")
    prompt: str = Field(min_length=3, max_length=1000)
    shape: Literal["square", "portrait", "landscape"] = "square"

    @field_validator("prompt", mode="before")
    @classmethod
    def _clean(cls, value):
        # Quotes are fine in a collage idea; line breaks, tabs and extra spaces are squeezed.
        return " ".join(re.sub(r"[\x00-\x1f\x7f]", " ", value).split()) if isinstance(value, str) else value


def build_prompt(count: int, prompt: str) -> str:
    return (
        f"Make one collage image using all {count} photos provided. Keep every person, pet and object easy to "
        f"recognize, and do not change their faces. Arrange them nicely. The user's request: {prompt}"
    )


def payload(request: ToolRequest) -> dict:
    width, height = SHAPES[request.options.shape]
    return {
        "prompt": build_prompt(len(request.images), request.options.prompt),
        "image_urls": [image_data_uri(image) for image in request.images],
        "image_size": {"width": width, "height": height},
        "num_images": 1,
    }


async def run(request: ToolRequest):
    return await run_fal(request.settings.fal_edit_model, payload(request), request.settings)


SPEC = ToolSpec(id="collage", min_images=2, max_images=MAX_PHOTOS, input_max_side=1536, needs_fal=True,
                options_model=CollageOptions, handler=run)
