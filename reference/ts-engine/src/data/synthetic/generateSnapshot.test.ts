import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  FIXTURE_SPECS,
  PROFILES,
  fixtureFileName,
  generateSnapshot,
  mulberry32,
  serializeSnapshot,
  syntheticExpirations,
  syntheticIv,
  syntheticStrikes,
} from "./generateSnapshot";
import { validateSnapshot } from "../validation/validateSnapshot";
import type { SnapshotIndexEntry } from "../../types";

const FIXTURE_DIR = join(process.cwd(), "public", "fixtures");

describe("mulberry32", () => {
  it("is deterministic per seed and stays in [0, 1)", () => {
    const a = mulberry32(7);
    const b = mulberry32(7);
    const c = mulberry32(8);
    const xa = Array.from({ length: 50 }, () => a());
    const xb = Array.from({ length: 50 }, () => b());
    const xc = Array.from({ length: 50 }, () => c());
    expect(xa).toEqual(xb);
    expect(xa).not.toEqual(xc);
    expect(xa.every((x) => x >= 0 && x < 1)).toBe(true);
  });
});

describe("generateSnapshot determinism", () => {
  it("same params give byte-identical output; a different seed differs", () => {
    const p = { underlying: "SPX", tradingDate: "2026-12-02", seed: 3, scenario: "normal" } as const;
    expect(serializeSnapshot(generateSnapshot(p))).toBe(serializeSnapshot(generateSnapshot(p)));
    expect(serializeSnapshot(generateSnapshot({ ...p, seed: 4 }))).not.toBe(serializeSnapshot(generateSnapshot(p)));
  });

  it("serializeSnapshot output is valid JSON that round-trips", () => {
    const f = generateSnapshot({ underlying: "NDX", tradingDate: "2026-12-02", seed: 1, scenario: "normal" });
    expect(JSON.parse(serializeSnapshot(f))).toEqual(f);
  });
});

describe("calendar and strike grid (expected values worked out by hand)", () => {
  it("2026-12-02 (Wed): 5 weekdays + 6 Fridays + 6 third Fridays, deduplicated", () => {
    // Weekdays: Dec 3, 4, 7, 8, 9. Fridays: Dec 4, 11, 18, 25, Jan 1, Jan 8.
    // Third Fridays: Dec 18, Jan 15, Feb 19, Mar 19, Apr 16, May 21 (2027).
    expect(syntheticExpirations("2026-12-02")).toEqual([
      "2026-12-03", "2026-12-04", "2026-12-07", "2026-12-08", "2026-12-09",
      "2026-12-11", "2026-12-18", "2026-12-25", "2027-01-01", "2027-01-08",
      "2027-01-15", "2027-02-19", "2027-03-19", "2027-04-16", "2027-05-21",
    ]);
  });

  it("skips a third Friday that is not after the trading date", () => {
    // 2026-12-18 is itself the December third Friday, so monthlies start in January.
    const exps = syntheticExpirations("2026-12-18");
    expect(exps[0]).toBe("2026-12-21");
    expect(exps).not.toContain("2026-12-18");
    expect(exps.at(-1)).toBe("2027-06-18");
  });

  it("SPX strikes: 25-pt grid 4800..7200 plus 5-pt grid 5820..6180", () => {
    // (7200-4800)/25+1 = 97, (6180-5820)/5+1 = 73, overlap 5825..6175 by 25 = 15 -> 155
    const k = syntheticStrikes(PROFILES.SPX);
    expect(k).toHaveLength(155);
    expect(k[0]).toBe(4800);
    expect(k.at(-1)).toBe(7200);
    expect(k).toContain(5820);
    expect(k).toContain(6180);
    expect(k).not.toContain(5815);
    expect(k).not.toContain(6185);
  });

  it("NDX strikes: 100-pt grid 16800..25200 plus 25-pt grid 20375..21625", () => {
    // 85 + 51 - 13 (multiples of 100 in 20400..21600) = 123
    const k = syntheticStrikes(PROFILES.NDX);
    expect(k).toHaveLength(123);
    expect(k[0]).toBe(16800);
    expect(k.at(-1)).toBe(25200);
    expect(k).toContain(20375);
    expect(k).toContain(21625);
  });

  it("IV smile: put skew, call wing, term bump, clamps", () => {
    expect(syntheticIv(6000, 6000, 0)).toBeCloseTo(0.14, 12);
    // 0.14 + 0.35 * ln(6000/5400) + 0.02 = 0.14 + 0.35 * 0.1053605 + 0.02 = 0.1968762
    expect(syntheticIv(6000, 5400, 0.5)).toBeCloseTo(0.1968762, 6);
    // 0.14 + 0.05 * ln(6600/6000) + 0.01 = 0.14 + 0.05 * 0.0953102 + 0.01 = 0.1547655
    expect(syntheticIv(6000, 6600, 0.25)).toBeCloseTo(0.1547655, 6);
    expect(syntheticIv(6000, 100, 1)).toBe(0.8);
  });
});

