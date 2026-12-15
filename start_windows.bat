@echo off
setlocal
cd /d "%~dp0api"
if not exist "venv\Scripts\activate.bat" (
  echo Virtual environment not found. Run setup_windows.bat first.
  pause
  exit /b 1
)
if not exist ".env" (
  echo .env file not found. Copy .env.example to .env and add your Cloudflare credentials.
  pause
  exit /b 1
)
call "venv\Scripts\activate.bat"
python -m uvicorn app:app --reload
