"""StickerLab FastAPI application entry point."""
from pathlib import Path
import logging
import uuid
from fastapi import BackgroundTasks, FastAPI, HTTPException, Request
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from config import get_settings
from models.job_models import StickerJob
from models.sticker_models import GenerateRequest, GenerateResponse, JobStatusResponse, StickerPreview, FailedSticker
from services.job_manager import JOBS, run_generation_job, retry_failed_generation_job
from services.zip_service import create_sticker_zip
from services.wastickers_service import create_wastickers_pack, PACK_FILENAME
from services.reference_service import normalize_reference_photo
from services.image_provider import generate_image_bytes, generate_pack_image, missing_provider_settings, cloudflare_is_configured
from services.image_service import save_sticker_png
from services.prompt_builder import build_generation_prompt
from utils.error_handler import IntegrationError
from utils.file_utils import ensure_job_dir, sticker_filename

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)
logger = logging.getLogger("stickerlab.app")

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR.parent / "ui"

app = FastAPI(
    title="StickerLab API",
    description="Generate one AI contact sheet and split it into 16 individually downloadable stickers.",
    version="1.0.0",
)


def _get_job_or_404(job_id: str):
    job = JOBS.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Sticker generation job was not found.")
    return job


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
            image_url=f"/outputs/{job.job_id}/{sticker_filename(number)}",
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


def _settings_for_request(request: Request):
    """Use a browser-supplied fal.ai key for this request only, without saving it."""
    settings = get_settings()
    user_key = request.headers.get("x-fal-key", "").strip()
    if len(user_key) > 512:
        raise HTTPException(status_code=422, detail="The fal.ai API key is too long.")
    return settings.model_copy(update={"fal_key": user_key}) if user_key else settings


@app.get("/", include_in_schema=False)
async def homepage():
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/create", include_in_schema=False)
async def create_page():
    return FileResponse(STATIC_DIR / "create.html")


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
    settings = _settings_for_request(request)
    reference_upload, reference_mode = None, "none"
    if "multipart/form-data" in request.headers.get("content-type", ""):
        form = await request.form()
        prompt = str(form.get("prompt", "")).strip()
        reference_mode = str(form.get("reference_mode", "none"))
        candidate = form.get("reference_photo")
        if candidate is not None and hasattr(candidate, "read"):
            reference_upload = candidate
    else:
        try: payload = await request.json()
        except Exception: payload = {}
        prompt = str(payload.get("prompt", "")).strip()
    if len(prompt) < 3: raise HTTPException(status_code=422, detail="Please enter a sticker idea at least 3 characters long.")
    if len(prompt) > settings.max_prompt_length: raise HTTPException(status_code=422, detail=f"Prompt must be {settings.max_prompt_length} characters or fewer.")
    missing = missing_provider_settings(settings)
    if missing:
        raise HTTPException(status_code=503, detail="Missing server configuration: " + " and ".join(missing) + ". Add your fal.ai key on the Create page, or add FAL_KEY to .env and restart StickerLab.")
    if reference_mode not in {"none", "same_character", "style_reference"}: raise HTTPException(status_code=422, detail="Choose Same Character or Style Reference for the photo mode.")
    if reference_upload and reference_mode == "none": reference_mode = "same_character"
    if not reference_upload: reference_mode = "none"
    job_id = str(uuid.uuid4())
    job_dir = ensure_job_dir(settings.outputs_dir, job_id)
    reference_path = None
    if reference_upload:
        data = await reference_upload.read()
        try:
            reference_path = str(normalize_reference_photo(data, reference_upload.content_type or "", job_dir / "reference_temp.jpg", settings.max_reference_upload_mb, settings.reference_max_side).resolve())
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        finally:
            await reference_upload.close()
    job = StickerJob(job_id=job_id, prompt=prompt, status="queued", reference_mode=reference_mode, reference_path=reference_path)
    JOBS[job_id] = job
    background_tasks.add_task(run_generation_job, job_id, settings)
    return GenerateResponse(job_id=job_id, status="queued", message="Your sticker pack is being prepared.")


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

    settings = _settings_for_request(request)
    missing = missing_provider_settings(settings)
    if missing:
        raise HTTPException(
            status_code=503,
            detail="Missing server configuration: " + " and ".join(missing) + ". Add your fal.ai key on the Create page, or add FAL_KEY to .env.",
        )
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
    if sticker_number < 1 or sticker_number > 16:
        raise HTTPException(status_code=404, detail="Sticker number must be from 1 to 16.")
    job = _get_job_or_404(job_id)
    path = job.image_paths.get(sticker_number)
    if not path or not Path(path).is_file():
        raise HTTPException(status_code=404, detail="This sticker is not available. It may have failed to generate.")
    return FileResponse(path, media_type="image/png", filename=sticker_filename(sticker_number))


@app.post("/api/regenerate/{job_id}/{sticker_number}")
async def regenerate_one_sticker(job_id: str, sticker_number: int, request: Request):
    """Regenerate one selected sticker using text-only FLUX.1 Schnell."""
    if sticker_number < 1 or sticker_number > 16: raise HTTPException(status_code=404, detail="Sticker number must be from 1 to 16.")
    job = _get_job_or_404(job_id)
    if not job.plan or sticker_number not in job.image_paths: raise HTTPException(status_code=409, detail="This sticker is not ready to regenerate.")
    item = next((entry for entry in job.plan.stickers if entry.number == sticker_number), None)
    if item is None: raise HTTPException(status_code=404, detail="Sticker plan entry was not found.")
    settings = _settings_for_request(request)
    try:
        prompt = build_generation_prompt(job.plan, item)
        if job.reference_mode in {"same_character", "style_reference"}:
            # The original upload is deleted after the pack is generated. Reuse another
            # generated sticker as the temporary reference so the regenerated tile stays coherent.
            reference_number = 2 if sticker_number == 1 else 1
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
        return {"success": True, "number": sticker_number, "image_url": f"/outputs/{job_id}/{sticker_filename(sticker_number)}?v={uuid.uuid4().hex}", "message": f"Sticker regenerated with {provider}."}
    except Exception as exc:
        message = exc.user_message if isinstance(exc, IntegrationError) else "Could not regenerate this sticker. Please try again."
        raise HTTPException(status_code=502, detail=message) from exc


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


# Mount outputs only after API routes so the explicit download endpoints take precedence.
outputs_path = Path(get_settings().outputs_dir)
if not outputs_path.is_absolute():
    outputs_path = (BASE_DIR / outputs_path).resolve()
outputs_path.mkdir(parents=True, exist_ok=True)
app.mount("/outputs", StaticFiles(directory=str(outputs_path)), name="outputs")
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")
