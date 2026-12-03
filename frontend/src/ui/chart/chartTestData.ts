// OWNER: B4. Tiny hand-built result for chart tests. Toy numbers, not market data.
//
// Index spot 105, basis +10 (futures reference 115).
//   strike  net GEX   rank   futures price
//   100     -2.0M     2      110
//   106     +4.0M     1      116
//   flip    103.5            113.5
//   wall    120 (call 5.0M)  130

import type { BasisResult, GexLevel, SnapshotResultOk, StrikeExposure } from "../../types";

function row(strike: number, call: number, put: number): StrikeExposure {
  return {
    strike,
    callGex: call,
    putGex: put,
    netGex: call - put,
    totalAbsoluteGex: call + put,
    callOpenInterest: 1,
    putOpenInterest: 1,
  };
}

function level(
  id: string,
  kind: GexLevel["kind"],
  sourcePrice: number,
  basis: number | null,
  exposure: number | null,
  rank?: number,
): GexLevel {
  return {
    id,
    kind,
    label: id,
    sourceUnderlying: "SPX",
    mappedInstrument: "ES",
    sourcePrice,
    mappedPrice: basis === null ? null : sourcePrice + basis,
    exposure,
    ...(rank !== undefined ? { rank } : {}),
  };
}

export function toyResult(basisValue: number | null = 10): SnapshotResultOk {
  const basis: BasisResult = {
    status: basisValue === null ? "missing" : "ok",
    basis: basisValue,
    futuresContract: basisValue === null ? null : "ESZ6",
    futuresPrice: basisValue === null ? null : 105 + basisValue,
    futuresTimestamp: basisValue === null ? null : "2026-12-02T16:00:00-05:00",
    indexTimestamp: "2026-12-02T16:00:00-05:00",
    timestampSkewMinutes: basisValue === null ? null : 0,
    warnings: [],
  };
  return {
    status: "ok",
    underlying: "SPX",
    instrument: "ES",
    underlyingPrice: 105,
    metadata: {
      tradingDate: "2026-12-02",
      snapshotTime: "2026-12-02T16:00:00-05:00",
      dataSource: "TEST toy data, not market data",
      synthetic: true,
      gexConvention: "test",
      gexUnits: "USD per 1% move",
      callWallMethod: "call_gex",
      rankingMethod: "test",
      gammaFlipMethod: "test",
      expirationUniverse: "all",
      computedAt: "2026-12-03T00:00:00Z",
      warnings: [],
    },
    validation: { accepted: 4, rejected: 0, issues: [] },
    ladder: [row(100, 1e6, 3e6), row(106, 5e6, 1e6), row(120, 5e6, 5e6)],
    byExpiration: [],
    levels: [
      level("top_gex:100", "top_gex", 100, basisValue, -2e6, 2),
      level("top_gex:106", "top_gex", 106, basisValue, 4e6, 1),
      level("gamma_flip", "gamma_flip", 103.5, basisValue, null),
      level("call_wall", "call_wall", 120, basisValue, 5e6),
    ],
    topLevels: [
      { strike: 106, netGex: 4e6, rank: 1 },
      { strike: 100, netGex: -2e6, rank: 2 },
    ],
    gammaFlip: {
      status: "found",
      crossings: [103.5],
      selected: 103.5,
      selectionRule: "nearest_to_spot",
      method: "bs_reprice_grid",
      grid: { min: 90, max: 120, step: 1 },
      profile: [],
      excludedRecords: 0,
    },
    callWall: { strike: 120, value: 5e6, method: "call_gex" },
    basis,
  };
}
