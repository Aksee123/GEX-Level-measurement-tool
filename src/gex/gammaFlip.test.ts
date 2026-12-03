import { describe, expect, it } from "vitest";
import { computeGammaFlip, findCrossings, selectNearest } from "./gammaFlip";
import { DEFAULT_METHODOLOGY, withOverrides } from "../config/methodology";
import { bsGamma, timeToExpiryYears } from "./blackScholes";
import { applySign, gexPerOnePct } from "./formula";
import type { OptionRecord, OptionType, SnapshotMeta } from "../types";

const SNAPSHOT_TIME = "2026-12-02T16:00:00-05:00";

function makeMeta(spot = 100, overrides: Partial<SnapshotMeta> = {}): SnapshotMeta {
  return {
    underlying: "SPX",
    tradingDate: "2026-12-02",
    snapshotTime: SNAPSHOT_TIME,
    underlyingPrice: spot,
    riskFreeRate: 0.04,
    dividendYield: 0.01,
    source: "unit-test (synthetic)",
    synthetic: true,
    ...overrides,
  };
}

function rec(
  optionType: OptionType,
  strike: number,
  openInterest: number,
  expiration: string,
  impliedVolatility: number | null = 0.2,
): OptionRecord {
  const r: OptionRecord = {
    underlying: "SPX",
    snapshotTime: SNAPSHOT_TIME,
    expiration,
    optionType,
    strike,
    openInterest,
    gamma: 0,
    multiplier: 100,
    underlyingPrice: 100,
    source: "unit-test (synthetic)",
  };
  if (impliedVolatility !== null) r.impliedVolatility = impliedVolatility;
  return r;
}

// ---------------------------------------------------------------------------
// Independent reference implementation (does NOT use blackScholes.ts / formula.ts)
// ---------------------------------------------------------------------------

/** Year fraction computed by hand: Dec 17 is in US standard time, so 16:00 ET = 21:00 UTC. */
const T_2027_12_17 = (Date.UTC(2027, 11, 17, 21, 0) - Date.UTC(2026, 11, 2, 21, 0)) / (365 * 24 * 3600 * 1000);
/** Jan 15 is in US standard time. */
const T_2027_01_15 = (Date.UTC(2027, 0, 15, 21, 0) - Date.UTC(2026, 11, 2, 21, 0)) / (365 * 24 * 3600 * 1000);

interface RefOption {
  sign: 1 | -1;
  K: number;
  oi: number;
  T: number;
  iv: number;
}

/** Signed dollar gamma per 1% at price P: e^{-qT} phi(d1) / (P sigma sqrt T) * oi * 100 * P^2 * 0.01. */
function refNetGex(P: number, book: RefOption[], r: number, q: number): number {
  let s = 0;
  for (const o of book) {
    const vol = o.iv * Math.sqrt(o.T);
    const d1 = (Math.log(P / o.K) + (r - q + (o.iv * o.iv) / 2) * o.T) / vol;
    const phi = Math.exp((-d1 * d1) / 2) / Math.sqrt(2 * Math.PI);
    const gamma = (Math.exp(-q * o.T) * phi) / (P * vol);
    s += o.sign * gamma * o.oi * 100 * P * P * 0.01;
  }
  return s;
}

/** Bisection for a root of f in [lo, hi], where f(lo) and f(hi) have opposite signs. */
function bisect(f: (x: number) => number, lo: number, hi: number): number {
  let a = lo;
  let b = hi;
  let fa = f(a);
  expect(Math.sign(fa)).not.toBe(Math.sign(f(b)));
  for (let i = 0; i < 200; i++) {
    const m = (a + b) / 2;
    const fm = f(m);
    if (Math.sign(fm) === Math.sign(fa)) {
      a = m;
      fa = fm;
    } else {
      b = m;
    }
  }
  return (a + b) / 2;
}

