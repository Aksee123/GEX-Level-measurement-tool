# B6: Integration, run scripts, end-to-end check, docs

**Wave B.** Start only after B1 to B5 are merged. Time box 30 minutes. Branch `b6-integration`.

## You own

`frontend/src/main.tsx`, the chart and data wiring in `frontend/src/App.tsx` (+ its tests), removal of `frontend/src/ui/components/LevelChart.tsx` and anything only it used, root `scripts/dev.sh` and `scripts/dev.ps1`, `README.md`, `docs/HANDOFF.md`, `docs/assumptions.md`.

## Tasks

1. `main.tsx`: by default `createHttpSnapshotService()` and `createHttpMarketData()`; with `?mock=1` the mock service and `createMockMarketData()`.
2. `App` takes `marketData: MarketDataService`. After a snapshot loads with `status: "ok"`, fetch candles with `scale = result.basis.basis !== null ? "futures" : "index"`. Show a small loading state in the chart area; `null` means "No candles for this session". Ignore stale responses when the user switches quickly.
3. Replace `LevelChart` with `PriceChart` (props in B4's file). Wire `visibility`, `activeId`, `onHover`, `onSelect`, `theme` from `useTheme()`. Add a "GEX profile on chart" checkbox in the series section (default on). Delete `LevelChart.tsx` and its now-unused helpers.
4. `scripts/dev.sh` (macOS/Linux) and `scripts/dev.ps1` (Windows PowerShell): create the venv if missing, install, start uvicorn on 8000 and Vite on 5173, stop both on Ctrl+C.
5. End-to-end check with both servers running: `curl` every endpoint in `docs/API.md` (write them as `scripts/smoke.sh`), then open the app and check all 4 sessions, both themes, toggles, profile on/off, stale and missing basis. Save 4 screenshots to `docs/screenshots/` (SPX normal dark, SPX normal light, SPX stale basis, NDX missing basis).
6. Docs: README (what it is, SYNTHETIC notice, stack, run steps for macOS and Windows, screenshots), `docs/HANDOFF.md` (add a v2 section: what changed, parity evidence, test counts backend and frontend, limitations, open client questions), `docs/assumptions.md` (add candles and the API).

## Done when

Backend `pytest -q` (no skips left) and `ruff check .`, frontend `npm run typecheck && npm test && npm run build`, both servers run with one command, PR `B6: integrate Python API and price chart` open.
