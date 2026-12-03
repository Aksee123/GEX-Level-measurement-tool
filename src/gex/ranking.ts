// OWNER: S2 (engine). Replace the stub body. Keep the exported signature.
import type { RankedLevel, StrikeExposure } from "../types";
import type { MethodologyConfig } from "../config/methodology";
import { notImplemented } from "../notImplemented";

/**
 * Top N strikes by |netGex|. rank 1 = largest. Deterministic tie-break:
 * larger totalAbsoluteGex first, then lower strike. Zero-net strikes are never
 * selected. Returned array is sorted by strike ascending (rank kept as a field).
 */
export function rankTopLevels(ladder: StrikeExposure[], cfg: MethodologyConfig): RankedLevel[] {
  void ladder;
  void cfg;
  return notImplemented("S2", "rankTopLevels");
}
