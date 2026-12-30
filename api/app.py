"""StickerLab FastAPI application entry point."""
from pathlib import Path
import asyncio
import json
import logging
import os
import re
import uuid
from fastapi import BackgroundTasks, FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import ValidationError
from starlette.datastructures import UploadFile as StarletteUploadFile
from config import get_settings
from models.job_models import StickerJob
from models.sticker_models import GenerateRequest, GenerateResponse, JobStatusResponse, StickerPreview, FailedSticker
from models.tool_models import ToolJobResponse, ToolStartResponse
from services.job_manager import JOBS, run_generation_job, retry_failed_generation_job
from services.fal_service import fal_is_configured
from services.tool_images import ToolInputError, load_tool_image
from services.tool_jobs import TOOL_JOBS, cleanup_old_tool_jobs, create_tool_job, run_tool_job
from services.tools import ToolRequest, get_tool
from services.tools.remove_object import prepare_mask
from services.zip_service import create_sticker_zip
from services.wastickers_service import create_wastickers_pack, PACK_FILENAME
from services.reference_service import normalize_reference_photo
from services.image_provider import generate_image_bytes, generate_pack_image, missing_provider_settings, cloudflare_is_configured
from services.image_service import save_sticker_png
from services import rate_limit
from services.prompt_builder import build_generation_prompt, build_single_sticker_prompt
from utils.error_handler import IntegrationError
from services.pack_layout import PACK_SIZE
from utils.file_utils import ensure_job_dir, sticker_filename

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)
logger = logging.getLogger("stickerlab.app")

BASE_DIR = Path(__file__).resolve().parent

# Job states after which the status no longer changes on its own.
FINAL_STATES = {"completed", "partially_completed", "failed", "clarification_required"}
# Server-Sent Events: how often the in-memory job is checked, how often a keep-alive
# comment is sent when nothing changes (proxies drop idle connections, the Next.js dev
# proxy after 30 s), and the longest a single stream stays open before the client reconnects.
SSE_CHECK_SECONDS = 0.5
SSE_HEARTBEAT_SECONDS = 10.0
SSE_MAX_SECONDS = 15 * 60

app = FastAPI(
    title="StickerLab API",
    description="Generate one AI contact sheet and split it into 9 individually downloadable stickers.",
    version="1.0.0",
)


def _get_job_or_404(job_id: str):
    job = JOBS.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Sticker generation job was not found.")
    return job


def _reject_large_body(request: Request, max_bytes: int, message: str) -> None:
    """Answer 413 when the declared body size is over max_bytes, before any of it is read."""
    try:
        declared = int(request.headers.get("content-length", "0"))
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid Content-Length header.") from None
    if declared > max_bytes:
        raise HTTPException(status_code=413, detail=message)


def _preview_list(job) -> list[StickerPreview]:
    plan_items = {item.number: item for item in job.plan.stickers} if job.plan and not job.plan.clarification_required else {}
    previews = []
    for number, path in sorted(job.image_paths.items()):
        file_path = Path(path)
        if not file_path.is_file() or file_path.stat().st_size == 0:
            continue
        item = plan_items.get(number)
        previews.append(StickerPreview(
            number=number,
            scene=(item.preserved_user_requirement or job.plan.character_description) if item else "Generated sticker",
            image_url=f"/outputs/{job.job_id}/{file_path.name}",
            download_url=f"/api/download/{job.job_id}/{number}",
        ))
    return previews


def _status_response(job) -> JobStatusResponse:
    return JobStatusResponse(
        job_id=job.job_id,
        status=job.status,
        total=job.total,
        completed=job.completed,
        failed=job.failed,
        progress=job.progress,
        current_step=job.current_step,
        message=job.message,
        plan_ready=job.plan is not None,
        previews=_preview_list(job),
        failed_stickers=[FailedSticker(number=f.number, scene=f.scene, message=f.message) for f in job.failures],
        provider_used=job.provider_used,
        provider_notice=job.provider_notice,
    )


@app.get("/api/health")
async def health():
    settings = get_settings()
    return {
        "status": "ok",
        "app": settings.app_name,
        "planner": "built-in",
        "cloudflare_configured": cloudflare_is_configured(settings),
        "fal_configured": bool(settings.fal_key.strip()),
        "image_model": settings.fal_image_model if settings.fal_key.strip() else "@cf/black-forest-labs/flux-1-schnell",
        "primary_image_model": settings.fal_image_model if settings.fal_key.strip() else settings.flux2_model,
        "fallback_image_model": "@cf/black-forest-labs/flux-1-schnell" if cloudflare_is_configured(settings) else None,
    }


