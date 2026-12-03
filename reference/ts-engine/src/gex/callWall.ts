// OWNER: S2 (engine). Pure: no I/O, no clock.
import type { CallWallResult, StrikeExposure } from "../types";
import type { MethodologyConfig } from "../config/methodology";

/**
 * Call wall by cfg.callWall.method:
 *   call_gex: strike with the largest callGex
 *   call_oi:  strike with the largest callOpenInterest
 * Never mix the two. Tie-break: lower strike. Returns null when all values are 0.
 */
export function findCallWall(ladder: StrikeExposure[], cfg: MethodologyConfig): CallWallResult | null {
  const method = cfg.callWall.method;
  const valueOf = (s: StrikeExposure): number => (method === "call_gex" ? s.callGex : s.callOpenInterest);

  let best: StrikeExposure | null = null;
  for (const s of ladder) {
    const v = valueOf(s);
    if (!Number.isFinite(v) || v <= 0) continue;
    if (best === null) {
      best = s;
      continue;
    }
    const bv = valueOf(best);
    if (v > bv || (v === bv && s.strike < best.strike)) best = s;
  }

  return best === null ? null : { strike: best.strike, value: valueOf(best), method };
}
