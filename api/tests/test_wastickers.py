"""WhatsApp .wastickers export."""
import zipfile
from io import BytesIO

import pytest
from PIL import Image

from models.job_models import StickerJob
from services.wastickers_service import create_wastickers_pack


def _make_job(tmp_path, count):
    paths = {}
    for n in range(1, count + 1):
        p = tmp_path / f"s{n}.png"
        Image.new("RGB", (300, 200), (n * 20 % 255, 100, 150)).save(p)
        paths[n] = str(p)
    return StickerJob(job_id="12345678-1234-1234-1234-123456789abc", prompt="Happy owls", image_paths=paths)


def test_pack_has_512_webp_stickers_and_96_tray(tmp_path):
    pack = create_wastickers_pack(_make_job(tmp_path, 4), tmp_path / "job")
    with zipfile.ZipFile(pack) as z:
        names = set(z.namelist())
        assert {"title.txt", "author.txt", "tray.png", "1.webp", "4.webp"} <= names
        sticker = Image.open(BytesIO(z.read("1.webp")))
        tray = Image.open(BytesIO(z.read("tray.png")))
        assert sticker.size == (512, 512) and sticker.format == "WEBP"
        assert len(z.read("1.webp")) <= 100 * 1024
        assert tray.size == (96, 96)


def test_pack_needs_at_least_three_stickers(tmp_path):
    with pytest.raises(FileNotFoundError):
        create_wastickers_pack(_make_job(tmp_path, 2), tmp_path / "job")
