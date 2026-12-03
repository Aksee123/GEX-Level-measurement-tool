# B1: Python engine core (validation, aggregation, ranking, call wall, pipeline)

Wave A, parallel with B2 to B5. Time box 75 minutes. Branch `b1-engine-core`. Work in `backend/`.

## You own

`backend/gex_engine/validation.py`, `aggregation.py`, `ranking.py`, `call_wall.py`, `pipeline.py`, and tests `backend/tests/test_validation.py`, `test_aggregation.py`, `test_ranking.py`, `test_call_wall.py`, `test_pipeline_parity.py`.

Import from the frozen files: `models.py`, `config.py`, `formula.py`, `black_scholes.py`, `tests/parity.py`. Do not import B2 modules except inside `pipeline.py`.

## What to build

This is a **port** of the v1 TypeScript engine, which was already checked independently. Read the TS source and match its behaviour exactly:

| Python | TypeScript reference |
|---|---|
| `validate_snapshot` | `reference/ts-engine/src/data/validation/validateSnapshot.ts` |
| `aggregate_by_strike`, `aggregate_by_expiration` | `reference/ts-engine/src/gex/aggregation.ts` |
| `rank_top_levels` | `reference/ts-engine/src/gex/ranking.ts` |
| `find_call_wall` | `reference/ts-engine/src/gex/callWall.ts` |
| `build_snapshot_result` | `buildSnapshotResult` in `reference/ts-engine/src/services/snapshotService.ts` |

Notes:

1. **Validation:** same fatal codes, same row rules, same duplicate rule (only otherwise-valid rows claim a key), same futures warnings. Return `ValidatedSnapshot` or `ValidationFailure`. Python traps: `bool` is an `int` in Python, so `True` must **not** pass a number check (`isinstance(x, bool)` first). `NaN`/`inf` can arrive from `json.loads`; treat them as not finite. Message text may differ from TS; `index`, `field` and `severity` must match.
2. **Pipeline:** port it line by line, including the level ids, labels, sort order (stable sort by `source_price`, input order top levels, flip, wall) and **the exact warning strings** (copy them from the TS file). Build pydantic models (`SnapshotResultOk` and friends).
3. Use plain Python loops or numpy, your choice. Per-strike sums must be summed in the same record order as TS to stay within 1e-9.

## Tests (required)

1. **Golden parity** (`tests/golden/*.result.json`, helpers in `tests/parity.py`) for all 4 fixtures (`load_fixture`), default config:
   - `validation.accepted`, `validation.rejected`, and the list of `(index, field, severity)` of every issue
   - `ladder`, `byExpiration`, `topLevels`, `callWall`: `assert_close(model_dump(by_alias=True, mode="json"), golden[...], rel=1e-9)`
   - `SPX_2026-12-02.call_oi_top5`: use `with_overrides(call_wall_method="call_oi", top_n=5)`; compare `topLevels` and `callWall`.
2. **Full pipeline parity** in `test_pipeline_parity.py`: `build_snapshot_result(snapshot, cfg, computed_at=GOLDEN_COMPUTED_AT)` vs the whole golden file with `ignore={"message"}`; for the `call_oi_top5` case also ignore `"rankingMethod"` (the Python label says "Top 5"). This needs B2's flip and basis: when they raise `NotImplementedError`, `pytest.skip("waiting for B2")`. The reviewer runs it un-skipped after merging.
3. Small hand-calculated unit tests for each function: same cases as v1 (single call/put, same strike, multiple expirations, zero OI, multiplier 50, flipped sign via `dataclasses.replace(cfg, sign=SignConvention(call=-1, put=1, label="t"))`, ties, fewer strikes than top N, call wall by GEX vs OI giving different strikes, all-zero wall is None). Validation: every fatal code, every rejection reason, bool-as-number rejected, NaN rejected, IV warning, duplicates, C/P normalisation, futures warnings.

## Done when

`pytest -q` passes (pipeline parity may skip until B2 merges), `ruff check .` clean, PR `B1: Python engine core with golden parity` open.
