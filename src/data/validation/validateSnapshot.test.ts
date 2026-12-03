import { describe, expect, it } from "vitest";
import { validateSnapshot } from "./validateSnapshot";
import type { ValidatedSnapshot, ValidationOutcome } from "../../types";

/** A small, hand-written, valid snapshot. Mutate copies of it in each test. */
function base(): Record<string, unknown> {
  return {
    schemaVersion: 1,
    synthetic: true,
    source: "SYNTHETIC unit-test snapshot. Not market data.",
    underlying: "SPX",
    tradingDate: "2026-12-02",
    snapshotTime: "2026-12-02T16:00:00-05:00",
    underlyingPrice: 6000,
    riskFreeRate: 0.04,
    dividendYield: 0.013,
    defaultMultiplier: 100,
    futures: { symbol: "ES", contract: "ESZ6", price: 6035, timestamp: "2026-12-02T16:00:00-05:00" },
    options: [
      { expiration: "2026-12-18", optionType: "call", strike: 6000, openInterest: 100, gamma: 0.002, impliedVolatility: 0.15 },
      { expiration: "2026-12-18", optionType: "put", strike: 6000, openInterest: 200, gamma: 0.002, impliedVolatility: 0.15 },
      { expiration: "2026-12-18", optionType: "call", strike: 6100, openInterest: 0, gamma: 0.001 },
    ],
  };
}

function withRows(rows: unknown[]): Record<string, unknown> {
  return { ...base(), options: rows };
}

const goodRow = { expiration: "2026-12-18", optionType: "call", strike: 6000, openInterest: 100, gamma: 0.002 };

function ok(outcome: ValidationOutcome): ValidatedSnapshot {
  if (!outcome.ok) throw new Error(`expected ok, got ${outcome.code}: ${outcome.message}`);
  return outcome.snapshot;
}

type Fatal = Extract<ValidationOutcome, { ok: false }>;

function fatal(outcome: ValidationOutcome): Fatal {
  if (outcome.ok) throw new Error("expected a fatal outcome");
  return outcome;
}

function fatalCode(outcome: ValidationOutcome): string {
  return fatal(outcome).code;
}

describe("validateSnapshot: happy path", () => {
  it("accepts a valid snapshot and builds OptionRecords from the header", () => {
    const s = ok(validateSnapshot(base()));
    expect(s.acceptedCount).toBe(3);
    expect(s.rejectedCount).toBe(0);
    expect(s.issues).toEqual([]);
    expect(s.meta).toEqual({
      underlying: "SPX",
      tradingDate: "2026-12-02",
      snapshotTime: "2026-12-02T16:00:00-05:00",
      underlyingPrice: 6000,
      riskFreeRate: 0.04,
      dividendYield: 0.013,
      source: "SYNTHETIC unit-test snapshot. Not market data.",
      synthetic: true,
    });
    expect(s.futures).toEqual({ symbol: "ES", contract: "ESZ6", price: 6035, timestamp: "2026-12-02T16:00:00-05:00" });
    expect(s.records[0]).toEqual({
      underlying: "SPX",
      snapshotTime: "2026-12-02T16:00:00-05:00",
      expiration: "2026-12-18",
      optionType: "call",
      strike: 6000,
      openInterest: 100,
      gamma: 0.002,
      multiplier: 100,
      underlyingPrice: 6000,
      impliedVolatility: 0.15,
      source: "SYNTHETIC unit-test snapshot. Not market data.",
    });
    // No IV in the input: the key is absent, not undefined-filled with a made-up number.
    expect("impliedVolatility" in s.records[2]!).toBe(false);
  });

  it("keeps zero OI rows (zero OI is valid)", () => {
    const s = ok(validateSnapshot(base()));
    expect(s.records[2]!.openInterest).toBe(0);
  });

  it("accepts an expiration equal to the trading date", () => {
    const s = ok(validateSnapshot(withRows([{ ...goodRow, expiration: "2026-12-02" }])));
    expect(s.acceptedCount).toBe(1);
  });

  it("uses the row multiplier when present and the default when missing or null", () => {
    const s = ok(
      validateSnapshot(
        withRows([
          { ...goodRow, strike: 6000, multiplier: 50 },
          { ...goodRow, strike: 6005 },
          { ...goodRow, strike: 6010, multiplier: null },
        ]),
      ),
    );
    expect(s.records.map((r) => r.multiplier)).toEqual([50, 100, 100]);
  });
});

