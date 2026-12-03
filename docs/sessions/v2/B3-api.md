# B3: FastAPI service layer

Wave A, parallel with B1, B2, B4, B5. Time box 75 minutes. Branch `b3-api`. Work in `backend/`.

## You own

`backend/app/**` and `backend/tests/test_api*.py`. Implement exactly `docs/API.md`.

## Design

1. `app/store.py`: `FixtureStore(fixtures_dir)`. Reads `index.json` (v1 format: `path` like `/fixtures/SPX_2026-12-02.json`; map it to the file name in `fixtures_dir`), lists entries (API `path` becomes `/api/snapshots/{U}/{D}`), loads a file as parsed JSON, raises typed errors `NotFound` / `LoadFailed`. Never serve a path outside `fixtures_dir`.
2. `app/engine.py`: an `Engine` class with three methods that call `gex_engine`: `validate(raw)`, `build(snapshot, cfg, computed_at)`, `candles(...)`. Provide it with a FastAPI dependency `get_engine()`, so tests can swap in a fake with `app.dependency_overrides`.
3. `app/main.py`: `create_app(fixtures_dir=...)` with all endpoints, CORS for `http://localhost:5173` and `http://127.0.0.1:5173`, the error mapping table from `docs/API.md`, `computed_at` from `datetime.now(timezone.utc)` here (never inside `gex_engine`), and the in-memory cache keyed by `(underlying, date, callWallMethod, topN, file mtime)`.
4. Serialize with `model.model_dump(by_alias=True, mode="json")` in a `JSONResponse` with the right status code. Keep `GET /api/health` as it is.
5. Candles endpoint: load and validate the snapshot, then for `scale=futures` use `snapshot.futures` (404 `NO_FUTURES` when None), for `scale=index` use the index price. Seed: `zlib.crc32(f"{U}|{D}|{scale}".encode())`. Call `generate_candles(..., sessions=3)`.
6. Query params: `callWallMethod: Literal["call_gex","call_oi"] | None`, `topN: int | None` with `ge=1, le=50`; pass to `with_overrides`.

## Tests (required)

B1 and B2 are still stubs while you work, so most tests use a **fake engine** (dependency override) that returns golden results: `SnapshotResultOk.model_validate(load_golden("SPX_2026-12-02"))`.

- every status code and error code in the table, including file/request mismatch and a corrupt JSON file (use `tmp_path` fixtures)
- query params passed through to the engine (fake records the cfg it received); bad values give 422
- cache hit on the second call, miss after the file mtime changes
- `/api/snapshots` paths and ordering, `/api/methodology` shape, CORS header for the Vite origin
- candles: `NO_FUTURES` 404, index scale, seed is stable across calls
- **one real-engine test per endpoint** that is skipped while `NotImplementedError` is raised (`pytest.skip("waiting for B1/B2")`). The reviewer runs these after merging.

## Done when

`pytest -q` and `ruff check .` pass, `uvicorn app.main:app --port 8000` starts, PR `B3: FastAPI service layer` open.
