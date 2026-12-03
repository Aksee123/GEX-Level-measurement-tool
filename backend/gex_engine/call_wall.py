"""OWNER: B1. Port of reference/ts-engine/src/gex/callWall.ts."""

from __future__ import annotations

from ._stub import not_implemented
from .config import MethodologyConfig
from .models import CallWallResult, StrikeExposure


def find_call_wall(ladder: list[StrikeExposure], cfg: MethodologyConfig) -> CallWallResult | None:
    """call_gex: largest call_gex; call_oi: largest call_open_interest. Tie: lower strike. None if all 0."""
    return not_implemented("B1", "find_call_wall")
