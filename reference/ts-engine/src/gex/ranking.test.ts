import { rankTopLevels } from "./ranking";
import { DEFAULT_METHODOLOGY, withOverrides } from "../config/methodology";
import type { StrikeExposure } from "../types";

/** Checked index access (tsconfig has noUncheckedIndexedAccess). */
function at<T>(arr: readonly T[], i: number): T {
  const v = arr[i];
  if (v === undefined) throw new Error(`no element at index ${i}`);
  return v;
}

/** Ladder row from net and total; call/put split does not matter for ranking. */
function row(strike: number, netGex: number, totalAbsoluteGex = Math.abs(netGex)): StrikeExposure {
  return { strike, netGex, totalAbsoluteGex, callGex: 0, putGex: 0, callOpenInterest: 0, putOpenInterest: 0 };
}

const cfg = DEFAULT_METHODOLOGY;
const top3 = withOverrides({ ranking: { ...DEFAULT_METHODOLOGY.ranking, topN: 3 } });

describe("rankTopLevels", () => {
  it("ranks by |netGex|, keeps the sign, and returns strike order", () => {
    const ladder = [row(100, 300), row(110, -900), row(120, 500), row(130, -100)];
    // |net|: 110 -> 900 (rank 1), 120 -> 500 (2), 100 -> 300 (3), 130 -> 100 (4)
    expect(rankTopLevels(ladder, cfg)).toEqual([
      { strike: 100, netGex: 300, rank: 3 },
      { strike: 110, netGex: -900, rank: 1 },
      { strike: 120, netGex: 500, rank: 2 },
      { strike: 130, netGex: -100, rank: 4 },
    ]);
  });

  it("never selects zero-net strikes", () => {
    const result = rankTopLevels([row(100, 0, 5000), row(110, 10), row(120, 0)], cfg);
    expect(result).toEqual([{ strike: 110, netGex: 10, rank: 1 }]);
  });

  it("breaks |net| ties by larger totalAbsoluteGex", () => {
    // both |net| = 500; 120 has total 1,200 > 900, so 120 is rank 1
    const result = rankTopLevels([row(100, 500, 900), row(120, -500, 1200)], cfg);
    expect(result).toEqual([
      { strike: 100, netGex: 500, rank: 2 },
      { strike: 120, netGex: -500, rank: 1 },
    ]);
  });

  it("breaks |net| and total ties by lower strike, independent of input order", () => {
    const a = [row(130, 500, 900), row(100, -500, 900), row(115, 500, 900)];
    const b = [...a].reverse();
    const expected = [
      { strike: 100, netGex: -500, rank: 1 },
      { strike: 115, netGex: 500, rank: 2 },
      { strike: 130, netGex: 500, rank: 3 },
    ];
    expect(rankTopLevels(a, cfg)).toEqual(expected);
    expect(rankTopLevels(b, cfg)).toEqual(expected);
  });

  it("returns what exists when there are fewer than topN strikes", () => {
    const result = rankTopLevels([row(100, 1), row(110, -2), row(120, 3)], cfg);
    expect(result).toHaveLength(3);
    expect(result.map((r) => r.rank)).toEqual([3, 2, 1]);
  });

  it("takes the default top 10 out of 12 strikes", () => {
    // net = strike - 100 for strikes 101..112, so |net| 1..12; the two smallest (101, 102) drop out
    const ladder = Array.from({ length: 12 }, (_, i) => row(101 + i, i + 1));
    const result = rankTopLevels(ladder, cfg);
    expect(result.map((r) => r.strike)).toEqual([103, 104, 105, 106, 107, 108, 109, 110, 111, 112]);
    // 112 has the largest |net| (12) -> rank 1; 103 (3) -> rank 10
    expect(at(result, result.length - 1).rank).toBe(1);
    expect(at(result, 0).rank).toBe(10);
  });

  it("respects topN = 3 via override", () => {
    const ladder = [row(100, 50), row(105, -400), row(110, 200), row(115, -300), row(120, 100)];
    // |net| order: 105 (400), 115 (300), 110 (200) -> ranks 1,2,3
    expect(rankTopLevels(ladder, top3)).toEqual([
      { strike: 105, netGex: -400, rank: 1 },
      { strike: 110, netGex: 200, rank: 3 },
      { strike: 115, netGex: -300, rank: 2 },
    ]);
  });

  it("returns an empty list for an empty ladder", () => {
    expect(rankTopLevels([], cfg)).toEqual([]);
  });

  it("does not mutate the input ladder", () => {
    const ladder = [row(120, 1), row(100, 5)];
    const copy = ladder.map((r) => ({ ...r }));
    rankTopLevels(ladder, cfg);
    expect(ladder).toEqual(copy);
  });
});
