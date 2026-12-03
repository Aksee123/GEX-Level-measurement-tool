// OWNER: B4.
//
// MOCK candles for UI development only. A seeded random walk, NOT market data.
// Bars are priced around the mock results in mockService.ts: the last close of
// the series equals the mock reference price on the requested scale.

import type { Candle, CandleSeries, MarketDataService, PriceScaleKind, Underlying } from "../../types";
import { createMockService } from "./mockService";

export const MOCK_CANDLE_SOURCE = "MOCK synthetic candles for UI development only. Not market data.";

const BAR_SECONDS = 5 * 60;
/** 09:30 to 16:00 New York time = 78 five-minute bars. */
const BARS_PER_SESSION = 78;
const SESSION_OPEN_MINUTES = 9 * 60 + 30;
const SESSIONS = 3;
/** Per-bar move as a fraction of price (toy value). */
const STEP_VOL = 0.0007;

/** Small deterministic PRNG (mulberry32). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Offset of New York from UTC in minutes on a date (e.g. -300 in winter). */
export function nyOffsetMinutes(utcMillis: number): number {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", timeZoneName: "shortOffset" })
    .formatToParts(new Date(utcMillis))
    .find((p) => p.type === "timeZoneName")?.value;
  const m = /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(parts ?? "");
  if (!m) return 0;
  const minutes = Number(m[2]) * 60 + Number(m[3] ?? 0);
  return m[1] === "-" ? -minutes : minutes;
}

/** The last `count` weekdays ending on (and including, if a weekday) tradingDate, oldest first. */
export function sessionDates(tradingDate: string, count: number): string[] {
  const out: string[] = [];
  const d = new Date(`${tradingDate}T12:00:00Z`);
  while (out.length < count) {
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) out.unshift(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return out;
}

/** UTC seconds of 09:30 New York time on a date. */
export function sessionOpenUtcSeconds(date: string): number {
  const noonUtc = Date.parse(`${date}T12:00:00Z`);
  const offset = nyOffsetMinutes(noonUtc);
  const midnightUtc = Date.parse(`${date}T00:00:00Z`) / 1000;
  return midnightUtc + (SESSION_OPEN_MINUTES - offset) * 60;
}

/** Deterministic toy bars whose final close equals lastClose. */
export function mockCandles(seedText: string, tradingDate: string, lastClose: number): Candle[] {
  const rand = mulberry32(hashString(seedText));
  const raw: Array<{ time: number; open: number; high: number; low: number; close: number }> = [];
  let price = 0;
  for (const date of sessionDates(tradingDate, SESSIONS)) {
    const open0 = sessionOpenUtcSeconds(date);
    // Small overnight gap.
    price += (rand() - 0.5) * STEP_VOL * 6;
    for (let i = 0; i < BARS_PER_SESSION; i++) {
      const open = price;
      const close = open + (rand() - 0.5) * 2 * STEP_VOL;
      const high = Math.max(open, close) + rand() * STEP_VOL * 0.6;
      const low = Math.min(open, close) - rand() * STEP_VOL * 0.6;
      raw.push({ time: open0 + i * BAR_SECONDS, open, high, low, close });
      price = close;
    }
  }
  // raw prices are relative log-ish moves around 0; scale so the last close hits lastClose.
  const last = raw[raw.length - 1]!.close;
  const toPrice = (x: number): number => Math.round(lastClose * (1 + x - last) * 100) / 100;
  return raw.map((b) => ({
    time: b.time,
    open: toPrice(b.open),
    high: toPrice(b.high),
    low: toPrice(b.low),
    close: b === raw[raw.length - 1] ? lastClose : toPrice(b.close),
  }));
}

export function createMockMarketData(): MarketDataService {
  const snapshots = createMockService({ delayMs: 0 });
  return {
    async getCandles(underlying: Underlying, tradingDate: string, scale: PriceScaleKind): Promise<CandleSeries | null> {
      const result = await snapshots.getSnapshotResult(underlying, tradingDate);
      if (result.status !== "ok") return null;
      const basis = result.basis.basis;
      if (scale === "futures" && basis === null) return null;
      const lastClose = scale === "futures" ? result.underlyingPrice + (basis ?? 0) : result.underlyingPrice;
      return {
        symbol: scale === "futures" ? result.instrument : result.underlying,
        scale,
        contract: scale === "futures" ? result.basis.futuresContract : null,
        tradingDate,
        interval: "5m",
        synthetic: true,
        source: MOCK_CANDLE_SOURCE,
        candles: mockCandles(`${underlying}|${tradingDate}|${scale}`, tradingDate, lastClose),
      };
    },
  };
}
