"""Build one 4x4 contact-sheet prompt: the user's own words first, then StickerLab's fixed rules."""
import re

from models.sticker_models import StickerPlan

REALISTIC_RE = re.compile(r"\b(real|realistic|photo|photos|photograph|photographic|photorealistic|photo-?realistic|lifelike|hyper-?realistic)\b", re.IGNORECASE)
# If the user also names a non-photo style ("real anime elephant"), their style word wins.
OTHER_STYLE_RE = re.compile(r"\b(anime|cartoon|chibi|kawaii|comic|doodle|vector|watercolou?r|pixel|clay|3d|painting|illustration|sketch|manga)\b", re.IGNORECASE)

SHEET_RULES_TEMPLATE = """THE USER'S SUBJECT (highest priority): "{USER_PROMPT}"

Your task is to create ONE high-quality, square 4×4 sticker contact sheet containing EXACTLY 16 distinct, individually separable stickers based entirely on the user's subject.

### 1. CREATIVE INTERPRETATION
- Treat the user's input as the primary subject.
- Automatically interpret the subject and create the most appealing, creative and recognizable sticker pack.
- If the subject is a character or living object, maintain the same character identity throughout all 16 stickers.
- If the subject is an object, maintain its recognizable shape, defining features and design.
- If the subject is a concept, create 16 visually distinct interpretations of that concept.
- Never introduce unrelated subjects or random characters.
- Make creative decisions independently without asking the user for additional details.
- If the user's input lists specific scenes, moods, poses, numbered stickers, several characters or quantities, follow them exactly for the stickers they describe, and invent the remaining stickers yourself.

### 2. STICKER VARIATIONS
Create exactly 16 meaningfully different stickers.
- Give every sticker a different pose, expression, action, angle or situation.
- Choose variations that naturally suit the requested subject.
- Use expressive and visually interesting compositions.
- Avoid repetitive poses, duplicate expressions and nearly identical images.
- No two stickers may look the same. Keep the face and identity features identical in all 16 stickers, but give every sticker a different facial expression AND a different gesture or body pose. Never repeat the same expression with the same gesture.
- Ensure each sticker communicates a clear visual idea.
- Distribute visual variety evenly across all 16 cells.

### 3. CHARACTER AND DESIGN CONSISTENCY
- Maintain consistent proportions, colors, recognizable features and visual style.
- Keep the main subject immediately recognizable in every cell.
- Do not change the identity or fundamental design between stickers.
- Variations must come from expressions, poses, accessories and situations, not completely different character designs.

### 4. VISUAL QUALITY
- Follow the visual style the user asks for. If they ask for real, realistic or photographic results, render true photorealistic subjects (real anatomy, natural fur, skin and material textures, realistic lighting and depth) and never a cartoon, illustration, painting or 3D-render look. If the user names no style, choose the style that best suits the subject.
- Select a cohesive color palette appropriate to the subject.
- Maintain balanced highlights, shadows and color contrast.
- Make every sticker visually attractive, readable and suitable for a commercial-quality sticker pack.
- Avoid visual clutter, blurry edges and distorted anatomy or geometry.

### 5. STICKER CUTTING AND SEPARATION — CRITICAL
The entire image will be automatically divided into 16 equal square images. Therefore, strict cell separation is essential.

- Create a perfectly aligned 4-column × 4-row grid.
- All 16 cells must have exactly equal dimensions.
- Each cell must contain exactly ONE complete sticker.
- Place each sticker centrally within its own cell.
- Keep the entire sticker, including its white outline, safely inside its assigned cell.
- Maintain generous and consistent internal padding around every sticker.
- Draw every sticker SMALL: the sticker, including its white outline, must fill no more than about 65% of its cell's width and height, leaving at least 17% empty white space on every side.
- Never zoom in on or crop the subject. Show the whole subject (full head, full body, full tail and limbs) fully inside the cell. Close-up faces are not allowed.
- No part of a sticker may touch, overlap or cross a cell boundary.
- Maintain clear, empty white gutters between adjacent cells.
- Keep the sticker's visual center aligned with the center of its cell.
- Ensure that every sticker remains recognizable when cropped independently.
- Never place essential details, accessories or decorative elements outside the sticker's own cell.
- Do not allow shadows, effects or outlines to extend into neighboring cells.

### 6. STICKER OUTLINE AND BACKGROUND
- Give every sticker a clean, consistent white die-cut border.
- Make the white outline clearly distinguishable from the subject.
- Use a completely plain, pure white background in every cell.
- Keep backgrounds free of patterns, textures, scenery and decorative elements.
- Do not create connecting artwork between cells.

### 7. EXACT GRID STRUCTURE
- Row 1: Stickers 1–4.
- Row 2: Stickers 5–8.
- Row 3: Stickers 9–12.
- Row 4: Stickers 13–16.
- Maintain perfectly straight rows and columns.
- No additional cells, partial stickers or empty cells.
- No cell numbering, captions, labels, logos, watermarks or typography.

### 8. FINAL OUTPUT REQUIREMENTS
- ONE square image only.
- EXACTLY 16 complete stickers.
- EXACTLY 4 columns and 4 rows.
- Plain white background.
- Consistent visual style.
- Clear separation for automatic cropping.
- No additional artwork outside the 16 stickers.

PRIORITY ORDER:
1. Correct interpretation of the user's subject.
2. Exactly 16 distinct stickers (each with its own expression and gesture, same face features).
3. Strict 4×4 grid alignment.
4. Complete stickers with safe cropping margins.
5. Consistent and recognizable subject design.
6. High-quality, attractive images in the style the user asked for.

FINAL INSTRUCTION: Generate the finished contact sheet directly. Do not explain the design, provide a preview layout, or output multiple images."""


