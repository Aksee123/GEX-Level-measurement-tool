"""build_snapshot_result parity with the v1 TS engine (tests/golden).

Two layers:
1. Full parity: the real pipeline, including B2's gamma flip and basis. Skips
   while B2's modules still raise NotImplementedError; the reviewer runs it
   un-skipped after merging.
2. Assembly parity: B2's outputs are taken from the golden file and injected,
   so B1's own work (levels, ids, labels, sort order, warnings, metadata) is
   checked against the TS output today, independent of B2.
"""

from __future__ import annotations

from typing import Any

import pytest
from parity import GOLDEN_COMPUTED_AT, assert_close, load_fixture, load_golden

from gex_engine import pipeline
from gex_engine.config import DEFAULT_METHODOLOGY, MethodologyConfig, with_overrides
from gex_engine.models import BasisResult, GammaFlipResult, ValidatedSnapshot
from gex_engine.pipeline import SYNTHETIC_WARNING, build_snapshot_result, js_number_str, js_to_fixed
from gex_engine.validation import validate_snapshot

TOP5 = with_overrides(call_wall_method="call_oi", top_n=5)

CASES: list[tuple[str, str, MethodologyConfig, frozenset[str]]] = [
    ("SPX_2026-12-01", "SPX_2026-12-01", DEFAULT_METHODOLOGY, frozenset({"message"})),
    ("SPX_2026-12-02", "SPX_2026-12-02", DEFAULT_METHODOLOGY, frozenset({"message"})),
    ("NDX_2026-12-01", "NDX_2026-12-01", DEFAULT_METHODOLOGY, frozenset({"message"})),
    ("NDX_2026-12-02", "NDX_2026-12-02", DEFAULT_METHODOLOGY, frozenset({"message"})),
    # The Python ranking label follows top_n ("Top 5"); the TS golden kept the default label.
    ("SPX_2026-12-02", "SPX_2026-12-02.call_oi_top5", TOP5, frozenset({"message", "rankingMethod"})),
]
IDS = [c[1] for c in CASES]


def _snapshot(name: str) -> ValidatedSnapshot:
    snap = validate_snapshot(load_fixture(name))
    assert isinstance(snap, ValidatedSnapshot)
    return snap


def _dump(result: Any) -> dict[str, Any]:
    return result.model_dump(by_alias=True, mode="json")


# ---------------------------------------------------------------------------
# 1. Full pipeline parity (needs B2)
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("fixture, golden_name, cfg, ignore", CASES, ids=IDS)
def test_full_pipeline_parity(fixture, golden_name, cfg, ignore):
    try:
        result = build_snapshot_result(_snapshot(fixture), cfg, computed_at=GOLDEN_COMPUTED_AT)
    except NotImplementedError:
        pytest.skip("waiting for B2")
    assert_close(_dump(result), load_golden(golden_name), rel=1e-9, ignore=ignore)


# ---------------------------------------------------------------------------
# 2. Assembly parity with B2's outputs injected from the golden file
# ---------------------------------------------------------------------------


def _inject_b2(monkeypatch: pytest.MonkeyPatch, golden: dict[str, Any]) -> None:
    flip = GammaFlipResult.model_validate(golden["gammaFlip"])
    basis = BasisResult.model_validate(golden["basis"])

    def fake_map(source_price: float, b: BasisResult) -> float | None:
        # Same rule as mapToFutures in the TS reference: additive basis, None when missing.
        return None if b.status == "missing" or b.basis is None else source_price + b.basis

    monkeypatch.setattr(pipeline, "compute_gamma_flip", lambda records, meta, cfg: flip)
    monkeypatch.setattr(pipeline, "compute_basis", lambda meta, futures, cfg: basis)
    monkeypatch.setattr(pipeline, "map_to_futures", fake_map)


@pytest.mark.parametrize("fixture, golden_name, cfg, ignore", CASES, ids=IDS)
def test_assembly_parity_with_injected_flip_and_basis(monkeypatch, fixture, golden_name, cfg, ignore):
    golden = load_golden(golden_name)
    _inject_b2(monkeypatch, golden)
    result = build_snapshot_result(_snapshot(fixture), cfg, computed_at=GOLDEN_COMPUTED_AT)
    out = _dump(result)
    assert_close(out, golden, rel=1e-9, ignore=ignore)
    # Exact strings, not only shape: warnings, level ids and labels must equal the TS output.
    assert out["metadata"]["warnings"] == golden["metadata"]["warnings"]
    assert [(lv["id"], lv["label"]) for lv in out["levels"]] == [(lv["id"], lv["label"]) for lv in golden["levels"]]
    assert out["metadata"]["gammaFlipMethod"] == golden["metadata"]["gammaFlipMethod"]


