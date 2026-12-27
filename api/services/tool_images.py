"""Checks and prepares the photos uploaded to the photo tools, and checks their results."""
import base64
from dataclasses import dataclass
from io import BytesIO

from PIL import Image, ImageOps, UnidentifiedImageError

ALLOWED_CONTENT_TYPES = {"image/jpeg", "image/png", "image/webp"}
ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP"}
OUTPUT_MIME = {"JPEG": ("image/jpeg", "jpg"), "PNG": ("image/png", "png"), "WEBP": ("image/webp", "webp")}
MAX_INPUT_PIXELS = 40_000_000
MAX_OUTPUT_PIXELS = 80_000_000
WRONG_TYPE = "Upload a JPG, PNG or WEBP photo."


class ToolInputError(ValueError):
    """A problem with the user's input. The message is safe to show to the user."""


@dataclass(frozen=True)
class ToolResult:
    """One finished picture, ready to be saved to disk."""
    data: bytes
    mime: str
    ext: str
    width: int
    height: int


def has_transparency(image: Image.Image) -> bool:
    if image.mode not in {"RGBA", "LA", "PA"} and "transparency" not in image.info:
        return False
    alpha = image.convert("RGBA").getchannel("A")
    return alpha.getextrema()[0] < 255


def load_tool_image(data: bytes, content_type: str, *, max_mb: int, max_side: int) -> Image.Image:
    """Checks an uploaded photo and returns it upright, as RGB or RGBA, shrunk to max_side.

    The checks run cheapest first, and the pixel count is read from the header before the
    image is decoded, so a "decompression bomb" is rejected without using memory.
    """
    if (content_type or "").split(";")[0].strip().lower() not in ALLOWED_CONTENT_TYPES:
        raise ToolInputError(WRONG_TYPE)
    if not data:
        raise ToolInputError("The photo is empty.")
    if len(data) > max_mb * 1024 * 1024:
        raise ToolInputError(f"Each photo must be {max_mb} MB or smaller.")
    try:
        with Image.open(BytesIO(data)) as probe:
            if probe.format not in ALLOWED_FORMATS:
                raise ToolInputError(WRONG_TYPE)
            width, height = probe.size
            if width * height > MAX_INPUT_PIXELS:
                raise ToolInputError("This photo is too large. Use one under 40 megapixels.")
            probe.verify()
        with Image.open(BytesIO(data)) as source:
            source.load()
            image = ImageOps.exif_transpose(source)
    except ToolInputError:
        raise
    except (UnidentifiedImageError, Image.DecompressionBombError):
        raise ToolInputError(WRONG_TYPE) from None
    except Exception:  # Pillow raises many types for truncated or corrupt files.
        raise ToolInputError("The file is not a valid image.") from None

    image = image.convert("RGBA") if has_transparency(image) else image.convert("RGB")
    if max(image.size) > max_side:
        image.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
    return image


def flatten_on_white(image: Image.Image) -> Image.Image:
    if image.mode != "RGBA":
        return image.convert("RGB")
    background = Image.new("RGBA", image.size, (255, 255, 255, 255))
    background.alpha_composite(image)
    return background.convert("RGB")


def encode_png(image: Image.Image) -> bytes:
    buffer = BytesIO()
    image.save(buffer, format="PNG", optimize=True)
    return buffer.getvalue()


def encode_jpeg(image: Image.Image, quality: int = 92) -> bytes:
    buffer = BytesIO()
    flatten_on_white(image).save(buffer, format="JPEG", quality=quality)
    return buffer.getvalue()


def image_data_uri(image: Image.Image) -> str:
    """PNG when the photo has transparency, otherwise a smaller JPEG."""
    if image.mode == "RGBA":
        return "data:image/png;base64," + base64.b64encode(encode_png(image)).decode("ascii")
    return "data:image/jpeg;base64," + base64.b64encode(encode_jpeg(image)).decode("ascii")


def output_from_image_bytes(data: bytes) -> ToolResult:
    """Checks a picture returned by the image service and keeps its bytes unchanged."""
    try:
        with Image.open(BytesIO(data)) as image:
            if image.format not in OUTPUT_MIME:
                raise ValueError(f"Unexpected result format: {image.format}")
            width, height = image.size
            if width * height > MAX_OUTPUT_PIXELS:
                raise ValueError("Result image is too large.")
            mime, ext = OUTPUT_MIME[image.format]
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError) as exc:
        raise ValueError("The image service returned a file that is not an image.") from exc
    return ToolResult(data=data, mime=mime, ext=ext, width=width, height=height)
