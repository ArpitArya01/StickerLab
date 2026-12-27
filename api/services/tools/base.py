"""The shape every photo tool has: its limits, its options and the function that does the work."""
from collections.abc import Awaitable, Callable
from dataclasses import dataclass

from PIL import Image
from pydantic import BaseModel

from config import Settings
from services.tool_images import ToolResult


@dataclass
class ToolRequest:
    images: list[Image.Image]
    options: BaseModel
    settings: Settings
    mask: Image.Image | None = None


@dataclass(frozen=True)
class ToolSpec:
    id: str
    min_images: int
    max_images: int
    input_max_side: int
    needs_fal: bool
    options_model: type[BaseModel]
    handler: Callable[[ToolRequest], Awaitable[list[ToolResult]]]
    needs_mask: bool = False
    processing_message: str = "Working on your photo…"
    # Extra checks before the job starts. Raise ToolInputError to reject the request.
    validate: Callable[[ToolRequest], None] | None = None
