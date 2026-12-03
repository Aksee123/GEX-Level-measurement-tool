"""OWNER: B1. Port of reference/ts-engine/src/gex/ranking.ts."""

from __future__ import annotations

from ._stub import not_implemented
from .config import MethodologyConfig
from .models import RankedLevel, StrikeExposure


def rank_top_levels(ladder: list[StrikeExposure], cfg: MethodologyConfig) -> list[RankedLevel]:
    """Top N by |net_gex| (tie: larger total_absolute_gex, then lower strike). Returned sorted by strike."""
    return not_implemented("B1", "rank_top_levels")
