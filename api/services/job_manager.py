"""Single-request sticker pack generation runner."""
import logging
from pathlib import Path
from typing import Dict

from config import Settings
from services.pack_layout import PACK_SIZE
from models.job_models import StickerJob, StickerFailure
from services.sticker_planner import create_sticker_plan, create_single_sticker_plan
from services.image_service import split_contact_sheet, empty_cells, save_sticker_png
from services.image_provider import generate_pack_image, FAL_LABEL
from services.fal_service import fal_is_configured
from services.grid_template import make_grid_template
from services.prompt_builder import build_contact_sheet_prompt, build_single_sticker_prompt
from utils.file_utils import ensure_job_dir, sticker_filename
from utils.error_handler import IntegrationError

logger = logging.getLogger("stickerlab.jobs")
JOBS: Dict[str, StickerJob] = {}


async def _generate_contact_sheet(job: StickerJob, settings: Settings) -> None:
    """Make exactly one provider request, then split its 3x3 sheet locally."""
    if job.plan is None:
        raise RuntimeError("A validated plan is required before image generation.")

    job_dir = ensure_job_dir(settings.outputs_dir, job.job_id)
    job.current_step = "Sending one 3x3 sticker sheet request to the image provider"
    job.message = f"The image provider is generating one image containing all {PACK_SIZE} stickers."
    try:
        # One image generation call for the complete pack (plus one retry if some cells come back empty).
        reference_bytes = Path(job.reference_path).read_bytes() if job.reference_path and Path(job.reference_path).is_file() else None
        grid_mode = settings.use_grid_template and fal_is_configured(settings)
        grid_bytes = make_grid_template() if grid_mode else None
        prompt = build_contact_sheet_prompt(job.plan, job.reference_mode, job.prompt, use_grid_template=grid_mode)
        # If fal fails and Cloudflare takes over, it must not be told about a grid image it never receives.
        fallback_prompt = build_contact_sheet_prompt(job.plan, job.reference_mode, job.prompt) if grid_mode else None
        attempts = max(1, settings.grid_max_attempts) if grid_mode else 1
        saved, blank = {}, []
        for attempt in range(1, attempts + 1):
            image_bytes, provider, notice = await generate_pack_image(
                prompt, 0, settings, reference_bytes, job.reference_mode, grid_bytes, fallback_prompt
            )
            job.provider_used = provider
            job.provider_notice = notice
            job.current_step = f"Splitting the image into {PACK_SIZE} stickers"
            inset = settings.grid_cell_inset if grid_mode and provider == FAL_LABEL else 0
            saved = split_contact_sheet(image_bytes, job_dir, inset=inset)
            blank = empty_cells(saved) if inset else []
            if not blank or attempt == attempts:
                break
            logger.info("Job %s: cells %s came back empty; retrying (attempt %s of %s)", job.job_id, blank, attempt + 1, attempts)
            job.current_step = "Some stickers were missing, trying once more"
        if blank:
            job.provider_notice = (job.provider_notice + " " if job.provider_notice else "") + f"Stickers {', '.join(map(str, blank))} came out blank. Use Regenerate on them."
        job.image_paths = {number: str(path.resolve()) for number, path in saved.items()}
        job.completed = len(job.image_paths)
        job.failed = 0
        job.failures = []
        job.status = "completed"
        job.message = f"One generated image was split into all {PACK_SIZE} stickers. Your pack is ready."
        job.current_step = "Sticker pack completed"
        logger.info("Job %s: one %s image split into %s stickers", job.job_id, provider, job.completed)
    except Exception as exc:
        user_message = (
            exc.user_message if isinstance(exc, IntegrationError)
            else "The 3x3 image could not be split. Please retry the sticker pack."
        )
        job.image_paths = {}
        job.completed = 0
        job.failed = job.total
        job.failures = [
            StickerFailure(number=item.number, scene=item.scene, message=user_message)
            for item in job.plan.stickers
        ]
        job.status = "failed"
        job.message = f"The single image request failed, so the {job.total}-sticker pack could not be created. " + user_message
        job.current_step = "Sticker pack generation failed"
        logger.warning("Job %s contact-sheet generation failed (%s): %s", job.job_id, type(exc).__name__, str(exc))
    finally:
        if job.reference_path:
            try:
                Path(job.reference_path).unlink(missing_ok=True)
            except OSError:
                logger.warning("Could not remove temporary reference image for job %s", job.job_id)
            job.reference_path = None


