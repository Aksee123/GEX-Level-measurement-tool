// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { App } from "./App";
import type {
  BasisResult,
  CandleSeries,
  GexLevel,
  MarketDataService,
  PriceScaleKind,
  SnapshotIndexEntry,
  SnapshotResult,
  SnapshotResultOk,
  SnapshotService,
  StrikeExposure,
  Underlying,
} from "./types";
import type { PriceChartProps } from "./ui/chart/PriceChart";
import { isVisible } from "./ui/visibility";

// jsdom has no canvas. The real PriceChart is tested in its own file; here a stand-in
// renders one marker per visible level and records the props App passes, so these tests
// check the wiring only.
const chartProps = vi.hoisted(() => ({ last: null as PriceChartProps | null }));

vi.mock("./ui/chart/PriceChart", () => ({
  PriceChart: (p: PriceChartProps) => {
    chartProps.last = p;
    return (
      <div data-testid="price-chart" data-theme={p.theme} data-profile={String(p.showProfile)}>
        <span data-testid="chart-candles">{p.candles === null ? "none" : `${p.candles.symbol} ${p.candles.scale}`}</span>
        {p.result.levels
          .filter((l) => isVisible(p.visibility, l.id))
          .map((l) => (
            <button
              type="button"
              key={l.id}
              data-testid={`level-line-${l.id}`}
              className={l.id === p.activeId ? "active" : undefined}
              onMouseEnter={() => p.onHover(l.id)}
              onMouseLeave={() => p.onHover(null)}
              onClick={() => p.onSelect(l.id)}
            >
              {l.label}
            </button>
          ))}
      </div>
    );
  },
}));

// ---------------------------------------------------------------------------
// Tiny hand-built results (toy numbers, not market data). Expected values in
// the assertions are worked out by hand from these tables.
//
// SPX toy ladder, spot 105, basis +10:
//   strike  call   put    net
//   100     1.0M   3.0M   -2.0M   rank 2
//   104     2.0M   1.5M   +0.5M   (not ranked)
//   106     5.0M   1.0M   +4.0M   rank 1, call wall (largest call)
//   110     0.5M   1.5M   -1.0M   rank 3
// ---------------------------------------------------------------------------

function row(strike: number, call: number, put: number): StrikeExposure {
  return {
    strike,
    callGex: call,
    putGex: put,
    netGex: call - put,
    totalAbsoluteGex: call + put,
    callOpenInterest: 10,
    putOpenInterest: 10,
  };
}

const OK_BASIS: BasisResult = {
  status: "ok",
  basis: 10,
  futuresContract: "ESZ6",
  futuresPrice: 115,
  futuresTimestamp: "2026-12-02T16:00:00-05:00",
  indexTimestamp: "2026-12-02T16:00:00-05:00",
  timestampSkewMinutes: 0,
  warnings: [],
};

const MISSING_BASIS: BasisResult = {
  status: "missing",
  basis: null,
  futuresContract: null,
  futuresPrice: null,
  futuresTimestamp: null,
  indexTimestamp: "2026-12-02T16:00:00-05:00",
  timestampSkewMinutes: null,
  warnings: [],
};

interface BuildOpts {
  underlying?: Underlying;
  tradingDate?: string;
  basis?: BasisResult;
  flip?: number | null;
  strikeOffset?: number;
}

