import { describe, expect, it } from "vitest";
import { INDEX_PATH, listSnapshots, loadSnapshotFile, SnapshotLoadError, type FetchFn } from "./fixtureSource";
import type { SnapshotIndexEntry } from "../../types";

const INDEX: SnapshotIndexEntry[] = [
  { underlying: "SPX", tradingDate: "2026-12-02", path: "/fixtures/SPX_2026-12-02.json", synthetic: true, note: "normal day" },
  { underlying: "NDX", tradingDate: "2026-12-01", path: "/fixtures/NDX_2026-12-01.json", synthetic: true },
];

type Route = { status: number; body?: unknown; badJson?: boolean } | "network-error";

/** Fake fetch: a map from path to response. Unknown paths are 404. Records calls. */
function fakeFetch(routes: Record<string, Route>): FetchFn & { calls: string[] } {
  const calls: string[] = [];
  const fn = async (path: string) => {
    calls.push(path);
    const r = routes[path] ?? { status: 404 };
    if (r === "network-error") throw new TypeError("Failed to fetch");
    return {
      ok: r.status >= 200 && r.status < 300,
      status: r.status,
      json: async () => {
        if (r.badJson) throw new SyntaxError("Unexpected token < in JSON");
        return r.body;
      },
    };
  };
  return Object.assign(fn, { calls });
}

async function codeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof SnapshotLoadError) return e.code;
    throw e;
  }
  throw new Error("expected a SnapshotLoadError");
}

describe("listSnapshots", () => {
  it("returns the index entries", async () => {
    const f = fakeFetch({ [INDEX_PATH]: { status: 200, body: INDEX } });
    await expect(listSnapshots(f)).resolves.toEqual(INDEX);
    expect(f.calls).toEqual(["/fixtures/index.json"]);
  });

  it.each<[string, Route]>([
    ["HTTP 404", { status: 404 }],
    ["HTTP 500", { status: 500 }],
    ["bad JSON", { status: 200, badJson: true }],
    ["not an array", { status: 200, body: { entries: [] } }],
    ["malformed entry", { status: 200, body: [{ underlying: "SPX" }] }],
    ["network error", "network-error"],
  ])("%s is LOAD_FAILED", async (_label, route) => {
    const f = fakeFetch({ [INDEX_PATH]: route });
    expect(await codeOf(listSnapshots(f))).toBe("LOAD_FAILED");
  });
});

describe("loadSnapshotFile", () => {
  const snapshot = { schemaVersion: 1, underlying: "SPX" };

  it("finds the entry in the index and returns the raw JSON", async () => {
    const f = fakeFetch({
      [INDEX_PATH]: { status: 200, body: INDEX },
      "/fixtures/SPX_2026-12-02.json": { status: 200, body: snapshot },
    });
    await expect(loadSnapshotFile("SPX", "2026-12-02", f)).resolves.toEqual(snapshot);
    expect(f.calls).toEqual(["/fixtures/index.json", "/fixtures/SPX_2026-12-02.json"]);
  });

  it("unknown date is NOT_FOUND and does not fetch a file", async () => {
    const f = fakeFetch({ [INDEX_PATH]: { status: 200, body: INDEX } });
    expect(await codeOf(loadSnapshotFile("SPX", "2026-11-30", f))).toBe("NOT_FOUND");
    expect(f.calls).toEqual(["/fixtures/index.json"]);
  });

  it("known date but other underlying is NOT_FOUND", async () => {
    const f = fakeFetch({ [INDEX_PATH]: { status: 200, body: INDEX } });
    expect(await codeOf(loadSnapshotFile("NDX", "2026-12-02", f))).toBe("NOT_FOUND");
  });

  it("listed file that returns 404 is NOT_FOUND", async () => {
    const f = fakeFetch({ [INDEX_PATH]: { status: 200, body: INDEX } });
    expect(await codeOf(loadSnapshotFile("NDX", "2026-12-01", f))).toBe("NOT_FOUND");
  });

  it.each<[string, Route]>([
    ["HTTP 500", { status: 500 }],
    ["HTTP 403", { status: 403 }],
    ["bad JSON", { status: 200, badJson: true }],
    ["network error", "network-error"],
  ])("listed file with %s is LOAD_FAILED", async (_label, route) => {
    const f = fakeFetch({ [INDEX_PATH]: { status: 200, body: INDEX }, "/fixtures/SPX_2026-12-02.json": route });
    expect(await codeOf(loadSnapshotFile("SPX", "2026-12-02", f))).toBe("LOAD_FAILED");
  });

  it("an index failure is LOAD_FAILED", async () => {
    const f = fakeFetch({ [INDEX_PATH]: { status: 503 } });
    expect(await codeOf(loadSnapshotFile("SPX", "2026-12-02", f))).toBe("LOAD_FAILED");
  });
});
