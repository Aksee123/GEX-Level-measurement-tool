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

_(S3 writes this section.)_