function build(opts: BuildOpts = {}): SnapshotResultOk {
  const underlying = opts.underlying ?? "SPX";
  const instrument = underlying === "SPX" ? "ES" : "NQ";
  const off = opts.strikeOffset ?? 0;
  const basis = opts.basis ?? OK_BASIS;
  const flip = opts.flip === undefined ? 102 : opts.flip;
  const tradingDate = opts.tradingDate ?? "2026-12-02";
  const map = (p: number) => (basis.basis === null ? null : p + basis.basis);
  const ladder = [row(100 + off, 1e6, 3e6), row(104 + off, 2e6, 1.5e6), row(106 + off, 5e6, 1e6), row(110 + off, 0.5e6, 1.5e6)];
  const topLevels = [
    { strike: 106 + off, netGex: 4e6, rank: 1 },
    { strike: 100 + off, netGex: -2e6, rank: 2 },
    { strike: 110 + off, netGex: -1e6, rank: 3 },
  ];
  const lvl = (strike: number, rank: number, exposure: number): GexLevel => ({
    id: `top_gex:${strike}`,
    kind: "top_gex",
    label: `#${rank} ${strike}`,
    sourceUnderlying: underlying,
    mappedInstrument: instrument,
    sourcePrice: strike,
    mappedPrice: map(strike),
    exposure,
    rank,
  });
  const levels: GexLevel[] = [lvl(100 + off, 2, -2e6), lvl(106 + off, 1, 4e6), lvl(110 + off, 3, -1e6)];
  if (flip !== null) {
    levels.push({
      id: "gamma_flip",
      kind: "gamma_flip",
      label: "Gamma flip",
      sourceUnderlying: underlying,
      mappedInstrument: instrument,
      sourcePrice: flip + off,
      mappedPrice: map(flip + off),
      exposure: null,
    });
  }
  levels.push({
    id: "call_wall",
    kind: "call_wall",
    label: "Call wall",
    sourceUnderlying: underlying,
    mappedInstrument: instrument,
    sourcePrice: 106 + off,
    mappedPrice: map(106 + off),
    exposure: 5e6,
  });
  return {
    status: "ok",
    underlying,
    instrument,
    underlyingPrice: 105 + off,
    metadata: {
      tradingDate,
      snapshotTime: `${tradingDate}T16:00:00-05:00`,
      dataSource: "test toy data",
      synthetic: true,
      gexConvention: "calls +, puts - (assumption)",
      gexUnits: "USD per 1% move",
      callWallMethod: "largest call GEX",
      rankingMethod: "abs net",
      gammaFlipMethod: "grid",
      expirationUniverse: "all",
      computedAt: "2026-12-03T00:00:00Z",
      warnings: [],
    },
    validation: { accepted: 8, rejected: 0, issues: [] },
    ladder,
    byExpiration: [],
    levels,
    topLevels,
    gammaFlip: {
      status: flip === null ? "none_in_range" : "found",
      crossings: flip === null ? [] : [flip + off],
      selected: flip === null ? null : flip + off,
      selectionRule: "nearest_to_spot",
      method: "bs_reprice_grid",
      grid: { min: 90 + off, max: 120 + off, step: 0.25 },
      profile: [],
      excludedRecords: 0,
    },
    callWall: { strike: 106 + off, value: 5e6, method: "call_gex" },
    basis,
  };
}

function fakeService(results: SnapshotResult[]) {
  const entries: SnapshotIndexEntry[] = results.map((r) => {
    const tradingDate = r.status === "ok" ? r.metadata.tradingDate : r.tradingDate;
    return { underlying: r.underlying, tradingDate, path: `/x/${r.underlying}_${tradingDate}.json`, synthetic: true };
  });
  const getSnapshotResult = vi.fn(async (u: Underlying, d: string): Promise<SnapshotResult> => {
    const hit = results.find((r) => r.underlying === u && (r.status === "ok" ? r.metadata.tradingDate : r.tradingDate) === d);
    if (!hit) throw new Error("not in fake");
    return hit;
  });
  const service: SnapshotService = { listSnapshots: async () => entries, getSnapshotResult };
  return { service, getSnapshotResult };
}

function toyCandles(underlying: Underlying, tradingDate: string, scale: PriceScaleKind): CandleSeries {
  const symbol = scale === "index" ? underlying : underlying === "SPX" ? "ES" : "NQ";
  return {
    symbol,
    scale,
    contract: scale === "index" ? null : `${symbol}Z6`,
    tradingDate,
    interval: "5m",
    synthetic: true,
    source: "TEST toy candles, not market data",
    candles: [{ time: 1796221800, open: 114, high: 116, low: 113, close: 115 }],
  };
}

/** Candles for every request, resolved at once. */
function fakeMarket() {
  const getCandles = vi.fn(async (u: Underlying, d: string, scale: PriceScaleKind) => toyCandles(u, d, scale));
  const marketData: MarketDataService = { getCandles };
  return { marketData, getCandles };
}

/** Candle requests that stay pending until the test resolves them, in any order. */
function controlledMarket() {
  const pending: Array<{ args: [Underlying, string, PriceScaleKind]; resolve: (c: CandleSeries | null) => void }> = [];
  const marketData: MarketDataService = {
    getCandles: (u, d, scale) =>
      new Promise((resolve) => {
        pending.push({ args: [u, d, scale], resolve });
      }),
  };
  return { marketData, pending };
}

function renderApp(service: SnapshotService, marketData: MarketDataService = fakeMarket().marketData) {
  return render(<App service={service} marketData={marketData} />);
}

const line = (id: string) => screen.queryByTestId(`level-line-${id}`);

