# Architecture (v2)

## What changed from v1

| Area | v1 | v2 |
|---|---|---|
| Calculation engine | TypeScript in the browser | **Python** package `gex_engine` (pure, numpy for the flip grid) |
| Backend | none (static JSON) | **FastAPI** (`backend/app`) |
| Main chart | hand-drawn SVG level lines | **TradingView Lightweight Charts v5**: synthetic candles + level price lines + GEX profile histogram on the chart |
| Theme | one brown dark theme | neutral terminal style, **light and dark mode** |
| Proof of correctness | independent Python checks | **golden-file parity**: Python must reproduce the v1 engine results (`backend/tests/golden`) |

The v1 TypeScript engine is kept read-only in `reference/ts-engine` because it produced the golden files.

## Data flow

```
backend/data/fixtures/*.json  (synthetic, labelled)
        |
FastAPI app (B3)  ---- loads file, caches by mtime
        |
gex_engine (pure)
   validate_snapshot                    (B1)
   aggregate_by_strike / _by_expiration (B1)
   rank_top_levels, find_call_wall      (B1)
   compute_gamma_flip  (numpy grid)     (B2)
   compute_basis, map_to_futures        (B2)
   build_snapshot_result               (B1)  -> SnapshotResultOk
   generate_candles   (synthetic OHLC)  (B2)  -> CandleSeries
        |
HTTP JSON (docs/API.md), camelCase, same shape as frontend/src/types.ts
        |
frontend/src/api/httpService.ts         (B4)  SnapshotService + MarketDataService
        |
React UI
   App shell, header, theme toggle, toggles, ladder, details, methodology  (B5)
   PriceChart: candles + price lines + GEX profile primitive               (B4)
```

## Screen layout (inspired by common GEX tools: chart with levels and a profile, plus a ladder)

```
+--------------------------------------------------------------------------------------+
| GEX Levels | SPX>ES  NDX>NQ | Session [v] | status | Methodology | light/dark         |
| SYNTHETIC DATA banner                                                                 |
| warnings (only when there are any)                                                    |
+-------------+------------------------------------------------------+------------------+
| Levels      |  PriceChart (lightweight-charts)                     | Gamma ladder     |
| [x] #1 ...  |  candles (3 sessions, 5m)                            | strike, ES, rank |
| [x] Flip    |  horizontal price lines per visible level,           | net bar, net,    |
| [x] Wall    |  label on the price axis                             | call, put, marks |
| All / None  |  GEX profile bars drawn at the right edge, by strike |                  |
| Series      |  crosshair tooltip: level details                    |                  |
+-------------+------------------------------------------------------+------------------+
| Details of the hovered or pinned level / strike                                       |
+--------------------------------------------------------------------------------------+
```

## Waves and timeline

Budget: the trial cap is 4 hours. v1 used about 1:05. v2 must finish inside the remaining time.

| Time from v2 start | Work | Who |
|---|---|---|
| 0:00 to 0:30 | v2 foundation: restructure, Python contract, golden files, palette, API contract, briefs | Reviewer (done) |
| 0:30 to 1:45 | **Wave A, 5 sessions in parallel**: B1 engine core, B2 flip/basis/candles, B3 API, B4 chart, B5 theme | Claude Code x5 |
| 1:45 to 2:05 | Review and merge (B1, B2, B3, then B5, then B4) | Reviewer |
| 2:05 to 2:35 | **Wave B**: B6 integration (wire HTTP services and PriceChart, run both servers, e2e, docs) | Claude Code x1 |
| 2:35 to 2:50 | Final review, screenshots, handoff | Reviewer + you |

## Key decisions

| Decision | Why |
|---|---|
| React + Vite, not Next.js | No server rendering is needed; the API is FastAPI. Keeps the working v1 UI and tests. |
| Lightweight Charts v5 | Small, fast canvas charts made for trading UIs. Price lines give axis labels without overlap problems. Apache 2.0 licence: keep the default TradingView attribution logo on. |
| GEX profile as a series primitive | Bars are drawn in the chart's own price coordinates, so they stay aligned on zoom and scroll. |
| Golden files for the Python port | The v1 engine was already checked independently. Matching it number for number is the fastest proof that the port is right. |
| Same JSON shape as v1 | The existing UI components keep working; only the data source changes. |
| Visibility stays UI state | Toggles never trigger a recalculation. |
