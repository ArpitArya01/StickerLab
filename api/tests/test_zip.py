"""ZIP export excludes missing/empty sticker paths."""
import zipfile

from models.job_models import StickerJob
from services.zip_service import create_sticker_zip


def test_zip_contains_only_existing_successful_images(tmp_path):
    image_one = tmp_path / "one.png"
    image_three = tmp_path / "three.png"
    image_one.write_bytes(b"image-one")
    image_three.write_bytes(b"image-three")
    job = StickerJob(
        job_id="12345678-1234-1234-1234-123456789abc",
        prompt="A sticker pack",
        completed=2,
        failed=1,
        image_paths={1: str(image_one), 2: str(tmp_path / "missing.png"), 3: str(image_three)},
    )
    archive_path = create_sticker_zip(job, tmp_path / "job")
    with zipfile.ZipFile(archive_path) as archive:
        names = set(archive.namelist())
    assert "stickers/StickerLab_Sticker_01.png" in names
    assert "stickers/StickerLab_Sticker_03.png" in names
    assert "stickers/StickerLab_Sticker_02.png" not in names
    assert "README.txt" in names


def test_zip_rejects_job_with_no_images(tmp_path):
    job = StickerJob(job_id="12345678-1234-1234-1234-123456789abc", prompt="test")
    try:
        create_sticker_zip(job, tmp_path / "job")
    except FileNotFoundError:
        pass
    else:
        raise AssertionError("Expected a ZIP export without images to fail")
