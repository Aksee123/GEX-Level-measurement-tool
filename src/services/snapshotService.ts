// OWNER: S5 (integration). Load -> validate -> pure engine -> SnapshotResult.
import { INSTRUMENT_MAP, SUPPORTED_UNDERLYINGS } from "../types";
import type {
  CalculationMetadata,
  GexLevel,
  SnapshotResult,
  SnapshotResultError,
  SnapshotResultOk,
  SnapshotService,
  Underlying,
  ValidatedSnapshot,
} from "../types";
import type { MethodologyConfig } from "../config/methodology";
import { DEFAULT_METHODOLOGY } from "../config/methodology";
import type { FetchFn } from "../data/adapters/fixtureSource";
import { SnapshotLoadError, listSnapshots, loadSnapshotFile } from "../data/adapters/fixtureSource";
import { validateSnapshot } from "../data/validation/validateSnapshot";
import { aggregateByExpiration, aggregateByStrike } from "../gex/aggregation";
import { rankTopLevels } from "../gex/ranking";
import { findCallWall } from "../gex/callWall";
import { computeGammaFlip } from "../gex/gammaFlip";
import { computeBasis, mapToFutures } from "../mapping/futuresBasis";

export const SYNTHETIC_WARNING =
  "SYNTHETIC DATA: this snapshot was generated for testing. It is not market data.";

function gammaFlipMethodText(cfg: MethodologyConfig, selectionRule: string): string {
  const g = cfg.gammaFlip;
  const pct = (x: number) => `${+(x * 100).toFixed(4)}%`;
  return (
    `Black-Scholes reprice on a price grid (spot -${pct(g.rangeBelowPct)} to +${pct(g.rangeAbovePct)}, ` +
    `step ${pct(g.stepPct)} of spot), linear interpolation of sign changes; selection ${selectionRule}`
  );
}

/** Pure pipeline: validated snapshot to the full UI result. computedAt is passed in (ISO), never read from the clock here. */
export function buildSnapshotResult(
  snapshot: ValidatedSnapshot,
  cfg: MethodologyConfig = DEFAULT_METHODOLOGY,
  computedAt: string,
): SnapshotResultOk {
  const { meta, records, futures } = snapshot;
  const underlying = meta.underlying;
  const instrument = INSTRUMENT_MAP[underlying];

  const ladder = aggregateByStrike(records, cfg);
  const byExpiration = aggregateByExpiration(records, cfg);
  const topLevels = rankTopLevels(ladder, cfg);
  const callWall = findCallWall(ladder, cfg);
  const gammaFlip = computeGammaFlip(records, meta, cfg);
  const basis = computeBasis(meta, futures, cfg);

  const level = (l: Omit<GexLevel, "sourceUnderlying" | "mappedInstrument" | "mappedPrice">): GexLevel => ({
    ...l,
    sourceUnderlying: underlying,
    mappedInstrument: instrument,
    mappedPrice: mapToFutures(l.sourcePrice, basis),
  });

  const levels: GexLevel[] = topLevels.map((t) =>
    level({
      id: `top_gex:${t.strike}`,
      kind: "top_gex",
      label: `#${t.rank} ${t.strike}`,
      sourcePrice: t.strike,
      exposure: t.netGex,
      rank: t.rank,
    }),
  );
  if (gammaFlip.selected !== null) {
    levels.push(level({ id: "gamma_flip", kind: "gamma_flip", label: "Gamma flip", sourcePrice: gammaFlip.selected, exposure: null }));
  }
  if (callWall !== null) {
    levels.push(level({ id: "call_wall", kind: "call_wall", label: "Call wall", sourcePrice: callWall.strike, exposure: callWall.value }));
  }
  // Stable sort: on equal prices the input order (top levels, flip, wall) is kept.
  levels.sort((a, b) => a.sourcePrice - b.sourcePrice);

  const warnings: string[] = [];
  if (meta.synthetic) warnings.push(SYNTHETIC_WARNING);
  if (snapshot.rejectedCount > 0) {
    warnings.push(
      `${snapshot.rejectedCount} of ${snapshot.acceptedCount + snapshot.rejectedCount} option rows were rejected by validation and are not used.`,
    );
  }
  warnings.push(...basis.warnings);
  if (gammaFlip.excludedRecords > 0) {
    warnings.push(
      `${gammaFlip.excludedRecords} records were excluded from the gamma flip reprice (no usable implied volatility or too close to expiry).`,
    );
  }
  if (gammaFlip.status === "none_in_range") {
    warnings.push(
      `No gamma flip in the grid range ${gammaFlip.grid.min.toFixed(2)} to ${gammaFlip.grid.max.toFixed(2)}. No flip level is shown.`,
    );
  } else if (gammaFlip.status === "unavailable") {
    warnings.push(`Gamma flip unavailable: ${gammaFlip.reason ?? "no reason given"}`);
  }
  if (gammaFlip.crossings.length > 1) {
    warnings.push(
      `${gammaFlip.crossings.length} zero crossings found in the gamma profile (${gammaFlip.crossings
        .map((c) => c.toFixed(2))
        .join(", ")}); the one shown is chosen by the rule: ${gammaFlip.selectionRule}.`,
    );
  }

  const metadata: CalculationMetadata = {
    tradingDate: meta.tradingDate,
    snapshotTime: meta.snapshotTime,
    dataSource: meta.source,
    synthetic: meta.synthetic,
    gexConvention: `${cfg.gexFormula}. ${cfg.sign.label}`,
    gexUnits: cfg.gexUnits,
    callWallMethod: cfg.callWall.label,
    rankingMethod: cfg.ranking.label,
    gammaFlipMethod: gammaFlipMethodText(cfg, gammaFlip.selectionRule),
    expirationUniverse: cfg.expirationUniverse,
    ...(basis.futuresContract !== null ? { futuresContract: basis.futuresContract } : {}),
    ...(basis.basis !== null ? { futuresBasis: basis.basis } : {}),
    ...(basis.futuresTimestamp !== null ? { mappingTimestamp: basis.futuresTimestamp } : {}),
    computedAt,
    warnings,
  };

  return {
    status: "ok",
    underlying,
    instrument,
    underlyingPrice: meta.underlyingPrice,
    metadata,
    validation: { accepted: snapshot.acceptedCount, rejected: snapshot.rejectedCount, issues: snapshot.issues },
    ladder,
    byExpiration,
    levels,
    topLevels,
    gammaFlip,
    callWall,
    basis,
  };
}

