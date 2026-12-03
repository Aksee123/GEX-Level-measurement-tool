// OWNER: S2 (engine). Replace the stub bodies. Keep the exported signatures.
// Use gexPerOnePct and applySign from ./formula.
import type { ExpirationExposure, OptionRecord, StrikeExposure } from "../types";
import type { MethodologyConfig } from "../config/methodology";
import { notImplemented } from "../notImplemented";

/** Per-strike exposure over all expirations, ascending by strike. Uses each record's underlyingPrice. */
export function aggregateByStrike(records: OptionRecord[], cfg: MethodologyConfig): StrikeExposure[] {
  void records;
  void cfg;
  return notImplemented("S2", "aggregateByStrike");
}

/** Diagnostics: exposure per expiration, ascending by date. */
export function aggregateByExpiration(records: OptionRecord[], cfg: MethodologyConfig): ExpirationExposure[] {
  void records;
  void cfg;
  return notImplemented("S2", "aggregateByExpiration");
}
