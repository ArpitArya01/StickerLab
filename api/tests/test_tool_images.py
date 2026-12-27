"""Checks on photos uploaded to the photo tools."""
from io import BytesIO

import pytest
from PIL import Image

from services.tool_images import (
    ToolInputError,
    image_data_uri,
    load_tool_image,
    output_from_image_bytes,
)


def _encode(image: Image.Image, fmt: str, **kwargs) -> bytes:
    buffer = BytesIO()
    image.save(buffer, format=fmt, **kwargs)
    return buffer.getvalue()


def _load(data: bytes, content_type: str = "image/png", max_side: int = 2048):
    return load_tool_image(data, content_type, max_mb=8, max_side=max_side)


def test_rejects_wrong_content_type():
    with pytest.raises(ToolInputError, match="JPG, PNG or WEBP"):
        _load(_encode(Image.new("RGB", (4, 4)), "PNG"), "image/gif")


def test_rejects_empty_file():
    with pytest.raises(ToolInputError, match="empty"):
        _load(b"")


def test_rejects_file_over_the_size_limit():
    with pytest.raises(ToolInputError, match="8 MB"):
        _load(b"x" * (8 * 1024 * 1024 + 1))


def test_rejects_a_gif_sent_as_png():
    with pytest.raises(ToolInputError, match="JPG, PNG or WEBP"):
        _load(_encode(Image.new("RGB", (4, 4)), "GIF"))


def test_rejects_too_many_pixels_before_decoding():
    # A tiny PNG whose header claims 8000 x 6000 pixels (48 MP).
    data = _encode(Image.new("1", (8000, 6000)), "PNG", optimize=True)
    with pytest.raises(ToolInputError, match="40 megapixels"):
        _load(data)


def test_rejects_a_truncated_file():
    data = _encode(Image.new("RGB", (64, 64), (200, 10, 10)), "PNG")
    with pytest.raises(ToolInputError):
        _load(data[: len(data) // 2])


def test_turns_photo_upright_from_exif():
    image = Image.new("RGB", (40, 20))
    exif = image.getexif()
    exif[0x0112] = 6  # rotated 90 degrees
    loaded = _load(_encode(image, "JPEG", exif=exif), "image/jpeg")
    assert loaded.size == (20, 40)


def test_keeps_transparency_and_drops_unused_alpha():
    clear = Image.new("RGBA", (8, 8), (255, 0, 0, 0))
    assert _load(_encode(clear, "PNG")).mode == "RGBA"
    opaque = Image.new("RGBA", (8, 8), (255, 0, 0, 255))
    assert _load(_encode(opaque, "PNG")).mode == "RGB"


def test_shrinks_to_max_side():
    loaded = _load(_encode(Image.new("RGB", (400, 200)), "PNG"), max_side=100)
    assert loaded.size == (100, 50)


def test_data_uri_uses_png_only_for_transparent_photos():
    assert image_data_uri(Image.new("RGBA", (4, 4))).startswith("data:image/png;base64,")
    assert image_data_uri(Image.new("RGB", (4, 4))).startswith("data:image/jpeg;base64,")


def test_output_check_reads_format_and_size():
    data = _encode(Image.new("RGB", (30, 20)), "JPEG")
    result = output_from_image_bytes(data)
    assert (result.mime, result.ext, result.width, result.height) == ("image/jpeg", "jpg", 30, 20)
    assert result.data == data
    with pytest.raises(ValueError):
        output_from_image_bytes(b"not an image")
