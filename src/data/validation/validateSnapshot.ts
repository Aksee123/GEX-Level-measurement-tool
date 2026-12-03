// OWNER: S1 (data). Replace the stub body. Keep the exported signature.
import type { ValidationOutcome } from "../../types";
import { notImplemented } from "../../notImplemented";

/**
 * Validate an untrusted snapshot (parsed JSON) and normalize it.
 * Bad rows are rejected with issues; a bad header is a fatal INVALID_SNAPSHOT;
 * zero accepted rows is NO_VALID_RECORDS; a symbol other than SPX/NDX is
 * UNSUPPORTED_SYMBOL. Never throws for bad data.
 */
export function validateSnapshot(input: unknown): ValidationOutcome {
  void input;
  return notImplemented("S1", "validateSnapshot");
}
