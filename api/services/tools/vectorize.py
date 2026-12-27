"""Image Vectorizer: turns a picture into an SVG with VTracer. Free, no AI."""
import asyncio
import re
from typing import Literal

import vtracer
from PIL import Image
from pydantic import BaseModel, ConfigDict

from services.tool_images import ToolResult, flatten_on_white
from services.tools.base import ToolRequest, ToolSpec


class VectorizeOptions(BaseModel):
    model_config = ConfigDict(extra="forbid")
    colors: Literal["color", "bw"] = "color"
    detail: Literal["simple", "medium", "detailed"] = "medium"


# filter_speckle, color_precision, layer_difference
DETAIL_SETTINGS = {
    "simple": (10, 5, 32),
    "medium": (4, 6, 16),
    "detailed": (2, 8, 8),
}


def vectorize_image(image: Image.Image, options: VectorizeOptions) -> str:
    speckle, precision, difference = DETAIL_SETTINGS[options.detail]
    if options.colors == "bw":
        # Put transparent areas on white first, or they would trace as black.
        pixels = flatten_on_white(image).convert("RGBA")
        clustering = "bw"
    else:
        pixels = image.convert("RGBA")
        clustering = "color-cluster"
    config = vtracer.Config(
        clustering=clustering,
        hierarchical="stacked",
        mode="spline",
        filter_speckle=speckle,
        color_precision=precision,
        layer_difference=difference,
    )
    svg = config.convert_pixels(pixels.tobytes(), pixels.width, pixels.height)
    return add_view_box(svg, pixels.width, pixels.height)


def add_view_box(svg: str, width: int, height: int) -> str:
    """VTracer writes width and height but no viewBox, so the SVG would not scale."""
    match = re.search(r"<svg\b[^>]*>", svg)
    if not match or "viewBox" in match.group(0):
        return svg
    tag = match.group(0)[:-1].rstrip("/").rstrip() + f' viewBox="0 0 {width} {height}">'
    return svg[: match.start()] + tag + svg[match.end():]


async def run(request: ToolRequest) -> list[ToolResult]:
    image = request.images[0]
    svg = await asyncio.to_thread(vectorize_image, image, request.options)
    return [ToolResult(data=svg.encode("utf-8"), mime="image/svg+xml", ext="svg", width=image.width, height=image.height)]


SPEC = ToolSpec(
    id="vectorize",
    min_images=1,
    max_images=1,
    input_max_side=2048,
    needs_fal=False,
    options_model=VectorizeOptions,
    handler=run,
)
