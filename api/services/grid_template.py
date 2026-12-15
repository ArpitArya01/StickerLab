"""A blank 4x4 grid image sent to the model so it can see where the 16 cells are."""
from io import BytesIO

from PIL import Image, ImageDraw

LINE_COLOR = (190, 190, 190)
LINE_WIDTH = 4  # centered on each cell boundary, so 2px reach into each neighbouring cell


def make_grid_template(size: int = 2048) -> bytes:
    """White square canvas with thin grey lines marking a 4x4 grid. Returns PNG bytes."""
    image = Image.new("RGB", (size, size), (255, 255, 255))
    draw = ImageDraw.Draw(image)
    half = LINE_WIDTH // 2
    for index in range(5):
        position = round(index * size / 4)
        position = min(max(position, half), size - half - 1)
        draw.line([(position, 0), (position, size)], fill=LINE_COLOR, width=LINE_WIDTH)
        draw.line([(0, position), (size, position)], fill=LINE_COLOR, width=LINE_WIDTH)
    buffer = BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()
