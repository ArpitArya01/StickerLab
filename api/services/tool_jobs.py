"""Runs photo tool jobs in the background and cleans up old ones.

run_tool_job() is the one place every tool run goes through, so usage limits can be
added here later.
"""
import asyncio
import logging
import shutil
import uuid
import weakref
from datetime import datetime, timedelta, timezone

from config import Settings
from models.tool_models import ToolJob, ToolOutput
from services.tools.base import ToolRequest, ToolSpec
from utils.error_handler import IntegrationError
from utils.file_utils import ensure_tool_job_dir, is_uuid, tool_outputs_root

logger = logging.getLogger("stickerlab.tools")

TOOL_JOBS: dict[str, ToolJob] = {}
GENERIC_ERROR = "Something went wrong. Please try again."

# One limit per event loop: an asyncio.Semaphore belongs to the loop it was first used on.
_limits: "weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, asyncio.Semaphore]" = weakref.WeakKeyDictionary()


def _limit(settings: Settings) -> asyncio.Semaphore:
    loop = asyncio.get_running_loop()
    semaphore = _limits.get(loop)
    if semaphore is None:
        semaphore = asyncio.Semaphore(max(1, settings.max_concurrent_image_requests))
        _limits[loop] = semaphore
    return semaphore


def create_tool_job(tool_id: str) -> ToolJob:
    job = ToolJob(job_id=str(uuid.uuid4()), tool=tool_id)
    TOOL_JOBS[job.job_id] = job
    return job


def ready_message(count: int) -> str:
    return "Your picture is ready." if count == 1 else f"Your {count} pictures are ready."


async def run_tool_job(job_id: str, spec: ToolSpec, request: ToolRequest, settings: Settings) -> None:
    job = TOOL_JOBS.get(job_id)
    if job is None:
        return
    try:
        async with _limit(settings):
            job.status = "processing"
            job.message = spec.processing_message
            results = await spec.handler(request)
            if not results:
                raise RuntimeError("The tool returned no result.")
            folder = ensure_tool_job_dir(settings.outputs_dir, job_id)
            outputs = []
            for number, result in enumerate(results, start=1):
                name = f"result_{number}.{result.ext}"
                (folder / name).write_bytes(result.data)
                outputs.append(ToolOutput(url=f"/outputs/tools/{job_id}/{name}", mime=result.mime, width=result.width, height=result.height))
        job.outputs = outputs
        job.status = "completed"
        job.message = ready_message(len(outputs))
    except IntegrationError as exc:
        logger.warning("Tool %s job %s failed: %s", spec.id, job_id, exc)
        job.status = "failed"
        job.message = exc.user_message
    except Exception:
        logger.exception("Tool %s job %s failed", spec.id, job_id)
        job.status = "failed"
        job.message = GENERIC_ERROR


def cleanup_old_tool_jobs(settings: Settings, now: datetime | None = None) -> None:
    """Forgets jobs and deletes result folders older than tool_output_ttl_hours.

    Folders are checked on disk too, so results left from before a restart are removed.
    """
    now = now or datetime.now(timezone.utc)
    max_age = timedelta(hours=settings.tool_output_ttl_hours)
    for job_id, job in list(TOOL_JOBS.items()):
        if now - job.created_at > max_age:
            TOOL_JOBS.pop(job_id, None)
    root = tool_outputs_root(settings.outputs_dir)
    if not root.is_dir():
        return
    cutoff = now.timestamp() - max_age.total_seconds()
    for folder in root.iterdir():
        try:
            if folder.is_dir() and is_uuid(folder.name) and folder.stat().st_mtime < cutoff:
                shutil.rmtree(folder, ignore_errors=True)
        except OSError:
            logger.warning("Could not clean up tool folder %s", folder.name)


__all__ = ["TOOL_JOBS", "cleanup_old_tool_jobs", "create_tool_job", "run_tool_job"]
