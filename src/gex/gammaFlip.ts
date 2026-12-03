// OWNER: S3 (flip + mapping).
import type { GammaFlipResult, GammaProfilePoint, OptionRecord, OptionType, SnapshotMeta } from "../types";
import type { MethodologyConfig } from "../config/methodology";
import { bsGamma, timeToExpiryYears } from "./blackScholes";
import { applySign, gexPerOnePct } from "./formula";

/** Relative tolerance used to include the grid's upper bound and to snap the spot point. */
const GRID_REL_TOLERANCE = 1e-9;

interface UsableRecord {
  strike: number;
  timeToExpiry: number;
  iv: number;
  openInterest: number;
  multiplier: number;
  optionType: OptionType;
}

function selectionRuleText(cfg: MethodologyConfig): string {
  switch (cfg.gammaFlip.selection) {
    case "nearest_to_spot":
      return "nearest_to_spot: the crossing closest to the index spot price; on a tie, the lower price";
  }
}

/** Grid prices from min to max inclusive, built as min + i * step to avoid float drift. */
function buildGrid(spot: number, cfg: MethodologyConfig): { min: number; max: number; step: number; prices: number[] } {
  const { rangeBelowPct, rangeAbovePct, stepPct } = cfg.gammaFlip;
  const min = spot * (1 - rangeBelowPct);
  const max = spot * (1 + rangeAbovePct);
  const step = spot * stepPct;
  const prices: number[] = [];
  if (!(step > 0) || !(max >= min)) return { min, max, step, prices };
  const tol = Math.abs(max) * GRID_REL_TOLERANCE;
  const count = Math.floor((max - min + tol) / step);
  for (let i = 0; i <= count; i++) {
    let p = min + i * step;
    // When the range is a whole number of steps, min + i * step lands on spot up to
    // rounding error. Snap it so spot is exactly a grid point.
    if (Math.abs(p - spot) <= Math.abs(spot) * GRID_REL_TOLERANCE) p = spot;
    prices.push(p);
  }
  return { min, max, step, prices };
}

/**
 * Zero crossings of a sampled profile, ascending.
 * - A point whose value is exactly 0 is itself a crossing (neighbours do not add another).
 * - Between two points with strictly opposite signs, the zero is linearly interpolated.
 * - Non-finite values break the chain (no crossing is inferred across them).
 */
export function findCrossings(profile: GammaProfilePoint[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < profile.length; i++) {
    const a = profile[i]!;
    if (!Number.isFinite(a.netGex)) continue;
    if (a.netGex === 0) {
      out.push(a.price);
      continue;
    }
    const b = profile[i + 1];
    if (!b || !Number.isFinite(b.netGex) || b.netGex === 0) continue;
    if (Math.sign(a.netGex) !== Math.sign(b.netGex)) {
      out.push(a.price + ((b.price - a.price) * a.netGex) / (a.netGex - b.netGex));
    }
  }
  return out;
}

/** Nearest crossing to spot; ties go to the lower price. Input must be ascending. Exported for tests. */
export function selectNearest(crossings: number[], spot: number): number | null {
  let best: number | null = null;
  let bestDist = Infinity;
  for (const c of crossings) {
    const d = Math.abs(c - spot);
    // Strict < keeps the earlier (lower) crossing on a tie, because input is ascending.
    if (d < bestDist) {
      best = c;
      bestDist = d;
    }
  }
  return best;
}

/**
 * Price-dependent gamma flip. For each grid price P, reprice every option's
 * gamma with Black-Scholes at spot P (same IV, T from meta.snapshotTime),
 * compute signed GEX with S = P, sum, then find sign changes and interpolate.
 */
export function computeGammaFlip(records: OptionRecord[], meta: SnapshotMeta, cfg: MethodologyConfig): GammaFlipResult {
  const spot = meta.underlyingPrice;
  const selectionRule = selectionRuleText(cfg);
  const { min, max, step, prices } = buildGrid(spot, cfg);
  const grid = { min, max, step };

  // Everything that does not depend on the grid price is computed once here.
  const usable: UsableRecord[] = [];
  let excludedRecords = 0;
  for (const r of records) {
    const T = timeToExpiryYears(meta.snapshotTime, r.expiration, cfg.expiryTimeET);
    const iv = r.impliedVolatility;
    const ok =
      Number.isFinite(T) &&
      T >= cfg.gammaFlip.minTimeToExpiryYears &&
      iv !== undefined &&
      Number.isFinite(iv) &&
      iv > 0 &&
      r.strike > 0 &&
      Number.isFinite(r.openInterest) &&
      Number.isFinite(r.multiplier);
    if (!ok) {
      excludedRecords++;
      continue;
    }
    usable.push({
      strike: r.strike,
      timeToExpiry: T,
      iv,
      openInterest: r.openInterest,
      multiplier: r.multiplier,
      optionType: r.optionType,
    });
  }

  const base = { selectionRule, method: "bs_reprice_grid" as const, grid, excludedRecords };

  if (!(spot > 0) || prices.length === 0) {
    return {
      ...base,
      status: "unavailable",
      crossings: [],
      selected: null,
      profile: [],
      reason: "Index price or grid settings are not usable, so the gamma profile cannot be built.",
    };
  }
  if (usable.length === 0) {
    return {
      ...base,
      status: "unavailable",
      crossings: [],
      selected: null,
      profile: [],
      reason:
        records.length === 0
          ? "No option records, so the gamma profile cannot be built."
          : `No usable records for the reprice: all ${excludedRecords} records lack a positive implied volatility, have an unusable expiry, or expire within the minimum time to expiry.`,
    };
  }

  const r = meta.riskFreeRate;
  const q = meta.dividendYield;
  const profile: GammaProfilePoint[] = prices.map((P) => {
    let sum = 0;
    for (const u of usable) {
      const g = bsGamma(P, u.strike, u.timeToExpiry, u.iv, r, q);
      const gex = gexPerOnePct(g, u.openInterest, u.multiplier, P);
      sum += applySign(gex, u.optionType, cfg.sign);
    }
    return { price: P, netGex: sum };
  });

  const crossings = findCrossings(profile);
  if (crossings.length === 0) {
    return { ...base, status: "none_in_range", crossings, selected: null, profile };
  }
  return { ...base, status: "found", crossings, selected: selectNearest(crossings, spot), profile };
}
