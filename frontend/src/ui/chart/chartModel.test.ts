import { describe, expect, it } from "vitest";
import type { GexLevel, StrikeExposure } from "../../types";
import { PALETTES } from "../theme/palette";
import {
  DEFAULT_PROFILE_GEOMETRY,
  REFERENCE_LINE_ID,
  autoscaleRange,
  diffLines,
  formatNyTick,
  formatNyTime,
  levelLineSpecs,
  levelTitle,
  nearestLevel,
  labelBands,
  profileBars,
  ticksUnderLabels,
  referenceLineSpec,
  sessionWhitespaceTimes,
  type LineSpec,
} from "./chartModel";
import { toyResult } from "./chartTestData";

const dark = PALETTES.dark;

describe("levelTitle", () => {
  const base: GexLevel = {
    id: "x",
    kind: "top_gex",
    label: "x",
    sourceUnderlying: "SPX",
    mappedInstrument: "ES",
    sourcePrice: 6000,
    mappedPrice: null,
    exposure: 8.2e9,
    rank: 1,
  };
  it("formats top levels as rank and signed GEX", () => {
    expect(levelTitle(base)).toBe("#1 +$8.20B");
    expect(levelTitle({ ...base, exposure: -4.5e8, rank: 3 })).toBe("#3 -$450M");
  });
  it("names the flip and the wall", () => {
    expect(levelTitle({ ...base, kind: "gamma_flip", exposure: null })).toBe("FLIP");
    expect(levelTitle({ ...base, kind: "call_wall" })).toBe("CALL WALL");
  });
});

describe("levelLineSpecs", () => {
  it("draws visible levels on the futures scale with the right style", () => {
    const specs = levelLineSpecs(toyResult(10), { "top_gex:100": false }, dark, "gamma_flip");
    expect(specs).toEqual([
      { id: "top_gex:106", price: 116, color: dark.positive, lineWidth: 1, dash: "solid", title: "#1 +$4.00M", hoverable: true },
      { id: "gamma_flip", price: 113.5, color: dark.flip, lineWidth: 2, dash: "dashed", title: "FLIP", hoverable: true },
      { id: "call_wall", price: 130, color: dark.wall, lineWidth: 2, dash: "solid", title: "CALL WALL", hoverable: true },
    ]);
  });

  it("colours negative levels and uses the index scale when basis is missing", () => {
    const specs = levelLineSpecs(toyResult(null), {}, dark, null);
    const neg = specs.find((s) => s.id === "top_gex:100");
    expect(neg).toMatchObject({ price: 100, color: dark.negative, lineWidth: 1, title: "#2 -$2.00M" });
    expect(specs.find((s) => s.id === "gamma_flip")?.lineWidth).toBe(1);
  });

  it("reference line sits at index price plus basis", () => {
    expect(referenceLineSpec(toyResult(10), dark)).toMatchObject({
      id: REFERENCE_LINE_ID,
      price: 115,
      dash: "dotted",
      title: "REF",
      hoverable: false,
    });
    expect(referenceLineSpec(toyResult(null), dark).price).toBe(105);
  });
});

describe("diffLines", () => {
  const spec = (id: string, color = "#fff"): LineSpec => ({
    id,
    price: 1,
    color,
    lineWidth: 1,
    dash: "solid",
    title: id,
    hoverable: true,
  });

  it("adds new ids, removes missing ids, updates changed ones", () => {
    const prev = new Map([
      ["a", spec("a")],
      ["b", spec("b")],
    ]);
    const diff = diffLines(prev, [spec("a"), spec("b", "#000"), spec("c")]);
    expect(diff.add.map((s) => s.id)).toEqual(["c"]);
    expect(diff.update.map((s) => s.id)).toEqual(["b"]);
    expect(diff.remove).toEqual([]);
  });

  it("hiding one level removes exactly that one and touches nothing else", () => {
    const prev = new Map([
      ["a", spec("a")],
      ["b", spec("b")],
    ]);
    expect(diffLines(prev, [spec("a")])).toEqual({ add: [], update: [], remove: ["b"] });
  });
});

describe("profileBars", () => {
  // priceToY = 200 - price, basis 5: strike 100 -> price 105 -> y 95; strike 110 -> 115 -> y 85.
  const ladder: StrikeExposure[] = [
    { strike: 100, callGex: 0, putGex: 50, netGex: -50, totalAbsoluteGex: 50, callOpenInterest: 0, putOpenInterest: 0 },
    { strike: 110, callGex: 100, putGex: 0, netGex: 100, totalAbsoluteGex: 100, callOpenInterest: 0, putOpenInterest: 0 },
    { strike: 120, callGex: 10, putGex: 10, netGex: 0, totalAbsoluteGex: 20, callOpenInterest: 0, putOpenInterest: 0 },
  ];
  const geometry = { ...DEFAULT_PROFILE_GEOMETRY, paneWidth: 1000, paneHeight: 300 };

  it("draws bars from the right edge, scaled to the largest |net GEX|", () => {
    const bars = profileBars(ladder, 5, (p) => 200 - p, geometry);
    expect(bars).toHaveLength(2); // the zero-net strike has no bar
    const [a, b] = bars;
    // |-50| / 100 * 22% * 1000 = 110 px wide; gap to neighbour 10 px * 70% = 7 px high.
    expect(a!.strike).toBe(100);
    expect(a!.y).toBe(95);
    expect(a!.width).toBeCloseTo(110);
    expect(a!.x).toBeCloseTo(890);
    expect(a!.height).toBeCloseTo(7);
    expect(a!.positive).toBe(false);
    expect(b!.width).toBeCloseTo(220);
    expect(b!.x).toBeCloseTo(780);
    expect(b!.positive).toBe(true);
  });

  it("skips bars outside the pane and prices the chart cannot place", () => {
    const offPane = profileBars(ladder, 0, (p) => (p === 100 ? -50 : p === 110 ? null : 10), geometry);
    expect(offPane).toEqual([]);
  });

  it("gives every bar the same height, set by the smallest strike gap", () => {
    // strikes 100, 105, 130 at y = 200 - price: gaps 5 px and 25 px -> height 5 * 0.7 = 3.5 for all bars.
    const uneven: StrikeExposure[] = [100, 105, 130].map((strike) => ({
      strike, callGex: 10, putGex: 0, netGex: 10, totalAbsoluteGex: 10, callOpenInterest: 0, putOpenInterest: 0,
    }));
    const bars = profileBars(uneven, null, (p) => 200 - p, geometry);
    expect(bars.map((b) => b.height)).toEqual([3.5, 3.5, 3.5]);
  });

  it("uses at least 1 px height with no neighbour", () => {
    const bars = profileBars([ladder[1]!], null, () => 50, geometry);
    expect(bars[0]!.height).toBe(1);
  });
});

