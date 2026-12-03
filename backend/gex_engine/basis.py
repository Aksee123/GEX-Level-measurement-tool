"""OWNER: B2. Port of reference/ts-engine/src/mapping/futuresBasis.ts."""

from __future__ import annotations

from ._stub import not_implemented
from .config import MethodologyConfig
from .models import BasisResult, FuturesReference, SnapshotMeta


def compute_basis(meta: SnapshotMeta, futures: FuturesReference | None, cfg: MethodologyConfig) -> BasisResult:
    return not_implemented("B2", "compute_basis")


def map_to_futures(source_price: float, basis: BasisResult) -> float | None:
    return not_implemented("B2", "map_to_futures")
