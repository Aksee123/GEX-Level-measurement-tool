"""OWNER: B1. Replace the stub body, keep the signature. Port of reference/ts-engine/src/data/validation/validateSnapshot.ts."""

from __future__ import annotations

from ._stub import not_implemented
from .models import ValidatedSnapshot, ValidationFailure


def validate_snapshot(raw: object) -> ValidatedSnapshot | ValidationFailure:
    """Validate an untrusted parsed-JSON snapshot. Never raises for bad data."""
    return not_implemented("B1", "validate_snapshot")