def test_top5_ranking_label_follows_top_n(monkeypatch):
    _inject_b2(monkeypatch, load_golden("SPX_2026-12-02.call_oi_top5"))
    result = build_snapshot_result(_snapshot("SPX_2026-12-02"), TOP5, computed_at=GOLDEN_COMPUTED_AT)
    assert result.metadata.ranking_method == "Top 5 strikes by absolute net GEX (all expirations)"
    assert result.metadata.call_wall_method == "Strike with the largest call open interest"


def test_missing_basis_omits_futures_metadata_and_mapped_prices(monkeypatch):
    golden = load_golden("NDX_2026-12-01")  # no futures reference in this fixture
    _inject_b2(monkeypatch, golden)
    out = _dump(build_snapshot_result(_snapshot("NDX_2026-12-01"), computed_at=GOLDEN_COMPUTED_AT))
    for key in ("futuresContract", "futuresBasis", "mappingTimestamp"):
        assert key not in out["metadata"]
    assert all(lv["mappedPrice"] is None for lv in out["levels"])
    assert "rank" not in next(lv for lv in out["levels"] if lv["kind"] == "call_wall")


# ---------------------------------------------------------------------------
# Warning branches the fixtures do not reach (hand-written expected strings, copied from the TS file)
# ---------------------------------------------------------------------------


def _flip(**over: Any) -> GammaFlipResult:
    base: dict[str, Any] = {
        "status": "found",
        "crossings": [],
        "selected": None,
        "selection_rule": "nearest_to_spot",
        "grid": {"min": 5100.0, "max": 6900.0, "step": 15.0},
        "profile": [],
        "excluded_records": 0,
    }
    base.update(over)
    return GammaFlipResult.model_validate(base)


def _warnings(monkeypatch, flip: GammaFlipResult) -> list[str]:
    golden = load_golden("SPX_2026-12-02")
    _inject_b2(monkeypatch, golden)
    monkeypatch.setattr(pipeline, "compute_gamma_flip", lambda records, meta, cfg: flip)
    result = build_snapshot_result(_snapshot("SPX_2026-12-02"), computed_at=GOLDEN_COMPUTED_AT)
    assert result.metadata.warnings[0] == SYNTHETIC_WARNING
    return result.metadata.warnings[1:]


def test_warning_none_in_range(monkeypatch):
    assert _warnings(monkeypatch, _flip(status="none_in_range", grid={"min": 5100.004, "max": 6899.996, "step": 15})) == [
        "No gamma flip in the grid range 5100.00 to 6900.00. No flip level is shown."
    ]


def test_warning_unavailable_with_and_without_reason(monkeypatch):
    assert _warnings(monkeypatch, _flip(status="unavailable", reason="no usable IV")) == [
        "Gamma flip unavailable: no usable IV"
    ]
    assert _warnings(monkeypatch, _flip(status="unavailable")) == ["Gamma flip unavailable: no reason given"]


def test_warning_excluded_records_and_multiple_crossings(monkeypatch):
    flip = _flip(excluded_records=3, crossings=[5950.125, 6010.5], selected=5950.125)
    assert _warnings(monkeypatch, flip) == [
        "3 records were excluded from the gamma flip reprice (no usable implied volatility or too close to expiry).",
        "2 zero crossings found in the gamma profile (5950.13, 6010.50); the one shown is chosen by the rule: nearest_to_spot.",
    ]


def test_level_sort_is_stable_top_then_flip_then_wall(monkeypatch):
    golden = load_golden("SPX_2026-12-02")
    _inject_b2(monkeypatch, golden)
    wall_strike = golden["callWall"]["strike"]  # 6100: also a top level? use it as the flip price to force a tie
    monkeypatch.setattr(pipeline, "compute_gamma_flip", lambda r, m, c: _flip(selected=float(wall_strike)))
    out = _dump(build_snapshot_result(_snapshot("SPX_2026-12-02"), computed_at=GOLDEN_COMPUTED_AT))
    at_wall = [lv["kind"] for lv in out["levels"] if lv["sourcePrice"] == wall_strike]
    expected = (["top_gex"] if any(t["strike"] == wall_strike for t in golden["topLevels"]) else []) + ["gamma_flip", "call_wall"]
    assert at_wall == expected
    prices = [lv["sourcePrice"] for lv in out["levels"]]
    assert prices == sorted(prices)


# ---------------------------------------------------------------------------
# JS number formatting helpers (expected values checked in node)
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("x, digits, expected", [
    (1.03125, 4, "1.0313"),  # exact binary tie: JS rounds up, Python's format would give 1.0312
    (0.125, 2, "0.13"),
    (-1.005, 2, "-1.00"),
    (-0.001, 2, "-0.00"),
    (-0.0, 2, "0.00"),
    (5995.374997630326, 2, "5995.37"),
    (15.000000000000002, 4, "15.0000"),
])
def test_js_to_fixed(x, digits, expected):
    assert js_to_fixed(x, digits) == expected


@pytest.mark.parametrize("x, expected", [(6000.0, "6000"), (6012.5, "6012.5"), (0.25, "0.25"), (21075, "21075")])
def test_js_number_str(x, expected):
    assert js_number_str(x) == expected
