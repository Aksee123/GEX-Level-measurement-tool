// OWNER: B4. Dev-only preview of PriceChart on MOCK data:
// http://localhost:5173/chart-preview.html. Not part of the app build.

import { StrictMode, useEffect, useMemo, useState, type CSSProperties } from "react";
import { createRoot } from "react-dom/client";
import type { CandleSeries, SnapshotIndexEntry, SnapshotResult, ThemeName } from "../../types";
import { levelTag, usesFuturesScale } from "../levels";
import { createMockMarketData } from "../mock/mockCandles";
import { createMockService } from "../mock/mockService";
import { FONT_MONO, FONT_UI, PALETTES } from "../theme/palette";
import { isVisible, toggleOne, type Visibility } from "../visibility";
import { PriceChart } from "./PriceChart";

const service = createMockService({ delayMs: 0 });
const marketData = createMockMarketData();

function Preview() {
  const initialTheme = new URLSearchParams(window.location.search).get("theme") === "light" ? "light" : "dark";
  const [theme, setTheme] = useState<ThemeName>(initialTheme);
  const [entries, setEntries] = useState<SnapshotIndexEntry[]>([]);
  const [key, setKey] = useState("SPX|2026-12-02");
  const [result, setResult] = useState<SnapshotResult | null>(null);
  const [candles, setCandles] = useState<CandleSeries | null>(null);
  const [noCandles, setNoCandles] = useState(false);
  const [visibility, setVisibility] = useState<Visibility>({});
  const [showProfile, setShowProfile] = useState(true);
  const [hovered, setHovered] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const palette = PALETTES[theme];

  useEffect(() => {
    void service.listSnapshots().then(setEntries);
  }, []);

  useEffect(() => {
    const [u, d] = key.split("|") as ["SPX" | "NDX", string];
    let cancelled = false;
    void service.getSnapshotResult(u, d).then(async (r) => {
      const c =
        r.status === "ok" && !noCandles
          ? await marketData.getCandles(u, d, usesFuturesScale(r) ? "futures" : "index")
          : null;
      if (cancelled) return;
      setResult(r);
      setCandles(c);
    });
    return () => {
      cancelled = true;
    };
  }, [key, noCandles]);

  const page: CSSProperties = {
    minHeight: "100vh",
    background: palette.bg,
    color: palette.text,
    font: `13px ${FONT_UI}`,
    display: "flex",
    flexDirection: "column",
  };
  const bar: CSSProperties = {
    display: "flex",
    gap: 12,
    alignItems: "center",
    flexWrap: "wrap",
    padding: "8px 12px",
    borderBottom: `1px solid ${palette.border}`,
    background: palette.surface,
  };
  const banner: CSSProperties = {
    padding: "4px 12px",
    background: palette.syntheticBg,
    color: palette.syntheticText,
    font: `12px ${FONT_MONO}`,
  };

  const levels = useMemo(() => (result?.status === "ok" ? result.levels : []), [result]);

  return (
    <div style={page}>
      <div style={banner}>
        SYNTHETIC / MOCK DATA: dev preview of the price chart. Not market data. GEX sign is a modelling assumption.
      </div>
      <div style={bar}>
        <strong>PriceChart preview</strong>
        <select value={key} onChange={(e) => setKey(e.target.value)}>
          {entries.map((e) => (
            <option key={`${e.underlying}|${e.tradingDate}`} value={`${e.underlying}|${e.tradingDate}`}>
              {e.underlying} {e.tradingDate} ({e.note ?? ""})
            </option>
          ))}
        </select>
        <button onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>theme: {theme}</button>
        <label>
          <input type="checkbox" checked={showProfile} onChange={(e) => setShowProfile(e.target.checked)} /> profile
        </label>
        <label>
          <input type="checkbox" checked={noCandles} onChange={(e) => setNoCandles(e.target.checked)} /> no candles
        </label>
      </div>
      <div style={{ ...bar, gap: 6, fontFamily: FONT_MONO, fontSize: 12 }}>
        {levels.map((l) => (
          <label key={l.id}>
            <input
              type="checkbox"
              checked={isVisible(visibility, l.id)}
              onChange={() => setVisibility((v) => toggleOne(v, l.id))}
            />
            {levelTag(l)}
          </label>
        ))}
        <span style={{ marginLeft: "auto", color: palette.textMuted }}>
          hover: {hovered ?? "-"} | selected: {selected ?? "-"}
        </span>
      </div>
      <div style={{ height: "calc(100vh - 110px)", minHeight: 420, display: "flex" }}>
        {result?.status === "ok" ? (
          <PriceChart
            result={result}
            candles={candles}
            visibility={visibility}
            showProfile={showProfile}
            theme={theme}
            activeId={hovered ?? selected}
            onHover={setHovered}
            onSelect={setSelected}
          />
        ) : result?.status === "error" ? (
          <div style={{ padding: 16 }}>
            {result.error.code}: {result.error.message}
          </div>
        ) : (
          <div style={{ padding: 16 }}>Loading...</div>
        )}
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Preview />
  </StrictMode>,
);
