from io import BytesIO
from PIL import Image

from services.image_service import split_contact_sheet


def test_split_contact_sheet_creates_16_numbered_pngs(tmp_path):
    # Four-by-four source with a distinct color in each cell.
    sheet = Image.new("RGB", (400, 400), "white")
    for number in range(1, 17):
        row, col = divmod(number - 1, 4)
        color = (number * 10, number * 5, number * 3)
        for y in range(row * 100, (row + 1) * 100):
            for x in range(col * 100, (col + 1) * 100):
                sheet.putpixel((x, y), color)
    buffer = BytesIO()
    sheet.save(buffer, format="PNG")

    results = split_contact_sheet(buffer.getvalue(), tmp_path)

    assert len(results) == 16
    assert list(sorted(results)) == list(range(1, 17))
    for number, path in results.items():
        assert path.name == f"StickerLab_Sticker_{number:02d}.png"
        with Image.open(path) as image:
            assert image.size == (100, 100)
