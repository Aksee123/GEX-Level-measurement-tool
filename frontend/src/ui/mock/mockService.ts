// OWNER: S4 (UI).
//
// MOCK service for UI development only. Every number below is made up so the
// UI has something to draw. None of it is market data and none of it comes
// from the GEX engine. S5 replaces this with the real service in wave 2.
//
// The ladder shape is a hand-tuned toy curve (two bell shapes plus bumps at
// round strikes) so that the top 10 are not adjacent and ranks are not in
// strike order. The flip is the linear crossing of the mock ladder nearest to
// spot; the real engine reprices with Black-Scholes instead.

import { INSTRUMENT_MAP } from "../../types";
import type {
  BasisResult,
  CalculationMetadata,
  GammaFlipResult,
  GexLevel,
  RankedLevel,
  SnapshotIndexEntry,
  SnapshotResult,
  SnapshotResultOk,
  SnapshotService,
  StrikeExposure,
  Underlying,
  ValidationIssue,
} from "../../types";

export const MOCK_SOURCE = "MOCK data for UI development only";

interface LadderShape {
  spot: number;
  firstStrike: number;
  step: number;
  count: number;
  /** Strikes divisible by this get a bump. */
  roundEvery: number;
  /** Peak call GEX in dollars. */
  callScale: number;
  /** Peak put GEX in dollars. */
  putScale: number;
}

function buildLadder(s: LadderShape): StrikeExposure[] {
  const rows: StrikeExposure[] = [];
  for (let i = 0; i < s.count; i++) {
    const strike = s.firstStrike + i * s.step;
    const x = (strike - s.spot) / s.spot;
    const round = strike % s.roundEvery === 0;
    const callGex = s.callScale * Math.exp(-(((x - 0.01) / 0.025) ** 2)) * (round ? 2.2 : 1) + s.callScale * 0.01;
    const putGex = s.putScale * Math.exp(-(((x + 0.015) / 0.03) ** 2)) * (round ? 1.8 : 1) + s.putScale * 0.01;
    rows.push({
      strike,
      callGex,
      putGex,
      netGex: callGex - putGex,
      totalAbsoluteGex: callGex + putGex,
      // Toy open interest, only so the column is not empty.
      callOpenInterest: Math.round(callGex / 25_000),
      putOpenInterest: Math.round(putGex / 25_000),
    });
  }
  return rows;
}

function rankTop(ladder: StrikeExposure[], n: number): RankedLevel[] {
  return [...ladder]
    .sort((a, b) => Math.abs(b.netGex) - Math.abs(a.netGex))
    .slice(0, n)
    .map((row, i) => ({ strike: row.strike, netGex: row.netGex, rank: i + 1 }));
}

function mockFlipFound(ladder: StrikeExposure[], spot: number, step: number): GammaFlipResult {
  const crossings: number[] = [];
  for (let i = 1; i < ladder.length; i++) {
    const a = ladder[i - 1]!;
    const b = ladder[i]!;
    if (a.netGex === 0) crossings.push(a.strike);
    else if (a.netGex * b.netGex < 0) {
      crossings.push(a.strike + ((b.strike - a.strike) * -a.netGex) / (b.netGex - a.netGex));
    }
  }
  const selected = crossings.reduce<number | null>(
    (best, c) => (best === null || Math.abs(c - spot) < Math.abs(best - spot) ? c : best),
    null,
  );
  return {
    status: selected === null ? "none_in_range" : "found",
    crossings,
    selected,
    selectionRule: "nearest_to_spot",
    method: "bs_reprice_grid",
    grid: { min: spot * 0.85, max: spot * 1.15, step },
    profile: [],
    excludedRecords: 0,
  };
}

function mockFlipNone(spot: number, step: number): GammaFlipResult {
  return {
    status: "none_in_range",
    crossings: [],
    selected: null,
    selectionRule: "nearest_to_spot",
    method: "bs_reprice_grid",
    grid: { min: spot * 0.85, max: spot * 1.15, step },
    profile: [],
    excludedRecords: 0,
  };
}

interface Variant {
  underlying: Underlying;
  tradingDate: string;
  note: string;
  shape: LadderShape;
  basis: BasisResult;
  flip: "found" | "none";
  issues: ValidationIssue[];
  accepted: number;
}

