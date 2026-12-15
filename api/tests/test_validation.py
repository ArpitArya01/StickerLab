"""Pydantic plan validation tests."""
import pytest
from pydantic import ValidationError

from models.sticker_models import StickerPlan
from services.sticker_planner import validate_requested_assignments
from tests.conftest import make_plan_data


def test_rejects_fewer_than_16_stickers():
    data = make_plan_data()
    data["stickers"] = data["stickers"][:15]
    with pytest.raises(ValidationError):
        StickerPlan.model_validate(data)


def test_rejects_more_than_16_stickers():
    data = make_plan_data()
    extra = dict(data["stickers"][0])
    extra["number"] = 17
    data["stickers"].append(extra)
    with pytest.raises(ValidationError):
        StickerPlan.model_validate(data)


def test_rejects_duplicate_sticker_numbers():
    data = make_plan_data()
    data["stickers"][15]["number"] = 1
    with pytest.raises(ValidationError):
        StickerPlan.model_validate(data)


def test_rejects_missing_generation_prompt():
    data = make_plan_data()
    data["stickers"][0]["generation_prompt"] = ""
    with pytest.raises(ValidationError):
        StickerPlan.model_validate(data)


def test_rejects_invalid_sticker_number():
    data = make_plan_data()
    data["stickers"][0]["number"] = 0
    with pytest.raises(ValidationError):
        StickerPlan.model_validate(data)


def test_rejects_unnumbered_requested_assignment_not_preserved():
    data = make_plan_data()
    data["requested_assignments"] = [
        {"scene": "Monkey sitting on a park bench", "sticker_number": None, "target_count": 1}
    ]
    plan = StickerPlan.model_validate(data)
    with pytest.raises(ValueError):
        validate_requested_assignments(plan)
