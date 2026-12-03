// OWNER: S3 (flip + mapping).
import { INSTRUMENT_MAP } from "../types";
import type { BasisResult, FuturesReference, SnapshotMeta } from "../types";
import type { MethodologyConfig } from "../config/methodology";

export const MISSING_FUTURES_WARNING = "Futures reference missing: levels shown on the index scale only.";

const MS_PER_MINUTE = 60_000;

/**
 * Additive basis: basis = futures.price - meta.underlyingPrice.
 *
 * - "missing" (basis null): futures is null, its price is not finite, or its
 *   symbol does not match the underlying (SPX -> ES, NDX -> NQ). An index level
 *   is never mapped with the wrong instrument.
 * - "stale" (basis kept, with a warning): the timestamp skew exceeds
 *   cfg.futuresMapping.maxTimestampSkewMinutes, or a timestamp cannot be parsed.
 * - "ok" otherwise.
 */
export function computeBasis(meta: SnapshotMeta, futures: FuturesReference | null, cfg: MethodologyConfig): BasisResult {
  const indexTimestamp = meta.snapshotTime;
  const missing = (warnings: string[], f: FuturesReference | null): BasisResult => ({
    status: "missing",
    basis: null,
    futuresContract: f?.contract ?? null,
    futuresPrice: f && Number.isFinite(f.price) ? f.price : null,
    futuresTimestamp: f?.timestamp ?? null,
    indexTimestamp,
    timestampSkewMinutes: null,
    warnings,
  });

  if (futures === null || !Number.isFinite(futures.price)) {
    return missing([MISSING_FUTURES_WARNING], futures);
  }

  const expected = INSTRUMENT_MAP[meta.underlying];
  if (futures.symbol !== expected) {
    return missing(
      [
        `Futures symbol ${String(futures.symbol)} does not match ${meta.underlying} (expected ${expected}). ` +
          "Levels shown on the index scale only.",
      ],
      futures,
    );
  }

  if (!Number.isFinite(meta.underlyingPrice)) {
    return missing(["Index price is not usable, so the futures basis cannot be computed."], futures);
  }

  const basis = futures.price - meta.underlyingPrice;
  const result = {
    basis,
    futuresContract: futures.contract,
    futuresPrice: futures.price,
    futuresTimestamp: futures.timestamp,
    indexTimestamp,
  };

  const tFut = Date.parse(futures.timestamp);
  const tIdx = Date.parse(indexTimestamp);
  if (Number.isNaN(tFut) || Number.isNaN(tIdx)) {
    const which = Number.isNaN(tFut) ? `futures timestamp "${futures.timestamp}"` : `index timestamp "${indexTimestamp}"`;
    return {
      ...result,
      status: "stale",
      timestampSkewMinutes: null,
      warnings: [`Cannot parse the ${which}, so the basis timing cannot be checked. Treat mapped levels with care.`],
    };
  }

  const skew = Math.abs(tFut - tIdx) / MS_PER_MINUTE;
  const maxSkew = cfg.futuresMapping.maxTimestampSkewMinutes;
  if (skew > maxSkew) {
    return {
      ...result,
      status: "stale",
      timestampSkewMinutes: skew,
      warnings: [
        `Futures and index timestamps differ by ${skew.toFixed(1)} minutes (limit ${maxSkew}). ` +
          "The basis may be stale; treat mapped levels with care.",
      ],
    };
  }

  return { ...result, status: "ok", timestampSkewMinutes: skew, warnings: [] };
}

/** Index level to futures level. null when basis.status is "missing". The source level is never changed. */
export function mapToFutures(sourcePrice: number, basis: BasisResult): number | null {
  if (basis.status === "missing" || basis.basis === null) return null;
  return sourcePrice + basis.basis;
}
