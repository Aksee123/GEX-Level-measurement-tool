"""Tests for gex_engine.gamma_flip: golden parity with the TS engine plus ported unit tests."""

from __future__ import annotations

import math
import time
from dataclasses import replace
from datetime import UTC, datetime
from typing import Any

import pytest
from parity import load_fixture, load_golden

from gex_engine.config import DEFAULT_METHODOLOGY
from gex_engine.gamma_flip import compute_gamma_flip, find_crossings, select_nearest
from gex_engine.models import FuturesReference, GammaProfilePoint, OptionRecord, OptionType, SnapshotMeta

GOLDEN_NAMES = ["SPX_2026-12-01", "SPX_2026-12-02", "NDX_2026-12-01", "NDX_2026-12-02"]


# ---------------------------------------------------------------------------
# Tiny fixture loader (test-only; deliberately independent of B1's validation)
# ---------------------------------------------------------------------------


def _num(x: Any) -> bool:
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)


def _valid_date(s: Any) -> bool:
    if not isinstance(s, str) or len(s) != 10:
        return False
    try:
        datetime.strptime(s, "%Y-%m-%d")
    except ValueError:
        return False
    return True


def load_snapshot(name: str) -> tuple[SnapshotMeta, FuturesReference | None, list[OptionRecord]]:
    raw = load_fixture(name)
    meta = SnapshotMeta(
        underlying=raw["underlying"],
        trading_date=raw["tradingDate"],
        snapshot_time=raw["snapshotTime"],
        underlying_price=float(raw["underlyingPrice"]),
        risk_free_rate=float(raw["riskFreeRate"]),
        dividend_yield=float(raw["dividendYield"]),
        source=raw["source"],
        synthetic=raw["synthetic"],
    )
    f = raw.get("futures")
    fut = FuturesReference(f["symbol"], f["contract"], float(f["price"]), f["timestamp"]) if f else None
    types = {"call": "call", "put": "put", "C": "call", "P": "put"}
    seen: set[tuple[str, str, float]] = set()
    records: list[OptionRecord] = []
    for row in raw["options"]:
        ot = types.get(row.get("optionType"))
        if (
            ot is None
            or not _valid_date(row.get("expiration"))
            or not (_num(row.get("strike")) and row["strike"] > 0)
            or not (_num(row.get("openInterest")) and row["openInterest"] >= 0)
            or not (_num(row.get("gamma")) and row["gamma"] >= 0)
        ):
            continue
        key = (row["expiration"], ot, float(row["strike"]))
        if key in seen:
            continue
        seen.add(key)
        iv = row.get("impliedVolatility")
        records.append(
            OptionRecord(
                underlying=meta.underlying,
                snapshot_time=meta.snapshot_time,
                expiration=row["expiration"],
                option_type=ot,  # type: ignore[arg-type]
                strike=float(row["strike"]),
                open_interest=float(row["openInterest"]),
                gamma=float(row["gamma"]),
                multiplier=float(row.get("multiplier") or raw["defaultMultiplier"]),
                underlying_price=meta.underlying_price,
                source=raw["source"],
                implied_volatility=float(iv) if _num(iv) and iv > 0 else None,
            )
        )
    return meta, fut, records


# ---------------------------------------------------------------------------
# Golden parity
# ---------------------------------------------------------------------------


def _close(a: float, e: float, rel: float) -> bool:
    return math.isclose(a, e, rel_tol=rel, abs_tol=0.0)


@pytest.mark.parametrize("name", GOLDEN_NAMES)
def test_gamma_flip_matches_golden(name: str) -> None:
    meta, _, records = load_snapshot(name)
    golden = load_golden(name)
    expected = golden["gammaFlip"]
    assert len(records) == golden["validation"]["accepted"]

    got = compute_gamma_flip(records, meta, DEFAULT_METHODOLOGY).model_dump(by_alias=True)

    assert got["status"] == expected["status"]
    assert got["excludedRecords"] == expected["excludedRecords"]
    assert got["selectionRule"] == expected["selectionRule"]
    assert got["method"] == expected["method"] == "bs_reprice_grid"
    assert got.get("reason") == expected.get("reason")
    for k in ("min", "max", "step"):
        assert _close(got["grid"][k], expected["grid"][k], 1e-12), k

    assert len(got["crossings"]) == len(expected["crossings"])
    for a, e in zip(got["crossings"], expected["crossings"], strict=True):
        assert _close(a, e, 1e-7)
    if expected["selected"] is None:
        assert got["selected"] is None
    else:
        assert _close(got["selected"], expected["selected"], 1e-7)

    assert len(got["profile"]) == len(expected["profile"])
    scale = max(abs(p["netGex"]) for p in expected["profile"])
    for a, e in zip(got["profile"], expected["profile"], strict=True):
        assert _close(a["price"], e["price"], 1e-12)
        assert math.isclose(a["netGex"], e["netGex"], rel_tol=0.0, abs_tol=1e-9 * scale)