describe("generated SPX normal snapshot", () => {
  const f = generateSnapshot({ underlying: "SPX", tradingDate: "2026-12-02", seed: 1202, scenario: "normal" });

  it("is labelled synthetic with the seed in the source", () => {
    expect(f.synthetic).toBe(true);
    expect(f.source).toBe("SYNTHETIC test data, generator v1, seed=1202. Not market data.");
    expect(f.underlyingPrice).toBe(6000);
    expect(f.snapshotTime).toBe("2026-12-02T16:00:00-05:00");
    expect(f.riskFreeRate).toBe(0.04);
    expect(f.dividendYield).toBe(0.013);
    expect(f.defaultMultiplier).toBe(100);
    expect(f.futures).toEqual({ symbol: "ES", contract: "ESZ6", price: 6035, timestamp: "2026-12-02T16:00:00-05:00" });
  });

  it("has 155 strikes x 15 expirations x 2 types rows, integer OI >= 0", () => {
    expect(f.options).toHaveLength(155 * 15 * 2);
    expect(f.options.every((r) => Number.isInteger(r.openInterest) && (r.openInterest as number) >= 0)).toBe(true);
  });

  it("ATM Dec-18 gamma matches a hand-computed Black-Scholes value", () => {
    // T = 16 days / 365 = 0.0438356; iv = round4(0.14 + 0.02 * T / 0.5) = 0.1418
    // d1 = (r - q + iv^2/2) T / (iv sqrt T) = 0.03705362 * 0.0438356 / 0.0296886 = 0.054710
    // gamma = e^(-qT) phi(d1) / (S iv sqrt T) = 0.9994303 * 0.3983457 / (6000 * 0.0296886) = 0.0022350
    const row = f.options.find((r) => r.expiration === "2026-12-18" && r.strike === 6000 && r.optionType === "call");
    expect(row?.impliedVolatility).toBe(0.1418);
    expect(row?.gamma).toBeCloseTo(0.002235, 6);
  });

  it("puts carry more OI below spot and calls more above (summed)", () => {
    const sum = (pred: (r: (typeof f.options)[number]) => boolean) =>
      f.options.filter(pred).reduce((s, r) => s + (r.openInterest as number), 0);
    const putsBelow = sum((r) => r.optionType === "put" && (r.strike as number) < 6000);
    const callsBelow = sum((r) => r.optionType === "call" && (r.strike as number) < 6000);
    const callsAbove = sum((r) => r.optionType === "call" && (r.strike as number) > 6000);
    const putsAbove = sum((r) => r.optionType === "put" && (r.strike as number) > 6000);
    expect(putsBelow).toBeGreaterThan(callsBelow);
    expect(callsAbove).toBeGreaterThan(putsAbove);
  });

  it("passes validation with no issues", () => {
    const outcome = validateSnapshot(f);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.snapshot.rejectedCount).toBe(0);
    expect(outcome.snapshot.issues).toEqual([]);
  });
});

describe("scenarios", () => {
  it("bad_rows_stale_futures: exactly the 6 injected rows are rejected, futures 60 min early", () => {
    const f = generateSnapshot({ underlying: "SPX", tradingDate: "2026-12-01", seed: 1201, scenario: "bad_rows_stale_futures" });
    expect(f.futures?.timestamp).toBe("2026-12-01T15:00:00-05:00");
    const outcome = validateSnapshot(f);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.snapshot.rejectedCount).toBe(6);
    expect(outcome.snapshot.acceptedCount).toBe(f.options.length - 6);
    expect(outcome.snapshot.issues.map((i) => i.field).sort()).toEqual(
      ["duplicate", "expiration", "gamma", "openInterest", "optionType", "strike"].sort(),
    );
    expect(outcome.snapshot.futures).not.toBeNull(); // stale is kept; S3 flags it
  });

  it("missing_futures: futures is null", () => {
    const f = generateSnapshot({ underlying: "NDX", tradingDate: "2026-12-01", seed: 2201, scenario: "missing_futures" });
    expect(f.futures).toBeNull();
    expect(validateSnapshot(f).ok).toBe(true);
  });
});

describe("committed fixtures are up to date", () => {
  it("index.json lists the 4 specs", () => {
    const index = JSON.parse(readFileSync(join(FIXTURE_DIR, "index.json"), "utf8")) as SnapshotIndexEntry[];
    expect(index).toEqual(
      FIXTURE_SPECS.map((s) => ({
        underlying: s.underlying,
        tradingDate: s.tradingDate,
        path: `/fixtures/${s.underlying}_${s.tradingDate}.json`,
        synthetic: true,
        note: s.note,
      })),
    );
  });

  it.each(FIXTURE_SPECS.map((s) => [fixtureFileName(s), s] as const))(
    "%s equals a fresh generator run (run `npm run fixtures` if this fails)",
    (name, spec) => {
      const { note: _note, ...params } = spec;
      const onDisk = readFileSync(join(FIXTURE_DIR, name), "utf8");
      expect(onDisk).toBe(serializeSnapshot(generateSnapshot(params)));
      expect(onDisk.length).toBeLessThan(1.5 * 1024 * 1024);
    },
  );
});
