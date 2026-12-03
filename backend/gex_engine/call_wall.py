"""OWNER: B1. Port of reference/ts-engine/src/gex/callWall.ts. Pure: no I/O, no clock."""

from __future__ import annotations

import math

from .config import MethodologyConfig
from .models import CallWallResult, StrikeExposure


def find_call_wall(ladder: list[StrikeExposure], cfg: MethodologyConfig) -> CallWallResult | None:
    """call_gex: largest call_gex; call_oi: largest call_open_interest. Tie: lower strike. None if all 0.

    The two methods are never mixed.
    """
    method = cfg.call_wall.method

    def value_of(s: StrikeExposure) -> float:
        return s.call_gex if method == "call_gex" else s.call_open_interest

    best: StrikeExposure | None = None
    for s in ladder:
        v = value_of(s)
        if not math.isfinite(v) or v <= 0:
            continue
        if best is None:
            best = s
            continue
        bv = value_of(best)
        if v > bv or (v == bv and s.strike < best.strike):
            best = s

    return None if best is None else CallWallResult(strike=best.strike, value=value_of(best), method=method)
