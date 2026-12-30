from io import BytesIO
from PIL import Image
import pytest

from services.image_service import save_sticker_png, split_contact_sheet


def _sheet(size):
    sheet = Image.new("RGB", (size, size), "white")
    for number in range(1, 10):
        row, col = divmod(number - 1, 3)
        color = (number * 20, number * 10, number * 5)
        for y in range(round(row * size / 3), round((row + 1) * size / 3)):
            for x in range(round(col * size / 3), round((col + 1) * size / 3)):
                sheet.putpixel((x, y), color)
    buffer = BytesIO()
    sheet.save(buffer, format="PNG")
    return buffer.getvalue()


def test_split_contact_sheet_creates_9_numbered_pngs_in_row_major_order(tmp_path):
    results = split_contact_sheet(_sheet(450), tmp_path)

    assert list(sorted(results)) == list(range(1, 10))
    for number, path in results.items():
        assert path.name == f"StickerLab_Sticker_{number:02d}.png"
        with Image.open(path) as image:
            assert image.size == (150, 150)
            assert image.getpixel((75, 75)) == (number * 20, number * 10, number * 5)


def test_split_contact_sheet_uneven_size_has_no_gaps(tmp_path):
    results = split_contact_sheet(_sheet(400), tmp_path)

    widths = []
    for number in (1, 2, 3):
        with Image.open(results[number]) as image:
            widths.append(image.size[0])
    assert sum(widths) == 400
    assert max(widths) - min(widths) <= 1

def test_save_sticker_png_rejects_huge_picture(tmp_path):
    buffer = BytesIO()
    Image.new("1", (8000, 6000), 1).save(buffer, format="PNG")
    destination = tmp_path / "StickerLab_Sticker_01.png"
    with pytest.raises(ValueError):
        save_sticker_png(buffer.getvalue(), destination)
    assert not destination.exists()
