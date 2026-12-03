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

The 11 trial acceptance criteria from the client development plan (section 10), checked by the reviewer.

| # | Criterion (client plan) | Status | Evidence |
|---|---|---|---|
| 1 | Loads a clearly identified EOD snapshot or labelled fixture | Done | `fixtureSource.ts`; SYNTHETIC banner, badge and source in the header; integration test "labelled synthetic" |
| 2 | Required fields are validated and missing data is surfaced | Done | `validateSnapshot.ts` (header, row and futures checks); SPX 12-01 rejects 6 rows; warning strip with an expandable list of every issue |
| 3 | GEX is calculated and aggregated by strike using a documented formula | Done | `formula.ts`, `aggregation.ts`, `docs/calculation-methodology.md`; reviewer matched every fixture with independent Python code to 4 decimals |
| 4 | Top 10 levels follow a documented ranking rule | Done | `ranking.ts` (absolute net GEX, deterministic tie-break, rank kept separate from price order); matched independently on all fixtures |
| 5 | Positive and negative exposure are visually distinct | Done | Ladder and chart use colour **and** +/- text; zero-centred ladder bars; UI test |
| 6 | Gamma flip is calculated when a valid crossing exists, otherwise an explicit no-crossing state | Done | `gammaFlip.ts` (Black-Scholes reprice grid); within 0.01 to 0.26 pt of an independent bisection; `none_in_range` and `unavailable` states with UI text |
| 7 | Call wall is identified using a stated method | Done | `callWall.ts`; `call_gex` default, `call_oi` by config; method shown in the Methodology panel |
| 8 | Levels are mapped to ES/NQ only when the required futures basis is available | Done | `futuresBasis.ts`; missing basis gives `mappedPrice: null` and an index-scale chart label; stale basis (over 30 min skew) is applied with a warning |
| 9 | Each level can be toggled independently | Done | `visibility.ts`; UI tests; browser check: hiding one level removes exactly one line |
| 10 | Data source, timestamp, units and assumptions are visible | Done | Header (source, snapshot time), ladder units line, Methodology panel, `docs/assumptions.md` |
| 11 | Work is handed off within the four-hour cap | Done | About 1 hour of wall-clock time, see the time log below |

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

Wall-clock times (UTC) from the GitHub PR history, 3 Dec 2026. Wave 1 sessions ran in parallel.

| Phase | Planned | Actual | Notes |
|---|---|---|---|
| Foundation (PR #1) | 0:25 | 0:12 | Scaffold, contract, stubs, CI, briefs; merged 09:44 |
| Wave 1 (S1 to S4 in parallel, PRs #2 to #5) | 1:35 | 0:23 | S1 45 min, S2 20 min, S3 35 min, S4 35 min of session time |
| Wave 1 review and merge | 0:30 | 0:07 | Independent Python checks of engine output, browser check of UI; all merged by 10:14 |
| Wave 2 (S5, PR #6) | 1:00 | 0:11 | PR opened 10:25 |
| Final review, fixes, handoff (PR #7) | 0:30 | 0:10 | Banner and warning duplicates, this table |
| **Total** | **4:00** | **about 1:05** | Well inside the cap; no work past the trial scope |
