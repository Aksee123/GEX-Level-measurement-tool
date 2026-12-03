// OWNER: B5 (UI shell); B6 wired the HTTP services and PriceChart in wave B.
// The UI only knows SnapshotService, MarketDataService and SnapshotResult.
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import type {
  CandleSeries,
  MarketDataService,
  PriceScaleKind,
  SnapshotIndexEntry,
  SnapshotResult,
  SnapshotService,
  Underlying,
} from "./types";
import { PriceChart } from "./ui/chart/PriceChart";
import { DataStatus } from "./ui/components/DataStatus";
import { DateSelector } from "./ui/components/DateSelector";
import { DetailsPanel } from "./ui/components/DetailsPanel";
import { GammaLadder } from "./ui/components/GammaLadder";
import { InstrumentSelector } from "./ui/components/InstrumentSelector";
import { LevelToggles, type SeriesVisibility } from "./ui/components/LevelToggles";
import { MethodologyPanel } from "./ui/components/MethodologyPanel";
import { ThemeToggle } from "./ui/components/ThemeToggle";
import { WarningStrip } from "./ui/components/WarningStrip";
import { sameFocus, type Focus } from "./ui/focus";
import { ThemeProvider, useTheme } from "./ui/theme/ThemeProvider";
import { setMany, toggleOne, type Visibility } from "./ui/visibility";

/** "<source>. Not market data." without repeating the phrase when the source already says it. */
export function bannerText(source: string): string {
  const s = source.trim().replace(/\.+$/, "");
  return /not market data/i.test(s) ? `${s}.` : `${s}. Not market data.`;
}

interface AppProps {
  service: SnapshotService;
  marketData: MarketDataService;
}

type Load = { state: "idle" } | { state: "loading" } | { state: "done"; result: SnapshotResult };

/** Candles for one (underlying, date, scale) key. A result for another key is stale and ignored. */
interface CandleLoad {
  key: string;
  candles: CandleSeries | null;
  error: string | null;
}

function candleKey(underlying: Underlying, tradingDate: string, scale: PriceScaleKind): string {
  return `${underlying}|${tradingDate}|${scale}`;
}

const chartArea: CSSProperties = { position: "relative", flex: "1 1 auto", minHeight: 480 };
const chartNote: CSSProperties = {
  position: "absolute",
  inset: 0,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  color: "var(--text-muted)",
  fontFamily: "var(--font-mono)",
  fontSize: 12,
};

const leftCol: CSSProperties = { display: "flex", flexDirection: "column", background: "var(--surface)", minWidth: 0 };
const candleError: CSSProperties = { position: "absolute", left: 8, bottom: 8, zIndex: 4 };

/** Theme provider around the whole shell, so every component can read the palette. */
export function App({ service, marketData }: AppProps) {
  return (
    <ThemeProvider>
      <AppShell service={service} marketData={marketData} />
    </ThemeProvider>
  );
}

