"""OWNER: B1. Port of buildSnapshotResult in reference/ts-engine/src/services/snapshotService.ts."""

from __future__ import annotations

from ._stub import not_implemented
from .config import DEFAULT_METHODOLOGY, MethodologyConfig
from .models import SnapshotResultOk, ValidatedSnapshot


def build_snapshot_result(
    snapshot: ValidatedSnapshot,
    cfg: MethodologyConfig = DEFAULT_METHODOLOGY,
    *,
    computed_at: str,
) -> SnapshotResultOk:
    """Pure pipeline: validated snapshot to the full API result. computed_at is passed in."""
    return not_implemented("B1", "build_snapshot_result")
