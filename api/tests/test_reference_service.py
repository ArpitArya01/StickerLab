from pathlib import Path
from io import BytesIO
from PIL import Image
import pytest

from services.reference_service import normalize_reference_photo


def _image_bytes(size=(900, 600)):
    buffer = BytesIO()
    Image.new("RGB", size, "#d9b8a8").save(buffer, format="PNG")
    return buffer.getvalue()


def test_reference_photo_is_validated_and_resized_under_512(tmp_path):
    output = normalize_reference_photo(_image_bytes(), "image/png", tmp_path / "reference.jpg")
    with Image.open(output) as image:
        assert max(image.size) < 512
        assert image.format == "JPEG"


def test_reference_photo_rejects_unsupported_mime(tmp_path):
    with pytest.raises(ValueError, match="JPG, PNG or WEBP"):
        normalize_reference_photo(_image_bytes(), "image/gif", tmp_path / "reference.jpg")


def test_reference_photo_rejects_oversized_file(tmp_path):
    with pytest.raises(ValueError, match="smaller than 0 MB"):
        normalize_reference_photo(_image_bytes(), "image/png", tmp_path / "reference.jpg", max_mb=0)

def _huge_png():
    """A small file that would decode to 48 megapixels (a "decompression bomb")."""
    buffer = BytesIO()
    Image.new("1", (8000, 6000), 1).save(buffer, format="PNG")
    return buffer.getvalue()


def test_reference_photo_rejects_huge_picture_before_decoding(tmp_path):
    data = _huge_png()
    assert len(data) < 1024 * 1024
    with pytest.raises(ValueError, match="40 megapixels"):
        normalize_reference_photo(data, "image/png", tmp_path / "reference.jpg")
    assert not (tmp_path / "reference.jpg").exists()
