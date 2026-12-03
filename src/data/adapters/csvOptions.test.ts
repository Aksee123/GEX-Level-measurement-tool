import { describe, expect, it } from "vitest";
import { parseOptionsCsv } from "./csvOptions";
import { validateSnapshot } from "../validation/validateSnapshot";

describe("parseOptionsCsv", () => {
  it("parses the documented header", () => {
    const csv = [
      "expiration,option_type,strike,open_interest,gamma,implied_volatility,multiplier",
      "2026-12-18,C,6000,1500,0.0021,0.15,100",
    ].join("\n");
    expect(parseOptionsCsv(csv)).toEqual([
      {
        expiration: "2026-12-18",
        optionType: "C",
        strike: 6000,
        openInterest: 1500,
        gamma: 0.0021,
        impliedVolatility: 0.15,
        multiplier: 100,
      },
    ]);
  });

  it("is case insensitive, accepts any column order, trims spaces and handles CRLF", () => {
    const csv = " GAMMA , Strike,Option_Type , OPEN_INTEREST,Expiration\r\n 0.001 , 6100 , put , 25 , 2026-12-18 \r\n";
    expect(parseOptionsCsv(csv)).toEqual([
      { expiration: "2026-12-18", optionType: "put", strike: 6100, openInterest: 25, gamma: 0.001 },
    ]);
  });

  it("turns empty and missing trailing cells into null", () => {
    const csv = "expiration,option_type,strike,open_interest,gamma,implied_volatility\n2026-12-18,P,,10,,\n2026-12-18,P,5900";
    expect(parseOptionsCsv(csv)).toEqual([
      { expiration: "2026-12-18", optionType: "P", strike: null, openInterest: 10, gamma: null, impliedVolatility: null },
      { expiration: "2026-12-18", optionType: "P", strike: 5900, openInterest: null, gamma: null, impliedVolatility: null },
    ]);
  });

  it("keeps the raw text when a numeric cell is not a number", () => {
    const csv = "expiration,option_type,strike,open_interest,gamma\n2026-12-18,C,abc,1e3,n/a";
    expect(parseOptionsCsv(csv)).toEqual([
      { expiration: "2026-12-18", optionType: "C", strike: "abc", openInterest: 1000, gamma: "n/a" },
    ]);
  });

  it("a missing required column gives null; unknown columns are ignored; blank lines skipped", () => {
    const csv = "strike,vendor_id,gamma\n\n6000,XYZ,0.002\n";
    expect(parseOptionsCsv(csv)).toEqual([
      { expiration: null, optionType: null, strike: 6000, openInterest: null, gamma: 0.002 },
    ]);
  });

  it("returns [] for empty input or header only", () => {
    expect(parseOptionsCsv("")).toEqual([]);
    expect(parseOptionsCsv("expiration,option_type,strike,open_interest,gamma\n")).toEqual([]);
  });

  it("feeds validateSnapshot, which rejects the bad CSV rows", () => {
    const rows = parseOptionsCsv(
      "expiration,option_type,strike,open_interest,gamma\n2026-12-18,C,6000,10,0.002\n2026-12-18,C,abc,10,0.002\n2026-12-18,P,6000,10,",
    );
    const outcome = validateSnapshot({
      schemaVersion: 1,
      synthetic: true,
      source: "SYNTHETIC unit-test CSV. Not market data.",
      underlying: "SPX",
      tradingDate: "2026-12-02",
      snapshotTime: "2026-12-02T16:00:00-05:00",
      underlyingPrice: 6000,
      riskFreeRate: 0.04,
      dividendYield: 0.013,
      defaultMultiplier: 100,
      futures: null,
      options: rows,
    });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.snapshot.acceptedCount).toBe(1);
    expect(outcome.snapshot.issues.map((i) => [i.index, i.field])).toEqual([
      [1, "strike"],
      [2, "gamma"],
    ]);
  });
});
