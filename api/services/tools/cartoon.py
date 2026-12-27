"""Cartoon Yourself: redraws a photo in one of six styles (Seedream 4.5 edit)."""
from typing import Literal

from pydantic import BaseModel, ConfigDict

from services.tool_images import image_data_uri
from services.tools.base import ToolRequest, ToolSpec
from services.tools.fal_tool import run_fal

# Adding a style: one entry here and one in ui/components/tools/ToolOptions.tsx.
CARTOON_STYLES = {
    "cartoon": "Redraw this photo as a clean 2D cartoon illustration with bold outlines, flat bright colors and soft shading.",
    "anime": "Redraw this photo in Japanese anime style with clean line art, cel shading and expressive eyes.",
    "3d": "Turn this photo into a 3D animated movie character with soft lighting and smooth stylized features.",
    "pixel": "Redraw this photo as retro pixel art with a limited color palette and crisp square pixels.",
    "comic": "Redraw this photo as a comic book illustration with inked outlines, halftone shading and bold colors.",
    "chibi": "Redraw the person as a cute chibi character with a big head, small body and simple cute features.",
}
KEEP_PERSON = (
    "Keep the same person: same face shape, hair style and color, skin tone, clothes and pose, "
    "so they are easy to recognize. Keep the background simple. No text, no watermark."
)


class CartoonOptions(BaseModel):
    model_config = ConfigDict(extra="forbid")
    style: Literal["cartoon", "anime", "3d", "pixel", "comic", "chibi"] = "cartoon"


def payload(request: ToolRequest) -> dict:
    return {
        "prompt": f"{CARTOON_STYLES[request.options.style]} {KEEP_PERSON}",
        "image_urls": [image_data_uri(request.images[0])],
        "image_size": "auto_2K",
        "num_images": 1,
    }


async def run(request: ToolRequest):
    return await run_fal(request.settings.fal_edit_model, payload(request), request.settings)


SPEC = ToolSpec(id="cartoon", min_images=1, max_images=1, input_max_side=2048, needs_fal=True, options_model=CartoonOptions, handler=run)
