import { aggregateByExpiration, aggregateByStrike } from "./aggregation";
import { DEFAULT_METHODOLOGY, withOverrides } from "../config/methodology";
import type { OptionRecord } from "../types";

/** Checked index access (tsconfig has noUncheckedIndexedAccess). */
function at<T>(arr: readonly T[], i: number): T {
  const v = arr[i];
  if (v === undefined) throw new Error(`no element at index ${i}`);
  return v;
}
function first<T>(arr: readonly T[]): T {
  return at(arr, 0);
}

/**
 * Base record chosen so one GEX unit is easy to compute by hand:
 *   gamma 0.01, OI 10, multiplier 100, S 100
 *   0.01 x 10 = 0.1; 0.1 x 100 = 10; 10 x 100^2 = 100,000; x 0.01 = 1,000
 */
function rec(p: Partial<OptionRecord> = {}): OptionRecord {
  return {
    underlying: "SPX",
    snapshotTime: "2026-12-02T16:00:00-05:00",
    expiration: "2026-12-18",
    optionType: "call",
    strike: 100,
    openInterest: 10,
    gamma: 0.01,
    multiplier: 100,
    underlyingPrice: 100,
    source: "test (synthetic)",
    ...p,
  };
}

const cfg = DEFAULT_METHODOLOGY;

describe("aggregateByStrike", () => {
  it("handles a single call", () => {
    const s = first(aggregateByStrike([rec()], cfg));
    // call magnitude = 1,000 (see rec comment); no puts
    expect(s).toEqual({
      strike: 100,
      callGex: 1000,
      putGex: 0,
      netGex: 1000, // +1 x 1000 + -1 x 0
      totalAbsoluteGex: 1000,
      callOpenInterest: 10,
      putOpenInterest: 0,
    });
  });

  it("handles a single put: magnitude stays positive, net is negative", () => {
    const s = first(aggregateByStrike([rec({ optionType: "put" })], cfg));
    expect(s.callGex).toBe(0);
    expect(s.putGex).toBeCloseTo(1000, 9);
    expect(s.netGex).toBeCloseTo(-1000, 9); // +1 x 0 + -1 x 1000
    expect(s.totalAbsoluteGex).toBeCloseTo(1000, 9);
    expect(s.putOpenInterest).toBe(10);
  });

  it("combines a call and a put at the same strike", () => {
    const ladder = aggregateByStrike(
      [rec({ openInterest: 30 }), rec({ optionType: "put", openInterest: 10 })],
      cfg,
    );
    expect(ladder).toHaveLength(1);
    const s = at(ladder, 0);
    // call: 0.01 x 30 x 100 x 10,000 x 0.01 = 3,000; put: 1,000
    expect(s.callGex).toBeCloseTo(3000, 9);
    expect(s.putGex).toBeCloseTo(1000, 9);
    expect(s.netGex).toBeCloseTo(2000, 9); // 3000 - 1000
    expect(s.totalAbsoluteGex).toBeCloseTo(4000, 9); // 3000 + 1000
    expect(s.callOpenInterest).toBe(30);
    expect(s.putOpenInterest).toBe(10);
  });

  it("sums multiple expirations at one strike", () => {
    const s = first(aggregateByStrike(
      [rec({ expiration: "2026-12-04" }), rec({ expiration: "2026-12-18", openInterest: 20 })],
      cfg,
    ));
    // 1,000 (OI 10) + 2,000 (OI 20) = 3,000; OI 10 + 20 = 30
    expect(s.callGex).toBeCloseTo(3000, 9);
    expect(s.callOpenInterest).toBe(30);
  });

  it("gives zero exposure for zero open interest but keeps the strike", () => {
    const s = first(aggregateByStrike([rec({ openInterest: 0 })], cfg));
    expect(s.strike).toBe(100);
    expect(s.callGex).toBe(0);
    expect(s.netGex).toBe(0);
    expect(s.callOpenInterest).toBe(0);
  });

  it("uses each record's multiplier (100 vs 50)", () => {
    const ladder = aggregateByStrike([rec({ strike: 100 }), rec({ strike: 110, multiplier: 50 })], cfg);
    // strike 110: 0.01 x 10 x 50 x 10,000 x 0.01 = 500 (half of 1,000)
    expect(at(ladder, 0).callGex).toBeCloseTo(1000, 9);
    expect(at(ladder, 1).callGex).toBeCloseTo(500, 9);
  });

  it("uses each record's underlyingPrice", () => {
    const s = first(aggregateByStrike([rec({ underlyingPrice: 200 })], cfg));
    // 0.01 x 10 x 100 x 200^2 x 0.01 = 0.1 x 100 x 40,000 x 0.01 = 4,000
    expect(s.callGex).toBeCloseTo(4000, 9);
  });

  it("returns positive and negative net strikes ascending by strike", () => {
    const ladder = aggregateByStrike(
      [
        rec({ strike: 120, optionType: "put", openInterest: 20 }), // net -2,000
        rec({ strike: 90, openInterest: 50 }), // net +5,000
        rec({ strike: 105, optionType: "put" }), // net -1,000
      ],
      cfg,
    );
    expect(ladder.map((s) => s.strike)).toEqual([90, 105, 120]);
    expect(at(ladder, 0).netGex).toBeCloseTo(5000, 9);
    expect(at(ladder, 1).netGex).toBeCloseTo(-1000, 9);
    expect(at(ladder, 2).netGex).toBeCloseTo(-2000, 9);
  });

  it("applies a flipped sign convention from config", () => {
    const flipped = withOverrides({ sign: { call: -1, put: 1, label: "test" } });
    const records = [rec({ openInterest: 10 }), rec({ optionType: "put", openInterest: 30 })];
    // call 1,000, put 3,000
    // default: +1 x 1000 + -1 x 3000 = -2,000
    // flipped: -1 x 1000 + +1 x 3000 = +2,000
    expect(first(aggregateByStrike(records, cfg)).netGex).toBeCloseTo(-2000, 9);
    const s = first(aggregateByStrike(records, flipped));
    expect(s.netGex).toBeCloseTo(2000, 9);
    // magnitudes do not depend on the sign convention
    expect(s.callGex).toBeCloseTo(1000, 9);
    expect(s.putGex).toBeCloseTo(3000, 9);
    expect(s.totalAbsoluteGex).toBeCloseTo(4000, 9);
  });

  it("skips a record whose magnitude is NaN without crashing or counting its OI", () => {
    const ladder = aggregateByStrike(
      [rec({ strike: 100 }), rec({ strike: 100, gamma: Number.NaN, openInterest: 99 }), rec({ strike: 110, gamma: Number.NaN })],
      cfg,
    );
    expect(ladder.map((s) => s.strike)).toEqual([100]);
    expect(at(ladder, 0).callGex).toBeCloseTo(1000, 9);
    expect(at(ladder, 0).callOpenInterest).toBe(10);
  });

  it("returns an empty ladder for no records", () => {
    expect(aggregateByStrike([], cfg)).toEqual([]);
  });

  it("keeps precision for values in the 1e12 range", () => {
    // call: 0.01 x 1,000,000 x 100 x 10,000^2 x 0.01
    //     = 10,000 x 100 x 100,000,000 x 0.01 = 1e12
    // put:  0.01 x 1 x 100 x 1e8 x 0.01 = 1 x 1e8 x 0.01 = 1,000,000
    // net = 1e12 - 1e6 = 999,999,000,000
    const s = first(aggregateByStrike(
      [
        rec({ strike: 10000, openInterest: 1_000_000, underlyingPrice: 10000 }),
        rec({ strike: 10000, optionType: "put", openInterest: 1, underlyingPrice: 10000 }),
      ],
      cfg,
    ));
    const expectedNet = 999_999_000_000;
    expect(s.callGex).toBeCloseTo(1e12, 0);
    expect(s.netGex).toBeCloseTo(expectedNet, 0);
    expect(Math.abs(s.netGex - expectedNet) / expectedNet).toBeLessThan(1e-12);
    expect(s.totalAbsoluteGex).toBeCloseTo(1_000_001_000_000, 0); // 1e12 + 1e6
  });
});

