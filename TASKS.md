# Tasks

_Updated 2026-12-18._

## Completed (Phase 1)

- [x] Inspect folder (empty) and environment (Linux build sandbox: Node 22.24, pnpm 12.29, git 2.34)
- [x] Next.js 16.5.3 scaffold; TS 6.0.3 strict; Tailwind 4; ESLint 9; Prettier; Zod 4
- [x] Env validation + guarded mock mode (build- and startup-time) + `.env.example`
- [x] Mock chat/embedding providers behind provider-neutral interfaces
- [x] Website config registry (dev seed), `/api/health`, `/api/widget-config/[site]`
- [x] Security headers; per-site `frame-ancestors` via `proxy.ts`; 404 for unknown sites
- [x] `public/widget.js` loader, `/embed/[site]` shell, demo host site (`examples/demo-site`)
- [x] Supabase migrations 0001–0005 + dev seed; PGlite integration tests
- [x] Knowledge-base structure, Zod schemas, JSON Schemas, templates, `pnpm kb:validate`
- [x] Architecture docs, ADRs 0001–0008, agent continuity files
- [x] Local git repository initialised (no remote)

## Testing status (actual results, 2026-12-18)

| Check                                       | Result                                                                                          |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `pnpm typecheck`                            | pass                                                                                            |
| `pnpm lint`                                 | pass (0 problems)                                                                               |
| `pnpm format:check`                         | pass                                                                                            |
| `pnpm test` (Vitest)                        | 51 passed (6 files: env, env-example, mock AI, websites, knowledge base, database/RLS)          |
| `pnpm build` (mock, local override)         | pass                                                                                            |
| `pnpm build` without APP_ENV                | refused, as intended                                                                            |
| `next start` with APP_ENV=production + mock | refused to start, no connections accepted                                                       |
| HTTP checks (headers, CORS, 404s) via curl  | pass                                                                                            |
| `pnpm test:e2e`                             | 19 passed, 3 skipped (by design), Chrome desktop + Pixel 7 emulation, run twice. WebKit not run |

## Completed (Phase 2, 2026-12-18)

- [x] Limited extraction of the official website (sitemap + 15 pages) into `knowledge-base/preliminary/`
- [x] Extraction report with gaps and conflicts
- [x] Preliminary/approved tiers in files, validator, env and database (+ tests: 58 Vitest passing)

## Next (Phase 3+: local functional build). Waiting on the client for:

- [ ] The rest of the client's message (it was cut off at "5. Real")
- [ ] Docker Desktop installed on the Windows machine (needed for local Supabase)
- [ ] A new Gemini API key placed in `.env.local` by the client (the key pasted in chat must be revoked)

Planned: local Supabase (`supabase init/start`), knowledge importer (JSON/MD/CSV → Postgres,
chunks + embeddings), structured SQL retrieval, hybrid RAG, Gemini provider via Vercel AI SDK,
working chat, admin dashboard, DOCX importer.

## Previously planned for Phase 2 (superseded)

- [ ] Run the website crawler on a machine with internet access (or provide saved pages)
- [ ] Generate extraction report + draft project files; list gaps and conflicts for Mahavir staff
- [ ] Draft first 50 evaluation questions from extracted content (answers approved by staff)

## Pending (owner: developer, needs your machine)

- [ ] Move project out of OneDrive or exclude `node_modules`/`.next` from sync
- [ ] `pnpm install`, `pnpm check`, `pnpm dev` on Windows; confirm Node ≥ 22.12
- [ ] `pnpm dlx shadcn@latest init` (Tailwind v4, keep existing `globals.css` tokens), commit
- [ ] `pnpm exec playwright install` then `pnpm test:e2e` (adds WebKit/Safari coverage)

## Blocked

- GitHub remote, CI, Vercel deploys: waiting for accounts
- Real database tests on Supabase: waiting for account
- Real AI evaluation and model choice: waiting for API key and approved eval answers
- Branding: waiting for official colours/logo

## Known bugs

- None open. Fixed during Phase 1 e2e: chat panel could extend above the viewport when the
  launcher was raised; focus did not return to the launcher after closing (shadow DOM).

## Priorities

1. Phase 2 knowledge extraction (unblocks everything accuracy-related)
2. Supabase staging project (unblocks real DB/RLS verification)
3. AI provider key (unblocks Phase 4 real testing)
