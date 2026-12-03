// OWNER: B4. HTTP implementations of the service interfaces in src/types.ts.
// Contract: docs/API.md. All URLs are relative to baseUrl ("" in dev, where
// Vite proxies /api to FastAPI on :8000).

import type {
  CandleSeries,
  MarketDataService,
  PriceScaleKind,
  SnapshotIndexEntry,
  SnapshotResult,
  SnapshotResultError,
  SnapshotService,
  Underlying,
} from "../types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A body is a SnapshotResult when it carries status "ok" or "error" (with an error object). */
function isSnapshotResult(body: unknown): body is SnapshotResult {
  if (!isRecord(body)) return false;
  if (body.status === "ok") return true;
  return body.status === "error" && isRecord(body.error) && typeof body.error.code === "string";
}

function loadFailed(underlying: Underlying, tradingDate: string, message: string): SnapshotResultError {
  return { status: "error", underlying, tradingDate, error: { code: "LOAD_FAILED", message } };
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Shown when the Python API looks unreachable. */
export const API_DOWN_HINT =
  "The Python API on port 8000 is probably not running. Start it with scripts\\dev.ps1 (Windows) or scripts/dev.sh (macOS), then reload this page.";

export function createHttpSnapshotService(baseUrl = ""): SnapshotService {
  return {
    async listSnapshots(): Promise<SnapshotIndexEntry[]> {
      let res: Response;
      try {
        res = await fetch(`${baseUrl}/api/snapshots`);
      } catch (err) {
        throw new Error(`GET /api/snapshots failed: ${errorText(err)}. ${API_DOWN_HINT}`);
      }
      // In dev, Vite answers 500/502/504 itself when nothing listens on port 8000.
      if (!res.ok) {
        const hint = res.status >= 500 ? ` ${API_DOWN_HINT}` : "";
        throw new Error(`GET /api/snapshots failed: HTTP ${res.status}.${hint}`);
      }
      const body: unknown = await res.json();
      if (!Array.isArray(body)) throw new Error("GET /api/snapshots: expected a JSON array");
      return body as SnapshotIndexEntry[];
    },

    async getSnapshotResult(underlying: Underlying, tradingDate: string): Promise<SnapshotResult> {
      const path = `/api/snapshots/${encodeURIComponent(underlying)}/${encodeURIComponent(tradingDate)}`;
      let res: Response;
      try {
        res = await fetch(`${baseUrl}${path}`);
      } catch (err) {
        return loadFailed(underlying, tradingDate, `Network error while loading ${path}: ${errorText(err)}`);
      }
      let body: unknown;
      try {
        body = await res.json();
      } catch {
        return loadFailed(underlying, tradingDate, `HTTP ${res.status} from ${path}: response is not JSON.`);
      }
      // The API returns a SnapshotResult body for every status code.
      if (isSnapshotResult(body)) return body;
      return loadFailed(underlying, tradingDate, `HTTP ${res.status} from ${path}: unexpected response body.`);
    },
  };
}

export function createHttpMarketData(baseUrl = ""): MarketDataService {
  return {
    async getCandles(underlying: Underlying, tradingDate: string, scale: PriceScaleKind): Promise<CandleSeries | null> {
      const path =
        `/api/candles/${encodeURIComponent(underlying)}/${encodeURIComponent(tradingDate)}` +
        `?scale=${encodeURIComponent(scale)}`;
      const res = await fetch(`${baseUrl}${path}`);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`GET ${path} failed: HTTP ${res.status}`);
      return (await res.json()) as CandleSeries;
    },
  };
}
