"""OWNER: B2. Synthetic intraday candles for the price chart. Pure and deterministic."""

from __future__ import annotations

from ._stub import not_implemented
from .models import CandleSeries, PriceScaleKind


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
    The last bar closes exactly at final_close. Always synthetic=True."""
    return not_implemented("B2", "generate_candles")
