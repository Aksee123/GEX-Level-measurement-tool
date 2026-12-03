/**
 * SHARED CONTRACT (frozen, reviewer only): colour tokens for both themes.
 *
 * Direction: a plain trading-terminal look. Neutral greys (no blue cast, no
 * brown cast), one accent (amber) for the gamma flip and focus, standard
 * green/red for positive/negative. No gradients, no glow, no shadows beyond
 * 1px borders. B5 maps these to CSS variables; B4 passes them to the chart.
 */
import type { ThemeName } from "../../types";

export interface Palette {
  bg: string;
  surface: string;
  surfaceAlt: string;
  border: string;
  grid: string;
  text: string;
  textMuted: string;
  textFaint: string;
  positive: string;
  negative: string;
  /** Translucent fills for GEX profile bars on the chart. */
  positiveFill: string;
  negativeFill: string;
  flip: string;
  wall: string;
  reference: string;
  accent: string;
  candleUp: string;
  candleDown: string;
  warningBg: string;
  warningText: string;
  syntheticBg: string;
  syntheticText: string;
}

export const PALETTES: Record<ThemeName, Palette> = {
  dark: {
    bg: "#0e0e0e",
    surface: "#151515",
    surfaceAlt: "#1c1c1c",
    border: "#2a2a2a",
    grid: "#1d1d1d",
    text: "#e4e4e4",
    textMuted: "#8f8f8f",
    textFaint: "#5e5e5e",
    positive: "#22a06b",
    negative: "#e5484d",
    positiveFill: "rgba(34, 160, 107, 0.45)",
    negativeFill: "rgba(229, 72, 77, 0.45)",
    flip: "#f2b705",
    wall: "#b38cff",
    reference: "#bdbdbd",
    accent: "#f2b705",
    candleUp: "#22a06b",
    candleDown: "#e5484d",
    warningBg: "#2a2410",
    warningText: "#e8cf7a",
    syntheticBg: "#3a2e08",
    syntheticText: "#f5d76e",
  },
  light: {
    bg: "#f7f7f5",
    surface: "#ffffff",
    surfaceAlt: "#f0f0ed",
    border: "#dcdcd8",
    grid: "#ececea",
    text: "#1a1a1a",
    textMuted: "#5f5f5f",
    textFaint: "#9a9a9a",
    positive: "#13804f",
    negative: "#c62f33",
    positiveFill: "rgba(19, 128, 79, 0.35)",
    negativeFill: "rgba(198, 47, 51, 0.35)",
    flip: "#b07d00",
    wall: "#7a4fd6",
    reference: "#4a4a4a",
    accent: "#b07d00",
    candleUp: "#13804f",
    candleDown: "#c62f33",
    warningBg: "#fbf3d6",
    warningText: "#6b5200",
    syntheticBg: "#f6e7a8",
    syntheticText: "#5a4300",
  },
};

export const FONT_UI = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
export const FONT_MONO = '"JetBrains Mono", "SF Mono", Menlo, Consolas, "Liberation Mono", monospace';
