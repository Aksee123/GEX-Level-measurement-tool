"""OWNER: B3. FastAPI app. Foundation provides only the factory and /api/health.

Run:  uvicorn app.main:app --reload --port 8000
"""

from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI

DEFAULT_FIXTURES_DIR = Path(__file__).resolve().parents[1] / "data" / "fixtures"


def create_app(fixtures_dir: Path = DEFAULT_FIXTURES_DIR) -> FastAPI:
    api = FastAPI(title="GEX Levels API (trial, synthetic data)", version="0.2.0")

    @api.get("/api/health")
    def health() -> dict[str, str]:
        return {"status": "ok", "version": "0.2.0", "data": "synthetic"}

    # B3: add /api/snapshots, /api/snapshots/{underlying}/{trading_date}, /api/candles/..., /api/methodology
    return api


app = create_app()
