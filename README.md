# StickerLab — Smart 16-Sticker Studio

StickerLab turns one prompt into a 4×4 sheet containing 16 planned sticker designs, then uses Python/Pillow to split that single generated image into 16 individual PNG files.

## What's included in this build

### Level 1 — generation foundation
- Local Python prompt planner; no AI agent or separate prompt-planning API is required.
- Supports mixed counted groups such as `5 happy owls, 5 angry monkeys and 6 dancing pandas`.
- If explicit group quantities do not total 16, the planner asks the user to correct the quantities instead of silently changing them.
- User-described characters, moods and style take priority; StickerLab defaults fill unspecified details.
- FLUX.2 Klein 9B is the primary Cloudflare Workers AI model.
- FLUX.1 Schnell is the automatic text-only fallback for technical/model failures.
- Optional reference-photo upload with **Same Character** and **Style Reference** modes.
- JPG, PNG and WEBP uploads; 8 MB default limit; photos are normalized to a maximum side of 511 px for the Klein reference-image input and removed from disk after the generation attempt.
- One successful contact-sheet request per pack, followed by local 4×4 splitting.
- Individual PNG and ZIP downloads.

### Level 2 — first editing tools
- Regenerate one selected sticker with a separate FLUX.1 Schnell request.
- Preview adjustable outline color and thickness in the results gallery.

The outline controls currently affect the on-screen preview only; they do not rewrite the downloaded PNG. Full crop/rotate editing, persistent outline rendering, AI background removal, WhatsApp/Telegram export, accounts and history are not included in this build yet.

## Models and fallback behavior

- Primary: fal.ai ByteDance Seedream 4.5 (`fal-ai/bytedance/seedream/v4.5/text-to-image`; `.../v4.5/edit` when a reference photo is uploaded). Needs `FAL_KEY`.
- Backup (optional, used only if `FAL_KEY` is missing or fal.ai fails): Cloudflare FLUX, described below.

Each pack is one 2048×2048 image that StickerLab splits into 16 stickers. Safety/moderation rejections are never routed around through the backup.

### Cloudflare backup

- Primary: `@cf/black-forest-labs/flux-2-klein-9b`
- Fallback: `@cf/black-forest-labs/flux-1-schnell`

FLUX.2 Klein uses Cloudflare's multipart REST interface. Reference images are sent as `input_image_0`; Cloudflare documents that input reference images must be smaller than 512×512 pixels. FLUX.2 Klein supports up to four reference images; this version uses one optional reference image.

FLUX.1 Schnell is text-only. If Klein fails during a photo-based job and the failure is not a safety/moderation rejection, StickerLab tries Schnell using the text prompt. The photo is not sent to Schnell, so the fallback cannot guarantee preservation of the uploaded person's or pet's exact appearance. Safety/moderation rejections are not routed around through fallback.

Model documentation: https://developers.cloudflare.com/workers-ai/models/flux-2-klein-9b/ and https://developers.cloudflare.com/workers-ai/models/flux-1-schnell/.

## Project structure

```
StickerLab/
  api/    FastAPI backend (app.py, config.py, models/, services/, utils/, tests/, outputs/, .env, requirements.txt)
  ui/     Frontend (index.html, script.js, style.css), served by the API at /static
  docs/   Design reference and notes
  setup_windows.bat, start_windows.bat   Run from the project root; they work inside api/
```

Run all Python commands (pytest, uvicorn) from the `api/` folder.

## Windows setup

1. Install Python 3.10 or newer and enable **Add Python to PATH**.
2. Extract the ZIP.
3. Open the extracted `StickerLab` folder in VS Code or File Explorer.
4. Run `setup_windows.bat` once.
5. Create `api\.env` (or edit the existing one) and add your fal.ai key. Cloudflare keys are optional and only used as a backup:

```dotenv
FAL_KEY=your_fal_api_key
# optional backup
CLOUDFLARE_ACCOUNT_ID=your_cloudflare_account_id
CLOUDFLARE_API_TOKEN=your_workers_ai_api_token
```

6. Run `start_windows.bat` and open http://127.0.0.1:8000.

Keep `.env` private. It is excluded by `.gitignore`. Never paste your API token into the browser or commit it to Git.

## Manual setup

```powershell
cd api
python -m venv venv
.\venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
Copy-Item .env.example .env
python -m uvicorn app:app --reload
```

## Configuration

| Variable | Default | Description |
|---|---:|---|
| `CLOUDFLARE_ACCOUNT_ID` | empty | Cloudflare account identifier |
| `CLOUDFLARE_API_TOKEN` | empty | Workers AI token with required permissions |
| `FLUX2_MODEL` | `@cf/black-forest-labs/flux-2-klein-9b` | Primary image model |
| `MAX_REFERENCE_UPLOAD_MB` | `8` | Maximum uploaded reference-photo size |
| `REFERENCE_MAX_SIDE` | `511` | Reference image maximum side in pixels |
| `IMAGE_RETRIES` | `2` | Retry attempts for transient FLUX.1 requests |
| `MAX_PROMPT_LENGTH` | `3000` | Maximum prompt length |
| `OUTPUTS_DIR` | `outputs` | Generated files directory |

`CLOUDFLARE_STEPS` is retained only for compatibility with older `.env` files; it is not sent to FLUX.1 Schnell. FLUX.2 Klein uses its fixed inference configuration and does not accept a `steps` argument.

## Using your own key in the browser

For local use, open **Create → fal.ai API key** and paste your key. It is sent as the `X-Fal-Key` request header for generation, retry, and regeneration, and is never written to `.env` or job data. Leave **Remember on this device** unchecked to keep it only until the page is closed, or check it to store the key in this browser's local storage. A key entered in `.env` is still used when no browser key is supplied.

## API overview

- `POST /api/generate` — accepts JSON `{ "prompt": "..." }` or multipart form fields `prompt`, optional `reference_mode`, and optional `reference_photo`.
- `GET /api/status/{job_id}` — job status and sticker previews.
- `GET /api/plan/{job_id}` — 16-scene plan.
- `POST /api/regenerate/{job_id}/{sticker_number}` — regenerate one sticker using FLUX.1 Schnell.
- `GET /api/download/{job_id}/{sticker_number}` — individual PNG.
- `GET /api/download-zip/{job_id}` — complete sticker package.
- `GET /api/health` — model/configuration health information.

Jobs are stored in memory, so restarting Uvicorn clears job history. Generated sticker files remain under `outputs/` until manually removed.

## Tests

Run from the `StickerLab` folder:

```powershell
python -m pytest -q
```

Tests use mocks and local sample images. They do not make live Cloudflare requests. A passing test suite verifies application logic, not that your Cloudflare account has model access or that every generated 4×4 sheet will be artistically perfect.
