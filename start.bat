@echo off
setlocal
cd /d "%~dp0"

echo [1/4] Setting up Python virtual environment...
if not exist "backend\.venv\Scripts\python.exe" (
    python -m venv backend\.venv
)

echo [2/4] Installing backend dependencies...
backend\.venv\Scripts\pip.exe install -q -r backend\requirements.txt

echo [3/4] Installing frontend dependencies...
if not exist "frontend\node_modules" (
    pushd frontend
    call npm install --no-audit --no-fund
    popd
)

echo [4/4] Starting Backend (8000) and Frontend (5173)...
start "BDM Copilot - Backend" cmd /k "cd /d %~dp0backend && .venv\Scripts\uvicorn.exe main:app --reload --port 8000"
timeout /t 2 /nobreak >nul
start "BDM Copilot - Frontend" cmd /k "cd /d %~dp0frontend && npm run dev"

echo.
echo App is starting!
echo   Portal:  http://localhost:5173
echo   BDM App: http://localhost:5173/bdm
echo   Manager: http://localhost:5173/manager
echo   API Doc: http://localhost:8000/docs
endlocal