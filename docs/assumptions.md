# Assumptions and prototype defaults

Every value here is a **prototype default** that the client has not approved. Methodology rules live in `MethodologyConfig` (`src/config/methodology.ts`, object `DEFAULT_METHODOLOGY`), so each one can be changed in config without touching calculation code. The few UI and data defaults that sit outside that object are marked *(not in config)*. The open decisions are listed in [open-questions.md](open-questions.md).

| Topic | Prototype default | Where it lives |
|---|---|---|
| **Snapshot** | One end-of-day snapshot per underlying and trading date, taken at the previous regular-session close, 16:00 ET (`snapshotTime` = `<date>T16:00:00-05:00`). Index price, rates and option rows all come from that snapshot. | `eodReferenceLabel`; snapshot time comes from the data file |
| **Data source** | Synthetic fixtures only (`"synthetic": true`, `source` says SYNTHETIC). No vendor is connected. | `public/fixtures/`, `src/data/adapters/fixtureSource.ts` *(not in config)* |
| **GEX formula** | `gamma x OI x multiplier x S^2 x 0.01` in USD per 1% move. Gamma is per share per index point. | `gexFormula`, `gexUnits`, `gammaUnits` |
| **Sign convention** | Calls +1, puts -1. This is a modelling assumption, **not observed dealer inventory**, and the UI and metadata label it that way. | `sign` |
| **Expirations** | All expirations in the snapshot are summed. 0DTE is not excluded from the static GEX. | `expirationUniverse: "all"` |
| **Expiry clock** | Options expire at 16:00 ET. This is used for time to expiry in the flip reprice. | `expiryTimeET` |
| **Top 10** | The 10 strikes with the largest absolute net GEX over all expirations. Both signs compete for the same 10 slots. | `ranking.topN`, `ranking.method` |
| **Call wall** | The strike with the largest call-side GEX (unsigned). `call_oi` (largest call OI) is also available. | `callWall.method` |
| **Gamma flip** | Black-Scholes reprice of every option at each grid price from spot -15% to +15%, step 0.25% of spot (121 points). Each sign change is linearly interpolated. All crossings are kept and the one nearest to spot is shown. Options within 1 hour of expiry, or without a usable IV, are excluded from the reprice and counted in a warning. | `gammaFlip.rangeBelowPct`, `rangeAbovePct`, `stepPct`, `selection`, `minTimeToExpiryYears` |
| **No flip in range** | No flip level is drawn. A warning gives the grid range. No value is made up. | `gammaFlip` range settings |
| **Futures mapping** | Additive basis: `futures price - index price`, observed at the snapshot. Every level is shifted by the same basis. The index level is never changed. | `futuresMapping.method` |
| **Stale basis** | The basis is still applied, but it is flagged stale (axis label and warning) when the futures and index timestamps differ by more than 30 minutes. | `futuresMapping.maxTimestampSkewMinutes` |
| **Missing basis** | No futures observation, or the wrong symbol: mapped prices are `null` and shown as n/a. The chart stays on the index scale and the axis title says so. | `src/mapping/futuresBasis.ts` (no setting needed) |
| **Missing IV / bad rows** | Rows that fail validation are rejected and listed with their row index. Missing or out-of-range IV keeps the row for static GEX but drops it from the flip reprice. | `src/data/validation/validateSnapshot.ts` *(not in config)* |
| **Ladder** | One row per strike. By default only strikes within ±5% of spot are shown, with a "Show all strikes" toggle. Net GEX is drawn as a zero-centred bar, and call and put bars are optional. | `LADDER_WINDOW` in `src/ui/components/GammaLadder.tsx` *(not in config)* |
| **Toggles** | One toggle per level (each top level, flip, wall), on by default. Visibility is UI state keyed by `GexLevel.id`, so it never changes any calculation. The saved value is kept across date and instrument changes for ids that still exist. | `src/ui/visibility.ts` *(not in config)* |
| **Refresh** | No live refresh. A snapshot is computed once when it is selected (`computedAt` is stored in metadata). EOD data only. | n/a |
| **Layout** | Header (instrument, session, status, Methodology) on one line at 1280 px and wider. Toggles on the left, the level chart and details in the centre, the gamma ladder on the right. Plain SVG, no chart library. | `src/App.tsx`, `src/styles.css` *(not in config)* |
| **Chart labels** | Lines are drawn at their true price. Labels are pushed apart so they never overlap, and a thin leader joins each moved label to its line. | `src/ui/components/LevelChart.tsx` *(not in config)* |
| **Multiplier** | 100 for SPX and NDX (file `defaultMultiplier`). A row may override it. | data file |
| **Rates** | Risk-free rate 4%, dividend yield 1.3% (SPX) and 0.7% (NDX), continuous compounding. Used only in the flip reprice. | data file (synthetic generator) |
