"""rank_top_levels. Expected ranks worked out by hand from |net_gex|."""

from __future__ import annotations

from typing import Any

import pytest
from parity import assert_close, load_fixture, load_golden

from gex_engine.aggregation import aggregate_by_strike
from gex_engine.config import DEFAULT_METHODOLOGY, with_overrides
from gex_engine.models import StrikeExposure, ValidatedSnapshot
from gex_engine.ranking import rank_top_levels
from gex_engine.validation import validate_snapshot

CFG = DEFAULT_METHODOLOGY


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


def triples(levels):
    return [(r.strike, r.net_gex, r.rank) for r in levels]


def test_ranks_by_abs_net_keeps_sign_returns_strike_order():
    ladder = [srow(100, net=300), srow(110, net=-900), srow(120, net=500), srow(130, net=-100)]
    # |net|: 110 -> 900 (1), 120 -> 500 (2), 100 -> 300 (3), 130 -> 100 (4)
    assert triples(rank_top_levels(ladder, CFG)) == [(100, 300, 3), (110, -900, 1), (120, 500, 2), (130, -100, 4)]


def test_never_selects_zero_net():
    assert triples(rank_top_levels([srow(100, net=0, total=5000), srow(110, net=10), srow(120, net=0)], CFG)) == [
        (110, 10, 1)
    ]


def test_tie_broken_by_larger_total():
    # both |net| = 500; 120 has total 1,200 > 900
    assert triples(rank_top_levels([srow(100, net=500, total=900), srow(120, net=-500, total=1200)], CFG)) == [
        (100, 500, 2),
        (120, -500, 1),
    ]


def test_full_tie_broken_by_lower_strike_independent_of_order():
    a = [srow(130, net=500, total=900), srow(100, net=-500, total=900), srow(115, net=500, total=900)]
    expected = [(100, -500, 1), (115, 500, 2), (130, 500, 3)]
    assert triples(rank_top_levels(a, CFG)) == expected
    assert triples(rank_top_levels(list(reversed(a)), CFG)) == expected


def test_fewer_strikes_than_top_n():
    result = rank_top_levels([srow(100, net=1), srow(110, net=-2), srow(120, net=3)], CFG)
    assert [r.rank for r in result] == [3, 2, 1]


def test_default_top_10_of_12():
    ladder = [srow(101 + i, net=i + 1) for i in range(12)]  # |net| 1..12; 101 and 102 drop out
    result = rank_top_levels(ladder, CFG)
    assert [r.strike for r in result] == list(range(103, 113))
    assert result[-1].rank == 1 and result[0].rank == 10


def test_top_n_override():
    ladder = [srow(100, net=50), srow(105, net=-400), srow(110, net=200), srow(115, net=-300), srow(120, net=100)]
    assert triples(rank_top_levels(ladder, with_overrides(top_n=3))) == [(105, -400, 1), (110, 200, 3), (115, -300, 2)]


def test_top_n_zero_and_empty():
    assert rank_top_levels([srow(100, net=5)], with_overrides(top_n=0)) == []
    assert rank_top_levels([], CFG) == []


def test_does_not_mutate_input():
    ladder = [srow(120, net=1), srow(100, net=5)]
    before = dump(ladder)
    rank_top_levels(ladder, CFG)
    assert dump(ladder) == before


@pytest.mark.parametrize("name", ["SPX_2026-12-01", "SPX_2026-12-02", "NDX_2026-12-01", "NDX_2026-12-02"])
def test_golden_top_levels(name):
    snap = validate_snapshot(load_fixture(name))
    assert isinstance(snap, ValidatedSnapshot)
    ladder = aggregate_by_strike(snap.records, CFG)
    assert_close(dump(rank_top_levels(ladder, CFG)), load_golden(name)["topLevels"], rel=1e-9)


def test_golden_top5():
    cfg = with_overrides(call_wall_method="call_oi", top_n=5)
    snap = validate_snapshot(load_fixture("SPX_2026-12-02"))
    assert isinstance(snap, ValidatedSnapshot)
    ladder = aggregate_by_strike(snap.records, cfg)
    assert_close(dump(rank_top_levels(ladder, cfg)), load_golden("SPX_2026-12-02.call_oi_top5")["topLevels"], rel=1e-9)
