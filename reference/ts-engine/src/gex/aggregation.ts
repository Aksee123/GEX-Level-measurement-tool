// OWNER: S2 (engine). Pure: no I/O, no clock.
import type { ExpirationExposure, OptionRecord, StrikeExposure } from "../types";
import type { MethodologyConfig } from "../config/methodology";
import { applySign, gexPerOnePct } from "./formula";

interface Sums {
  callGex: number;
  putGex: number;
  callOpenInterest: number;
  putOpenInterest: number;
}

function emptySums(): Sums {
  return { callGex: 0, putGex: 0, callOpenInterest: 0, putOpenInterest: 0 };
}

/**
 * Group records by a key and sum unsigned call/put magnitudes and OI.
 * A record whose magnitude is not finite is skipped entirely (neither its GEX
 * nor its OI is counted). Validation should already have rejected it.
 */
function sumBy<K>(records: OptionRecord[], keyOf: (r: OptionRecord) => K): Map<K, Sums> {
  const groups = new Map<K, Sums>();
  for (const r of records) {
    const magnitude = gexPerOnePct(r.gamma, r.openInterest, r.multiplier, r.underlyingPrice);
    if (!Number.isFinite(magnitude)) continue;
    const key = keyOf(r);
    let s = groups.get(key);
    if (s === undefined) {
      s = emptySums();
      groups.set(key, s);
    }
    if (r.optionType === "call") {
      s.callGex += magnitude;
      s.callOpenInterest += r.openInterest;
    } else {
      s.putGex += magnitude;
      s.putOpenInterest += r.openInterest;
    }
  }
  return groups;
}

/** netGex = sign.call * callGex + sign.put * putGex, from the configured convention. */
function netOf(s: Sums, cfg: MethodologyConfig): number {
  return applySign(s.callGex, "call", cfg.sign) + applySign(s.putGex, "put", cfg.sign);
}

/** Per-strike exposure over all expirations, ascending by strike. Uses each record's underlyingPrice. */
export function aggregateByStrike(records: OptionRecord[], cfg: MethodologyConfig): StrikeExposure[] {
  const groups = sumBy(records, (r) => r.strike);
  return [...groups.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([strike, s]) => ({
      strike,
      callGex: s.callGex,
      putGex: s.putGex,
      netGex: netOf(s, cfg),
      totalAbsoluteGex: s.callGex + s.putGex,
      callOpenInterest: s.callOpenInterest,
      putOpenInterest: s.putOpenInterest,
    }));
}

/** Diagnostics: exposure per expiration, ascending by date. */
export function aggregateByExpiration(records: OptionRecord[], cfg: MethodologyConfig): ExpirationExposure[] {
  const groups = sumBy(records, (r) => r.expiration);
  // Expirations are YYYY-MM-DD, so string order equals date order.
  return [...groups.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([expiration, s]) => ({
      expiration,
      callGex: s.callGex,
      putGex: s.putGex,
      netGex: netOf(s, cfg),
    }));
}
