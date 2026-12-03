// OWNER: B5 (UI shell). Right-hand gamma ladder, one row per strike.
import { useState } from "react";
import type { SnapshotResultOk, StrikeExposure } from "../../types";
import { formatGex, formatPrice, signClass } from "../format";
import type { SeriesVisibility } from "./LevelToggles";

interface Props {
  result: SnapshotResultOk;
  series: SeriesVisibility;
  activeStrike: number | null;
  onHoverStart: (strike: number) => void;
  /** Pointer left one row: clears hover only if that row is still the hovered one. */
  onHoverEnd: (strike: number) => void;
  /** Pointer left the whole panel. */
  onHoverClear: () => void;
  onSelect: (strike: number) => void;
}

/** Rows shown by default: strikes within this fraction of spot. */
export const LADDER_WINDOW = 0.05;

function nearestStrike(rows: StrikeExposure[], price: number | null): number | null {
  if (price === null || rows.length === 0) return null;
  let best = rows[0]!.strike;
  for (const r of rows) if (Math.abs(r.strike - price) < Math.abs(best - price)) best = r.strike;
  return best;
}

function pct(value: number, scale: number): string {
  return `${scale > 0 ? (Math.abs(value) / scale) * 50 : 0}%`;
}

export function GammaLadder({ result, series, activeStrike, onHoverStart, onHoverEnd, onHoverClear, onSelect }: Props) {
  const [showAll, setShowAll] = useState(false);
  const spot = result.underlyingPrice;
  // Highest strike on top, matching the price axis of the chart.
  const all = [...result.ladder].sort((a, b) => b.strike - a.strike);
  const rows = showAll ? all : all.filter((r) => Math.abs(r.strike - spot) <= spot * LADDER_WINDOW);

  // One scale for every row (computed over the rows shown) so bars are comparable.
  let scale = 0;
  for (const r of rows) {
    scale = Math.max(scale, Math.abs(r.netGex));
    if (series.call) scale = Math.max(scale, r.callGex);
    if (series.put) scale = Math.max(scale, r.putGex);
  }

  const ranks = new Map(result.topLevels.map((t) => [t.strike, t.rank]));
  const wall = result.callWall?.strike ?? null;
  const flipStrike = nearestStrike(all, result.gammaFlip.selected);
  const spotStrike = nearestStrike(all, spot);
  const basis = result.basis.basis;

  return (
    <section className="panel ladder" aria-label="Gamma ladder" onPointerLeave={onHoverClear}>
      <div className="panel-head">
        <h2>Gamma ladder</h2>
        <label className="toggle-row small">
          <input type="checkbox" checked={showAll} onChange={() => setShowAll(!showAll)} data-testid="show-all-strikes" />
          Show all strikes
        </label>
      </div>
      <p className="muted small">
        USD per 1% move. Net = calls minus puts (assumed sign, not observed dealer positioning).
        {showAll ? ` All ${all.length} strikes.` : ` Strikes within ${LADDER_WINDOW * 100}% of spot.`}
      </p>
      {rows.length === 0 ? (
        <p className="empty-state" data-testid="ladder-empty">
          No strikes to show for this snapshot.
        </p>
      ) : (
        <div className="ladder-scroll">
          <table>
            <thead>
              <tr>
                <th>Strike</th>
                <th>{result.instrument}</th>
                <th>Rank</th>
                <th className="bar-col">Net GEX</th>
                <th>Net</th>
                <th>Call</th>
                <th>Put</th>
                <th>Mark</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const cls = signClass(r.netGex);
                const marks = [
                  r.strike === wall ? "WALL" : null,
                  r.strike === flipStrike ? "FLIP" : null,
                  r.strike === spotStrike ? "SPOT" : null,
                ].filter((m): m is string => m !== null);
                return (
                  <tr
                    key={r.strike}
                    data-testid={`ladder-row-${r.strike}`}
                    className={r.strike === activeStrike ? "active" : undefined}
                    onPointerEnter={() => onHoverStart(r.strike)}
                    onPointerLeave={() => onHoverEnd(r.strike)}
                    onClick={() => onSelect(r.strike)}
                  >
                    <td className="num" data-col="strike">
                      {formatPrice(r.strike)}
                    </td>
                    <td className="num muted">{basis === null ? "n/a" : formatPrice(r.strike + basis)}</td>
                    <td className="num" data-col="rank">
                      {ranks.get(r.strike) ?? ""}
                    </td>
                    <td className="bar-col">
                      <div className="bar-track">
                        <div
                          className={`bar bar-net bar-${cls}`}
                          data-testid={`net-bar-${r.strike}`}
                          style={cls === "neg" ? { right: "50%", width: pct(r.netGex, scale) } : { left: "50%", width: pct(r.netGex, scale) }}
                        />
                        {series.call ? (
                          <div className="bar bar-call" style={{ left: "50%", width: pct(r.callGex, scale) }} />
                        ) : null}
                        {series.put ? (
                          <div className="bar bar-put" style={{ right: "50%", width: pct(r.putGex, scale) }} />
                        ) : null}
                      </div>
                    </td>
                    <td className={`num ${cls}`} data-testid={`net-text-${r.strike}`}>
                      {formatGex(r.netGex)}
                    </td>
                    <td className="num muted">{formatGex(r.callGex, { signed: false })}</td>
                    <td className="num muted">{formatGex(r.putGex, { signed: false })}</td>
                    <td className="marks">
                      {marks.map((m) => (
                        <span key={m} className={`mark mark-${m.toLowerCase()}`}>
                          {m}
                        </span>
                      ))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
