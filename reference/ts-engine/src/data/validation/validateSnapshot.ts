// OWNER: S1 (data). Validates an untrusted snapshot and normalizes it.
import type {
  FuturesReference,
  OptionRecord,
  OptionType,
  SnapshotMeta,
  Underlying,
  ValidationIssue,
  ValidationOutcome,
} from "../../types";
import { INSTRUMENT_MAP, SUPPORTED_UNDERLYINGS } from "../../types";

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;
/** ISO 8601 date-time with an explicit offset (Z or +hh:mm). A time without offset is ambiguous. */
const ISO_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
/** Implied volatility outside (0, IV_MAX] is treated as unusable. */
const IV_MAX = 5;

/** YYYY-MM-DD that is also a real calendar date (rejects 2026-02-30). */
export function isValidYmd(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const m = YMD.exec(value);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === value;
}

export function isValidIsoTime(value: unknown): value is string {
  return typeof value === "string" && ISO_WITH_OFFSET.test(value) && !Number.isNaN(Date.parse(value));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isPresent(value: unknown): boolean {
  return value !== undefined && value !== null;
}

/** Accepts call/put/C/P in any case, with surrounding spaces. */
export function normalizeOptionType(value: unknown): OptionType | null {
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  if (v === "c" || v === "call") return "call";
  if (v === "p" || v === "put") return "put";
  return null;
}

function show(value: unknown): string {
  if (typeof value === "number" && !Number.isFinite(value)) return String(value);
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

type FatalCode = "INVALID_SNAPSHOT" | "NO_VALID_RECORDS" | "UNSUPPORTED_SYMBOL";

function fatal(code: FatalCode, field: string, message: string, issues: ValidationIssue[] = []): ValidationOutcome {
  return {
    ok: false,
    code,
    message,
    issues: [...issues, { index: null, field, message, severity: "error" }],
  };
}

/**
 * Validate an untrusted snapshot (parsed JSON) and normalize it.
 * Bad rows are rejected with issues; a bad header is a fatal INVALID_SNAPSHOT;
 * zero accepted rows is NO_VALID_RECORDS; a symbol other than SPX/NDX is
 * UNSUPPORTED_SYMBOL. Never throws for bad data.
 */
export function validateSnapshot(input: unknown): ValidationOutcome {
  // ---- Snapshot header (fatal) -------------------------------------------
  if (!isRecord(input)) return fatal("INVALID_SNAPSHOT", "snapshot", "Snapshot is not a JSON object.");
  const h = input;

  if (h.schemaVersion !== 1) {
    return fatal("INVALID_SNAPSHOT", "schemaVersion", `Unsupported schemaVersion ${show(h.schemaVersion)}, expected 1.`);
  }
  if (typeof h.underlying !== "string" || h.underlying.trim() === "") {
    return fatal("INVALID_SNAPSHOT", "underlying", "Missing underlying symbol.");
  }
  const underlyingRaw = h.underlying.trim().toUpperCase();
  if (!(SUPPORTED_UNDERLYINGS as readonly string[]).includes(underlyingRaw)) {
    return fatal(
      "UNSUPPORTED_SYMBOL",
      "underlying",
      `Unsupported underlying ${show(h.underlying)}. Supported: ${SUPPORTED_UNDERLYINGS.join(", ")}.`,
    );
  }
  const underlying = underlyingRaw as Underlying;

  if (!isValidYmd(h.tradingDate)) {
    return fatal("INVALID_SNAPSHOT", "tradingDate", `tradingDate ${show(h.tradingDate)} is not a valid YYYY-MM-DD date.`);
  }
  if (!isValidIsoTime(h.snapshotTime)) {
    return fatal(
      "INVALID_SNAPSHOT",
      "snapshotTime",
      `snapshotTime ${show(h.snapshotTime)} is not an ISO 8601 time with an offset.`,
    );
  }
  if (!isFiniteNumber(h.underlyingPrice) || h.underlyingPrice <= 0) {
    return fatal(
      "INVALID_SNAPSHOT",
      "underlyingPrice",
      `underlyingPrice ${show(h.underlyingPrice)} must be a finite number > 0.`,
    );
  }
  if (!isFiniteNumber(h.riskFreeRate)) {
    return fatal("INVALID_SNAPSHOT", "riskFreeRate", `riskFreeRate ${show(h.riskFreeRate)} must be a finite number.`);
  }
  if (!isFiniteNumber(h.dividendYield)) {
    return fatal("INVALID_SNAPSHOT", "dividendYield", `dividendYield ${show(h.dividendYield)} must be a finite number.`);
  }
  if (!isFiniteNumber(h.defaultMultiplier) || h.defaultMultiplier <= 0) {
    return fatal(
      "INVALID_SNAPSHOT",
      "defaultMultiplier",
      `defaultMultiplier ${show(h.defaultMultiplier)} must be a finite number > 0.`,
    );
  }
  // Without these two the UI cannot label the data honestly.
  if (typeof h.synthetic !== "boolean") {
    return fatal("INVALID_SNAPSHOT", "synthetic", "synthetic must be true or false so the UI can label the data.");
  }
  if (typeof h.source !== "string" || h.source.trim() === "") {
    return fatal("INVALID_SNAPSHOT", "source", "source must be a non-empty string so the UI can label the data.");
  }
  if (!Array.isArray(h.options)) {
    return fatal("INVALID_SNAPSHOT", "options", "options must be an array.");
  }

  const tradingDate = h.tradingDate;
  const snapshotTime = h.snapshotTime;
  const underlyingPrice = h.underlyingPrice;
  const defaultMultiplier = h.defaultMultiplier;
  const source = h.source;
  const rows: unknown[] = h.options;

  const meta: SnapshotMeta = {
    underlying,
    tradingDate,
    snapshotTime,
    underlyingPrice,
    riskFreeRate: h.riskFreeRate,
    dividendYield: h.dividendYield,
    source,
    synthetic: h.synthetic,
  };

  const issues: ValidationIssue[] = [];

  // ---- Futures (never fatal) ---------------------------------------------
  const futures = validateFutures(h, underlying, issues);

  // ---- Rows ----------------------------------------------------------------
  const records: OptionRecord[] = [];
  const seen = new Map<string, number>();
  let rejectedCount = 0;

  rows.forEach((row, index) => {
    const rowErrors: ValidationIssue[] = [];
    const rowWarnings: ValidationIssue[] = [];
    const err = (field: string, message: string) => rowErrors.push({ index, field, message, severity: "error" });
    const warn = (field: string, message: string) => rowWarnings.push({ index, field, message, severity: "warning" });

    if (!isRecord(row)) {
      issues.push({ index, field: "row", message: "Row is not an object.", severity: "error" });
      rejectedCount++;
      return;
    }

    const expiration = row.expiration;
    if (!isValidYmd(expiration)) {
      err("expiration", `expiration ${show(expiration)} is not a valid YYYY-MM-DD date.`);
    } else if (expiration < tradingDate) {
      err("expiration", `expiration ${expiration} is before tradingDate ${tradingDate}.`);
    }

    const optionType = normalizeOptionType(row.optionType);
    if (optionType === null) err("optionType", `optionType ${show(row.optionType)} is not call/put (or C/P).`);

    const strike = row.strike;
    if (!isFiniteNumber(strike) || strike <= 0) err("strike", `strike ${show(strike)} must be a finite number > 0.`);

    const oi = row.openInterest;
    if (!isFiniteNumber(oi) || oi < 0) {
      err("openInterest", `openInterest ${show(oi)} must be a finite number >= 0.`);
    } else if (!Number.isInteger(oi)) {
      warn("openInterest", `openInterest ${oi} is not a whole number of contracts; kept as is.`);
    }

    const gamma = row.gamma;
    if (!isFiniteNumber(gamma) || gamma < 0) err("gamma", `gamma ${show(gamma)} must be a finite number >= 0.`);

    let multiplier = defaultMultiplier;
    if (isPresent(row.multiplier)) {
      if (!isFiniteNumber(row.multiplier) || row.multiplier <= 0) {
        err("multiplier", `multiplier ${show(row.multiplier)} must be a finite number > 0.`);
      } else {
        multiplier = row.multiplier;
      }
    }

    let impliedVolatility: number | undefined;
    if (isPresent(row.impliedVolatility)) {
      const iv = row.impliedVolatility;
      if (isFiniteNumber(iv) && iv > 0 && iv <= IV_MAX) {
        impliedVolatility = iv;
      } else {
        warn("impliedVolatility", `impliedVolatility ${show(iv)} is outside (0, ${IV_MAX}]; value dropped.`);
      }
    }

    if (
      rowErrors.length > 0 ||
      typeof expiration !== "string" ||
      optionType === null ||
      !isFiniteNumber(strike) ||
      !isFiniteNumber(oi) ||
      !isFiniteNumber(gamma)
    ) {
      issues.push(...rowErrors, ...rowWarnings);
      rejectedCount++;
      return;
    }

    // Duplicate check only for rows that are otherwise valid, so a broken row
    // never "claims" a key and hides a later good one.
    const key = `${expiration}|${optionType}|${strike}`;
    const first = seen.get(key);
    if (first !== undefined) {
      issues.push(
        {
          index,
          field: "duplicate",
          message: `Duplicate of row ${first} (same expiration, optionType, strike); first row kept.`,
          severity: "error",
        },
        ...rowWarnings,
      );
      rejectedCount++;
      return;
    }
    seen.set(key, index);

    issues.push(...rowWarnings);
    const record: OptionRecord = {
      underlying,
      snapshotTime,
      expiration,
      optionType,
      strike,
      openInterest: oi,
      gamma,
      multiplier,
      underlyingPrice,
      source,
    };
    if (impliedVolatility !== undefined) record.impliedVolatility = impliedVolatility;
    records.push(record);
  });

  if (records.length === 0) {
    return fatal(
      "NO_VALID_RECORDS",
      "options",
      `No valid option rows (${rows.length} rows, ${rejectedCount} rejected).`,
      issues,
    );
  }

  return {
    ok: true,
    snapshot: {
      meta,
      futures,
      records,
      issues,
      acceptedCount: records.length,
      rejectedCount,
    },
  };
}

/** Returns a clean FuturesReference or null. Problems become warnings, never fatal. */
function validateFutures(
  h: Record<string, unknown>,
  underlying: Underlying,
  issues: ValidationIssue[],
): FuturesReference | null {
  const warn = (field: string, message: string): null => {
    issues.push({ index: null, field, message: `${message} Futures basis unavailable.`, severity: "warning" });
    return null;
  };

  if (h.futures === undefined) return warn("futures", "futures field is missing.");
  const f = h.futures;
  if (f === null) return null; // explicitly no futures observation: the basis step reports "missing"
  if (!isRecord(f)) return warn("futures", "futures is not an object.");

  const expected = INSTRUMENT_MAP[underlying];
  if (f.symbol !== expected) {
    return warn("futures.symbol", `futures.symbol ${show(f.symbol)} does not match ${expected} for ${underlying}.`);
  }
  if (typeof f.contract !== "string" || f.contract.trim() === "") {
    return warn("futures.contract", "futures.contract must be a non-empty string.");
  }
  if (!isFiniteNumber(f.price) || f.price <= 0) {
    return warn("futures.price", `futures.price ${show(f.price)} must be a finite number > 0.`);
  }
  if (!isValidIsoTime(f.timestamp)) {
    return warn("futures.timestamp", `futures.timestamp ${show(f.timestamp)} is not an ISO 8601 time with an offset.`);
  }
  return { symbol: expected, contract: f.contract.trim(), price: f.price, timestamp: f.timestamp };
}
