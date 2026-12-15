@echo off
setlocal
cd /d "%~dp0api"
if not exist "venv\Scripts\python.exe" (
  echo Creating Python virtual environment...
  py -3 -m venv venv
  if errorlevel 1 python -m venv venv
)
call "venv\Scripts\activate.bat"
echo Installing StickerLab dependencies...
python -m pip install --upgrade pip
pip install -r requirements.txt
if not exist ".env" (
  copy ".env.example" ".env" >nul
  echo.
  echo Created .env. Add your Cloudflare Account ID and API token, then run start_windows.bat.
  notepad .env
  exit /b 0
)
echo.
echo Setup complete. Confirm CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are set in .env, then run start_windows.bat.
pause
