import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PALETTES } from "./palette";
import { THEME_STORAGE_KEY } from "./themeStore";

// The no-flash script in index.html runs before any module loads, so it carries its own
// copy of the two background colours and the storage key. Keep them in step with the contract.
const html = readFileSync(fileURLToPath(new URL("../../../index.html", import.meta.url)), "utf8");

describe("index.html pre-React theme script", () => {
  it("uses the palette background for each theme", () => {
    expect(html).toContain(`dark: "${PALETTES.dark.bg}"`);
    expect(html).toContain(`light: "${PALETTES.light.bg}"`);
  });

  it("reads the same storage key as the provider", () => {
    expect(html).toContain(`getItem("${THEME_STORAGE_KEY}")`);
  });

  it("sets data-theme before the app module loads", () => {
    const script = html.indexOf('setAttribute("data-theme"');
    const app = html.indexOf('src="/src/main.tsx"');
    expect(script).toBeGreaterThan(-1);
    expect(script).toBeLessThan(app);
  });
});
