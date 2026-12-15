"""Image normalization, 4x4 contact-sheet slicing, and storage."""
from io import BytesIO
from pathlib import Path
from PIL import Image, UnidentifiedImageError


def split_contact_sheet(image_bytes: bytes, output_dir: str | Path, inset: int = 0) -> dict[int, Path]:
    """Split one provider image into 16 equal cells, numbered row-major (1..16).

    inset trims that many pixels off every cell edge, to drop leftover grid lines.
    """
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    try:
        with Image.open(BytesIO(image_bytes)) as source:
            source.load()
            image = source.convert("RGBA" if "A" in source.getbands() else "RGB")
            width, height = image.size
            if width < 4 or height < 4:
                raise ValueError("The generated contact sheet is too small to split.")
            results: dict[int, Path] = {}
            for number in range(1, 17):
                row, col = divmod(number - 1, 4)
                left = round(col * width / 4)
                upper = round(row * height / 4)
                right = round((col + 1) * width / 4)
                lower = round((row + 1) * height / 4)
                if inset > 0:
                    left, upper, right, lower = left + inset, upper + inset, right - inset, lower - inset
                cell = image.crop((left, upper, right, lower))
                destination = output_dir / f"StickerLab_Sticker_{number:02d}.png"
                cell.save(destination, format="PNG", optimize=True)
                results[number] = destination
    except (UnidentifiedImageError, OSError) as exc:
        raise ValueError("The image provider returned an image that could not be split into 16 stickers.") from exc
    return results


def empty_cells(image_paths: dict[int, Path], min_ink: float = 0.004) -> list[int]:
    """Numbers of cells that are (almost) blank white, meaning the model skipped that sticker."""
    empty = []
    for number, path in image_paths.items():
        with Image.open(path) as cell:
            gray = cell.convert("L").resize((64, 64))
            dark = sum(1 for value in gray.getdata() if value < 235)
        if dark / (64 * 64) < min_ink:
            empty.append(number)
    return sorted(empty)


def save_sticker_png(image_bytes: bytes, destination: str | Path) -> Path:
    """Decode a provider image and write a valid PNG, preserving alpha if present."""
    destination = Path(destination)
    destination.parent.mkdir(parents=True, exist_ok=True)
    try:
        with Image.open(BytesIO(image_bytes)) as image:
            image.load()
            converted = image.convert("RGBA") if "A" in image.getbands() else image.convert("RGB")
            converted.save(destination, format="PNG", optimize=True)
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise ValueError("The image provider returned data that Pillow could not decode.") from exc
    if not destination.is_file() or destination.stat().st_size == 0:
        raise OSError("Sticker image could not be saved.")
    return destination


class BackgroundRemovalProvider:
    """Interface seam for a future real alpha-matting/background-removal API."""
    async def remove_background(self, image_bytes: bytes) -> bytes:
        raise NotImplementedError("Connect a dedicated background-removal provider before enabling this operation.")
