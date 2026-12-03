// B7 QA: UI flows (test matrix rows 6 to 18). Runs against the real Python API.
import { expect, test, type Page } from "@playwright/test";
import { PALETTES } from "../src/ui/theme/palette";
import {
  SESSIONS,
  apiSnapshot,
  chartBox,
  lineIds,
  moveToPrice,
  openSession,
  readout,
  shot,
  waitReady,
  watchPage,
} from "./qa-helpers";

const SCHEMES = ["dark", "light"] as const;
/** Only API calls: a glob like ** /api/ ** would also block the /src/api/httpService.ts module. */
const isApi = (u: URL) => u.pathname.startsWith("/api/");

for (const scheme of SCHEMES) {
  test.describe(`${scheme} scheme`, () => {
    test.use({ colorScheme: scheme });

    // Row 6
    test(`load: synthetic banner, no console errors, no failed requests, fast (${scheme})`, async ({ page }) => {
      const watch = watchPage(page);
      const t0 = Date.now();
      await page.goto("/");
      await expect(page.getByTestId("status-ok")).toBeVisible();
      const firstResultMs = Date.now() - t0;
      await waitReady(page, "SPX", "2026-12-02");
      expect(firstResultMs).toBeLessThan(3000);
      await expect(page.locator("html")).toHaveAttribute("data-theme", scheme);
      const banner = page.getByTestId("synthetic-banner");
      await expect(banner).toContainText("SYNTHETIC DATA");
      await expect(banner).toContainText("Not market data");
      await expect(page.getByTestId("status-ok")).toContainText("SYNTHETIC");
      await page.screenshot({ path: shot(`load-spx-2026-12-02-${scheme}`) });
      expect(watch.errors).toEqual([]);
      expect(watch.failed).toEqual([]);
    });

    // Row 7
    test(`every session: status, ladder, lines, legend, warnings (${scheme})`, async ({ page, request }) => {
      const watch = watchPage(page);
      await page.goto("/");
      await waitReady(page);
      for (const s of SESSIONS) {
        await openSession(page, s);
        const api = await apiSnapshot(request, s.underlying, s.date);
        await expect(page.getByTestId("status-ok")).toContainText(api.metadata.snapshotTime);
        await expect(page.getByTestId("synthetic-banner")).toContainText("Not market data");

        // Ladder: strikes within 5% of spot, highest first.
        const spot = api.underlyingPrice;
        const expected = api.ladder
          .filter((r) => Math.abs(r.strike - spot) <= spot * 0.05)
          .map((r) => r.strike)
          .sort((a, b) => b - a);
        const rows = page.locator("[data-testid^=ladder-row-]");
        await expect(rows).toHaveCount(expected.length);
        const shown = (await rows.evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")))).map((t) =>
          Number(t!.replace("ladder-row-", "")),
        );
        expect(shown).toEqual(expected);

        // Price lines: one per level plus the reference line, never more than 13.
        const ids = await lineIds(page);
        expect(ids.length).toBeLessThanOrEqual(13);
        expect(ids.sort()).toEqual([...api.levels.map((l) => l.id), "__reference__"].sort());

        // Legend scale text.
        const legend = page.locator(".price-chart-legend");
        if (s.basis === "missing") {
          await expect(legend).toContainText(`${s.underlying} index, basis missing`);
          await expect(legend).not.toContainText("futures");
        } else {
          await expect(legend).toContainText(`${api.instrument} futures`);
          await expect(legend).toContainText(api.basis.futuresContract ?? "??");
        }

        // Warnings strip.
        const warnings = page.getByTestId("warnings");
        if (s.basis === "stale") {
          await expect(warnings).toContainText("differ by 60.0 minutes");
          await expect(warnings).toContainText("rejected");
          await page.screenshot({ path: shot(`stale-basis-spx-2026-12-01-${scheme}`) });
        } else if (s.basis === "missing") {
          await expect(warnings).toContainText("Basis missing: levels are on the NDX index scale, not NQ.");
          await page.screenshot({ path: shot(`missing-basis-ndx-2026-12-01-${scheme}`) });
        } else {
          await expect(warnings).toHaveCount(0);
        }
      }
      expect(watch.errors).toEqual([]);
      expect(watch.failed).toEqual([]);
    });

    // Row 8
    test(`toggles change only their own line, All/None, kept across dates, no network (${scheme})`, async ({ page, request }) => {
      await page.goto("/");
      await waitReady(page, "SPX", "2026-12-02");
      const api = await apiSnapshot(request, "SPX", "2026-12-02");
      const all = [...api.levels.map((l) => l.id), "__reference__"].sort();
      const requests: string[] = [];
      page.on("request", (r) => requests.push(r.url()));

      for (const level of api.levels) {
        const box = page.getByTestId(`toggle-${level.id}`);
        await box.click();
        await expect(box).not.toBeChecked();
        expect(await lineIds(page)).toEqual(all.filter((id) => id !== level.id));
        await box.click();
        await expect(box).toBeChecked();
        expect(await lineIds(page)).toEqual(all);
      }
      await page.getByRole("button", { name: "None", exact: true }).click();
      expect(await lineIds(page)).toEqual(["__reference__"]);
      await page.getByRole("button", { name: "All", exact: true }).click();
      expect(await lineIds(page)).toEqual(all);
      expect(requests).toEqual([]);

      // Hide two levels, switch date and back: state is kept.
      await page.getByTestId("toggle-gamma_flip").click();
      await page.getByTestId("toggle-top_gex:5990").click();
      await page.getByLabel("Trading date").selectOption("2026-12-01");
      await waitReady(page, "SPX", "2026-12-01");
      const ids1201 = await lineIds(page);
      expect(ids1201).not.toContain("gamma_flip");
      await expect(page.getByTestId("toggle-gamma_flip")).not.toBeChecked();
      await page.getByLabel("Trading date").selectOption("2026-12-02");
      await waitReady(page, "SPX", "2026-12-02");
      expect(await lineIds(page)).toEqual(all.filter((id) => id !== "gamma_flip" && id !== "top_gex:5990"));
      await expect(page.getByTestId("toggle-top_gex:5990")).not.toBeChecked();
    });

    // Row 9
    test(`hover: readout follows, one active level, cleared on leave, axis numbers readable (${scheme})`, async ({ page }) => {
      await page.goto("/");
      await waitReady(page, "SPX", "2026-12-02");
      const box = await chartBox(page);
      const x = box.x + box.width / 2;
      const chartHeightBefore = box.height;

      // Slow sweep down the cluster: the cursor price must fall monotonically (the scale must not jump
      // when a level becomes active), and at most one level is ever active.
      let last = Infinity;
      let activeSeen = 0;
      for (let y = box.y + box.height * 0.3; y < box.y + box.height * 0.75; y += 2) {
        await page.mouse.move(x, y);
        const p = await readout(page);
        expect(p, `readout at y=${y}`).not.toBeNull();
        expect(p!, `price must fall as y grows (y=${y})`).toBeLessThan(last);
        last = p!;
        const active = await page.locator(".toggle-list > li.active").count();
        expect(active).toBeLessThanOrEqual(1);
        if (active === 1) {
          activeSeen++;
          const id = await page.locator(".toggle-list > li.active").getAttribute("data-testid");
          await expect(page.getByTestId("details").locator("h2")).not.toHaveText("Details");
          expect(id).toMatch(/^toggle-row-/);
        }
      }
      expect(activeSeen).toBeGreaterThan(0);
      expect((await chartBox(page)).height).toBe(chartHeightBefore);

      // Fast sweep: big jumps, still one active at most and the readout keeps up.
      for (const f of [0.1, 0.9, 0.4, 0.6, 0.2, 0.5]) {
        await page.mouse.move(x, box.y + box.height * f, { steps: 1 });
        expect(await page.locator(".toggle-list > li.active").count()).toBeLessThanOrEqual(1);
        expect(await readout(page)).not.toBeNull();
      }

      // Hover near the clustered levels (ES 6,025 to 6,035) and take axis close-ups.
      for (const price of [6035, 6030.37, 6025]) {
        const y = await moveToPrice(page, price);
        await page.waitForTimeout(100);
        const clipTop = Math.max(box.y, y - 110);
        await page.screenshot({
          path: shot(`hover-axis-${String(price).replace(".", "_")}-${scheme}`),
          clip: { x: box.x + box.width - 240, y: clipTop, width: 240, height: 220 },
        });
      }
      await expect(page.locator(".toggle-list > li.active")).toHaveCount(1);
      // Open bug QA-3 evidence: a grey scale tick next to the lone #4 label (ES 5,935).
      const y4 = await moveToPrice(page, 5950);
      await page.screenshot({
        path: shot(`axis-tick-near-level-4-${scheme}`),
        clip: { x: box.x + box.width - 240, y: y4 - 60, width: 240, height: 120 },
      });

      // Leave the chart: nothing stays highlighted, readout cleared.
      await page.mouse.move(5, 880);
      await expect(page.locator(".toggle-list > li.active")).toHaveCount(0);
      await expect(page.getByTestId("cursor-readout")).toHaveText("");
      await expect(page.getByTestId("details").locator("h2")).toHaveText("Details");

      // Ladder and toggles: enter then leave.
      await page.getByTestId("ladder-row-6000").hover();
      await expect(page.getByTestId("ladder-row-6000")).toHaveClass(/active/);
      await page.getByTestId("ladder-row-6005").hover();
      await expect(page.locator(".ladder tbody tr.active")).toHaveCount(1);
      await page.mouse.move(700, 20);
      await expect(page.locator(".ladder tbody tr.active")).toHaveCount(0);
      await page.getByTestId("toggle-row-call_wall").hover();
      await expect(page.locator(".toggle-list > li.active")).toHaveCount(1);
      await page.mouse.move(700, 20);
      await expect(page.locator(".toggle-list > li.active")).toHaveCount(0);
      await expect(page.getByTestId("details").locator("h2")).toHaveText("Details");
    });

    // Row 10
    test(`pin a level on the chart and a ladder row; click again to release (${scheme})`, async ({ page }) => {
      await page.goto("/");
      await waitReady(page, "SPX", "2026-12-02");
      const details = page.getByTestId("details");
      // #4 (ES 5,935) stands alone, so the hover tolerance picks it without ambiguity.
      const y = await moveToPrice(page, 5935);
      await expect(page.getByTestId("toggle-row-top_gex:5900")).toHaveClass(/active/);
      const box = await chartBox(page);
      await page.mouse.click(box.x + box.width / 2, y);
      await page.mouse.move(5, 880);
      await expect(details).toContainText("pinned, click again to release");
      await expect(details.locator("h2")).not.toHaveText("Details");
      await expect(page.getByTestId("toggle-row-top_gex:5900")).toHaveClass(/active/);
      // A second click on the same spot within 500 ms is a double click for lightweight-charts, not a click.
      await page.waitForTimeout(600);
      await moveToPrice(page, 5935);
      await page.mouse.click(box.x + box.width / 2, y);
      await page.mouse.move(5, 880);
      await expect(details.locator("h2")).toHaveText("Details");
      await expect(page.locator(".toggle-list > li.active")).toHaveCount(0);

      await page.getByTestId("ladder-row-6100").click();
      await page.mouse.move(5, 880);
      await expect(details.locator("h2")).toHaveText("Strike 6,100.00");
      await expect(details).toContainText("pinned");
      await expect(page.getByTestId("ladder-row-6100")).toHaveClass(/active/);
      await page.getByTestId("ladder-row-6100").click();
      await page.mouse.move(5, 880);
      await expect(details.locator("h2")).toHaveText("Details");
    });

    // Row 12 (theme switch per scheme), row 18
    test(`methodology panel lists every field and labels the sign convention (${scheme})`, async ({ page, request }) => {
      await page.goto("/");
      await waitReady(page);
      const api = await apiSnapshot(request, "SPX", "2026-12-02");
      await page.getByRole("button", { name: "Methodology" }).click();
      const panel = page.getByTestId("methodology");
      for (const label of [
        "Trading date",
        "Snapshot time",
        "Data source",
        "Synthetic",
        "Formula / sign convention",
        "Units",
        "Ranking",
        "Call wall",
        "Gamma flip",
        "Flip grid",
        "Expirations",
        "Futures contract",
        "Basis",
        "Mapping time",
        "Basis skew",
        "Validation",
        "Computed at",
        "Warnings",
      ]) {
        await expect(panel.locator("dt", { hasText: new RegExp(`^${label.replace("/", "\\/")}$`) })).toHaveCount(1);
      }
      await expect(panel).toContainText(api.metadata.gexConvention);
      await expect(panel).toContainText("yes (not market data)");
      await expect(panel).toContainText("The sign convention above is a modelling assumption.");
      await expect(panel).toContainText("Open interest does not show actual dealer positions.");
      await page.screenshot({ path: shot(`methodology-${scheme}`) });
      await panel.getByRole("button", { name: "Close" }).click();
      await expect(panel).toHaveCount(0);
    });
  });
}

