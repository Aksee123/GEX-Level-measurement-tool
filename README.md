# GEX Levels and Gamma Ladder (trial prototype)

> **v2 in progress:** the engine is moving to Python + FastAPI (`backend/`) and the UI to `frontend/` with Lightweight Charts. Until B6 finishes, run the UI with `cd frontend && npm ci && npm run dev` (mock data). See `CLAUDE.md` and `docs/ARCHITECTURE.md`.


> **SYNTHETIC DATA.** Every snapshot in this repo is generated test data (`"synthetic": true`). It is **not market data**, and you should not trade on it. The app shows a SYNTHETIC banner on every screen. The sign convention (calls positive, puts negative) is a **modelling assumption**. It does not show real dealer positioning.

This app takes an end-of-day options snapshot for SPX or NDX and computes gamma exposure (GEX) per strike with a documented formula. From that it picks the top 10 levels by absolute net GEX, the gamma flip (Black-Scholes reprice on a price grid) and the call wall. It then maps each index level to ES or NQ with an additive futures basis, but only when a basis exists. You get a price-axis level view, a gamma ladder on the right, and one toggle per level. Everything runs in the browser and there is no backend. Each methodology choice a client might define differently sits in a single config object (`src/config/methodology.ts`).

## Run it

Node 22.

```bash
npm ci
```

```bash
npm run fixtures
```

```bash
npm run dev
```

```bash
npm test
```

`npm run fixtures` regenerates the synthetic files in `public/fixtures/`. The output is deterministic, so the committed files come out byte for byte the same. `npm run dev` serves the app at http://localhost:5173. It reads the real (synthetic) fixture data through the real service. Add `?mock=1` to the URL to use the hand-made UI mock instead.

Other checks: `npm run typecheck`, `npm run build`.

## Screenshots

SPX 2026-12-02, normal day (levels mapped to ES):

![SPX 2026-12-02 normal day](docs/screenshots/spx-2026-12-02-normal.png)

NDX 2026-12-01, futures basis missing (levels stay on the NDX index scale, mapped prices are n/a):

![NDX 2026-12-01 missing basis](docs/screenshots/ndx-2026-12-01-missing-basis.png)

## Fixtures

| Snapshot | Scenario |
|---|---|
| SPX 2026-12-02 | normal day |
| SPX 2026-12-01 | 6 bad rows rejected, futures 60 min older than the index (basis stale) |
| NDX 2026-12-02 | normal day |
| NDX 2026-12-01 | no futures observation (basis missing) |

## Folder map

```
src/
  types.ts                    shared contract
  config/methodology.ts       every client-definable rule (sign, top N, wall, flip grid, basis skew)
  data/                       fixture loader, CSV adapter, validation, synthetic generator
  gex/                        formula, Black-Scholes, aggregation, ranking, call wall, gamma flip
  mapping/futuresBasis.ts     index -> futures basis and mapping
  services/snapshotService.ts load -> validate -> engine -> SnapshotResult (real service)
  ui/                         components, mock service, view helpers
  App.tsx, main.tsx           app shell; main.tsx picks real or mock (?mock=1)
scripts/generate-fixtures.ts  writes public/fixtures/*.json
public/fixtures/              synthetic snapshots + index.json
tests/integration/            end-to-end checks over every fixture
docs/                         methodology, assumptions, open questions, handoff
```

## Docs

- [Calculation methodology](docs/calculation-methodology.md)
- [Assumptions and prototype defaults](docs/assumptions.md)
- [Open client questions](docs/open-questions.md)
- [Handoff report](docs/HANDOFF.md)
- [Architecture and wave plan](docs/ARCHITECTURE.md)
- Contributor rules: [CLAUDE.md](CLAUDE.md), session briefs in [docs/sessions/](docs/sessions/)
