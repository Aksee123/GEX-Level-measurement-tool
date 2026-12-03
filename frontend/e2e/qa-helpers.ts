// B7 QA helpers shared by the qa-*.spec.ts files.
import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { SnapshotResultOk } from "../src/types";

export const API = "http://127.0.0.1:8000";
export const SHOTS = resolve(dirname(fileURLToPath(import.meta.url)), "../../docs/screenshots/qa");
mkdirSync(SHOTS, { recursive: true });

export const SESSIONS = [
  { underlying: "SPX", date: "2026-12-02", basis: "ok" },
  { underlying: "SPX", date: "2026-12-01", basis: "stale" },
  { underlying: "NDX", date: "2026-12-02", basis: "ok" },
  { underlying: "NDX", date: "2026-12-01", basis: "missing" },
] as const;
export type Session = (typeof SESSIONS)[number];

export function shot(name: string): string {
  return `${SHOTS}/${name}.png`;
}

export async function apiSnapshot(request: APIRequestContext, underlying: string, date: string): Promise<SnapshotResultOk> {
  const res = await request.get(`${API}/api/snapshots/${underlying}/${date}`);
  expect(res.status()).toBe(200);
  return (await res.json()) as SnapshotResultOk;
}

/** Ids drawn as price lines right now (data attribute written by PriceChart). */
export async function lineIds(page: Page): Promise<string[]> {
  const raw = (await page.locator(".price-chart-canvas").getAttribute("data-level-lines")) ?? "";
  return raw === "" ? [] : raw.split(",");
}

/** Waits until the snapshot and its candles are on screen. */
export async function waitReady(page: Page, underlying = "SPX", date?: string): Promise<void> {
  await expect(page.getByTestId("status-ok")).toBeVisible();
  if (date) await expect(page.getByLabel("Trading date")).toHaveValue(date);
  await expect(page.getByRole("button", { name: new RegExp(`^${underlying} to`) })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".price-chart-canvas")).toHaveAttribute("data-level-lines", /__reference__/);
  await expect(page.getByTestId("candles-loading")).toHaveCount(0);
  // One frame for lightweight-charts to paint.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

export async function openSession(page: Page, s: { underlying: string; date: string }): Promise<void> {
  await page.getByRole("button", { name: new RegExp(`^${s.underlying} to`) }).click();
  await page.getByLabel("Trading date").selectOption(s.date);
  await waitReady(page, s.underlying, s.date);
}

/** Console errors and failed requests for one page. */
export function watchPage(page: Page): { errors: string[]; failed: string[] } {
  const errors: string[] = [];
  const failed: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("requestfailed", (r) => failed.push(`${r.url()} ${r.failure()?.errorText ?? ""}`));
  page.on("response", (r) => {
    if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`);
  });
  return { errors, failed };
}

export async function chartBox(page: Page): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await page.locator(".price-chart-canvas").boundingBox();
  if (!box) throw new Error("chart has no box");
  return box;
}

/** Parses "Cursor 6,025.10" into 6025.1, or null when empty. */
export async function readout(page: Page): Promise<number | null> {
  const t = ((await page.getByTestId("cursor-readout").textContent()) ?? "").trim();
  if (t === "") return null;
  return Number(t.replace(/^Cursor\s+/, "").replace(/,/g, ""));
}

/** Moves the mouse to the y where the cursor price is closest to `price` (binary search on the readout). */
export async function moveToPrice(page: Page, price: number, xFraction = 0.5): Promise<number> {
  const box = await chartBox(page);
  const x = box.x + box.width * xFraction;
  let lo = box.y + 2;
  let hi = box.y + box.height - 40;
  for (let i = 0; i < 14 && hi - lo > 0.5; i++) {
    const mid = (lo + hi) / 2;
    await page.mouse.move(x, mid);
    const p = await readout(page);
    if (p === null) break;
    if (p > price) lo = mid;
    else hi = mid;
  }
  const y = (lo + hi) / 2;
  await page.mouse.move(x, y);
  return y;
}

export function fmtPrice(v: number): string {
  return new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
}

/** Deterministic "random" picks so a failing run can be repeated. */
export function pick<T>(items: readonly T[], n: number, seed: number): T[] {
  let s = seed >>> 0;
  const pool = [...items];
  const out: T[] = [];
  while (out.length < n && pool.length > 0) {
    s = (s * 1664525 + 1013904223) >>> 0;
    out.push(pool.splice(s % pool.length, 1)[0]!);
  }
  return out;
}
