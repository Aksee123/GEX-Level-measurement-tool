# S4: UI (level view, gamma ladder, toggles, states)

Wave 1, runs in parallel with S1, S2, S3. Time box: 90 minutes. Branch: `s4-ui`.

## You own

- `src/App.tsx`, `src/main.tsx`, `src/styles.css`, everything under `src/ui/**`

You build against the `SnapshotService` interface and the `SnapshotResult` type in `src/types.ts` only. **Do not import** from `src/data`, `src/gex`, `src/mapping` or `src/services`: those are being written right now. Use a mock service.

## Wiring

- `App` takes one prop: `service: SnapshotService`.
- `src/ui/mock/mockService.ts` exports `createMockService(): SnapshotService`. Hand-written `SnapshotResult` objects, `metadata.synthetic: true` and `dataSource: "MOCK data for UI development only"`. Provide 4 mock dates so every state is visible:
  1. SPX normal (ladder of about 60 strikes, top 10, flip found, wall, basis ok)
  2. SPX with `basis.status: "stale"` and validation issues
  3. NDX with `basis.status: "missing"` (`mappedPrice: null` everywhere)
  4. NDX `status: "error"` with code `LOAD_FAILED`
  Add one variant where `gammaFlip.status` is `"none_in_range"`. Add a small artificial delay (300 ms) so the loading state is visible.
- `src/main.tsx` renders `<App service={createMockService()} />`. S5 will swap this later.

## Layout

```
+----------------------------------------------------------------------------------+
| Header: [SPX -> ES | NDX -> NQ]  [Date v]  DataStatus  "Methodology" button        |
| SYNTHETIC / MOCK banner (always when metadata.synthetic)                          |
| Warning strip (basis stale/missing, rejected rows, no flip)                       |
+-------------------------------+---------------------------------+----------------+
| Level toggles (left, narrow)  | Level chart (main, SVG)         | Gamma ladder   |
| [x] #1 6,000  +$1.2B          | vertical price axis (ES/NQ)     | (right panel)  |
| [x] #2 ...                    | horizontal line per visible lvl | strike | bars  |
| [x] Gamma flip 5,912          | reference close marker          | net/call/put   |
| [x] Call wall 6,100           |                                 | rank, markers  |
| [All] [None]                  |                                 |                |
| Series: [x] call  [x] put     |  Details panel on hover/click   |                |
+-------------------------------+---------------------------------+----------------+
```

## Components (suggested, under `src/ui/components/`)

1. **InstrumentSelector**: two buttons, SPX to ES and NDX to NQ.
2. **DateSelector**: dates from `listSnapshots()` filtered by underlying, newest first, shows the `note`.
3. **DataStatus**: loading, ok, error (with code and message), synthetic badge, snapshot time, source.
4. **MethodologyPanel**: shows every `CalculationMetadata` field (formula, units, sign convention, ranking, call wall method, flip method, expirations, futures contract, basis, mapping time, warnings).
5. **LevelChart** (SVG): y axis = futures price when basis is ok or stale; when basis is missing use the index price and show a clear label `"Basis missing: SPX index scale, not ES"`. Draw one horizontal line per **visible** level. Top levels colored by sign, gamma flip dashed, call wall thick. Label each line: rank or kind, mapped price, source price, exposure. Draw the reference close (`underlyingPrice` mapped by basis) as a neutral marker. Y range fits visible levels plus padding.
6. **GammaLadder** (right): one row per strike, by default only strikes within plus or minus 5% of spot with a "Show all strikes" toggle. Columns: strike (index), mapped price, rank, net GEX, call GEX, put GEX, markers (wall, nearest strike to flip, spot). A **zero-centred bar** for net GEX: positive to the right, negative to the left, same scale for all rows. Optional call and put series bars controlled by the series toggles. Units in the header: `"USD per 1% move"`.
7. **LevelToggles**: one checkbox per `GexLevel` (top 10, flip, wall), plus All and None. If the flip is not found, show a disabled row: `"No gamma flip found in range"` (or the `reason` when unavailable).
8. **DetailsPanel**: on hover or click of a level line or ladder row: strike, source level, mapped futures level, basis, exposure, rank, expiration aggregation (`"all expirations"`), snapshot timestamp.

## Behaviour rules

- Visibility is a `Record<string, boolean>` keyed by `GexLevel.id`, default true. **Toggling one id never changes another.** When the date or instrument changes, keep the saved value for ids that still exist (same flip, same wall, same `top_gex:<strike>`), default true for new ids.
- Positive and negative must differ by **color and by sign text** (`+$1.20B` / `-$850M`), not color alone.
- Number format: GEX as `$1.23B`, `$456M`, `$12.3K`; prices with 2 decimals and thousands separators.
- Handle: loading, `status: "error"` (show code and message, no chart), basis missing, basis stale, no flip, empty ladder.

## Look

Dark trading-desk style with a **warm palette**, no blue accents. CSS variables in `src/styles.css`, for example: background `#1b1815`, panel `#24201c`, border `#3a332c`, text `#ece4d8`, muted `#a39788`, positive `#8fb573`, negative `#d9774b`, flip `#e8c15a`, wall `#c9a0dc`, synthetic banner `#5a3d1e`. Monospace numbers (`font-variant-numeric: tabular-nums`). No emojis, no gradients, no AI-style decoration. Must work at 1280 px wide.

## Tests (required, `// @vitest-environment jsdom`, Testing Library)

- Toggling level A hides only A (B and C stay visible). Test with the SVG lines by `data-testid`.
- All and None work, and a later single toggle still works.
- Switching instrument calls `getSnapshotResult` with the other underlying and renders its data.
- Error result shows the code and no chart.
- Missing basis shows the index-scale label.
- No-flip shows the disabled no-flip row.
- Positive and negative ladder bars have different classes and sign text.
- Ladder rows are in strike order, and the rank column shows ranks that are not in strike order.

## Done when

- `npm run dev` shows the full UI with the mock service.
- `npm run typecheck && npm test` pass.
- PR `S4: level view, gamma ladder, toggles` is open with the template filled in and **two screenshots** (normal and missing basis) attached or described.
