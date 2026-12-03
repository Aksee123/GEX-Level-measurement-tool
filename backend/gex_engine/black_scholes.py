"""
Black-Scholes helpers (foundation, reviewer owned). Pure.
Scalar functions for clarity, plus a numpy version for the gamma-flip grid.
"""

from __future__ import annotations

import math
from datetime import date, datetime, time
from zoneinfo import ZoneInfo

import numpy as np

NY = ZoneInfo("America/New_York")
SECONDS_PER_YEAR = 365 * 24 * 60 * 60
_SQRT_2PI = math.sqrt(2 * math.pi)


def norm_pdf(x: float) -> float:
    return math.exp(-0.5 * x * x) / _SQRT_2PI


def bs_gamma(S: float, K: float, T: float, sigma: float, r: float = 0.0, q: float = 0.0) -> float:  # noqa: N803
    """Black-Scholes-Merton gamma per share per 1 point. Same for calls and puts. NaN for unusable input."""
    if not (S > 0 and K > 0 and T > 0 and sigma > 0):
        return math.nan
    sqrt_t = math.sqrt(T)
    d1 = (math.log(S / K) + (r - q + 0.5 * sigma * sigma) * T) / (sigma * sqrt_t)
    return math.exp(-q * T) * norm_pdf(d1) / (S * sigma * sqrt_t)


def bs_gamma_np(S: np.ndarray | float, K: np.ndarray, T: np.ndarray, sigma: np.ndarray,  # noqa: N803
                r: float = 0.0, q: float = 0.0) -> np.ndarray:
    """Vectorized bs_gamma. Inputs broadcast. Callers must pre-filter unusable rows (T>0, sigma>0, K>0)."""
    S = np.asarray(S, dtype=float)  # noqa: N806
    sqrt_t = np.sqrt(T)
    d1 = (np.log(S / K) + (r - q + 0.5 * sigma * sigma) * T) / (sigma * sqrt_t)
    return np.exp(-q * T) * np.exp(-0.5 * d1 * d1) / _SQRT_2PI / (S * sigma * sqrt_t)


def expiry_instant(expiration: str, time_et: str = "16:00") -> datetime | None:
    """Aware UTC datetime of expiration date at the given New York clock time. None for bad input."""
    try:
        d = date.fromisoformat(expiration)
        hh, mm = (int(x) for x in time_et.split(":"))
        if len(expiration) != 10:
            return None
        return datetime.combine(d, time(hh, mm), tzinfo=NY)
    except (ValueError, TypeError):
        return None


def time_to_expiry_years(valuation_time_iso: str, expiration: str, expiry_time_et: str = "16:00") -> float:
    """ACT/365 year fraction from valuation time to expiry. <= 0 when expired, NaN for bad input."""
    exp = expiry_instant(expiration, expiry_time_et)
    try:
        v = datetime.fromisoformat(valuation_time_iso)
    except (ValueError, TypeError):
        return math.nan
    if exp is None or v.tzinfo is None:
        return math.nan
    return (exp - v).total_seconds() / SECONDS_PER_YEAR