describe("computeGammaFlip: grid", () => {
  it("uses spot +/- 15% in 0.25% steps: 121 points, spot is a grid point", () => {
    const meta = makeMeta(6000);
    const res = computeGammaFlip([rec("call", 6000, 100, "2027-12-17")], meta, DEFAULT_METHODOLOGY);
    // By hand: min = 6000 * 0.85 = 5100, max = 6900, step = 15, (6900 - 5100) / 15 = 120 steps -> 121 points.
    expect(res.grid.min).toBeCloseTo(5100, 9);
    expect(res.grid.max).toBeCloseTo(6900, 9);
    expect(res.grid.step).toBeCloseTo(15, 9);
    expect(res.profile).toHaveLength(121);
    expect(res.profile.map((p) => p.price)).toContain(6000);
    expect(res.profile[0]!.price).toBeCloseTo(5100, 9);
    expect(res.profile[120]!.price).toBeCloseTo(6900, 9);
    expect(res.method).toBe("bs_reprice_grid");
  });

  it("profile value at spot equals the plain sum of signed GEX at spot", () => {
    const spot = 6000;
    const meta = makeMeta(spot);
    const records = [
      rec("call", 6100, 1200, "2027-12-17", 0.16),
      rec("put", 5800, 900, "2027-01-15", 0.22),
      rec("call", 5950, 300, "2027-01-15", 0.18),
    ];
    const res = computeGammaFlip(records, meta, DEFAULT_METHODOLOGY);
    let expected = 0;
    for (const r of records) {
      const T = timeToExpiryYears(meta.snapshotTime, r.expiration, DEFAULT_METHODOLOGY.expiryTimeET);
      const g = bsGamma(spot, r.strike, T, r.impliedVolatility!, meta.riskFreeRate, meta.dividendYield);
      expected += applySign(gexPerOnePct(g, r.openInterest, r.multiplier, spot), r.optionType, DEFAULT_METHODOLOGY.sign);
    }
    const atSpot = res.profile.find((p) => p.price === spot);
    expect(atSpot).toBeDefined();
    expect(atSpot!.netGex).toBeCloseTo(expected, 6);
  });
});

describe("computeGammaFlip: crossings", () => {
  it("two-option toy book: grid crossing matches an independent bisection within one step", () => {
    const meta = makeMeta(100);
    // Put at 90 (negative) dominates low prices, call at 105 (positive) dominates high prices.
    const records = [rec("call", 105, 1000, "2027-12-17"), rec("put", 90, 1500, "2027-12-17")];
    const res = computeGammaFlip(records, meta, DEFAULT_METHODOLOGY);

    const book: RefOption[] = [
      { sign: 1, K: 105, oi: 1000, T: T_2027_12_17, iv: 0.2 },
      { sign: -1, K: 90, oi: 1500, T: T_2027_12_17, iv: 0.2 },
    ];
    const root = bisect((P) => refNetGex(P, book, 0.04, 0.01), 85, 115);

    expect(res.status).toBe("found");
    expect(res.crossings).toHaveLength(1);
    expect(res.selected).not.toBeNull();
    expect(Math.abs(res.selected! - root)).toBeLessThan(res.grid.step);
    expect(res.excludedRecords).toBe(0);
  });

  it("two crossings: both reported ascending, the one nearest spot is selected", () => {
    const meta = makeMeta(101);
    const records = [
      rec("put", 92, 1000, "2027-01-15", 0.15),
      rec("call", 100, 1000, "2027-01-15", 0.15),
      rec("put", 108, 1000, "2027-01-15", 0.15),
    ];
    const res = computeGammaFlip(records, meta, DEFAULT_METHODOLOGY);

    const book: RefOption[] = [
      { sign: -1, K: 92, oi: 1000, T: T_2027_01_15, iv: 0.15 },
      { sign: 1, K: 100, oi: 1000, T: T_2027_01_15, iv: 0.15 },
      { sign: -1, K: 108, oi: 1000, T: T_2027_01_15, iv: 0.15 },
    ];
    const f = (P: number) => refNetGex(P, book, 0.04, 0.01);
    // f(100) > 0 (call at the money), f(85.85) < 0 and f(116.15) < 0 (puts dominate the wings).
    const lowRoot = bisect(f, 85.85, 100);
    const highRoot = bisect(f, 100, 116.15);

    expect(res.status).toBe("found");
    expect(res.crossings).toHaveLength(2);
    expect(res.crossings[0]!).toBeLessThan(res.crossings[1]!);
    expect(Math.abs(res.crossings[0]! - lowRoot)).toBeLessThan(res.grid.step);
    expect(Math.abs(res.crossings[1]! - highRoot)).toBeLessThan(res.grid.step);
    // Spot 101: high root (about 103) is about 2 away, low root (about 96) about 5 away.
    expect(res.selected).toBe(res.crossings[1]);
    expect(res.selectionRule).toMatch(/nearest_to_spot/);
  });

  it("only calls: profile is all positive, status none_in_range", () => {
    const records = [rec("call", 95, 500, "2027-12-17"), rec("call", 110, 800, "2027-01-15")];
    const res = computeGammaFlip(records, makeMeta(100), DEFAULT_METHODOLOGY);
    expect(res.status).toBe("none_in_range");
    expect(res.crossings).toEqual([]);
    expect(res.selected).toBeNull();
    expect(res.profile).toHaveLength(121);
    expect(res.profile.every((p) => p.netGex > 0)).toBe(true);
  });

  it("findCrossings: exact zero counts once, interpolation is linear", () => {
    // Hand math: between (10, -1) and (11, 3) the zero is at 10 + 1 * 1/4 = 10.25.
    expect(
      findCrossings([
        { price: 10, netGex: -1 },
        { price: 11, netGex: 3 },
      ]),
    ).toEqual([10.25]);
    // -2, 0, +2: one crossing at the zero point, not three.
    expect(
      findCrossings([
        { price: 1, netGex: -2 },
        { price: 2, netGex: 0 },
        { price: 3, netGex: 2 },
      ]),
    ).toEqual([2]);
    // Touching zero and bouncing back is still reported as a crossing point.
    expect(
      findCrossings([
        { price: 1, netGex: 2 },
        { price: 2, netGex: 0 },
        { price: 3, netGex: 2 },
      ]),
    ).toEqual([2]);
  });

  it("selectNearest: tie goes to the lower crossing", () => {
    expect(selectNearest([98, 102], 100)).toBe(98);
    expect(selectNearest([90, 99, 104], 100)).toBe(99);
    expect(selectNearest([], 100)).toBeNull();
  });
});

