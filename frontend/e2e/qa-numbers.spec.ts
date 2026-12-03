// B7 QA: numbers on screen against the API JSON (rows 19, 20), and the live API (rows 1, 5).
import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { API, SESSIONS, apiSnapshot, fmtPrice, moveToPrice, openSession, pick, waitReady } from "./qa-helpers";

// Independent formatter for GEX dollars (3 significant digits, B/M/K), written from the UI spec, not imported.
function gexText(v: number, signed = true): string {
  const a = Math.abs(v);
  const units: Array<[number, string]> = [
    [1e9, "B"],
    [1e6, "M"],
    [1e3, "K"],
  ];
  let body = `$${Math.round(a)}`;
  for (const [size, suffix] of units) {
    if (a >= size) {
      const x = a / size;
      body = `$${x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2)}${suffix}`;
      break;
    }
  }
  if (!signed || body === "$0") return body;
  return `${v < 0 ? "-" : "+"}${body}`;
}

// Row 19
for (const [i, s] of SESSIONS.entries()) {
  test(`ladder numbers match the API: ${s.underlying} ${s.date}`, async ({ page, request }) => {
    await page.goto("/");
    await waitReady(page);
    await openSession(page, s);
    const api = await apiSnapshot(request, s.underlying, s.date);
    const spot = api.underlyingPrice;
    const visible = api.ladder.filter((r) => Math.abs(r.strike - spot) <= spot * 0.05);
    const ranked = api.topLevels.map((t) => t.strike).filter((k) => visible.some((r) => r.strike === k));
    // 5 random strikes plus 2 ranked ones, so the rank column is checked too.
    const strikes = [...new Set([...pick(visible.map((r) => r.strike), 5, 1000 + i), ...ranked.slice(0, 2)])];
    for (const strike of strikes) {
      const r = api.ladder.find((x) => x.strike === strike)!;
      const cells = await page
        .getByTestId(`ladder-row-${strike}`)
        .locator("td")
        .evaluateAll((tds) => tds.map((td) => td.textContent?.trim() ?? ""));
      const [strikeTxt, mapped, rank, , net, call, put] = cells;
      expect(strikeTxt).toBe(fmtPrice(strike));
      expect(mapped).toBe(api.basis.basis === null ? "n/a" : fmtPrice(strike + api.basis.basis));
      const t = api.topLevels.find((x) => x.strike === strike);
      expect(rank).toBe(t ? String(t.rank) : "");
      expect(net).toBe(gexText(r.netGex));
      expect(call).toBe(gexText(r.callGex, false));
      expect(put).toBe(gexText(r.putGex, false));
      // Net = call - put, checked from the API numbers themselves.
      expect(Math.abs(r.callGex - r.putGex - r.netGex)).toBeLessThan(1e-3 * Math.max(1, Math.abs(r.netGex)));
    }
    // Level list: mapped price = strike + basis, or the index price when basis is missing.
    for (const level of api.levels) {
      const row = page.getByTestId(`toggle-row-${level.id}`);
      const price = api.basis.basis === null ? level.sourcePrice : level.sourcePrice + api.basis.basis;
      await expect(row).toContainText(fmtPrice(price));
      if (api.basis.basis === null) expect(level.mappedPrice).toBeNull();
      else expect(level.mappedPrice!).toBeCloseTo(level.sourcePrice + api.basis.basis, 6);
    }
  });
}

