@echo off
setlocal
set "ENV_CREATED=0"
cd /d "%~dp0api"
if not exist "venv\Scripts\python.exe" (
  echo Creating Python virtual environment...
  py -3 -m venv venv
  if errorlevel 1 python -m venv venv
)
call "venv\Scripts\activate.bat"
echo Installing StickerLab API dependencies...
python -m pip install --upgrade pip
pip install -r requirements.txt
if not exist ".env" (
  if exist ".env.example" (
    copy ".env.example" ".env" >nul
  ) else (
    type nul > ".env"
  )
  set "ENV_CREATED=1"
)

cd /d "%~dp0ui"
where npm >nul 2>nul
if errorlevel 1 (
  echo Node.js and npm are required for the Next.js frontend. Install Node.js 20.9 or newer.
  pause
  exit /b 1
)
echo Installing StickerLab Next.js frontend dependencies...
call npm install
if errorlevel 1 (
  echo Frontend dependency installation failed.
  pause
  exit /b 1
)
if not exist "public\models\imgly\resources.json" (
  echo Downloading the local AI background-removal model, about 54 MB, one time...
  call node scripts/download-bg-models.mjs
  if errorlevel 1 echo The AI model download failed. The rest of StickerLab still works. Run "npm run models:download" in the ui folder later to retry.
)

if "%ENV_CREATED%"=="1" (
  echo.
  echo Created api\.env. Add your image-provider credentials, then run start_windows.bat.
  notepad "%~dp0api\.env"
) else (
  echo.
  echo Setup complete. Confirm your image-provider credentials are set in api\.env, then run start_windows.bat.
)
pause
