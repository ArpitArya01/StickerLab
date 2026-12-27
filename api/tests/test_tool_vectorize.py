"""Image Vectorizer tests."""
import re

from PIL import Image, ImageDraw

from services.tools.vectorize import DETAIL_SETTINGS, VectorizeOptions, add_view_box, vectorize_image


def _picture() -> Image.Image:
    image = Image.new("RGBA", (40, 30), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    draw.ellipse((5, 5, 30, 25), fill=(255, 0, 0, 255))
    draw.rectangle((25, 2, 38, 12), fill=(0, 0, 255, 255))
    return image


def test_svg_has_width_height_and_view_box():
    svg = vectorize_image(_picture(), VectorizeOptions())
    tag = re.search(r"<svg\b[^>]*>", svg).group(0)
    assert 'width="40"' in tag and 'height="30"' in tag
    assert 'viewBox="0 0 40 30"' in tag


def test_color_mode_keeps_transparent_areas_empty():
    svg = vectorize_image(_picture(), VectorizeOptions(colors="color"))
    fills = set(re.findall(r'fill="(#[0-9A-Fa-f]{6})"', svg))
    assert fills == {"#FF0000", "#0000FF"}


def test_black_and_white_uses_only_black():
    svg = vectorize_image(_picture(), VectorizeOptions(colors="bw"))
    fills = set(re.findall(r'fill="(#[0-9A-Fa-f]{6})"', svg))
    assert fills == {"#000000"}


def test_detail_settings():
    assert DETAIL_SETTINGS == {"simple": (10, 5, 32), "medium": (4, 6, 16), "detailed": (2, 8, 8)}


def test_view_box_is_not_added_twice():
    svg = '<svg width="2" height="2" viewBox="0 0 2 2"></svg>'
    assert add_view_box(svg, 2, 2) == svg
