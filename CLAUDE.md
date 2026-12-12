# AGENTS

Read [README.md](./README.md) first. [docs/](./docs) records how the show works
and why; read the file for the part you are changing.

## Core rules

- `src/director` stays free of outside imports (a boundary test checks it).
- The character lives in `src/character.ts` only: nothing else in `src/`
  names it or holds its settings. Tests whose figures depend on a style use `src/test-character.ts`.
- Charivo and Iki come from npm. A gap in `@charivo/*` or Iki gets fixed in that
  repo and released, not worked around here. While developing, link the local
  checkout instead of waiting for a release.
- Servers bind to `127.0.0.1` only. Never print or commit API keys; `.env.local`
  is gitignored.
- Run real shows (paid LLM/TTS) only when asked. Tests use virtual time and a
  seeded PRNG; live tests are off unless `RUN_VTUBER_LIVE=1`.
- Keep the README and `docs/` in step with behavior. The README stays short: what
  it is and how to run it. Details go in `docs/`.

## Validation

Run in this order, sequentially: `pnpm format:check`, `pnpm lint`,
`pnpm typecheck`, `pnpm test`, `pnpm build`. Stop the dev server before
`pnpm build`.