@app.post("/api/generate", response_model=GenerateResponse, status_code=202)
async def generate(request: Request, background_tasks: BackgroundTasks):
    """Accept JSON or multipart form data with an optional reference photo and user API key."""
    settings = get_settings()
    reference_upload, reference_mode, mode = None, "none", "pack"
    max_reference_bytes = settings.max_reference_upload_mb * 1024 * 1024
    if "multipart/form-data" in request.headers.get("content-type", ""):
        # Turn away an oversized upload before reading it. The extra 64 KB leaves room
        # for the prompt and the form's own boundaries.
        _reject_large_body(request, max_reference_bytes + 64 * 1024, f"The reference photo must be smaller than {settings.max_reference_upload_mb} MB.")
        form = await request.form(max_files=1, max_fields=10)
        prompt = str(form.get("prompt", "")).strip()
        reference_mode = str(form.get("reference_mode", "none"))
        mode = str(form.get("mode", "pack"))
        candidate = form.get("reference_photo")
        if candidate is not None and hasattr(candidate, "read"):
            reference_upload = candidate
    else:
        try: payload = await request.json()
        except Exception: payload = {}
        prompt = str(payload.get("prompt", "")).strip()
        mode = str(payload.get("mode", "pack"))
    if mode not in {"pack", "single"}: raise HTTPException(status_code=422, detail="Mode must be pack or single.")
    if len(prompt) < 3: raise HTTPException(status_code=422, detail="Please enter a sticker idea at least 3 characters long.")
    if len(prompt) > settings.max_prompt_length: raise HTTPException(status_code=422, detail=f"Prompt must be {settings.max_prompt_length} characters or fewer.")
    missing = missing_provider_settings(settings)
    if missing:
        raise HTTPException(status_code=503, detail="Missing server configuration: " + " and ".join(missing) + ". Set FAL_KEY in the server environment, such as Render Environment Variables or .env.")
    if reference_mode not in {"none", "same_character", "style_reference"}: raise HTTPException(status_code=422, detail="Choose Same Character or Style Reference for the photo mode.")
    if reference_upload and reference_mode == "none": reference_mode = "same_character"
    if not reference_upload: reference_mode = "none"
    rate_limit.enforce(request, "generation", settings.generation_limit_per_hour, daily_budget=settings.paid_requests_per_day)
    job_id = str(uuid.uuid4())
    job_dir = ensure_job_dir(settings.outputs_dir, job_id)
    reference_path = None
    if reference_upload:
        # Read at most one byte past the limit, so a huge file never fills memory;
        # normalize_reference_photo then rejects anything over the limit.
        data = await reference_upload.read(max_reference_bytes + 1)
        try:
            reference_path = str(normalize_reference_photo(data, reference_upload.content_type or "", job_dir / "reference_temp.jpg", settings.max_reference_upload_mb, settings.reference_max_side).resolve())
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        finally:
            await reference_upload.close()
    single = mode == "single"
    job = StickerJob(job_id=job_id, prompt=prompt, status="queued", mode=mode, total=1 if single else PACK_SIZE, reference_mode=reference_mode, reference_path=reference_path)
    JOBS[job_id] = job
    background_tasks.add_task(run_generation_job, job_id, settings)
    return GenerateResponse(job_id=job_id, status="queued", message="Your sticker is being prepared." if single else "Your sticker pack is being prepared.")


@app.post("/api/retry/{job_id}", response_model=GenerateResponse, status_code=202)
async def retry_failed(job_id: str, request: Request, background_tasks: BackgroundTasks):
    """Retry only failed images from a previously planned pack."""
    job = _get_job_or_404(job_id)
    if job.status in {"queued", "planning", "processing"}:
        raise HTTPException(status_code=409, detail="This sticker pack is still generating.")
    if job.plan is None:
        raise HTTPException(status_code=409, detail="There is no validated sticker plan to retry.")
    if not job.failures:
        raise HTTPException(status_code=409, detail="There are no failed stickers to retry.")

    settings = get_settings()
    missing = missing_provider_settings(settings)
    if missing:
        raise HTTPException(
            status_code=503,
            detail="Missing server configuration: " + " and ".join(missing) + ". Set FAL_KEY in the server environment.",
        )
    rate_limit.enforce(request, "generation", settings.generation_limit_per_hour, daily_budget=settings.paid_requests_per_day)
    job.status = "processing"
    job.current_step = "Retrying failed stickers"
    job.message = f"Retrying {len(job.failures)} failed sticker(s). Previously completed stickers are kept."
    background_tasks.add_task(retry_failed_generation_job, job_id, settings)
    return GenerateResponse(
        job_id=job_id,
        status="processing",
        message=f"Retry started for {len(job.failures)} failed sticker(s).",
    )


