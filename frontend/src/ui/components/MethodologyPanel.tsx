// OWNER: S4 (UI)
import type { SnapshotResultOk } from "../../types";
import { formatPrice } from "../format";

interface Props {
  result: SnapshotResultOk;
  onClose: () => void;
}

export function MethodologyPanel({ result, onClose }: Props) {
  const m = result.metadata;
  const b = result.basis;
  const rows: Array<[string, string]> = [
    ["Trading date", m.tradingDate],
    ["Snapshot time", m.snapshotTime],
    ["Data source", m.dataSource],
    ["Synthetic", m.synthetic ? "yes (not market data)" : "no"],
    ["Formula / sign convention", m.gexConvention],
    ["Units", m.gexUnits],
    ["Ranking", m.rankingMethod],
    ["Call wall", m.callWallMethod],
    ["Gamma flip", m.gammaFlipMethod],
    ["Flip grid", `${formatPrice(result.gammaFlip.grid.min)} to ${formatPrice(result.gammaFlip.grid.max)}, step ${formatPrice(result.gammaFlip.grid.step)} (${result.gammaFlip.selectionRule})`],
    ["Expirations", m.expirationUniverse],
    ["Futures contract", m.futuresContract ?? "none"],
    ["Basis", m.futuresBasis !== undefined ? `${formatPrice(m.futuresBasis)} (${b.status}, additive)` : `none (${b.status})`],
    ["Mapping time", m.mappingTimestamp ?? "none"],
    ["Basis skew", b.timestampSkewMinutes !== null ? `${b.timestampSkewMinutes} min` : "n/a"],
    ["Validation", `${result.validation.accepted} accepted, ${result.validation.rejected} rejected`],
    ["Computed at", m.computedAt],
    ["Warnings", m.warnings.length > 0 ? m.warnings.join(" | ") : "none"],
  ];
  return (
    <section className="panel methodology" aria-label="Methodology" data-testid="methodology">
      <div className="panel-head">
        <h2>Methodology</h2>
        <button type="button" className="btn" onClick={onClose}>
          Close
        </button>
      </div>
      <dl>
        {rows.map(([k, v]) => (
          <div key={k} className="meta-row">
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <p className="muted small">
        Open interest does not show actual dealer positions. The sign convention above is a modelling assumption.
      </p>
    </section>
  );
}
