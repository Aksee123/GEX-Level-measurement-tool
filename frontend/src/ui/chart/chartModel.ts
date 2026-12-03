// OWNER: B4. Pure logic behind PriceChart. No lightweight-charts, no DOM.

import type { GexLevel, SnapshotResultOk, StrikeExposure } from "../../types";
import { formatGex } from "../format";
import { displayPrice, referencePrice } from "../levels";
import type { Palette } from "../theme/palette";
import { isVisible, type Visibility } from "../visibility";

export type LineDash = "solid" | "dashed" | "dotted";

/** Everything PriceChart needs to create or update one price line. */
export interface LineSpec {
  id: string;
  price: number;
  color: string;
  lineWidth: 1 | 2;
  dash: LineDash;
  title: string;
  /** Levels can be hovered and selected; the reference line cannot. */
  hoverable: boolean;
}

export const REFERENCE_LINE_ID = "__reference__";

/** Price-axis title of a level, e.g. "#1 +$8.20B", "FLIP", "CALL WALL". */
export function levelTitle(level: GexLevel): string {
  if (level.kind === "gamma_flip") return "FLIP";
  if (level.kind === "call_wall") return "CALL WALL";
  const exposure = level.exposure === null ? "" : ` ${formatGex(level.exposure)}`;
  return `#${level.rank ?? "?"}${exposure}`;
}

function levelSpec(level: GexLevel, result: SnapshotResultOk, palette: Palette, active: boolean): LineSpec {
  const base = { id: level.id, price: displayPrice(level, result), title: levelTitle(level), hoverable: true };
  switch (level.kind) {
    case "gamma_flip":
      return { ...base, color: palette.flip, lineWidth: active ? 2 : 1, dash: "dashed" };
    case "call_wall":
      return { ...base, color: palette.wall, lineWidth: 2, dash: "solid" };
    case "top_gex":
      return {
        ...base,
        color: (level.exposure ?? 0) < 0 ? palette.negative : palette.positive,
        lineWidth: active ? 2 : 1,
        dash: "solid",
      };
  }
}

/** One spec per visible level, in result order. */
export function levelLineSpecs(
  result: SnapshotResultOk,
  visibility: Visibility,
  palette: Palette,
  activeId: string | null,
): LineSpec[] {
  return result.levels
    .filter((level) => isVisible(visibility, level.id))
    .map((level) => levelSpec(level, result, palette, level.id === activeId));
}

/** Thin dotted line at the reference close on the chart scale. */
export function referenceLineSpec(result: SnapshotResultOk, palette: Palette): LineSpec {
  return {
    id: REFERENCE_LINE_ID,
    price: referencePrice(result),
    color: palette.reference,
    lineWidth: 1,
    dash: "dotted",
    title: "REF",
    hoverable: false,
  };
}

export interface LineDiff {
  add: LineSpec[];
  remove: string[];
  /** Present before and after, but with different options. */
  update: LineSpec[];
}

function sameSpec(a: LineSpec, b: LineSpec): boolean {
  return (
    a.price === b.price &&
    a.color === b.color &&
    a.lineWidth === b.lineWidth &&
    a.dash === b.dash &&
    a.title === b.title &&
    a.hoverable === b.hoverable
  );
}

/** What to create, remove and re-style to go from the drawn lines to nextSpecs. */
export function diffLines(prev: ReadonlyMap<string, LineSpec>, nextSpecs: readonly LineSpec[]): LineDiff {
  const nextIds = new Set(nextSpecs.map((s) => s.id));
  const add: LineSpec[] = [];
  const update: LineSpec[] = [];
  for (const spec of nextSpecs) {
    const old = prev.get(spec.id);
    if (!old) add.push(spec);
    else if (!sameSpec(old, spec)) update.push(spec);
  }
  const remove = [...prev.keys()].filter((id) => !nextIds.has(id));
  return { add, remove, update };
}

// ---------------------------------------------------------------------------
// GEX profile bars
// ---------------------------------------------------------------------------

export interface ProfileBar {
  strike: number;
  /** Bar centre on the pane, in CSS pixels. */
  y: number;
  height: number;
  /** Left edge; the bar ends at the pane's right edge. */
  x: number;
  width: number;
  positive: boolean;
}

