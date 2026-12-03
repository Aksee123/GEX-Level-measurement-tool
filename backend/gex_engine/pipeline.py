"""OWNER: B1. Port of buildSnapshotResult in reference/ts-engine/src/services/snapshotService.ts.

Pure: validated snapshot in, API result out. computed_at is passed in, never read from the clock.
"""

from __future__ import annotations

import math
from decimal import ROUND_HALF_UP, Decimal

from .aggregation import aggregate_by_expiration, aggregate_by_strike
from .basis import compute_basis, map_to_futures
from .call_wall import find_call_wall
from .config import DEFAULT_METHODOLOGY, MethodologyConfig
from .gamma_flip import compute_gamma_flip
from .models import (
    INSTRUMENT_MAP,
    BasisResult,
    CalculationMetadata,
    GexLevel,
    LevelKind,
    SnapshotResultOk,
    Underlying,
    ValidatedSnapshot,
    ValidationSummary,
)
from .ranking import rank_top_levels

SYNTHETIC_WARNING = "SYNTHETIC DATA: this snapshot was generated for testing. It is not market data."


# ---------------------------------------------------------------------------
# JS number formatting, so labels and warnings read exactly like the TS engine
# ---------------------------------------------------------------------------


def js_number_str(x: float) -> str:
    """String(x) in JS for ordinary values: 6000 -> "6000", 6012.5 -> "6012.5"."""
    if math.isfinite(x) and float(x).is_integer() and abs(x) < 1e21:
        return str(int(x))
    return repr(float(x))


def js_to_fixed(x: float, digits: int) -> str:
    """Number.prototype.toFixed: rounds the exact binary value, ties away from zero."""
    if not math.isfinite(x) or abs(x) >= 1e21:
        return js_number_str(x)
    if x == 0:
        x = 0.0  # JS prints -0 as "0.00"; a small negative like -0.001 stays "-0.00" in both
    q = Decimal(x).quantize(Decimal(1).scaleb(-digits), rounding=ROUND_HALF_UP)
    return f"{q:f}"


def _pct(x: float) -> str:
    """`${+(x * 100).toFixed(4)}%`"""
    return f"{js_number_str(float(js_to_fixed(x * 100, 4)))}%"


def _gamma_flip_method_text(cfg: MethodologyConfig, selection_rule: str) -> str:
    g = cfg.gamma_flip
    return (
        f"Black-Scholes reprice on a price grid (spot -{_pct(g.range_below_pct)} to +{_pct(g.range_above_pct)}, "
        f"step {_pct(g.step_pct)} of spot), linear interpolation of sign changes; selection {selection_rule}"
    )


def _level(
    *,
    id: str,  # noqa: A002  (mirrors the JSON field)
    kind: LevelKind,
    label: str,
    source_price: float,
    exposure: float | None,
    underlying: Underlying,
    basis: BasisResult,
    rank: int | None = None,
) -> GexLevel:
    instrument = INSTRUMENT_MAP[underlying]
    return GexLevel(
        id=id,
        kind=kind,
        label=label,
        source_underlying=underlying,
        mapped_instrument=instrument,
        source_price=source_price,
        mapped_price=map_to_futures(source_price, basis),
        exposure=exposure,
        rank=rank,
    )


