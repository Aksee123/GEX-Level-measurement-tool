"""
Golden-file helpers (foundation, reviewer owned).

tests/golden/*.result.json were produced by the TypeScript reference engine
(reference/ts-engine) on the same fixtures with computedAt fixed to
2026-12-03T00:00:00.000Z. The Python engine must match them.
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

BACKEND = Path(__file__).resolve().parents[1]
GOLDEN_DIR = BACKEND / "tests" / "golden"
FIXTURES_DIR = BACKEND / "data" / "fixtures"
GOLDEN_COMPUTED_AT = "2026-12-03T00:00:00.000Z"


def load_golden(name: str) -> dict[str, Any]:
    """name like 'SPX_2026-12-02' or 'SPX_2026-12-02.call_oi_top5'."""
    return json.loads((GOLDEN_DIR / f"{name}.result.json").read_text())


def load_fixture(name: str) -> dict[str, Any]:
    return json.loads((FIXTURES_DIR / f"{name}.json").read_text())


def assert_close(actual: Any, expected: Any, *, rel: float = 1e-9, abs_tol: float = 1e-6, path: str = "$",
                 ignore: frozenset[str] = frozenset()) -> None:
    """Deep compare JSON-like values. Numbers with tolerance; a missing key equals None.
    Keys named in `ignore` (anywhere in the tree) are skipped, e.g. {"message"}."""
    if isinstance(expected, dict):
        assert isinstance(actual, dict), f"{path}: expected object, got {type(actual).__name__}"
        for k in sorted(set(expected) | set(actual)):
            if k in ignore:
                continue
            assert_close(actual.get(k), expected.get(k), rel=rel, abs_tol=abs_tol, path=f"{path}.{k}", ignore=ignore)
    elif isinstance(expected, list):
        assert isinstance(actual, list), f"{path}: expected list, got {type(actual).__name__}"
        assert len(actual) == len(expected), f"{path}: length {len(actual)} != {len(expected)}"
        for i, (a, e) in enumerate(zip(actual, expected, strict=True)):
            assert_close(a, e, rel=rel, abs_tol=abs_tol, path=f"{path}[{i}]", ignore=ignore)
    elif isinstance(expected, bool) or expected is None or isinstance(expected, str):
        assert actual == expected, f"{path}: {actual!r} != {expected!r}"
    elif isinstance(expected, (int, float)):
        assert isinstance(actual, (int, float)) and not isinstance(actual, bool), f"{path}: not a number: {actual!r}"
        assert math.isclose(actual, expected, rel_tol=rel, abs_tol=abs_tol), f"{path}: {actual!r} != {expected!r}"
    else:
        raise AssertionError(f"{path}: unsupported type {type(expected).__name__}")
