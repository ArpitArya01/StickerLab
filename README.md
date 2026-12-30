# StickerLab — Smart 9-Sticker Studio

StickerLab turns one prompt into a 3×3 sheet containing 9 planned sticker designs, then uses Python/Pillow to split that single generated image into 9 individual PNG files.

## What's included in this build

### Level 1 — generation foundation
- Local Python prompt planner; no AI agent or separate prompt-planning API is required.
- Supports mixed counted groups such as `5 happy owls, 5 angry monkeys and 6 dancing pandas`.
- If explicit group quantities do not total 9, the planner asks the user to correct the quantities instead of silently changing them.
- User-described characters, moods and style take priority; StickerLab defaults fill unspecified details.
- FLUX.2 Klein 9B is the primary Cloudflare Workers AI model.
- FLUX.1 Schnell is the automatic text-only fallback for technical/model failures.
- Optional reference-photo upload with **Same Character** and **Style Reference** modes.
- JPG, PNG and WEBP uploads; 8 MB default limit; photos are normalized to a maximum side of 511 px for the Klein reference-image input and removed from disk after the generation attempt.
- One successful contact-sheet request per pack, followed by local 3×3 splitting.
- Individual PNG and ZIP downloads.
- **Single Sticker** tab: one prompt produces one standalone sticker (one provider request, no 3×3 sheet). The API accepts `mode=single` on `POST /api/generate`; Redo regenerates it from the existing image.

### Level 2 — first editing tools
- Regenerate one selected sticker with a separate FLUX.1 Schnell request.
- Preview adjustable outline color and thickness in the results gallery.

The outline controls currently affect the on-screen preview only; they do not rewrite the downloaded PNG. Use the Editing Studio for edits that are saved into the PNG.

### Editing Studio (`/editing`)
- Open it from the sidebar (**Edit**) or the **Edit** button on any generated sticker.
- Move, stretch and resize the sticker; add text and shapes; border, shadow, background colour, adjustments and filters; undo/redo; PNG export.
- **Remove → Remove background with AI** uses `@imgly/background-removal` (the same browser-based remover as Stickerer). It runs in the user's browser and the photo is not uploaded. The model and ONNX Runtime are served from `ui/public/models/imgly`, so no API key or third-party CDN is used at runtime.
  - Model files are downloaded by `npm run models:download` in `ui/` (about 54 MB, one time). `setup_windows.bat` runs it, and `npm run build` runs it automatically as a `prebuild` step, so Vercel deployments include the model. Each file is checked against its SHA-256 hash.
  - If the download fails during a build, the build still succeeds and only the AI button is unavailable.
  - Only the small quantised model `isnet_quint8` (42 MB) and the ONNX Runtime CPU build (11 MB) are used. A cleanup step removes the small specks the quantised model leaves in the background.
  - The model files are gitignored because they are large.
  - Model files are cached by the browser for a year (their names are content hashes), so returning users don't download them again. The `/editing` page is cross-origin isolated so the model can use several CPU threads.
  - `@imgly/background-removal` 1.7.0 depends on a `zod` version with advisory [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5). Only the editor's own fixed config passes through it, never user input. There is no fixed release yet.
- Touch-up tools: eraser and restore brushes, lasso, and a quick colour remover for plain backgrounds.

## Models and fallback behavior

- Primary: fal.ai ByteDance Seedream 4.5 (`fal-ai/bytedance/seedream/v4.5/text-to-image`; `.../v4.5/edit` when a reference photo is uploaded). Needs `FAL_KEY`.
- Backup (optional, used only if `FAL_KEY` is missing or fal.ai fails): Cloudflare FLUX, described below.

Each pack is one 2048×2048 image that StickerLab splits into 9 stickers. Safety/moderation rejections are never routed around through the backup.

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
  ui/     Next.js + TypeScript frontend (App Router); proxies /api and /outputs to FastAPI
  docs/   Design reference and notes
  setup_windows.bat, start_windows.bat   Install both apps and start FastAPI + Next.js on Windows