describe("computeGammaFlip: exclusions and unavailable", () => {
  it("all IV missing: unavailable, every record excluded, reason given", () => {
    const records = [
      rec("call", 105, 1000, "2027-12-17", null),
      rec("put", 95, 1000, "2027-12-17", null),
      rec("put", 90, 1000, "2027-12-17", 0),
    ];
    const res = computeGammaFlip(records, makeMeta(100), DEFAULT_METHODOLOGY);
    expect(res.status).toBe("unavailable");
    expect(res.excludedRecords).toBe(3);
    expect(res.selected).toBeNull();
    expect(res.crossings).toEqual([]);
    expect(res.reason).toBeTruthy();
  });

  it("no records at all: unavailable", () => {
    const res = computeGammaFlip([], makeMeta(100), DEFAULT_METHODOLOGY);
    expect(res.status).toBe("unavailable");
    expect(res.excludedRecords).toBe(0);
  });

  it("excludes options closer to expiry than the minimum (one hour by default)", () => {
    // Snapshot at 15:30 ET, same-day expiry at 16:00 ET: T = 30 minutes < 1 hour.
    const meta = makeMeta(100, { snapshotTime: "2026-12-02T15:30:00-05:00" });
    const longDated = [rec("call", 105, 1000, "2027-12-17"), rec("put", 90, 1500, "2027-12-17")];
    const nearExpiry = rec("put", 100, 5000, "2026-12-02");
    // Already expired (expiry before snapshot) is excluded too.
    const expired = rec("call", 100, 5000, "2026-12-01");

    const withNear = computeGammaFlip([...longDated, nearExpiry, expired], meta, DEFAULT_METHODOLOGY);
    const without = computeGammaFlip(longDated, meta, DEFAULT_METHODOLOGY);
    expect(withNear.excludedRecords).toBe(2);
    expect(withNear.profile).toEqual(without.profile);
    expect(withNear.selected).toBe(without.selected);

    // Lowering the threshold to 10 minutes keeps the 30-minute option in.
    const cfg = withOverrides({ gammaFlip: { ...DEFAULT_METHODOLOGY.gammaFlip, minTimeToExpiryYears: 10 / (365 * 24 * 60) } });
    const kept = computeGammaFlip([...longDated, nearExpiry], meta, cfg);
    expect(kept.excludedRecords).toBe(0);
  });
});

describe("computeGammaFlip: performance", () => {
  it("121 grid points x 4,000 records runs well under 200 ms", () => {
    const spot = 6000;
    const expiries = ["2026-12-04", "2026-12-18", "2027-01-15", "2027-03-19", "2027-06-18", "2027-12-17"];
    const records: OptionRecord[] = [];
    for (let i = 0; records.length < 4000; i++) {
      const strike = 4500 + (i % 334) * 10;
      const exp = expiries[i % expiries.length]!;
      records.push(rec(i % 2 === 0 ? "call" : "put", strike, 100 + (i % 50), exp, 0.12 + (i % 10) * 0.01));
    }
    computeGammaFlip(records, makeMeta(spot), DEFAULT_METHODOLOGY); // warm-up
    const t0 = performance.now();
    const res = computeGammaFlip(records, makeMeta(spot), DEFAULT_METHODOLOGY);
    const ms = performance.now() - t0;
    expect(res.profile).toHaveLength(121);
    // 200 ms is the target; CI machines vary, so the hard limit is looser.
    expect(ms).toBeLessThan(500);
  });
});
