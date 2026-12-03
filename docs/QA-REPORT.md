# QA report (B7)

Full QA pass on `main` at `76b8645`, branch `b7-qa`, 2026-12-03. macOS, Python 3.15.2 (venv), Node, Chromium from Playwright. All data is synthetic.

## 1. Summary

| | Count |
|---|---|
| Checks (21 matrix rows; row 9 split in two) | **22** |
| Pass | **19** |
| Fixed in this branch | **2** |
| Open | **0** (QA-3 fixed by the reviewer in PR #19) |

New automated tests: 63 pytest cases (`backend/tests/test_qa_api.py`), 31 Playwright tests (`frontend/e2e/qa-ui.spec.ts`, `frontend/e2e/qa-numbers.spec.ts`), 4 vitest cases (`frontend/src/ui/components/DetailsPanel.qa.test.tsx`).

Final runs, all green:

| Command | Result |
|---|---|
| `pytest -q` | 384 passed |
| `ruff check .` | clean |
| `npm run typecheck` | clean |
| `npm test` | 103 passed (13 files) |
| `npm run build` | built |
| `npm run e2e` | 32 passed (31 QA + the reviewer smoke test) |

## 2. Results

| # | Area | Check | Result | Evidence |
|---|---|---|---|---|
| 1 | API | Every endpoint, status and error code; bad query values; unknown underlying/date; `NO_FUTURES`; lower-case `spx`; trailing slash; 5,000-char date; encoded `..` | Pass | `test_qa_status_codes`, `test_qa_bad_query_is_fastapi_422`, `test_qa_trailing_slash_redirects_to_canonical`, `test_qa_very_long_date_is_404_not_500`, `test_qa_encoded_dot_dot_never_reads_outside`, `test_qa_invalid_and_corrupt_files_on_real_engine`; live: `live API: scripts/smoke.sh passes`, `live API through the Vite proxy` |
| 2 | API | Parity of the served result with `tests/golden` for all 4 fixtures and `call_oi&topN=5` | Pass | `test_qa_served_result_matches_golden` (5 cases), plus the existing `test_pipeline_parity.py` |
| 3 | API | Cache: repeat is equal (same `computedAt`) and faster; `os.utime` gives a fresh result | Pass | `test_qa_cache_repeat_is_equal_and_fast_then_utime_recomputes`, `test_qa_cache_keys_include_query` |
| 4 | API | Candles: 234 bars, ascending, 09:30 to 15:55 bar opens NY time, OHLC consistent, last close = fixture reference, deterministic, differs by date | Pass | `test_qa_candles` (5 cases), `test_qa_candles_differ_by_date` |
| 5 | API | 20 parallel requests: all 200, identical bodies except `computedAt` | Pass | `test_qa_twenty_parallel_requests_identical` (TestClient, threads), `live API: 20 parallel requests` (uvicorn) |
| 6 | UI | Load: synthetic banner, no console errors, no failed requests, first result < 3 s (dark and light) | Pass | `load: ...` x2; `load-spx-2026-12-02-dark.png`, `-light.png` |
| 7 | UI | All 4 sessions: header status, ladder rows, <= 13 price lines, legend scale text, warnings for stale and missing basis (dark and light) | Pass | `every session: ...` x2; `stale-basis-spx-2026-12-01-*.png`, `missing-basis-ndx-2026-12-01-*.png` |
| 8 | UI | Each level checkbox removes only its own id and adds it back; All/None; state kept across date switch; no network request on toggle | Pass | `toggles change only their own line, ...` x2 |
| 9a | UI | Hover slow and fast: readout updates, at most one active level, nothing highlighted after leaving chart, ladder, toggles | **Fixed** (QA-1) | `hover: readout follows, one active level, ...` x2 (fails without the fix, checked) |
| 9b | UI | Price axis close-ups near the SPX 12-02 cluster: no number drawn over another number | **Fixed** (QA-3, reviewer) | `chartModel.test.ts` labelBands/ticksUnderLabels; `hover-axis-6035-*.png`, `hover-axis-6030_37-*.png`, `hover-axis-6025-*.png`, `axis-tick-near-level-4-*.png` |
| 10 | UI | Click to pin a chart level, click again to release; pin and release a ladder row | Pass | `pin a level on the chart and a ladder row ...` x2 |
| 11 | UI | Profile on/off changes the canvas and restores it; ladder Call/Put bars; Show all strikes | Pass | `profile on/off, ladder Call/Put series, show all strikes` |
| 12 | UI | Theme toggle switches, persists after reload, follows OS on first visit (both), no flash before React runs | Pass | `theme › ...` (4 tests; the no-flash test holds back `main.tsx` and reads the page before React) |
| 13 | UI | Resize 1280, 1440, 1920, 1440, 1280: chart fills its area, candle pixels in every tenth of the pane, no horizontal scroll | Pass | `resize 1280, 1440, 1920 and back ...`; `resize-1280.png`, `resize-1920.png` |
| 14 | UI | Tab reaches instrument buttons, date select, Methodology, theme buttons, every checkbox; `:focus-visible` ring; Space toggles | Pass | `keyboard: Tab reaches every control ...` |
| 15 | UI | `?mock=1` with every `/api/` call refused | Pass | `?mock=1 works with the backend stopped` |
| 16 | UI | Backend down (connection refused, and Vite's empty 502): message names the Python API on port 8000 | Pass | `backend down (...)` x2; `backend-down.png` |
| 17 | UI | Fast switching with older responses arriving last: final screen, lines and candles match the final selection | Pass | `fast switching: the final screen matches the final selection` |
| 18 | UI | Methodology panel: all 18 fields, sign convention labelled as an assumption | Pass | `methodology panel lists every field ...` x2; `methodology-*.png` |
| 19 | Numbers | Ladder strike, mapped price, rank, net/call/put for 5 random + 2 ranked strikes per session vs API; `n/a` when basis missing; level list price = strike + basis | Pass | `ladder numbers match the API: ...` x4 |
| 20 | Numbers | Details panel vs API for hovered levels (toggle list and chart) and pinned strikes | **Fixed** (QA-2) | `details panel matches the API ...`, `DetailsPanel.qa.test.tsx` |
| 21 | Windows | Code review of `scripts/dev.ps1` | Pass (one low note) | Section 4 |

## 3. Bugs

### QA-1 (fixed): hovering a level shrinks the chart, so the price scale jumps and hover flickers

- **Steps:** 1440x900, SPX 2026-12-02. Move the mouse slowly down the chart through the levels between ES 6,045 and 6,000.
- **Expected:** the cursor price falls steadily; the highlighted line stays under the cursor.
- **Actual:** when a level became active, the details panel grew from 69 px to 176 px (216 px for a ladder strike) and the chart shrank from 763 px to 656 px (616 px). The price scale rescaled under the cursor: the readout jumped from 6,074.19 to 6,044.34 in a 3 px move. The active line moved away, the hover dropped, the panel shrank again, and the hover flickered between a level and "Details".
- **Cause:** `.center` is a flex column. The chart area takes the space left over, and the details panel's height depended on its content.
- **Fix:** `frontend/src/styles.css`: `.center > .details { flex: 0 0 218px; overflow-y: auto; }`. That is 3 lines including a comment. 218 px fits the 9 strike rows. The chart height now stays the same for no focus, a level and a strike.
- **Test:** `qa-ui.spec.ts` › `hover: readout follows, one active level, ...` asserts a strictly falling readout on a 2 px sweep and a constant chart height. With the fix removed, it fails at the first level (checked).

### QA-2 (fixed): details panel Basis row has a double space

- **Steps:** SPX 2026-12-02. Hover any level and read the "Basis" row.
- **Expected:** `35.00 ESZ6`.
- **Actual:** `35.00  ESZ6` (two spaces). The empty "(stale)" slot still added its space.
- **Cause:** a template string in `basisText()` that always inserted the space.
- **Fix:** `frontend/src/ui/components/DetailsPanel.tsx`: the parts are now joined with one space. That is 2 lines.
- **Test:** `DetailsPanel.qa.test.tsx` (ok, stale, no contract, missing) and `qa-numbers.spec.ts` › `details panel matches the API ...`.

### QA-3 (fixed by the reviewer, PR #19): grey price-scale tick numbers can be half-hidden behind a level label

- **Steps:** 1440x900, SPX 2026-12-02, either theme. Look at the price axis next to `#4 -$7.75B 5,935.00` and `#9 -$6.91B 6,000.00`. See `docs/screenshots/qa/axis-tick-near-level-4-dark.png`.
- **Expected:** no number is drawn over another number.
- **Actual:** the scale ticks `5,940.00` and `5,980.00` are cut in half by the opaque level label boxes drawn on top of them. The level labels never overlap each other: lightweight-charts stacks them. The crosshair label no longer covers them either, so the fix in #17 holds. All level numbers stay fully readable. Only the grey scale ticks are clipped.
- **Cause:** lightweight-charts draws tick labels first and price-line labels after them. `alignLabels` only spreads price-line labels apart from each other, not from the ticks. There is no option to hide a tick that collides with a label.
- **Why open:** the fix is a `localization.tickmarksPriceFormatter` that blanks ticks under a rendered level label. It would have to copy the library's label stacking (`recalculateOverlapping`) to know where stacked labels end up. That is well over 30 lines. Tick labels are also cached until the scale changes, so a level toggle would leave stale gaps. **Owner: B4 (chart).** A simpler alternative for the reviewer: accept the standard trading-chart look, where level labels sit on top of the scale.
- **Fix (reviewer):** `localization.tickmarksPriceFormatter` blanks a tick when its label would touch a level-label band. `labelBands` does not copy the library layout; it takes the widest place each stacked label could be pushed to (forward push-down and backward push-up passes, merged), so it may blank one tick too many but never leaves one half-hidden. The formatter is handed to the chart again whenever lines are added or removed, so blanked ticks follow toggles (no stale gaps). Checked in Chrome on SPX 12-02 (both themes), NDX 12-02 (11 stacked labels) and with #4 toggled off and on.

### Observations (not bugs, no change)

- A second click on the same chart spot within 500 ms counts as a double click in lightweight-charts and does not release a pin. A normal click-pause-click works. Covered by the pin test, with a 600 ms pause.
- `/api/snapshots/spx/...` (lower case) is `422 UNSUPPORTED_SYMBOL`, but `/api/candles/spx/...` is `404 NOT_FOUND`. Both match `docs/API.md`.
- A 5,000-character date returns `404` and is echoed back in full in `tradingDate` and `message`. That is harmless, but a length cap on path parameters would keep error bodies small.
- At 1440 px the header's "Source: ..." text is cut by the Methodology button. Its full text is in the tooltip and in the Methodology panel.

## 4. Windows script review (`scripts/dev.ps1`, row 21)

I reviewed the code only. I could not run it on this Mac. No obvious mistakes, so no change.

- **Native stderr with `$ErrorActionPreference = "Stop"`:** OK. Every native program runs through `Start-Process`. Output goes to temp files or straight to the console, never into PowerShell streams. `Invoke-WebRequest` failures are caught inside the wait loop.
- **Paths with spaces:** OK. `-FilePath` and `-WorkingDirectory` take paths as single values. In the joined `-ArgumentList`, the venv path, `"$Backend[dev]"` and the `-c` code are wrapped in quotes. `"$Backend[dev]"` expands only `$Backend`: PowerShell does not index inside a string without `$()`.
- **`py` launcher:** OK. It tries `py -3.13`, `-3.12`, `-3.11`, then `-3`, `python` and `python3`, and checks `>= 3.11` for each. The Microsoft Store `python.exe` stub exits non-zero, so it is skipped.
- **Low:** `Test-Path $VenvPython` and `Test-Path (Join-Path $Frontend "node_modules")` use wildcard matching. A project folder whose path contains `[` or `]` would be misread. `-LiteralPath` would avoid it. I left this unchanged because it is untested on Windows.
- **Ctrl+C:** the `finally` block runs and `taskkill /T /F` stops the uvicorn reload worker and node too.

## 5. Screenshots (`docs/screenshots/qa/`)

| File | Shows |
|---|---|
| `load-spx-2026-12-02-dark.png`, `-light.png` | Normal day in both themes |
| `hover-axis-6035-*.png`, `hover-axis-6030_37-*.png`, `hover-axis-6025-*.png` | Price axis close-ups while hovering the SPX 12-02 cluster (REF, FLIP, #3, #1, #2, #9): no level label overlaps another, and no crosshair label |
| `axis-tick-near-level-4-*.png` | QA-3: `5,940.00` tick half-hidden behind `#4 5,935.00` |
| `stale-basis-spx-2026-12-01-*.png` | Stale basis warning (60 min skew) and 6 rejected rows |
| `missing-basis-ndx-2026-12-01-*.png` | Index scale, "NDX index, basis missing", `n/a` futures column |
| `methodology-*.png` | Methodology panel |
| `resize-1280.png`, `resize-1920.png` | Width checks, candles only |
| `backend-down.png` | API not running message |

## 6. Files changed

- Fixes: `frontend/src/styles.css` (QA-1), `frontend/src/ui/components/DetailsPanel.tsx` (QA-2).
- Tests: `backend/tests/test_qa_api.py`, `frontend/e2e/qa-helpers.ts`, `frontend/e2e/qa-ui.spec.ts`, `frontend/e2e/qa-numbers.spec.ts`, `frontend/src/ui/components/DetailsPanel.qa.test.tsx`.
- Docs: this report and `docs/screenshots/qa/`.

No contract files changed and no packages installed.