describe("validateSnapshot: fatal header errors", () => {
  it.each<[string, unknown]>([
    ["null", null],
    ["array", []],
    ["string", "hello"],
  ])("not an object (%s) is INVALID_SNAPSHOT", (_label, input) => {
    expect(fatalCode(validateSnapshot(input))).toBe("INVALID_SNAPSHOT");
  });

  it.each<[string, unknown]>([
    ["schemaVersion", 2],
    ["schemaVersion", undefined],
    ["tradingDate", "2026/12/02"],
    ["tradingDate", "2026-02-30"],
    ["tradingDate", undefined],
    ["snapshotTime", "not a time"],
    ["snapshotTime", "2026-12-02T16:00:00"], // no offset: ambiguous
    ["snapshotTime", 1733173200000],
    ["underlyingPrice", 0],
    ["underlyingPrice", -1],
    ["underlyingPrice", "6000"],
    ["underlyingPrice", Number.NaN],
    ["riskFreeRate", Number.POSITIVE_INFINITY],
    ["riskFreeRate", null],
    ["dividendYield", "0.01"],
    ["defaultMultiplier", 0],
    ["defaultMultiplier", undefined],
    ["options", "rows"],
    ["options", undefined],
    ["synthetic", "yes"],
    ["source", ""],
    ["underlying", undefined],
  ])("%s = %s is INVALID_SNAPSHOT", (field, value) => {
    const input = { ...base(), [field]: value };
    const outcome = fatal(validateSnapshot(input));
    expect(outcome.code).toBe("INVALID_SNAPSHOT");
    expect(outcome.issues.at(-1)).toMatchObject({ index: null, field, severity: "error" });
  });

  it.each(["SPY", "RUT", "ES"])("underlying %s is UNSUPPORTED_SYMBOL", (sym) => {
    expect(fatalCode(validateSnapshot({ ...base(), underlying: sym }))).toBe("UNSUPPORTED_SYMBOL");
  });

  it("accepts NDX with NQ futures", () => {
    const s = ok(
      validateSnapshot({
        ...base(),
        underlying: "NDX",
        futures: { symbol: "NQ", contract: "NQZ6", price: 21150, timestamp: "2026-12-02T16:00:00-05:00" },
      }),
    );
    expect(s.meta.underlying).toBe("NDX");
    expect(s.futures?.symbol).toBe("NQ");
  });

  it("zero accepted rows is NO_VALID_RECORDS and keeps the row issues", () => {
    const outcome = fatal(validateSnapshot(withRows([{ ...goodRow, gamma: null }, { ...goodRow, strike: 0 }])));
    expect(outcome.code).toBe("NO_VALID_RECORDS");
    expect(outcome.issues.filter((i) => i.index !== null).map((i) => i.field)).toEqual(["gamma", "strike"]);
  });

  it("an empty options array is NO_VALID_RECORDS", () => {
    expect(fatalCode(validateSnapshot(withRows([])))).toBe("NO_VALID_RECORDS");
  });
});

describe("validateSnapshot: row rejections", () => {
  it.each<[string, Record<string, unknown>, string]>([
    ["expiration not YYYY-MM-DD", { expiration: "12/18/2026" }, "expiration"],
    ["expiration not a real date", { expiration: "2026-12-32" }, "expiration"],
    ["expiration missing", { expiration: null }, "expiration"],
    ["expiration before tradingDate", { expiration: "2026-12-01" }, "expiration"],
    ["optionType X", { optionType: "X" }, "optionType"],
    ["optionType missing", { optionType: undefined }, "optionType"],
    ["strike 0", { strike: 0 }, "strike"],
    ["strike negative", { strike: -5 }, "strike"],
    ["strike text", { strike: "abc" }, "strike"],
    ["openInterest negative", { openInterest: -10 }, "openInterest"],
    ["openInterest NaN", { openInterest: Number.NaN }, "openInterest"],
    ["openInterest text", { openInterest: "10" }, "openInterest"],
    ["gamma null", { gamma: null }, "gamma"],
    ["gamma negative", { gamma: -0.001 }, "gamma"],
    ["gamma infinite", { gamma: Number.POSITIVE_INFINITY }, "gamma"],
    ["multiplier 0", { multiplier: 0 }, "multiplier"],
    ["multiplier negative", { multiplier: -100 }, "multiplier"],
    ["multiplier text", { multiplier: "x" }, "multiplier"],
  ])("rejects a row with %s", (_label, patch, field) => {
    const s = ok(validateSnapshot(withRows([goodRow, { ...goodRow, strike: 6050, ...patch }])));
    expect(s.acceptedCount).toBe(1);
    expect(s.rejectedCount).toBe(1);
    expect(s.issues).toHaveLength(1);
    expect(s.issues[0]).toMatchObject({ index: 1, field, severity: "error" });
  });

  it("rejects a row that is not an object", () => {
    const s = ok(validateSnapshot(withRows([goodRow, 42, null])));
    expect(s.rejectedCount).toBe(2);
    expect(s.issues.map((i) => [i.index, i.field])).toEqual([
      [1, "row"],
      [2, "row"],
    ]);
  });

  it("reports every problem of a row but counts the row once", () => {
    const s = ok(validateSnapshot(withRows([goodRow, { ...goodRow, strike: 0, gamma: null }])));
    expect(s.rejectedCount).toBe(1);
    expect(s.issues.map((i) => i.field).sort()).toEqual(["gamma", "strike"]);
  });
});

