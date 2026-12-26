"""Local, rule-based planning for a consistent 9-sticker pack.

No external language-model service is used here. The planner keeps explicitly numbered
scenes from the user's prompt and fills remaining slots with varied, reusable scene ideas.
"""
from __future__ import annotations

import json
import re
from typing import Iterable

from pydantic import ValidationError

from services.pack_layout import PACK_SIZE
from models.sticker_models import (
    RequestedAssignment,
    StickerPlan,
    StickerPlanItem,
)


DEFAULT_SCENES = [
    ("Smiling and waving hello", "Happy smile", "Waving one hand", "Clean, simple accent backdrop"),
    ("Laughing with eyes closed", "Big joyful laugh", "Leaning forward while laughing", "Small playful motion accents"),
    ("Giving a confident thumbs-up", "Confident grin", "Holding one thumb up", "Simple positive accent backdrop"),
    ("Sitting and relaxing", "Calm, content expression", "Sitting in a relaxed pose", "Minimal cozy setting"),
    ("Dancing with excitement", "Excited expression", "A lively dance pose", "A few energetic motion marks"),
    ("Looking surprised", "Wide-eyed surprise", "Hands raised near the face", "Simple burst-shaped accent"),
    ("Thinking carefully", "Thoughtful expression", "One hand resting near the chin", "Small thought-bubble-shaped accent without text"),
    ("Celebrating a little victory", "Proud, delighted smile", "Both arms raised in celebration", "Confetti-like shapes without lettering"),
    ("Sending a friendly heart", "Warm affectionate smile", "Holding a small heart symbol", "Soft heart-shaped accents"),
    ("Feeling sleepy", "Drowsy expression", "Yawning and stretching", "A simple moon and star accent"),
    ("Working with focus", "Focused expression", "Holding a tiny tool or useful prop", "Minimal work-themed accent backdrop"),
    ("Making a playful silly face", "Playful goofy expression", "Tilting the head and making a funny pose", "Small playful accent marks"),
    ("Cheering someone on", "Encouraging smile", "Making two small cheering fists", "A few uplifting motion accents"),
    ("Enjoying a tasty treat", "Satisfied, delighted expression", "Holding a small snack or treat", "Simple food-themed accent backdrop"),
    ("Wishing good luck", "Hopeful expression", "Making a lucky gesture", "A few tiny star accents"),
    ("Giving a final friendly wave", "Gentle cheerful smile", "Turning slightly and waving goodbye", "Clean, simple closing accent backdrop"),
]

STYLE_RULES = [
    (r"\b(kawaii|chibi)\b", "cute kawaii chibi illustration"),
    (r"\banime\b", "anime-inspired illustration"),
    (r"\b(doodle|hand[- ]drawn)\b", "hand-drawn doodle illustration"),
    (r"\b(vector|flat design|flat illustration)\b", "clean flat vector illustration"),
    (r"\b(watercolor|water colour)\b", "soft watercolor illustration"),
    (r"\b(pixel art|pixelated)\b", "crisp pixel-art illustration"),
    (r"\b(clay|claymation)\b", "soft clay-style 3D illustration"),
    (r"\b(3d|three[- ]dimensional)\b", "polished dimensional 3D illustration"),
    (r"\b(photorealistic|photo realistic|realistic)\b", "realistic digital illustration"),
    (r"\b(cartoon|comic)\b", "expressive cartoon illustration"),
]

COLOR_WORDS = (
    "red", "orange", "yellow", "green", "blue", "purple", "pink", "black", "white",
    "grey", "gray", "brown", "beige", "cream", "teal", "turquoise", "gold", "silver",
    "lavender", "mint", "coral", "peach", "navy", "pastel",
)

NUMBERED_SCENE_RE = re.compile(
    r"^\s*(?:sticker\s*)?(\d{1,2})\s*[.):\-]\s*(.+?)\s*$", re.IGNORECASE
)


def validate_requested_assignments(plan: StickerPlan) -> StickerPlan:
    """Ensure every numbered scene preserved by the local planner maps to its slot."""
    if plan.clarification_required:
        return plan
    by_number = {item.number: item for item in plan.stickers}
    for assignment in plan.requested_assignments:
        if assignment.sticker_number is not None:
            item = by_number.get(assignment.sticker_number)
            if item is None or item.preserved_user_requirement.strip() != assignment.scene.strip():
                raise ValueError(
                    f"Sticker {assignment.sticker_number} did not preserve the requested scene: {assignment.scene}"
                )
        else:
            matches = [
                item for item in plan.stickers
                if item.preserved_user_requirement.strip() == assignment.scene.strip()
            ]
            if len(matches) != assignment.target_count:
                raise ValueError(
                    f"Requested scene '{assignment.scene}' must appear exactly {assignment.target_count} time(s); "
                    f"the plan mapped it {len(matches)} time(s)."
                )
    return plan


def parse_and_validate_plan(raw_json: str) -> StickerPlan:
    """Retained for validating serialized plans and for offline tests."""
    data = json.loads(raw_json)
    return validate_requested_assignments(StickerPlan.model_validate(data))