def build_snapshot_result(
    snapshot: ValidatedSnapshot,
    cfg: MethodologyConfig = DEFAULT_METHODOLOGY,
    *,
    computed_at: str,
) -> SnapshotResultOk:
    """Pure pipeline: validated snapshot to the full API result. computed_at is passed in."""
    meta, records, futures = snapshot.meta, snapshot.records, snapshot.futures
    underlying = meta.underlying
    instrument = INSTRUMENT_MAP[underlying]

    ladder = aggregate_by_strike(records, cfg)
    by_expiration = aggregate_by_expiration(records, cfg)
    top_levels = rank_top_levels(ladder, cfg)
    call_wall = find_call_wall(ladder, cfg)
    gamma_flip = compute_gamma_flip(records, meta, cfg)
    basis = compute_basis(meta, futures, cfg)

    levels: list[GexLevel] = [
        _level(
            id=f"top_gex:{js_number_str(t.strike)}",
            kind="top_gex",
            label=f"#{t.rank} {js_number_str(t.strike)}",
            source_price=t.strike,
            exposure=t.net_gex,
            rank=t.rank,
            underlying=underlying,
            basis=basis,
        )
        for t in top_levels
    ]
    if gamma_flip.selected is not None:
        levels.append(
            _level(
                id="gamma_flip",
                kind="gamma_flip",
                label="Gamma flip",
                source_price=gamma_flip.selected,
                exposure=None,
                underlying=underlying,
                basis=basis,
            )
        )
    if call_wall is not None:
        levels.append(
            _level(
                id="call_wall",
                kind="call_wall",
                label="Call wall",
                source_price=call_wall.strike,
                exposure=call_wall.value,
                underlying=underlying,
                basis=basis,
            )
        )
    # Stable sort: on equal prices the input order (top levels, flip, wall) is kept.
    levels.sort(key=lambda lv: lv.source_price)

    warnings: list[str] = []
    if meta.synthetic:
        warnings.append(SYNTHETIC_WARNING)
    if snapshot.rejected_count > 0:
        warnings.append(
            f"{snapshot.rejected_count} of {snapshot.accepted_count + snapshot.rejected_count} "
            "option rows were rejected by validation and are not used."
        )
    warnings.extend(basis.warnings)
    if gamma_flip.excluded_records > 0:
        warnings.append(
            f"{gamma_flip.excluded_records} records were excluded from the gamma flip reprice "
            "(no usable implied volatility or too close to expiry)."
        )
    if gamma_flip.status == "none_in_range":
        warnings.append(
            f"No gamma flip in the grid range {js_to_fixed(gamma_flip.grid.min, 2)} to "
            f"{js_to_fixed(gamma_flip.grid.max, 2)}. No flip level is shown."
        )
    elif gamma_flip.status == "unavailable":
        reason = gamma_flip.reason if gamma_flip.reason is not None else "no reason given"
        warnings.append(f"Gamma flip unavailable: {reason}")
    if len(gamma_flip.crossings) > 1:
        crossings = ", ".join(js_to_fixed(c, 2) for c in gamma_flip.crossings)
        warnings.append(
            f"{len(gamma_flip.crossings)} zero crossings found in the gamma profile ({crossings}); "
            f"the one shown is chosen by the rule: {gamma_flip.selection_rule}."
        )

    metadata = CalculationMetadata(
        trading_date=meta.trading_date,
        snapshot_time=meta.snapshot_time,
        data_source=meta.source,
        synthetic=meta.synthetic,
        gex_convention=f"{cfg.gex_formula}. {cfg.sign.label}",
        gex_units=cfg.gex_units,
        call_wall_method=cfg.call_wall.label,
        ranking_method=cfg.ranking.label,
        gamma_flip_method=_gamma_flip_method_text(cfg, gamma_flip.selection_rule),
        expiration_universe=cfg.expiration_universe,
        # None is omitted from the JSON, matching the TS conditional spreads.
        futures_contract=basis.futures_contract,
        futures_basis=basis.basis,
        mapping_timestamp=basis.futures_timestamp,
        computed_at=computed_at,
        warnings=warnings,
    )

    return SnapshotResultOk(
        underlying=underlying,
        instrument=instrument,
        underlying_price=meta.underlying_price,
        metadata=metadata,
        validation=ValidationSummary(
            accepted=snapshot.accepted_count,
            rejected=snapshot.rejected_count,
            issues=list(snapshot.issues),
        ),
        ladder=ladder,
        by_expiration=by_expiration,
        levels=levels,
        top_levels=top_levels,
        gamma_flip=gamma_flip,
        call_wall=call_wall,
        basis=basis,
    )