@app.get("/api/status/{job_id}", response_model=JobStatusResponse)
async def status(job_id: str):
    return _status_response(_get_job_or_404(job_id))


@app.get("/api/events/{job_id}")
async def job_events(job_id: str, request: Request):
    """Stream the job status as Server-Sent Events until the job reaches a final state.

    Each change is sent as `event: status` with the same JSON as /api/status. The first
    event is sent at once, so a client that reconnects always gets the current state.
    Clients should fall back to polling /api/status if the stream is unavailable.
    """
    _get_job_or_404(job_id)

    async def stream():
        loop = asyncio.get_running_loop()
        started = last_write = loop.time()
        last_payload = None
        event_id = 0
        while True:
            job = JOBS.get(job_id)
            if job is None:
                return
            payload = _status_response(job).model_dump_json()
            now = loop.time()
            if payload != last_payload:
                last_payload = payload
                last_write = now
                event_id += 1
                yield f"id: {event_id}\nevent: status\ndata: {payload}\n\n"
                if job.status in FINAL_STATES:
                    return
            elif now - last_write >= SSE_HEARTBEAT_SECONDS:
                last_write = now
                yield ": keep-alive\n\n"
            if now - started >= SSE_MAX_SECONDS or await request.is_disconnected():
                return
            await asyncio.sleep(SSE_CHECK_SECONDS)

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        # no-transform stops compression middleware (Next.js included) from buffering the stream.
        headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"},
    )


@app.get("/api/results/{job_id}")
async def results(job_id: str):
    job = _get_job_or_404(job_id)
    return {
        "job_id": job.job_id,
        "status": job.status,
        "total": job.total,
        "completed": job.completed,
        "failed": job.failed,
        "progress": job.progress,
        "stickers": [preview.model_dump() for preview in _preview_list(job)],
        "failed_stickers": [failure.model_dump() for failure in job.failures],
        "message": job.message,
    }


@app.get("/api/plan/{job_id}")
async def plan(job_id: str):
    job = _get_job_or_404(job_id)
    if job.plan is None:
        raise HTTPException(status_code=409, detail="The sticker plan is not ready yet.")
    return job.plan.model_dump()


@app.get("/api/download/{job_id}/{sticker_number}")
async def download_sticker(job_id: str, sticker_number: int):
    job = _get_job_or_404(job_id)
    if sticker_number < 1 or sticker_number > job.total:
        raise HTTPException(status_code=404, detail=f"Sticker number must be from 1 to {job.total}.")
    path = job.image_paths.get(sticker_number)
    if not path or not Path(path).is_file():
        raise HTTPException(status_code=404, detail="This sticker is not available. It may have failed to generate.")
    return FileResponse(path, media_type="image/png", filename=Path(path).name)


@app.post("/api/regenerate/{job_id}/{sticker_number}")
async def regenerate_one_sticker(job_id: str, sticker_number: int, request: Request):
    """Regenerate one selected sticker using text-only FLUX.1 Schnell."""
    job = _get_job_or_404(job_id)
    if sticker_number < 1 or sticker_number > job.total: raise HTTPException(status_code=404, detail=f"Sticker number must be from 1 to {job.total}.")
    if job.mode == "single" and sticker_number != 1: raise HTTPException(status_code=404, detail="A single sticker only has sticker 1.")
    if not job.plan or sticker_number not in job.image_paths: raise HTTPException(status_code=409, detail="This sticker is not ready to regenerate.")
    item = next((entry for entry in job.plan.stickers if entry.number == sticker_number), None)
    if item is None: raise HTTPException(status_code=404, detail="Sticker plan entry was not found.")
    settings = get_settings()
    rate_limit.enforce(request, "generation", settings.generation_limit_per_hour, daily_budget=settings.paid_requests_per_day)
    try:
        single = job.mode == "single"
        prompt = build_single_sticker_prompt(job.plan, "none", job.prompt) if single else build_generation_prompt(job.plan, item)
        if job.reference_mode in {"same_character", "style_reference"}:
            # The original upload is deleted after the pack is generated. Reuse another
            # generated sticker as the temporary reference so the regenerated tile stays coherent.
            reference_number = 1 if single else (2 if sticker_number == 1 else 1)
            reference_path = job.image_paths.get(reference_number)
            reference_bytes = Path(reference_path).read_bytes() if reference_path and Path(reference_path).is_file() else None
            if reference_bytes:
                prompt = "Use reference image 0 to preserve the existing sticker character and visual style. Create one standalone sticker only. " + prompt
                image_bytes, provider, _notice = await generate_pack_image(prompt, sticker_number, settings, reference_bytes, "same_character")
            else:
                image_bytes = await generate_image_bytes(prompt, sticker_number, settings)
                provider = "the image provider"
        else:
            image_bytes = await generate_image_bytes(prompt, sticker_number, settings)
            provider = "the image provider"
        save_sticker_png(image_bytes, job.image_paths[sticker_number])
        return {"success": True, "number": sticker_number, "image_url": f"/outputs/{job_id}/{Path(job.image_paths[sticker_number]).name}?v={uuid.uuid4().hex}", "message": f"Sticker regenerated with {provider}."}
    except Exception as exc:
        message = exc.user_message if isinstance(exc, IntegrationError) else "Could not regenerate this sticker. Please try again."
        raise HTTPException(status_code=502, detail=message) from exc