describe("App", () => {
  it("toggling level A hides only A", async () => {
    const user = userEvent.setup();
    renderApp(fakeService([build()]).service);
    await screen.findByTestId("price-chart");
    expect(line("top_gex:100")).not.toBeNull();
    expect(line("top_gex:106")).not.toBeNull();
    expect(line("gamma_flip")).not.toBeNull();

    await user.click(screen.getByTestId("toggle-top_gex:100"));
    expect(line("top_gex:100")).toBeNull();
    expect(line("top_gex:106")).not.toBeNull();
    expect(line("top_gex:110")).not.toBeNull();
    expect(line("gamma_flip")).not.toBeNull();
    expect(line("call_wall")).not.toBeNull();
  });

  it("All and None work, and a later single toggle still works", async () => {
    const user = userEvent.setup();
    renderApp(fakeService([build()]).service);
    await screen.findByTestId("price-chart");
    const ids = ["top_gex:100", "top_gex:106", "top_gex:110", "gamma_flip", "call_wall"];

    await user.click(screen.getByRole("button", { name: "None" }));
    for (const id of ids) expect(line(id)).toBeNull();

    await user.click(screen.getByTestId("toggle-call_wall"));
    expect(line("call_wall")).not.toBeNull();
    expect(line("gamma_flip")).toBeNull();

    await user.click(screen.getByRole("button", { name: "All" }));
    for (const id of ids) expect(line(id)).not.toBeNull();

    await user.click(screen.getByTestId("toggle-gamma_flip"));
    expect(line("gamma_flip")).toBeNull();
    expect(line("call_wall")).not.toBeNull();
  });

  it("keeps saved visibility for ids that exist on the next date", async () => {
    const user = userEvent.setup();
    const a = build({ tradingDate: "2026-12-02" });
    const b = build({ tradingDate: "2026-12-01", strikeOffset: 1 });
    renderApp(fakeService([a, b]).service);
    await screen.findByTestId("price-chart");
    await user.click(screen.getByTestId("toggle-gamma_flip"));
    await user.selectOptions(screen.getByLabelText("Trading date"), "2026-12-01");
    await waitFor(() => expect(line("top_gex:101")).not.toBeNull());
    // same id: still hidden; new ids: visible
    expect(line("gamma_flip")).toBeNull();
    expect(line("top_gex:107")).not.toBeNull();
    expect(line("call_wall")).not.toBeNull();
  });

  it("switching instrument requests the other underlying and renders its data", async () => {
    const user = userEvent.setup();
    const { service, getSnapshotResult } = fakeService([build(), build({ underlying: "NDX", strikeOffset: 20000 })]);
    renderApp(service);
    await screen.findByTestId("price-chart");
    expect(getSnapshotResult).toHaveBeenLastCalledWith("SPX", "2026-12-02");

    await user.click(screen.getByRole("button", { name: "NDX to NQ" }));
    expect(getSnapshotResult).toHaveBeenLastCalledWith("NDX", "2026-12-02");
    await waitFor(() => expect(line("top_gex:20106")).not.toBeNull());
    expect(line("top_gex:106")).toBeNull();
    await waitFor(() => expect(screen.getByTestId("chart-candles").textContent).toBe("NQ futures"));
  });

  it("error result shows the code and no chart", async () => {
    const err: SnapshotResult = {
      status: "error",
      underlying: "SPX",
      tradingDate: "2026-12-02",
      error: { code: "LOAD_FAILED", message: "boom" },
    };
    const { marketData, getCandles } = fakeMarket();
    renderApp(fakeService([err]).service, marketData);
    const box = await screen.findByTestId("error-state");
    expect(getCandles).not.toHaveBeenCalled();
    expect(box.textContent).toContain("LOAD_FAILED");
    expect(box.textContent).toContain("boom");
    expect(screen.queryByTestId("price-chart")).toBeNull();
    expect(screen.getByTestId("synthetic-banner")).toBeTruthy();
  });

  it("missing basis asks for index-scale candles and shows n/a mapped prices", async () => {
    const { marketData, getCandles } = fakeMarket();
    renderApp(fakeService([build({ basis: MISSING_BASIS })]).service, marketData);
    await waitFor(() => expect(screen.getByTestId("chart-candles").textContent).toBe("SPX index"));
    expect(getCandles).toHaveBeenCalledTimes(1);
    expect(getCandles).toHaveBeenCalledWith("SPX", "2026-12-02", "index");
    const r = screen.getByTestId("ladder-row-106");
    expect(within(r).getAllByText("n/a").length).toBeGreaterThan(0);
  });

  it("no flip shows a disabled no-flip row", async () => {
    renderApp(fakeService([build({ flip: null })]).service);
    const rowEl = await screen.findByTestId("no-flip-row");
    expect(rowEl.textContent).toContain("No gamma flip found in range");
    const box = within(rowEl).getByRole("checkbox") as HTMLInputElement;
    expect(box.disabled).toBe(true);
    expect(line("gamma_flip")).toBeNull();
  });

  it("positive and negative ladder bars differ by class and sign text", async () => {
    renderApp(fakeService([build()]).service);
    await screen.findByTestId("price-chart");
    const pos = screen.getByTestId("net-bar-106");
    const neg = screen.getByTestId("net-bar-100");
    expect(pos.className).toContain("bar-pos");
    expect(neg.className).toContain("bar-neg");
    expect(pos.className).not.toContain("bar-neg");
    // 5.0M - 1.0M = +4.0M ; 1.0M - 3.0M = -2.0M
    expect(screen.getByTestId("net-text-106").textContent).toBe("+$4.00M");
    expect(screen.getByTestId("net-text-100").textContent).toBe("-$2.00M");
    // Same scale: |+4M| is the largest, so it fills half the track; -2M fills a quarter.
    expect(pos.style.width).toBe("50%");
    expect(neg.style.width).toBe("25%");
  });

  it("ladder rows are in strike order while ranks are not", async () => {
    renderApp(fakeService([build()]).service);
    await screen.findByTestId("price-chart");
    const rows = screen.getAllByTestId(/^ladder-row-/);
    const strikes = rows.map((r) => Number(r.getAttribute("data-testid")!.replace("ladder-row-", "")));
    // Highest strike on top, like the price axis.
    expect(strikes).toEqual([110, 106, 104, 100]);
    const ranks = rows.map((r) => r.querySelector('[data-col="rank"]')!.textContent);
    expect(ranks).toEqual(["3", "1", "", "2"]);
  });

  it("hover: enter A, enter B, then a late leave on A leaves only B highlighted (ladder)", async () => {
    renderApp(fakeService([build()]).service);
    await screen.findByTestId("price-chart");
    const a = screen.getByTestId("ladder-row-104");
    const b = screen.getByTestId("ladder-row-106");

    fireEvent.pointerEnter(a);
    fireEvent.pointerEnter(b);
    // Out of order: the leave for A arrives after B was entered. relatedTarget is the row's
    // container (still inside the panel), so React reports only "left A", not "entered B" again.
    fireEvent.pointerLeave(a, { relatedTarget: a.parentElement });

    const active = screen.getAllByTestId(/^ladder-row-/).filter((r) => r.classList.contains("active"));
    expect(active).toEqual([b]);
    expect(screen.getByTestId("details").textContent).toContain("Strike 106");
  });

  it("hover: same out-of-order sequence on the level toggles", async () => {
    renderApp(fakeService([build()]).service);
    await screen.findByTestId("price-chart");
    const a = screen.getByTestId("toggle-row-top_gex:100");
    const b = screen.getByTestId("toggle-row-call_wall");

    fireEvent.pointerEnter(a);
    fireEvent.pointerEnter(b);
    fireEvent.pointerLeave(a, { relatedTarget: a.parentElement });

    const active = screen.getAllByTestId(/^toggle-row-/).filter((r) => r.classList.contains("active"));
    expect(active).toEqual([b]);
    // No ladder row is highlighted at the same time.
    expect(screen.getAllByTestId(/^ladder-row-/).filter((r) => r.classList.contains("active"))).toEqual([]);
  });

  it("hover: leaving the whole panel clears it, and the pinned row comes back", async () => {
    const user = userEvent.setup();
    renderApp(fakeService([build()]).service);
    await screen.findByTestId("price-chart");
    const pinnedRow = screen.getByTestId("ladder-row-100");
    const other = screen.getByTestId("ladder-row-110");
    await user.click(pinnedRow);
    await user.unhover(pinnedRow);

    fireEvent.pointerEnter(other);
    const activeNow = () => screen.getAllByTestId(/^ladder-row-/).filter((r) => r.classList.contains("active"));
    expect(activeNow()).toEqual([other]);

    // Pointer leaves the ladder panel without a row-level leave (fast mouse).
    fireEvent.pointerLeave(screen.getByRole("region", { name: "Gamma ladder" }));
    expect(activeNow()).toEqual([pinnedRow]);
    expect(screen.getByTestId("details").textContent).toContain("pinned");
  });

  it("theme toggle in the header switches data-theme", async () => {
    const user = userEvent.setup();
    window.localStorage.removeItem("gex-theme");
    renderApp(fakeService([build()]).service);
    await screen.findByTestId("price-chart");
    const header = screen.getByRole("banner");
    await user.click(within(header).getByRole("button", { name: "Light" }));
    expect(document.documentElement.dataset.theme).toBe("light");
    await user.click(within(header).getByRole("button", { name: "Dark" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("ok basis: asks for futures candles and passes them, the theme and the profile flag to the chart", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem("gex-theme", "dark");
    const { marketData, getCandles } = fakeMarket();
    renderApp(fakeService([build()]).service, marketData);
    await waitFor(() => expect(screen.getByTestId("chart-candles").textContent).toBe("ES futures"));
    expect(getCandles).toHaveBeenCalledWith("SPX", "2026-12-02", "futures");
    const chart = screen.getByTestId("price-chart");
    expect(chart.dataset.theme).toBe("dark");
    expect(chart.dataset.profile).toBe("true");

    const profile = screen.getByTestId("series-profile") as HTMLInputElement;
    expect(profile.checked).toBe(true);
    await user.click(profile);
    expect(screen.getByTestId("price-chart").dataset.profile).toBe("false");

    await user.click(within(screen.getByRole("banner")).getByRole("button", { name: "Light" }));
    expect(screen.getByTestId("price-chart").dataset.theme).toBe("light");
    // Toggles and theme never refetch candles.
    expect(getCandles).toHaveBeenCalledTimes(1);
  });

  it("stale basis still uses the futures scale", async () => {
    const stale: BasisResult = { ...OK_BASIS, status: "stale", timestampSkewMinutes: 60 };
    const { marketData, getCandles } = fakeMarket();
    renderApp(fakeService([build({ basis: stale })]).service, marketData);
    await waitFor(() => expect(screen.getByTestId("chart-candles").textContent).toBe("ES futures"));
    expect(getCandles).toHaveBeenCalledWith("SPX", "2026-12-02", "futures");
  });

  it("shows a loading state until candles arrive, and passes null on to the chart", async () => {
    const { marketData, pending } = controlledMarket();
    renderApp(fakeService([build()]).service, marketData);
    await screen.findByTestId("candles-loading");
    expect(screen.queryByTestId("price-chart")).toBeNull();
    await waitFor(() => expect(pending.length).toBe(1));

    await act(async () => pending[0]!.resolve(null));
    expect(screen.queryByTestId("candles-loading")).toBeNull();
    expect(screen.getByTestId("chart-candles").textContent).toBe("none");
    expect(chartProps.last?.candles).toBeNull();
  });

  it("ignores a late candle response after the user switched dates", async () => {
    const user = userEvent.setup();
    const a = build({ tradingDate: "2026-12-02" });
    const b = build({ tradingDate: "2026-12-01", strikeOffset: 1 });
    const { marketData, pending } = controlledMarket();
    renderApp(fakeService([a, b]).service, marketData);
    await waitFor(() => expect(pending.length).toBe(1));
    expect(pending[0]!.args).toEqual(["SPX", "2026-12-02", "futures"]);

    await user.selectOptions(screen.getByLabelText("Trading date"), "2026-12-01");
    await waitFor(() => expect(pending.length).toBe(2));
    expect(pending[1]!.args).toEqual(["SPX", "2026-12-01", "futures"]);

    // The new date's candles arrive first, then the old date's late response.
    await act(async () => pending[1]!.resolve(toyCandles("SPX", "2026-12-01", "futures")));
    await act(async () => pending[0]!.resolve(toyCandles("SPX", "2026-12-02", "futures")));
    expect(chartProps.last?.candles?.tradingDate).toBe("2026-12-01");
    expect(chartProps.last?.result.metadata.tradingDate).toBe("2026-12-01");
  });

  it("a candle network failure shows a note and draws the levels without candles", async () => {
    const marketData: MarketDataService = { getCandles: async () => Promise.reject(new Error("offline")) };
    renderApp(fakeService([build()]).service, marketData);
    const note = await screen.findByTestId("candles-error");
    expect(note.textContent).toContain("offline");
    expect(screen.getByTestId("chart-candles").textContent).toBe("none");
    expect(line("call_wall")).not.toBeNull();
  });

  it("chart hover shows level details and a chart click pins the level", async () => {
    const user = userEvent.setup();
    renderApp(fakeService([build()]).service);
    await screen.findByTestId("price-chart");
    const wall = line("call_wall")!;
    await user.hover(wall);
    expect(screen.getByTestId("toggle-row-call_wall").classList.contains("active")).toBe(true);
    expect(screen.getByTestId("details").textContent).toContain("Call wall");
    await user.click(wall);
    await user.unhover(wall);
    expect(screen.getByTestId("details").textContent).toContain("pinned");
    expect(line("call_wall")!.classList.contains("active")).toBe(true);
  });
});
