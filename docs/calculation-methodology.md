# Calculation methodology

GEX conventions vary between vendors and desks. This is a transparent, configurable baseline for the trial, not a universal standard. The client's or vendor's approved method takes precedence. Every rule below maps to a field in `src/config/methodology.ts`.

## Foundation: formula and units

`GEX = gamma x open_interest x multiplier x S^2 x 0.01` (`src/gex/formula.ts`)

- `gamma`: Black-Scholes gamma per share, per 1 index point.
- Result: US dollars of delta change for a 1% move in the underlying.
- If a vendor supplies gamma per contract or a precomputed GEX, this formula must not be applied as is.
- Sign: calls positive, puts negative. This is a modelling assumption. Open interest alone does not show whether dealers are long or short.

## S2: Exposure, aggregation, ranking, call wall

Code: `src/gex/aggregation.ts`, `src/gex/ranking.ts`, `src/gex/callWall.ts`.

**Exposure per option row.** `magnitude = gamma x open_interest x multiplier x S^2 x 0.01`, using the row's own `underlyingPrice` as S. The result is an unsigned number in US dollars per 1% move in the underlying (`cfg.gexUnits`). Example: gamma 0.01, OI 10, multiplier 100, S 100 gives 1,000.

**Per strike** (`aggregateByStrike`), summed over every expiration (`cfg.expirationUniverse = "all"`):

- `callGex`, `putGex`: sums of unsigned call and put magnitudes (always >= 0).
- `netGex = sign.call x callGex + sign.put x putGex` (`cfg.sign`). With the default this is `callGex - putGex`.
- `totalAbsoluteGex = callGex + putGex`.
- `callOpenInterest`, `putOpenInterest`: sums of contracts.
- Output is sorted by strike, ascending. A row whose magnitude is not a finite number is skipped (its OI is not counted either). Validation should already have rejected it.

`aggregateByExpiration` gives the same call, put and net sums per expiration date, for diagnostics.

**Sign convention is an assumption.** The default (calls +, puts -) pretends dealers are long calls and short puts. Open interest does not show who holds the position, so this is a modelling choice, not observed dealer inventory. Changing `cfg.sign` changes `netGex` and the ranking, but never `callGex`, `putGex` or the call wall.

**Ranking** (`rankTopLevels`, `cfg.ranking`):

1. Drop strikes with `netGex = 0`.
2. Sort by `|netGex|`, largest first.
3. Ties: larger `totalAbsoluteGex` first, then lower strike. The result never depends on input order.
4. Keep the first `topN` (default 10). If there are fewer strikes, return all of them.
5. `rank` 1 is the largest. The returned list is sorted by **strike**, so rank order and price order are not the same thing.

**Call wall** (`findCallWall`, `cfg.callWall.method`):

- `call_gex` (default): the strike with the largest `callGex`. `value` is in dollars per 1% move.
- `call_oi`: the strike with the largest `callOpenInterest`. `value` is in contracts.
- The two are never mixed. Ties go to the lower strike. If every value is 0 (or the ladder is empty), the result is `null` and no call wall is shown.

**If the client defines the call wall by call OI**, set `callWall.method = "call_oi"`. The wall then ignores gamma, so it usually sits further from spot: far out-of-the-money strikes often have large OI but little gamma. Tests show the two methods picking different strikes on the same data. Put OI and put GEX never affect the call wall.

## S3: Gamma flip and futures mapping

Code: `src/gex/gammaFlip.ts`, `src/mapping/futuresBasis.ts`. Config: `cfg.gammaFlip`, `cfg.futuresMapping`.

### Gamma flip: a price-dependent flip, not a strike-table sign change

The flip is the index price at which the **aggregate net GEX of the whole book, repriced at that price**, changes sign. It is **not** the strike where the static per-strike net GEX table changes sign. Those two can be far apart, because moving the price changes every option's gamma.

**Grid** (`cfg.gammaFlip`)

- `min = spot x (1 - rangeBelowPct)`, `max = spot x (1 + rangeAbovePct)`, `step = spot x stepPct`, where spot is the snapshot's index price.
- Points are built as `min + i x step` (integer `i`, so no floating drift), up to and including `max`.
- Defaults: +/-15% in 0.25% steps, which gives 121 points. Spot is exactly one of them.

**Reprice model**

At each grid price `P`, for every usable option:

`netGex(P) = sum of sign(type) x BS_gamma(P, K, T, IV, r, q) x OI x multiplier x P^2 x 0.01`

- `BS_gamma` is the Black-Scholes-Merton gamma from `src/gex/blackScholes.ts`. The formula and sign come from `src/gex/formula.ts` and `cfg.sign`.
- `T` is the time from the snapshot time to expiry, using ACT/365 and `cfg.expiryTimeET`. It is fixed: the grid is a "what if spot were P right now" view, not a forecast over time.
- **Simplification:** each option keeps its snapshot IV at every grid price. There is no sticky-strike vs sticky-delta modelling and no skew dynamics. A client vol model would change the profile.
- Open interest and the sign convention stay as they were. The sign is a modelling assumption, not observed dealer positioning.

**Exclusions**

A record is skipped, and counted in `excludedRecords`, when any of these holds:

- `T` cannot be computed, or `T < minTimeToExpiryYears` (default 1 hour; this also covers expired options). BS gamma blows up near `T = 0`.
- Implied volatility is missing or not greater than 0.
- Strike, OI or multiplier is not usable.

**Crossings**

- Between two adjacent grid points with strictly opposite signs, the zero is linearly interpolated.
- A grid point whose value is exactly 0 is itself a crossing, and its neighbours do not add a second one.
- Every crossing is returned in ascending order in `crossings`.

**Selection** (`cfg.gammaFlip.selection = "nearest_to_spot"`): the crossing closest to spot is `selected`. If two are equally close, the lower price wins. The rule text is stored in `selectionRule`.

**States**

| status | When | selected |
|---|---|---|
| `found` | At least one crossing in the grid | nearest to spot |
| `none_in_range` | The profile keeps one sign over the whole grid. The flip, if any, is outside +/-15%. | `null` |
| `unavailable` | No usable records (for example all IV missing), or an unusable spot. `reason` says why. | `null` |

No value is filled in when there is no flip.

**Performance:** values that do not depend on `P` (T, IV, sign) are computed once per record. On the synthetic fixtures (about 4,650 records x 121 points) it takes about 60 ms.

### Futures mapping: additive basis (`cfg.futuresMapping`)

- Pairs: SPX -> ES, NDX -> NQ (`INSTRUMENT_MAP`).
- `basis = futures price - index price`, both taken from the same snapshot file.
- `mapped level = index level + basis`. The index (source) level is never changed. The futures level is a separate field.
- One basis applies to every level of the snapshot. It is a level shift: no carry or term-structure adjustment per level.

| status | When | basis | Mapped levels |
|---|---|---|---|
| `ok` | Symbol matches, both timestamps parse, skew is at most `maxTimestampSkewMinutes` (default 30) | number | shown |
| `stale` | Skew is above the limit, or a timestamp cannot be parsed | number, with a warning that gives the skew | shown with the warning |
| `missing` | No futures reference, a non-finite price, or a symbol that does not match the underlying (for example an NQ price on SPX) | `null` | not shown (`mapToFutures` returns `null`). Warning: "Futures reference missing: levels shown on the index scale only." |

Skew is `|futures timestamp - index snapshot time|` in minutes. The limit is inclusive: 30 minutes is still `ok`.
