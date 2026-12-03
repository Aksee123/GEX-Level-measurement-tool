"""find_call_wall. Expected strikes worked out by hand."""

from __future__ import annotations

from typing import Any

import pytest
from parity import assert_close, load_fixture, load_golden

from gex_engine.aggregation import aggregate_by_strike
from gex_engine.call_wall import find_call_wall
from gex_engine.config import DEFAULT_METHODOLOGY, with_overrides
from gex_engine.models import OptionRecord, StrikeExposure, ValidatedSnapshot
from gex_engine.validation import validate_snapshot

CFG = DEFAULT_METHODOLOGY
BY_GEX = CFG  # default method is call_gex
BY_OI = with_overrides(call_wall_method="call_oi")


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


def srow(strike: float, *, net: float = 0.0, total: float | None = None, call_gex: float = 0.0,
         put_gex: float = 0.0, call_oi: float = 0.0) -> StrikeExposure:
    return StrikeExposure(
        strike=strike,
        call_gex=call_gex,
        put_gex=put_gex,
        net_gex=net,
        total_absolute_gex=abs(net) if total is None else total,
        call_open_interest=call_oi,
        put_open_interest=0.0,
    )


def dump(x: Any) -> Any:
    if isinstance(x, list):
        return [dump(i) for i in x]
    return None if x is None else x.model_dump(by_alias=True, mode="json")


def wall(ladder, cfg):
    w = find_call_wall(ladder, cfg)
    return None if w is None else (w.strike, w.value, w.method)


def test_default_method_is_call_gex():
    assert CFG.call_wall.method == "call_gex"


def test_gex_and_oi_give_different_strikes():
    # 100: high gamma, 5,000 GEX from 100 contracts; 120: 2,000 GEX from 400 contracts
    ladder = [srow(100, call_gex=5000, call_oi=100), srow(120, call_gex=2000, call_oi=400), srow(110, call_gex=3000, call_oi=200)]
    assert wall(ladder, BY_GEX) == (100, 5000, "call_gex")
    assert wall(ladder, BY_OI) == (120, 400, "call_oi")


def test_different_strikes_from_records():
    ladder = aggregate_by_strike(
        [rec(gamma=0.05),  # 0.05 x 10 x 100 x 10,000 x 0.01 = 5,000
         rec(strike=130.0, gamma=0.001, open_interest=40.0)],  # 0.001 x 40 x 100 x 10,000 x 0.01 = 400
        CFG,
    )
    w = find_call_wall(ladder, BY_GEX)
    assert w is not None and w.strike == 100 and w.value == pytest.approx(5000)
    assert wall(ladder, BY_OI) == (130, 40, "call_oi")


def test_ignores_put_exposure():
    ladder = [srow(90, call_gex=10, call_oi=1, put_gex=1_000_000), srow(110, call_gex=700, call_oi=50)]
    assert wall(ladder, BY_GEX) == (110, 700, "call_gex")


def test_tie_goes_to_lower_strike():
    ladder = [srow(120, call_gex=800, call_oi=300), srow(100, call_gex=800, call_oi=300), srow(110, call_gex=500, call_oi=100)]
    assert wall(ladder, BY_GEX)[0] == 100
    assert wall(ladder, BY_OI)[0] == 100


def test_all_zero_is_none():
    ladder = [srow(100, put_gex=500), srow(110, put_gex=900)]
    assert find_call_wall(ladder, BY_GEX) is None
    assert find_call_wall(ladder, BY_OI) is None
    assert find_call_wall([], BY_GEX) is None


def test_1e12_range():
    assert wall([srow(6000, call_gex=1.2e12 + 1, call_oi=10), srow(6100, call_gex=1.2e12, call_oi=20)], BY_GEX) == (
        6000, 1.2e12 + 1, "call_gex"
    )


@pytest.mark.parametrize(
    "name, golden_name, cfg",
    [
        ("SPX_2026-12-01", "SPX_2026-12-01", CFG),
        ("SPX_2026-12-02", "SPX_2026-12-02", CFG),
        ("NDX_2026-12-01", "NDX_2026-12-01", CFG),
        ("NDX_2026-12-02", "NDX_2026-12-02", CFG),
        ("SPX_2026-12-02", "SPX_2026-12-02.call_oi_top5", with_overrides(call_wall_method="call_oi", top_n=5)),
    ],
)
def test_golden_call_wall(name, golden_name, cfg):
    snap = validate_snapshot(load_fixture(name))
    assert isinstance(snap, ValidatedSnapshot)
    ladder = aggregate_by_strike(snap.records, cfg)
    assert_close(dump(find_call_wall(ladder, cfg)), load_golden(golden_name)["callWall"], rel=1e-9)
