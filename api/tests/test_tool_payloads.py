"""The exact request each AI tool sends to fal.ai, and the checks that run before it."""
from io import BytesIO

import pytest
from PIL import Image
from pydantic import ValidationError

from config import Settings
from services.tool_images import ToolInputError
from services.tools import TOOLS, cartoon, collage, colorize, enhance, logo, remove_object, restore, upscale
from services.tools.base import ToolRequest

SETTINGS = Settings(_env_file=None, fal_key="k")


def _request(slug, images=1, size=(100, 80), mode="RGB", options=None, mask=None):
    spec = TOOLS[slug]
    pictures = [Image.new(mode, size, (10, 20, 30, 255) if mode == "RGBA" else (10, 20, 30)) for _ in range(images)]
    return ToolRequest(images=pictures, options=spec.options_model.model_validate(options or {}), settings=SETTINGS, mask=mask)


def test_every_tool_has_valid_limits():
    assert set(TOOLS) == {"enhance", "upscale", "restore", "colorize", "remove-object", "cartoon", "logo", "collage", "vectorize"}
    for spec in TOOLS.values():
        assert 0 <= spec.min_images <= spec.max_images <= 10
        assert spec.needs_fal == (spec.id != "vectorize")
        assert spec.needs_mask == (spec.id == "remove-object")


def test_enhance_payload():
    body = enhance.payload(_request("enhance"))
    assert body["image_url"].startswith("data:image/jpeg;base64,")
    assert {k: v for k, v in body.items() if k != "image_url"} == {"upscale_factor": 2, "creativity": 0.35, "resemblance": 0.6}


def test_restore_and_colorize_payloads():
    assert set(restore.payload(_request("restore"))) == {"image_url", "output_format"}
    assert restore.payload(_request("restore"))["output_format"] == "png"
    assert set(colorize.payload(_request("colorize"))) == {"image_url"}


def test_transparent_photos_are_sent_as_png():
    body = enhance.payload(_request("enhance", mode="RGBA"))
    assert body["image_url"].startswith("data:image/png;base64,")


@pytest.mark.parametrize(
    ("size", "photo", "expected"),
    [
        ("2x", (1000, 750), (2000, 1500)),
        ("4x", (1000, 750), (4000, 3000)),
        ("4x", (3000, 1500), (8192, 4096)),  # capped at 8192 px
        ("8k", (1000, 750), (7680, 5760)),
        ("8k", (500, 400), (5000, 4000)),  # the model's 10x limit
    ],
)
def test_upscale_size_math(size, photo, expected):
    assert upscale.upscaled_size(*photo, size) == expected


def test_upscale_rejects_photos_that_are_already_big():
    with pytest.raises(ToolInputError, match="already 8K"):
        upscale.validate(_request("upscale", size=(7600, 4000), options={"size": "8k"}))
    with pytest.raises(ToolInputError, match="already very big"):
        upscale.validate(_request("upscale", size=(8000, 4000), options={"size": "2x"}))
    upscale.validate(_request("upscale", size=(1000, 750), options={"size": "8k"}))


def test_upscale_payload():
    body = upscale.payload(_request("upscale", size=(1000, 750), options={"size": "8k"}))
    assert {k: v for k, v in body.items() if k != "image_url"} == {"upscale_mode": "factor", "upscale_factor": 7.68, "output_format": "jpg"}
    assert upscale.payload(_request("upscale", mode="RGBA"))["output_format"] == "png"


def _png(image):
    buffer = BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


def test_mask_is_resized_and_made_pure_black_and_white():
    painted = Image.new("L", (50, 40), 0)
    painted.paste(200, (10, 10, 30, 30))
    painted.paste(100, (35, 5, 45, 15))  # light gray strokes below the cutoff are dropped
    mask = remove_object.prepare_mask(_png(painted), (100, 80))
    assert mask.size == (100, 80)
    assert sum(mask.histogram()[1:255]) == 0  # only pure black (0) and pure white (255)
    assert mask.getpixel((40, 40)) == 255
    assert mask.getpixel((80, 20)) == 0