describe("autoscaleRange", () => {
  it("merges candles with level prices padded by 0.5%", () => {
    // 90 - 0.45 = 89.55, 130 + 0.65 = 130.65
    const r = autoscaleRange({ minValue: 100, maxValue: 120 }, [90, 130]);
    expect(r!.minValue).toBeCloseTo(89.55);
    expect(r!.maxValue).toBeCloseTo(130.65);
  });
  it("keeps the candle range when levels sit inside it", () => {
    expect(autoscaleRange({ minValue: 100, maxValue: 120 }, [110])).toEqual({ minValue: 100, maxValue: 120 });
  });
  it("works without candles and without levels", () => {
    const r = autoscaleRange(null, [200]);
    expect(r!.minValue).toBeCloseTo(199);
    expect(r!.maxValue).toBeCloseTo(201);
    expect(autoscaleRange(null, [])).toBeNull();
  });
});

describe("nearestLevel", () => {
  const lines = [
    { id: "a", y: 100 },
    { id: "b", y: 108 },
    { id: "c", y: null },
  ];
  it("picks the closest line within 6 px", () => {
    expect(nearestLevel(107, lines)).toBe("b");
    expect(nearestLevel(101, lines)).toBe("a");
    expect(nearestLevel(114, lines)).toBe("b"); // exactly 6 px
  });
  it("returns null when nothing is close", () => {
    expect(nearestLevel(115, lines)).toBeNull();
    expect(nearestLevel(50, [])).toBeNull();
  });
});

describe("New York time formatting", () => {
  it("shows New York wall time in winter and summer", () => {
    expect(formatNyTime(Date.UTC(2026, 11, 2, 14, 30) / 1000)).toBe("Dec 2 09:30"); // EST, UTC-5
    expect(formatNyTime(Date.UTC(2026, 6, 1, 13, 30) / 1000)).toBe("Jul 1 09:30"); // EDT, UTC-4
  });
  it("formats tick marks by type", () => {
    const t = Date.UTC(2026, 11, 2, 14, 30) / 1000;
    expect(formatNyTick(t, 0)).toBe("2026");
    expect(formatNyTick(t, 1)).toBe("Dec 2");
    expect(formatNyTick(t, 2)).toBe("Dec 2");
    expect(formatNyTick(t, 3)).toBe("09:30");
  });
});

describe("sessionWhitespaceTimes", () => {
  it("covers 09:30 to 15:55 New York bar opens before the snapshot close", () => {
    const times = sessionWhitespaceTimes("2026-12-02T16:00:00-05:00");
    expect(times).toHaveLength(78);
    expect(times[0]).toBe(Date.UTC(2026, 11, 2, 14, 30) / 1000);
    expect(times[77]).toBe(Date.UTC(2026, 11, 2, 20, 55) / 1000);
  });
  it("returns nothing for a bad timestamp", () => {
    expect(sessionWhitespaceTimes("not a time")).toEqual([]);
  });
});

describe("labelBands and ticksUnderLabels (QA-3)", () => {
  it("keeps a lone label one label tall, centred on its line", () => {
    expect(labelBands([100])).toEqual([[92, 108]]);
  });

  it("covers every place a stacked label can be pushed to", () => {
    // lines 100, 104, 108; push-down pass 100, 116, 132; push-up pass 76, 92, 108.
    // label places: [68, 108], [84, 124], [100, 140] -> merged [68, 140]
    expect(labelBands([108, 100, 104])).toEqual([[68, 140]]);
  });

  it("joins a chain where pushed labels reach the next line (the #9 / 5,980 case)", () => {
    // 4 labels at 100..112 push down to 148; a line at 150 is 38 px below the first
    // line but its label would collide, so it joins the band.
    const bands = labelBands([100, 104, 108, 112, 150]);
    expect(bands).toHaveLength(1);
    expect(bands[0]![1]).toBeGreaterThanOrEqual(150 + 8);
  });

  it("keeps far-apart labels as separate bands", () => {
    expect(labelBands([100, 200])).toEqual([[92, 108], [192, 208]]);
  });

  it("blanks only ticks whose own label would touch a band", () => {
    const bands = labelBands([100]); // [92, 108]
    // tick label is 16 px tall: tick at 80 spans 72..88 (clear), 86 spans 78..94 (touches), 125 clear.
    expect(ticksUnderLabels([80, 86, 125, null], bands)).toEqual([false, true, false, false]);
  });
});