function buildResult(v: Variant): SnapshotResultOk {
  const instrument = INSTRUMENT_MAP[v.underlying];
  const ladder = buildLadder(v.shape);
  const topLevels = rankTop(ladder, 10);
  const gammaFlip = v.flip === "found" ? mockFlipFound(ladder, v.shape.spot, v.shape.step) : mockFlipNone(v.shape.spot, v.shape.step);
  const wallRow = ladder.reduce((best, row) => (row.callGex > best.callGex ? row : best));
  const callWall = { strike: wallRow.strike, value: wallRow.callGex, method: "call_gex" as const };
  const map = (p: number): number | null => (v.basis.basis === null ? null : p + v.basis.basis);
  const snapshotTime = `${v.tradingDate}T16:00:00-05:00`;

  const levels: GexLevel[] = [...topLevels]
    .sort((a, b) => a.strike - b.strike)
    .map((t) => ({
      id: `top_gex:${t.strike}`,
      kind: "top_gex" as const,
      label: `#${t.rank} ${t.strike}`,
      sourceUnderlying: v.underlying,
      mappedInstrument: instrument,
      sourcePrice: t.strike,
      mappedPrice: map(t.strike),
      exposure: t.netGex,
      rank: t.rank,
    }));
  if (gammaFlip.selected !== null) {
    levels.push({
      id: "gamma_flip",
      kind: "gamma_flip",
      label: "Gamma flip",
      sourceUnderlying: v.underlying,
      mappedInstrument: instrument,
      sourcePrice: gammaFlip.selected,
      mappedPrice: map(gammaFlip.selected),
      exposure: null,
    });
  }
  levels.push({
    id: "call_wall",
    kind: "call_wall",
    label: "Call wall",
    sourceUnderlying: v.underlying,
    mappedInstrument: instrument,
    sourcePrice: callWall.strike,
    mappedPrice: map(callWall.strike),
    exposure: callWall.value,
  });

  const warnings = [...v.basis.warnings];
  const rejected = v.issues.filter((i) => i.severity === "error").length;

  const metadata: CalculationMetadata = {
    tradingDate: v.tradingDate,
    snapshotTime,
    dataSource: MOCK_SOURCE,
    synthetic: true,
    gexConvention:
      "Illustrative convention: calls positive, puts negative. A modelling assumption, not observed dealer inventory.",
    gexUnits: "USD per 1% move in the underlying",
    callWallMethod: "Strike with the largest call-side GEX",
    rankingMethod: "Top 10 strikes by absolute net GEX (all expirations)",
    gammaFlipMethod: "Black-Scholes reprice on a price grid, crossing nearest to spot (MOCK: linear crossing of mock ladder)",
    expirationUniverse: "all",
    ...(v.basis.futuresContract !== null ? { futuresContract: v.basis.futuresContract } : {}),
    ...(v.basis.basis !== null ? { futuresBasis: v.basis.basis } : {}),
    ...(v.basis.futuresTimestamp !== null ? { mappingTimestamp: v.basis.futuresTimestamp } : {}),
    computedAt: "2026-12-03T08:00:00-05:00",
    warnings,
  };

  return {
    status: "ok",
    underlying: v.underlying,
    instrument,
    underlyingPrice: v.shape.spot,
    metadata,
    validation: { accepted: v.accepted, rejected, issues: v.issues },
    ladder,
    byExpiration: [],
    levels,
    topLevels,
    gammaFlip,
    callWall,
    basis: v.basis,
  };
}

const SPX_SHAPE: LadderShape = {
  spot: 6000,
  firstStrike: 5275,
  step: 25,
  count: 60,
  roundEvery: 100,
  callScale: 1.4e9,
  putScale: 1.6e9,
};

const NDX_SHAPE: LadderShape = {
  spot: 21000,
  firstStrike: 18100,
  step: 100,
  count: 60,
  roundEvery: 500,
  callScale: 6.0e8,
  putScale: 7.0e8,
};