@pytest.mark.parametrize("data", [b"", _png(Image.new("L", (10, 10), 0))])
def test_empty_mask_is_rejected(data):
    with pytest.raises(ToolInputError, match="Paint over"):
        remove_object.prepare_mask(data, (10, 10))


def test_bad_mask_is_rejected():
    with pytest.raises(ToolInputError, match="not a valid image"):
        remove_object.prepare_mask(b"not a png", (10, 10))


def test_remove_object_payload():
    mask = remove_object.prepare_mask(_png(Image.new("L", (100, 80), 255)), (100, 80))
    body = remove_object.payload(_request("remove-object", mask=mask))
    assert body["mask_url"].startswith("data:image/png;base64,")
    assert (body["mask_type"], body["preserve_alpha"]) == ("manual", True)


def test_cartoon_payload_uses_the_style_prompt():
    body = cartoon.payload(_request("cartoon", options={"style": "anime"}))
    assert body["prompt"].startswith(cartoon.CARTOON_STYLES["anime"])
    assert body["prompt"].endswith(cartoon.KEEP_PERSON)
    assert (body["image_size"], body["num_images"], len(body["image_urls"])) == ("auto_2K", 1, 1)
    with pytest.raises(ValidationError):
        cartoon.CartoonOptions(style="watercolor")


def test_logo_cleans_the_name_and_builds_the_prompt():
    options = logo.LogoOptions(name='  Sunny "Bakery"\n', about="Fresh bread\tdaily", style="playful", color="#ff7a00")
    assert options.name == "Sunny Bakery"
    assert options.about == "Fresh bread daily"
    prompt = logo.build_prompt(options)
    assert prompt.startswith('A friendly, playful, rounded, colorful logo for a business called "Sunny Bakery".')
    assert "The business: Fresh bread daily." in prompt
    assert "Main color: #ff7a00." in prompt
    assert "Follow these specifications" not in prompt


def test_logo_adds_specifications_to_the_prompt():
    prompt = logo.build_prompt(logo.LogoOptions(name="Sunny", specifications="round badge, no gradients"))
    assert "Follow these specifications: round badge, no gradients." in prompt


def test_logo_does_not_double_the_final_period():
    prompt = logo.build_prompt(logo.LogoOptions(name="Sunny", about="We bake bread.", specifications="Round badge.\nNo gradients!"))
    assert "The business: We bake bread. The logo" in prompt
    assert "Follow these specifications: Round badge. No gradients! Flat" in prompt


def test_logo_leaves_out_empty_fields():
    prompt = logo.build_prompt(logo.LogoOptions(name="Sunny"))
    assert "The business:" not in prompt and "Main color" not in prompt


@pytest.mark.parametrize("options", [{}, {"name": ""}, {"name": "x" * 41}, {"name": "A", "about": "x" * 501}, {"name": "A", "specifications": "x" * 501}, {"name": "A", "color": "orange"}])
def test_logo_rejects_bad_options(options):
    with pytest.raises(ValidationError):
        logo.LogoOptions.model_validate(options)


def test_logo_payload_asks_for_four():
    body = logo.payload(ToolRequest(images=[], options=logo.LogoOptions(name="Sunny"), settings=SETTINGS))
    assert body["num_images"] == 4
    assert body["image_size"] == {"width": 2048, "height": 2048}


def test_collage_payload():
    body = collage.payload(_request("collage", images=3, options={"prompt": "birthday\ncollage", "shape": "portrait"}))
    assert body["prompt"].startswith("Make one collage image using all 3 photos provided.")
    assert body["prompt"].endswith("The user's request: birthday collage")
    assert body["image_size"] == {"width": 1920, "height": 2560}
    assert len(body["image_urls"]) == 3


@pytest.mark.parametrize("options", [{}, {"prompt": "hi"}, {"prompt": "x" * 1001}, {"prompt": "nice one", "shape": "round"}])
def test_collage_rejects_bad_options(options):
    with pytest.raises(ValidationError):
        collage.CollageOptions.model_validate(options)
