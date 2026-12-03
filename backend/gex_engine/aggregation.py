"""OWNER: B1. Port of reference/ts-engine/src/gex/aggregation.ts."""

from __future__ import annotations

from ._stub import not_implemented
from .config import MethodologyConfig
from .models import ExpirationExposure, OptionRecord, StrikeExposure


def aggregate_by_strike(records: list[OptionRecord], cfg: MethodologyConfig) -> list[StrikeExposure]:
    """Per-strike exposure over all expirations, ascending by strike."""
    return not_implemented("B1", "aggregate_by_strike")


def aggregate_by_expiration(records: list[OptionRecord], cfg: MethodologyConfig) -> list[ExpirationExposure]:
    """Diagnostics: exposure per expiration, ascending by date."""
    return not_implemented("B1", "aggregate_by_expiration")
