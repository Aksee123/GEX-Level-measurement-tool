"""OWNER: B2. Synthetic intraday candles for the price chart. Pure and deterministic.

These bars are NOT market data. They only give the levels a plausible price
context on the chart. The generator is a log random walk; nothing about it is
calibrated to real ES, NQ, SPX or NDX behaviour beyond a rough daily volatility.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta

import numpy as np

from .black_scholes import NY
from .models import Candle, CandleSeries, PriceScaleKind

GENERATOR_VERSION = "v2"
SESSION_OPEN_ET = time(9, 30)
BAR_MINUTES = 5
BARS_PER_SESSION = 78  # 09:30 to 16:00 New York time in 5-minute bars
SUB_STEPS_PER_BAR = 4
# Standard deviation of the overnight gap, as a fraction of the daily volatility.
OVERNIGHT_GAP_VOL_FRACTION = 0.3


@dataclass(frozen=True)
class _SymbolSpec:
    daily_vol: float  # log-return standard deviation over one regular session
    tick: float
    decimals: int  # decimals of the tick, for clean rounding


_SPECS: dict[str, _SymbolSpec] = {
    "ES": _SymbolSpec(daily_vol=0.009, tick=0.25, decimals=2),
    "SPX": _SymbolSpec(daily_vol=0.009, tick=0.01, decimals=2),
    "NQ": _SymbolSpec(daily_vol=0.012, tick=0.25, decimals=2),
    "NDX": _SymbolSpec(daily_vol=0.012, tick=0.01, decimals=2),
}


def candle_source_text(seed: int) -> str:
    return f"SYNTHETIC candles, generator {GENERATOR_VERSION}, seed={seed}. Not market data."


def session_dates(trading_date: str, sessions: int) -> list[date]:
    """The `sessions` weekdays ending on trading_date (inclusive when it is a weekday), ascending.
    Exchange holidays are NOT modelled: every Monday to Friday counts as a session."""
    d = date.fromisoformat(trading_date)
    out: list[date] = []
    while len(out) < sessions:
        if d.weekday() < 5:
            out.append(d)
        d -= timedelta(days=1)
    return out[::-1]


def _bar_times(day: date) -> list[int]:
    """Bar open times in UTC seconds for one regular session (09:30 to 15:55 New York time)."""
    start = datetime.combine(day, SESSION_OPEN_ET, tzinfo=NY)
    return [int((start + timedelta(minutes=BAR_MINUTES * i)).timestamp()) for i in range(BARS_PER_SESSION)]


def generate_candles(
    *,
    symbol: str,
    scale: PriceScaleKind,
    contract: str | None,
    trading_date: str,
    final_close: float,
    seed: int,
    sessions: int = 3,
) -> CandleSeries:
    """Regular-session 5-minute bars for `sessions` weekdays ending on trading_date.
    The last bar closes exactly at final_close. Always synthetic=True.

    Sessions skip Saturdays and Sundays only; exchange holidays are not modelled.
    Each session runs 09:30 to 16:00 America/New_York (78 bars), `time` is the bar
    open in UTC seconds. Randomness comes only from numpy.random.default_rng(seed),
    so the same arguments always give the same bars.

    Raises ValueError for an unknown symbol, a bad date, sessions < 1 or a
    final_close that is not a finite number > 0.
    """
    spec = _SPECS.get(symbol)
    if spec is None:
        raise ValueError(f"Unknown symbol {symbol!r}; expected one of {sorted(_SPECS)}.")
    if sessions < 1:
        raise ValueError("sessions must be >= 1.")
    if not (math.isfinite(final_close) and final_close > 0):
        raise ValueError(f"final_close {final_close!r} must be a finite number > 0.")
    days = session_dates(trading_date, sessions)

    rng = np.random.default_rng(seed)
    steps = BARS_PER_SESSION * SUB_STEPS_PER_BAR
    step_vol = spec.daily_vol / math.sqrt(steps)
    increments = rng.normal(0.0, step_vol, size=(sessions, steps))
    gaps = rng.normal(0.0, spec.daily_vol * OVERNIGHT_GAP_VOL_FRACTION, size=sessions)

    # Log price path. Each session starts from the previous close plus an overnight gap.
    opens = np.empty((sessions, BARS_PER_SESSION))
    highs = np.empty_like(opens)
    lows = np.empty_like(opens)
    closes = np.empty_like(opens)
    level = 0.0
    for s in range(sessions):
        if s > 0:
            level += gaps[s]
        path = level + np.cumsum(increments[s])  # (steps,)
        sub = path.reshape(BARS_PER_SESSION, SUB_STEPS_PER_BAR)
        bar_open = np.concatenate(([level], sub[:-1, -1]))
        opens[s] = bar_open
        closes[s] = sub[:, -1]
        highs[s] = np.maximum(bar_open, sub.max(axis=1))
        lows[s] = np.minimum(bar_open, sub.min(axis=1))
        level = float(path[-1])

    # Scale so the last close lands on final_close.
    scale_factor = final_close / math.exp(level)

    def to_price(x: np.ndarray) -> np.ndarray:
        ticks = np.round(np.exp(x) * scale_factor / spec.tick)
        return np.round(ticks * spec.tick, spec.decimals)

    o, h, lo, c = (to_price(a).ravel() for a in (opens, highs, lows, closes))
    # Rounding is monotonic, so OHLC order survives it; the last close is then set exactly.
    c[-1] = final_close
    h = np.maximum(h, np.maximum(o, c))
    lo = np.minimum(lo, np.minimum(o, c))

    times = [t for d in days for t in _bar_times(d)]
    candles = [
        Candle(time=t, open=float(o[i]), high=float(h[i]), low=float(lo[i]), close=float(c[i]))
        for i, t in enumerate(times)
    ]
    return CandleSeries(
        symbol=symbol,
        scale=scale,
        contract=contract,
        trading_date=trading_date,
        interval="5m",
        synthetic=True,
        source=candle_source_text(seed),
        candles=candles,
    )
