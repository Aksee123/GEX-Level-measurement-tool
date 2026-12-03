// OWNER: B5 (theme). Reading, saving and applying the light/dark theme.
// Colours come only from palette.ts; this file writes them into CSS variables.
import type { ThemeName } from "../../types";
import { FONT_MONO, FONT_UI, PALETTES, type Palette } from "./palette";

export const THEME_STORAGE_KEY = "gex-theme";
export const DEFAULT_THEME: ThemeName = "dark";

export function isThemeName(v: unknown): v is ThemeName {
  return v === "light" || v === "dark";
}

/** The saved choice, or null when there is none, it is invalid, or storage is blocked. */
export function readStoredTheme(): ThemeName | null {
  try {
    const v = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isThemeName(v) ? v : null;
  } catch {
    return null;
  }
}

/** Saves the choice. Returns false when storage is unavailable (private mode, quota, policy). */
export function saveTheme(theme: ThemeName): boolean {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    return true;
  } catch {
    return false;
  }
}

/** The operating system preference, or null when the browser cannot tell. */
export function systemTheme(): ThemeName | null {
  try {
    if (typeof window.matchMedia !== "function") return null;
    if (window.matchMedia("(prefers-color-scheme: light)").matches) return "light";
    if (window.matchMedia("(prefers-color-scheme: dark)").matches) return "dark";
    return null;
  } catch {
    return null;
  }
}

/** Saved choice, else system preference, else dark. Same order as the inline script in index.html. */
export function initialTheme(): ThemeName {
  return readStoredTheme() ?? systemTheme() ?? DEFAULT_THEME;
}

/** "surfaceAlt" -> "--surface-alt" */
export function cssVarName(key: string): string {
  return `--${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
}

/** Writes every palette colour (and the two font stacks) as CSS custom properties on <html>. */
export function applyTheme(theme: ThemeName, root: HTMLElement = document.documentElement): Palette {
  const palette = PALETTES[theme];
  for (const [key, value] of Object.entries(palette)) {
    root.style.setProperty(cssVarName(key), value);
  }
  root.style.setProperty("--font-ui", FONT_UI);
  root.style.setProperty("--font-mono", FONT_MONO);
  root.style.colorScheme = theme;
  // The pre-React script in index.html set an inline background; the CSS variable takes over now.
  root.style.removeProperty("background-color");
  root.dataset.theme = theme;
  return palette;
}
