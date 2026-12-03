// OWNER: S5 (integration). End-to-end: real fixtures -> real service -> SnapshotResult.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_METHODOLOGY } from "../../src/config/methodology";
import type { FetchFn } from "../../src/data/adapters/fixtureSource";
import { validateSnapshot } from "../../src/data/validation/validateSnapshot";
import { timeToExpiryYears } from "../../src/gex/blackScholes";
import { buildSnapshotResult, createSnapshotService } from "../../src/services/snapshotService";
import type { SnapshotIndexEntry, SnapshotResult, SnapshotResultOk } from "../../src/types";

const PUBLIC = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..", "public");
const cfg = DEFAULT_METHODOLOGY;

/** Serves files from public/ like a static web server. */
const fsFetch: FetchFn = async (path) => {
  try {
    const text = readFileSync(join(PUBLIC, path), "utf8");
    return { ok: true, status: 200, json: async () => JSON.parse(text) as unknown };
  } catch {
    return { ok: false, status: 404, json: async () => null };
  }
};

const INDEX = JSON.parse(readFileSync(join(PUBLIC, "fixtures", "index.json"), "utf8")) as SnapshotIndexEntry[];
const service = createSnapshotService(cfg, fsFetch);

function readRaw(entry: SnapshotIndexEntry): Record<string, unknown> {
  return JSON.parse(readFileSync(join(PUBLIC, entry.path), "utf8")) as Record<string, unknown>;
}

async function okResult(entry: SnapshotIndexEntry): Promise<SnapshotResultOk> {
  const r = await service.getSnapshotResult(entry.underlying, entry.tradingDate);
  if (r.status !== "ok") throw new Error(`${entry.path}: ${r.error.code} ${r.error.message}`);
  return r;
}

function relClose(a: number, b: number, rel: number): boolean {
  return Math.abs(a - b) <= rel * Math.max(Math.abs(a), Math.abs(b), 1);
}

describe("fixture index", () => {
  it("lists four synthetic snapshots", async () => {
    const list = await service.listSnapshots();
    expect(list).toHaveLength(4);
    expect(list.every((e) => e.synthetic)).toBe(true);
  });
});

