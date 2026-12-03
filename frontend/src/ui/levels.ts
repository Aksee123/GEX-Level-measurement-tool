// OWNER: S4 (UI). Small view helpers shared by the chart, ladder and details.
import type { GexLevel, SnapshotResultOk } from "../types";
import { formatCount, formatGex } from "./format";

/** True when levels are drawn on the futures scale (basis ok or stale). */
export function usesFuturesScale(result: SnapshotResultOk): boolean {
  return result.basis.basis !== null;
}

/** The price a level is drawn at: futures when a basis exists, index otherwise. */
export function displayPrice(level: GexLevel, result: SnapshotResultOk): number {
  return usesFuturesScale(result) && level.mappedPrice !== null ? level.mappedPrice : level.sourcePrice;
}

/** Reference close on the chart scale. */
export function referencePrice(result: SnapshotResultOk): number {
  return result.underlyingPrice + (result.basis.basis ?? 0);
}

export function scaleLabel(result: SnapshotResultOk): string {
  return usesFuturesScale(result)
    ? `${result.instrument} futures price`
    : `Basis missing: ${result.underlying} index scale, not ${result.instrument}`;
}

/** Exposure text for a level. The flip has none; the wall may be OI. */
export function levelExposureText(level: GexLevel, result: SnapshotResultOk): string {
  if (level.exposure === null) return "n/a";
  if (level.kind === "call_wall") {
    return result.callWall?.method === "call_oi"
      ? `${formatCount(level.exposure)} call OI`
      : `${formatGex(level.exposure, { signed: false })} call GEX`;
  }
  return formatGex(level.exposure);
}

export function levelTag(level: GexLevel): string {
  if (level.kind === "gamma_flip") return "Flip";
  if (level.kind === "call_wall") return "Wall";
  return `#${level.rank ?? "?"}`;
}
