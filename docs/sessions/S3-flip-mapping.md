# S3: Gamma flip and SPX to ES / NDX to NQ mapping

Wave 1, runs in parallel with S1, S2, S4. Time box: 90 minutes. Branch: `s3-flip-mapping`.

## You own

- `src/gex/gammaFlip.ts` and `src/gex/gammaFlip.test.ts`
- `src/mapping/**` (replace the stubs in `futuresBasis.ts`, add tests)
- Section `## S3: Gamma flip and futures mapping` in `docs/calculation-methodology.md` (only inside your section)

Do not edit `src/gex/formula.ts` or `src/gex/blackScholes.ts`: import `bsGamma`, `timeToExpiryYears`, `gexPerOnePct`, `applySign`. Do not import from S2 files (they are being written right now); the flip only needs the foundation helpers.

## Task 1: `computeGammaFlip(records, meta, cfg): GammaFlipResult`

This is a **price-dependent** flip, not a sign change in the static strike table. Say this in the doc.

1. Grid: `min = spot * (1 - rangeBelowPct)`, `max = spot * (1 + rangeAbovePct)`, `step = spot * stepPct`, where spot is `meta.underlyingPrice`. Build points as `min + i * step` (integer `i`, avoids float drift) up to and including `max` within a tiny tolerance. Spot itself must be a grid point when the range is a whole number of steps (true for the defaults: 0.15 / 0.0025 = 60).
2. Precompute per record: `T = timeToExpiryYears(meta.snapshotTime, r.expiration, cfg.expiryTimeET)`. Exclude a record (count it in `excludedRecords`) when `T < cfg.gammaFlip.minTimeToExpiryYears`, `T` is NaN, or `impliedVolatility` is missing or not > 0.
3. For each grid price `P`: `sum over records of applySign(gexPerOnePct(bsGamma(P, K, T, iv, meta.riskFreeRate, meta.dividendYield), oi, mult, P), type, cfg.sign)`. Store as `profile`.
4. Crossings: for adjacent points with opposite strict signs, linear interpolation of the zero. If a point is exactly 0, that price is a crossing (do not double count with its neighbours). Return all crossings ascending.
5. `selected`: crossing nearest to spot (`cfg.gammaFlip.selection = "nearest_to_spot"`). Tie: the lower one. Write the rule in `selectionRule`.
6. Status:
   - `"unavailable"` with a `reason` when there are no usable records (for example all IV missing). Empty profile is fine.
   - `"none_in_range"` when no crossing. `selected: null`.
   - `"found"` otherwise.
7. Performance: about 120 grid points x 4,000 records. Precompute everything that does not depend on `P`. Must run well under 200 ms.

## Task 2: `computeBasis(meta, futures, cfg)` and `mapToFutures(sourcePrice, basis)`

- `futures === null`, or price not finite: status `"missing"`, basis `null`, warning `"Futures reference missing: levels shown on the index scale only."`.
- Symbol must match `INSTRUMENT_MAP[meta.underlying]`. Mismatch: status `"missing"` with a warning (never map SPX levels with an NQ price).
- `basis = futures.price - meta.underlyingPrice`.
- Skew: `|t_futures - t_index|` in minutes. Above `cfg.futuresMapping.maxTimestampSkewMinutes`: status `"stale"`, keep the number, add a warning with the skew. Unparsable futures timestamp: `"stale"` with a warning.
- Otherwise `"ok"`.
- `mapToFutures`: `null` when status is `"missing"`, else `sourcePrice + basis`. It never changes the source price.

## Tests (required, expected values independent)

Gamma flip:

- A **two-option toy book** where you can find the flip by hand or with a separate brute-force bisection written inside the test (a different method from the grid). Example: one call and one put at different strikes with long expiry, check the found crossing is within one grid step of the bisection answer.
- No crossing: only calls (all positive) gives `none_in_range`.
- All IV missing gives `unavailable` and correct `excludedRecords`.
- Near-expiry exclusion works.
- Two crossings: both reported, nearest to spot selected.
- Grid contains spot for the defaults; profile length is 121.
- Profile value at spot equals the plain sum of `applySign(gexPerOnePct(bsGamma(spot,...)))` computed in the test.

Mapping:

- positive and negative basis; missing futures; symbol mismatch; 29 minute skew is ok and 31 minute skew is stale; unparsable timestamp; `mapToFutures` keeps source unchanged and returns null on missing.

## Methodology doc

In your section: the grid, the reprice model (Black-Scholes, same IV at every grid price, which is a simplification: no sticky-strike vs sticky-delta modelling), exclusions, multiple-crossing rule, the "no flip" state, and the basis method with the stale rule.

## Done when

- No `notImplemented` left in your files.
- `npm run typecheck && npm test` pass.
- PR `S3: gamma flip and futures basis mapping` is open with the template filled in.