// Row 11
test("profile on/off, ladder Call/Put series, show all strikes", async ({ page, request }) => {
  await page.goto("/");
  await waitReady(page, "SPX", "2026-12-02");
  const api = await apiSnapshot(request, "SPX", "2026-12-02");
  const chart = page.locator(".price-chart-canvas");

  const withProfile = await chart.screenshot();
  await page.getByTestId("series-profile").click();
  await expect(page.getByTestId("series-profile")).not.toBeChecked();
  await page.waitForTimeout(100);
  const withoutProfile = await chart.screenshot();
  expect(withoutProfile.equals(withProfile)).toBe(false);
  await page.getByTestId("series-profile").click();
  await page.waitForTimeout(100);
  expect((await chart.screenshot()).equals(withProfile)).toBe(true);

  const rows = await page.locator("[data-testid^=ladder-row-]").count();
  await expect(page.locator(".bar-call")).toHaveCount(0);
  await page.getByTestId("series-call").click();
  await expect(page.locator(".bar-call")).toHaveCount(rows);
  await page.getByTestId("series-put").click();
  await expect(page.locator(".bar-put")).toHaveCount(rows);
  await page.getByTestId("series-call").click();
  await page.getByTestId("series-put").click();
  await expect(page.locator(".bar-call, .bar-put")).toHaveCount(0);

  await page.getByTestId("show-all-strikes").click();
  await expect(page.locator("[data-testid^=ladder-row-]")).toHaveCount(api.ladder.length);
  await page.getByTestId("show-all-strikes").click();
  await expect(page.locator("[data-testid^=ladder-row-]")).toHaveCount(rows);
});

