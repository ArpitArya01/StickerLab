"""Shared parts of the AI tools: calling fal.ai and options with no fields."""
from pydantic import BaseModel, ConfigDict

from config import Settings
from services import fal_service
from services.tool_images import ToolResult, output_from_image_bytes


class NoOptions(BaseModel):
    model_config = ConfigDict(extra="forbid")


async def run_fal(model: str, payload: dict, settings: Settings) -> list[ToolResult]:
    pictures = await fal_service.call_fal_model(model, payload, settings)
    return [output_from_image_bytes(data) for data in pictures]
