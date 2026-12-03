// OWNER: B5 (theme). Light / Dark switch in the header.
import type { JSX } from "react";
import type { ThemeName } from "../../types";
import { useTheme } from "../theme/ThemeProvider";

function SunIcon() {
  return (
    <svg className="icon" width="12" height="12" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <circle cx="8" cy="8" r="3" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M8 1v2M8 13v2M1 8h2M13 8h2M3 3l1.4 1.4M11.6 11.6L13 13M3 13l1.4-1.4M11.6 4.4L13 3"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="square"
      />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg className="icon" width="12" height="12" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M13.5 10.2A6 6 0 0 1 5.8 2.5a6 6 0 1 0 7.7 7.7z" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

const OPTIONS: Array<{ value: ThemeName; label: string; Icon: () => JSX.Element }> = [
  { value: "light", label: "Light", Icon: SunIcon },
  { value: "dark", label: "Dark", Icon: MoonIcon },
];

/** Two plain buttons in one group; the pressed one is the active theme. Native buttons, so Tab/Enter/Space work. */
export function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  return (
    <div className="segmented theme-toggle" role="group" aria-label="Colour theme">
      {OPTIONS.map(({ value, label, Icon }) => (
        <button
          key={value}
          type="button"
          className={value === theme ? "seg active" : "seg"}
          aria-pressed={value === theme}
          data-testid={`theme-${value}`}
          onClick={() => setTheme(value)}
        >
          <Icon />
          {label}
        </button>
      ))}
    </div>
  );
}
