"""OWNER: B2. Port of reference/ts-engine/src/gex/gammaFlip.ts, vectorized with numpy.

Price-dependent gamma flip: for each grid price P, every usable option's gamma is
repriced with Black-Scholes at spot P (same IV, T from the snapshot time), signed
GEX is computed with S = P and summed. Zero crossings of that profile are found
with linear interpolation, and one is selected by the configured rule.
"""

from __future__ import annotations

import math

import numpy as np

from .black_scholes import bs_gamma_np, time_to_expiry_years
from .config import MethodologyConfig
from .models import GammaFlipResult, GammaProfilePoint, GridSpec, OptionRecord, SnapshotMeta

# Relative tolerance used to include the grid's upper bound and to snap the spot point
# (numerical tolerance, not a methodology rule; same value as the TS reference).
GRID_REL_TOLERANCE = 1e-9

NEAREST_TO_SPOT_RULE = "nearest_to_spot: the crossing closest to the index spot price; on a tie, the lower price"
REASON_BAD_GRID = "Index price or grid settings are not usable, so the gamma profile cannot be built."
REASON_NO_RECORDS = "No option records, so the gamma profile cannot be built."


def _reason_no_usable(excluded: int) -> str:
    return (
        f"No usable records for the reprice: all {excluded} records lack a positive implied volatility, "
        "have an unusable expiry, or expire within the minimum time to expiry."
    )


def _selection_rule_text(cfg: MethodologyConfig) -> str:
    if cfg.gamma_flip.selection == "nearest_to_spot":
        return NEAREST_TO_SPOT_RULE
    raise ValueError(f"Unknown gamma flip selection rule: {cfg.gamma_flip.selection!r}")


def _build_grid(spot: float, cfg: MethodologyConfig) -> tuple[GridSpec, list[float]]:
    """Grid prices from min to max inclusive, built as min + i * step to avoid float drift."""
    gf = cfg.gamma_flip
    lo = spot * (1 - gf.range_below_pct)
    hi = spot * (1 + gf.range_above_pct)
    step = spot * gf.step_pct
    grid = GridSpec(min=lo, max=hi, step=step)
    if not (step > 0) or not (hi >= lo):
        return grid, []
    tol = abs(hi) * GRID_REL_TOLERANCE
    count = math.floor((hi - lo + tol) / step)
    prices: list[float] = []
    for i in range(count + 1):
        p = lo + i * step
        # When the range is a whole number of steps, min + i * step lands on spot up to
        # rounding error. Snap it so spot is exactly a grid point.
        if abs(p - spot) <= abs(spot) * GRID_REL_TOLERANCE:
            p = spot
        prices.append(p)
    return grid, prices


def find_crossings(profile: list[GammaProfilePoint]) -> list[float]:
    """Zero crossings of a sampled profile, ascending.

    - A point whose value is exactly 0 is itself a crossing (neighbours do not add another).
    - Between two points with strictly opposite signs, the zero is linearly interpolated.
    - Non-finite values break the chain (no crossing is inferred across them).
    """
    out: list[float] = []
    n = len(profile)
    for i in range(n):
        a = profile[i]
        if not math.isfinite(a.net_gex):
            continue
        if a.net_gex == 0:
            out.append(a.price)
            continue
        if i + 1 >= n:
            continue
        b = profile[i + 1]
        if not math.isfinite(b.net_gex) or b.net_gex == 0:
            continue
        if (a.net_gex > 0) != (b.net_gex > 0):
            out.append(a.price + ((b.price - a.price) * a.net_gex) / (a.net_gex - b.net_gex))
    return out


def select_nearest(crossings: list[float], spot: float) -> float | None:
    """Nearest crossing to spot; ties go to the lower price. Input must be ascending."""
    best: float | None = None
    best_dist = math.inf
    for c in crossings:
        d = abs(c - spot)
        # Strict < keeps the earlier (lower) crossing on a tie, because input is ascending.
        if d < best_dist:
            best = c
            best_dist = d
    return best


def _is_finite_number(x: float | None) -> bool:
    return x is not None and math.isfinite(x)


def compute_gamma_flip(records: list[OptionRecord], meta: SnapshotMeta, cfg: MethodologyConfig) -> GammaFlipResult:
    """Price-dependent flip: BS reprice on a grid, sign changes, linear interpolation."""
    spot = meta.underlying_price
    selection_rule = _selection_rule_text(cfg)
    grid, prices = _build_grid(spot, cfg)

    # Everything that does not depend on the grid price is computed once here.
    strikes: list[float] = []
    expiries: list[float] = []
    ivs: list[float] = []
    weights: list[float] = []  # sign * open_interest * multiplier
    excluded = 0
    for r in records:
        t = time_to_expiry_years(meta.snapshot_time, r.expiration, cfg.expiry_time_et)
        iv = r.implied_volatility
        ok = (
            math.isfinite(t)
            and t >= cfg.gamma_flip.min_time_to_expiry_years
            and iv is not None
            and _is_finite_number(iv)
            and iv > 0
            and r.strike > 0
            and math.isfinite(r.open_interest)
            and math.isfinite(r.multiplier)
        )
        if not ok:
            excluded += 1
            continue
        assert iv is not None
        sign = cfg.sign.call if r.option_type == "call" else cfg.sign.put
        strikes.append(r.strike)
        expiries.append(t)
        ivs.append(iv)
        weights.append(sign * r.open_interest * r.multiplier)

    def result(**kw: object) -> GammaFlipResult:
        return GammaFlipResult(selection_rule=selection_rule, grid=grid, excluded_records=excluded, **kw)  # type: ignore[arg-type]

    if not (spot > 0) or len(prices) == 0:
        return result(status="unavailable", crossings=[], selected=None, profile=[], reason=REASON_BAD_GRID)
    if not strikes:
        reason = REASON_NO_RECORDS if len(records) == 0 else _reason_no_usable(excluded)
        return result(status="unavailable", crossings=[], selected=None, profile=[], reason=reason)

    p = np.asarray(prices, dtype=float)[:, None]  # (grid, 1)
    k = np.asarray(strikes, dtype=float)[None, :]  # (1, records)
    t_arr = np.asarray(expiries, dtype=float)[None, :]
    iv_arr = np.asarray(ivs, dtype=float)[None, :]
    w = np.asarray(weights, dtype=float)[None, :]
    with np.errstate(invalid="ignore", divide="ignore"):
        gamma = bs_gamma_np(p, k, t_arr, iv_arr, meta.risk_free_rate, meta.dividend_yield)
        # A non-positive grid price is not usable for BS (the TS engine yields NaN there).
        gamma = np.where(p > 0, gamma, np.nan)
        net = (gamma * w).sum(axis=1) * (p[:, 0] * p[:, 0] * 0.01)

    profile = [GammaProfilePoint(price=price, net_gex=float(v)) for price, v in zip(prices, net, strict=True)]
    crossings = find_crossings(profile)
    if not crossings:
        return result(status="none_in_range", crossings=[], selected=None, profile=profile)
    return result(status="found", crossings=crossings, selected=select_nearest(crossings, spot), profile=profile)
