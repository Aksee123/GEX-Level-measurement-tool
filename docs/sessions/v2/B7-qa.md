# B7: Full QA pass (test everything, fix small bugs, report)

Run alone, after everything else is merged. Time box 60 minutes. Branch `b7-qa`.

Your job is to **find bugs**, not to add features. Test every part of the app like a strict client would, write automated tests for what you check, fix small bugs, and write a report.

## You own

- New tests: `frontend/e2e/**` (Playwright), `backend/tests/test_qa_*.py`, `frontend/src/**/*.qa.test.ts(x)`
- `docs/QA-REPORT.md` and `docs/screenshots/qa/**`
- **Small bug fixes in any file**, each one listed in the report and the PR with the file, the cause and the test that now covers it. "Small" means under about 30 lines and no change to `models.py`, `config.py`, `types.ts` or `palette.ts`. Anything bigger: do not fix, write it in the report as an open bug with exact steps.

## Setup

```bash
cd backend && python3 -m venv .venv && source .venv/bin/activate && pip install -e ".[dev]" && cd ..
cd frontend && npm ci && npx playwright install chromium
npm run e2e          # starts uvicorn :8000 and Vite :5173 itself (see playwright.config.ts)
```

Python 3.11+ (use python3.12 if python3 is older). The chart is a canvas: use `.price-chart-canvas[data-level-lines]` (ids of the price lines that exist), `[data-testid=cursor-readout]`, the ladder rows, the toggles and the details panel to check state.

## Test matrix (cover all of it; one Playwright test can cover several rows)

**Data and API** (pytest against `TestClient` and live via `scripts/smoke.sh`)
1. Every endpoint and every status and error code in `docs/API.md`, including bad query values, unknown underlying, unknown date, `NO_FUTURES`, lower-case `spx`, trailing slash, very long date strings, encoded `..` in the path.
2. Parity: run the full pipeline on all 4 fixtures and compare with `tests/golden` (already tested, confirm nothing regressed).
3. Cache: same request twice is fast and equal; touching the fixture file (`os.utime`) gives a fresh result.
4. Candles: 234 bars, ascending, inside 09:30 to 16:00 New York, last close equals the reference, identical on repeat, different for different dates.
5. Concurrency: 20 parallel requests to `/api/snapshots/SPX/2026-12-02` all return 200 with identical bodies (except `computedAt`).

**UI flows** (Playwright, both `color_scheme` dark and light)
6. Load: banner says synthetic, no console errors, no failed requests other than intended ones, first result visible in under 3 seconds.
7. Every session of both instruments (4 total): header status, ladder rows, 13 or fewer price lines, legend scale text (`ES futures`, `SPX index, basis missing` style), warnings strip content for stale and missing basis.
8. Toggles: each level checkbox removes **only its own** id from `data-level-lines` and adds it back; All and None; state kept when switching date and back; no network request on toggle.
9. Hover: move the mouse slowly and fast across the chart; `cursor-readout` updates; exactly one level is active at a time in the details panel; nothing stays highlighted after the mouse leaves the chart, the ladder and the toggles. Take zoomed screenshots of the price axis while hovering near clustered levels (SPX 12-02 around 6,000 to 6,035 ES) and **look at them**: no number may be drawn over another number. (Known fixed bug: the crosshair price label used to cover level labels.)
10. Click to pin a level, click again to unpin; pin a ladder row.
11. Profile on/off; ladder Call/Put series; "Show all strikes".
12. Theme toggle: switches, persists after reload, follows the OS setting on first visit, no flash of the wrong theme on reload.
13. Resize: 1280, 1440, 1920 wide and back; candles fill the width; no horizontal page scroll at 1280.
14. Keyboard: Tab reaches instrument buttons, date select, theme toggle, every checkbox; visible focus ring; Space toggles.
15. `?mock=1` works with the backend stopped.
16. Backend down: stop uvicorn (or route `/api/**` to abort in Playwright); the message says the Python API on port 8000 is not running.
17. Fast switching: click SPX/NDX and change dates rapidly; the final screen matches the final selection (no stale result or stale candles).
18. Methodology panel: every field present, sign convention labelled as an assumption.

**Numbers** (Playwright reading the DOM, compared with the API JSON in the same test)
19. Ladder net/call/put and ranks match the API for 5 random strikes per session; mapped price = strike + basis; `n/a` when basis is missing.
20. Details panel values match the API for the hovered/pinned level.

**Windows** (you are on macOS: do a code review only)
21. Read `scripts/dev.ps1` for Windows PowerShell 5.1 problems (native stderr with `$ErrorActionPreference = "Stop"`, quoting of paths with spaces, `py` launcher). Report findings; fix only obvious mistakes.

## Report (`docs/QA-REPORT.md`)

1. Summary: how many checks, passed, failed, fixed.
2. Table: # | Area | Check | Result (Pass / Fixed / Open) | Evidence (test name or screenshot).
3. Bugs: for each, steps to reproduce, expected, actual, cause, fix or why it is open.
4. Screenshots in `docs/screenshots/qa/` (both themes, hover close-up, stale, missing basis, backend down).

## Done when

`pytest -q`, `ruff check .`, `npm run typecheck`, `npm test`, `npm run build` and `npm run e2e` all pass. PR `B7: full QA pass` open, with the summary table in the PR description. Push only with `git push -u origin b7-qa`.
