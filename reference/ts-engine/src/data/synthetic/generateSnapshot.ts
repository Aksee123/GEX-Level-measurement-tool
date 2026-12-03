// OWNER: S1 (data). Pure synthetic snapshot generator. No I/O, no clock.
//
// Everything here produces SYNTHETIC test data. It is not market data and is
// not meant to resemble any real close. Reference prices are round on purpose.
import type { FuturesReference, RawOptionRow, SnapshotFile, Underlying } from "../../types";
import { INSTRUMENT_MAP } from "../../types";
import { bsGamma, timeToExpiryYears } from "../../gex/blackScholes";

export const GENERATOR_VERSION = 1;

/** Which demo state the file represents. */
export type SyntheticScenario = "normal" | "bad_rows_stale_futures" | "missing_futures";

export interface UnderlyingProfile {
  underlying: Underlying;
  spot: number;
  dividendYield: number;
  futuresContract: string;
  futuresPrice: number;
  /** Fine strike step inside fineBandPct of spot. */
  fineStep: number;
  fineBandPct: number;
  /** Coarse strike step out to coarseBandPct of spot. */
  coarseStep: number;
  coarseBandPct: number;
  /** Strikes that are multiples of these get extra OI (multiplicative weights). */
  roundStrikeWeights: ReadonlyArray<{ multipleOf: number; weight: number }>;
  /** Peak OI near spot, in contracts, before random noise. */
  peakOpenInterest: number;
}

export const PROFILES: Record<Underlying, UnderlyingProfile> = {
  SPX: {
    underlying: "SPX",
    spot: 6000,
    dividendYield: 0.013,
    futuresContract: "ESZ6",
    futuresPrice: 6035,
    fineStep: 5,
    fineBandPct: 0.03,
    coarseStep: 25,
    coarseBandPct: 0.2,
    roundStrikeWeights: [
      { multipleOf: 100, weight: 2 },
      { multipleOf: 250, weight: 1.75 },
    ],
    peakOpenInterest: 6000,
  },
  NDX: {
    underlying: "NDX",
    spot: 21000,
    dividendYield: 0.007,
    futuresContract: "NQZ6",
    futuresPrice: 21150,
    fineStep: 25,
    fineBandPct: 0.03,
    coarseStep: 100,
    coarseBandPct: 0.2,
    roundStrikeWeights: [
      { multipleOf: 500, weight: 2 },
      { multipleOf: 1000, weight: 1.75 },
    ],
    peakOpenInterest: 1500,
  },
};

export const RISK_FREE_RATE = 0.04;
export const DEFAULT_MULTIPLIER = 100;

export interface GenerateParams {
  underlying: Underlying;
  /** YYYY-MM-DD */
  tradingDate: string;
  seed: number;
  scenario: SyntheticScenario;
}

/** mulberry32: tiny deterministic PRNG returning floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Calendar helpers (UTC dates, no time zone involved)
// ---------------------------------------------------------------------------

function parseYmd(ymd: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) throw new Error(`Bad date: ${ymd}`);
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
}

function formatYmd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addDays(d: Date, n: number): Date {
  return new Date(d.getTime() + n * 86_400_000);
}

function thirdFriday(year: number, month0: number): Date {
  const firstDow = new Date(Date.UTC(year, month0, 1)).getUTCDay();
  const firstFriday = 1 + ((5 - firstDow + 7) % 7);
  return new Date(Date.UTC(year, month0, firstFriday + 14));
}

/**
 * Expirations strictly after the trading date: the next 5 weekdays, the next
 * 6 Fridays, and the third Friday of the next 6 monthly cycles. Deduplicated,
 * ascending. Exchange holidays are NOT modelled (synthetic data).
 */
