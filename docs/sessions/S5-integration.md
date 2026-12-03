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

## Task 6: reviewer follow-ups from wave 1 (do after Tasks 1 to 4)

For these items only, S5 may also edit `src/ui/components/LevelChart.tsx`, `src/ui/components/*.tsx` header layout, `src/styles.css`, `index.html` and `scripts/generate-fixtures.ts`.

1. **Label collision in `LevelChart`.** With the real fixtures the top strikes are only 5 points apart (SPX) or 25 points apart (NDX), and the call wall can share a strike with a top level. Lines can stay at their true price, but **labels must not overlap**: sort visible labels by y and push each one down so it is at least one label height below the previous one (simple greedy pass, then shift the whole group back up if it leaves the plot). When a label moves, draw a short thin leader from the label to its line. Also keep the "Ref close" label clear of level labels. Add a test with two levels 1 point apart: their label y positions differ by at least the label height.
2. **Header:** the Methodology button wraps to a second line at 1440 px. Keep the header on one line at 1280 px and wider.
3. **Favicon 404:** add a small inline SVG favicon in `index.html` (warm color, no emoji).
4. **Generator summary print** (`scripts/generate-fixtures.ts`): compute the printed net GEX from `validateSnapshot` records, so SPX 12-01 prints 19.827bn, not 18.801bn.
5. Take two screenshots with real fixture data (SPX 12-02 normal, NDX 12-01 missing basis) and put them in `docs/screenshots/` for the README.
