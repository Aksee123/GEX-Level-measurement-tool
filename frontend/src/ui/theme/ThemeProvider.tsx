// OWNER: B5 (theme). Light/dark theme state for the whole app.
import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import type { ThemeName } from "../../types";
import { PALETTES, type Palette } from "./palette";
import { applyTheme, initialTheme, saveTheme } from "./themeStore";

export interface ThemeContextValue {
  theme: ThemeName;
  palette: Palette;
  setTheme: (theme: ThemeName) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

interface Props {
  children: ReactNode;
  /** Override the stored/system choice (tests, storybook-style previews). */
  initial?: ThemeName;
}

export function ThemeProvider({ children, initial }: Props) {
  const [theme, setThemeState] = useState<ThemeName>(() => initial ?? initialTheme());

  // Layout effect: the variables are in place before the browser paints.
  useLayoutEffect(() => {
    applyTheme(theme);
  }, [theme]);

  // Only an explicit choice is saved, so a user who never picks keeps following the system setting.
  const setTheme = useCallback((next: ThemeName) => {
    setThemeState(next);
    saveTheme(next);
  }, []);
  const toggleTheme = useCallback(() => setTheme(theme === "dark" ? "light" : "dark"), [theme, setTheme]);

  const value = useMemo<ThemeContextValue>(
    () => ({ theme, palette: PALETTES[theme], setTheme, toggleTheme }),
    [theme, setTheme, toggleTheme],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (ctx === null) throw new Error("useTheme() must be used inside <ThemeProvider>");
  return ctx;
}