export function syntheticExpirations(tradingDate: string): string[] {
  const start = parseYmd(tradingDate);
  const out = new Set<string>();

  let d = start;
  let weekdays = 0;
  while (weekdays < 5) {
    d = addDays(d, 1);
    const dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6) {
      out.add(formatYmd(d));
      weekdays++;
    }
  }

  d = start;
  let fridays = 0;
  while (fridays < 6) {
    d = addDays(d, 1);
    if (d.getUTCDay() === 5) {
      out.add(formatYmd(d));
      fridays++;
    }
  }

  let year = start.getUTCFullYear();
  let month0 = start.getUTCMonth();
  let monthlies = 0;
  while (monthlies < 6) {
    const tf = thirdFriday(year, month0);
    if (tf.getTime() > start.getTime()) {
      out.add(formatYmd(tf));
      monthlies++;
    }
    month0++;
    if (month0 === 12) {
      month0 = 0;
      year++;
    }
  }

  return [...out].sort();
}

/** True when the expiration is a monthly (third Friday) cycle. */
function isMonthly(expiration: string): boolean {
  const d = parseYmd(expiration);
  return formatYmd(thirdFriday(d.getUTCFullYear(), d.getUTCMonth())) === expiration;
}

/** Fine step within fineBandPct of spot, coarse step out to coarseBandPct. Ascending. */
export function syntheticStrikes(p: UnderlyingProfile): number[] {
  const set = new Set<number>();
  const addRange = (lo: number, hi: number, step: number) => {
    for (let k = Math.ceil(lo / step) * step; k <= hi; k += step) set.add(k);
  };
  addRange(p.spot * (1 - p.coarseBandPct), p.spot * (1 + p.coarseBandPct), p.coarseStep);
  addRange(p.spot * (1 - p.fineBandPct), p.spot * (1 + p.fineBandPct), p.fineStep);
  return [...set].sort((a, b) => a - b);
}

/** Simple smile with put skew plus a small term-structure bump, clamped to [0.08, 0.80]. */
export function syntheticIv(spot: number, strike: number, t: number): number {
  const lnSK = Math.log(spot / strike);
  const smile = 0.14 + 0.35 * Math.max(0, lnSK) + 0.05 * Math.max(0, -lnSK);
  const term = 0.02 * Math.min(1, t / 0.5); // up to +2 vol points at 6 months
  return Math.min(0.8, Math.max(0.08, smile + term));
}

function round(x: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round(x * f) / f;
}

function sig(x: number, digits: number): number {
  return Number(x.toPrecision(digits));
}

export function syntheticSource(seed: number): string {
  return `SYNTHETIC test data, generator v${GENERATOR_VERSION}, seed=${seed}. Not market data.`;
}

/** "<tradingDate>T16:00:00-05:00" (EST; the trial dates are all in winter). */
export function snapshotTimeFor(tradingDate: string): string {
  return `${tradingDate}T16:00:00-05:00`;
}

/** Shift an ISO time with a fixed "-05:00" offset by a number of minutes, keeping the offset. */
function shiftMinutesEst(iso: string, minutes: number): string {
  const ms = Date.parse(iso) + minutes * 60_000;
  const local = new Date(ms - 5 * 3_600_000).toISOString().slice(0, 19);
  return `${local}-05:00`;
}

