# Changelog

## [0.1.0] - 2026-12-18 (Phase 1: foundation)

### Added

- Next.js 16 App Router project (TypeScript 6 strict, Tailwind 4, ESLint 9, Prettier, Zod 4, pnpm).
- Environment validation with guarded mock mode; production cannot build or start in mock mode.
- Provider-neutral AI interfaces and clearly labelled mock chat/embedding providers.
- Embeddable `widget.js` loader (shadow DOM launcher, lazy iframe, origin-checked postMessage,
  duplicate-init guard, SPA re-attach, mobile full screen, retry on failure).
- `/embed/[site]` chat shell, `/api/widget-config/[site]`, `/api/health`.
- Independent demo host site (`examples/demo-site`, `pnpm demo:site`).
- Knowledge-base structure, schemas, templates, validator and JSON Schema generator.
- Documentation: architecture, database, knowledge base, AI, security, integration,
  deployment, ADRs 0001–0008, agent continuity files.
- Tests: 51 Vitest unit/integration tests; 19 Playwright e2e tests.

### Database migrations

- `20261218000100` extensions (pgvector, pg_trgm), enums, `set_updated_at()`.
- `20261218000200` company/project/knowledge tables, chunks with `vector(1536)` and FTS.
- `20261218000300` websites, sessions, messages, feedback, leads, site visits, AI config/usage,
  prompts, moderation, admin profiles, audit log.
- `20261218000400` roles, RLS on every table, `chatbot_runtime` role, immutable published
  knowledge, `publish_knowledge_version()`, audit triggers.
- `20261218000500` private Storage bucket (Supabase only).

### Security

- Per-site `frame-ancestors`; `X-Frame-Options: DENY` elsewhere; baseline CSP and headers.
- Least-privilege runtime database role; lead PII unreadable by the public chat path.

### Fixed

- Widget panel could extend above the viewport when the launcher was raised.
- Focus now returns to the launcher after closing (shadow DOM active element).
