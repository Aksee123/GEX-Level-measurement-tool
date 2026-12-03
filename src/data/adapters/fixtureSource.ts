// OWNER: S1 (data). Replace the stub bodies. Keep the exported signatures.
import type { SnapshotIndexEntry, Underlying } from "../../types";
import { notImplemented } from "../../notImplemented";

export type FetchFn = (input: string) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** Thrown by the loaders. code is NOT_FOUND for a 404 or unknown date, LOAD_FAILED otherwise. */
export class SnapshotLoadError extends Error {
  constructor(
    public readonly code: "NOT_FOUND" | "LOAD_FAILED",
    message: string,
  ) {
    super(message);
    this.name = "SnapshotLoadError";
  }
}

/** Read /fixtures/index.json. */
export async function listSnapshots(fetchFn: FetchFn = fetch): Promise<SnapshotIndexEntry[]> {
  void fetchFn;
  return notImplemented("S1", "listSnapshots");
}

/** Load the raw (unvalidated) snapshot JSON for one underlying and date. */
export async function loadSnapshotFile(
  underlying: Underlying,
  tradingDate: string,
  fetchFn: FetchFn = fetch,
): Promise<unknown> {
  void underlying;
  void tradingDate;
  void fetchFn;
  return notImplemented("S1", "loadSnapshotFile");
}
