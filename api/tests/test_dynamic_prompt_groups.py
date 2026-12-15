from services.sticker_planner import create_sticker_plan
from services.prompt_builder import build_contact_sheet_prompt


def test_mixed_character_quantities_preserve_moods_and_total_16():
    plan = create_sticker_plan("I want 5 happy owls, 5 angry monkeys and 6 dancing pandas")
    assert not plan.clarification_required
    assert len(plan.stickers) == 16
    assert sum("happy owls" in item.preserved_user_requirement for item in plan.stickers) == 5
    assert sum("angry monkeys" in item.preserved_user_requirement for item in plan.stickers) == 5
    assert sum("dancing pandas" in item.preserved_user_requirement for item in plan.stickers) == 6
    prompt = build_contact_sheet_prompt(plan)
    assert "THE USER'S SUBJECT" in prompt
    assert "5 happy owls, 5 angry monkeys and 6 dancing pandas" in build_contact_sheet_prompt(plan, "none", "I want 5 happy owls, 5 angry monkeys and 6 dancing pandas")


def test_counted_groups_request_clarification_when_not_16():
    plan = create_sticker_plan("5 happy owls and 5 angry monkeys")
    assert plan.clarification_required
    assert "add up to 10" in plan.clarification_message


def test_reference_modes_add_distinct_instructions():
    plan = create_sticker_plan("A cute monkey sticker pack")
    same = build_contact_sheet_prompt(plan, "same_character")
    style = build_contact_sheet_prompt(plan, "style_reference")
    assert "CHARACTER IDENTITY SOURCE" in same
    assert "STYLE REFERENCE ONLY" in style
