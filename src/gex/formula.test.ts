import { applySign, gexPerOnePct } from "./formula";
import { DEFAULT_METHODOLOGY } from "../config/methodology";

describe("gexPerOnePct", () => {
  it("matches a hand calculation", () => {
    // 0.001 x 1000 x 100 x 6000^2 x 0.01 = 3.6e9 / 100 ... computed step by step:
    // 0.001 * 1000 = 1; 1 * 100 = 100; 100 * 36,000,000 = 3.6e9; * 0.01 = 3.6e7
    expect(gexPerOnePct(0.001, 1000, 100, 6000)).toBeCloseTo(36_000_000, 6);
  });
  it("is zero for zero open interest", () => {
    expect(gexPerOnePct(0.001, 0, 100, 6000)).toBe(0);
  });
  it("is NaN for non-finite input", () => {
    expect(gexPerOnePct(Number.NaN, 1, 100, 6000)).toBeNaN();
  });
});

describe("applySign", () => {
  it("uses calls positive, puts negative by default", () => {
    expect(applySign(5, "call", DEFAULT_METHODOLOGY.sign)).toBe(5);
    expect(applySign(5, "put", DEFAULT_METHODOLOGY.sign)).toBe(-5);
  });
});
