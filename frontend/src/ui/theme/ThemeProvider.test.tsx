// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeToggle } from "../components/ThemeToggle";
import { PALETTES } from "./palette";
import { ThemeProvider, useTheme } from "./ThemeProvider";
import { cssVarName, initialTheme, THEME_STORAGE_KEY } from "./themeStore";

/** Fake matchMedia that answers `true` only for the given scheme (or never, when null). */
function mockSystemScheme(scheme: "light" | "dark" | null) {
  const mm = vi.fn((query: string) => ({
    matches: scheme !== null && query === `(prefers-color-scheme: ${scheme})`,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
  Object.defineProperty(window, "matchMedia", { configurable: true, writable: true, value: mm });
}

function Probe() {
  const { theme, palette, toggleTheme } = useTheme();
  return (
    <div>
      <span data-testid="theme">{theme}</span>
      <span data-testid="bg">{palette.bg}</span>
      <button type="button" onClick={toggleTheme}>
        toggle
      </button>
    </div>
  );
}

const root = () => document.documentElement;

beforeEach(() => {
  window.localStorage.clear();
  root().removeAttribute("data-theme");
  root().removeAttribute("style");
});

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, "matchMedia");
});

describe("cssVarName", () => {
  it("turns camelCase palette keys into kebab-case variables", () => {
    expect(cssVarName("bg")).toBe("--bg");
    expect(cssVarName("surfaceAlt")).toBe("--surface-alt");
    expect(cssVarName("positiveFill")).toBe("--positive-fill");
  });
});

describe("initial theme", () => {
  it("uses the saved choice over the system setting", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "light");
    mockSystemScheme("dark");
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId("theme").textContent).toBe("light");
    expect(root().dataset.theme).toBe("light");
  });

  it("ignores an invalid saved value and follows prefers-color-scheme", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "sepia");
    mockSystemScheme("light");
    expect(initialTheme()).toBe("light");
  });

  it("follows prefers-color-scheme when nothing is saved", () => {
    mockSystemScheme("light");
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId("theme").textContent).toBe("light");
    // Following the system is not a choice, so nothing is saved.
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });

  it("falls back to dark with no saved value and no media query support", () => {
    expect(typeof window.matchMedia).not.toBe("function");
    expect(initialTheme()).toBe("dark");
    mockSystemScheme(null);
    expect(initialTheme()).toBe("dark");
  });
});

describe("applying and switching", () => {
  it("writes the palette into CSS variables on <html>", () => {
    render(
      <ThemeProvider initial="dark">
        <Probe />
      </ThemeProvider>,
    );
    const style = root().style;
    expect(style.getPropertyValue("--bg")).toBe("#0e0e0e");
    expect(style.getPropertyValue("--surface-alt")).toBe("#1c1c1c");
    expect(style.getPropertyValue("--accent")).toBe("#f2b705");
    expect(style.getPropertyValue("--font-mono")).toContain("monospace");
    // Every palette key has a variable.
    for (const key of Object.keys(PALETTES.dark)) {
      expect(style.getPropertyValue(cssVarName(key))).not.toBe("");
    }
  });

  it("toggle updates data-theme, the CSS variables and storage", async () => {
    const user = userEvent.setup();
    render(
      <ThemeProvider initial="dark">
        <Probe />
      </ThemeProvider>,
    );
    expect(root().dataset.theme).toBe("dark");
    await user.click(screen.getByRole("button", { name: "toggle" }));
    expect(root().dataset.theme).toBe("light");
    expect(root().style.getPropertyValue("--bg")).toBe("#f7f7f5");
    expect(screen.getByTestId("bg").textContent).toBe("#f7f7f5");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
    await user.click(screen.getByRole("button", { name: "toggle" }));
    expect(root().dataset.theme).toBe("dark");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
  });

  it("ThemeToggle buttons are pressed for the active theme and switch it", async () => {
    const user = userEvent.setup();
    render(
      <ThemeProvider initial="dark">
        <ThemeToggle />
      </ThemeProvider>,
    );
    const light = screen.getByRole("button", { name: "Light" });
    const dark = screen.getByRole("button", { name: "Dark" });
    expect(dark.getAttribute("aria-pressed")).toBe("true");
    expect(light.getAttribute("aria-pressed")).toBe("false");

    // Keyboard: Tab to the Light button, press Enter.
    await user.tab();
    expect(document.activeElement).toBe(light);
    await user.keyboard("{Enter}");
    expect(light.getAttribute("aria-pressed")).toBe("true");
    expect(dark.getAttribute("aria-pressed")).toBe("false");
    expect(root().dataset.theme).toBe("light");
  });
});

describe("storage that throws", () => {
  it("does not break reading, rendering or switching", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("SecurityError: storage disabled");
    });
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    mockSystemScheme("light");

    expect(initialTheme()).toBe("light");
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    expect(screen.getByTestId("theme").textContent).toBe("light");
    await act(async () => {
      screen.getByRole("button", { name: "toggle" }).click();
    });
    expect(setItem).toHaveBeenCalled();
    expect(screen.getByTestId("theme").textContent).toBe("dark");
    expect(root().dataset.theme).toBe("dark");
  });
});

describe("useTheme", () => {
  it("throws a clear error outside the provider", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<Probe />)).toThrow(/ThemeProvider/);
  });
});
