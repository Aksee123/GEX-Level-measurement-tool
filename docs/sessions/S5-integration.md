# S5: Integration, real service, end-to-end checks, handoff

**Wave 2.** Start only after S1, S2, S3 and S4 are merged into `main`. Time box: 60 minutes. Branch: `s5-integration`.

## You own

- `src/services/**`
- `tests/integration/**`
- `src/main.tsx` (only to swap in the real service)
- `README.md`, `docs/assumptions.md`, `docs/HANDOFF.md`

If you find a bug in another session's file, **do not fix it silently**. Fix it only if it is small and blocks you, and list it under "Cross-owner fixes" in the PR. Otherwise list it as an open issue.

## Task 1: `buildSnapshotResult(snapshot, cfg, computedAt)`

Pure pipeline. `computedAt` is passed in (no `Date.now()` here).

1. `ladder = aggregateByStrike(records, cfg)`, `byExpiration = aggregateByExpiration(records, cfg)`
2. `topLevels = rankTopLevels(ladder, cfg)`
3. `callWall = findCallWall(ladder, cfg)`
4. `gammaFlip = computeGammaFlip(records, meta, cfg)`
5. `basis = computeBasis(meta, futures, cfg)`
6. `levels`:
   - one `top_gex` per ranked level: `id: "top_gex:<strike>"`, `label: "#<rank> <strike>"`, `exposure: netGex`, `rank`
   - `gamma_flip` when `gammaFlip.selected !== null`: `id: "gamma_flip"`, `exposure: null`
   - `call_wall` when not null: `id: "call_wall"`, `exposure: callWall.value`
   - `mappedPrice = mapToFutures(sourcePrice, basis)` for all
   - sort by `sourcePrice` ascending
7. `metadata`: fill every field from `cfg` and the snapshot. `warnings` collects: synthetic data notice, rejected row count, basis warnings, flip `excludedRecords` count, flip status when not found, multiple crossings note.
8. `validation`: accepted, rejected, issues.

## Task 2: `createSnapshotService(cfg, fetchFn)`

- `listSnapshots()` passes through to S1.
- `getSnapshotResult(u, date)`: unsupported underlying: `UNSUPPORTED_SYMBOL`. Load (map `SnapshotLoadError` codes), validate (map fatal codes), build with `new Date().toISOString()`. Any unexpected exception becomes `LOAD_FAILED` with the message. Never throws.

## Task 3: wire the UI

`src/main.tsx`: use `createSnapshotService()` by default. Keep the mock reachable with `?mock=1` in the URL.

## Task 4: end-to-end tests (`tests/integration/`)

Use a `fetchFn` that reads files from `public/` with `node:fs`. For **every** fixture in `public/fixtures/index.json`:

- result is `ok` (or the expected error), never throws
- ladder ascending by strike; `levels.length <= topN + 2`
- top levels keep their sign; ranks are 1..N with no gaps
- for every level: `basis.status === "missing"` implies `mappedPrice === null`, else `mappedPrice === sourcePrice + basis.basis`
- `gammaFlip.selected` (when found) lies inside the grid
- **consistency check:** the flip `profile` value at the grid point equal to spot is close (relative 1e-6, after removing excluded records) to the sum of `ladder[].netGex`. This proves the static engine (S2) and the reprice (S3) agree, because S1 built gamma with the same Black-Scholes inputs.
- **independent check:** recompute total net GEX straight from the raw JSON rows with a few lines of code in the test (not using S2 functions) and compare with the ladder sum.
- deterministic: two runs give equal results except `computedAt`
- scenario checks: `SPX_2026-12-01` has `rejected === 6` and `basis.status === "stale"`; `NDX_2026-12-01` has `basis.status === "missing"`

Also run `npm run build` and fix anything that breaks the production build.

## Task 5: docs and handoff

- `README.md`: what it is (one paragraph), **SYNTHETIC DATA** notice at the top, run steps (`npm ci`, `npm run fixtures`, `npm run dev`, `npm test`), screenshot placeholders, folder map, link to the docs.
- `docs/assumptions.md`: every prototype default from the plan (snapshot, top 10, ladder, flip, wall, expirations, toggles, refresh, missing data, layout) and where it lives in `MethodologyConfig`.
- `docs/HANDOFF.md`: files changed by all sessions (use `git log --stat`), completed features vs the 11 acceptance criteria (table with status and evidence), data source, assumptions, test count, limitations, run instructions, and the **unresolved client decisions** from `docs/open-questions.md`. Leave a "Time log" table for the reviewer to fill.

## Done when

- `npm run typecheck && npm test && npm run build` pass.
- `npm run dev` shows real (synthetic) fixture data, and `?mock=1` still shows the mock.
- PR `S5: integration, e2e checks, handoff docs` is open.
