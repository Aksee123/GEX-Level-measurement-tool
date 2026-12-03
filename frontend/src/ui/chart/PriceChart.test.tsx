// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import type { MouseEventHandler, MouseEventParams, Time } from "lightweight-charts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CandleSeries } from "../../types";
import { PALETTES } from "../theme/palette";
import { toyResult } from "./chartTestData";
import { PriceChart, type PriceChartProps } from "./PriceChart";

// jsdom has no canvas: replace createChart with a recording fake and keep the
// real enums and series definitions.
interface FakeLine {
  options: Record<string, unknown>;
  applyOptions: ReturnType<typeof vi.fn>;
}

const createChartMock = vi.hoisted(() => vi.fn());

vi.mock("lightweight-charts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("lightweight-charts")>();
  return { ...actual, createChart: createChartMock };
});

function makeFakes() {
  const handlers: { crosshair: MouseEventHandler<Time> | null; click: MouseEventHandler<Time> | null } = {
    crosshair: null,
    click: null,
  };
  const series = {
    setData: vi.fn(),
    applyOptions: vi.fn(),
    attachPrimitive: vi.fn(),
    // y = 1000 - price, so 1 price unit = 1 px.
    priceToCoordinate: vi.fn((p: number) => 1000 - p),
    coordinateToPrice: vi.fn((y: number) => 1000 - y),
    createPriceLine: vi.fn((options: Record<string, unknown>): FakeLine => ({ options, applyOptions: vi.fn() })),
    removePriceLine: vi.fn(),
  };
  const timeScale = { fitContent: vi.fn() };
  const chart = {
    addSeries: vi.fn(() => series),
    applyOptions: vi.fn(),
    timeScale: vi.fn(() => timeScale),
    subscribeCrosshairMove: vi.fn((h: MouseEventHandler<Time>) => {
      handlers.crosshair = h;
    }),
    unsubscribeCrosshairMove: vi.fn(),
    subscribeClick: vi.fn((h: MouseEventHandler<Time>) => {
      handlers.click = h;
    }),
    unsubscribeClick: vi.fn(),
    remove: vi.fn(),
  };
  return { chart, series, handlers, createChart: createChartMock };
}

let fake: ReturnType<typeof makeFakes>;

function installFakes() {
  fake = makeFakes();
  createChartMock.mockReset();
  createChartMock.mockImplementation(() => fake.chart);
}

const candles: CandleSeries = {
  symbol: "ES",
  scale: "futures",
  contract: "ESZ6",
  tradingDate: "2026-12-02",
  interval: "5m",
  synthetic: true,
  source: "TEST toy candles, not market data",
  candles: [
    { time: 1796221800, open: 114, high: 116, low: 113, close: 115 },
    { time: 1796222100, open: 115, high: 115.5, low: 114.5, close: 115 },
  ],
};

function props(over: Partial<PriceChartProps> = {}): PriceChartProps {
  return {
    result: toyResult(10),
    candles,
    visibility: {},
    showProfile: true,
    theme: "dark",
    activeId: null,
    onHover: vi.fn(),
    onSelect: vi.fn(),
    ...over,
  };
}

function move(y: number | undefined) {
  fake.handlers.crosshair!({ point: y === undefined ? undefined : { x: 10, y }, seriesData: new Map() } as never);
}

beforeEach(installFakes);
afterEach(cleanup);

