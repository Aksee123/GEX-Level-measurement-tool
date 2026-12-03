# Architecture

## Goal of the trial

Show a small, correct and honest prototype in four hours:

1. Load a clearly labelled EOD options snapshot (synthetic fixture until the client gives a data source).
2. Validate it and show what was rejected.
3. Compute GEX per strike with a documented formula.
4. Pick the top 10 levels, the gamma flip and the call wall.
5. Map index levels to ES or NQ with a futures basis, only when the basis exists.
6. Show a level view, a gamma ladder on the right, and one independent toggle per level.

## Data flow

```
public/fixtures/<UNDERLYING>_<DATE>.json        (S1: synthetic, labelled)
        |
        v
fixtureSource.loadSnapshotFile()                (S1)  -> unknown JSON
        |
        v
validateSnapshot()                              (S1)  -> ValidatedSnapshot | error code
        |
        v
buildSnapshotResult()                           (S5)  orchestrates the pure engine:
   aggregateByStrike / aggregateByExpiration    (S2)
   rankTopLevels                                (S2)
   findCallWall                                 (S2)
   computeGammaFlip                             (S3)  uses blackScholes.ts + formula.ts
   computeBasis / mapToFutures                  (S3)
        |
        v
SnapshotResult  (src/types.ts)
        |
        v
SnapshotService  ---->  React UI                (S4)
   createSnapshotService (S5, real)                App: header, level chart, ladder, toggles, details
   mockService           (S4, labelled MOCK)
```

The **only** thing the UI knows is the `SnapshotService` interface and the `SnapshotResult` type. This is why S4 can build the whole UI in parallel against a mock.

## Folder layout

```
src/
  types.ts                     shared contract (frozen)
  config/methodology.ts        every rule the client may define differently (frozen)
  gex/
    formula.ts                 GEX formula + sign (foundation)
    blackScholes.ts            BS gamma, time to expiry, ET expiry time (foundation)
    aggregation.ts             S2
    ranking.ts                 S2
    callWall.ts                S2
    gammaFlip.ts               S3
  mapping/futuresBasis.ts      S3
  data/
    adapters/fixtureSource.ts  S1
    adapters/csvOptions.ts     S1
    validation/validateSnapshot.ts  S1
  services/snapshotService.ts  S5
  ui/                          S4 (components, mock service, hooks)
  App.tsx, main.tsx            S4
scripts/generate-fixtures.ts   S1
public/fixtures/               S1 (generated JSON + index.json)
tests/integration/             S5
docs/                          see CLAUDE.md for owners
```

## Key decisions

| Decision | Why |
|---|---|
| One language (TypeScript) for engine and UI | No backend needed for an EOD snapshot. Fewer moving parts in four hours. |
| Synthetic fixtures with `synthetic: true` | No data vendor is confirmed yet. The UI shows a SYNTHETIC banner. |
| Gamma recomputed with Black-Scholes for the flip | A sign change in the static strike table is not the same as a price-dependent flip. We reprice on a grid and say so in the UI. |
| Visibility is UI state, not data | Toggles must not change calculations. Keyed by `GexLevel.id`. |
| No chart library | The plan says a clear price-axis view is enough for the trial. Plain SVG keeps the bundle small and avoids integration time. |
| Methodology in one config object | The client has open decisions (call wall, ranking, sign, basis). Each one is a config change, not a code change. |

## Waves and timeline (4 hour cap)

| Time | Work | Who |
|---|---|---|
| 0:00 to 0:25 | Foundation: scaffold, contract, stubs, CI, briefs | Reviewer (done) |
| 0:25 to 2:00 | **Wave 1, 4 sessions in parallel**: S1 data, S2 engine, S3 flip + mapping, S4 UI | Claude Code x4 |
| 2:00 to 2:30 | Review and merge wave 1 PRs (order: S2, S3, S1, S4) | Reviewer |
| 2:30 to 3:30 | **Wave 2**: S5 integration, real service, error states, docs, handoff | Claude Code x1 |
| 3:30 to 4:00 | Final review, smoke test, demo screenshots, handoff report | Reviewer + you |

At 3:30 feature work stops. No exceptions without written client approval.

## Merge order and why

1. **S2 engine** and **S3 flip + mapping** first: pure functions, no conflicts.
2. **S1 data**: brings the fixtures. After this, `npm run fixtures` works.
3. **S4 UI**: still uses its mock service, so it does not depend on the others.
4. **S5 integration** last: replaces the mock with the real service.

## What the reviewer checks on every PR

1. Only owned files changed. No edits to frozen files.
2. Signatures unchanged. `notImplemented` removed from finished functions.
3. CI green: typecheck, tests, build.
4. Test expected values are independent (hand math or a second method).
5. No invented data, no claim that OI shows dealer positioning.
6. Units and assumptions are written down.
