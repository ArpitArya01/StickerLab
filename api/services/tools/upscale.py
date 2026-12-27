"""8K Upscaler: 2x, 4x or 8K without blur (fal-ai/seedvr/upscale/image)."""
from typing import Literal

from pydantic import BaseModel, ConfigDict

from services.tool_images import ToolInputError, image_data_uri
from services.tools.base import ToolRequest, ToolSpec
from services.tools.fal_tool import run_fal

MAX_SIDE = 8192  # the largest result allowed for 2x and 4x
TARGET_8K = 7680
MAX_FACTOR = 10  # the model accepts 1 to 10
MIN_FACTOR = 1.05


class UpscaleOptions(BaseModel):
    model_config = ConfigDict(extra="forbid")
    size: Literal["2x", "4x", "8k"] = "2x"


def upscale_factor(width: int, height: int, size: str) -> float:
    """The same math as ui/lib/upscale-size.ts."""
    longest = max(width, height)
    if size == "8k":
        return min(MAX_FACTOR, TARGET_8K / longest)
    factor = 2 if size == "2x" else 4
    return min(factor, MAX_SIDE / longest)


def upscaled_size(width: int, height: int, size: str) -> tuple[int, int]:
    factor = upscale_factor(width, height, size)
    return round(width * factor), round(height * factor)


def validate(request: ToolRequest) -> None:
    image = request.images[0]
    if upscale_factor(image.width, image.height, request.options.size) < MIN_FACTOR:
        raise ToolInputError("This photo is already 8K or bigger." if request.options.size == "8k" else "This photo is already very big.")


def payload(request: ToolRequest) -> dict:
    image = request.images[0]
    return {
        "image_url": image_data_uri(image),
        "upscale_mode": "factor",
        "upscale_factor": round(upscale_factor(image.width, image.height, request.options.size), 4),
        # JPEG keeps 8K files small; PNG only when the photo has transparency.
        "output_format": "png" if image.mode == "RGBA" else "jpg",
    }


async def run(request: ToolRequest):
    return await run_fal(request.settings.fal_upscale_model, payload(request), request.settings)


SPEC = ToolSpec(id="upscale", min_images=1, max_images=1, input_max_side=4096, needs_fal=True,
                options_model=UpscaleOptions, handler=run, validate=validate)
