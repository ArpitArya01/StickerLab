"""Validate and normalize optional user reference photos."""
from io import BytesIO
from pathlib import Path
from PIL import Image, ImageOps, UnidentifiedImageError

ALLOWED_MIME = {"image/jpeg", "image/png", "image/webp"}

def normalize_reference_photo(data: bytes, content_type: str, destination: str | Path, max_mb: int = 8, max_side: int = 511) -> Path:
    if content_type not in ALLOWED_MIME:
        raise ValueError("Upload a JPG, PNG or WEBP reference photo.")
    if not data or len(data) > max_mb * 1024 * 1024:
        raise ValueError(f"Reference photo must be smaller than {max_mb} MB.")
    try:
        with Image.open(BytesIO(data)) as source:
            source.verify()
        with Image.open(BytesIO(data)) as source:
            image = ImageOps.exif_transpose(source).convert("RGB")
            image.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
            path = Path(destination)
            path.parent.mkdir(parents=True, exist_ok=True)
            image.save(path, "JPEG", quality=88, optimize=True)
            return path
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise ValueError("The uploaded file is not a valid image.") from exc
