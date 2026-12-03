# Rules for every Claude Code session in this repo (v2)

End-of-day GEX levels: SPX options mapped to ES, NDX options mapped to NQ. v2 moves the calculation engine to **Python + FastAPI** and the chart to **TradingView Lightweight Charts**, with a new light/dark theme. Data is **synthetic** until the client names a vendor.

Several sessions work **in parallel**. Read these first, in this order:

1. `CLAUDE.md` (this file)
2. `docs/ARCHITECTURE.md`
3. `docs/API.md` (the HTTP contract between backend and frontend)
4. Your brief: `docs/sessions/v2/B<n>-*.md`
5. Contract files: `backend/gex_engine/models.py`, `backend/gex_engine/config.py`, `frontend/src/types.ts`, `frontend/src/ui/theme/palette.ts`

## Layout

```
backend/            Python 3.11+, FastAPI, numpy, pytest, ruff
  gex_engine/       pure calculation engine (no I/O, no clock, no FastAPI)
  app/              FastAPI service layer
  data/fixtures/    synthetic snapshots (JSON, generated in v1, do not edit)
  tests/            pytest; tests/golden = reference results to match
frontend/           Vite + React + TypeScript, lightweight-charts v5
reference/ts-engine v1 TypeScript engine. Read-only. It is the source of the golden files.
```

## Commands

Backend (macOS/Linux; on Windows use `.venv\Scripts\activate`):

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"
pytest -q            # tests
ruff check .         # lint
uvicorn app.main:app --reload --port 8000
```

Frontend:

```bash
cd frontend
npm ci
npm run typecheck && npm test
npm run dev          # http://localhost:5173, /api is proxied to :8000
npx playwright install chromium && npm run e2e   # end-to-end, starts both servers
```

## File ownership (most important rule)

Only edit files your brief says you own. Other sessions are editing the other files right now.

| Path | Owner |
|---|---|
| `backend/gex_engine/models.py`, `config.py`, `formula.py`, `black_scholes.py`, `_stub.py`, `backend/tests/parity.py`, `backend/tests/conftest.py`, `backend/tests/golden/**`, `backend/pyproject.toml`, `backend/data/**`, `frontend/src/types.ts`, `frontend/src/ui/theme/palette.ts`, `frontend/package.json`, `frontend/package-lock.json`, `frontend/vite.config.ts`, `frontend/tsconfig.json`, `.github/**`, `CLAUDE.md`, `docs/ARCHITECTURE.md`, `docs/API.md`, `docs/sessions/**`, `reference/**` | **Reviewer only. Frozen.** |
| `backend/gex_engine/validation.py`, `aggregation.py`, `ranking.py`, `call_wall.py`, `pipeline.py` and their tests | B1 engine core |
| `backend/gex_engine/gamma_flip.py`, `basis.py`, `candles.py` and their tests | B2 flip, basis, candles |
| `backend/app/**` and `backend/tests/test_api*.py` | B3 API |
| `frontend/src/ui/chart/**`, `frontend/src/api/**`, `frontend/src/ui/mock/mockCandles.ts` | B4 chart + HTTP client |
| `frontend/src/styles.css`, `frontend/src/ui/theme/**` (not `palette.ts`), `frontend/src/App.tsx`, `frontend/src/App.test.tsx`, `frontend/src/ui/components/**`, `frontend/index.html` | B5 theme + UI shell |
| `frontend/src/main.tsx`, wiring in `App.tsx`, `README.md`, `docs/HANDOFF.md`, `docs/assumptions.md`, root dev scripts | B6 integration (wave B only) |
| `frontend/e2e/**`, `backend/tests/test_qa_*.py`, `docs/QA-REPORT.md`, small listed bug fixes anywhere | B7 QA (runs alone, last) |

If you need a contract change, **do not edit the frozen file**. Work around it locally and describe the change under "Contract changes requested" in the PR. Do not install packages; ask in the PR.

## Coding rules

1. `gex_engine` is **pure**: no file or network I/O, no `datetime.now()`, no FastAPI imports. Times come in as parameters.
2. Keep every signature from the stub you replace. Remove the `not_implemented` call.
3. Every client-definable rule comes from `MethodologyConfig`. No magic numbers in engine code.
4. Python: type hints everywhere, `ruff check .` clean, tests in `backend/tests/` named `test_<module>.py`.
5. TypeScript: strict, no `any`, no `@ts-ignore`. Tests next to code. UI tests start with `// @vitest-environment jsdom`.
6. Expected values in tests are computed independently (hand math or golden files). Never paste the function's own output into a test.

## Data honesty rules (non-negotiable)

1. Never invent market data. Fixtures and candles are synthetic and must say so (`synthetic: true`, and a `source` text that says it is not market data). The UI shows this on every screen.
2. Never say open interest shows real dealer positioning. The sign convention is a labelled modelling assumption.
3. Missing data gets an explicit state, never a made-up number.
4. Never commit credentials or client data. The repo is public.

## Git and PR workflow

1. Branch from fresh `main`. Names: `b1-engine-core`, `b2-flip-basis-candles`, `b3-api`, `b4-chart`, `b5-theme`, `b6-integration`, `b7-qa`.
2. Before the PR: backend `pytest -q && ruff check .`, frontend `npm run typecheck && npm test`, for whatever side you touched.
3. Push only your branch: `git push -u origin <branch>`. Never push to `main`.
4. Open one PR to `main` with `gh pr create`, template filled in. Do not merge it. The reviewer merges.

## Time box

Wave A sessions: about **75 minutes**. If time runs out, open the PR with what works and list what is missing.