STICKER_FILE_PATTERN = re.compile(r"StickerLab_Sticker_\d{2}\.png")
MAX_EDITED_STICKER_BYTES = 20 * 1024 * 1024


@app.put("/api/stickers/{job_id}/{filename}")
async def replace_sticker(job_id: str, filename: str, request: Request):
    """Replace a generated sticker PNG with the version saved from the Editing Studio.

    The body is the raw PNG. Only an existing sticker file can be replaced, so this
    works after a server restart too, when the job is no longer in memory.
    """
    if not STICKER_FILE_PATTERN.fullmatch(filename) or not re.fullmatch(r"[0-9a-fA-F-]{32,36}", job_id):
        raise HTTPException(status_code=404, detail="Only a generated sticker can be replaced.")
    root = Path(get_settings().outputs_dir)
    if not root.is_absolute():
        root = BASE_DIR / root
    target = root.resolve() / job_id / filename
    if not target.is_file():
        raise HTTPException(status_code=404, detail="This sticker was not found. It may have been deleted.")
    rate_limit.enforce(request, "sticker-saves", get_settings().sticker_save_limit_per_hour)

    data = bytearray()
    async for chunk in request.stream():
        data.extend(chunk)
        if len(data) > MAX_EDITED_STICKER_BYTES:
            raise HTTPException(status_code=413, detail="The edited sticker is larger than 20 MB.")
    if not data:
        raise HTTPException(status_code=422, detail="No image was sent.")

    # Write a temporary file first, so a failed save never leaves a half-written sticker.
    temp = target.with_name(f".{target.stem}.{uuid.uuid4().hex}.tmp")
    try:
        save_sticker_png(bytes(data), temp)
        os.replace(temp, target)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="That file is not a valid image.") from exc
    except OSError as exc:
        logger.exception("Could not replace sticker %s/%s", job_id, filename)
        raise HTTPException(status_code=500, detail="The sticker could not be saved. Please try again.") from exc
    finally:
        temp.unlink(missing_ok=True)
    return {"success": True, "image_url": f"/outputs/{job_id}/{filename}?v={uuid.uuid4().hex}"}


@app.get("/api/download-zip/{job_id}")
async def download_zip(job_id: str):
    job = _get_job_or_404(job_id)
    if not job.image_paths:
        raise HTTPException(status_code=409, detail="No completed stickers are available to download.")
    settings = get_settings()
    try:
        job_dir = ensure_job_dir(settings.outputs_dir, job_id)
        archive_path = create_sticker_zip(job, job_dir)
    except (OSError, ValueError) as exc:
        logger.exception("ZIP export failed for job %s", job_id)
        raise HTTPException(status_code=500, detail="The ZIP archive could not be created. Please try again.") from exc
    return FileResponse(
        archive_path,
        media_type="application/zip",
        filename="StickerLab_Sticker_Pack.zip",
    )


@app.get("/api/download-wastickers/{job_id}")
async def download_wastickers(job_id: str):
    job = _get_job_or_404(job_id)
    if not job.image_paths:
        raise HTTPException(status_code=409, detail="No completed stickers are available to download.")
    settings = get_settings()
    try:
        job_dir = ensure_job_dir(settings.outputs_dir, job_id)
        pack_path = create_wastickers_pack(job, job_dir)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except (OSError, ValueError) as exc:
        logger.exception("WhatsApp pack export failed for job %s", job_id)
        raise HTTPException(status_code=500, detail="The WhatsApp sticker pack could not be created. Please try again.") from exc
    return FileResponse(pack_path, media_type="application/octet-stream", filename=PACK_FILENAME)


# ---------- Photo tools ----------