// Row 20
test("details panel matches the API for hovered and pinned levels and strikes", async ({ page, request }) => {
  for (const s of [SESSIONS[0], SESSIONS[3]]) {
    await page.goto("/");
    await waitReady(page);
    await openSession(page, s);
    const api = await apiSnapshot(request, s.underlying, s.date);
    const details = page.getByTestId("details");
    const value = (k: string) => details.locator(".meta-row", { has: page.locator("dt", { hasText: k }) }).locator("dd");

    for (const level of api.levels) {
      await page.getByTestId(`toggle-row-${level.id}`).hover();
      await expect(details.locator("h2")).toHaveText(level.label);
      await expect(value("Strike / source level")).toHaveText(`${api.underlying} ${fmtPrice(level.sourcePrice)}`);
      await expect(value("Mapped futures level")).toHaveText(
        level.mappedPrice === null ? "n/a (basis missing)" : `${api.instrument} ${fmtPrice(level.mappedPrice)}`,
      );
      await expect(value("Rank")).toHaveText(level.rank === undefined ? "n/a" : String(level.rank));
      await expect(value("Snapshot")).toHaveText(api.metadata.snapshotTime);
      if (level.kind === "top_gex") await expect(value("Exposure")).toHaveText(gexText(level.exposure!));
      if (level.kind === "call_wall") await expect(value("Exposure")).toHaveText(`${gexText(level.exposure!, false)} call GEX`);
      const basis = value("Basis");
      if (api.basis.basis === null) await expect(basis).toHaveText(`missing (no ${api.instrument} observation)`);
      else await expect(basis).toHaveText(`${fmtPrice(api.basis.basis)} ${api.basis.futuresContract}`);
    }

    // Pinned strike.
    const strike = api.topLevels.find((t) => t.rank === 1)!.strike;
    const r = api.ladder.find((x) => x.strike === strike)!;
    await page.getByTestId(`ladder-row-${strike}`).click();
    await page.mouse.move(5, 880);
    await expect(details).toContainText("pinned");
    await expect(value("Net GEX")).toHaveText(gexText(r.netGex));
    await expect(value("Rank")).toHaveText("1");
    await expect(value("Call GEX / OI")).toHaveText(
      `${gexText(r.callGex, false)} / ${new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(r.callOpenInterest)}`,
    );
    await page.getByTestId(`ladder-row-${strike}`).click();
  }

  // Hovered on the chart: the flip line of SPX 12-02 (ES 6,030.37).
  await page.goto("/");
  await waitReady(page, "SPX", "2026-12-02");
  const api = await apiSnapshot(request, "SPX", "2026-12-02");
  const flip = api.levels.find((l) => l.kind === "gamma_flip")!;
  // Clustered levels: step through a few pixels until the flip is the active one.
  let y = await moveToPrice(page, flip.mappedPrice!);
  for (let d = 0; d < 6; d++) {
    if ((await page.getByTestId("details").locator("h2").textContent()) === flip.label) break;
    y += d % 2 === 0 ? d + 1 : -(d + 1);
    await page.mouse.move(400, y);
  }
  await expect(page.getByTestId("details").locator("h2")).toHaveText(flip.label);
  await expect(page.getByTestId("details")).toContainText(`ES ${fmtPrice(flip.mappedPrice!)}`);
});

// Row 1 (live) and row 5
test("live API: scripts/smoke.sh passes against uvicorn", () => {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
  const out = execFileSync("bash", [`${root}/scripts/smoke.sh`, API], { encoding: "utf-8" });
  expect(out).toContain("Smoke test passed");
  expect(out).not.toContain("FAIL");
});

test("live API: 20 parallel requests all 200 with identical bodies", async ({ request }) => {
  const res = await Promise.all(
    Array.from({ length: 20 }, () => request.get(`${API}/api/snapshots/SPX/2026-12-02`)),
  );
  expect(res.map((r) => r.status())).toEqual(Array(20).fill(200));
  const bodies = await Promise.all(res.map((r) => r.json()));
  const strip = (b: { metadata: Record<string, unknown> }) => ({ ...b, metadata: { ...b.metadata, computedAt: null } });
  const first = JSON.stringify(strip(bodies[0]));
  for (const b of bodies) expect(JSON.stringify(strip(b))).toBe(first);
});

test("live API through the Vite proxy: lower-case, trailing slash, long date, encoded ..", async ({ request }) => {
  const get = (p: string) => request.get(p, { maxRedirects: 0 });
  expect((await get("/api/snapshots/spx/2026-12-02")).status()).toBe(422);
  expect((await get("/api/snapshots/SPX/2026-12-02/")).status()).toBe(307);
  expect((await request.get("/api/snapshots/SPX/2026-12-02/")).status()).toBe(200);
  expect((await get(`/api/snapshots/SPX/2026-12-02${"9".repeat(3000)}`)).status()).toBe(404);
  const dotdot = await get("/api/snapshots/SPX/%2E%2E%2F%2E%2E%2Fpyproject");
  expect(dotdot.status()).toBe(404);
  expect(await dotdot.text()).not.toContain("tool.ruff");
});
