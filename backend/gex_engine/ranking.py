"""OWNER: B1. Port of reference/ts-engine/src/gex/ranking.ts. Pure: no I/O, no clock."""

from __future__ import annotations

import math

from .config import MethodologyConfig
from .models import RankedLevel, StrikeExposure


def rank_top_levels(ladder: list[StrikeExposure], cfg: MethodologyConfig) -> list[RankedLevel]:
    """Top N by |net_gex| (tie: larger total_absolute_gex, then lower strike). Returned sorted by strike.

    rank 1 = largest |net_gex|. Zero-net strikes are never selected. The input is not mutated.
    """
    top_n = max(0, math.floor(cfg.ranking.top_n))
    candidates = [s for s in ladder if math.isfinite(s.net_gex) and s.net_gex != 0]
    by_rank = sorted(candidates, key=lambda s: (-abs(s.net_gex), -s.total_absolute_gex, s.strike))
    ranked = [RankedLevel(strike=s.strike, net_gex=s.net_gex, rank=i + 1) for i, s in enumerate(by_rank[:top_n])]
    return sorted(ranked, key=lambda r: r.strike)
