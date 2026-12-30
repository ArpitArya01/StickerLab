"""Shared builders for StickerLab tests."""
import pytest

from models.sticker_models import StickerPlan
from services import rate_limit


@pytest.fixture(autouse=True)
def _fresh_rate_limits():
    """Each test starts with empty request counts, so tests don't use up each other's limits."""
    rate_limit.reset_all()
    yield
    rate_limit.reset_all()


def make_plan_data(scenes=None):
    scenes = scenes or [f"A monkey doing action {number}." for number in range(1, 10)]
    stickers = []
    for number, scene in enumerate(scenes, start=1):
        stickers.append(
            {
                "number": number,
                "scene": scene,
                "expression": "Happy",
                "action": scene,
                "background": "Simple pastel background",
                "generation_prompt": (
                    "A detailed sticker illustration showing the same small brown monkey "
                    "wearing a yellow hoodie. " + scene
                ),
                "preserved_user_requirement": "",
            }
        )
    return {
        "clarification_required": False,
        "clarification_message": "",
        "character_description": "A small brown monkey with a round face and yellow hoodie.",
        "overall_style": "Cute 2D cartoon sticker illustration",
        "overall_theme": "Funny and expressive monkey pack",
        "color_palette": ["brown", "yellow", "cream"],
        "consistency_rules": ["Keep the same monkey and yellow hoodie in every image."],
        "requested_assignments": [],
        "stickers": stickers,
    }


@pytest.fixture

def valid_plan():
    return StickerPlan.model_validate(make_plan_data())
