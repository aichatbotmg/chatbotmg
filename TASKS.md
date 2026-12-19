# Tasks

_Updated 2026-12-19._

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

## Completed (Phase 3/4 core, 2026-12-18): local functional build

- [x] Local Supabase config (`supabase/config.jsonc`, public sign-up disabled) and scripts: `db:start`, `db:reset`, `db:env`, `setup:local`
- [x] Postgres client (`postgres`), runtime connection as `chatbot_runtime` with tier-aware setting
- [x] Knowledge importer: JSON/MD/CSV -> versions, profiles, units, amenities, links, chunks, embeddings; idempotent; auto-publish preliminary only
- [x] Gemini via Vercel AI SDK (`gemini-3.8-flash`, `gemini-embedding-001` @ 1536 dims); AI SDK mock models for tests/offline
- [x] Retrieval: alias + trigram project resolution, structured facts, hybrid vector + FTS with RRF, approved-over-preliminary
- [x] Chat engine: Level 0 (greeting, contact, abuse), follow-up context, site default project, grounded prompt v1
- [x] `/api/chat/session`, `/api/chat` (streaming), session tokens (hash only), local rate limits, message + usage logging
- [x] Working chat UI in the widget (streaming, suggested questions, restart, safe Markdown)
- [x] Tests: 81 Vitest passing (incl. importer, retrieval, routing, sessions on PGlite); smoke-tested the running app in mock mode

## Completed (2026-12-19): admin panel + chatbot quality

- [x] Admin panel `/admin` (sign-in, roles, dashboard, knowledge draft/publish/restore, new
      projects, aliases, unanswered questions, conversations, leads + visits + notes, usage/cost + model prices, team). ADR 0010, `docs/operations/admin-panel.md`, `pnpm admin:grant`
- [x] Lead + site-visit request form in chat (`/api/chat/lead`)
- [x] Router fixes (office space / brochure / call-back / thanks), FAQ use + direct FAQ answers
- [x] History from DB (client history not trusted), follow-up retrieval, alias resolution fix
- [x] Possession/construction/area/units passed to the model
- [x] Gemini thinking control, cost estimates, cached/reasoning tokens, embedding usage,
      spend limits, unanswered-question logging
- [x] Migration `20261219000800`; tests: 123 Vitest passing (incl. admin workflow under RLS);
      smoke-tested in mock mode (all admin pages, chat, lead form, no-cookie redirect)

## Testing status (actual results, 2026-12-19, Linux mirror via `pnpm check:linux`)

| Check                                        | Result                                                                          |
| -------------------------------------------- | ------------------------------------------------------------------------------- |
| `pnpm check` (typecheck, lint, format, test) | pass, 123 tests (9 files)                                                       |
| Mock-mode smoke test (next dev + PGlite)     | all 10 admin pages 200; chat, lead, redirect without session OK                 |
| Real Supabase / real Gemini                  | NOT run from the build VM (its network allow-list blocks both) — run on Windows |
| Browser UI (Playwright)                      | not run this session                                                            |

## Next

- [ ] **Owner:** `pnpm db:migrate:hosted`, create your Supabase Auth user, `pnpm admin:grant`
      (see `docs/operations/admin-panel.md`), enter model prices in Usage & cost
- [ ] **Owner:** Vercel deploy: `pnpm vercel:env`, paste `.env.vercel`, add Upstash, region bom1
      (`docs/deployment/vercel.md`); publish approved knowledge first (production hides preliminary)
- [ ] **Owner:** set `AI_DAILY_SPEND_LIMIT_USD` / `AI_MONTHLY_SPEND_LIMIT_USD` in `.env.local`
- [ ] Approve lead consent wording (`src/features/leads/consent.ts`, version `lead-consent-v1-draft`)
- [ ] Lead notification to sales (email/WhatsApp) — needs a provider decision
- [ ] Admin MFA; dedicated low-privilege admin DB login role (ADR 0010 follow-ups)
- [ ] Websites/widget settings editable in admin (registry still reads `src/config/websites.dev.ts`)

- [ ] Client: install Docker, run `pnpm setup:local`, try the demo with real Gemini (not testable from the build sandbox: Google API blocked there)
- [ ] Approved DOCX importer
- [ ] Moderation layer (multilingual, obfuscation), output validation
- [ ] Evaluation set (first 50 questions) and real-model evaluation
- [ ] Rotate the Gemini test key that was shared in chat before any shared/hosted use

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