export interface ProfileGeometry {
  paneWidth: number;
  paneHeight: number;
  /** Longest bar as a fraction of pane width. */
  maxWidthFraction: number;
  /**
   * Bar height as a fraction of the SMALLEST pixel gap between any two adjacent
   * strikes. One height for every bar, so wider strike spacing far from spot
   * (25 points instead of 5) does not make those bars look heavier.
   */
  heightFraction: number;
}

export const DEFAULT_PROFILE_GEOMETRY: Omit<ProfileGeometry, "paneWidth" | "paneHeight"> = {
  maxWidthFraction: 0.22,
  heightFraction: 0.7,
};

/**
 * Horizontal bars at each ladder strike, drawn from the right edge leftward.
 * Price on the chart = strike + basis (index scale when basis is null).
 * priceToY returns null when the chart cannot place the price yet.
 */
export function profileBars(
  ladder: readonly StrikeExposure[],
  basis: number | null,
  priceToY: (price: number) => number | null,
  geometry: ProfileGeometry,
): ProfileBar[] {
  const maxAbs = ladder.reduce((m, row) => Math.max(m, Math.abs(row.netGex)), 0);
  if (maxAbs === 0 || geometry.paneWidth <= 0) return [];
  const ys = ladder.map((row) => priceToY(row.strike + (basis ?? 0)));
  let minGap = Infinity;
  for (let i = 1; i < ys.length; i++) {
    const a = ys[i - 1];
    const b = ys[i];
    if (a === null || a === undefined || b === null || b === undefined) continue;
    const g = Math.abs(b - a);
    if (g > 0 && g < minGap) minGap = g;
  }
  const height = Math.max(1, Number.isFinite(minGap) ? minGap * geometry.heightFraction : 0);
  const bars: ProfileBar[] = [];
  for (let i = 0; i < ladder.length; i++) {
    const row = ladder[i]!;
    const y = ys[i];
    if (y === null || y === undefined || row.netGex === 0) continue;
    if (y + height / 2 < 0 || y - height / 2 > geometry.paneHeight) continue;
    const width = (Math.abs(row.netGex) / maxAbs) * geometry.maxWidthFraction * geometry.paneWidth;
    bars.push({ strike: row.strike, y, height, x: geometry.paneWidth - width, width, positive: row.netGex > 0 });
  }
  return bars;
}

// ---------------------------------------------------------------------------
// Autoscale and hover
// ---------------------------------------------------------------------------

export interface PriceRangeLike {
  minValue: number;
  maxValue: number;
}

/**
 * Candle range merged with the visible level prices. The level extremes get
 * padFraction of their price as padding so lines are not glued to the edge.
 */
export function autoscaleRange(
  candleRange: PriceRangeLike | null,
  levelPrices: readonly number[],
  padFraction = 0.005,
): PriceRangeLike | null {
  if (levelPrices.length === 0) return candleRange;
  const lo = Math.min(...levelPrices);
  const hi = Math.max(...levelPrices);
  const padded = { minValue: lo - Math.abs(lo) * padFraction, maxValue: hi + Math.abs(hi) * padFraction };
  if (!candleRange) return padded;
  return {
    minValue: Math.min(candleRange.minValue, padded.minValue),
    maxValue: Math.max(candleRange.maxValue, padded.maxValue),
  };
}