GRID_TEMPLATE_BLOCK = (
    "IMAGE 1 IS THE GRID TEMPLATE: a square white canvas divided by thin grey lines into a 4x4 grid of 16 equal cells. "
    "Use it as the exact layout. Keep the canvas square and keep the grid lines exactly where they are. "
    "Draw exactly ONE sticker inside each of the 16 cells, centered in its cell, fully inside the lines, never touching or crossing a line. "
    "Fill every one of the 16 cells; no cell may stay empty."
)


def build_contact_sheet_prompt(plan: StickerPlan, reference_mode: str = "none", user_prompt: str = "", use_grid_template: bool = False) -> str:
    # The user's own words go in untouched (scenes, moods, counts). The plan is only a fallback.
    subject = user_prompt.strip() or plan.character_description
    prompt = SHEET_RULES_TEMPLATE.replace("{USER_PROMPT}", subject)
    if use_grid_template:
        prompt = prompt.replace("\n\nYour task", "\n\n" + GRID_TEMPLATE_BLOCK + "\n\nYour task", 1)
    if REALISTIC_RE.search(subject) and not OTHER_STYLE_RE.search(subject):
        # Stickers push image models toward cartoons; say it again, up front, when the user wants real.
        prompt = prompt.replace(
            "\n\nYour task",
            "\n\nSTYLE REQUIREMENT: PHOTOREALISTIC. Every sticker must look like a real photograph of the subject, "
            "with real anatomy, natural fur or skin texture and realistic lighting. NOT a cartoon, NOT an illustration, "
            "NOT a drawing, NOT 3D-rendered, NOT anime.\n\nYour task",
            1,
        )
    # With a grid template, image 1 is the grid and the user's photo is image 2 (otherwise the photo is image 0).
    photo = "2" if use_grid_template else "0"
    if reference_mode == "same_character":
        prompt = (f"REFERENCE IMAGE {photo} IS THE CHARACTER IDENTITY SOURCE. Recreate the same recognizable person, pet, or character from image {photo} across the sticker pack, preserving defining facial features, markings, fur/hair, colors and distinctive accessories while changing poses and expressions. " + prompt)
    elif reference_mode == "style_reference":
        prompt = (f"REFERENCE IMAGE {photo} IS A STYLE REFERENCE ONLY. Borrow its visual treatment, palette, texture and design language; do not assume the depicted person or object must be the sticker subject unless the user's text prompt asks for it. " + prompt)
    # No length cap here: fal accepts long prompts, and the Cloudflare backup trims to its own limit.
    return prompt


def build_generation_prompt(plan: StickerPlan, sticker) -> str:
    """Legacy per-sticker prompt helper retained for planner tests and compatibility."""
    palette = ", ".join(plan.color_palette) if plan.color_palette else "a cohesive coordinated palette"
    return (
        f"CHARACTER: {plan.character_description}. STYLE: {plan.overall_style}. "
        f"THEME: {plan.overall_theme}. PALETTE: {palette}. "
        f"STICKER {sticker.number}: {sticker.scene}. {sticker.expression}. "
        f"{sticker.action}. {sticker.generation_prompt}"
    )


def build_single_sticker_prompt(plan: StickerPlan, reference_mode: str = "none", user_prompt: str = "") -> str:
    """Prompt for one standalone sticker (no grid, no contact sheet)."""
    idea = user_prompt.strip() or plan.character_description
    prompt = (
        f"Create ONE single, standalone sticker: {idea}\n\n"
        "Rules: exactly one subject, centered and fully visible, with a clean white die-cut sticker border and a plain "
        "white or very simple background. Bold clean outlines, vivid colors, high quality, in the style the user asked for. "
        "Do not make a grid, collage, sheet or several variations. Only include text if the idea asks for it, and spell it exactly."
    )
    if REALISTIC_RE.search(idea) and not OTHER_STYLE_RE.search(idea):
        prompt = "STYLE REQUIREMENT: PHOTOREALISTIC, like a real photograph, not a cartoon or illustration. " + prompt
    if reference_mode == "same_character":
        prompt = "REFERENCE IMAGE 0 IS THE CHARACTER IDENTITY SOURCE. Keep the same recognizable person, pet or character, including defining features, markings, colors and accessories. " + prompt
    elif reference_mode == "style_reference":
        prompt = "REFERENCE IMAGE 0 IS A STYLE REFERENCE ONLY. Borrow its visual treatment, palette and texture; do not copy its subject unless the idea asks for it. " + prompt
    return prompt