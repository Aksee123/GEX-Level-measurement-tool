# Open client questions

These decide real behaviour. Until the client answers, the prototype uses the defaults in `src/config/methodology.ts` and says so in the UI.

| # | Question | Trial default | Where to change it |
|---|---|---|---|
| 1 | Data provider: which options API or vendor, and do we get historical EOD chains with OI, gamma or IV, and underlying prices? | Synthetic fixtures, clearly labelled | New adapter next to `src/data/adapters/fixtureSource.ts` |
| 2 | GEX convention: existing formula or dealer-positioning assumption? | `gamma x OI x multiplier x S^2 x 0.01`, calls positive, puts negative | `gexFormula`, `sign` |
| 3 | Futures mapping: basis at which timestamp (settlement, 16:00 close, other) or a fixed or ratio adjustment? | Additive basis at the snapshot time, stale after 30 min skew | `futuresMapping` |
| 4 | Existing application: standalone or must it fit a repo? Stack and chart library? | Standalone Vite + React + TS | n/a |
| 5 | Trial data: sample or historical data from the client? | Synthetic fixtures | `public/fixtures/` |
| 6 | Call wall: largest call-side GEX, largest call OI, or other? | Largest call-side GEX | `callWall.method` (`call_gex` or `call_oi`) |
| 7 | Top 10: largest absolute net GEX, or 10 positive plus 10 negative, or other? | Top 10 by absolute net GEX | `ranking` |
| 8 | Gamma flip: one level (which rule when several) or all crossings? | All crossings computed, nearest to spot shown | `gammaFlip.selection` |
| 9 | Expirations: all, or exclude 0DTE, or only up to N days? | All expirations in the snapshot | `expirationUniverse` |
| 10 | Is gamma from the vendor per share or per contract? | Per share, per 1 point | `gammaUnits` |