// Row 12
test.describe("theme", () => {
  test("toggle switches and persists after reload", async ({ page }) => {
    await page.goto("/");
    await waitReady(page);
    await page.getByTestId("theme-light").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(page.getByTestId("theme-light")).toHaveAttribute("aria-pressed", "true");
    await page.reload();
    await waitReady(page);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.getByTestId("theme-dark").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  });

  for (const scheme of SCHEMES) {
    test(`first visit follows the OS setting (${scheme})`, async ({ browser }) => {
      const ctx = await browser.newContext({ colorScheme: scheme });
      const page = await ctx.newPage();
      await page.goto("/");
      await waitReady(page);
      await expect(page.locator("html")).toHaveAttribute("data-theme", scheme);
      expect(await page.evaluate(() => localStorage.getItem("gex-theme"))).toBeNull();
      await ctx.close();
    });
  }

  test("no flash of the wrong theme on reload", async ({ browser }) => {
    // OS says dark, the saved choice is light. Hold back the app script so we can look at the
    // page before React runs: it must already be light.
    const ctx = await browser.newContext({ colorScheme: "dark" });
    const page = await ctx.newPage();
    await page.goto("/");
    await waitReady(page);
    await page.getByTestId("theme-light").click();
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    await page.route("**/src/main.tsx*", async (route) => {
      await held;
      await route.continue();
    });
    await page.reload({ waitUntil: "commit" });
    await page.waitForSelector("html[data-theme]");
    const early = await page.evaluate(() => ({
      theme: document.documentElement.dataset.theme,
      bg: getComputedStyle(document.documentElement).backgroundColor,
      rootChildren: document.getElementById("root")?.childElementCount ?? -1,
    }));
    expect(early.rootChildren).toBe(0); // React has not rendered yet
    expect(early.theme).toBe("light");
    expect(early.bg).toBe("rgb(247, 247, 245)"); // PALETTES.light.bg
    release();
    await waitReady(page);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await ctx.close();
  });
});

