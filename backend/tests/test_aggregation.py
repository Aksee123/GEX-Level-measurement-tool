"""aggregate_by_strike / aggregate_by_expiration. Expected values by hand (see rec: one unit = 1,000)."""

from __future__ import annotations

import math
from dataclasses import replace
from typing import Any

import pytest
from parity import assert_close, load_fixture, load_golden

from gex_engine.aggregation import aggregate_by_expiration, aggregate_by_strike
from gex_engine.config import DEFAULT_METHODOLOGY, MethodologyConfig, SignConvention
from gex_engine.models import OptionRecord, ValidatedSnapshot
from gex_engine.validation import validate_snapshot

CFG = DEFAULT_METHODOLOGY
FLIPPED: MethodologyConfig = replace(CFG, sign=SignConvention(call=-1, put=1, label="t"))


def rec(**p: Any) -> OptionRecord:
    """Base record chosen so one GEX unit is easy by hand:
    gamma 0.01 x OI 10 x multiplier 100 x S^2 (100^2) x 0.01 = 1,000."""
    base: dict[str, Any] = {
        "underlying": "SPX",
        "snapshot_time": "2026-12-02T16:00:00-05:00",
        "expiration": "2026-12-18",
        "option_type": "call",
        "strike": 100.0,
        "open_interest": 10.0,
        "gamma": 0.01,
        "multiplier": 100.0,
        "underlying_price": 100.0,
        "source": "test (synthetic)",
    }
    base.update(p)
    return OptionRecord(**base)


def dump(x: Any) -> Any:
    if isinstance(x, list):
        return [dump(i) for i in x]
    return None if x is None else x.model_dump(by_alias=True, mode="json")


def test_single_call():
    [s] = aggregate_by_strike([rec()], CFG)
    assert (s.strike, s.call_gex, s.put_gex, s.net_gex, s.total_absolute_gex) == (100, 1000, 0, 1000, 1000)
    assert (s.call_open_interest, s.put_open_interest) == (10, 0)


def test_single_put_magnitude_positive_net_negative():
    [s] = aggregate_by_strike([rec(option_type="put")], CFG)
    assert s.call_gex == 0
    assert s.put_gex == pytest.approx(1000)
    assert s.net_gex == pytest.approx(-1000)  # +1 x 0 + -1 x 1000
    assert s.total_absolute_gex == pytest.approx(1000)
    assert s.put_open_interest == 10


def test_call_and_put_same_strike():
    ladder = aggregate_by_strike([rec(open_interest=30), rec(option_type="put", open_interest=10)], CFG)
    assert len(ladder) == 1
    s = ladder[0]
    # call 0.01 x 30 x 100 x 10,000 x 0.01 = 3,000; put 1,000
    assert (s.call_gex, s.put_gex) == pytest.approx((3000, 1000))
    assert s.net_gex == pytest.approx(2000)
    assert s.total_absolute_gex == pytest.approx(4000)
    assert (s.call_open_interest, s.put_open_interest) == (30, 10)


def test_multiple_expirations_sum_at_one_strike():
    [s] = aggregate_by_strike([rec(expiration="2026-12-04"), rec(expiration="2026-12-18", open_interest=20)], CFG)
    assert s.call_gex == pytest.approx(3000)  # 1,000 + 2,000
    assert s.call_open_interest == 30


def test_zero_oi_keeps_strike_with_zero_exposure():
    [s] = aggregate_by_strike([rec(open_interest=0)], CFG)
    assert (s.strike, s.call_gex, s.net_gex, s.call_open_interest) == (100, 0, 0, 0)


def test_multiplier_50_vs_100():
    ladder = aggregate_by_strike([rec(strike=100.0), rec(strike=110.0, multiplier=50.0)], CFG)
    assert ladder[0].call_gex == pytest.approx(1000)
    assert ladder[1].call_gex == pytest.approx(500)  # 0.01 x 10 x 50 x 10,000 x 0.01


