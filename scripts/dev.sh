#!/usr/bin/env bash
# Start the FastAPI backend (:8000) and the Vite frontend (:5173) together.
# Creates backend/.venv and installs dependencies on the first run.
# Ctrl+C stops both.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKEND="$ROOT/backend"
FRONTEND="$ROOT/frontend"

# Python 3.11 or newer.
pick_python() {
  for cmd in "${PYTHON:-}" python3 python3.13 python3.12 python3.11; do
    [ -n "$cmd" ] || continue
    command -v "$cmd" >/dev/null 2>&1 || continue
    if "$cmd" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)' 2>/dev/null; then
      echo "$cmd"
      return 0
    fi
  done
  return 1
}

if [ ! -x "$BACKEND/.venv/bin/python" ]; then
  PY="$(pick_python)" || { echo "Python 3.11+ not found. Set PYTHON=/path/to/python3.11" >&2; exit 1; }
  echo "Creating backend/.venv with $PY"
  "$PY" -m venv "$BACKEND/.venv"
  "$BACKEND/.venv/bin/python" -m pip install -q --upgrade pip
  "$BACKEND/.venv/bin/python" -m pip install -q -e "$BACKEND[dev]"
elif ! "$BACKEND/.venv/bin/python" -c 'import fastapi, uvicorn, gex_engine' 2>/dev/null; then
  echo "Installing backend dependencies"
  "$BACKEND/.venv/bin/python" -m pip install -q -e "$BACKEND[dev]"
fi

if [ ! -d "$FRONTEND/node_modules" ]; then
  echo "Installing frontend dependencies (npm ci)"
  (cd "$FRONTEND" && npm ci)
fi

PIDS=()
cleanup() {
  trap - INT TERM EXIT
  echo
  echo "Stopping servers"
  for pid in "${PIDS[@]}"; do
    kill "$pid" 2>/dev/null || true
  done
  wait 2>/dev/null || true
}
trap cleanup INT TERM EXIT

(cd "$BACKEND" && exec .venv/bin/python -m uvicorn app.main:app --reload --port 8000) &
PIDS+=($!)
(cd "$FRONTEND" && exec npm run dev -- --port 5173 --strictPort) &
PIDS+=($!)

echo "API:  http://localhost:8000/api/health"
echo "App:  http://localhost:5173   (add ?mock=1 for the in-browser mock data)"
echo "Press Ctrl+C to stop both."

# Exit (and stop the other one) as soon as either server stops.
while kill -0 "${PIDS[0]}" 2>/dev/null && kill -0 "${PIDS[1]}" 2>/dev/null; do
  sleep 1
done
