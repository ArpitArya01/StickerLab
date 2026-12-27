"""Image Enhancer: a clearer, sharper photo about twice as big (fal-ai/clarity-upscaler)."""
from services.tool_images import image_data_uri
from services.tools.base import ToolRequest, ToolSpec
from services.tools.fal_tool import NoOptions, run_fal


def payload(request: ToolRequest) -> dict:
    return {"image_url": image_data_uri(request.images[0]), "upscale_factor": 2, "creativity": 0.35, "resemblance": 0.6}


async def run(request: ToolRequest):
    return await run_fal(request.settings.fal_enhance_model, payload(request), request.settings)


SPEC = ToolSpec(id="enhance", min_images=1, max_images=1, input_max_side=1536, needs_fal=True, options_model=NoOptions, handler=run)