def test_golden_fixture_performance() -> None:
    meta, _, records = load_snapshot("SPX_2026-12-02")
    assert len(records) > 4500
    compute_gamma_flip(records, meta, DEFAULT_METHODOLOGY)  # warm-up
    t0 = time.perf_counter()
    compute_gamma_flip(records, meta, DEFAULT_METHODOLOGY)
    ms = (time.perf_counter() - t0) * 1000
    # Target is 50 ms; the hard limit is looser because CI machines vary.
    assert ms < 250


# ---------------------------------------------------------------------------
# Ported unit tests (reference/ts-engine/src/gex/gammaFlip.test.ts)
# ---------------------------------------------------------------------------

SNAPSHOT_TIME = "2026-12-02T16:00:00-05:00"


def make_meta(spot: float = 100, snapshot_time: str = SNAPSHOT_TIME) -> SnapshotMeta:
    return SnapshotMeta(
        underlying="SPX",
        trading_date="2026-12-02",
        snapshot_time=snapshot_time,
        underlying_price=spot,
        risk_free_rate=0.04,
        dividend_yield=0.01,
        source="unit-test (synthetic)",
        synthetic=True,
    )


def rec(option_type: OptionType, strike: float, oi: float, expiration: str, iv: float | None = 0.2) -> OptionRecord:
    return OptionRecord(
        underlying="SPX",
        snapshot_time=SNAPSHOT_TIME,
        expiration=expiration,
        option_type=option_type,
        strike=strike,
        open_interest=oi,
        gamma=0.0,
        multiplier=100,
        underlying_price=100,
        source="unit-test (synthetic)",
        implied_volatility=iv,
    )


# Independent reference implementation (does NOT use black_scholes.py / formula.py).
_YEAR_SECONDS = 365 * 24 * 3600
# Dec 17 and Jan 15 are in US standard time, so 16:00 ET = 21:00 UTC.
_VAL = datetime(2026, 12, 2, 21, 0, tzinfo=UTC)
T_2027_12_17 = (datetime(2027, 12, 17, 21, 0, tzinfo=UTC) - _VAL).total_seconds() / _YEAR_SECONDS
T_2027_01_15 = (datetime(2027, 1, 15, 21, 0, tzinfo=UTC) - _VAL).total_seconds() / _YEAR_SECONDS


def ref_net_gex(p: float, book: list[tuple[int, float, float, float, float]], r: float, q: float) -> float:
    """book rows: (sign, K, oi, T, iv). e^{-qT} phi(d1) / (P sigma sqrt T) * oi * 100 * P^2 * 0.01."""
    s = 0.0
    for sign, k, oi, t, iv in book:
        vol = iv * math.sqrt(t)
        d1 = (math.log(p / k) + (r - q + iv * iv / 2) * t) / vol
        phi = math.exp(-d1 * d1 / 2) / math.sqrt(2 * math.pi)
        gamma = math.exp(-q * t) * phi / (p * vol)
        s += sign * gamma * oi * 100 * p * p * 0.01
    return s


def bisect(f, lo: float, hi: float) -> float:  # type: ignore[no-untyped-def]
    fa = f(lo)
    assert (fa > 0) != (f(hi) > 0)
    a, b = lo, hi
    for _ in range(200):
        m = (a + b) / 2
        fm = f(m)
        if (fm > 0) == (fa > 0):
            a, fa = m, fm
        else:
            b = m
    return (a + b) / 2


