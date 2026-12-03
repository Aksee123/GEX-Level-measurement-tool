# Handoff report

Four-hour trial prototype: end-of-day GEX levels from SPX options mapped to ES, and from NDX options mapped to NQ, with a gamma ladder and independent level toggles.

> **All data in this repo is SYNTHETIC.** It is not market data. The sign convention (calls +, puts -) is a modelling assumption. It does not show real dealer positioning.

## Run instructions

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
npm run typecheck && npm test && npm run build
```

The app runs at http://localhost:5173 and uses the real service on the synthetic fixtures. `?mock=1` switches to the S4 UI mock.

## Data source

- `public/fixtures/*.json` comes from `scripts/generate-fixtures.ts` (seeded and deterministic). Every file has `"synthetic": true` and a `source` that starts with `SYNTHETIC test data`.
- Each option row's gamma is Black-Scholes gamma at the snapshot (same inputs the flip reprice uses), so the static ladder and the reprice can be cross-checked.
- No vendor adapter exists yet. `src/data/adapters/csvOptions.ts` parses a CSV of option rows but is not wired to the UI.

| Snapshot | Rows (accepted / rejected) | Basis | Flip (index) | Call wall (index) |
|---|---|---|---|---|
| SPX 2026-12-02 normal | 4650 / 0 | ok, +35.00 (ESZ6) | 5995.37 | 6100 |
| SPX 2026-12-01 bad rows + stale futures | 4650 / 6 | stale, +35.00 (60 min skew) | 5988.40 | 6100 |
| NDX 2026-12-02 normal | 3690 / 0 | ok, +150.00 (NQZ6) | 20936.97 | 21000 |
| NDX 2026-12-01 missing futures | 3690 / 0 | missing (index scale only) | 20973.75 | 21075 |

Each snapshot yields 12 levels: top 10, flip and wall.

## Acceptance criteria

The trial plan's list of 11 criteria is not in the repo. This list was rebuilt from `docs/ARCHITECTURE.md` (goals 1 to 6) and the session briefs. **Reviewer: please check it against the client plan.**

| # | Criterion | Status | Evidence |
|---|---|---|---|
| 1 | Load a clearly labelled EOD snapshot (synthetic until a vendor is chosen) | Done | `fixtureSource.ts`, SYNTHETIC banner and badge; `tests/integration/pipeline.test.ts` "returns ok and is labelled synthetic" |
| 2 | Validate input and show what was rejected | Done | `validateSnapshot.ts` + tests; SPX 12-01 rejects 6 rows (integration scenario test); WarningStrip lists issues |
| 3 | GEX per strike with a documented formula and units | Done | `formula.ts`, `aggregation.ts`, `docs/calculation-methodology.md`; independent raw-JSON sum check in integration tests |
| 4 | Top 10 levels | Done | `ranking.ts` + tests; integration: ranks 1..N with no gaps, sign kept |
| 5 | Gamma flip (price-dependent, rule stated) | Done | `gammaFlip.ts` (BS reprice grid) + tests; integration: flip inside grid, profile at spot equals ladder sum (rel 1e-6) |
| 6 | Call wall | Done | `callWall.ts` + tests; Wall level and ladder WALL marker |
| 7 | SPX to ES and NDX to NQ mapping with a futures basis, only when it exists | Done | `futuresBasis.ts` + tests; integration: missing basis gives `mappedPrice === null`, otherwise `source + basis`; stale flagged |
| 8 | Price-axis level view | Done | `LevelChart.tsx`; labels never overlap (`LevelChart.test.tsx`); screenshots in `docs/screenshots/` |
| 9 | Gamma ladder on the right | Done | `GammaLadder.tsx`; `src/App.test.tsx` |
| 10 | One independent toggle per level | Done | `visibility.ts` + `visibility.test.ts`; `src/App.test.tsx` toggle tests |
| 11 | Honest states: missing data, errors, methodology and assumption labels | Done | Error codes `NOT_FOUND`, `LOAD_FAILED`, `INVALID_SNAPSHOT`, `NO_VALID_RECORDS`, `UNSUPPORTED_SYMBOL` (integration "error paths never throw"); MethodologyPanel; sign convention labelled as an assumption |

## Assumptions

See [assumptions.md](assumptions.md) for every prototype default and where it lives in `MethodologyConfig`. The main ones: GEX = `gamma x OI x 100 x S^2 x 0.01` (USD per 1% move); calls +, puts - (assumed); top 10 by absolute net GEX; wall = largest call GEX; flip = BS reprice on spot ±15% at 0.25% steps, nearest crossing to spot; additive basis, stale after 30 min skew; all expirations.

## Tests

`npm test`: **263 tests in 17 files**, all passing. `npm run typecheck` and `npm run build` pass.

| Area | Files |
|---|---|
| Data (S1) | `validateSnapshot.test.ts`, `fixtureSource.test.ts`, `csvOptions.test.ts`, `generateSnapshot.test.ts` |
| Engine (S2) | `aggregation.test.ts`, `ranking.test.ts`, `callWall.test.ts` |
| Flip + mapping (S3) | `gammaFlip.test.ts`, `futuresBasis.test.ts` |
| Foundation | `formula.test.ts`, `blackScholes.test.ts` |
| UI (S4) | `App.test.tsx`, `format.test.ts`, `visibility.test.ts`, `mockService.test.ts` |
| Integration (S5) | `tests/integration/pipeline.test.ts` (42 tests: every fixture end to end, S2 vs S3 consistency, independent raw sum, determinism, scenarios, error paths), `LevelChart.test.tsx` (label collision) |

## Files changed by session

From `git log --stat main` plus this PR.

| Session | Files |
|---|---|
| Foundation (reviewer) | `CLAUDE.md`, `docs/ARCHITECTURE.md`, `docs/sessions/*`, `docs/open-questions.md`, `src/types.ts`, `src/config/methodology.ts`, `src/gex/formula.ts`, `src/gex/blackScholes.ts` (+ tests), stubs, `package.json`, `tsconfig.json`, `vite.config.ts`, `.github/*`, `index.html` |
| S1 data | `src/data/**` (fixtureSource, csvOptions, validateSnapshot, synthetic generator + tests), `scripts/generate-fixtures.ts`, `public/fixtures/*` |
| S2 engine | `src/gex/aggregation.ts`, `ranking.ts`, `callWall.ts` (+ tests), its section of `docs/calculation-methodology.md` |
| S3 flip + mapping | `src/gex/gammaFlip.ts`, `src/mapping/futuresBasis.ts` (+ tests), its section of `docs/calculation-methodology.md` |
| S4 UI | `src/App.tsx`, `src/App.test.tsx`, `src/main.tsx`, `src/styles.css`, `src/ui/**` |
| S5 integration | `src/services/snapshotService.ts`, `src/main.tsx`, `tests/integration/pipeline.test.ts`, `README.md`, `docs/assumptions.md`, `docs/HANDOFF.md`, `docs/screenshots/*`; Task 6 follow-ups: `src/ui/components/LevelChart.tsx` (+ new `LevelChart.test.tsx`), `src/ui/components/DataStatus.tsx`, `src/styles.css`, `index.html`, `scripts/generate-fixtures.ts` |

## Limitations

- **Synthetic data only.** No vendor adapter and no real EOD chain. The numbers show the method, not the market.
- The sign convention is an assumption. Open interest does not reveal who is long or short.
- The flip reprice keeps each option's IV fixed across the grid (sticky strike) and uses BS with continuous rates. There is no smile dynamics.
- The basis is one additive number at the snapshot. A stale basis is still applied, with a warning. There is no settlement-time or ratio mapping.
- `expirationUniverse` supports only `"all"`. There is no 0DTE exclusion or N-day window yet.
- No live refresh, history, export or persistence of toggle state across reloads.
- The layout is desktop only (`body { min-width: 1240px }`).
- Open UI issue (S4 file, not fixed here): the SYNTHETIC banner in `App.tsx` adds ". Not market data." after the source string, which already ends with "Not market data.". The result reads "...Not market data.. Not market data.". This is cosmetic.

## Unresolved client decisions

From [open-questions.md](open-questions.md). Each one is a config or adapter change, not a rewrite.

| # | Decision | Trial default | Change in |
|---|---|---|---|
| 1 | Data provider and what it delivers (OI, gamma or IV, underlying prices, history) | Synthetic fixtures | New adapter next to `fixtureSource.ts` |
| 2 | GEX convention: this formula, or a dealer-positioning assumption | `gamma x OI x mult x S^2 x 0.01`, calls +, puts - | `gexFormula`, `sign` |
| 3 | Futures mapping: which timestamp, or a fixed or ratio adjustment | Additive basis at the snapshot, stale after 30 min | `futuresMapping` |
| 4 | Standalone app, or must it fit an existing repo, stack or chart library | Standalone Vite + React + TS | n/a |
| 5 | Trial data from the client (sample or historical) | Synthetic fixtures | `public/fixtures/` |
| 6 | Call wall definition | Largest call-side GEX | `callWall.method` |
| 7 | Top 10 definition | Top 10 by absolute net GEX | `ranking` |
| 8 | Gamma flip: one level (which rule) or all crossings | All computed, nearest to spot shown | `gammaFlip.selection` |
| 9 | Expirations: all, exclude 0DTE, or up to N days | All | `expirationUniverse` |
| 10 | Vendor gamma units: per share or per contract | Per share, per 1 point | `gammaUnits` |

## Time log

For the reviewer to fill.

| Phase | Planned | Actual | Notes |
|---|---|---|---|
| Foundation | 0:25 | | |
| Wave 1 (S1 to S4 in parallel) | 1:35 | | |
| Wave 1 review and merge | 0:30 | | |
| Wave 2 (S5) | 1:00 | | |
| Final review, smoke test, demo | 0:30 | | |
| **Total** | **4:00** | | |
