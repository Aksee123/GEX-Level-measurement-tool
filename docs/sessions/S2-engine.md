# S2: GEX engine (exposure, aggregation, ranking, call wall)

Wave 1, runs in parallel with S1, S3, S4. Time box: 90 minutes. Branch: `s2-engine`.

## You own

- `src/gex/aggregation.ts`, `src/gex/ranking.ts`, `src/gex/callWall.ts` and their `*.test.ts`
- Section `## S2: Exposure, aggregation, ranking, call wall` in `docs/calculation-methodology.md` (edit only inside your section)

Do not edit `src/gex/formula.ts` or `src/gex/blackScholes.ts`: import from them.

## Task 1: `aggregateByStrike(records, cfg): StrikeExposure[]`

For each record: `magnitude = gexPerOnePct(r.gamma, r.openInterest, r.multiplier, r.underlyingPrice)`.

Per strike, over all expirations:

- `callGex` = sum of call magnitudes (>= 0)
- `putGex` = sum of put magnitudes (>= 0)
- `netGex` = `cfg.sign.call * callGex + cfg.sign.put * putGex`
- `totalAbsoluteGex` = `callGex + putGex`
- `callOpenInterest`, `putOpenInterest` = sums of OI

Return ascending by strike. Skip (do not crash on) a record whose magnitude is `NaN`; validation should already prevent this, but be defensive and do not count it.

## Task 2: `aggregateByExpiration(records, cfg): ExpirationExposure[]`

Same sums grouped by expiration, ascending by date. Used for diagnostics.

## Task 3: `rankTopLevels(ladder, cfg): RankedLevel[]`

1. Ignore strikes with `netGex === 0`.
2. Sort by `|netGex|` descending. Tie-break: larger `totalAbsoluteGex`, then lower strike. Must be deterministic.
3. Take `cfg.ranking.topN`. If fewer strikes exist, return what exists.
4. Assign `rank` 1..N in that order, keep the sign of `netGex`.
5. **Return sorted by strike ascending.** Rank order and price order are different things.

## Task 4: `findCallWall(ladder, cfg): CallWallResult | null`

- `call_gex`: strike with the largest `callGex`, `value` = that callGex.
- `call_oi`: strike with the largest `callOpenInterest`, `value` = that OI.
- Never combine the two. Tie: lower strike. All zero or empty ladder: `null`.

## Tests (required, expected values by hand)

Write each expected number with the arithmetic in a comment. Cover:

- single call; single put; call and put at the same strike
- multiple expirations at one strike
- zero OI
- different multipliers (100 vs 50)
- positive and negative net GEX
- a flipped sign convention via `withOverrides({ sign: { call: -1, put: 1, label: "test" } })`
- tied |net| values (tie-break works both levels)
- fewer than 10 strikes; `topN` = 3 via override
- ranking output is strike-sorted and rank is preserved
- call wall by gamma vs by OI giving **different** strikes on the same ladder
- call wall null on all-zero calls
- large values (1e12 range) keep precision with `toBeCloseTo` and a relative check

## Methodology doc

In your section of `docs/calculation-methodology.md`, write (simple English, short): the formula and units, the sign convention and why it is only an assumption, the ranking rule and tie-break, the call wall rule, and what changes if the client uses call OI.

## Done when

- No `notImplemented` left in your three files.
- `npm run typecheck && npm test` pass.
- PR `S2: GEX aggregation, ranking, call wall` is open with the template filled in.
