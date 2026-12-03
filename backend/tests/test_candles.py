"""Tests for gex_engine.candles (synthetic intraday bars)."""

from __future__ import annotations

from datetime import UTC, datetime

import pytest

from gex_engine.black_scholes import NY
from gex_engine.candles import generate_candles
from gex_engine.models import CandleSeries


def es(seed: int = 42, trading_date: str = "2026-12-02", final_close: float = 6035.0, **kw: object) -> CandleSeries:
    return generate_candles(
        symbol="ES", scale="futures", contract="ESZ6", trading_date=trading_date, final_close=final_close, seed=seed, **kw
    )  # type: ignore[arg-type]


def test_shape_and_labels() -> None:
    s = es()
    # 3 sessions x 78 bars (09:30 to 16:00 is 390 minutes / 5).
    assert len(s.candles) == 234
    assert s.synthetic is True
    assert s.interval == "5m"
    assert s.source == "SYNTHETIC candles, generator v2, seed=42. Not market data."
    assert (s.symbol, s.scale, s.contract, s.trading_date) == ("ES", "futures", "ESZ6", "2026-12-02")
    js = s.model_dump(by_alias=True)
    assert set(js) == {"symbol", "scale", "contract", "tradingDate", "interval", "synthetic", "source", "candles"}


def test_times_ascending_unique_and_inside_session() -> None:
    s = es()
    times = [c.time for c in s.candles]
    assert all(b > a for a, b in zip(times, times[1:], strict=False))
    days = set()
    for t in times:
        local = datetime.fromtimestamp(t, tz=NY)
        minutes = local.hour * 60 + local.minute
        assert 9 * 60 + 30 <= minutes <= 15 * 60 + 55
        assert minutes % 5 == 0
        assert local.weekday() < 5
        days.add(local.date().isoformat())
    # 2026-12-02 is a Wednesday: Mon 30 Nov, Tue 1 Dec, Wed 2 Dec.
    assert sorted(days) == ["2026-11-30", "2026-12-01", "2026-12-02"]


def test_weekend_is_skipped() -> None:
    # 2026-12-07 is a Monday: previous sessions are Thu 3 Dec and Fri 4 Dec.
    s = es(trading_date="2026-12-07")
    days = sorted({datetime.fromtimestamp(c.time, tz=NY).date().isoformat() for c in s.candles})
    assert days == ["2026-12-03", "2026-12-04", "2026-12-07"]


def test_last_close_equals_final_close() -> None:
    assert es(final_close=6035.0).candles[-1].close == 6035.0
    nq = generate_candles(
        symbol="NQ", scale="futures", contract="NQZ6", trading_date="2026-12-02", final_close=21150.0, seed=7
    )
    assert nq.candles[-1].close == 21150.0
    spx = generate_candles(symbol="SPX", scale="index", contract=None, trading_date="2026-12-02", final_close=6000.0, seed=7)
    assert spx.candles[-1].close == 6000.0
    assert spx.contract is None


def test_ohlc_consistent() -> None:
    for c in es().candles:
        assert c.high >= max(c.open, c.close)
        assert c.low <= min(c.open, c.close)
        assert c.low > 0


@pytest.mark.parametrize(("symbol", "scale", "tick"), [("ES", "futures", 0.25), ("NQ", "futures", 0.25),
                                                       ("SPX", "index", 0.01), ("NDX", "index", 0.01)])
def test_prices_on_tick_grid(symbol: str, scale: str, tick: float) -> None:
    s = generate_candles(symbol=symbol, scale=scale, contract=None, trading_date="2026-12-02",  # type: ignore[arg-type]
                         final_close=6000.0, seed=3)
    for c in s.candles:
        for p in (c.open, c.high, c.low, c.close):
            n = p / tick
            assert abs(n - round(n)) < 1e-6, (p, tick)


def test_same_seed_same_output_different_seed_different_output() -> None:
    assert es(seed=1).model_dump() == es(seed=1).model_dump()
    assert [c.close for c in es(seed=1).candles] != [c.close for c in es(seed=2).candles]


def test_dst_session_open_in_utc() -> None:
    # December: New York is UTC-5, so 09:30 ET = 14:30 UTC.
    dec = es(trading_date="2026-12-02").candles[0].time
    assert datetime.fromtimestamp(dec, tz=UTC).strftime("%H:%M") == "14:30"
    assert dec == int(datetime(2026, 11, 30, 14, 30, tzinfo=UTC).timestamp())
    # July: New York is UTC-4, so 09:30 ET = 13:30 UTC. 2026-07-15 is a Wednesday.
    jul = es(trading_date="2026-07-15").candles[0].time
    assert jul == int(datetime(2026, 7, 13, 13, 30, tzinfo=UTC).timestamp())
    # Last bar of the last session opens at 15:55 ET = 19:55 UTC in July.
    last = es(trading_date="2026-07-15").candles[-1].time
    assert last == int(datetime(2026, 7, 15, 19, 55, tzinfo=UTC).timestamp())


def test_bad_input_raises() -> None:
    with pytest.raises(ValueError):
        es(final_close=0.0)
    with pytest.raises(ValueError):
        es(final_close=float("nan"))
    with pytest.raises(ValueError):
        es(trading_date="12/02/2026")
    with pytest.raises(ValueError):
        generate_candles(symbol="XYZ", scale="index", contract=None, trading_date="2026-12-02", final_close=1.0, seed=1)
