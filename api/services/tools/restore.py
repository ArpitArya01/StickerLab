"""Photo Restoration: repairs old, torn or faded photos (fal-ai/image-editing/photo-restoration)."""
from services.tool_images import image_data_uri
from services.tools.base import ToolRequest, ToolSpec
from services.tools.fal_tool import NoOptions, run_fal


def payload(request: ToolRequest) -> dict:
    return {"image_url": image_data_uri(request.images[0]), "output_format": "png"}


async def run(request: ToolRequest):
    return await run_fal(request.settings.fal_restore_model, payload(request), request.settings)


SPEC = ToolSpec(id="restore", min_images=1, max_images=1, input_max_side=2048, needs_fal=True, options_model=NoOptions, handler=run)