def validation_feedback(error: Exception) -> str:
    if isinstance(error, ValidationError):
        return "; ".join(item.get("msg", "invalid field") for item in error.errors())
    return str(error)


def _read_numbered_scenes(lines: Iterable[str]) -> dict[int, str]:
    scenes: dict[int, str] = {}
    for line in lines:
        match = NUMBERED_SCENE_RE.match(line)
        if not match:
            continue
        number = int(match.group(1))
        scene = match.group(2).strip().strip("-•* \t")
        if 1 <= number <= PACK_SIZE and len(scene) >= 3 and number not in scenes:
            scenes[number] = scene[:500]
    return scenes


def _subject_description(prompt: str, numbered_scenes: dict[int, str]) -> str:
    useful_lines = []
    for line in prompt.splitlines():
        if NUMBERED_SCENE_RE.match(line):
            continue
        stripped = line.strip()
        if not stripped or stripped.lower().rstrip(":") in {"scenes", "sticker scenes", "requested scenes"}:
            continue
        useful_lines.append(stripped)
    text = " ".join(useful_lines).strip()
    text = re.sub(r"\s+", " ", text)
    text = re.sub(
        r"^(?:please\s+)?(?:create|make|generate|draw|design)\s+(?:a\s+)?(?:set\s+of\s+)?(?:" + str(PACK_SIZE) + r"\s+)?(?:individual\s+)?stickers?\s+(?:of|about|featuring|for)\s+",
        "",
        text,
        flags=re.IGNORECASE,
    )
    text = re.sub(r"^(?:please\s+)?(?:i\s+)?(?:want|need)\s+", "", text, flags=re.IGNORECASE)
    text = re.sub(r"^(?:please\s+)?(?:create|make|generate|draw|design)\s+", "", text, flags=re.IGNORECASE)
    text = text.strip(" .,:;-\t")
    if not text:
        text = "the character described by the user"
    # The full subject description is repeated across images, so keep it concise.
    return text[:420]


def _choose_style(prompt: str) -> str:
    lowered = prompt.lower()
    for pattern, style in STYLE_RULES:
        if re.search(pattern, lowered):
            return style
    return "polished digital illustration with expressive shapes and clean sticker-ready outlines"


def _choose_palette(prompt: str) -> list[str]:
    lowered = prompt.lower()
    found = [word for word in COLOR_WORDS if re.search(rf"\b{re.escape(word)}\b", lowered)]
    if found:
        return found[:6]
    return ["cohesive colors inspired by the subject", "balanced light and dark accents"]


def _infer_expression(scene: str, fallback: str) -> str:
    lowered = scene.lower()
    cues = [
        (("laugh", "giggle"), "Joyful laughing expression"),
        (("surpris", "shock", "wow"), "Wide-eyed surprised expression"),
        (("sleep", "tired", "yawn"), "Sleepy, relaxed expression"),
        (("angry", "mad", "frustrat"), "Clearly annoyed expression"),
        (("sad", "cry", "upset"), "Sad, emotional expression"),
        (("love", "heart", "affection", "kiss"), "Warm affectionate expression"),
        (("think", "wonder", "idea"), "Thoughtful expression"),
        (("celebrat", "win", "victory", "success"), "Excited, proud expression"),
        (("smil", "happy", "wave", "hello"), "Cheerful smiling expression"),
    ]
    for words, expression in cues:
        if any(word in lowered for word in words):
            return expression
    return fallback



COUNTED_GROUP_RE = re.compile(r"(?<!\w)(\d{1,2})\s+([a-z][a-z -]{1,70}?)(?=\s*(?:,|;|\band\b|$))", re.IGNORECASE)
GROUP_VARIATIONS = ["waving hello", "laughing with eyes closed", "holding a tiny heart", "giving a thumbs-up", "doing a playful dance", "looking surprised", "sitting proudly", "sending a kiss", "celebrating with raised arms", "making a silly face", "holding a small prop", "peeking from behind a shape", "giving a high-five", "relaxing in a cheerful pose", "making a confident pose", "waving goodbye"]

def _counted_groups(prompt: str) -> list[tuple[int, str]]:
    return [(int(m.group(1)), m.group(2).strip(" .,:;-")) for m in COUNTED_GROUP_RE.finditer(prompt) if int(m.group(1)) > 0 and m.group(2).strip(" .,:;-")]

