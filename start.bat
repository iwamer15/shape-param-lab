@echo off
rem shape-param-lab start (Windows). First run installs libraries and builds the UI.
cd /d "%~dp0"
where uv >nul 2>nul || (echo [ERROR] uv not found. See README. & pause & exit /b 1)
rem Build the UI when it is missing or older than its source.
if not exist frontend\dist\index.html goto build
powershell -NoProfile -Command "$d=(Get-Item frontend\dist\index.html).LastWriteTime; if (Get-ChildItem frontend\src -Recurse -File | Where-Object { $_.LastWriteTime -gt $d }) { exit 1 }"
if not errorlevel 1 goto serve
where npm >nul 2>nul || (echo [WARN] The UI is older than its source. Node.js 22.12+ is needed to rebuild it. & goto serve)
:build
where npm >nul 2>nul || (echo [ERROR] Node.js 22.12+ not found. & pause & exit /b 1)
pushd frontend
call npm install || (popd & pause & exit /b 1)
call npm run build || (popd & pause & exit /b 1)
popd
:serve
cd backend
uv sync || (pause & exit /b 1)
start "" http://127.0.0.1:8200
uv run uvicorn server:app --host 127.0.0.1 --port 8200
pause
