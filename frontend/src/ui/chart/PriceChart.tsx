// OWNER: B4. Price chart on TradingView Lightweight Charts v5: synthetic
// candles, one price line per visible GEX level, a dotted reference close and
// the GEX profile primitive. The chart is created once per mount; props
// changes update it in place.

import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  LineStyle,
  createChart,
  type AutoscaleInfo,
  type BarPrice,
  type CandlestickData,
  type DeepPartial,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type MouseEventParams,
  type PriceLineOptions,
  type Time,
  type TimeChartOptions,
  type UTCTimestamp,
} from "lightweight-charts";
import { useEffect, useRef, type CSSProperties } from "react";
import type { CandleSeries, SnapshotResultOk, ThemeName } from "../../types";
import { formatPrice } from "../format";
import { referencePrice, usesFuturesScale } from "../levels";
import { FONT_MONO, PALETTES, type Palette } from "../theme/palette";
import type { Visibility } from "../visibility";
import {
  autoscaleRange,
  diffLines,
  formatNyTick,
  formatNyTime,
  labelBands,
  levelLineSpecs,
  nearestLevel,
  referenceLineSpec,
  sessionWhitespaceTimes,
  ticksUnderLabels,
  type LineDash,
  type LineSpec,
} from "./chartModel";
import { GexProfilePrimitive } from "./gexProfilePrimitive";

export interface PriceChartProps {
  result: SnapshotResultOk;
  /** null: draw levels only and show "No candles for this session". */
  candles: CandleSeries | null;
  visibility: Visibility;
  /** GEX histogram on the chart. */
  showProfile: boolean;
  theme: ThemeName;
  /** Highlighted level. */
  activeId: string | null;
  onHover(id: string | null): void;
  onSelect(id: string): void;
}

const HOVER_TOLERANCE_PX = 6;

const DASH: Record<LineDash, LineStyle> = {
  solid: LineStyle.Solid,
  dashed: LineStyle.Dashed,
  dotted: LineStyle.Dotted,
};

function lineOptions(spec: LineSpec): Partial<PriceLineOptions> & Pick<PriceLineOptions, "price"> {
  return {
    id: spec.id,
    price: spec.price,
    color: spec.color,
    lineWidth: spec.lineWidth,
    lineStyle: DASH[spec.dash],
    title: spec.title,
    axisLabelVisible: true,
  };
}

function chartOptions(p: Palette): DeepPartial<TimeChartOptions> {
  return {
    layout: {
      background: { type: ColorType.Solid, color: p.surface },
      textColor: p.textMuted,
      fontFamily: FONT_MONO,
      fontSize: 11,
    },
    grid: { vertLines: { color: p.grid }, horzLines: { color: p.grid } },
    rightPriceScale: { borderColor: p.border },
    timeScale: { borderColor: p.border },
    crosshair: {
      vertLine: { color: p.textFaint, labelBackgroundColor: p.surfaceAlt },
      // No crosshair price label on the axis: it was drawn over the level labels
      // (#1 6,025.00 etc.) and hid their numbers. The cursor price is shown in
      // the legend instead (see readoutRef).
      horzLine: { color: p.textFaint, labelBackgroundColor: p.surfaceAlt, labelVisible: false },
    },
  };
}

const TRANSPARENT = "rgba(0, 0, 0, 0)";

/** Candle colours; hidden draws the no-candle anchor bars invisible. */
function seriesColors(p: Palette, hidden: boolean) {
  const up = hidden ? TRANSPARENT : p.candleUp;
  const down = hidden ? TRANSPARENT : p.candleDown;
  return { upColor: up, downColor: down, borderUpColor: up, borderDownColor: down, wickUpColor: up, wickDownColor: down };
}

/**
 * Candles as chart bars. Without candles, lightweight-charts would draw no
 * price lines at all, so the series gets flat anchor bars at the snapshot's
 * own reference close (the REF line) across the session, drawn fully
 * transparent (see seriesColors). No price is invented and nothing is shown
 * except the levels and the "No candles" note.
 */
function toBars(candles: CandleSeries | null, snapshotTime: string, anchorPrice: number): CandlestickData<Time>[] {
  if (!candles) {
    return sessionWhitespaceTimes(snapshotTime).map((t) => ({
      time: t as UTCTimestamp,
      open: anchorPrice,
      high: anchorPrice,
      low: anchorPrice,
      close: anchorPrice,
    }));
  }
  return candles.candles.map((c) => ({
    time: c.time as UTCTimestamp,
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
  }));
}

