import { describe, expect, it } from "vitest";
import { formatGex, formatPrice, signClass } from "./format";

describe("formatGex", () => {
  it("uses B / M / K with three significant digits", () => {
    // 1,234,000,000 / 1e9 = 1.234 -> "1.23"
    expect(formatGex(1_234_000_000, { signed: false })).toBe("$1.23B");
    // 456,000,000 / 1e6 = 456 -> "456"
    expect(formatGex(456_000_000, { signed: false })).toBe("$456M");
    // 12,345 / 1e3 = 12.345 -> "12.3"
    expect(formatGex(12_345, { signed: false })).toBe("$12.3K");
    expect(formatGex(512, { signed: false })).toBe("$512");
  });

  it("puts the sign in the text, not only in color", () => {
    expect(formatGex(1_200_000_000)).toBe("+$1.20B");
    expect(formatGex(-850_000_000)).toBe("-$850M");
    expect(formatGex(0)).toBe("$0");
  });

  it("promotes to the next unit when rounding reaches 1000", () => {
    // 999.6M would round to "1000M"; 0.9996B rounds to "1.00B".
    expect(formatGex(999_600_000)).toBe("+$1.00B");
    expect(formatGex(-999_999)).toBe("-$1.00M");
    expect(formatGex(999.7, { signed: false })).toBe("$1.00K");
  });
});

describe("formatPrice", () => {
  it("shows 2 decimals and thousands separators", () => {
    expect(formatPrice(6018.25)).toBe("6,018.25");
    expect(formatPrice(21000)).toBe("21,000.00");
    expect(formatPrice(5962.125)).toMatch(/^5,962\.1[23]$/);
  });
});

describe("signClass", () => {
  it("maps sign to a class", () => {
    expect(signClass(3)).toBe("pos");
    expect(signClass(-3)).toBe("neg");
    expect(signClass(0)).toBe("zero");
  });
});
