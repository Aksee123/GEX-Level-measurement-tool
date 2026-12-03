import { describe, expect, it } from "vitest";
import type { SnapshotResultOk } from "../../types";
import { createMockService, MOCK_SOURCE } from "./mockService";

async function ok(u: "SPX" | "NDX", d: string): Promise<SnapshotResultOk> {
  const r = await createMockService({ delayMs: 0 }).getSnapshotResult(u, d);
  if (r.status !== "ok") throw new Error(`expected ok for ${u} ${d}`);
  return r;
}

describe("createMockService", () => {
  it("lists every state, all labelled synthetic", async () => {
    const list = await createMockService({ delayMs: 0 }).listSnapshots();
    expect(list.map((e) => `${e.underlying} ${e.tradingDate}`).sort()).toEqual([
      "NDX 2026-12-01",
      "NDX 2026-12-02",
      "SPX 2026-11-30",
      "SPX 2026-12-01",
      "SPX 2026-12-02",
    ]);
    expect(list.every((e) => e.synthetic && (e.note ?? "").startsWith("MOCK"))).toBe(true);
  });

  it("normal SPX: about 60 strikes ascending, top 10, flip found, wall, basis ok", async () => {
    const r = await ok("SPX", "2026-12-02");
    expect(r.metadata.synthetic).toBe(true);
    expect(r.metadata.dataSource).toBe(MOCK_SOURCE);
    expect(r.ladder).toHaveLength(60);
    for (let i = 1; i < r.ladder.length; i++) expect(r.ladder[i]!.strike).toBeGreaterThan(r.ladder[i - 1]!.strike);
    expect(r.topLevels).toHaveLength(10);
    expect(r.gammaFlip.status).toBe("found");
    expect(r.callWall).not.toBeNull();
    expect(r.basis.status).toBe("ok");
    // additive basis: 6000 + 18.25
    const wall = r.levels.find((l) => l.id === "call_wall")!;
    expect(wall.mappedPrice).toBe(wall.sourcePrice + 18.25);
  });

  it("stale SPX has rejected rows; no-flip SPX has no flip level", async () => {
    const stale = await ok("SPX", "2026-12-01");
    expect(stale.basis.status).toBe("stale");
    expect(stale.validation.rejected).toBe(3);
    const noFlip = await ok("SPX", "2026-11-30");
    expect(noFlip.gammaFlip.status).toBe("none_in_range");
    expect(noFlip.levels.some((l) => l.kind === "gamma_flip")).toBe(false);
  });

  it("NDX missing basis has mappedPrice null everywhere", async () => {
    const r = await ok("NDX", "2026-12-02");
    expect(r.basis.status).toBe("missing");
    expect(r.levels.every((l) => l.mappedPrice === null)).toBe(true);
  });

  it("NDX error date returns LOAD_FAILED", async () => {
    const r = await createMockService({ delayMs: 0 }).getSnapshotResult("NDX", "2026-12-01");
    expect(r.status).toBe("error");
    if (r.status === "error") expect(r.error.code).toBe("LOAD_FAILED");
  });
});
