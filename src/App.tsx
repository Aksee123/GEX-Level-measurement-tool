// OWNER: S4 (UI). The UI only knows SnapshotService and SnapshotResult.
import { useEffect, useMemo, useState } from "react";
import type { SnapshotIndexEntry, SnapshotResult, SnapshotService, Underlying } from "./types";
import { DataStatus } from "./ui/components/DataStatus";
import { DateSelector } from "./ui/components/DateSelector";
import { DetailsPanel } from "./ui/components/DetailsPanel";
import { GammaLadder } from "./ui/components/GammaLadder";
import { InstrumentSelector } from "./ui/components/InstrumentSelector";
import { LevelChart } from "./ui/components/LevelChart";
import { LevelToggles, type SeriesVisibility } from "./ui/components/LevelToggles";
import { MethodologyPanel } from "./ui/components/MethodologyPanel";
import { WarningStrip } from "./ui/components/WarningStrip";
import { sameFocus, type Focus } from "./ui/focus";
import { setMany, toggleOne, type Visibility } from "./ui/visibility";

/** "<source>. Not market data." without repeating the phrase when the source already says it. */
export function bannerText(source: string): string {
  const s = source.trim().replace(/\.+$/, "");
  return /not market data/i.test(s) ? `${s}.` : `${s}. Not market data.`;
}

interface AppProps {
  service: SnapshotService;
}

type Load = { state: "idle" } | { state: "loading" } | { state: "done"; result: SnapshotResult };

export function App({ service }: AppProps) {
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
  const levelIds = ok ? ok.levels.map((l) => l.id) : [];

  return (
    <div className="app">
      <header className="header">
        <h1>GEX levels</h1>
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
      </header>

      {synthetic ? (
        <div className="synthetic-banner" data-testid="synthetic-banner">
          SYNTHETIC DATA: {bannerText(sourceText)} Do not trade on it.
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
          <LevelToggles
            result={ok}
            visibility={visibility}
            onToggle={(id) => setVisibility((v) => toggleOne(v, id))}
            onAll={() => setVisibility((v) => setMany(v, levelIds, true))}
            onNone={() => setVisibility((v) => setMany(v, levelIds, false))}
            series={series}
            onSeries={setSeries}
            onHover={(id) => setHover(id === null ? null : { kind: "level", id })}
          />
          <div className="center">
            <LevelChart
              result={ok}
              visibility={visibility}
              activeId={focus?.kind === "level" ? focus.id : null}
              onHover={(id) => setHover(id === null ? null : { kind: "level", id })}
              onSelect={(id) => pin({ kind: "level", id })}
            />
            <DetailsPanel result={ok} focus={focus} pinned={hover === null && pinned !== null} />
          </div>
          <GammaLadder
            result={ok}
            series={series}
            activeStrike={focus?.kind === "strike" ? focus.strike : null}
            onHover={(s) => setHover(s === null ? null : { kind: "strike", strike: s })}
            onSelect={(s) => pin({ kind: "strike", strike: s })}
          />
        </main>
      ) : null}

      {entries !== null && dates.length === 0 ? (
        <p className="empty-state">No snapshots listed for {underlying}.</p>
      ) : null}
    </div>
  );
}
