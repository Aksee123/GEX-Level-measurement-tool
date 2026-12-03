"""OWNER: B3. FastAPI app. Implements docs/API.md.

Run:  uvicorn app.main:app --reload --port 8000

All data is synthetic. The engine (gex_engine) is pure; this layer owns file I/O,
the clock (computed_at), caching and the HTTP error mapping.
"""

from __future__ import annotations

import logging
import zlib
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated, Any, Literal, cast

from fastapi import Depends, FastAPI, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from gex_engine.config import DEFAULT_METHODOLOGY, methodology_as_dict, with_overrides
from gex_engine.models import (
    INSTRUMENT_MAP,
    SUPPORTED_UNDERLYINGS,
    SnapshotError,
    SnapshotErrorCode,
    SnapshotResultError,
    ValidatedSnapshot,
    ValidationFailure,
)

from .cache import ResultCache
from .engine import Engine, get_engine
from .store import FixtureStore, LoadFailed, NotFound

log = logging.getLogger(__name__)

API_VERSION = "0.2.0"
DEFAULT_FIXTURES_DIR = Path(__file__).resolve().parents[1] / "data" / "fixtures"
CORS_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173"]
CANDLE_SESSIONS = 3

CallWallParam = Annotated[Literal["call_gex", "call_oi"] | None, Query(alias="callWallMethod")]
TopNParam = Annotated[int | None, Query(alias="topN", ge=1, le=50)]
ScaleParam = Annotated[Literal["futures", "index"], Query()]
EngineDep = Annotated[Engine, Depends(get_engine)]


def utc_now() -> datetime:
    return datetime.now(UTC)


def iso_utc(dt: datetime) -> str:
    """Same format as JS Date.toISOString(): 2026-12-03T00:00:00.000Z."""
    return dt.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


@dataclass
class ApiError(Exception):
    status: int
    code: str
    message: str


def _error_body(code: str, message: str) -> dict[str, Any]:
    return {"error": {"code": code, "message": message}}


