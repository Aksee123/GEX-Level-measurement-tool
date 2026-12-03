import { bannerText } from "../App";

describe("bannerText", () => {
  it("does not repeat 'Not market data' when the source already says it", () => {
    expect(bannerText("SYNTHETIC test data, seed=1. Not market data.")).toBe("SYNTHETIC test data, seed=1. Not market data.");
  });
  it("adds the notice when the source does not say it", () => {
    expect(bannerText("MOCK data for UI development only")).toBe("MOCK data for UI development only. Not market data.");
  });
});