// Row 13
async function candleColumns(page: Page): Promise<{ width: number; filled: number[] }> {
  // Fraction of pane columns, in 10 buckets, that contain a candle body pixel.
  const p = PALETTES[((await page.locator("html").getAttribute("data-theme")) ?? "dark") as "dark" | "light"];
  return page.evaluate(
    ([up, down]) => {
      const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
      const colors = [hex(up!), hex(down!)];
      const canvases = [...document.querySelectorAll<HTMLCanvasElement>(".price-chart-canvas canvas")];
      const pane = canvases.reduce((a, b) => (b.width * b.height > a.width * a.height ? b : a));
      const ctx = pane.getContext("2d")!;
      const { width, height } = pane;
      const data = ctx.getImageData(0, 0, width, height).data;
      const buckets = new Array<number>(10).fill(0);
      const totals = new Array<number>(10).fill(0);
      for (let x = 0; x < width; x++) {
        let hit = false;
        for (let y = 0; y < height && !hit; y++) {
          const i = (y * width + x) * 4;
          hit = colors.some((c) => data[i] === c[0] && data[i + 1] === c[1] && data[i + 2] === c[2]);
        }
        const b = Math.min(9, Math.floor((x / width) * 10));
        totals[b]!++;
        if (hit) buckets[b]!++;
      }
      return { width, filled: buckets.map((n, i) => n / totals[i]!) };
    },
    [p.candleUp, p.candleDown],
  );
}

