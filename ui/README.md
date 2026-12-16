# StickerLab UI

Next.js 16 App Router frontend for StickerLab. The UI is written in TypeScript and keeps the
existing FastAPI service as the generation backend.

## Run locally

Start FastAPI from `../api` on port 8000, then:

```powershell
npm install
npm run dev
```

Open http://localhost:3000. `next.config.ts` rewrites:

- `/api/*` to `http://127.0.0.1:8000/api/*`
- `/outputs/*` to `http://127.0.0.1:8000/outputs/*`

Set `API_URL` in `.env.local` if FastAPI uses a different origin (see `.env.example`). Browser
requests remain same-origin, so the backend does not need CORS middleware. Provider keys belong in
`api/.env`, not in `NEXT_PUBLIC_*` variables.

## Project map

- `app/page.tsx` — dashboard home
- `app/create/page.tsx` — Creation Studio route and metadata
- `components/CreationStudio.tsx` — uploads, prompt form, job polling, plans, sticker gallery,
  regeneration, retry and downloads
- `components/AppShell.tsx` — sidebar, topbar, search and responsive navigation
- `components/ToastProvider.tsx` — shared toast/live-region state
- `lib/sticker-types.ts` — FastAPI response contracts
- `app/globals.css` — StickerLab design tokens and responsive styles

## Verify

```powershell
npm run lint
npm run build
```