/** Build one synthetic snapshot. Pure and deterministic for a given params object. */
export function generateSnapshot(params: GenerateParams): SnapshotFile {
  const { underlying, tradingDate, seed, scenario } = params;
  const p = PROFILES[underlying];
  const rand = mulberry32(seed);
  const snapshotTime = snapshotTimeFor(tradingDate);
  const S = p.spot;
  const expirations = syntheticExpirations(tradingDate);
  const strikes = syntheticStrikes(p);

  const options: RawOptionRow[] = [];
  for (const expiration of expirations) {
    const T = timeToExpiryYears(snapshotTime, expiration);
    const monthlyWeight = isMonthly(expiration) ? 1.5 : 1;
    // Near-term weeklies carry less OI than longer-dated cycles.
    const termWeight = 0.6 + 0.4 * Math.min(1, T / 0.25);
    for (const strike of strikes) {
      const iv = round(syntheticIv(S, strike, T), 4);
      const gamma = sig(bsGamma(S, strike, T, iv, RISK_FREE_RATE, p.dividendYield), 8);
      const m = Math.log(strike / S);
      const bell = Math.exp(-0.5 * (m / 0.05) ** 2);
      let roundWeight = 1;
      for (const rw of p.roundStrikeWeights) if (strike % rw.multipleOf === 0) roundWeight *= rw.weight;

      for (const optionType of ["call", "put"] as const) {
        // Puts heavier below spot, calls heavier above.
        const sideWeight =
          (optionType === "put" && strike < S) || (optionType === "call" && strike > S) ? 1.6 : 0.5;
        const noise = 0.5 + rand();
        const zeroOut = rand() < 0.04;
        const raw = (p.peakOpenInterest * bell + p.peakOpenInterest * 0.02) * roundWeight * sideWeight * monthlyWeight * termWeight * noise;
        const openInterest = zeroOut ? 0 : Math.floor(raw);
        options.push({ expiration, optionType, strike, openInterest, gamma, impliedVolatility: iv });
      }
    }
  }

  let futures: FuturesReference | null = {
    symbol: INSTRUMENT_MAP[underlying],
    contract: p.futuresContract,
    price: p.futuresPrice,
    timestamp: snapshotTime,
  };

  if (scenario === "missing_futures") futures = null;

  if (scenario === "bad_rows_stale_futures") {
    if (futures) futures = { ...futures, timestamp: shiftMinutesEst(snapshotTime, -60) };
    injectBadRows(options, expirations);
  }

  return {
    schemaVersion: 1,
    synthetic: true,
    source: syntheticSource(seed),
    underlying,
    tradingDate,
    snapshotTime,
    underlyingPrice: S,
    riskFreeRate: RISK_FREE_RATE,
    dividendYield: p.dividendYield,
    defaultMultiplier: DEFAULT_MULTIPLIER,
    futures,
    options,
  };
}

/**
 * Insert exactly 6 invalid rows at fixed, spread-out positions:
 * gamma null, negative OI, US-format expiration, optionType "X", strike 0,
 * and a duplicate of an existing row. Each one should be rejected by validation.
 */
function injectBadRows(options: RawOptionRow[], expirations: string[]): void {
  const exp = expirations[expirations.length > 2 ? 2 : 0] ?? "2026-12-18";
  const template = options[Math.floor(options.length / 2)];
  if (!template) return;
  const bad: RawOptionRow[] = [
    { ...template, gamma: null },
    { ...template, strike: Number(template.strike) + 1, openInterest: -10 },
    { ...template, expiration: "12/18/2026" },
    { ...template, optionType: "X" },
    { ...template, expiration: exp, strike: 0 },
    { ...template }, // duplicate (same expiration, type, strike) of the template row
  ];
  // Spread them through the file; insert from the back so earlier positions stay valid.
  const step = Math.floor(options.length / (bad.length + 1));
  for (let i = bad.length - 1; i >= 0; i--) {
    options.splice(step * (i + 1), 0, bad[i] as RawOptionRow);
  }
}

// ---------------------------------------------------------------------------
// The four committed demo fixtures and their on-disk format
// ---------------------------------------------------------------------------

export interface FixtureSpec extends GenerateParams {
  /** Shown in the date picker via index.json. */
  note: string;
}

export const FIXTURE_SPECS: readonly FixtureSpec[] = [
  { underlying: "SPX", tradingDate: "2026-12-02", seed: 1202, scenario: "normal", note: "normal day" },
  {
    underlying: "SPX",
    tradingDate: "2026-12-01",
    seed: 1201,
    scenario: "bad_rows_stale_futures",
    note: "bad rows + stale futures",
  },
  { underlying: "NDX", tradingDate: "2026-12-02", seed: 2202, scenario: "normal", note: "normal day" },
  { underlying: "NDX", tradingDate: "2026-12-01", seed: 2201, scenario: "missing_futures", note: "missing futures basis" },
];

export function fixtureFileName(file: Pick<SnapshotFile, "underlying" | "tradingDate">): string {
  return `${file.underlying}_${file.tradingDate}.json`;
}

/** Header fields pretty printed, one option row per line: readable diffs and small files. */
export function serializeSnapshot(file: SnapshotFile): string {
  const { options, ...header } = file;
  const headerJson = JSON.stringify(header, null, 2);
  const rows = options.map((r) => `    ${JSON.stringify(r)}`).join(",\n");
  return `${headerJson.slice(0, -2)},\n  "options": [\n${rows}\n  ]\n}\n`;
}
