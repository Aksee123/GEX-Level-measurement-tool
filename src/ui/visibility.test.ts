import { describe, expect, it } from "vitest";
import { isVisible, setMany, toggleOne } from "./visibility";

describe("visibility", () => {
  it("defaults unknown ids to visible", () => {
    expect(isVisible({}, "gamma_flip")).toBe(true);
  });

  it("toggling one id never changes another", () => {
    const start = { a: true, b: false };
    const next = toggleOne(start, "c");
    expect(next).toEqual({ a: true, b: false, c: false });
    expect(toggleOne(next, "a")).toEqual({ a: false, b: false, c: false });
    // input is not mutated
    expect(start).toEqual({ a: true, b: false });
  });

  it("setMany only touches the given ids", () => {
    const v = setMany({ old: false, a: true }, ["a", "b"], false);
    expect(v).toEqual({ old: false, a: false, b: false });
    expect(setMany(v, ["a", "b"], true)).toEqual({ old: false, a: true, b: true });
  });
});
