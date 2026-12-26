from services.sticker_planner import create_sticker_plan
from services.prompt_builder import build_contact_sheet_prompt


def test_mixed_character_quantities_preserve_moods_and_total_9():
    plan = create_sticker_plan("I want 4 happy owls, 2 angry monkeys and 3 dancing pandas")
    assert not plan.clarification_required
    assert len(plan.stickers) == 9
    assert sum("happy owls" in item.preserved_user_requirement for item in plan.stickers) == 4
    assert sum("angry monkeys" in item.preserved_user_requirement for item in plan.stickers) == 2
    assert sum("dancing pandas" in item.preserved_user_requirement for item in plan.stickers) == 3
    prompt = build_contact_sheet_prompt(plan)
    assert "THE USER'S SUBJECT" in prompt
    assert "4 happy owls, 2 angry monkeys and 3 dancing pandas" in build_contact_sheet_prompt(plan, "none", "I want 4 happy owls, 2 angry monkeys and 3 dancing pandas")


def test_counted_groups_request_clarification_when_not_9():
    plan = create_sticker_plan("5 happy owls and 5 angry monkeys")
    assert plan.clarification_required
    assert "add up to 10" in plan.clarification_message


def test_reference_modes_add_distinct_instructions():
    plan = create_sticker_plan("A cute monkey sticker pack")
    same = build_contact_sheet_prompt(plan, "same_character")
    style = build_contact_sheet_prompt(plan, "style_reference")
    assert "CHARACTER IDENTITY SOURCE" in same
    assert "STYLE REFERENCE ONLY" in style
