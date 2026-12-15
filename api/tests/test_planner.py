"""Planner behavior tests using local sample plans (no API calls)."""
import json

from models.sticker_models import StickerPlan
from services.prompt_builder import build_generation_prompt
from services.sticker_planner import create_sticker_plan, parse_and_validate_plan
from tests.conftest import make_plan_data


def test_simple_prompt_plan_contains_exactly_16_stickers():
    plan = StickerPlan.model_validate(make_plan_data())
    assert len(plan.stickers) == 16
    assert [item.number for item in plan.stickers] == list(range(1, 17))


def test_global_theme_and_character_are_repeated_in_generation_prompts():
    plan = StickerPlan.model_validate(make_plan_data())
    for sticker in plan.stickers:
        prompt = build_generation_prompt(plan, sticker)
        assert plan.character_description in prompt
        assert plan.overall_style in prompt
        assert plan.overall_theme in prompt


def test_one_special_scene_is_assigned_exactly_once():
    data = make_plan_data()
    required_scene = "The monkey is sitting on a park bench."
    data["requested_assignments"] = [
        {"scene": required_scene, "sticker_number": None, "target_count": 1}
    ]
    data["stickers"][6]["scene"] = required_scene
    data["stickers"][6]["preserved_user_requirement"] = required_scene
    plan = parse_and_validate_plan(json.dumps(data))
    assert sum(item.preserved_user_requirement == required_scene for item in plan.stickers) == 1


def test_explicit_sticker_number_is_preserved():
    data = make_plan_data()
    required_scene = "The monkey rides a red bicycle."
    data["requested_assignments"] = [
        {"scene": required_scene, "sticker_number": 5, "target_count": 1}
    ]
    data["stickers"][4]["scene"] = required_scene
    data["stickers"][4]["preserved_user_requirement"] = required_scene
    plan = parse_and_validate_plan(json.dumps(data))
    assert plan.stickers[4].number == 5
    assert plan.stickers[4].preserved_user_requirement == required_scene


def test_multiple_special_scenes_are_preserved_at_their_numbers():
    data = make_plan_data()
    requirements = [(1, "The monkey waves hello."), (5, "The monkey rides a bicycle."), (10, "The monkey sleeps on a pillow.")]
    data["requested_assignments"] = [
        {"scene": scene, "sticker_number": number, "target_count": 1}
        for number, scene in requirements
    ]
    for number, scene in requirements:
        data["stickers"][number - 1]["scene"] = scene
        data["stickers"][number - 1]["preserved_user_requirement"] = scene
    plan = parse_and_validate_plan(json.dumps(data))
    for number, scene in requirements:
        assert plan.stickers[number - 1].preserved_user_requirement == scene


def test_all_16_user_supplied_scenes_are_followed_in_order():
    scenes = [f"User scene {number}: monkey does a different pose." for number in range(1, 17)]
    data = make_plan_data(scenes)
    data["requested_assignments"] = [
        {"scene": scene, "sticker_number": number, "target_count": 1}
        for number, scene in enumerate(scenes, start=1)
    ]
    for item, scene in zip(data["stickers"], scenes):
        item["preserved_user_requirement"] = scene
    plan = parse_and_validate_plan(json.dumps(data))
    assert [item.scene for item in plan.stickers] == scenes


def test_conflicting_instructions_can_return_clarification_without_images():
    data = {
        "clarification_required": True,
        "clarification_message": "You requested both a single character and three different characters. Which should be used?",
        "character_description": "",
        "overall_style": "",
        "overall_theme": "",
        "color_palette": [],
        "consistency_rules": [],
        "requested_assignments": [],
        "stickers": [],
    }
    plan = StickerPlan.model_validate(data)
    assert plan.clarification_required is True
    assert plan.stickers == []
    assert "Which" in plan.clarification_message


def test_local_planner_creates_sixteen_stickers_without_provider_api():
    plan = create_sticker_plan("A cute orange cat wearing a blue hoodie, kawaii style")
    assert len(plan.stickers) == 16
    assert plan.character_description.startswith("A cute orange cat")
    assert "kawaii" in plan.overall_style
    assert all("orange" in item.generation_prompt.lower() for item in plan.stickers)


def test_local_planner_preserves_explicit_numbered_scenes():
    plan = create_sticker_plan(
        "A monkey in a red hoodie.\n1. The monkey rides a bicycle.\n5. The monkey sleeps on a pillow."
    )
    assert plan.stickers[0].scene == "The monkey rides a bicycle."
    assert plan.stickers[0].preserved_user_requirement == "The monkey rides a bicycle."
    assert plan.stickers[4].scene == "The monkey sleeps on a pillow."
    assert plan.stickers[4].preserved_user_requirement == "The monkey sleeps on a pillow."
    assert len(plan.stickers) == 16
