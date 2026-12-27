"""Colorize Image: adds natural colors to a black-and-white photo (fal-ai/ddcolor)."""
from services.tool_images import image_data_uri
from services.tools.base import ToolRequest, ToolSpec
from services.tools.fal_tool import NoOptions, run_fal


def payload(request: ToolRequest) -> dict:
    return {"image_url": image_data_uri(request.images[0])}


async def run(request: ToolRequest):
    return await run_fal(request.settings.fal_colorize_model, payload(request), request.settings)


SPEC = ToolSpec(id="colorize", min_images=1, max_images=1, input_max_side=2048, needs_fal=True, options_model=NoOptions, handler=run)