def test_uses_record_underlying_price():
    [s] = aggregate_by_strike([rec(underlying_price=200.0)], CFG)
    assert s.call_gex == pytest.approx(4000)  # 0.01 x 10 x 100 x 40,000 x 0.01


def test_sorted_ascending_by_strike_with_signed_net():
    ladder = aggregate_by_strike(
        [rec(strike=120.0, option_type="put", open_interest=20), rec(strike=90.0, open_interest=50),
         rec(strike=105.0, option_type="put")],
        CFG,
    )
    assert [s.strike for s in ladder] == [90, 105, 120]
    assert [s.net_gex for s in ladder] == pytest.approx([5000, -1000, -2000])


def test_flipped_sign_convention():
    records = [rec(open_interest=10), rec(option_type="put", open_interest=30)]  # call 1,000, put 3,000
    assert aggregate_by_strike(records, CFG)[0].net_gex == pytest.approx(-2000)  # 1000 - 3000
    s = aggregate_by_strike(records, FLIPPED)[0]
    assert s.net_gex == pytest.approx(2000)  # -1000 + 3000
    assert (s.call_gex, s.put_gex, s.total_absolute_gex) == pytest.approx((1000, 3000, 4000))


def test_skips_nan_magnitude_without_counting_its_oi():
    ladder = aggregate_by_strike(
        [rec(), rec(gamma=math.nan, open_interest=99), rec(strike=110.0, gamma=math.nan)], CFG
    )
    assert [s.strike for s in ladder] == [100]
    assert ladder[0].call_gex == pytest.approx(1000) and ladder[0].call_open_interest == 10


def test_empty():
    assert aggregate_by_strike([], CFG) == []
    assert aggregate_by_expiration([], CFG) == []


def test_precision_1e12():
    # call 0.01 x 1e6 x 100 x 1e8 x 0.01 = 1e12; put 0.01 x 1 x 100 x 1e8 x 0.01 = 1e6
    [s] = aggregate_by_strike(
        [rec(strike=10000.0, open_interest=1e6, underlying_price=10000.0),
         rec(strike=10000.0, option_type="put", open_interest=1.0, underlying_price=10000.0)],
        CFG,
    )
    assert abs(s.net_gex - 999_999_000_000) / 999_999_000_000 < 1e-12
    assert s.total_absolute_gex == pytest.approx(1_000_001_000_000, rel=1e-12)


def test_by_expiration_ascending_with_signed_net():
    rows = aggregate_by_expiration(
        [rec(expiration="2027-01-15", open_interest=20), rec(expiration="2026-12-04", strike=90.0),
         rec(expiration="2026-12-04", strike=110.0, option_type="put", open_interest=30),
         rec(expiration="2026-12-18", option_type="put")],
        CFG,
    )
    assert [r.expiration for r in rows] == ["2026-12-04", "2026-12-18", "2027-01-15"]
    assert (rows[0].call_gex, rows[0].put_gex, rows[0].net_gex) == pytest.approx((1000, 3000, -2000))
    assert rows[1].net_gex == pytest.approx(-1000)
    assert rows[2].net_gex == pytest.approx(2000)


def test_by_expiration_flipped():
    [r] = aggregate_by_expiration([rec(), rec(option_type="put", open_interest=30)], FLIPPED)
    assert r.net_gex == pytest.approx(2000)  # -1 x 1,000 + 1 x 3,000


@pytest.mark.parametrize("name", ["SPX_2026-12-01", "SPX_2026-12-02", "NDX_2026-12-01", "NDX_2026-12-02"])
def test_golden_ladder_and_by_expiration(name):
    snap = validate_snapshot(load_fixture(name))
    assert isinstance(snap, ValidatedSnapshot)
    golden = load_golden(name)
    assert_close(dump(aggregate_by_strike(snap.records, CFG)), golden["ladder"], rel=1e-9)
    assert_close(dump(aggregate_by_expiration(snap.records, CFG)), golden["byExpiration"], rel=1e-9)
