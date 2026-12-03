// OWNER: S1 (data). Loaders for the static fixture files in public/fixtures.
import type { SnapshotIndexEntry, Underlying } from "../../types";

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

export const INDEX_PATH = "/fixtures/index.json";

type FetchResponse = Awaited<ReturnType<FetchFn>>;

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function isIndexEntry(value: unknown): value is SnapshotIndexEntry {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.underlying === "string" &&
    typeof v.tradingDate === "string" &&
    typeof v.path === "string" &&
    typeof v.synthetic === "boolean" &&
    (v.note === undefined || typeof v.note === "string")
  );
}

async function get(fetchFn: FetchFn, path: string): Promise<FetchResponse> {
  try {
    return await fetchFn(path);
  } catch (e) {
    throw new SnapshotLoadError("LOAD_FAILED", `Could not fetch ${path}: ${errorText(e)}`);
  }
}

async function readJson(res: FetchResponse, path: string): Promise<unknown> {
  try {
    return await res.json();
  } catch (e) {
    throw new SnapshotLoadError("LOAD_FAILED", `${path} is not valid JSON: ${errorText(e)}`);
  }
}

/** Read /fixtures/index.json. */
export async function listSnapshots(fetchFn: FetchFn = fetch): Promise<SnapshotIndexEntry[]> {
  const res = await get(fetchFn, INDEX_PATH);
  if (!res.ok) throw new SnapshotLoadError("LOAD_FAILED", `Could not fetch ${INDEX_PATH}: HTTP ${res.status}`);
  const body = await readJson(res, INDEX_PATH);
  if (!Array.isArray(body) || !body.every(isIndexEntry)) {
    throw new SnapshotLoadError("LOAD_FAILED", `${INDEX_PATH} is not a list of snapshot entries.`);
  }
  return body;
}

/** Load the raw (unvalidated) snapshot JSON for one underlying and date. */
export async function loadSnapshotFile(
  underlying: Underlying,
  tradingDate: string,
  fetchFn: FetchFn = fetch,
): Promise<unknown> {
  const index = await listSnapshots(fetchFn);
  const entry = index.find((e) => e.underlying === underlying && e.tradingDate === tradingDate);
  if (!entry) throw new SnapshotLoadError("NOT_FOUND", `No snapshot for ${underlying} on ${tradingDate}.`);

  const res = await get(fetchFn, entry.path);
  if (res.status === 404) {
    throw new SnapshotLoadError("NOT_FOUND", `Snapshot file ${entry.path} not found (HTTP 404).`);
  }
  if (!res.ok) throw new SnapshotLoadError("LOAD_FAILED", `Could not fetch ${entry.path}: HTTP ${res.status}`);
  return readJson(res, entry.path);
}