def _cleanup_reference(job: StickerJob) -> None:
    if job.reference_path:
        try:
            Path(job.reference_path).unlink(missing_ok=True)
        except OSError:
            logger.warning("Could not remove temporary reference image for job %s", job.job_id)
        job.reference_path = None


async def _generate_single_sticker(job: StickerJob, settings: Settings) -> None:
    """Make one provider request for one standalone sticker and save it as sticker 1."""
    if job.plan is None:
        raise RuntimeError("A validated plan is required before image generation.")
    job_dir = ensure_job_dir(settings.outputs_dir, job.job_id)
    job.current_step = "Generating your sticker"
    job.message = "The image provider is generating your sticker."
    try:
        reference_bytes = Path(job.reference_path).read_bytes() if job.reference_path and Path(job.reference_path).is_file() else None
        prompt = build_single_sticker_prompt(job.plan, job.reference_mode, job.prompt)
        image_bytes, provider, notice = await generate_pack_image(prompt, 0, settings, reference_bytes, job.reference_mode)
        job.provider_used = provider
        job.provider_notice = notice
        destination = save_sticker_png(image_bytes, job_dir / sticker_filename(1))
        job.image_paths = {1: str(destination.resolve())}
        job.completed = 1
        job.failed = 0
        job.failures = []
        job.status = "completed"
        job.message = "Your sticker is ready."
        job.current_step = "Sticker completed"
        logger.info("Job %s: single sticker generated with %s", job.job_id, provider)
    except Exception as exc:
        user_message = exc.user_message if isinstance(exc, IntegrationError) else "The sticker image could not be saved. Please try again."
        job.image_paths = {}
        job.completed = 0
        job.failed = 1
        job.failures = [StickerFailure(number=1, scene=job.plan.stickers[0].scene, message=user_message)]
        job.status = "failed"
        job.message = "The sticker could not be created. " + user_message
        job.current_step = "Sticker generation failed"
        logger.warning("Job %s single-sticker generation failed (%s): %s", job.job_id, type(exc).__name__, str(exc))
    finally:
        _cleanup_reference(job)


async def run_generation_job(job_id: str, settings: Settings) -> None:
    """Plan a new job and generate one contact sheet for its pack of stickers."""
    job = JOBS.get(job_id)
    if job is None:
        return
    try:
        job.status = "planning"
        job.current_step = f"Preparing your idea and planning {PACK_SIZE} stickers"
        job.message = f"StickerLab is preparing the {PACK_SIZE} sticker designs."
        single = job.mode == "single"
        plan = create_single_sticker_plan(job.prompt) if single else create_sticker_plan(job.prompt)
        job.plan = plan
        if plan.clarification_required:
            job.status = "clarification_required"
            job.current_step = "Waiting for clarification"
            job.message = plan.clarification_message
            return
        job.status = "processing"
        if single:
            await _generate_single_sticker(job, settings)
            return
        job.current_step = "Generating one 3x3 image sheet"
        await _generate_contact_sheet(job, settings)
    except IntegrationError as exc:
        job.status = "failed"
        job.current_step = "Sticker pack preparation failed"
        job.message = exc.user_message
        logger.error("Job %s integration error: %s", job_id, type(exc).__name__)
    except Exception as exc:
        job.status = "failed"
        job.current_step = "Generation failed"
        job.message = "Something went wrong while creating this sticker pack. Please try again."
        logger.exception("Unexpected error in job %s: %s", job_id, type(exc).__name__)
    finally:
        if job.reference_path:
            try:
                Path(job.reference_path).unlink(missing_ok=True)
            except OSError:
                logger.warning("Could not remove temporary reference image for job %s", job.job_id)
            job.reference_path = None


async def retry_failed_generation_job(job_id: str, settings: Settings) -> None:
    """Retry the entire sheet because all stickers come from one provider image."""
    job = JOBS.get(job_id)
    if job is None or job.plan is None:
        return
    job.status = "processing"
    job.failed = 0
    job.failures = []
    job.completed = 0
    job.image_paths = {}
    if job.mode == "single":
        job.current_step = "Generating your sticker again"
        job.message = "Retrying your sticker."
        await _generate_single_sticker(job, settings)
        return
    job.current_step = "Regenerating the complete 3x3 sheet"
    job.message = f"Retrying one image request for the complete {PACK_SIZE}-sticker pack."
    await _generate_contact_sheet(job, settings)