function AppShell({ service, marketData }: AppProps) {
  const { theme } = useTheme();
  const [entries, setEntries] = useState<SnapshotIndexEntry[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [underlying, setUnderlying] = useState<Underlying>("SPX");
  const [date, setDate] = useState<string | null>(null);
  const [load, setLoad] = useState<Load>({ state: "idle" });
  const [visibility, setVisibility] = useState<Visibility>({});
  const [series, setSeries] = useState<SeriesVisibility>({ call: false, put: false });
  const [hover, setHover] = useState<Focus>(null);
  const [pinned, setPinned] = useState<Focus>(null);
  const [showMethodology, setShowMethodology] = useState(false);
  const [showProfile, setShowProfile] = useState(true);
  const [candleLoad, setCandleLoad] = useState<CandleLoad | null>(null);

  useEffect(() => {
    let alive = true;
    service.listSnapshots().then(
      (list) => alive && setEntries(list),
      (err: unknown) => alive && setListError(err instanceof Error ? err.message : String(err)),
    );
    return () => {
      alive = false;
    };
  }, [service]);

  const dates = useMemo(
    () =>
      (entries ?? [])
        .filter((e) => e.underlying === underlying)
        .sort((a, b) => b.tradingDate.localeCompare(a.tradingDate)),
    [entries, underlying],
  );
  const activeDate = dates.some((d) => d.tradingDate === date) ? date : (dates[0]?.tradingDate ?? null);
  const activeEntry = dates.find((d) => d.tradingDate === activeDate) ?? null;

  useEffect(() => {
    if (activeDate === null) {
      setLoad({ state: "idle" });
      return;
    }
    let alive = true;
    setLoad({ state: "loading" });
    service.getSnapshotResult(underlying, activeDate).then(
      (result) => alive && setLoad({ state: "done", result }),
      (err: unknown) =>
        alive &&
        setLoad({
          state: "done",
          result: {
            status: "error",
            underlying,
            tradingDate: activeDate,
            error: { code: "LOAD_FAILED", message: err instanceof Error ? err.message : String(err) },
          },
        }),
    );
    return () => {
      alive = false;
    };
  }, [service, underlying, activeDate]);

  const result = load.state === "done" ? load.result : null;
  const ok = result?.status === "ok" ? result : null;

  // Candles follow the loaded snapshot: futures scale when a basis exists (ok or stale), index otherwise.
  const candleUnderlying = ok?.underlying ?? null;
  const candleDate = ok?.metadata.tradingDate ?? null;
  const candleScale: PriceScaleKind = ok !== null && ok.basis.basis !== null ? "futures" : "index";
  const wantedKey =
    candleUnderlying !== null && candleDate !== null ? candleKey(candleUnderlying, candleDate, candleScale) : null;

  useEffect(() => {
    if (candleUnderlying === null || candleDate === null) return;
    const key = candleKey(candleUnderlying, candleDate, candleScale);
    let alive = true;
    marketData.getCandles(candleUnderlying, candleDate, candleScale).then(
      (candles) => alive && setCandleLoad({ key, candles, error: null }),
      (err: unknown) =>
        alive && setCandleLoad({ key, candles: null, error: err instanceof Error ? err.message : String(err) }),
    );
    // A response that arrives after the user moved on is dropped here and by the key check below.
    return () => {
      alive = false;
    };
  }, [marketData, candleUnderlying, candleDate, candleScale]);

  const candles = candleLoad !== null && candleLoad.key === wantedKey ? candleLoad : null;
  const focus = hover ?? pinned;
  const synthetic = ok ? ok.metadata.synthetic : (activeEntry?.synthetic ?? false);
  const sourceText = ok ? ok.metadata.dataSource : "flagged synthetic in the snapshot index";

  const changeUnderlying = (u: Underlying) => {
    setUnderlying(u);
    setDate(null);
    setHover(null);
    setPinned(null);
  };
  const changeDate = (d: string) => {
    setDate(d);
    setHover(null);
    setPinned(null);
  };
  const pin = (f: Focus) => setPinned((p) => (sameFocus(p, f) ? null : f));
  // Hover has one source of truth. Leaving a row clears it only if that row is still the hovered one,
  // so a late "leave A" that arrives after "enter B" cannot wipe out B. Leaving a panel clears it.
  const hoverStart = (f: Focus) => setHover(f);
  const hoverEnd = (f: Focus) => setHover((h) => (sameFocus(h, f) ? null : h));
  const hoverClear = () => setHover(null);
  const levelIds = ok ? ok.levels.map((l) => l.id) : [];

  return (
    <div className="app">
      <header className="header">
        <h1>GEX Levels</h1>
        <InstrumentSelector value={underlying} onChange={changeUnderlying} />
        {entries !== null ? <DateSelector entries={dates} value={activeDate} onChange={changeDate} /> : null}
        <DataStatus loading={entries === null && listError === null ? true : load.state === "loading"} result={result} />
        <button
          type="button"
          className="btn"
          aria-expanded={showMethodology}
          disabled={!ok}
          onClick={() => setShowMethodology((s) => !s)}
        >
          Methodology
        </button>
        <ThemeToggle />
      </header>

      {synthetic ? (
        <div className="synthetic-banner" data-testid="synthetic-banner">
          <strong>SYNTHETIC DATA</strong> {bannerText(sourceText)} Do not trade on it.
        </div>
      ) : null}

      {listError !== null ? (
        <div className="status status-error" role="alert">
          Could not load the snapshot list: {listError}
        </div>
      ) : null}

      {ok ? <WarningStrip result={ok} /> : null}
      {ok && showMethodology ? <MethodologyPanel result={ok} onClose={() => setShowMethodology(false)} /> : null}

      {result?.status === "error" ? (
        <div className="error-state" data-testid="error-state">
          <h2>Snapshot not available</h2>
          <p>
            <span className="badge badge-error">{result.error.code}</span> {result.error.message}
          </p>
          <p className="muted">
            {result.underlying} {result.tradingDate}. No levels are shown because there is no valid data.
          </p>
        </div>
      ) : null}

      {ok ? (
        <main className="workspace">
          <div className="left-col" style={leftCol}>
            <LevelToggles
              result={ok}
              visibility={visibility}
              onToggle={(id) => setVisibility((v) => toggleOne(v, id))}
              onAll={() => setVisibility((v) => setMany(v, levelIds, true))}
              onNone={() => setVisibility((v) => setMany(v, levelIds, false))}
              series={series}
              onSeries={setSeries}
              activeId={focus?.kind === "level" ? focus.id : null}
              onHoverStart={(id) => hoverStart({ kind: "level", id })}
              onHoverEnd={(id) => hoverEnd({ kind: "level", id })}
              onHoverClear={hoverClear}
            />
            <section className="panel" aria-label="Chart series">
              <h2>Chart series</h2>
              <label className="toggle-row">
                <input
                  type="checkbox"
                  checked={showProfile}
                  onChange={() => setShowProfile((v) => !v)}
                  data-testid="series-profile"
                />
                <span>GEX profile on chart</span>
              </label>
            </section>
          </div>
          <div className="center">
            <div className="chart-area" style={chartArea}>
              {candles === null ? (
                <div className="chart-loading" style={chartNote} data-testid="candles-loading" role="status">
                  Loading candles...
                </div>
              ) : (
                <PriceChart
                  result={ok}
                  candles={candles.candles}
                  visibility={visibility}
                  showProfile={showProfile}
                  theme={theme}
                  activeId={focus?.kind === "level" ? focus.id : null}
                  // The chart reports a leave as null: clear only a level hover, never a ladder hover.
                  onHover={(id) =>
                    id === null ? setHover((h) => (h?.kind === "level" ? null : h)) : hoverStart({ kind: "level", id })
                  }
                  onSelect={(id) => pin({ kind: "level", id })}
                />
              )}
              {candles?.error ? (
                <div className="status status-error" role="alert" data-testid="candles-error" style={candleError}>
                  Could not load candles: {candles.error}
                </div>
              ) : null}
            </div>
            <DetailsPanel result={ok} focus={focus} pinned={hover === null && pinned !== null} />
          </div>
          <GammaLadder
            result={ok}
            series={series}
            activeStrike={focus?.kind === "strike" ? focus.strike : null}
            onHoverStart={(s) => hoverStart({ kind: "strike", strike: s })}
            onHoverEnd={(s) => hoverEnd({ kind: "strike", strike: s })}
            onHoverClear={hoverClear}
            onSelect={(s) => pin({ kind: "strike", strike: s })}
          />
        </main>
      ) : null}

      {entries !== null && dates.length === 0 ? (
        <p className="empty-state" data-testid="empty-state">
          No snapshots listed for {underlying}.
        </p>
      ) : null}
    </div>
  );
}
