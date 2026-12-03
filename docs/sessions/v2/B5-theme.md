# B5: Theme system, light/dark mode, UI shell restyle

Wave A, parallel with B1 to B4. Time box 75 minutes. Branch `b5-theme`. Work in `frontend/`.

## You own

`frontend/src/styles.css`, `frontend/src/ui/theme/**` except `palette.ts` (frozen), `frontend/src/App.tsx`, `frontend/src/App.test.tsx`, `frontend/src/ui/components/**`, `frontend/index.html`.

Do not touch `src/ui/chart/**`, `src/api/**` (B4) or `main.tsx` (B6). `LevelChart.tsx` will be replaced by B4's chart in wave B: give it the new colours only, do not polish it.

## The brief from the client side

The v1 theme (brown, warm) "looks AI made". The goal is a **plain professional trading terminal**: think a broker's desktop platform, not a landing page.

Rules:

1. Colours come **only** from `src/ui/theme/palette.ts`. At runtime write them into CSS custom properties on `<html>` (`--bg`, `--surface`, `--text`, ...) so CSS never hard-codes a colour.
2. Neutral greys, one accent (amber). No gradients, no glow, no drop shadows, no blur, no emoji, no pill shapes. Border radius 2 px at most. Separate areas with 1 px borders, not floating cards.
3. Dense typography: base 13 px, `FONT_UI`; every number in `FONT_MONO` with `tabular-nums`. Section titles 11 px, uppercase, letter-spacing 0.06em, muted colour. Header height 40 px. Ladder row height 20 px.
4. Plain words in labels. No marketing copy, no icons for decoration. Small inline SVG icons only where they carry meaning (sun/moon in the theme toggle).

## 1. Theme provider

`src/ui/theme/ThemeProvider.tsx` + `useTheme()` returning `{ theme, palette, setTheme, toggleTheme }`.

- Initial theme: `localStorage["gex-theme"]` if valid, else `prefers-color-scheme`, else dark. Wrap every `localStorage` access in try/catch.
- On change: update the CSS variables, set `document.documentElement.dataset.theme`, save the choice.
- Avoid a flash of the wrong theme: a tiny inline script in `index.html` that sets `data-theme` and the background colour before React loads.
- `ThemeToggle` in the header (sun/moon SVG + text "Light"/"Dark", `aria-pressed`, keyboard accessible).

## 2. Restyle the shell

`App.tsx` wraps everything in `ThemeProvider`. Restyle header, synthetic banner (slim, 28 px, clear text), warning strip, level toggles, gamma ladder, details panel, methodology panel, error and empty states. Layout: left toggles 240 px, centre flexible, right ladder 400 px, details under the centre.

## 3. Hover bug

In v1, moving the mouse fast over levels could leave more than one item highlighted. Make hover state single-source: one `hover` value in `App`, set on `pointerenter`, cleared on `pointerleave` of the row **and** of the whole panel. A row is highlighted only when its id equals the current hover or pinned id. Add a test that fires enter on A, enter on B, leave on A (out of order) and checks only B is highlighted.

## Tests (required)

- theme: initial from storage, from media query, toggle updates `data-theme` and storage, storage throwing does not break
- the hover test above
- existing App tests still pass

## Done when

`npm run typecheck && npm test` pass, the app (mock service) looks right in both themes at 1280 and 1440 px, PR `B5: terminal theme with light and dark mode` open with screenshots of both themes.
