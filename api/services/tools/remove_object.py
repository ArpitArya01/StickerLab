"""Object Remover: erases what the user painted over (fal-ai/bria/eraser)."""
import base64
from io import BytesIO

from PIL import Image, UnidentifiedImageError

from services.tool_images import MAX_INPUT_PIXELS, ToolInputError, encode_png, image_data_uri
from services.tools.base import ToolRequest, ToolSpec
from services.tools.fal_tool import NoOptions, run_fal

EMPTY_MASK = "Paint over the thing you want to remove."


def prepare_mask(data: bytes, size: tuple[int, int]) -> Image.Image:
    """A pure black-and-white mask at the photo's size. White means "remove"."""
    if not data:
        raise ToolInputError(EMPTY_MASK)
    try:
        with Image.open(BytesIO(data)) as source:
            if source.width * source.height > MAX_INPUT_PIXELS:
                raise ToolInputError("The mask is too large.")
            source.load()
            gray = source.convert("L")
    except ToolInputError:
        raise
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError):
        raise ToolInputError("The mask is not a valid image.") from None
    if gray.size != size:
        gray = gray.resize(size, Image.Resampling.NEAREST)
    mask = gray.point(lambda value: 255 if value >= 128 else 0)
    if mask.getextrema()[1] == 0:
        raise ToolInputError(EMPTY_MASK)
    return mask


def payload(request: ToolRequest) -> dict:
    mask_uri = "data:image/png;base64," + base64.b64encode(encode_png(request.mask)).decode("ascii")
    return {"image_url": image_data_uri(request.images[0]), "mask_url": mask_uri, "mask_type": "manual", "preserve_alpha": True}


async def run(request: ToolRequest):
    return await run_fal(request.settings.fal_erase_model, payload(request), request.settings)


SPEC = ToolSpec(id="remove-object", min_images=1, max_images=1, input_max_side=2048, needs_fal=True,
                options_model=NoOptions, handler=run, needs_mask=True)