test("resize 1280, 1440, 1920 and back: candles fill the width, no horizontal scroll at 1280", async ({ page }) => {
  await page.goto("/");
  await waitReady(page);
  // Only candles: hide the levels and the profile so their colours do not count.
  await page.getByRole("button", { name: "None", exact: true }).click();
  await page.getByTestId("series-profile").click();
  for (const width of [1280, 1440, 1920, 1440, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(250);
    const box = await chartBox(page);
    const area = await page.locator(".chart-area").boundingBox();
    expect(Math.abs(box.width - area!.width)).toBeLessThanOrEqual(1);
    const cols = await candleColumns(page);
    // Every tenth of the pane has candles except the last (price axis). A few gaps at session breaks are fine.
    for (const f of cols.filled.slice(0, 8)) expect(f).toBeGreaterThan(0.3);
    const scroll = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(scroll, `horizontal scroll at ${width}`).toBeLessThanOrEqual(0);
    if (width === 1920 || (width === 1280 && cols.width > 0)) {
      await page.screenshot({ path: shot(`resize-${width}`) });
    }
  }
});

// Row 14
test("keyboard: Tab reaches every control with a visible focus ring; Space toggles", async ({ page }) => {
  await page.goto("/");
  await waitReady(page);
  const reached: string[] = [];
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("Tab");
    const info = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const cs = getComputedStyle(el);
      const ring = (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) || cs.boxShadow !== "none";
      const id = el.getAttribute("data-testid") ?? el.getAttribute("aria-label") ?? el.textContent?.trim() ?? el.tagName;
      return { id, ring, focusVisible: el.matches(":focus-visible") };
    });
    if (!info) continue;
    expect(info.focusVisible, `${info.id} matches :focus-visible`).toBe(true);
    expect(info.ring, `${info.id} has a visible focus ring`).toBe(true);
    reached.push(info.id);
  }
  for (const want of [
    "SPX to ES",
    "NDX to NQ",
    "Trading date",
    "Methodology",
    "theme-light",
    "theme-dark",
    "toggle-gamma_flip",
    "toggle-call_wall",
    "toggle-top_gex:5990",
    "series-call",
    "series-put",
    "series-profile",
  ]) {
    expect(reached, `Tab reaches ${want}`).toContain(want);
  }

  await page.getByTestId("toggle-call_wall").focus();
  await page.keyboard.press("Space");
  await expect(page.getByTestId("toggle-call_wall")).not.toBeChecked();
  expect(await lineIds(page)).not.toContain("call_wall");
  await page.keyboard.press("Space");
  await expect(page.getByTestId("toggle-call_wall")).toBeChecked();
});

