# HTTP API contract (v2)

FastAPI on port 8000. In development the frontend calls relative `/api/...` URLs on port 5173 and Vite proxies them to port 8000, so no CORS is needed in dev. The API still allows `http://localhost:5173` and `http://127.0.0.1:5173` for direct calls.

All JSON uses **camelCase** keys. Shapes are defined twice and must stay identical: `backend/gex_engine/models.py` (pydantic, serialized `by_alias=True`) and `frontend/src/types.ts`.

## Endpoints

### `GET /api/health`
`200 {"status": "ok", "version": "0.2.0", "data": "synthetic"}`

### `GET /api/methodology`
`200` the default `MethodologyConfig` as camelCase JSON (`methodology_as_dict()`).

### `GET /api/snapshots`
`200 SnapshotIndexEntry[]`, newest first per underlying. Built from `backend/data/fixtures/index.json`. Each `path` is the API path, for example `/api/snapshots/SPX/2026-12-02`.

### `GET /api/snapshots/{underlying}/{tradingDate}`

Query parameters (optional, validated):

| Name | Values | Effect |
|---|---|---|
| `callWallMethod` | `call_gex` (default), `call_oi` | `with_overrides(call_wall_method=...)` |
| `topN` | integer 1 to 50 (default 10) | `with_overrides(top_n=...)` |

Response body is always a `SnapshotResult` (`status: "ok"` or `status: "error"`):

| Case | HTTP | Body |
|---|---|---|
| ok | 200 | `SnapshotResultOk` |
| underlying not SPX/NDX | 422 | error `UNSUPPORTED_SYMBOL` |
| date not in the index, or file missing | 404 | error `NOT_FOUND` |
| bad header, or zero valid rows | 422 | error `INVALID_SNAPSHOT` / `NO_VALID_RECORDS` |
| file unreadable or bad JSON, any unexpected exception | 500 | error `LOAD_FAILED` |
| file holds a different underlying/date than requested | 422 | error `INVALID_SNAPSHOT` |
| bad query parameter | 422 | FastAPI default validation body |

`metadata.computedAt` is set by the API (UTC ISO). Results are cached in memory per (underlying, date, callWallMethod, topN), and the cache entry is dropped when the fixture file's mtime changes.

### `GET /api/candles/{underlying}/{tradingDate}?scale=futures|index`

`200 CandleSeries`: synthetic 5-minute regular-session bars (09:30 to 16:00 New York time) for the 3 weekdays ending on `tradingDate`.

- `scale=futures` (default): symbol ES or NQ, contract from the snapshot's futures reference, last close equals the futures reference price. If the snapshot has no valid futures reference: `404 {"error": {"code": "NO_FUTURES", "message": ...}}`.
- `scale=index`: symbol SPX or NDX, `contract: null`, last close equals the index reference price.
- Unknown underlying or date: `404 {"error": {"code": "NOT_FOUND", ...}}`.
- Deterministic: the same request always returns the same bars (seed from underlying, date, scale).

The frontend asks for `scale=futures` when `result.basis.basis !== null` (status ok or stale) and `scale=index` when the basis is missing.

## Error body for non-snapshot endpoints

`{"error": {"code": "<CODE>", "message": "<text>"}}`
