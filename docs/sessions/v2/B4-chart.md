# B4: Price chart (Lightweight Charts v5) and HTTP client

Wave A, parallel with B1, B2, B3, B5. Time box 75 minutes. Branch `b4-chart`. Work in `frontend/`.

## You own

`frontend/src/ui/chart/**`, `frontend/src/api/**`, `frontend/src/ui/mock/mockCandles.ts`, and a dev-only preview page: `frontend/chart-preview.html` + `frontend/src/ui/chart/preview.tsx` (open `http://localhost:5173/chart-preview.html`).

Read-only for you: `src/types.ts`, `src/ui/theme/palette.ts`, `src/ui/levels.ts`, `src/ui/format.ts`, `src/ui/visibility.ts`, `src/ui/mock/mockService.ts`. Do **not** edit `App.tsx` or `main.tsx` (B6 wires the chart in).

**lightweight-charts is 5.3.0.** Check every API name against `node_modules/lightweight-charts/dist/typings.d.ts`. v5 rules: `chart.addSeries(CandlestickSeries, opts)`, `series.createPriceLine(...)` / `series.removePriceLine(line)`, primitives via `series.attachPrimitive(p)`, renderer type `IPrimitivePaneRenderer`, `CanvasRenderingTarget2D` comes from `fancy-canvas`, times are UTC **seconds**, create the chart once in `useEffect` and `chart.remove()` on cleanup, `autoSize: true`. Keep the default TradingView attribution logo (licence).

## 1. HTTP client (`src/api/httpService.ts`)

- `createHttpSnapshotService(baseUrl = ""): SnapshotService`: `GET /api/snapshots`; `GET /api/snapshots/{u}/{d}` returns a `SnapshotResult` body for **every** status code (see `docs/API.md`), so parse the body when it has `status`; network error or non-JSON becomes a `SnapshotResultError` with `LOAD_FAILED`.
- `createHttpMarketData(baseUrl = ""): MarketDataService`: 200 gives `CandleSeries`, 404 gives `null`, anything else throws.
- Tests with a fake `fetch` for each case.

## 2. Mock candles (`src/ui/mock/mockCandles.ts`)

`createMockMarketData(): MarketDataService`, deterministic, priced around the mock results in `mockService.ts` (read them), `synthetic: true`, `source` says MOCK.

## 3. `PriceChart` (`src/ui/chart/PriceChart.tsx`)

```ts
export interface PriceChartProps {
  result: SnapshotResultOk;
  candles: CandleSeries | null;      // null: draw levels only and show "No candles for this session"
  visibility: Visibility;            // from src/ui/visibility.ts, use isVisible()
  showProfile: boolean;              // GEX histogram on the chart
  theme: ThemeName;
  activeId: string | null;           // highlighted level
  onHover(id: string | null): void;
  onSelect(id: string): void;
}
```

1. Candles from `candles.candles`. Chart colours from `PALETTES[theme]`; on theme change call `applyOptions` / `series.applyOptions`, never recreate the chart.
2. **Levels as price lines.** Price = `displayPrice(level, result)` from `src/ui/levels.ts`. One line per visible level; when visibility changes, **add or remove only the lines that changed** (keep a `Map<id, IPriceLine>`). Style: top levels solid, width 1, colour by sign; gamma flip dashed, flip colour; call wall width 2, wall colour; active level width 2. `title`: `#1 +$8.20B`, `FLIP`, `CALL WALL` (use `format.ts`). `axisLabelVisible: true`. Add a thin dotted reference-close line (`referencePrice(result)`, title `REF`).
3. **Autoscale** must include the visible levels: `autoscaleInfoProvider` that merges the candle range with min/max of visible level prices plus 0.5% padding.
4. **GEX profile primitive** (`src/ui/chart/gexProfilePrimitive.ts`): horizontal bars at each ladder strike (price on the chart scale = strike + basis when the basis exists), drawn from the **right edge of the pane** leftward, length = `|netGex| / max|netGex| * 22%` of pane width, bar height about 70% of the pixel gap between neighbouring strikes (at least 1 px), `positiveFill` / `negativeFill`. Use `series.priceToCoordinate`. Skip bars outside the pane. `zOrder: "bottom"`. Hidden when `showProfile` is false.
5. **Hover without DOM labels:** `subscribeCrosshairMove` gives the cursor y; convert with `coordinateToPrice`; the nearest visible level within 6 px is hovered (`onHover(id)`), else `onHover(null)`. `subscribeClick` calls `onSelect` for a hovered level. This removes the v1 SVG label-overlap bug completely.
6. Time axis in New York time with `localization.timeFormatter` and `timeScale.tickMarkFormatter` using `Intl.DateTimeFormat(..., { timeZone: "America/New_York" })`. Show sessions with `fitContent()` on new data.
7. A small legend in the top-left of the chart (HTML over the chart, not inside the canvas): symbol, scale (`ES futures` or `SPX index, basis missing`), `SYNTHETIC`.

Keep pure logic in `src/ui/chart/chartModel.ts` and test it: `levelLineSpecs(result, visibility, palette, activeId)`, `diffLines(prevIds, nextSpecs)`, `profileBars(ladder, basis, ...)`, `autoscaleRange(...)`, `nearestLevel(...)`.

## Tests (required)

- pure functions above, with hand-made inputs
- `PriceChart` with `vi.mock("lightweight-charts", ...)` (canvas does not exist in jsdom): toggling **one** level calls `removePriceLine` exactly once and `createPriceLine` zero times; switching theme calls `applyOptions` and does not call `createChart` again; unmount calls `chart.remove()`
- HTTP client cases

## Done when

`npm run typecheck && npm test` pass, `chart-preview.html` shows the mock data in both themes, PR `B4: lightweight-charts price chart and HTTP client` open with two screenshots (dark and light) from the preview page.
