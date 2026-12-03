"""Tests for gex_engine.basis: golden parity plus ported unit tests (futuresBasis.test.ts)."""

from __future__ import annotations

import math

import pytest
from parity import load_fixture, load_golden

from gex_engine.basis import MISSING_FUTURES_WARNING, compute_basis, map_to_futures
from gex_engine.config import DEFAULT_METHODOLOGY
from gex_engine.models import BasisResult, FuturesReference, SnapshotMeta

GOLDEN_NAMES = ["SPX_2026-12-01", "SPX_2026-12-02", "NDX_2026-12-01", "NDX_2026-12-02"]
INDEX_TIME = "2026-12-02T16:00:00-05:00"


def meta(underlying: str, price: float, snapshot_time: str = INDEX_TIME) -> SnapshotMeta:
    return SnapshotMeta(
        underlying=underlying,  # type: ignore[arg-type]
        trading_date="2026-12-02",
        snapshot_time=snapshot_time,
        underlying_price=price,
        risk_free_rate=0.04,
        dividend_yield=0.01,
        source="unit-test (synthetic)",
        synthetic=True,
    )


def fut(symbol: str, price: float, timestamp: str = INDEX_TIME) -> FuturesReference:
    return FuturesReference(symbol=symbol, contract=f"{symbol}Z6", price=price, timestamp=timestamp)  # type: ignore[arg-type]


@pytest.mark.parametrize("name", GOLDEN_NAMES)
def test_basis_matches_golden_exactly(name: str) -> None:
    raw = load_fixture(name)
    m = meta(raw["underlying"], float(raw["underlyingPrice"]), raw["snapshotTime"])
    f = raw.get("futures")
    futures = FuturesReference(f["symbol"], f["contract"], float(f["price"]), f["timestamp"]) if f else None
    got = compute_basis(m, futures, DEFAULT_METHODOLOGY).model_dump(by_alias=True)
    assert got == load_golden(name)["basis"]


def test_positive_basis() -> None:
    b = compute_basis(meta("SPX", 6000), fut("ES", 6025.5), DEFAULT_METHODOLOGY)
    # 6025.5 - 6000 = 25.5
    assert b.status == "ok"
    assert b.basis == pytest.approx(25.5, abs=1e-10)
    assert b.futures_contract == "ESZ6"
    assert b.futures_price == 6025.5
    assert b.index_timestamp == INDEX_TIME
    assert b.timestamp_skew_minutes == 0
    assert b.warnings == []


def test_negative_basis() -> None:
    b = compute_basis(meta("NDX", 21000), fut("NQ", 20987.25), DEFAULT_METHODOLOGY)
    # 20987.25 - 21000 = -12.75
    assert b.status == "ok"
    assert b.basis == pytest.approx(-12.75, abs=1e-10)


def test_missing_futures() -> None:
    b = compute_basis(meta("SPX", 6000), None, DEFAULT_METHODOLOGY)
    assert b.status == "missing"
    assert b.basis is None
    assert b.futures_contract is None
    assert b.futures_price is None
    assert b.futures_timestamp is None
    assert b.timestamp_skew_minutes is None
    assert b.warnings == [MISSING_FUTURES_WARNING]
    assert MISSING_FUTURES_WARNING == "Futures reference missing: levels shown on the index scale only."


def test_non_finite_futures_price_is_missing() -> None:
    b = compute_basis(meta("SPX", 6000), fut("ES", math.nan), DEFAULT_METHODOLOGY)
    assert b.status == "missing"
    assert b.basis is None
    assert b.futures_price is None
    assert b.futures_contract == "ESZ6"
    assert b.warnings == [MISSING_FUTURES_WARNING]


def test_symbol_mismatch_never_maps() -> None:
    b = compute_basis(meta("SPX", 6000), fut("NQ", 21000), DEFAULT_METHODOLOGY)
    assert b.status == "missing"
    assert b.basis is None
    assert b.warnings == [
        "Futures symbol NQ does not match SPX (expected ES). Levels shown on the index scale only."
    ]
    assert map_to_futures(6000, b) is None

    b2 = compute_basis(meta("NDX", 21000), fut("ES", 6000), DEFAULT_METHODOLOGY)
    assert b2.status == "missing"