describe("validateSnapshot: duplicates", () => {
  it("keeps the first of (expiration, optionType, strike) and rejects later ones", () => {
    const s = ok(
      validateSnapshot(
        withRows([
          { ...goodRow, openInterest: 1 },
          { ...goodRow, openInterest: 2 },
          { ...goodRow, optionType: "C", openInterest: 3 }, // same key after normalization
          { ...goodRow, optionType: "put", openInterest: 4 }, // different type: not a duplicate
        ]),
      ),
    );
    expect(s.records.map((r) => r.openInterest)).toEqual([1, 4]);
    expect(s.rejectedCount).toBe(2);
    expect(s.issues.map((i) => [i.index, i.field])).toEqual([
      [1, "duplicate"],
      [2, "duplicate"],
    ]);
  });

  it("an invalid row does not claim the key of a later valid row", () => {
    const s = ok(validateSnapshot(withRows([{ ...goodRow, gamma: null }, { ...goodRow, openInterest: 7 }])));
    expect(s.records).toHaveLength(1);
    expect(s.records[0]!.openInterest).toBe(7);
    expect(s.issues.map((i) => i.field)).toEqual(["gamma"]);
  });
});

describe("validateSnapshot: normalization and warnings", () => {
  it.each<[string, "call" | "put"]>([
    ["C", "call"],
    ["c", "call"],
    ["Call", "call"],
    ["CALL", "call"],
    [" call ", "call"],
    ["P", "put"],
    ["p", "put"],
    ["Put", "put"],
    ["PUT", "put"],
  ])("normalizes optionType %j to %s", (raw, expected) => {
    const s = ok(validateSnapshot(withRows([{ ...goodRow, optionType: raw }])));
    expect(s.records[0]!.optionType).toBe(expected);
  });

  it.each<[string, unknown]>([
    ["zero", 0],
    ["negative", -0.2],
    ["above 5", 5.01],
    ["text", "0.2"],
    ["NaN", Number.NaN],
  ])("drops an IV that is %s and warns, keeping the row", (_label, iv) => {
    const s = ok(validateSnapshot(withRows([{ ...goodRow, impliedVolatility: iv }])));
    expect(s.acceptedCount).toBe(1);
    expect("impliedVolatility" in s.records[0]!).toBe(false);
    expect(s.issues).toEqual([expect.objectContaining({ index: 0, field: "impliedVolatility", severity: "warning" })]);
  });

  it("keeps an IV of exactly 5 (upper bound inclusive)", () => {
    const s = ok(validateSnapshot(withRows([{ ...goodRow, impliedVolatility: 5 }])));
    expect(s.records[0]!.impliedVolatility).toBe(5);
    expect(s.issues).toEqual([]);
  });

  it("accepts a non-integer OI with a warning", () => {
    const s = ok(validateSnapshot(withRows([{ ...goodRow, openInterest: 10.5 }])));
    expect(s.records[0]!.openInterest).toBe(10.5);
    expect(s.issues).toEqual([expect.objectContaining({ index: 0, field: "openInterest", severity: "warning" })]);
  });
});

describe("validateSnapshot: futures", () => {
  it("futures null stays null with no issue (basis step reports missing)", () => {
    const s = ok(validateSnapshot({ ...base(), futures: null }));
    expect(s.futures).toBeNull();
    expect(s.issues).toEqual([]);
  });

  it.each<[string, unknown, string]>([
    ["missing", undefined, "futures"],
    ["not an object", "ESZ6", "futures"],
    ["wrong symbol for SPX", { symbol: "NQ", contract: "NQZ6", price: 21150, timestamp: "2026-12-02T16:00:00-05:00" }, "futures.symbol"],
    ["bad price", { symbol: "ES", contract: "ESZ6", price: 0, timestamp: "2026-12-02T16:00:00-05:00" }, "futures.price"],
    ["text price", { symbol: "ES", contract: "ESZ6", price: "6035", timestamp: "2026-12-02T16:00:00-05:00" }, "futures.price"],
    ["bad timestamp", { symbol: "ES", contract: "ESZ6", price: 6035, timestamp: "yesterday" }, "futures.timestamp"],
    ["empty contract", { symbol: "ES", contract: "", price: 6035, timestamp: "2026-12-02T16:00:00-05:00" }, "futures.contract"],
  ])("invalid futures (%s) becomes null with a warning, not fatal", (_label, futures, field) => {
    const s = ok(validateSnapshot({ ...base(), futures }));
    expect(s.futures).toBeNull();
    expect(s.acceptedCount).toBe(3);
    expect(s.issues).toEqual([expect.objectContaining({ index: null, field, severity: "warning" })]);
  });

  it("a stale but well-formed futures timestamp is kept (staleness is the basis step's job)", () => {
    const s = ok(
      validateSnapshot({
        ...base(),
        futures: { symbol: "ES", contract: "ESZ6", price: 6035, timestamp: "2026-12-02T15:00:00-05:00" },
      }),
    );
    expect(s.futures?.timestamp).toBe("2026-12-02T15:00:00-05:00");
    expect(s.issues).toEqual([]);
  });
});

describe("validateSnapshot: never throws", () => {
  it.each<unknown>([undefined, 0, true, { schemaVersion: 1 }, { ...base(), options: [undefined, [], "x"] }])(
    "returns an outcome for %j",
    (input) => {
      expect(() => validateSnapshot(input)).not.toThrow();
    },
  );
});
