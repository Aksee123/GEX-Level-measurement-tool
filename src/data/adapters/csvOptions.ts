// OWNER: S1 (data). Replace the stub body. Keep the exported signature.
import type { RawOptionRow } from "../../types";
import { notImplemented } from "../../notImplemented";

/**
 * Parse a vendor-style CSV of option rows into RawOptionRow objects.
 * Expected header (case insensitive, any order):
 *   expiration,option_type,strike,open_interest,gamma,implied_volatility,multiplier
 * Values stay untrusted; validateSnapshot does the checking.
 */
export function parseOptionsCsv(text: string): RawOptionRow[] {
  void text;
  return notImplemented("S1", "parseOptionsCsv");
}
