// OWNER: S2 (engine). Pure: no I/O, no clock.
import type { RankedLevel, StrikeExposure } from "../types";
import type { MethodologyConfig } from "../config/methodology";

/**
 * Top N strikes by |netGex|. rank 1 = largest. Deterministic tie-break:
 * larger totalAbsoluteGex first, then lower strike. Zero-net strikes are never
 * selected. Returned array is sorted by strike ascending (rank kept as a field).
 */
export function rankTopLevels(ladder: StrikeExposure[], cfg: MethodologyConfig): RankedLevel[] {
  const topN = Math.max(0, Math.floor(cfg.ranking.topN));
  const candidates = ladder.filter((s) => Number.isFinite(s.netGex) && s.netGex !== 0);

  const byRank = [...candidates].sort((a, b) => {
    const byAbs = Math.abs(b.netGex) - Math.abs(a.netGex);
    if (byAbs !== 0) return byAbs;
    const byTotal = b.totalAbsoluteGex - a.totalAbsoluteGex;
    if (byTotal !== 0) return byTotal;
    return a.strike - b.strike;
  });

  return byRank
    .slice(0, topN)
    .map((s, i) => ({ strike: s.strike, netGex: s.netGex, rank: i + 1 }))
    .sort((a, b) => a.strike - b.strike);
}
