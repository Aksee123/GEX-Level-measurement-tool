# Rules for every Claude Code session in this repo

This is a **four-hour paid trial**: end-of-day GEX levels from SPX options mapped to ES, and from NDX options mapped to NQ, with a gamma ladder on the right and independent level toggles.

Several sessions work **in parallel**. Each session has one brief in `docs/sessions/`. Read these first, in this order:

1. `CLAUDE.md` (this file)
2. `docs/ARCHITECTURE.md`
3. Your brief: `docs/sessions/S<n>-*.md`
4. `src/types.ts` and `src/config/methodology.ts` (the shared contract)

## Stack

Vite + React + TypeScript (strict) + Vitest. Node 22. No chart library: plain SVG. Do not add a framework.

Commands:

```bash
npm ci              # install (lockfile is committed)
npm run typecheck   # tsc --noEmit
npm test            # vitest run
npm run dev         # local UI at http://localhost:5173
npm run fixtures    # regenerate synthetic fixtures (after S1 merges)
```

## File ownership (most important rule)

Only edit files your brief says you own. Other sessions are editing the other files right now.

| Path | Owner |
|---|---|
| `src/types.ts`, `src/config/**`, `src/gex/formula.ts`, `src/gex/blackScholes.ts`, `src/notImplemented.ts`, `package.json`, `package-lock.json`, `tsconfig.json`, `vite.config.ts`, `.github/**`, `CLAUDE.md`, `docs/ARCHITECTURE.md`, `docs/sessions/**` | **Reviewer only. Frozen.** |
| `src/data/**`, `scripts/**`, `public/fixtures/**`, `tests/fixtures/**` | S1 data |
| `src/gex/aggregation.ts`, `src/gex/ranking.ts`, `src/gex/callWall.ts` and their tests | S2 engine |
| `src/gex/gammaFlip.ts`, `src/mapping/**` and their tests | S3 flip + mapping |
| `src/App.tsx`, `src/main.tsx`, `src/ui/**`, `src/styles.css` | S4 UI |
| `src/services/**`, `tests/integration/**`, `README.md`, `docs/assumptions.md`, `docs/HANDOFF.md`, and `src/main.tsx` (wave 2 only) | S5 integration |
| `docs/calculation-methodology.md` | S2 and S3 each add **only their own section** |

If you need a contract change (a new field, a new dependency), **do not edit the frozen file**. Work around it locally and describe the change under "Contract changes requested" in the PR. The reviewer applies it on `main`.

Do not run `npm install <pkg>`. All dependencies are already installed. Ask in the PR if you need one.

## Coding rules

1. Calculation code is **pure**: no `fetch`, no DOM, no `Date.now()` inside calculations (take times as parameters).
2. Keep every exported signature from the stub you replace. Remove the `notImplemented` call from functions you finish.
3. Every rule a client might define differently comes from `MethodologyConfig`. No magic numbers in calculation code.
4. Tests sit next to the code: `foo.ts` and `foo.test.ts`. UI tests start with `// @vitest-environment jsdom`.
5. Expected values in tests are **computed independently** (by hand in a comment, or with a different method). Never copy the function output into the test.
6. TypeScript strict must pass. No `any`, no `@ts-ignore`.

## Data honesty rules (non-negotiable)

1. **Never invent market data.** All fixtures are synthetic and must have `"synthetic": true` and a `source` that says so. The UI must show this clearly.
2. Never say open interest shows real dealer positioning. The sign convention is a modelling assumption and must be labelled as one.
3. When data is missing (no futures, no IV, no flip in range), show an explicit state. Never fill the gap with a made-up number.
4. Never commit credentials, API keys or client data. The repo is public.

## Git and PR workflow

1. Start from fresh `main`: `git checkout main && git pull`.
2. Branch name: `s1-data`, `s2-engine`, `s3-flip-mapping`, `s4-ui`, `s5-integration`.
3. Before opening the PR: `npm run typecheck && npm test` must pass.
4. Open **one PR** to `main` with the template filled in (`.github/pull_request_template.md`). Title format: `S2: GEX aggregation, ranking, call wall`.
5. Do not merge your own PR. The reviewer reviews and merges in chat.
6. If the reviewer asks for changes, push more commits to the same branch.

## Time box

Each wave-1 session has about **90 minutes**. If you run out of time, open the PR with what works, list what is missing, and stop. A smaller correct PR beats a big broken one. Write your real time spent in the PR.
