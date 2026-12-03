"""OWNER: B2. Port of reference/ts-engine/src/gex/gammaFlip.ts, vectorized with numpy."""

from __future__ import annotations

from ._stub import not_implemented
from .config import MethodologyConfig
from .models import GammaFlipResult, OptionRecord, SnapshotMeta


def compute_gamma_flip(records: list[OptionRecord], meta: SnapshotMeta, cfg: MethodologyConfig) -> GammaFlipResult:
    """Price-dependent flip: BS reprice on a grid, sign changes, linear interpolation."""
    return not_implemented("B2", "compute_gamma_flip")
