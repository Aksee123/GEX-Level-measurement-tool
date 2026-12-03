// OWNER: S4 (UI)
import type { SnapshotResultOk } from "../../types";
import type { Focus } from "../focus";
import { formatCount, formatGex, formatPrice } from "../format";
import { levelExposureText } from "../levels";

interface Props {
  result: SnapshotResultOk;
  focus: Focus;
  pinned: boolean;
}

function basisText(result: SnapshotResultOk): string {
  const b = result.basis;
  if (b.basis === null) return `missing (no ${result.instrument} observation)`;
  // QA fix (B7): join the parts, so an ok basis reads "35.00 ESZ6", not "35.00  ESZ6".
  return [formatPrice(b.basis), b.status === "stale" ? "(stale)" : null, b.futuresContract].filter(Boolean).join(" ");
}

export function DetailsPanel({ result, focus, pinned }: Props) {
  let rows: Array<[string, string]> | null = null;
  let title = "";

  if (focus?.kind === "level") {
    const l = result.levels.find((x) => x.id === focus.id);
    if (l) {
      title = l.label;
      rows = [
        ["Strike / source level", `${l.sourceUnderlying} ${formatPrice(l.sourcePrice)}`],
        ["Mapped futures level", l.mappedPrice !== null ? `${l.mappedInstrument} ${formatPrice(l.mappedPrice)}` : "n/a (basis missing)"],
        ["Basis", basisText(result)],
        ["Exposure", levelExposureText(l, result)],
        ["Rank", l.rank !== undefined ? String(l.rank) : "n/a"],
        ["Expirations", "all expirations"],
        ["Snapshot", result.metadata.snapshotTime],
      ];
    }
  } else if (focus?.kind === "strike") {
    const r = result.ladder.find((x) => x.strike === focus.strike);
    if (r) {
      const rank = result.topLevels.find((t) => t.strike === r.strike)?.rank;
      const basis = result.basis.basis;
      title = `Strike ${formatPrice(r.strike)}`;
      rows = [
        ["Strike / source level", `${result.underlying} ${formatPrice(r.strike)}`],
        ["Mapped futures level", basis !== null ? `${result.instrument} ${formatPrice(r.strike + basis)}` : "n/a (basis missing)"],
        ["Basis", basisText(result)],
        ["Net GEX", formatGex(r.netGex)],
        ["Call GEX / OI", `${formatGex(r.callGex, { signed: false })} / ${formatCount(r.callOpenInterest)}`],
        ["Put GEX / OI", `${formatGex(r.putGex, { signed: false })} / ${formatCount(r.putOpenInterest)}`],
        ["Rank", rank !== undefined ? String(rank) : "not in top levels"],
        ["Expirations", "all expirations"],
        ["Snapshot", result.metadata.snapshotTime],
      ];
    }
  }

  return (
    <section className="panel details" aria-label="Details" data-testid="details">
      <div className="panel-head">
        <h2>{rows ? title : "Details"}</h2>
        {rows && pinned ? <span className="muted small">pinned, click again to release</span> : null}
      </div>
      {rows ? (
        <dl className="details-grid">
          {rows.map(([k, v]) => (
            <div key={k} className="meta-row">
              <dt>{k}</dt>
              <dd className="num">{v}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="muted small">Hover or click a level line or ladder row.</p>
      )}
    </section>
  );
}
