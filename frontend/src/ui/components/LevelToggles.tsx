// OWNER: B5 (UI shell). Left column: level visibility and ladder series.
import type { SnapshotResultOk } from "../../types";
import { formatPrice, signClass } from "../format";
import { displayPrice, levelExposureText, levelTag } from "../levels";
import { isVisible, type Visibility } from "../visibility";

export interface SeriesVisibility {
  call: boolean;
  put: boolean;
}

interface Props {
  result: SnapshotResultOk;
  visibility: Visibility;
  onToggle: (id: string) => void;
  onAll: () => void;
  onNone: () => void;
  series: SeriesVisibility;
  onSeries: (s: SeriesVisibility) => void;
  /** Level id under the pointer or pinned, or null. Rows highlight only when they match it. */
  activeId: string | null;
  onHoverStart: (id: string) => void;
  /** Pointer left one row: clears hover only if that row is still the hovered one. */
  onHoverEnd: (id: string) => void;
  /** Pointer left the whole panel. */
  onHoverClear: () => void;
}

export function LevelToggles({ result, visibility, onToggle, onAll, onNone, series, onSeries, activeId, onHoverStart, onHoverEnd, onHoverClear }: Props) {
  // Top levels by rank, then flip, then wall.
  const order = { top_gex: 0, gamma_flip: 1, call_wall: 2 } as const;
  const levels = [...result.levels].sort(
    (a, b) => order[a.kind] - order[b.kind] || (a.rank ?? 0) - (b.rank ?? 0),
  );
  const hasFlip = result.levels.some((l) => l.kind === "gamma_flip");
  const noFlipText =
    result.gammaFlip.status === "unavailable"
      ? `Gamma flip unavailable: ${result.gammaFlip.reason ?? "no reason given"}`
      : "No gamma flip found in range";

  return (
    <section className="panel toggles" aria-label="Level toggles" onPointerLeave={onHoverClear}>
      <h2>Levels</h2>
      <ul className="toggle-list">
        {levels.map((l) => {
          const cls = l.kind === "top_gex" && l.exposure !== null ? signClass(l.exposure) : l.kind;
          return (
            <li
              key={l.id}
              data-testid={`toggle-row-${l.id}`}
              className={l.id === activeId ? "active" : undefined}
              onPointerEnter={() => onHoverStart(l.id)}
              onPointerLeave={() => onHoverEnd(l.id)}
            >
              <label className="toggle-row">
                <input
                  type="checkbox"
                  checked={isVisible(visibility, l.id)}
                  onChange={() => onToggle(l.id)}
                  data-testid={`toggle-${l.id}`}
                />
                <span className={`tag tag-${cls}`}>{levelTag(l)}</span>
                <span className="num">{formatPrice(displayPrice(l, result))}</span>
                <span className={`num exp ${l.kind === "top_gex" ? cls : "muted"}`}>
                  {l.kind === "gamma_flip" ? "" : levelExposureText(l, result)}
                </span>
              </label>
            </li>
          );
        })}
        {!hasFlip ? (
          <li>
            <label className="toggle-row disabled" data-testid="no-flip-row">
              <input type="checkbox" disabled checked={false} readOnly aria-label="Gamma flip" />
              <span className="tag tag-gamma_flip">Flip</span>
              <span className="muted">{noFlipText}</span>
            </label>
          </li>
        ) : null}
      </ul>
      <div className="btn-row">
        <button type="button" className="btn" onClick={onAll}>
          All
        </button>
        <button type="button" className="btn" onClick={onNone}>
          None
        </button>
      </div>
      <h2>Ladder series</h2>
      <label className="toggle-row">
        <input
          type="checkbox"
          checked={series.call}
          onChange={() => onSeries({ ...series, call: !series.call })}
          data-testid="series-call"
        />
        <span>Call GEX</span>
      </label>
      <label className="toggle-row">
        <input
          type="checkbox"
          checked={series.put}
          onChange={() => onSeries({ ...series, put: !series.put })}
          data-testid="series-put"
        />
        <span>Put GEX</span>
      </label>
    </section>
  );
}
