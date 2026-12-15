"""WhatsApp sticker pack export (.wastickers, importable via the Sticker Maker app)."""
from io import BytesIO
from pathlib import Path
import zipfile

from PIL import Image
from models.job_models import StickerJob

STICKER_SIZE = 512
TRAY_SIZE = 96
MAX_STICKER_BYTES = 100 * 1024  # WhatsApp limit for static stickers
MIN_STICKERS = 3  # WhatsApp requires at least 3 stickers per pack
MAX_STICKERS = 30
PACK_FILENAME = "StickerLab_WhatsApp_Pack.wastickers"


def _fit_square(image: Image.Image, size: int) -> Image.Image:
    image = image.convert("RGBA")
    image.thumbnail((size, size), Image.LANCZOS)
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    canvas.paste(image, ((size - image.width) // 2, (size - image.height) // 2))
    return canvas


def _to_webp(path: Path) -> bytes:
    with Image.open(path) as source:
        sticker = _fit_square(source, STICKER_SIZE)
    data = b""
    for quality in (90, 80, 70, 60, 50, 40, 30):
        buffer = BytesIO()
        sticker.save(buffer, format="WEBP", quality=quality, method=6)
        data = buffer.getvalue()
        if len(data) <= MAX_STICKER_BYTES:
            break
    return data


def _to_tray_png(path: Path) -> bytes:
    with Image.open(path) as source:
        tray = _fit_square(source, TRAY_SIZE)
    buffer = BytesIO()
    tray.save(buffer, format="PNG", optimize=True)
    return buffer.getvalue()


def create_wastickers_pack(job: StickerJob, job_dir: str | Path) -> Path:
    job_dir = Path(job_dir)
    job_dir.mkdir(parents=True, exist_ok=True)
    pack_path = job_dir / PACK_FILENAME
    files = [
        Path(p) for _, p in sorted(job.image_paths.items())
        if Path(p).is_file() and Path(p).stat().st_size > 0
    ][:MAX_STICKERS]
    if len(files) < MIN_STICKERS:
        raise FileNotFoundError(
            f"WhatsApp packs need at least {MIN_STICKERS} stickers; only {len(files)} available."
        )
    title = (job.prompt or "StickerLab Pack").strip().replace("\n", " ")[:30] or "StickerLab Pack"
    with zipfile.ZipFile(pack_path, "w", compression=zipfile.ZIP_STORED) as archive:
        archive.writestr("title.txt", title)
        archive.writestr("author.txt", "StickerLab")
        archive.writestr("tray.png", _to_tray_png(files[0]))
        for index, path in enumerate(files, start=1):
            archive.writestr(f"{index}.webp", _to_webp(path))
    return pack_path
