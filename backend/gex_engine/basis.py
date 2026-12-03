"""OWNER: B2. Port of reference/ts-engine/src/mapping/futuresBasis.ts.

Additive basis: basis = futures.price - meta.underlying_price.

- "missing" (basis None): futures is None, its price is not finite, or its symbol
  does not match the underlying (SPX -> ES, NDX -> NQ). An index level is never
  mapped with the wrong instrument.
- "stale" (basis kept, with a warning): the timestamp skew exceeds
  cfg.futures_mapping.max_timestamp_skew_minutes, or a timestamp cannot be parsed.
- "ok" otherwise.
"""

from __future__ import annotations

import math
from datetime import datetime
from decimal import ROUND_HALF_UP, Decimal

from .config import MethodologyConfig
from .models import INSTRUMENT_MAP, BasisResult, FuturesReference, SnapshotMeta

MISSING_FUTURES_WARNING = "Futures reference missing: levels shown on the index scale only."
INDEX_PRICE_UNUSABLE_WARNING = "Index price is not usable, so the futures basis cannot be computed."


def _parse_instant(ts: str) -> datetime | None:
    """ISO 8601 instant with an explicit offset. None when it cannot be parsed or has no offset
    (a time without an offset is not a comparable instant)."""
    try:
        dt = datetime.fromisoformat(ts)
    except (TypeError, ValueError):
        return None
    if dt.tzinfo is None:
        return None
    return dt


def _to_fixed_1(x: float) -> str:
    """JavaScript Number.prototype.toFixed(1) for x >= 0: exact value, ties round up."""
    return str(Decimal(x).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))


def _js_number(x: float) -> str:
    """JavaScript default number formatting for the limit (30 -> "30", 30.5 -> "30.5")."""
    if math.isfinite(x) and float(x).is_integer():
        return str(int(x))
    return repr(float(x))


def compute_basis(meta: SnapshotMeta, futures: FuturesReference | None, cfg: MethodologyConfig) -> BasisResult:
    index_timestamp = meta.snapshot_time

    def missing(warnings: list[str], f: FuturesReference | None) -> BasisResult:
        return BasisResult(
            status="missing",
            basis=None,
            futures_contract=f.contract if f is not None else None,
            futures_price=f.price if f is not None and math.isfinite(f.price) else None,
            futures_timestamp=f.timestamp if f is not None else None,
            index_timestamp=index_timestamp,
            timestamp_skew_minutes=None,
            warnings=warnings,
        )

    if futures is None or not math.isfinite(futures.price):
        return missing([MISSING_FUTURES_WARNING], futures)

    expected = INSTRUMENT_MAP.get(meta.underlying)
    if futures.symbol != expected:
        return missing(
            [
                f"Futures symbol {futures.symbol} does not match {meta.underlying} (expected {expected}). "
                "Levels shown on the index scale only."
            ],
            futures,
        )

    if not math.isfinite(meta.underlying_price):
        return missing([INDEX_PRICE_UNUSABLE_WARNING], futures)

    common = {
        "basis": futures.price - meta.underlying_price,
        "futures_contract": futures.contract,
        "futures_price": futures.price,
        "futures_timestamp": futures.timestamp,
        "index_timestamp": index_timestamp,
    }

    t_fut = _parse_instant(futures.timestamp)
    t_idx = _parse_instant(index_timestamp)
    if t_fut is None or t_idx is None:
        which = f'futures timestamp "{futures.timestamp}"' if t_fut is None else f'index timestamp "{index_timestamp}"'
        return BasisResult(
            status="stale",
            timestamp_skew_minutes=None,
            warnings=[f"Cannot parse the {which}, so the basis timing cannot be checked. Treat mapped levels with care."],
            **common,
        )

    skew = abs((t_fut - t_idx).total_seconds()) / 60
    max_skew = cfg.futures_mapping.max_timestamp_skew_minutes
    if skew > max_skew:
        return BasisResult(
            status="stale",
            timestamp_skew_minutes=skew,
            warnings=[
                f"Futures and index timestamps differ by {_to_fixed_1(skew)} minutes (limit {_js_number(max_skew)}). "
                "The basis may be stale; treat mapped levels with care."
            ],
            **common,
        )

    return BasisResult(status="ok", timestamp_skew_minutes=skew, warnings=[], **common)


def map_to_futures(source_price: float, basis: BasisResult) -> float | None:
    """Index level to futures level. None when basis.status is "missing". The source level is never changed."""
    if basis.status == "missing" or basis.basis is None:
        return None
    return source_price + basis.basis
