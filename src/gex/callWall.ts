// OWNER: S2 (engine). Replace the stub body. Keep the exported signature.
import type { CallWallResult, StrikeExposure } from "../types";
import type { MethodologyConfig } from "../config/methodology";
import { notImplemented } from "../notImplemented";

/**
 * Call wall by cfg.callWall.method:
 *   call_gex: strike with the largest callGex
 *   call_oi:  strike with the largest callOpenInterest
 * Never mix the two. Tie-break: lower strike. Returns null when all values are 0.
 */
export function findCallWall(ladder: StrikeExposure[], cfg: MethodologyConfig): CallWallResult | null {
  void ladder;
  void cfg;
  return notImplemented("S2", "findCallWall");
}
