"""Photo tool jobs. Like sticker jobs, they live in memory and a restart clears them."""
from datetime import datetime, timezone
from typing import Literal

from pydantic import BaseModel, Field

ToolJobState = Literal["queued", "processing", "completed", "failed"]


class ToolOutput(BaseModel):
    url: str
    mime: str
    width: int
    height: int


class ToolJob(BaseModel):
    job_id: str
    tool: str
    status: ToolJobState = "queued"
    message: str = "Waiting for a free spot…"
    outputs: list[ToolOutput] = Field(default_factory=list)
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class ToolStartResponse(BaseModel):
    job_id: str
    status: ToolJobState
    message: str


class ToolJobResponse(BaseModel):
    job_id: str
    tool: str
    status: ToolJobState
    message: str
    outputs: list[ToolOutput]