describe("aggregateByExpiration", () => {
  it("groups by expiration ascending with signed net", () => {
    const rows = aggregateByExpiration(
      [
        rec({ expiration: "2027-01-15", openInterest: 20 }), // call 2,000
        rec({ expiration: "2026-12-04", strike: 90 }), // call 1,000
        rec({ expiration: "2026-12-04", strike: 110, optionType: "put", openInterest: 30 }), // put 3,000
        rec({ expiration: "2026-12-18", optionType: "put" }), // put 1,000
      ],
      cfg,
    );
    expect(rows.map((r) => r.expiration)).toEqual(["2026-12-04", "2026-12-18", "2027-01-15"]);
    // 2026-12-04: call 1,000, put 3,000, net 1,000 - 3,000 = -2,000
    expect(at(rows, 0).callGex).toBeCloseTo(1000, 9);
    expect(at(rows, 0).putGex).toBeCloseTo(3000, 9);
    expect(at(rows, 0).netGex).toBeCloseTo(-2000, 9);
    // 2026-12-18: put only, net -1,000
    expect(at(rows, 1).netGex).toBeCloseTo(-1000, 9);
    // 2027-01-15: call only, net +2,000
    expect(at(rows, 2).netGex).toBeCloseTo(2000, 9);
  });

  it("applies the flipped sign convention", () => {
    const flipped = withOverrides({ sign: { call: -1, put: 1, label: "test" } });
    const r = first(aggregateByExpiration([rec(), rec({ optionType: "put", openInterest: 30 })], flipped));
    // -1 x 1,000 + 1 x 3,000 = 2,000
    expect(r.netGex).toBeCloseTo(2000, 9);
  });
});