describe("PriceChart", () => {
  it("hides the crosshair price label on the axis and shows the cursor price in the legend", () => {
    const { getByTestId } = render(<PriceChart {...props()} />);
    const opts = fake.createChart.mock.calls[0]![1] as { crosshair: { horzLine: { labelVisible: boolean } } };
    // The axis label was drawn over the level labels and hid their numbers.
    expect(opts.crosshair.horzLine.labelVisible).toBe(false);
    act(() => fake.handlers.crosshair!({ point: { x: 10, y: 1000 - 123.5 } } as MouseEventParams<Time>));
    expect(getByTestId("cursor-readout").textContent).toBe("Cursor 123.50");
    act(() => fake.handlers.crosshair!({} as MouseEventParams<Time>));
    expect(getByTestId("cursor-readout").textContent).toBe("");
  });

  it("records the current price lines on the chart element for end-to-end tests", () => {
    const { getByTestId, rerender } = render(<PriceChart {...props()} />);
    const canvas = getByTestId("price-chart").querySelector(".price-chart-canvas") as HTMLElement;
    expect(canvas.dataset.levelLines!.split(",")).toHaveLength(5);
    rerender(<PriceChart {...props()} visibility={{ gamma_flip: false }} />);
    expect(canvas.dataset.levelLines).not.toContain("gamma_flip");
  });

  it("creates one price line per visible level plus the reference line", () => {
    render(<PriceChart {...props()} />);
    expect(fake.createChart).toHaveBeenCalledTimes(1);
    // 4 levels + REF
    expect(fake.series.createPriceLine).toHaveBeenCalledTimes(5);
    const titles = fake.series.createPriceLine.mock.calls.map((c) => (c[0] as { title: string }).title);
    expect(titles).toEqual(["#2 -$2.00M", "#1 +$4.00M", "FLIP", "CALL WALL", "REF"]);
    expect(fake.series.setData).toHaveBeenCalledWith([
      { time: 1796221800, open: 114, high: 116, low: 113, close: 115 },
      { time: 1796222100, open: 115, high: 115.5, low: 114.5, close: 115 },
    ]);
  });

  it("toggling one level removes exactly one line and creates none", () => {
    const p = props();
    const { rerender } = render(<PriceChart {...p} />);
    const flipLine = fake.series.createPriceLine.mock.results[2]!.value as FakeLine;
    fake.series.createPriceLine.mockClear();
    rerender(<PriceChart {...p} visibility={{ gamma_flip: false }} />);
    expect(fake.series.removePriceLine).toHaveBeenCalledTimes(1);
    expect(fake.series.removePriceLine).toHaveBeenCalledWith(flipLine);
    expect(fake.series.createPriceLine).not.toHaveBeenCalled();

    // Showing it again creates only that one.
    rerender(<PriceChart {...p} visibility={{ gamma_flip: true }} />);
    expect(fake.series.createPriceLine).toHaveBeenCalledTimes(1);
    expect(fake.series.removePriceLine).toHaveBeenCalledTimes(1);
  });

  it("switching theme restyles in place and never recreates the chart", () => {
    const p = props();
    const { rerender } = render(<PriceChart {...p} />);
    fake.chart.applyOptions.mockClear();
    fake.series.createPriceLine.mockClear();
    rerender(<PriceChart {...p} theme="light" />);
    expect(fake.createChart).toHaveBeenCalledTimes(1);
    expect(fake.chart.applyOptions).toHaveBeenCalled();
    expect(fake.series.applyOptions).toHaveBeenCalledWith(
      expect.objectContaining({ upColor: PALETTES.light.candleUp, downColor: PALETTES.light.candleDown }),
    );
    expect(fake.series.createPriceLine).not.toHaveBeenCalled();
    expect(fake.series.removePriceLine).not.toHaveBeenCalled();
  });

  it("unmount removes the chart", () => {
    const { unmount } = render(<PriceChart {...props()} />);
    unmount();
    expect(fake.chart.remove).toHaveBeenCalledTimes(1);
    expect(fake.chart.unsubscribeCrosshairMove).toHaveBeenCalledTimes(1);
    expect(fake.chart.unsubscribeClick).toHaveBeenCalledTimes(1);
  });

  it("hovers the nearest level within 6 px and selects it on click", () => {
    const onHover = vi.fn();
    const onSelect = vi.fn();
    render(<PriceChart {...props({ onHover, onSelect })} />);
    // Lines: #2 at 110 -> y 890, flip 113.5 -> y 886.5, #1 116 -> y 884, REF 115 -> y 885 (not hoverable).
    // Cursor at 886: flip is 0.5 px away, #1 2 px, #2 4 px.
    move(886);
    expect(onHover).toHaveBeenLastCalledWith("gamma_flip");
    fake.handlers.click!({ seriesData: new Map() } as never);
    expect(onSelect).toHaveBeenCalledWith("gamma_flip");
    // REF at 115 -> y 885 is never hoverable; far from every level -> null.
    move(500);
    expect(onHover).toHaveBeenLastCalledWith(null);
    onSelect.mockClear();
    fake.handlers.click!({ seriesData: new Map() } as never);
    expect(onSelect).not.toHaveBeenCalled();
    move(undefined);
    expect(onHover).toHaveBeenCalledTimes(2);
  });

  it("shows the legend and the no-candles note", () => {
    render(<PriceChart {...props({ candles: null })} />);
    expect(screen.getByText("No candles for this session")).toBeTruthy();
    expect(screen.getByText("ES futures")).toBeTruthy();
    expect(screen.getByText("SYNTHETIC")).toBeTruthy();
    // Levels still draw; the series is anchored at the reference close (105 + 10), invisibly.
    expect(fake.series.createPriceLine).toHaveBeenCalledTimes(5);
    const bars = fake.series.setData.mock.calls[0]![0] as Array<{ close: number }>;
    expect(bars).toHaveLength(78);
    expect(bars.every((b) => b.close === 115)).toBe(true);
    expect(fake.series.applyOptions).toHaveBeenCalledWith(expect.objectContaining({ upColor: "rgba(0, 0, 0, 0)" }));
  });

  it("labels the index scale when basis is missing", () => {
    render(<PriceChart {...props({ result: toyResult(null), candles: null })} />);
    expect(screen.getByText("SPX index, basis missing")).toBeTruthy();
  });
});
