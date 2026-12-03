# B2: Gamma flip (numpy), futures basis, synthetic candles

Wave A, parallel with B1, B3, B4, B5. Time box 75 minutes. Branch `b2-flip-basis-candles`. Work in `backend/`.

## You own

`backend/gex_engine/gamma_flip.py`, `basis.py`, `candles.py`, and tests `backend/tests/test_gamma_flip.py`, `test_basis.py`, `test_candles.py`.

Import from the frozen files only (`models.py`, `config.py`, `formula.py`, `black_scholes.py`, `tests/parity.py`). For tests you need `OptionRecord`s from the fixtures: **write a tiny loader inside your test file** (read the JSON, skip rows that are obviously invalid, dedupe by (expiration, type, strike)). Do not import B1's validation.

## 1. `compute_gamma_flip` (port of `reference/ts-engine/src/gex/gammaFlip.ts`)

Match the TS behaviour exactly: grid `min + i*step` with the spot snap, exclusions (`T < min_time_to_expiry_years`, NaN T, missing or non-positive IV), statuses `found` / `none_in_range` / `unavailable` with the **same reason and selection-rule strings**, crossings with exact-zero handling, nearest-to-spot selection with the lower one on a tie.

Vectorize: build arrays `K, T, iv, oi, mult, sign` once, then `bs_gamma_np` over a `(grid, records)` broadcast, multiply by `oi * mult * P^2 * 0.01 * sign`, sum over records. Target under 50 ms for 4,650 records. Return `GammaFlipResult` (pydantic).

## 2. `compute_basis`, `map_to_futures` (port of `reference/ts-engine/src/mapping/futuresBasis.ts`)

Same statuses and the **same warning strings**. Skew in minutes from parsed ISO times.

## 3. `generate_candles` (new)

Synthetic regular-session 5-minute bars for the chart:

1. Sessions: the `sessions` weekdays ending on `trading_date` (skip Sat/Sun; holidays not modelled, say so in the docstring). Each session 09:30 to 16:00 `America/New_York` (`zoneinfo`), 78 bars, `time` = bar open in **UTC seconds**.
2. Randomness: `numpy.random.default_rng(seed)` only. The caller passes the seed (the API uses `zlib.crc32`). Never use Python's `hash()`.
3. Path: log random walk, 4 sub-steps per bar, daily volatility 0.9% for ES/SPX and 1.2% for NQ/NDX, a small random overnight gap between sessions. Then scale every price by `final_close / raw_last_close` so the **last close equals `final_close` exactly**.
4. Round to tick: 0.25 for ES and NQ, 0.01 for SPX and NDX. Keep `high >= max(open, close)` and `low <= min(open, close)` after rounding.
5. `synthetic=True`, `source = f"SYNTHETIC candles, generator v2, seed={seed}. Not market data."`, `interval="5m"`.

## Tests (required)

1. **Golden parity** for all 4 fixtures: `gammaFlip` vs `golden["gammaFlip"]`: `status`, `excludedRecords`, `grid` exact (rel 1e-12), `crossings` and `selected` rel 1e-7, `profile` prices rel 1e-12 and values with `abs_tol = 1e-9 * max(|profile|)`. `basis` vs `golden["basis"]` exact, including warnings.
2. Unit tests ported from `reference/ts-engine/src/gex/gammaFlip.test.ts` and `.../mapping/futuresBasis.test.ts` (two-option toy book checked with a separate bisection in the test, no crossing, all IV missing, near-expiry exclusion, two crossings, 29 vs 31 minute skew, symbol mismatch, unparsable timestamp, map keeps source unchanged).
3. Candles: 234 bars for 3 sessions; times strictly ascending and unique; every bar inside 09:30 to 15:55 New York time; last close equals `final_close`; OHLC consistent; prices on the tick grid; same seed gives identical output; different seed gives different output; a December date and a July date both start at the right UTC hour (DST).

## Done when

`pytest -q` and `ruff check .` pass, PR `B2: numpy gamma flip, basis, synthetic candles` open.
