# GEX Levels and Gamma Ladder (trial prototype)

End-of-day gamma exposure (GEX) levels from SPX options mapped to ES, and from NDX options mapped to NQ, with a gamma ladder and independent level toggles.

> **Status:** foundation only. Built in parallel sessions, see `docs/ARCHITECTURE.md`.
> **Data:** synthetic fixtures until a client data source is confirmed. Not market data.

```bash
npm ci
npm run typecheck
npm test
npm run dev
```

- Rules for contributors and Claude Code sessions: `CLAUDE.md`
- Architecture and wave plan: `docs/ARCHITECTURE.md`
- Session briefs: `docs/sessions/`
- Open client questions: `docs/open-questions.md`
