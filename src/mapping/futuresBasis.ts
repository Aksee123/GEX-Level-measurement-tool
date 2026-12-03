// OWNER: S3 (flip + mapping). Replace the stub bodies. Keep the exported signatures.
import type { BasisResult, FuturesReference, SnapshotMeta } from "../types";
import type { MethodologyConfig } from "../config/methodology";
import { notImplemented } from "../notImplemented";

/**
 * basis = futures.price - meta.underlyingPrice.
 * status "missing" when futures is null or invalid, "stale" when the timestamp
 * skew exceeds cfg.futuresMapping.maxTimestampSkewMinutes or the futures symbol
 * does not match the underlying (SPX->ES, NDX->NQ). A stale basis keeps its
 * number but carries a warning.
 */
export function computeBasis(meta: SnapshotMeta, futures: FuturesReference | null, cfg: MethodologyConfig): BasisResult {
  void meta;
  void futures;
  void cfg;
  return notImplemented("S3", "computeBasis");
}

/** Index level to futures level. null when basis.status is "missing". The source level is never changed. */
export function mapToFutures(sourcePrice: number, basis: BasisResult): number | null {
  void sourcePrice;
  void basis;
  return notImplemented("S3", "mapToFutures");
}