// Row 15
test("?mock=1 works with the backend stopped", async ({ page }) => {
  const watch = watchPage(page);
  await page.route(isApi, (route) => route.abort("connectionrefused"));
  await page.goto("/?mock=1");
  await waitReady(page);
  await expect(page.getByTestId("synthetic-banner")).toContainText("Not market data");
  expect((await lineIds(page)).length).toBeGreaterThan(1);
  // The mock has its own scenarios: NDX 12-02 has no futures, NDX 12-01 is a simulated load failure.
  await openSession(page, { underlying: "NDX", date: "2026-12-02" });
  await expect(page.locator(".price-chart-legend")).toContainText("NDX index, basis missing");
  await page.getByLabel("Trading date").selectOption("2026-12-01");
  await expect(page.getByTestId("error-state")).toContainText("LOAD_FAILED");
  expect(watch.failed.filter((f) => f.includes("/api/"))).toEqual([]);
  expect(watch.errors).toEqual([]);
});

// Row 16
for (const mode of ["connection refused", "Vite proxy 502"] as const) {
  test(`backend down (${mode}): message says the Python API on port 8000 is not running`, async ({ page }) => {
    await page.route(isApi, (route) =>
      mode === "connection refused" ? route.abort("connectionrefused") : route.fulfill({ status: 502, body: "" }),
    );
    await page.goto("/");
    const alert = page.getByRole("alert").filter({ hasText: "Could not load the snapshot list" });
    await expect(alert).toContainText("Python API on port 8000");
    await expect(alert).toContainText("not running");
    await expect(page.getByTestId("status-loading")).toHaveCount(0);
    if (mode === "connection refused") await page.screenshot({ path: shot("backend-down") });
  });
}

// Row 17
test("fast switching: the final screen matches the final selection", async ({ page, request }) => {
  // Earlier requests answer later than newer ones, so a stale response would win if it were not dropped.
  let n = 0;
  await page.route((u) => /^\/api\/(snapshots|candles)\//.test(u.pathname), async (route) => {
    const delay = Math.max(0, 600 - n++ * 60);
    await new Promise((r) => setTimeout(r, delay));
    await route.continue();
  });
  await page.goto("/");
  await waitReady(page);
  const seq: Array<[string, string | null]> = [
    ["NDX", null],
    ["SPX", "2026-12-01"],
    ["NDX", "2026-12-01"],
    ["SPX", null],
    ["NDX", "2026-12-02"],
    ["SPX", "2026-12-01"],
    ["NDX", null],
    ["NDX", "2026-12-01"],
  ];
  for (const [u, d] of seq) {
    await page.getByRole("button", { name: new RegExp(`^${u} to`) }).click();
    if (d) await page.getByLabel("Trading date").selectOption(d);
  }
  await waitReady(page, "NDX", "2026-12-01");
  await page.waitForTimeout(1200); // let every delayed response arrive
  const api = await apiSnapshot(request, "NDX", "2026-12-01");
  await expect(page.getByTestId("status-ok")).toContainText(api.metadata.snapshotTime);
  expect((await lineIds(page)).sort()).toEqual([...api.levels.map((l) => l.id), "__reference__"].sort());
  const legend = page.locator(".price-chart-legend");
  await expect(legend).toContainText("NDX index, basis missing");
  await expect(legend.locator("span").first()).toHaveText("NDX"); // candles symbol, not NQ or ES
  await expect(page.getByTestId("candles-error")).toHaveCount(0);
});

export {};