```

The Next.js frontend runs at http://localhost:3000 and uses same-origin rewrites to FastAPI at
http://127.0.0.1:8000. Set `API_URL` in `ui/.env.local` when the API runs on another origin.
Provider credentials stay in `api/.env` and are never exposed to the browser.

Run all Python commands (pytest, uvicorn) from the `api/` folder.

## Windows setup

1. Install Python 3.10 or newer, Node.js 20.9 or newer, and enable **Add Python to PATH**.
2. Extract the ZIP.
3. Open the extracted `StickerLab` folder in VS Code or File Explorer.
4. Run `setup_windows.bat` once to install the API and Next.js frontend dependencies.
5. Create `api\.env` (or edit the existing one) and add your fal.ai key. Cloudflare keys are optional and only used as a backup:

```dotenv
FAL_KEY=your_fal_api_key
# optional backup
CLOUDFLARE_ACCOUNT_ID=your_cloudflare_account_id
CLOUDFLARE_API_TOKEN=your_workers_ai_api_token
```

6. Run `start_windows.bat`. It starts FastAPI in one window and Next.js in another, then opens
   http://localhost:3000. Keep both windows running while using the app.

Keep `.env` private. It is excluded by `.gitignore`. Never paste your API token into the browser or commit it to Git.

## Manual setup

### Backend (FastAPI)

```powershell
cd api
python -m venv venv
.\venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
python -m uvicorn app:app --reload
```

### Frontend (Next.js)

In a second terminal, from the `StickerLab` folder:

```powershell
cd ui
npm install
# Optional: copy .env.example to .env.local to override the FastAPI origin.
npm run dev
```

Open http://localhost:3000. The Next.js server proxies `/api/*` and `/outputs/*` to
`http://127.0.0.1:8000` by default, so no browser CORS configuration is needed.

Production checks:

```powershell
cd ui
npm run lint
npm run build
npm start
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
| `GENERATION_LIMIT_PER_HOUR` | `20` | Sticker packs, single stickers, retries and regenerations one visitor (IP address) may start per hour |
| `TOOL_LIMIT_PER_HOUR` | `40` | Photo tool runs one visitor may start per hour |
| `STICKER_SAVE_LIMIT_PER_HOUR` | `240` | Edited stickers one visitor may save per hour |
| `PAID_REQUESTS_PER_DAY` | `600` | Paid image requests the whole site may make per day, for all visitors together. Caps the worst-case bill |

Set any limit to `0` to turn it off. Over a limit, the API answers `429` with a `Retry-After` header and a message the UI shows. Counts are kept in memory, so they reset when the server restarts, and each server process counts on its own. The visitor's address is read from `X-Forwarded-For` (set by the website's proxy), which someone calling the API directly can fake; the daily site limit still applies to them.

`CLOUDFLARE_STEPS` is retained only for compatibility with older `.env` files; it is not sent to FLUX.1 Schnell. FLUX.2 Klein uses its fixed inference configuration and does not accept a `steps` argument.

## API overview

- `POST /api/generate` — accepts JSON `{ "prompt": "..." }` or multipart form fields `prompt`, optional `reference_mode`, and optional `reference_photo`.
- `GET /api/status/{job_id}` — job status and sticker previews.
- `GET /api/events/{job_id}` — live job status as Server-Sent Events (`event: status`, same JSON as `/api/status`). The UI uses it first and falls back to polling `/api/status` every 2 seconds.
- `GET /api/plan/{job_id}` — 9-scene plan.
- `POST /api/regenerate/{job_id}/{sticker_number}` — regenerate one sticker using FLUX.1 Schnell.
- `GET /api/download/{job_id}/{sticker_number}` — individual PNG.
- `GET /api/download-zip/{job_id}` — complete sticker package.
- `GET /api/health` — model/configuration health information.

Jobs are stored in memory, so restarting Uvicorn clears job history. Generated sticker files remain under `outputs/` until manually removed.

## Tests

Run backend tests from the `StickerLab\api` folder:

```powershell
.\venv\Scripts\python.exe -m pytest -q
```

Backend tests use mocks and local sample images. They do not make live image-provider requests. A passing suite verifies application logic, not that your provider account has model access or that every generated 3×3 sheet will be artistically perfect.

Run frontend checks from `StickerLab\ui`:

```powershell
npm run lint
npm run build
```
