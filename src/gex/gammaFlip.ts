// OWNER: S3 (flip + mapping). Replace the stub body. Keep the exported signature.
// Use bsGamma / timeToExpiryYears from ./blackScholes and gexPerOnePct / applySign from ./formula.
import type { GammaFlipResult, OptionRecord, SnapshotMeta } from "../types";
import type { MethodologyConfig } from "../config/methodology";
import { notImplemented } from "../notImplemented";

/**
 * Price-dependent gamma flip. For each grid price P, reprice every option's
 * gamma with Black-Scholes at spot P (same IV, T from meta.snapshotTime),
 * compute signed GEX with S = P, sum, then find sign changes and interpolate.
 */
export function computeGammaFlip(records: OptionRecord[], meta: SnapshotMeta, cfg: MethodologyConfig): GammaFlipResult {
  void records;
  void meta;
  void cfg;
  return notImplemented("S3", "computeGammaFlip");
}