describe.each(INDEX.map((e) => [`${e.underlying} ${e.tradingDate}`, e] as const))("%s end to end", (_name, entry) => {
  it("returns ok and is labelled synthetic", async () => {
    const r = await okResult(entry);
    expect(r.metadata.synthetic).toBe(true);
    expect(r.metadata.dataSource).toMatch(/synthetic/i);
    expect(r.metadata.warnings.some((w) => w.startsWith("SYNTHETIC DATA"))).toBe(true);
    expect(r.instrument).toBe(entry.underlying === "SPX" ? "ES" : "NQ");
  });

  it("has an ascending ladder and at most topN + 2 levels", async () => {
    const r = await okResult(entry);
    for (let i = 1; i < r.ladder.length; i++) expect(r.ladder[i]!.strike).toBeGreaterThan(r.ladder[i - 1]!.strike);
    expect(r.levels.length).toBeLessThanOrEqual(cfg.ranking.topN + 2);
    for (let i = 1; i < r.levels.length; i++) {
      expect(r.levels[i]!.sourcePrice).toBeGreaterThanOrEqual(r.levels[i - 1]!.sourcePrice);
    }
    expect(new Set(r.levels.map((l) => l.id)).size).toBe(r.levels.length);
  });

  it("keeps the sign of top levels and ranks 1..N with no gaps", async () => {
    const r = await okResult(entry);
    const top = r.levels.filter((l) => l.kind === "top_gex");
    expect(top).toHaveLength(r.topLevels.length);
    expect(top.map((l) => l.rank).sort((a, b) => a! - b!)).toEqual(r.topLevels.map((_, i) => i + 1));
    for (const l of top) {
      const row = r.ladder.find((s) => s.strike === l.sourcePrice)!;
      expect(l.exposure).toBe(row.netGex);
      expect(Math.sign(l.exposure!)).toBe(Math.sign(row.callGex - row.putGex));
      expect(l.id).toBe(`top_gex:${l.sourcePrice}`);
    }
  });

  it("maps every level with the basis, or not at all when it is missing", async () => {
    const r = await okResult(entry);
    for (const l of r.levels) {
      if (r.basis.status === "missing") expect(l.mappedPrice).toBeNull();
      else expect(l.mappedPrice).toBe(l.sourcePrice + r.basis.basis!);
    }
  });

  it("puts the selected flip inside the grid", async () => {
    const r = await okResult(entry);
    if (r.gammaFlip.status === "found") {
      const s = r.gammaFlip.selected!;
      expect(s).toBeGreaterThanOrEqual(r.gammaFlip.grid.min);
      expect(s).toBeLessThanOrEqual(r.gammaFlip.grid.max);
      expect(r.levels.find((l) => l.id === "gamma_flip")?.sourcePrice).toBe(s);
    } else {
      expect(r.levels.some((l) => l.id === "gamma_flip")).toBe(false);
    }
  });

  it("static ladder (S2) and BS reprice at spot (S3) agree", async () => {
    const r = await okResult(entry);
    const outcome = validateSnapshot(readRaw(entry));
    if (!outcome.ok) throw new Error("fixture failed validation");
    const { records, meta } = outcome.snapshot;
    // Contribution of the records the reprice excludes (same rule as the flip: no IV or too close to expiry).
    let excluded = 0;
    let excludedCount = 0;
    for (const rec of records) {
      const T = timeToExpiryYears(meta.snapshotTime, rec.expiration, cfg.expiryTimeET);
      const usable = rec.impliedVolatility !== undefined && rec.impliedVolatility > 0 && T >= cfg.gammaFlip.minTimeToExpiryYears;
      if (usable) continue;
      excludedCount++;
      const mag = rec.gamma * rec.openInterest * rec.multiplier * rec.underlyingPrice ** 2 * 0.01;
      excluded += rec.optionType === "call" ? mag : -mag;
    }
    expect(excludedCount).toBe(r.gammaFlip.excludedRecords);

    const atSpot = r.gammaFlip.profile.find((p) => p.price === r.underlyingPrice);
    expect(atSpot).toBeDefined();
    const ladderSum = r.ladder.reduce((s, row) => s + row.netGex, 0);
    expect(relClose(atSpot!.netGex, ladderSum - excluded, 1e-6)).toBe(true);
  });

  it("ladder total matches an independent sum over the raw JSON rows", async () => {
    const r = await okResult(entry);
    const raw = readRaw(entry);
    // Rows rejected by validation carry an error issue with their index.
    const rejected = new Set(r.validation.issues.filter((i) => i.severity === "error" && i.index !== null).map((i) => i.index));
    const S = raw.underlyingPrice as number;
    const defaultMult = raw.defaultMultiplier as number;
    let total = 0;
    (raw.options as Record<string, unknown>[]).forEach((row, i) => {
      if (rejected.has(i)) return;
      const mult = typeof row.multiplier === "number" ? row.multiplier : defaultMult;
      const dollars = (row.gamma as number) * (row.openInterest as number) * mult * S * S * 0.01;
      const type = String(row.optionType).toLowerCase();
      total += type === "call" || type === "c" ? dollars : -dollars;
    });
    const ladderSum = r.ladder.reduce((s, row) => s + row.netGex, 0);
    expect(relClose(ladderSum, total, 1e-9)).toBe(true);
  });

  it("is deterministic apart from computedAt", async () => {
    const a = await okResult(entry);
    const b = await okResult(entry);
    a.metadata.computedAt = b.metadata.computedAt = "x";
    expect(a).toEqual(b);
  });
});

describe("scenarios", () => {
  it("SPX 2026-12-01: 6 rejected rows and a stale basis", async () => {
    const r = await service.getSnapshotResult("SPX", "2026-12-01");
    if (r.status !== "ok") throw new Error(r.error.message);
    expect(r.validation.rejected).toBe(6);
    expect(r.basis.status).toBe("stale");
    expect(r.metadata.warnings.some((w) => w.startsWith("6 of "))).toBe(true);
    // Stale still maps, with the basis kept: 6035 - 6000 = 35.
    expect(r.basis.basis).toBe(35);
  });

  it("NDX 2026-12-01: basis missing, no mapped prices, no futures metadata", async () => {
    const r = await service.getSnapshotResult("NDX", "2026-12-01");
    if (r.status !== "ok") throw new Error(r.error.message);
    expect(r.basis.status).toBe("missing");
    expect(r.levels.every((l) => l.mappedPrice === null)).toBe(true);
    expect(r.metadata.futuresBasis).toBeUndefined();
  });
});