def _create_counted_group_plan(user_prompt: str, groups: list[tuple[int, str]]) -> StickerPlan:
    total = sum(count for count, _ in groups)
    if total != PACK_SIZE:
        return StickerPlan(clarification_required=True, clarification_message=f"Your requested quantities add up to {total}, but a pack contains {PACK_SIZE} stickers. Please adjust the quantities by {abs(PACK_SIZE-total)}.")
    style, palette = _choose_style(user_prompt), _choose_palette(user_prompt)
    plan_items, assignments = [], []
    number = 1
    for count, phrase in groups:
        assignments.append(RequestedAssignment(scene=phrase, target_count=count))
        for index in range(count):
            variation = GROUP_VARIATIONS[index % len(GROUP_VARIATIONS)]
            scene = f"{phrase}: {variation}"
            expression = _infer_expression(phrase, "Expression matching the user's requested mood")
            plan_items.append(_make_item(number, phrase, style, palette, scene, expression, variation, "Simple clean accent marks", phrase))
            number += 1
    plan = StickerPlan(character_description="; ".join(phrase for _, phrase in groups)[:420], overall_style=style,
        overall_theme="A coordinated custom sticker pack following the user's specified character groups and moods.", color_palette=palette,
        consistency_rules=["Preserve each requested character group and its mood exactly.", "Never transfer one group's mood or identity to another group.", "Each cell contains one complete, distinct sticker.", "Use a consistent illustration finish and sticker outline.", "Keep clear separation between all cells."],
        requested_assignments=assignments, stickers=plan_items)
    return validate_requested_assignments(plan)

def _make_item(number: int, subject: str, style: str, palette: list[str], scene: str,
               expression: str, action: str, background: str, requirement: str = "") -> StickerPlanItem:
    colors = ", ".join(palette)
    generation_prompt = (
        f"Illustrate {subject} in {style}. Scene: {scene}. Maintain the exact same subject identity, "
        f"recognizable features and proportions. Use a cohesive {colors} palette. "
        "Create one centered, fully visible character with a clear silhouette, expressive face, "
        "simple uncluttered setting and a clean white die-cut sticker border. No text, watermark, "
        "collage, grid, contact sheet or multiple panels."
    )
    return StickerPlanItem(
        number=number,
        scene=scene[:500],
        expression=expression[:100],
        action=action[:160],
        background=background[:160],
        generation_prompt=generation_prompt[:1800],
        preserved_user_requirement=requirement,
    )


def create_sticker_plan(user_prompt: str) -> StickerPlan:
    """Build a complete 9-sticker plan locally without a remote planner API."""
    groups = _counted_groups(user_prompt)
    if groups:
        return _create_counted_group_plan(user_prompt, groups)
    lines = [line.strip() for line in user_prompt.splitlines() if line.strip()]
    numbered_scenes = _read_numbered_scenes(lines)
    subject = _subject_description(user_prompt, numbered_scenes)
    style = _choose_style(user_prompt)
    palette = _choose_palette(user_prompt)

    # Preserve the user's stated scenes at their requested numbers. Fill only open slots.
    plan_items: list[StickerPlanItem] = []
    requested: list[RequestedAssignment] = []
    default_index = 0
    for number in range(1, PACK_SIZE + 1):
        if number in numbered_scenes:
            scene = numbered_scenes[number]
            requirement = scene
            expression = _infer_expression(scene, "Natural expression suited to the requested scene")
            action = scene
            background = "A simple setting that supports the requested scene"
            requested.append(RequestedAssignment(scene=scene, sticker_number=number, target_count=1))
        else:
            scene, expression, action, background = DEFAULT_SCENES[default_index]
            default_index += 1
            scene = f"{subject}: {scene.lower()}"
            requirement = ""
        plan_items.append(_make_item(
            number, subject, style, palette, scene, expression, action, background, requirement
        ))

    plan = StickerPlan(
        clarification_required=False,
        clarification_message="",
        character_description=subject,
        overall_style=style,
        overall_theme=f"A cohesive {PACK_SIZE}-sticker pack based on {subject}.",
        color_palette=palette,
        consistency_rules=[
            f"Keep the same main character or subject identity in all {PACK_SIZE} images.",
            "Preserve the defining facial features, body proportions and recognizable details.",
            f"Use the same {style} throughout the pack.",
            "Vary the pose, expression and situation without changing the character design.",
            "Create one standalone square image per request, never a contact sheet.",
            "Use a clean white die-cut sticker outline and a simple uncluttered composition.",
        ],
        requested_assignments=requested,
        stickers=plan_items,
    )
    return validate_requested_assignments(plan)


def create_single_sticker_plan(user_prompt: str) -> StickerPlan:
    """Build a one-sticker plan. The user's whole idea is the scene; nothing is invented."""
    subject = _subject_description(user_prompt, {})
    style = _choose_style(user_prompt)
    palette = _choose_palette(user_prompt)
    scene = re.sub(r"\s+", " ", user_prompt).strip()[:500]
    item = _make_item(
        1, subject, style, palette, scene,
        _infer_expression(scene, "Expression that suits the requested idea"),
        scene[:160], "A simple setting that supports the idea", scene,
    )
    plan = StickerPlan(
        character_description=subject,
        overall_style=style,
        overall_theme=f"A single sticker based on {subject}.",
        color_palette=palette,
        consistency_rules=["Create one standalone sticker, never a contact sheet.", "Use a clean white die-cut sticker outline and a simple uncluttered composition."],
        requested_assignments=[RequestedAssignment(scene=scene, sticker_number=1, target_count=1)],
        stickers=[item],
    )
    return validate_requested_assignments(plan)