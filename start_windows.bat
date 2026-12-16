@echo off
setlocal
set "ROOT=%~dp0"
cd /d "%ROOT%api"
if not exist "venv\Scripts\activate.bat" (
  echo Virtual environment not found. Run setup_windows.bat first.
  pause
  exit /b 1
)
if not exist ".env" (
  echo .env file not found. Create api\.env and add your image-provider credentials.
  pause
  exit /b 1
)
if not exist "%ROOT%ui\node_modules\next\package.json" (
  echo Frontend dependencies not found. Run setup_windows.bat first.
  pause
  exit /b 1
)

echo Starting the FastAPI server in a separate window...
start "StickerLab API" /D "%ROOT%api" cmd /k "call venv\Scripts\activate.bat && python -m uvicorn app:app --reload"

echo Starting the Next.js frontend at http://localhost:3000 ...
cd /d "%ROOT%ui"
start "" "http://localhost:3000"
call npm run dev