describe("error paths never throw", () => {
  const expectError = (r: SnapshotResult, code: string) => {
    expect(r.status).toBe("error");
    if (r.status === "error") expect(r.error.code).toBe(code);
  };

  it("unknown date is NOT_FOUND", async () => {
    expectError(await service.getSnapshotResult("SPX", "1999-01-01"), "NOT_FOUND");
  });

  it("unsupported underlying is UNSUPPORTED_SYMBOL", async () => {
    // Simulates an untyped caller (e.g. a URL parameter).
    expectError(await service.getSnapshotResult("RUT" as unknown as "SPX", "2026-12-02"), "UNSUPPORTED_SYMBOL");
  });

  it("a fetch that throws is LOAD_FAILED", async () => {
    const broken = createSnapshotService(cfg, async () => {
      throw new Error("network down");
    });
    expectError(await broken.getSnapshotResult("SPX", "2026-12-02"), "LOAD_FAILED");
  });

  it("an invalid snapshot file is INVALID_SNAPSHOT", async () => {
    const bad: FetchFn = async (path) =>
      path.endsWith("index.json") ? fsFetch(path) : { ok: true, status: 200, json: async () => ({ schemaVersion: 2 }) };
    expectError(await createSnapshotService(cfg, bad).getSnapshotResult("SPX", "2026-12-02"), "INVALID_SNAPSHOT");
  });

  it("a file with zero valid rows is NO_VALID_RECORDS", async () => {
    const empty: FetchFn = async (path) => {
      if (path.endsWith("index.json")) return fsFetch(path);
      const raw = readRaw(INDEX[0]!);
      return { ok: true, status: 200, json: async () => ({ ...raw, options: [{ strike: -1 }] }) };
    };
    expectError(await createSnapshotService(cfg, empty).getSnapshotResult("SPX", "2026-12-02"), "NO_VALID_RECORDS");
  });

  it("an unexpected exception inside the engine is LOAD_FAILED, not a throw", async () => {
    const weird: FetchFn = async (path) => {
      if (path.endsWith("index.json")) return fsFetch(path);
      return {
        ok: true,
        status: 200,
        json: async () => {
          throw new TypeError("boom");
        },
      };
    };
    expectError(await createSnapshotService(cfg, weird).getSnapshotResult("SPX", "2026-12-02"), "LOAD_FAILED");
  });
});

describe("buildSnapshotResult", () => {
  it("omits flip and wall when there is nothing to show, and stays pure", () => {
    const outcome = validateSnapshot({
      ...readRaw(INDEX[0]!),
      futures: null,
      // One put with zero IV: no call wall candidate, flip unavailable.
      options: [{ expiration: "2026-12-18", optionType: "put", strike: 6000, openInterest: 10, gamma: 0.001 }],
    });
    if (!outcome.ok) throw new Error(outcome.message);
    const r = buildSnapshotResult(outcome.snapshot, cfg, "2026-12-03T00:00:00Z");
    expect(r.metadata.computedAt).toBe("2026-12-03T00:00:00Z");
    expect(r.gammaFlip.status).toBe("unavailable");
    expect(r.levels.some((l) => l.kind === "gamma_flip")).toBe(false);
    expect(r.callWall).toBeNull();
    expect(r.levels.some((l) => l.kind === "call_wall")).toBe(false);
    expect(r.basis.status).toBe("missing");
    // One put at 6000: net = -(0.001 * 10 * 100 * 6000^2 * 0.01) = -360,000.
    expect(r.levels.find((l) => l.id === "top_gex:6000")?.exposure).toBeCloseTo(-360_000, 6);
    expect(r.levels.find((l) => l.id === "top_gex:6000")?.label).toBe("#1 6000");
    expect(r.metadata.warnings.some((w) => w.startsWith("Gamma flip unavailable"))).toBe(true);
  });
});
