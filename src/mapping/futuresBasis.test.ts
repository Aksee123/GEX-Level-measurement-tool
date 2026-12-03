import { describe, expect, it } from "vitest";
import { computeBasis, mapToFutures, MISSING_FUTURES_WARNING } from "./futuresBasis";
import { DEFAULT_METHODOLOGY } from "../config/methodology";
import type { BasisResult, FuturesReference, FuturesSymbol, SnapshotMeta, Underlying } from "../types";

const INDEX_TIME = "2026-12-02T16:00:00-05:00";

function meta(underlying: Underlying, price: number): SnapshotMeta {
  return {
    underlying,
    tradingDate: "2026-12-02",
    snapshotTime: INDEX_TIME,
    underlyingPrice: price,
    riskFreeRate: 0.04,
    dividendYield: 0.01,
    source: "unit-test (synthetic)",
    synthetic: true,
  };
}

function fut(symbol: FuturesSymbol, price: number, timestamp = INDEX_TIME): FuturesReference {
  return { symbol, contract: `${symbol}Z6`, price, timestamp };
}

describe("computeBasis", () => {
  it("positive basis (futures above index)", () => {
    const b = computeBasis(meta("SPX", 6000), fut("ES", 6025.5), DEFAULT_METHODOLOGY);
    // 6025.5 - 6000 = 25.5
    expect(b.status).toBe("ok");
    expect(b.basis).toBeCloseTo(25.5, 10);
    expect(b.futuresContract).toBe("ESZ6");
    expect(b.futuresPrice).toBe(6025.5);
    expect(b.indexTimestamp).toBe(INDEX_TIME);
    expect(b.timestampSkewMinutes).toBe(0);
    expect(b.warnings).toEqual([]);
  });

  it("negative basis (futures below index)", () => {
    const b = computeBasis(meta("NDX", 21000), fut("NQ", 20987.25), DEFAULT_METHODOLOGY);
    // 20987.25 - 21000 = -12.75
    expect(b.status).toBe("ok");
    expect(b.basis).toBeCloseTo(-12.75, 10);
  });

  it("missing futures: status missing, basis null, explicit warning", () => {
    const b = computeBasis(meta("SPX", 6000), null, DEFAULT_METHODOLOGY);
    expect(b.status).toBe("missing");
    expect(b.basis).toBeNull();
    expect(b.futuresContract).toBeNull();
    expect(b.futuresPrice).toBeNull();
    expect(b.futuresTimestamp).toBeNull();
    expect(b.timestampSkewMinutes).toBeNull();
    expect(b.warnings).toEqual([MISSING_FUTURES_WARNING]);
    expect(MISSING_FUTURES_WARNING).toBe("Futures reference missing: levels shown on the index scale only.");
  });

  it("non-finite futures price is treated as missing", () => {
    const b = computeBasis(meta("SPX", 6000), fut("ES", Number.NaN), DEFAULT_METHODOLOGY);
    expect(b.status).toBe("missing");
    expect(b.basis).toBeNull();
    expect(b.warnings).toEqual([MISSING_FUTURES_WARNING]);
  });

  it("symbol mismatch: never maps SPX with an NQ price", () => {
    const b = computeBasis(meta("SPX", 6000), fut("NQ", 21000), DEFAULT_METHODOLOGY);
    expect(b.status).toBe("missing");
    expect(b.basis).toBeNull();
    expect(b.warnings).toHaveLength(1);
    expect(b.warnings[0]).toMatch(/NQ.*SPX.*ES/);
    expect(mapToFutures(6000, b)).toBeNull();

    const b2 = computeBasis(meta("NDX", 21000), fut("ES", 6000), DEFAULT_METHODOLOGY);
    expect(b2.status).toBe("missing");
  });

  it("29 minute skew is ok, 31 minute skew is stale (limit 30)", () => {
    const ok = computeBasis(meta("SPX", 6000), fut("ES", 6020, "2026-12-02T15:31:00-05:00"), DEFAULT_METHODOLOGY);
    expect(ok.status).toBe("ok");
    expect(ok.timestampSkewMinutes).toBeCloseTo(29, 10);
    expect(ok.warnings).toEqual([]);

    // Same instant written in UTC: 21:31Z is 16:31 ET, 31 minutes after the index time.
    const stale = computeBasis(meta("SPX", 6000), fut("ES", 6020, "2026-12-02T21:31:00Z"), DEFAULT_METHODOLOGY);
    expect(stale.status).toBe("stale");
    expect(stale.basis).toBeCloseTo(20, 10);
    expect(stale.timestampSkewMinutes).toBeCloseTo(31, 10);
    expect(stale.warnings).toHaveLength(1);
    expect(stale.warnings[0]).toMatch(/31\.0 minutes/);
  });

  it("unparsable futures timestamp is stale with a warning, basis kept", () => {
    const b = computeBasis(meta("SPX", 6000), fut("ES", 6010, "yesterday-ish"), DEFAULT_METHODOLOGY);
    expect(b.status).toBe("stale");
    expect(b.basis).toBeCloseTo(10, 10);
    expect(b.timestampSkewMinutes).toBeNull();
    expect(b.warnings[0]).toMatch(/yesterday-ish/);
  });
});

describe("mapToFutures", () => {
  it("adds the basis and leaves the source value unchanged", () => {
    const b = computeBasis(meta("SPX", 6000), fut("ES", 6025.5), DEFAULT_METHODOLOGY);
    const source = 6100;
    expect(mapToFutures(source, b)).toBeCloseTo(6125.5, 10);
    expect(source).toBe(6100);

    const neg = computeBasis(meta("NDX", 21000), fut("NQ", 20987.25), DEFAULT_METHODOLOGY);
    expect(mapToFutures(21500, neg)).toBeCloseTo(21487.25, 10);
  });

  it("returns null when the basis is missing", () => {
    const b = computeBasis(meta("SPX", 6000), null, DEFAULT_METHODOLOGY);
    expect(mapToFutures(6100, b)).toBeNull();
  });

  it("still maps with a stale basis (the UI shows the warning)", () => {
    const b: BasisResult = {
      status: "stale",
      basis: 15,
      futuresContract: "ESZ6",
      futuresPrice: 6015,
      futuresTimestamp: "2026-12-02T17:00:00-05:00",
      indexTimestamp: INDEX_TIME,
      timestampSkewMinutes: 60,
      warnings: ["stale"],
    };
    expect(mapToFutures(6000, b)).toBe(6015);
  });
});
