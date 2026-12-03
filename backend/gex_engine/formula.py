"""
Core GEX formula (foundation, reviewer owned). Pure.

GEX = gamma x open_interest x multiplier x S^2 x 0.01

gamma is per share per 1 index point. The result is US dollars of delta change
for a 1% move in the underlying. If a vendor supplies gamma per contract or a
precomputed GEX, do NOT use this function as is.
"""

from __future__ import annotations

import math

from .config import SignConvention
from .models import OptionType


def gex_per_one_pct(gamma: float, open_interest: float, multiplier: float, spot: float) -> float:
    """Unsigned dollar gamma per 1% move. 0 for zero OI, NaN for non-finite input."""
    if not all(math.isfinite(x) for x in (gamma, open_interest, multiplier, spot)):
        return math.nan
    return gamma * open_interest * multiplier * spot * spot * 0.01


def apply_sign(magnitude: float, option_type: OptionType, sign: SignConvention) -> float:
    return (sign.call if option_type == "call" else sign.put) * magnitude
