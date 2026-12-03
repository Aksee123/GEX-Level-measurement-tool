import { bsGamma, expiryInstant, normPdf, timeToExpiryYears } from "./blackScholes";

describe("normPdf", () => {
  it("matches the known value at 0", () => {
    expect(normPdf(0)).toBeCloseTo(0.3989422804, 9);
  });
});

describe("bsGamma", () => {
  it("matches an independently computed reference value", () => {
    // S=100, K=100, T=1, sigma=0.2, r=0, q=0
    // d1 = 0.1, gamma = pdf(0.1) / (100 * 0.2 * 1) = 0.396952547 / 20 = 0.019847627
    expect(bsGamma(100, 100, 1, 0.2)).toBeCloseTo(0.0198476274, 8);
  });

  it("applies the dividend yield discount", () => {
    // S=100, K=100, T=1, sigma=0.2, r=0.05, q=0.02
    // d1 = (0 + (0.03 + 0.02)) / 0.2 = 0.25; gamma = e^-0.02 * pdf(0.25) / 20
    const expected = (Math.exp(-0.02) * 0.3866681168) / 20;
    expect(bsGamma(100, 100, 1, 0.2, 0.05, 0.02)).toBeCloseTo(expected, 8);
  });

  it("returns NaN for unusable inputs", () => {
    expect(bsGamma(100, 100, 0, 0.2)).toBeNaN();
    expect(bsGamma(100, 100, 1, 0)).toBeNaN();
    expect(bsGamma(-1, 100, 1, 0.2)).toBeNaN();
  });
});

describe("expiry time helpers", () => {
  it("uses EST (UTC-5) in December", () => {
    expect(expiryInstant("2026-12-18").toISOString()).toBe("2026-12-18T21:00:00.000Z");
  });

  it("uses EDT (UTC-4) in July", () => {
    expect(expiryInstant("2026-07-17").toISOString()).toBe("2026-07-17T20:00:00.000Z");
  });

  it("handles the DST boundaries", () => {
    // 2026: DST starts Sun 8 Mar, ends Sun 1 Nov
    expect(expiryInstant("2026-03-06").toISOString()).toBe("2026-03-06T21:00:00.000Z");
    expect(expiryInstant("2026-03-09").toISOString()).toBe("2026-03-09T20:00:00.000Z");
    expect(expiryInstant("2026-10-30").toISOString()).toBe("2026-10-30T20:00:00.000Z");
    expect(expiryInstant("2026-11-02").toISOString()).toBe("2026-11-02T21:00:00.000Z");
  });

  it("computes one day as 1/365 year", () => {
    const t = timeToExpiryYears("2026-12-17T16:00:00-05:00", "2026-12-18");
    expect(t).toBeCloseTo(1 / 365, 10);
  });

  it("is zero at expiry and NaN for bad input", () => {
    expect(timeToExpiryYears("2026-12-18T16:00:00-05:00", "2026-12-18")).toBe(0);
    expect(timeToExpiryYears("not a date", "2026-12-18")).toBeNaN();
    expect(timeToExpiryYears("2026-12-18T16:00:00-05:00", "18/12/2026")).toBeNaN();
  });
});
