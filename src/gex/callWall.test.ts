import { findCallWall } from "./callWall";
import { aggregateByStrike } from "./aggregation";
import { DEFAULT_METHODOLOGY, withOverrides } from "../config/methodology";
import type { OptionRecord, StrikeExposure } from "../types";

function row(strike: number, callGex: number, callOpenInterest: number, putGex = 0): StrikeExposure {
  return {
    strike,
    callGex,
    putGex,
    netGex: callGex - putGex,
    totalAbsoluteGex: callGex + putGex,
    callOpenInterest,
    putOpenInterest: 0,
  };
}

const byGex = DEFAULT_METHODOLOGY; // default method is call_gex
const byOi = withOverrides({ callWall: { method: "call_oi", label: "Strike with the largest call OI" } });

describe("findCallWall", () => {
  it("defaults to the call_gex method", () => {
    expect(DEFAULT_METHODOLOGY.callWall.method).toBe("call_gex");
  });

  it("gives different strikes for call GEX and call OI on the same ladder", () => {
    // 100: near spot, high gamma -> callGex 5,000 from only 100 contracts
    // 120: far OTM, low gamma   -> callGex 2,000 from 400 contracts
    const ladder = [row(100, 5000, 100), row(120, 2000, 400), row(110, 3000, 200)];
    expect(findCallWall(ladder, byGex)).toEqual({ strike: 100, value: 5000, method: "call_gex" });
    expect(findCallWall(ladder, byOi)).toEqual({ strike: 120, value: 400, method: "call_oi" });
  });

  it("gives different strikes when the ladder comes from records", () => {
    const base: OptionRecord = {
      underlying: "SPX",
      snapshotTime: "2026-12-02T16:00:00-05:00",
      expiration: "2026-12-18",
      optionType: "call",
      strike: 100,
      openInterest: 10,
      gamma: 0.05,
      multiplier: 100,
      underlyingPrice: 100,
      source: "test (synthetic)",
    };
    const ladder = aggregateByStrike(
      [
        // 100: 0.05 x 10 x 100 x 10,000 x 0.01 = 5,000
        base,
        // 130: 0.001 x 40 x 100 x 10,000 x 0.01 = 400, but OI 40 > 10
        { ...base, strike: 130, gamma: 0.001, openInterest: 40 },
      ],
      byGex,
    );
    expect(findCallWall(ladder, byGex)?.strike).toBe(100);
    expect(findCallWall(ladder, byGex)?.value).toBeCloseTo(5000, 9);
    expect(findCallWall(ladder, byOi)).toEqual({ strike: 130, value: 40, method: "call_oi" });
  });

  it("ignores put exposure", () => {
    // 90 has a huge put GEX but tiny call GEX; the wall is 110
    const ladder = [row(90, 10, 1, 1_000_000), row(110, 700, 50)];
    expect(findCallWall(ladder, byGex)).toEqual({ strike: 110, value: 700, method: "call_gex" });
  });

  it("breaks ties by lower strike for both methods", () => {
    const ladder = [row(120, 800, 300), row(100, 800, 300), row(110, 500, 100)];
    expect(findCallWall(ladder, byGex)?.strike).toBe(100);
    expect(findCallWall(ladder, byOi)?.strike).toBe(100);
  });

  it("returns null when all call values are zero", () => {
    const ladder = [row(100, 0, 0, 500), row(110, 0, 0, 900)];
    expect(findCallWall(ladder, byGex)).toBeNull();
    expect(findCallWall(ladder, byOi)).toBeNull();
  });

  it("returns null for an empty ladder", () => {
    expect(findCallWall([], byGex)).toBeNull();
    expect(findCallWall([], byOi)).toBeNull();
  });

  it("keeps the 1e12 range exact enough", () => {
    const ladder = [row(6000, 1.2e12 + 1, 10), row(6100, 1.2e12, 20)];
    const wall = findCallWall(ladder, byGex);
    expect(wall?.strike).toBe(6000);
    expect(wall?.value).toBeCloseTo(1.2e12 + 1, 0);
  });
});