def test_non_finite_index_price_is_missing() -> None:
    b = compute_basis(meta("SPX", math.nan), fut("ES", 6000), DEFAULT_METHODOLOGY)
    assert b.status == "missing"
    assert b.warnings == ["Index price is not usable, so the futures basis cannot be computed."]


def test_skew_29_ok_31_stale() -> None:
    ok = compute_basis(meta("SPX", 6000), fut("ES", 6020, "2026-12-02T15:31:00-05:00"), DEFAULT_METHODOLOGY)
    assert ok.status == "ok"
    assert ok.timestamp_skew_minutes == pytest.approx(29, abs=1e-10)
    assert ok.warnings == []

    # Same instant written in UTC: 21:31Z is 16:31 ET, 31 minutes after the index time.
    stale = compute_basis(meta("SPX", 6000), fut("ES", 6020, "2026-12-02T21:31:00Z"), DEFAULT_METHODOLOGY)
    assert stale.status == "stale"
    assert stale.basis == pytest.approx(20, abs=1e-10)
    assert stale.timestamp_skew_minutes == pytest.approx(31, abs=1e-10)
    assert stale.warnings == [
        "Futures and index timestamps differ by 31.0 minutes (limit 30). "
        "The basis may be stale; treat mapped levels with care."
    ]


def test_skew_text_rounds_half_up_like_js_to_fixed() -> None:
    # 30 min 15 s = 30.25 minutes, exactly representable: JS toFixed(1) gives "30.3" (Python's round gives 30.2).
    b = compute_basis(meta("SPX", 6000), fut("ES", 6020, "2026-12-02T16:30:15-05:00"), DEFAULT_METHODOLOGY)
    assert b.status == "stale"
    assert "differ by 30.3 minutes (limit 30)" in b.warnings[0]


def test_unparsable_futures_timestamp_is_stale() -> None:
    b = compute_basis(meta("SPX", 6000), fut("ES", 6010, "yesterday-ish"), DEFAULT_METHODOLOGY)
    assert b.status == "stale"
    assert b.basis == pytest.approx(10, abs=1e-10)
    assert b.timestamp_skew_minutes is None
    assert b.warnings == [
        'Cannot parse the futures timestamp "yesterday-ish", so the basis timing cannot be checked. '
        "Treat mapped levels with care."
    ]


def test_unparsable_index_timestamp_is_stale() -> None:
    b = compute_basis(meta("SPX", 6000, snapshot_time="bad"), fut("ES", 6010), DEFAULT_METHODOLOGY)
    assert b.status == "stale"
    assert 'index timestamp "bad"' in b.warnings[0]


def test_map_adds_basis_and_keeps_source() -> None:
    b = compute_basis(meta("SPX", 6000), fut("ES", 6025.5), DEFAULT_METHODOLOGY)
    source = 6100.0
    assert map_to_futures(source, b) == pytest.approx(6125.5, abs=1e-10)
    assert source == 6100.0

    neg = compute_basis(meta("NDX", 21000), fut("NQ", 20987.25), DEFAULT_METHODOLOGY)
    assert map_to_futures(21500, neg) == pytest.approx(21487.25, abs=1e-10)


def test_map_returns_none_when_missing() -> None:
    b = compute_basis(meta("SPX", 6000), None, DEFAULT_METHODOLOGY)
    assert map_to_futures(6100, b) is None


def test_map_still_works_with_stale_basis() -> None:
    b = BasisResult(
        status="stale",
        basis=15,
        futures_contract="ESZ6",
        futures_price=6015,
        futures_timestamp="2026-12-02T17:00:00-05:00",
        index_timestamp=INDEX_TIME,
        timestamp_skew_minutes=60,
        warnings=["stale"],
    )
    assert map_to_futures(6000, b) == 6015