def create_app(fixtures_dir: Path = DEFAULT_FIXTURES_DIR, *, clock: Callable[[], datetime] = utc_now) -> FastAPI:
    api = FastAPI(title="GEX Levels API (trial, synthetic data)", version=API_VERSION)
    api.add_middleware(
        CORSMiddleware,
        allow_origins=CORS_ORIGINS,
        allow_methods=["GET"],
        allow_headers=["*"],
    )

    store = FixtureStore(fixtures_dir)
    cache = ResultCache()
    api.state.store = store
    api.state.cache = cache

    def load_validated(underlying: str, trading_date: str, engine: Engine, *, path: Path | None = None) -> ValidatedSnapshot:
        """Load and validate one snapshot. Raises ApiError with the status from docs/API.md."""
        try:
            file_path = path if path is not None else store.resolve(underlying, trading_date)
            raw = store.load_json(file_path)
        except NotFound as e:
            raise ApiError(404, "NOT_FOUND", str(e)) from e
        except LoadFailed as e:
            raise ApiError(500, "LOAD_FAILED", str(e)) from e
        outcome = engine.validate(raw)
        if isinstance(outcome, ValidationFailure):
            raise ApiError(422, outcome.code, outcome.message)
        meta = outcome.meta
        if meta.underlying != underlying or meta.trading_date != trading_date:
            raise ApiError(
                422,
                "INVALID_SNAPSHOT",
                f"Snapshot file holds {meta.underlying} {meta.trading_date}, but {underlying} {trading_date} was requested.",
            )
        return outcome

    # ---- simple endpoints --------------------------------------------------

    @api.get("/api/health")
    def health() -> dict[str, str]:
        return {"status": "ok", "version": API_VERSION, "data": "synthetic"}

    @api.get("/api/methodology")
    def methodology() -> dict[str, Any]:
        return methodology_as_dict(DEFAULT_METHODOLOGY)

    @api.get("/api/snapshots")
    def list_snapshots() -> JSONResponse:
        try:
            entries = store.list_entries()
        except (NotFound, LoadFailed) as e:
            return JSONResponse(_error_body("LOAD_FAILED", str(e)), status_code=500)
        return JSONResponse([e.model_dump(by_alias=True, mode="json") for e in entries])

    # ---- snapshot result ---------------------------------------------------

    @api.get("/api/snapshots/{underlying}/{trading_date}")
    def snapshot_result(
        underlying: str,
        trading_date: str,
        engine: EngineDep,
        call_wall_method: CallWallParam = None,
        top_n: TopNParam = None,
    ) -> JSONResponse:
        def error(status: int, code: str, message: str) -> JSONResponse:
            err = SnapshotError(code=cast(SnapshotErrorCode, code), message=message)
            body = SnapshotResultError(underlying=underlying, trading_date=trading_date, error=err)
            return JSONResponse(body.model_dump(by_alias=True, mode="json"), status_code=status)

        if underlying not in SUPPORTED_UNDERLYINGS:
            return error(
                422,
                "UNSUPPORTED_SYMBOL",
                f"Unsupported underlying {underlying!r}. Supported: {', '.join(SUPPORTED_UNDERLYINGS)}.",
            )

        cfg = with_overrides(call_wall_method=call_wall_method, top_n=top_n)
        key = (underlying, trading_date, cfg.call_wall.method, cfg.ranking.top_n)
        try:
            try:
                path = store.resolve(underlying, trading_date)
                mtime = store.mtime_ns(path)
            except NotFound as e:
                return error(404, "NOT_FOUND", str(e))
            except LoadFailed as e:
                return error(500, "LOAD_FAILED", str(e))

            cached = cache.get(key, mtime)
            if cached is not None:
                return JSONResponse(cached)

            snapshot = load_validated(underlying, trading_date, engine, path=path)
            result = engine.build(snapshot, cfg, iso_utc(clock()))
            body = result.model_dump(by_alias=True, mode="json")
            cache.put(key, mtime, body)
            return JSONResponse(body)
        except ApiError as e:
            return error(e.status, e.code, e.message)
        except Exception as e:  # any unexpected failure is LOAD_FAILED, never a bare 500
            log.exception("snapshot %s %s failed", underlying, trading_date)
            return error(500, "LOAD_FAILED", f"{type(e).__name__}: {e}")

    # ---- candles -----------------------------------------------------------

    @api.get("/api/candles/{underlying}/{trading_date}")
    def candles(underlying: str, trading_date: str, engine: EngineDep, scale: ScaleParam = "futures") -> JSONResponse:
        try:
            if underlying not in SUPPORTED_UNDERLYINGS:
                raise ApiError(404, "NOT_FOUND", f"Unknown underlying {underlying!r}.")
            snapshot = load_validated(underlying, trading_date, engine)
            seed = zlib.crc32(f"{underlying}|{trading_date}|{scale}".encode())
            if scale == "futures":
                fut = snapshot.futures
                if fut is None:
                    raise ApiError(
                        404,
                        "NO_FUTURES",
                        f"{underlying} {trading_date} has no valid futures reference; use scale=index.",
                    )
                series = engine.candles(
                    symbol=INSTRUMENT_MAP[snapshot.meta.underlying],
                    scale="futures",
                    contract=fut.contract,
                    trading_date=trading_date,
                    final_close=fut.price,
                    seed=seed,
                    sessions=CANDLE_SESSIONS,
                )
            else:
                series = engine.candles(
                    symbol=snapshot.meta.underlying,
                    scale="index",
                    contract=None,
                    trading_date=trading_date,
                    final_close=snapshot.meta.underlying_price,
                    seed=seed,
                    sessions=CANDLE_SESSIONS,
                )
            return JSONResponse(series.model_dump(by_alias=True, mode="json"))
        except ApiError as e:
            return JSONResponse(_error_body(e.code, e.message), status_code=e.status)
        except Exception as e:
            log.exception("candles %s %s failed", underlying, trading_date)
            return JSONResponse(_error_body("LOAD_FAILED", f"{type(e).__name__}: {e}"), status_code=500)

    return api


app = create_app()
