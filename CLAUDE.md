# CLAUDE.md

@AGENTS.md

Claude-specific notes (everything else is in AGENTS.md; do not duplicate rules here):

- Start each session by reading `PROJECT_CONTEXT.md` and `TASKS.md`.
- Before using a Next.js API, read the matching guide in `node_modules/next/dist/docs/`
  (Next 16 differs from older versions: `proxy.ts`, Cache Components, typed `PageProps`).
- Prefer `pnpm check` over individual commands; paste actual output when reporting.
- Use the task list for multi-step work and finish by updating `TASKS.md`.