/** The level whose line is nearest to cursorY, within tolerancePx, or null. */
export function nearestLevel(
  cursorY: number,
  lines: ReadonlyArray<{ id: string; y: number | null }>,
  tolerancePx = 6,
): string | null {
  let best: string | null = null;
  let bestDist = Infinity;
  for (const line of lines) {
    if (line.y === null) continue;
    const dist = Math.abs(line.y - cursorY);
    if (dist <= tolerancePx && dist < bestDist) {
      best = line.id;
      bestDist = dist;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// New York time axis
// ---------------------------------------------------------------------------

const NY = "America/New_York";
const nyClock = new Intl.DateTimeFormat("en-US", { timeZone: NY, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const nyDay = new Intl.DateTimeFormat("en-US", { timeZone: NY, month: "short", day: "numeric" });
const nyYear = new Intl.DateTimeFormat("en-US", { timeZone: NY, year: "numeric" });

/** Crosshair label, e.g. "Dec 2 09:30". */
export function formatNyTime(utcSeconds: number): string {
  const d = new Date(utcSeconds * 1000);
  return `${nyDay.format(d)} ${nyClock.format(d)}`;
}

/**
 * Tick label. tickMarkType follows lightweight-charts' TickMarkType:
 * 0 year, 1 month, 2 day of month, 3 time, 4 time with seconds.
 * A month tick is still a session start, so it shows the day ("Dec 1").
 */
export function formatNyTick(utcSeconds: number, tickMarkType: number): string {
  const d = new Date(utcSeconds * 1000);
  switch (tickMarkType) {
    case 0:
      return nyYear.format(d);
    case 1:
    case 2:
      return nyDay.format(d);
    default:
      return nyClock.format(d);
  }
}

// ---------------------------------------------------------------------------
// No candles
// ---------------------------------------------------------------------------

/**
 * Times (UTC seconds) of the 5-minute regular session that ends at
 * snapshotTime, used as whitespace points (time only, no price) so the chart
 * still has a time axis and draws the level lines when candles are missing.
 */
export function sessionWhitespaceTimes(snapshotTime: string, bars = 78, stepSeconds = 300): number[] {
  const end = Math.floor(Date.parse(snapshotTime) / 1000);
  if (!Number.isFinite(end)) return [];
  const out: number[] = [];
  for (let i = bars; i >= 1; i--) out.push(end - i * stepSeconds);
  return out;
}

// ---------------------------------------------------------------------------
// Price-scale ticks under level labels
// ---------------------------------------------------------------------------

/** Height of one price-line label on the axis, in px (11 px font plus padding). */
export const AXIS_LABEL_HEIGHT_PX = 16;

/**
 * Pixel bands on the price axis that level labels may cover. Lightweight Charts
 * moves the labels of close lines apart so they do not overlap, and a moved
 * label can push its neighbours further. We do not copy its exact layout;
 * instead each label gets the widest place it could take: from where a
 * backward push-up pass would put it to where a forward push-down pass would
 * put it. Overlapping places are merged. This can blank a tick too many, never
 * one too few. Returns [top, bottom] bands, ascending.
 */
export function labelBands(lineYs: readonly number[], labelHeight = AXIS_LABEL_HEIGHT_PX): Array<[number, number]> {
  const ys = [...lineYs].filter(Number.isFinite).sort((a, b) => a - b);
  const n = ys.length;
  if (n === 0) return [];
  const down: number[] = new Array<number>(n);
  const up: number[] = new Array<number>(n);
  for (let i = 0; i < n; i++) down[i] = i === 0 ? ys[0]! : Math.max(ys[i]!, down[i - 1]! + labelHeight);
  for (let i = n - 1; i >= 0; i--) up[i] = i === n - 1 ? ys[n - 1]! : Math.min(ys[i]!, up[i + 1]! - labelHeight);
  const half = labelHeight / 2;
  const bands: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) {
    const top = Math.min(up[i]!, ys[i]!) - half;
    const bottom = Math.max(down[i]!, ys[i]!) + half;
    const last = bands[bands.length - 1];
    if (last && top <= last[1]) last[1] = Math.max(last[1], bottom);
    else bands.push([top, bottom]);
  }
  return bands;
}

/**
 * True for each tick whose own label (labelHeight tall, centred on the tick)
 * would touch a level-label band. Those tick numbers are blanked so a grey
 * scale number is never drawn half-hidden behind a coloured level label.
 */
export function ticksUnderLabels(
  tickYs: ReadonlyArray<number | null>,
  bands: ReadonlyArray<[number, number]>,
  labelHeight = AXIS_LABEL_HEIGHT_PX,
): boolean[] {
  const half = labelHeight / 2;
  return tickYs.map((y) => y !== null && bands.some(([top, bottom]) => y + half > top && y - half < bottom));
}
