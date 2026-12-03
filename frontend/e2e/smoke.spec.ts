// Reviewer example. B7 (QA) adds the full suite next to it.
import { expect, test } from "@playwright/test";

test("loads SPX from the Python API with a synthetic label and 12 level lines", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("synthetic-banner")).toContainText("Not market data");
  const canvas = page.locator(".price-chart-canvas");
  await expect(canvas).toHaveAttribute("data-level-lines", /gamma_flip/);
  const ids = ((await canvas.getAttribute("data-level-lines")) ?? "").split(",");
  expect(ids).toHaveLength(13); // 10 top levels + flip + wall + reference
});
