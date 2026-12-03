# S1: Data layer, validation and synthetic fixtures

Wave 1, runs in parallel with S2, S3, S4. Time box: 90 minutes. Branch: `s1-data`.

## You own

- `src/data/**` (replace the stubs in `fixtureSource.ts`, `csvOptions.ts`, `validation/validateSnapshot.ts`, add tests)
- `scripts/generate-fixtures.ts`
- `public/fixtures/**` (generated JSON + `index.json`)
- `tests/fixtures/**` (small hand-made JSON files for tests, if useful)

Do not touch anything else. `src/gex/blackScholes.ts` already exists: import from it, do not edit it.

## Task 1: Synthetic fixture generator (`npm run fixtures`)

`scripts/generate-fixtures.ts` writes `public/fixtures/<UNDERLYING>_<DATE>.json` files that match `SnapshotFile` in `src/types.ts`, plus `public/fixtures/index.json` (`SnapshotIndexEntry[]`).

Rules:

1. **Deterministic.** Use a small seeded PRNG (for example mulberry32). Same seed gives byte-identical files. Write the seed into `source`.
2. **Clearly synthetic.** `"synthetic": true` and `source: "SYNTHETIC test data, generator v1, seed=<n>. Not market data."`. Use round reference prices so nobody mistakes them for real closes: SPX `6000.00`, NDX `21000.00`.
3. **Gamma from Black-Scholes.** Compute every row's gamma with `bsGamma(S, K, T, iv, r, q)` and `timeToExpiryYears(snapshotTime, expiration)` from `src/gex/blackScholes.ts`. Gamma is per share, per 1 point. Store IV in the row. This makes the static GEX and the S3 reprice consistent, which S5 will check.
4. **Snapshot time:** `<tradingDate>T16:00:00-05:00`. Rates: `riskFreeRate 0.04`, `dividendYield 0.013` (SPX) and `0.007` (NDX). `defaultMultiplier 100`.
5. **Expirations** (all after the trading date): the next 5 weekdays, weekly Fridays for 6 weeks, monthly third Fridays for 6 months. Skip duplicates.
6. **Strikes:** SPX every 5 points within 3% of spot, every 25 out to 20%. NDX every 25 within 3%, every 100 out to 20%.
7. **IV:** a simple smile with put skew, for example `iv = 0.14 + 0.35 * max(0, ln(S/K)) + 0.05 * max(0, ln(K/S))`, plus a small term-structure bump, clamped to `[0.08, 0.80]`.
8. **Open interest:** integer, bigger near spot, extra weight on round strikes (multiples of 100 and 250 for SPX, 500 and 1000 for NDX), puts heavier below spot, calls heavier above. Some rows with OI 0 are fine.
9. **Futures:** ES contract `ESZ6`, NQ contract `NQZ6`, prices `6035.00` and `21150.00`, timestamp equal to `snapshotTime`.
10. Keep each file under about 1.5 MB.

Generate exactly these four scenarios (the UI uses them to demo every state):

| File | Scenario | `note` in index |
|---|---|---|
| `SPX_2026-12-02.json` | normal | `normal day` |
| `SPX_2026-12-01.json` | 6 bad rows mixed in (gamma null, negative OI, expiration `"12/18/2026"`, optionType `"X"`, strike 0, a duplicate row) **and** futures timestamp 60 minutes before the snapshot | `bad rows + stale futures` |
| `NDX_2026-12-02.json` | normal | `normal day` |
| `NDX_2026-12-01.json` | `futures: null` | `missing futures basis` |

After generating, print a short summary per file: rows, expirations, strikes, and the sum of signed GEX at spot (calls positive, puts negative) so the reviewer can sanity check it.

Commit the generated JSON files (the app reads them at runtime).

## Task 2: `validateSnapshot(input: unknown): ValidationOutcome`

Never throws for bad data. Snapshot-level checks (fatal, return `ok: false`):

- not an object, `schemaVersion !== 1`, missing or malformed `tradingDate` (YYYY-MM-DD), `snapshotTime` not a parsable ISO time, `underlyingPrice` not finite and > 0, `riskFreeRate` / `dividendYield` not finite, `defaultMultiplier` not > 0, `options` not an array: `INVALID_SNAPSHOT`
- `underlying` not SPX or NDX: `UNSUPPORTED_SYMBOL`
- zero rows accepted: `NO_VALID_RECORDS`

Futures: if present but invalid (bad price, bad timestamp, wrong symbol for the underlying), add a **warning** issue and set `futures` to `null`. Not fatal.

Row checks (reject the row with an `error` issue carrying the row index and field):

- `expiration` not YYYY-MM-DD, or before `tradingDate`
- `optionType` not call/put (accept `C`, `P`, `Call`, `PUT`, normalize to lower case)
- `strike` not finite and > 0
- `openInterest` not finite or < 0 (non-integer: accept, add a warning)
- `gamma` null, not finite, or < 0
- duplicate (expiration, optionType, strike): keep the first, reject later ones
- `multiplier` present but not > 0 (missing: use `defaultMultiplier`)

Row warnings (keep the row): `impliedVolatility` present but not in `(0, 5]`: drop the IV value, warn. Zero OI is valid.

Build `OptionRecord` with `underlyingPrice` and `snapshotTime` from the header and `source` from the header. Fill `acceptedCount` and `rejectedCount`.

## Task 3: loaders and CSV

- `listSnapshots(fetchFn)`: GET `/fixtures/index.json`. Not ok or bad JSON: throw `SnapshotLoadError("LOAD_FAILED", ...)`.
- `loadSnapshotFile(underlying, tradingDate, fetchFn)`: find the entry in the index (unknown: `NOT_FOUND`), GET its `path` (404: `NOT_FOUND`, other failure: `LOAD_FAILED`), return the parsed JSON.
- `parseOptionsCsv(text)`: header-based, case-insensitive, any column order, trims spaces, empty cell becomes `null`, numbers parsed with `Number()` (keep the raw value when `NaN` so validation can report it). No CSV library: simple comma split is enough, document that quoted commas are not supported.

## Tests (required)

`src/data/**/*.test.ts` with a fake `fetchFn`. Cover: every fatal code, every row rejection reason, IV warning, duplicate handling, futures warning, C/P normalization, CSV header order and empty cells, loader NOT_FOUND vs LOAD_FAILED, and one test that the generator output for a small seed is deterministic (export a pure `generateSnapshot(params)` from the script, or put the pure part in `src/data/synthetic/` and test it there).

## Done when

- `npm run fixtures` writes the 4 files + index, deterministically.
- `npm run typecheck && npm test` pass.
- PR `S1: data layer, validation, synthetic fixtures` is open with the template filled in, including the generator summary output.
