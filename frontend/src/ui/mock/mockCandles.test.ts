import { describe, expect, it } from "vitest";
import { MOCK_CANDLE_SOURCE, createMockMarketData, nyOffsetMinutes, sessionDates, sessionOpenUtcSeconds } from "./mockCandles";

describe("mock candle helpers", () => {
  it("knows the New York offset in winter and summer", () => {
    expect(nyOffsetMinutes(Date.UTC(2026, 11, 2, 12))).toBe(-300);
    expect(nyOffsetMinutes(Date.UTC(2026, 6, 1, 12))).toBe(-240);
  });

  it("picks the last weekdays, skipping the weekend", () => {
    // 2026-12-02 is a Wednesday, 2026-12-07 a Monday.
    expect(sessionDates("2026-12-02", 3)).toEqual(["2026-11-30", "2026-12-01", "2026-12-02"]);
    expect(sessionDates("2026-12-07", 3)).toEqual(["2026-12-03", "2026-12-04", "2026-12-07"]);
  });

  it("opens at 09:30 New York time", () => {
    expect(sessionOpenUtcSeconds("2026-12-02")).toBe(Date.UTC(2026, 11, 2, 14, 30) / 1000);
    expect(sessionOpenUtcSeconds("2026-07-01")).toBe(Date.UTC(2026, 6, 1, 13, 30) / 1000);
  });
});

describe("createMockMarketData", () => {
  it("returns 3 sessions of 5m bars ending at the mock ES reference (6000 + 18.25)", async () => {
    const s = await createMockMarketData().getCandles("SPX", "2026-12-02", "futures");
    expect(s).not.toBeNull();
    expect(s!.symbol).toBe("ES");
    expect(s!.contract).toBe("ESZ6");
    expect(s!.synthetic).toBe(true);
    expect(s!.source).toBe(MOCK_CANDLE_SOURCE);
    expect(s!.source).toContain("MOCK");
    expect(s!.candles).toHaveLength(3 * 78);
    expect(s!.candles[0]!.time).toBe(Date.UTC(2026, 10, 30, 14, 30) / 1000);
    expect(s!.candles[77]!.time).toBe(Date.UTC(2026, 10, 30, 20, 55) / 1000);
    expect(s!.candles.at(-1)!.close).toBe(6018.25);
    for (const c of s!.candles) {
      expect(c.high).toBeGreaterThanOrEqual(Math.max(c.open, c.close));
      expect(c.low).toBeLessThanOrEqual(Math.min(c.open, c.close));
    }
  });

  it("is deterministic", async () => {
    const md = createMockMarketData();
    const a = await md.getCandles("SPX", "2026-12-02", "futures");
    const b = await createMockMarketData().getCandles("SPX", "2026-12-02", "futures");
    expect(a).toEqual(b);
  });

  it("has no futures series when the mock basis is missing, but has the index series", async () => {
    const md = createMockMarketData();
    await expect(md.getCandles("NDX", "2026-12-02", "futures")).resolves.toBeNull();
    const idx = await md.getCandles("NDX", "2026-12-02", "index");
    expect(idx!.symbol).toBe("NDX");
    expect(idx!.contract).toBeNull();
    expect(idx!.candles.at(-1)!.close).toBe(21000);
  });

  it("returns null for unknown or failing snapshots", async () => {
    const md = createMockMarketData();
    await expect(md.getCandles("NDX", "2026-12-01", "index")).resolves.toBeNull();
    await expect(md.getCandles("SPX", "2020-01-01", "index")).resolves.toBeNull();
  });
});