def _first_validation_error(exc: ValidationError) -> str:
    error = exc.errors()[0]
    field = ".".join(str(part) for part in error.get("loc", ()) if part != "__root__")
    return f"{field}: {error['msg']}" if field else error["msg"]


@app.post("/api/tools/{tool_id}", response_model=ToolStartResponse, status_code=202)
async def start_tool(tool_id: str, request: Request, background_tasks: BackgroundTasks):
    """Start a photo tool. Multipart form: `images` (0 to 10 files), `mask` (Object Remover only), `options` (JSON text)."""
    spec = get_tool(tool_id)
    if spec is None:
        raise HTTPException(status_code=404, detail="This tool was not found.")
    settings = get_settings()
    if spec.needs_fal and not fal_is_configured(settings):
        raise HTTPException(status_code=503, detail="Missing server configuration: FAL_KEY. Set FAL_KEY in the server environment.")
    rate_limit.enforce(request, "tools", settings.tool_limit_per_hour, daily_budget=settings.paid_requests_per_day if spec.needs_fal else None)

    form = await request.form(max_files=settings.max_collage_images + 2, max_fields=10)
    try:
        uploads = [item for item in form.getlist("images") if isinstance(item, StarletteUploadFile)]
        if not spec.min_images <= len(uploads) <= spec.max_images:
            if spec.max_images == 0:
                raise HTTPException(status_code=422, detail="This tool doesn't use photos.")
            if spec.min_images == spec.max_images:
                noun = "photo" if spec.min_images == 1 else "photos"
                raise HTTPException(status_code=422, detail=f"This tool needs exactly {spec.min_images} {noun}.")
            raise HTTPException(status_code=422, detail=f"Add between {spec.min_images} and {spec.max_images} photos.")

        raw_options = form.get("options")
        try:
            parsed = json.loads(raw_options) if isinstance(raw_options, str) and raw_options.strip() else {}
        except json.JSONDecodeError:
            parsed = None
        if not isinstance(parsed, dict):
            raise HTTPException(status_code=422, detail="Options must be a JSON object.")
        try:
            options = spec.options_model.model_validate(parsed)
        except ValidationError as exc:
            raise HTTPException(status_code=422, detail=_first_validation_error(exc)) from exc

        images = []
        max_bytes = settings.max_tool_upload_mb * 1024 * 1024
        for index, upload in enumerate(uploads, start=1):
            data = await upload.read(max_bytes + 1)
            try:
                images.append(load_tool_image(data, upload.content_type or "", max_mb=settings.max_tool_upload_mb, max_side=spec.input_max_side))
            except ToolInputError as exc:
                prefix = f"Photo {index}: " if len(uploads) > 1 else ""
                raise HTTPException(status_code=422, detail=prefix + str(exc)) from exc

        mask = None
        if spec.needs_mask:
            mask_upload = form.get("mask")
            mask_data = await mask_upload.read(max_bytes + 1) if isinstance(mask_upload, StarletteUploadFile) else b""
            if len(mask_data) > max_bytes:
                raise HTTPException(status_code=422, detail=f"The mask must be {settings.max_tool_upload_mb} MB or smaller.")
            try:
                mask = prepare_mask(mask_data, images[0].size)
            except ToolInputError as exc:
                raise HTTPException(status_code=422, detail=str(exc)) from exc

        tool_request = ToolRequest(images=images, options=options, settings=settings, mask=mask)
        if spec.validate:
            try:
                spec.validate(tool_request)
            except ToolInputError as exc:
                raise HTTPException(status_code=422, detail=str(exc)) from exc
    finally:
        await form.close()

    cleanup_old_tool_jobs(settings)
    job = create_tool_job(spec.id)
    background_tasks.add_task(run_tool_job, job.job_id, spec, tool_request, settings)
    return ToolStartResponse(job_id=job.job_id, status=job.status, message=job.message)


@app.get("/api/tools/jobs/{job_id}", response_model=ToolJobResponse)
async def tool_job_status(job_id: str):
    job = TOOL_JOBS.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="This job was not found. It may have expired.")
    return ToolJobResponse(job_id=job.job_id, tool=job.tool, status=job.status, message=job.message, outputs=job.outputs)


# Mount outputs only after API routes so the explicit download endpoints take precedence.
outputs_path = Path(get_settings().outputs_dir)
if not outputs_path.is_absolute():
    outputs_path = (BASE_DIR / outputs_path).resolve()
outputs_path.mkdir(parents=True, exist_ok=True)
app.mount("/outputs", StaticFiles(directory=str(outputs_path)), name="outputs")
