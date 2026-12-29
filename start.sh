#!/usr/bin/env bash
set -e

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

echo "[1/4] Setting up Python virtual environment..."
if [ ! -d "backend/.venv" ]; then
    python3 -m venv backend/.venv
fi

echo "[2/4] Installing backend dependencies..."
backend/.venv/bin/pip install -q -r backend/requirements.txt

echo "[3/4] Installing frontend dependencies..."
if [ ! -d "frontend/node_modules" ]; then
    (cd frontend && npm install --no-audit --no-fund)
fi

echo "[4/4] Starting Backend (8000) and Frontend (5173)..."
(cd backend && .venv/bin/uvicorn main:app --host 0.0.0.0 --port 8000) &
BACK_PID=$!

trap "kill $BACK_PID 2>/dev/null || true" EXIT

sleep 2
echo ""
echo "BDM Copilot is running:"
echo "  Portal:  http://localhost:5173"
echo "  BDM App: http://localhost:5173/bdm"
echo "  Manager: http://localhost:5173/manager"
echo "  API Doc: http://localhost:8000/docs"
echo ""

cd frontend && npm run dev -- --host