function errorResult(
  underlying: Underlying,
  tradingDate: string,
  code: SnapshotResultError["error"]["code"],
  message: string,
): SnapshotResultError {
  return { status: "error", underlying, tradingDate, error: { code, message } };
}

/** Real service: load, validate, build. Maps every failure to a SnapshotResultError. */
export function createSnapshotService(cfg: MethodologyConfig = DEFAULT_METHODOLOGY, fetchFn?: FetchFn): SnapshotService {
  // Resolve fetch lazily so the module can load where fetch is absent, and bind it
  // so the browser does not throw "Illegal invocation".
  const doFetch: FetchFn = fetchFn ?? ((input) => fetch(input));

  return {
    listSnapshots() {
      return listSnapshots(doFetch);
    },

    async getSnapshotResult(underlying: Underlying, tradingDate: string): Promise<SnapshotResult> {
      try {
        if (!(SUPPORTED_UNDERLYINGS as readonly string[]).includes(underlying)) {
          return errorResult(
            underlying,
            tradingDate,
            "UNSUPPORTED_SYMBOL",
            `Unsupported underlying ${String(underlying)}. Supported: ${SUPPORTED_UNDERLYINGS.join(", ")}.`,
          );
        }

        let raw: unknown;
        try {
          raw = await loadSnapshotFile(underlying, tradingDate, doFetch);
        } catch (e) {
          if (e instanceof SnapshotLoadError) return errorResult(underlying, tradingDate, e.code, e.message);
          throw e;
        }

        const outcome = validateSnapshot(raw);
        if (!outcome.ok) return errorResult(underlying, tradingDate, outcome.code, outcome.message);

        const snap = outcome.snapshot;
        if (snap.meta.underlying !== underlying || snap.meta.tradingDate !== tradingDate) {
          return errorResult(
            underlying,
            tradingDate,
            "INVALID_SNAPSHOT",
            `Snapshot file holds ${snap.meta.underlying} ${snap.meta.tradingDate}, but ${underlying} ${tradingDate} was requested.`,
          );
        }

        return buildSnapshotResult(snap, cfg, new Date().toISOString());
      } catch (e) {
        return errorResult(underlying, tradingDate, "LOAD_FAILED", e instanceof Error ? e.message : String(e));
      }
    },
  };
}
