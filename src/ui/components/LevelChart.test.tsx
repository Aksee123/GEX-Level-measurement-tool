// @vitest-environment jsdom
// OWNER: S4 (UI). Label collision test added by S5 (wave 1 follow-up).
import { render } from "@testing-library/react";
import { DEFAULT_METHODOLOGY } from "../../config/methodology";
import { validateSnapshot } from "../../data/validation/validateSnapshot";
import { buildSnapshotResult } from "../../services/snapshotService";
import { LABEL_GAP, LevelChart, placeLabels } from "./LevelChart";

describe("placeLabels", () => {
  it("pushes overlapping labels apart by at least the gap", () => {
    const out = placeLabels(
      [
        { key: "a", y: 100 },
        { key: "b", y: 101 },
        { key: "c", y: 102 },
      ],
      15,
      0,
      1000,
    );
    // Greedy: 100, then max(101, 115) = 115, then max(102, 130) = 130.
    expect([out.get("a"), out.get("b"), out.get("c")]).toEqual([100, 115, 130]);
  });

  it("pulls the group back up when it would leave the plot", () => {
    const out = placeLabels(
      [
        { key: "a", y: 195 },
        { key: "b", y: 196 },
      ],
      15,
      0,
      200,
    );
    // Greedy gives 195, 210; 210 > 200 so b = 200 and a = min(195, 200 - 15) = 185.
    expect(out.get("b")).toBe(200);
    expect(out.get("a")).toBe(185);
  });

  it("leaves labels that do not collide where they are", () => {
    const out = placeLabels(
      [
        { key: "a", y: 50 },
        { key: "b", y: 300 },
      ],
      15,
      0,
      1000,
    );
    expect(out.get("a")).toBe(50);
    expect(out.get("b")).toBe(300);
  });
});

describe("LevelChart labels", () => {
  it("two levels 1 point apart get label y positions at least one label height apart", () => {
    // Two put strikes 1 point apart, both top levels. No IV, so no flip; no calls, so no wall.
    const outcome = validateSnapshot({
      schemaVersion: 1,
      synthetic: true,
      source: "SYNTHETIC unit test",
      underlying: "SPX",
      tradingDate: "2026-12-02",
      snapshotTime: "2026-12-02T16:00:00-05:00",
      underlyingPrice: 6000,
      riskFreeRate: 0.04,
      dividendYield: 0.013,
      defaultMultiplier: 100,
      futures: null,
      options: [
        { expiration: "2026-12-18", optionType: "put", strike: 6000, openInterest: 10, gamma: 0.001 },
        { expiration: "2026-12-18", optionType: "put", strike: 6001, openInterest: 20, gamma: 0.001 },
      ],
    });
    if (!outcome.ok) throw new Error(outcome.message);
    const result = buildSnapshotResult(outcome.snapshot, DEFAULT_METHODOLOGY, "2026-12-03T00:00:00Z");
    expect(result.levels.map((l) => l.id)).toEqual(["top_gex:6000", "top_gex:6001"]);

    const { getByTestId, getAllByTestId } = render(
      <LevelChart result={result} visibility={{}} activeId={null} onHover={() => {}} onSelect={() => {}} />,
    );
    const labelY = (id: string) => Number(getByTestId(`level-label-${id}`).querySelector(".lvl-label")!.getAttribute("y"));
    const lineY = (id: string) => Number(getByTestId(`level-line-${id}`).querySelector("line.lvl")!.getAttribute("y1"));
    const a = labelY("top_gex:6000");
    const b = labelY("top_gex:6001");
    expect(Math.abs(a - b)).toBeGreaterThanOrEqual(LABEL_GAP);
    // Lines stay at their true price: 1 point apart is less than a label height apart.
    expect(Math.abs(lineY("top_gex:6000") - lineY("top_gex:6001"))).toBeLessThan(LABEL_GAP);
    // At least one label moved, so at least one leader is drawn.
    expect(getAllByTestId("leader").length).toBeGreaterThan(0);

    // The reference close (6000) label is clear of both level labels.
    const refY = Number(getByTestId("reference-close").querySelector(".ref-text")!.getAttribute("y"));
    expect(Math.abs(refY - a)).toBeGreaterThanOrEqual(LABEL_GAP);
    expect(Math.abs(refY - b)).toBeGreaterThanOrEqual(LABEL_GAP);
  });
});
