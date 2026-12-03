// OWNER: S5 (integration). Replace the stub bodies. Keep the exported signatures.
import type { SnapshotResultOk, SnapshotService, ValidatedSnapshot } from "../types";
import type { MethodologyConfig } from "../config/methodology";
import { DEFAULT_METHODOLOGY } from "../config/methodology";
import type { FetchFn } from "../data/adapters/fixtureSource";
import { notImplemented } from "../notImplemented";

/** Pure pipeline: validated snapshot to the full UI result. computedAt is passed in (ISO), never read from the clock here. */
export function buildSnapshotResult(
  snapshot: ValidatedSnapshot,
  cfg: MethodologyConfig = DEFAULT_METHODOLOGY,
  computedAt: string,
): SnapshotResultOk {
  void snapshot;
  void cfg;
  void computedAt;
  return notImplemented("S5", "buildSnapshotResult");
}

/** Real service: load, validate, build. Maps every failure to a SnapshotResultError. */
export function createSnapshotService(cfg: MethodologyConfig = DEFAULT_METHODOLOGY, fetchFn?: FetchFn): SnapshotService {
  void cfg;
  void fetchFn;
  return notImplemented("S5", "createSnapshotService");
}
