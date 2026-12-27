"""Every photo tool, by the id used in /api/tools/{tool_id}."""
from services.tools import cartoon, collage, colorize, enhance, logo, remove_object, restore, upscale, vectorize
from services.tools.base import ToolRequest, ToolSpec

TOOLS: dict[str, ToolSpec] = {
    spec.id: spec
    for spec in (
        enhance.SPEC,
        upscale.SPEC,
        restore.SPEC,
        colorize.SPEC,
        remove_object.SPEC,
        cartoon.SPEC,
        logo.SPEC,
        collage.SPEC,
        vectorize.SPEC,
    )
}


def get_tool(tool_id: str) -> ToolSpec | None:
    return TOOLS.get(tool_id)


__all__ = ["TOOLS", "ToolRequest", "ToolSpec", "get_tool"]