def test_grid_121_points_spot_is_a_grid_point() -> None:
    res = compute_gamma_flip([rec("call", 6000, 100, "2027-12-17")], make_meta(6000), DEFAULT_METHODOLOGY)
    # By hand: min = 6000 * 0.85 = 5100, max = 6900, step = 15, (6900 - 5100) / 15 = 120 steps -> 121 points.
    assert res.grid.min == pytest.approx(5100, abs=1e-9)
    assert res.grid.max == pytest.approx(6900, abs=1e-9)
    assert res.grid.step == pytest.approx(15, abs=1e-9)
    assert len(res.profile) == 121
    assert 6000 in [p.price for p in res.profile]
    assert res.profile[0].price == pytest.approx(5100, abs=1e-9)
    assert res.profile[120].price == pytest.approx(6900, abs=1e-9)
    assert res.method == "bs_reprice_grid"


def test_profile_at_spot_equals_independent_sum() -> None:
    spot = 6000.0
    records = [
        rec("call", 6100, 1200, "2027-12-17", 0.16),
        rec("put", 5800, 900, "2027-01-15", 0.22),
        rec("call", 5950, 300, "2027-01-15", 0.18),
    ]
    res = compute_gamma_flip(records, make_meta(spot), DEFAULT_METHODOLOGY)
    book = [
        (1, 6100.0, 1200.0, T_2027_12_17, 0.16),
        (-1, 5800.0, 900.0, T_2027_01_15, 0.22),
        (1, 5950.0, 300.0, T_2027_01_15, 0.18),
    ]
    expected = ref_net_gex(spot, book, 0.04, 0.01)
    at_spot = [p for p in res.profile if p.price == spot]
    assert len(at_spot) == 1
    assert at_spot[0].net_gex == pytest.approx(expected, rel=1e-10)


def test_two_option_book_matches_bisection() -> None:
    # Put at 90 (negative) dominates low prices, call at 105 (positive) dominates high prices.
    records = [rec("call", 105, 1000, "2027-12-17"), rec("put", 90, 1500, "2027-12-17")]
    res = compute_gamma_flip(records, make_meta(100), DEFAULT_METHODOLOGY)
    book = [(1, 105.0, 1000.0, T_2027_12_17, 0.2), (-1, 90.0, 1500.0, T_2027_12_17, 0.2)]
    root = bisect(lambda p: ref_net_gex(p, book, 0.04, 0.01), 85, 115)
    assert res.status == "found"
    assert len(res.crossings) == 1
    assert res.selected is not None
    assert abs(res.selected - root) < res.grid.step
    assert res.excluded_records == 0
    assert res.reason is None
    assert "reason" not in res.model_dump(by_alias=True)


def test_two_crossings_nearest_to_spot_selected() -> None:
    records = [
        rec("put", 92, 1000, "2027-01-15", 0.15),
        rec("call", 100, 1000, "2027-01-15", 0.15),
        rec("put", 108, 1000, "2027-01-15", 0.15),
    ]
    res = compute_gamma_flip(records, make_meta(101), DEFAULT_METHODOLOGY)
    book = [
        (-1, 92.0, 1000.0, T_2027_01_15, 0.15),
        (1, 100.0, 1000.0, T_2027_01_15, 0.15),
        (-1, 108.0, 1000.0, T_2027_01_15, 0.15),
    ]

    def f(p: float) -> float:
        return ref_net_gex(p, book, 0.04, 0.01)

    low_root = bisect(f, 85.85, 100)
    high_root = bisect(f, 100, 116.15)
    assert res.status == "found"
    assert len(res.crossings) == 2
    assert res.crossings[0] < res.crossings[1]
    assert abs(res.crossings[0] - low_root) < res.grid.step
    assert abs(res.crossings[1] - high_root) < res.grid.step
    # Spot 101: high root (about 103) is about 2 away, low root (about 96) about 5 away.
    assert res.selected == res.crossings[1]
    assert "nearest_to_spot" in res.selection_rule


def test_only_calls_none_in_range() -> None:
    records = [rec("call", 95, 500, "2027-12-17"), rec("call", 110, 800, "2027-01-15")]
    res = compute_gamma_flip(records, make_meta(100), DEFAULT_METHODOLOGY)
    assert res.status == "none_in_range"
    assert res.crossings == []
    assert res.selected is None
    assert len(res.profile) == 121
    assert all(p.net_gex > 0 for p in res.profile)


def _pts(*pairs: tuple[float, float]) -> list[GammaProfilePoint]:
    return [GammaProfilePoint(price=p, net_gex=v) for p, v in pairs]


