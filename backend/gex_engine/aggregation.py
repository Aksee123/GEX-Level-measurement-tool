"""OWNER: B1. Port of reference/ts-engine/src/gex/aggregation.ts. Pure: no I/O, no clock."""

from __future__ import annotations

import math
from collections.abc import Callable, Hashable
from dataclasses import dataclass
from typing import TypeVar

from .config import MethodologyConfig
from .formula import apply_sign, gex_per_one_pct
from .models import ExpirationExposure, OptionRecord, StrikeExposure

K = TypeVar("K", bound=Hashable)


@dataclass(slots=True)
class _Sums:
    call_gex: float = 0.0
    put_gex: float = 0.0
    call_open_interest: float = 0.0
    put_open_interest: float = 0.0


def _sum_by(records: list[OptionRecord], key_of: Callable[[OptionRecord], K]) -> dict[K, _Sums]:
    """Group records by a key and sum unsigned call/put magnitudes and OI, in record order.

    A record whose magnitude is not finite is skipped entirely (neither its GEX
    nor its OI is counted). Validation should already have rejected it.
    """
    groups: dict[K, _Sums] = {}
    for r in records:
        magnitude = gex_per_one_pct(r.gamma, r.open_interest, r.multiplier, r.underlying_price)
        if not math.isfinite(magnitude):
            continue
        s = groups.setdefault(key_of(r), _Sums())
        if r.option_type == "call":
            s.call_gex += magnitude
            s.call_open_interest += r.open_interest
        else:
            s.put_gex += magnitude
            s.put_open_interest += r.open_interest
    return groups


def _net_of(s: _Sums, cfg: MethodologyConfig) -> float:
    """net_gex = sign.call * call_gex + sign.put * put_gex, from the configured convention."""
    return apply_sign(s.call_gex, "call", cfg.sign) + apply_sign(s.put_gex, "put", cfg.sign)


def aggregate_by_strike(records: list[OptionRecord], cfg: MethodologyConfig) -> list[StrikeExposure]:
    """Per-strike exposure over all expirations, ascending by strike."""
    groups = _sum_by(records, lambda r: r.strike)
    return [
        StrikeExposure(
            strike=strike,
            call_gex=s.call_gex,
            put_gex=s.put_gex,
            net_gex=_net_of(s, cfg),
            total_absolute_gex=s.call_gex + s.put_gex,
            call_open_interest=s.call_open_interest,
            put_open_interest=s.put_open_interest,
        )
        for strike, s in sorted(groups.items(), key=lambda kv: kv[0])
    ]


def aggregate_by_expiration(records: list[OptionRecord], cfg: MethodologyConfig) -> list[ExpirationExposure]:
    """Diagnostics: exposure per expiration, ascending by date (YYYY-MM-DD string order is date order)."""
    groups = _sum_by(records, lambda r: r.expiration)
    return [
        ExpirationExposure(expiration=expiration, call_gex=s.call_gex, put_gex=s.put_gex, net_gex=_net_of(s, cfg))
        for expiration, s in sorted(groups.items(), key=lambda kv: kv[0])
    ]
