"""Filesystem helper tests."""
from utils.file_utils import ensure_job_dir, sticker_filename


def test_ensure_job_dir_creates_directories(tmp_path):
    folder = ensure_job_dir(tmp_path / "outputs", "12345678-1234-1234-1234-123456789abc")
    assert folder.is_dir()


def test_sticker_filename_is_zero_padded():
    assert sticker_filename(1) == "StickerLab_Sticker_01.png"
    assert sticker_filename(16) == "StickerLab_Sticker_16.png"