const VARIANTS: Variant[] = [
  {
    underlying: "SPX",
    tradingDate: "2026-12-02",
    note: "MOCK normal",
    shape: SPX_SHAPE,
    flip: "found",
    basis: {
      status: "ok",
      basis: 18.25,
      futuresContract: "ESZ6",
      futuresPrice: 6018.25,
      futuresTimestamp: "2026-12-02T16:00:00-05:00",
      indexTimestamp: "2026-12-02T16:00:00-05:00",
      timestampSkewMinutes: 0,
      warnings: [],
    },
    issues: [],
    accepted: 2400,
  },
  {
    underlying: "SPX",
    tradingDate: "2026-12-01",
    note: "MOCK stale basis, rejected rows",
    shape: { ...SPX_SHAPE, spot: 5975 },
    flip: "found",
    basis: {
      status: "stale",
      basis: 17.5,
      futuresContract: "ESZ6",
      futuresPrice: 5992.5,
      futuresTimestamp: "2026-12-01T14:25:00-05:00",
      indexTimestamp: "2026-12-01T16:00:00-05:00",
      timestampSkewMinutes: 95,
      warnings: ["Futures price is 95 minutes older than the index snapshot (limit 30)."],
    },
    issues: [
      { index: 12, field: "openInterest", message: "openInterest is negative", severity: "error" },
      { index: 87, field: "gamma", message: "gamma is not a finite number", severity: "error" },
      { index: 301, field: "expiration", message: "expiration is before the trading date", severity: "error" },
      { index: 455, field: "impliedVolatility", message: "impliedVolatility missing, row skipped in flip reprice", severity: "warning" },
    ],
    accepted: 2397,
  },
  {
    underlying: "SPX",
    tradingDate: "2026-11-30",
    note: "MOCK no flip in range",
    shape: { ...SPX_SHAPE, spot: 5950, putScale: 0.3e9 },
    flip: "none",
    basis: {
      status: "ok",
      basis: 19,
      futuresContract: "ESZ6",
      futuresPrice: 5969,
      futuresTimestamp: "2026-11-30T16:00:00-05:00",
      indexTimestamp: "2026-11-30T16:00:00-05:00",
      timestampSkewMinutes: 0,
      warnings: [],
    },
    issues: [],
    accepted: 2380,
  },
  {
    underlying: "NDX",
    tradingDate: "2026-12-02",
    note: "MOCK missing futures",
    shape: NDX_SHAPE,
    flip: "found",
    basis: {
      status: "missing",
      basis: null,
      futuresContract: null,
      futuresPrice: null,
      futuresTimestamp: null,
      indexTimestamp: "2026-12-02T16:00:00-05:00",
      timestampSkewMinutes: null,
      warnings: ["No futures observation in the snapshot. Levels are shown on the NDX index scale."],
    },
    issues: [],
    accepted: 1800,
  },
];

const ERROR_ENTRY: SnapshotIndexEntry = {
  underlying: "NDX",
  tradingDate: "2026-12-01",
  path: "/mock/NDX_2026-12-01.json",
  synthetic: true,
  note: "MOCK load failure",
};

export interface MockServiceOptions {
  /** Artificial delay so the loading state is visible. Default 300 ms. */
  delayMs?: number;
}

function wait(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

export function createMockService(options: MockServiceOptions = {}): SnapshotService {
  const delayMs = options.delayMs ?? 300;
  const results = new Map<string, SnapshotResultOk>();
  for (const v of VARIANTS) results.set(`${v.underlying}|${v.tradingDate}`, buildResult(v));

  const entries: SnapshotIndexEntry[] = [
    ...VARIANTS.map((v) => ({
      underlying: v.underlying,
      tradingDate: v.tradingDate,
      path: `/mock/${v.underlying}_${v.tradingDate}.json`,
      synthetic: true,
      note: v.note,
    })),
    ERROR_ENTRY,
  ];

  return {
    async listSnapshots() {
      await wait(delayMs);
      return entries.map((e) => ({ ...e }));
    },
    async getSnapshotResult(underlying: Underlying, tradingDate: string): Promise<SnapshotResult> {
      await wait(delayMs);
      if (underlying === ERROR_ENTRY.underlying && tradingDate === ERROR_ENTRY.tradingDate) {
        return {
          status: "error",
          underlying,
          tradingDate,
          error: { code: "LOAD_FAILED", message: "MOCK: could not load /mock/NDX_2026-12-01.json (simulated network failure)." },
        };
      }
      const hit = results.get(`${underlying}|${tradingDate}`);
      if (!hit) {
        return {
          status: "error",
          underlying,
          tradingDate,
          error: { code: "NOT_FOUND", message: `MOCK: no snapshot for ${underlying} on ${tradingDate}.` },
        };
      }
      return structuredClone(hit);
    },
  };
}
