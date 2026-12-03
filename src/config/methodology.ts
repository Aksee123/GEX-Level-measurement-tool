/**
 * Methodology configuration. SHARED CONTRACT, frozen for the trial.
 *
 * Every number or rule that a client might define differently lives here, so
 * it can be changed without touching calculation code. These are PROTOTYPE
 * DEFAULTS, not client-approved specifications. See docs/open-questions.md.
 */
import type { CallWallMethod } from "../types";

export interface SignConvention {
  call: 1 | -1;
  put: 1 | -1;
  /** Shown in the UI and stored in metadata. */
  label: string;
}

export interface GammaFlipConfig {
  /** Grid lower bound as a fraction below spot, e.g. 0.15 = spot * 0.85. */
  rangeBelowPct: number;
  /** Grid upper bound as a fraction above spot. */
  rangeAbovePct: number;
  /** Grid step as a fraction of spot, e.g. 0.0025 = 0.25%. */
  stepPct: number;
  /** Which crossing to report when there are several. */
  selection: "nearest_to_spot";
  /**
   * Options closer to expiry than this (in years) are excluded from the
   * reprice, because BS gamma explodes near T = 0. Default is one hour.
   */
  minTimeToExpiryYears: number;
}

export interface FuturesMappingConfig {
  method: "additive_basis";
  /** Basis status becomes "stale" when the two timestamps differ by more than this. */
  maxTimestampSkewMinutes: number;
}

export interface MethodologyConfig {
  /** Human readable formula, stored in metadata. */
  gexFormula: string;
  /** Units label for every GEX number. */
  gexUnits: string;
  /** What the gamma field means. The engine assumes per share, per 1 index point. */
  gammaUnits: "per_share_per_point";
  sign: SignConvention;
  ranking: { method: "abs_net_gex"; topN: number; label: string };
  callWall: { method: CallWallMethod; label: string };
  gammaFlip: GammaFlipConfig;
  futuresMapping: FuturesMappingConfig;
  /** Which expirations are included. Only "all" is implemented in the trial. */
  expirationUniverse: "all";
  /** Expiry clock time used to compute time to expiry (ET, 24h). */
  expiryTimeET: string;
  /** Label for the EOD reference, shown in the UI. */
  eodReferenceLabel: string;
}

export const DEFAULT_METHODOLOGY: MethodologyConfig = {
  gexFormula: "GEX = gamma x open_interest x multiplier x S^2 x 0.01",
  gexUnits: "USD per 1% move in the underlying",
  gammaUnits: "per_share_per_point",
  sign: {
    call: 1,
    put: -1,
    label:
      "Illustrative convention: calls positive, puts negative. A modelling assumption, not observed dealer inventory.",
  },
  ranking: {
    method: "abs_net_gex",
    topN: 10,
    label: "Top 10 strikes by absolute net GEX (all expirations)",
  },
  callWall: {
    method: "call_gex",
    label: "Strike with the largest call-side GEX",
  },
  gammaFlip: {
    rangeBelowPct: 0.15,
    rangeAbovePct: 0.15,
    stepPct: 0.0025,
    selection: "nearest_to_spot",
    minTimeToExpiryYears: 1 / (365 * 24),
  },
  futuresMapping: {
    method: "additive_basis",
    maxTimestampSkewMinutes: 30,
  },
  expirationUniverse: "all",
  expiryTimeET: "16:00",
  eodReferenceLabel: "Previous regular-session close, 16:00 ET (assumed)",
};

/** Merge partial overrides onto the defaults (shallow per section). */
export function withOverrides(overrides: Partial<MethodologyConfig> = {}): MethodologyConfig {
  return {
    ...DEFAULT_METHODOLOGY,
    ...overrides,
    sign: { ...DEFAULT_METHODOLOGY.sign, ...overrides.sign },
    ranking: { ...DEFAULT_METHODOLOGY.ranking, ...overrides.ranking },
    callWall: { ...DEFAULT_METHODOLOGY.callWall, ...overrides.callWall },
    gammaFlip: { ...DEFAULT_METHODOLOGY.gammaFlip, ...overrides.gammaFlip },
    futuresMapping: { ...DEFAULT_METHODOLOGY.futuresMapping, ...overrides.futuresMapping },
  };
}
