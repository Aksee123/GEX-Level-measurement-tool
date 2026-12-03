import { afterEach, describe, expect, it, vi } from "vitest";
import type { CandleSeries, SnapshotResultError } from "../types";
import { toyResult } from "../ui/chart/chartTestData";
import { createHttpMarketData, createHttpSnapshotService } from "./httpService";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function stubFetch(impl: (url: string) => Promise<Response>) {
  const fn = vi.fn((input: RequestInfo | URL) => impl(String(input)));
  vi.stubGlobal("fetch", fn);
  return fn;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("createHttpSnapshotService", () => {
  it("lists snapshots", async () => {
    const entries = [{ underlying: "SPX", tradingDate: "2026-12-02", path: "/api/snapshots/SPX/2026-12-02", synthetic: true }];
    const fetchFn = stubFetch(async () => json(entries));
    await expect(createHttpSnapshotService().listSnapshots()).resolves.toEqual(entries);
    expect(fetchFn).toHaveBeenCalledWith("/api/snapshots");
  });

  it("throws when the index request fails", async () => {
    stubFetch(async () => json({ error: { code: "X", message: "x" } }, 500));
    await expect(createHttpSnapshotService().listSnapshots()).rejects.toThrow("HTTP 500");
    await expect(createHttpSnapshotService().listSnapshots()).rejects.toThrow("port 8000");
  });

  it("returns an ok body and uses baseUrl", async () => {
    const ok = toyResult();
    const fetchFn = stubFetch(async () => json(ok));
    await expect(createHttpSnapshotService("http://api.test").getSnapshotResult("SPX", "2026-12-02")).resolves.toEqual(ok);
    expect(fetchFn).toHaveBeenCalledWith("http://api.test/api/snapshots/SPX/2026-12-02");
  });

  it.each([
    [404, "NOT_FOUND"],
    [422, "INVALID_SNAPSHOT"],
    [422, "UNSUPPORTED_SYMBOL"],
    [500, "LOAD_FAILED"],
  ] as const)("passes through the error body on HTTP %i (%s)", async (status, code) => {
    const body: SnapshotResultError = {
      status: "error",
      underlying: "SPX",
      tradingDate: "2026-12-02",
      error: { code, message: "from server" },
    };
    stubFetch(async () => json(body, status));
    await expect(createHttpSnapshotService().getSnapshotResult("SPX", "2026-12-02")).resolves.toEqual(body);
  });

  it("turns a network failure into LOAD_FAILED", async () => {
    stubFetch(async () => {
      throw new TypeError("Failed to fetch");
    });
    const r = await createHttpSnapshotService().getSnapshotResult("NDX", "2026-12-01");
    expect(r).toMatchObject({ status: "error", underlying: "NDX", tradingDate: "2026-12-01", error: { code: "LOAD_FAILED" } });
    expect(r.status === "error" && r.error.message).toContain("Failed to fetch");
  });

  it("turns a non-JSON body into LOAD_FAILED", async () => {
    stubFetch(async () => new Response("<html>Bad gateway</html>", { status: 502 }));
    const r = await createHttpSnapshotService().getSnapshotResult("SPX", "2026-12-02");
    expect(r).toMatchObject({ status: "error", error: { code: "LOAD_FAILED" } });
    expect(r.status === "error" && r.error.message).toContain("HTTP 502");
  });

  it("turns a JSON body that is not a SnapshotResult into LOAD_FAILED", async () => {
    stubFetch(async () => json({ detail: [{ msg: "bad" }] }, 422));
    const r = await createHttpSnapshotService().getSnapshotResult("SPX", "2026-12-02");
    expect(r).toMatchObject({ status: "error", error: { code: "LOAD_FAILED" } });
    expect(r.status === "error" && r.error.message).toContain("HTTP 422");
  });
});

describe("createHttpMarketData", () => {
  const series: CandleSeries = {
    symbol: "ES",
    scale: "futures",
    contract: "ESZ6",
    tradingDate: "2026-12-02",
    interval: "5m",
    synthetic: true,
    source: "synthetic test",
    candles: [{ time: 1796221800, open: 1, high: 2, low: 0.5, close: 1.5 }],
  };

  it("returns candles on 200 and sends the scale", async () => {
    const fetchFn = stubFetch(async () => json(series));
    await expect(createHttpMarketData().getCandles("SPX", "2026-12-02", "index")).resolves.toEqual(series);
    expect(fetchFn).toHaveBeenCalledWith("/api/candles/SPX/2026-12-02?scale=index");
  });

  it("returns null on 404", async () => {
    stubFetch(async () => json({ error: { code: "NO_FUTURES", message: "none" } }, 404));
    await expect(createHttpMarketData().getCandles("NDX", "2026-12-02", "futures")).resolves.toBeNull();
  });

  it("throws on other statuses and on network failure", async () => {
    stubFetch(async () => json({ error: { code: "X", message: "x" } }, 500));
    await expect(createHttpMarketData().getCandles("SPX", "2026-12-02", "futures")).rejects.toThrow("HTTP 500");
    stubFetch(async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(createHttpMarketData().getCandles("SPX", "2026-12-02", "futures")).rejects.toThrow("Failed to fetch");
  });
});

describe("listSnapshots when the API is down", () => {
  it("explains how to start the backend on a network error", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
    await expect(createHttpSnapshotService().listSnapshots()).rejects.toThrow(/Failed to fetch.*scripts\\dev\.ps1/);
    vi.unstubAllGlobals();
  });
});