function legendScale(result: SnapshotResultOk): string {
  return usesFuturesScale(result)
    ? `${result.instrument} futures`
    : `${result.underlying} index, basis missing`;
}

export function PriceChart(props: PriceChartProps) {
  const { result, candles, visibility, showProfile, theme, activeId } = props;
  const snapshotTime = result.metadata.snapshotTime;
  const anchorPrice = referencePrice(result);
  const noCandles = candles === null;
  const palette = PALETTES[theme];

  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const primitiveRef = useRef<GexProfilePrimitive | null>(null);
  const linesRef = useRef(new Map<string, { line: IPriceLine; spec: LineSpec }>());
  const hoveredRef = useRef<string | null>(null);
  const readoutRef = useRef<HTMLSpanElement | null>(null);
  // Blank the grey scale numbers that would sit under a level label (QA-3).
  const tickFormatRef = useRef((prices: BarPrice[]): string[] => {
    const text = prices.map((p) => p.toFixed(2));
    const s = seriesRef.current;
    if (!s) return text;
    const bands = labelBands([...linesRef.current.values()].map((l) => s.priceToCoordinate(l.spec.price) ?? Number.NaN));
    const hide = ticksUnderLabels(prices.map((p) => s.priceToCoordinate(p)), bands);
    return text.map((t, i) => (hide[i] ? "" : t));
  });
  // Latest props for chart callbacks, which are subscribed once.
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const onHoverRef = useRef(props.onHover);
  onHoverRef.current = props.onHover;
  const onSelectRef = useRef(props.onSelect);
  onSelectRef.current = props.onSelect;

  // Create the chart once.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const p = PALETTES[themeRef.current];
    const chart = createChart(container, {
      ...chartOptions(p),
      autoSize: true,
      crosshair: { ...chartOptions(p).crosshair, mode: CrosshairMode.Normal },
      localization: {
        timeFormatter: (time: Time) => formatNyTime(Number(time)),
        tickmarksPriceFormatter: (prices: BarPrice[]) => tickFormatRef.current(prices),
      },
      timeScale: {
        ...chartOptions(p).timeScale,
        timeVisible: true,
        secondsVisible: false,
        // Keep the same sessions in view when the window is resized, so the candles stretch to the new width.
        lockVisibleTimeRangeOnResize: true,
        tickMarkFormatter: (time: Time, tickMarkType: number) => formatNyTick(Number(time), tickMarkType),
      },
    });
    const lines = linesRef.current;
    const series = chart.addSeries(CandlestickSeries, {
      ...seriesColors(p, true),
      priceLineVisible: false,
      lastValueVisible: false,
      autoscaleInfoProvider: (base: () => AutoscaleInfo | null): AutoscaleInfo | null => {
        const baseInfo = base();
        const levelPrices = [...lines.values()].map((l) => l.spec.price);
        const priceRange = autoscaleRange(baseInfo?.priceRange ?? null, levelPrices);
        return priceRange ? { ...baseInfo, priceRange } : null;
      },
    });
    const primitive = new GexProfilePrimitive();
    series.attachPrimitive(primitive);

    const setHovered = (id: string | null) => {
      if (hoveredRef.current === id) return;
      hoveredRef.current = id;
      onHoverRef.current(id);
    };
    const showCursor = (text: string) => {
      if (readoutRef.current) readoutRef.current.textContent = text;
    };
    const onMove = (param: MouseEventParams<Time>) => {
      const y = param.point?.y;
      if (y === undefined) {
        setHovered(null);
        showCursor("");
        return;
      }
      const price = series.coordinateToPrice(y);
      showCursor(price === null ? "" : `Cursor ${formatPrice(price)}`);
      const candidates = [...lines.values()]
        .filter((l) => l.spec.hoverable)
        .map((l) => ({ id: l.spec.id, y: series.priceToCoordinate(l.spec.price) }));
      setHovered(nearestLevel(y, candidates, HOVER_TOLERANCE_PX));
    };
    const onClick = () => {
      if (hoveredRef.current !== null) onSelectRef.current(hoveredRef.current);
    };
    chart.subscribeCrosshairMove(onMove);
    chart.subscribeClick(onClick);

    chartRef.current = chart;
    seriesRef.current = series;
    primitiveRef.current = primitive;
    return () => {
      chart.unsubscribeCrosshairMove(onMove);
      chart.unsubscribeClick(onClick);
      chart.remove();
      lines.clear();
      hoveredRef.current = null;
      chartRef.current = null;
      seriesRef.current = null;
      primitiveRef.current = null;
    };
  }, []);

  // Theme: restyle in place, never recreate.
  useEffect(() => {
    chartRef.current?.applyOptions(chartOptions(palette));
    seriesRef.current?.applyOptions(seriesColors(palette, noCandles));
  }, [palette, noCandles]);

  // Candles.
  useEffect(() => {
    const series = seriesRef.current;
    if (!series) return;
    series.setData(toBars(candles, snapshotTime, anchorPrice));
    chartRef.current?.timeScale().fitContent();
  }, [candles, snapshotTime, anchorPrice]);

  // Price lines: add or remove only what changed.
  useEffect(() => {
    const series = seriesRef.current;
    if (!series) return;
    const lines = linesRef.current;
    const next = [...levelLineSpecs(result, visibility, palette, activeId), referenceLineSpec(result, palette)];
    const prev = new Map([...lines].map(([id, l]) => [id, l.spec]));
    const diff = diffLines(prev, next);
    for (const id of diff.remove) {
      const entry = lines.get(id);
      if (entry) series.removePriceLine(entry.line);
      lines.delete(id);
    }
    for (const spec of diff.update) {
      const entry = lines.get(spec.id);
      if (!entry) continue;
      entry.line.applyOptions(lineOptions(spec));
      entry.spec = spec;
    }
    for (const spec of diff.add) {
      lines.set(spec.id, { line: series.createPriceLine(lineOptions(spec)), spec });
    }
    // The library caches tick labels until the scale changes: hand it a new formatter
    // function when lines are added or removed, so blanked ticks follow the labels.
    if (diff.add.length > 0 || diff.remove.length > 0) {
      chartRef.current?.applyOptions({
        localization: { tickmarksPriceFormatter: (prices: BarPrice[]) => tickFormatRef.current(prices) },
      });
    }
    // For end-to-end tests: which price lines exist right now (the canvas cannot be inspected).
    if (containerRef.current) containerRef.current.dataset.levelLines = [...lines.keys()].sort().join(",");
  }, [result, visibility, palette, activeId]);

  // GEX profile.
  useEffect(() => {
    primitiveRef.current?.setData({
      ladder: result.ladder,
      basis: result.basis.basis,
      positiveFill: palette.positiveFill,
      negativeFill: palette.negativeFill,
      visible: showProfile,
    });
  }, [result, palette, showProfile]);

  const synthetic = result.metadata.synthetic || (candles?.synthetic ?? false);
  const symbol = candles?.symbol ?? (usesFuturesScale(result) ? result.instrument : result.underlying);

  const wrap: CSSProperties = { position: "relative", width: "100%", height: "100%", minHeight: 320 };
  const legend: CSSProperties = {
    position: "absolute",
    top: 6,
    left: 8,
    zIndex: 3,
    display: "flex",
    gap: 8,
    alignItems: "center",
    pointerEvents: "none",
    font: `11px ${FONT_MONO}`,
    color: palette.textMuted,
  };
  const tag: CSSProperties = {
    padding: "1px 5px",
    background: palette.syntheticBg,
    color: palette.syntheticText,
    fontWeight: 600,
  };
  const empty: CSSProperties = {
    position: "absolute",
    top: "50%",
    left: "50%",
    transform: "translate(-50%, -50%)",
    zIndex: 3,
    pointerEvents: "none",
    font: `12px ${FONT_MONO}`,
    color: palette.textMuted,
    background: palette.surfaceAlt,
    border: `1px solid ${palette.border}`,
    padding: "4px 8px",
  };

  return (
    <div className="price-chart" style={wrap} data-testid="price-chart">
      <div ref={containerRef} className="price-chart-canvas" style={{ position: "absolute", inset: 0 }} />
      <div className="price-chart-legend" style={legend}>
        <span style={{ color: palette.text, fontWeight: 600 }}>{symbol}</span>
        {candles?.contract ? <span>{candles.contract}</span> : null}
        <span>{legendScale(result)}</span>
        {synthetic ? <span style={tag}>SYNTHETIC</span> : null}
        <span ref={readoutRef} data-testid="cursor-readout" style={{ color: palette.text }} />
      </div>
      {candles === null ? (
        <div className="price-chart-empty" style={empty}>
          No candles for this session
        </div>
      ) : null}
    </div>
  );
}
