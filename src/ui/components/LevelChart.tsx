// OWNER: S4 (UI). Plain SVG price-axis view. No chart library.
import type { GexLevel, SnapshotResultOk } from "../../types";
import { formatPrice, signClass } from "../format";
import { displayPrice, levelExposureText, levelTag, referencePrice, scaleLabel, usesFuturesScale } from "../levels";
import { isVisible, type Visibility } from "../visibility";

interface Props {
  result: SnapshotResultOk;
  visibility: Visibility;
  activeId: string | null;
  onHover: (id: string | null) => void;
  onSelect: (id: string) => void;
}

const W = 600;
const H = 580;
const M = { top: 34, right: 12, bottom: 20, left: 76 };
const LABEL_GAP = 15;

/** A round tick step near span / target (1, 2 or 5 times a power of ten). */
export function niceStep(span: number, target = 8): number {
  const raw = span / target;
  if (!(raw > 0)) return 1;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const f = raw / pow;
  const mult = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10;
  return mult * pow;
}

function lineClass(level: GexLevel): string {
  if (level.kind === "gamma_flip") return "lvl lvl-flip";
  if (level.kind === "call_wall") return "lvl lvl-wall";
  return `lvl lvl-${signClass(level.exposure ?? 0)}`;
}

export function LevelChart({ result, visibility, activeId, onHover, onSelect }: Props) {
  const visible = result.levels.filter((l) => isVisible(visibility, l.id));
  const ref = referencePrice(result);
  const prices = [ref, ...visible.map((l) => displayPrice(l, result))];
  let lo = Math.min(...prices);
  let hi = Math.max(...prices);
  const minSpan = ref * 0.01;
  if (hi - lo < minSpan) {
    const mid = (hi + lo) / 2;
    lo = mid - minSpan / 2;
    hi = mid + minSpan / 2;
  }
  const pad = (hi - lo) * 0.08;
  lo -= pad;
  hi += pad;

  const plotH = H - M.top - M.bottom;
  const y = (p: number) => M.top + ((hi - p) / (hi - lo)) * plotH;
  const step = niceStep(hi - lo);
  const ticks: number[] = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi; t += step) ticks.push(t);

  // Label placement: keep labels at least LABEL_GAP apart, top to bottom.
  const placed = [...visible]
    .map((l) => ({ level: l, price: displayPrice(l, result) }))
    .sort((a, b) => b.price - a.price);
  // The reference close label takes part too, so it never sits on a level label.
  const REF_KEY = "\u0000ref";
  const labelOrder = [
    ...placed.map((p) => ({ key: p.level.id, price: p.price })),
    { key: REF_KEY, price: ref },
  ].sort((a, b) => b.price - a.price);
  let lastY = -Infinity;
  const labelY = new Map<string, number>();
  for (const p of labelOrder) {
    const ly = Math.max(y(p.price) - 3, lastY + LABEL_GAP);
    labelY.set(p.key, ly);
    lastY = ly;
  }

  const futures = usesFuturesScale(result);
  const scaleText = scaleLabel(result);

  return (
    <section className="panel chart" aria-label="Level chart">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        role="img"
        aria-label={`GEX levels on ${scaleText}`}
        data-testid="level-chart"
      >
        <text x={M.left} y={16} className={futures ? "axis-title" : "axis-title warn"} data-testid="scale-label">
          {scaleText}
          {result.basis.status === "stale" ? " (basis stale)" : ""}
        </text>
        <line x1={M.left} x2={M.left} y1={M.top} y2={H - M.bottom} className="axis" />
        {ticks.map((t) => (
          <g key={t}>
            <line x1={M.left - 4} x2={W - M.right} y1={y(t)} y2={y(t)} className="grid" />
            <text x={M.left - 8} y={y(t) + 4} textAnchor="end" className="tick">
              {formatPrice(t)}
            </text>
          </g>
        ))}

        <g data-testid="reference-close">
          <line x1={M.left} x2={W - M.right} y1={y(ref)} y2={y(ref)} className="ref-line" />
          <polygon
            points={`${M.left},${y(ref)} ${M.left + 8},${y(ref) - 5} ${M.left + 8},${y(ref) + 5}`}
            className="ref-marker"
          />
          <text x={M.left + 44} y={labelY.get(REF_KEY) ?? y(ref)} className="ref-text">
            Ref close {formatPrice(ref)}
          </text>
        </g>

        {placed.map(({ level, price }) => {
          const ly = labelY.get(level.id) ?? y(price);
          const active = level.id === activeId;
          const mapped = level.mappedPrice !== null ? `${level.mappedInstrument} ${formatPrice(level.mappedPrice)}  ` : "";
          const exposure = level.kind === "gamma_flip" ? "" : `  ${levelExposureText(level, result)}`;
          return (
            <g
              key={level.id}
              data-testid={`level-line-${level.id}`}
              className={active ? "lvl-group active" : "lvl-group"}
              onMouseEnter={() => onHover(level.id)}
              onMouseLeave={() => onHover(null)}
              onClick={() => onSelect(level.id)}
            >
              <line x1={M.left} x2={W - M.right} y1={y(price)} y2={y(price)} className={lineClass(level)} />
              {/* Wide invisible hit area for hover and click. */}
              <line x1={M.left} x2={W - M.right} y1={y(price)} y2={y(price)} className="hit" />
              <text x={M.left + 6} y={ly} className={`lvl-tag ${lineClass(level)}`}>
                {levelTag(level)}
              </text>
              <text x={W - M.right - 2} y={ly} textAnchor="end" className="lvl-label">
                {mapped}
                {level.sourceUnderlying} {formatPrice(level.sourcePrice)}
                {exposure}
              </text>
            </g>
          );
        })}

        {visible.length === 0 ? (
          <text x={(W + M.left) / 2} y={H / 2 - 20} textAnchor="middle" className="empty">
            No levels visible. Use the toggles on the left.
          </text>
        ) : null}
      </svg>
    </section>
  );
}