def test_find_crossings_exact_zero_and_interpolation() -> None:
    # Hand math: between (10, -1) and (11, 3) the zero is at 10 + 1 * 1/4 = 10.25.
    assert find_crossings(_pts((10, -1), (11, 3))) == [10.25]
    # -2, 0, +2: one crossing at the zero point, not three.
    assert find_crossings(_pts((1, -2), (2, 0), (3, 2))) == [2]
    # Touching zero and bouncing back is still reported as a crossing point.
    assert find_crossings(_pts((1, 2), (2, 0), (3, 2))) == [2]
    # A NaN breaks the chain: no crossing is inferred across it.
    assert find_crossings(_pts((1, -1), (2, math.nan), (3, 1))) == []


def test_select_nearest_tie_goes_lower() -> None:
    assert select_nearest([98, 102], 100) == 98
    assert select_nearest([90, 99, 104], 100) == 99
    assert select_nearest([], 100) is None


def test_all_iv_missing_unavailable() -> None:
    records = [
        rec("call", 105, 1000, "2027-12-17", None),
        rec("put", 95, 1000, "2027-12-17", None),
        rec("put", 90, 1000, "2027-12-17", 0),
    ]
    res = compute_gamma_flip(records, make_meta(100), DEFAULT_METHODOLOGY)
    assert res.status == "unavailable"
    assert res.excluded_records == 3
    assert res.selected is None
    assert res.crossings == []
    assert res.profile == []
    assert res.reason == (
        "No usable records for the reprice: all 3 records lack a positive implied volatility, "
        "have an unusable expiry, or expire within the minimum time to expiry."
    )


def test_no_records_unavailable() -> None:
    res = compute_gamma_flip([], make_meta(100), DEFAULT_METHODOLOGY)
    assert res.status == "unavailable"
    assert res.excluded_records == 0
    assert res.reason == "No option records, so the gamma profile cannot be built."


def test_bad_spot_unavailable() -> None:
    res = compute_gamma_flip([rec("call", 105, 1000, "2027-12-17")], make_meta(0), DEFAULT_METHODOLOGY)
    assert res.status == "unavailable"
    assert res.reason == "Index price or grid settings are not usable, so the gamma profile cannot be built."


def test_near_expiry_and_expired_options_excluded() -> None:
    # Snapshot at 15:30 ET, same-day expiry at 16:00 ET: T = 30 minutes < 1 hour.
    meta = make_meta(100, snapshot_time="2026-12-02T15:30:00-05:00")
    long_dated = [rec("call", 105, 1000, "2027-12-17"), rec("put", 90, 1500, "2027-12-17")]
    near_expiry = rec("put", 100, 5000, "2026-12-02")
    expired = rec("call", 100, 5000, "2026-12-01")

    with_near = compute_gamma_flip([*long_dated, near_expiry, expired], meta, DEFAULT_METHODOLOGY)
    without = compute_gamma_flip(long_dated, meta, DEFAULT_METHODOLOGY)
    assert with_near.excluded_records == 2
    assert with_near.profile == without.profile
    assert with_near.selected == without.selected

    # Lowering the threshold to 10 minutes keeps the 30-minute option in.
    cfg = replace(
        DEFAULT_METHODOLOGY,
        gamma_flip=replace(DEFAULT_METHODOLOGY.gamma_flip, min_time_to_expiry_years=10 / (365 * 24 * 60)),
    )
    kept = compute_gamma_flip([*long_dated, near_expiry], meta, cfg)
    assert kept.excluded_records == 0


def test_synthetic_book_performance() -> None:
    expiries = ["2026-12-04", "2026-12-18", "2027-01-15", "2027-03-19", "2027-06-18", "2027-12-17"]
    records = [
        rec("call" if i % 2 == 0 else "put", 4500 + (i % 334) * 10, 100 + (i % 50), expiries[i % 6], 0.12 + (i % 10) * 0.01)
        for i in range(4650)
    ]
    compute_gamma_flip(records, make_meta(6000), DEFAULT_METHODOLOGY)
    t0 = time.perf_counter()
    res = compute_gamma_flip(records, make_meta(6000), DEFAULT_METHODOLOGY)
    ms = (time.perf_counter() - t0) * 1000
    assert len(res.profile) == 121
    assert ms < 250
