# Changelog

## [0.3.0] - 2026-12-18 (local functional build: database, ingestion, RAG, Gemini chat)

### Added

- Local Supabase (Docker) configuration and one-command setup (`pnpm setup:local`).
- Knowledge importer with chunking, embeddings, idempotent versioning and local auto-publish of preliminary knowledge.
- Gemini integration through the Vercel AI SDK; AI SDK mock models for tests and offline work.
- Structured SQL retrieval, alias/trigram project resolution and hybrid (vector + keyword, RRF) search.
- Chat engine with Level 0 routing, follow-up context and grounded, versioned system prompt.
- Chat session and streaming chat APIs; functional chat UI in the widget.
- Docs: `docs/deployment/local-setup.md`.

### Database migrations

- `20261218000700` system publication of preliminary knowledge, company-level links, version content fingerprint.

## [0.2.0] - 2026-12-18 (Phase 2: preliminary company knowledge)

### Added

- Preliminary knowledge from the official website: company profile, history, contacts, links,
  and 10 project records (Bhaavbhumi, Durg Trade Centre, Mangalam City, City Centre, Smart City,
  Mahavir Suncity + Extension, Anantam, Samosaran, Mahavir Trade Centre). All unverified.
- Extraction report with sources, gaps and conflicts (`knowledge-base/extraction-reports/`).
- Knowledge tiers (preliminary / approved) in files, validator, env (`KNOWLEDGE_ALLOW_PRELIMINARY`)
  and database. ADR 0009. DOCX import design (`docs/knowledge-base/knowledge-tiers.md`).
- `bungalow` unit/property type; `projects.parent_project_id` for Suncity sub-projects.

### Changed

- Knowledge-base layout: `preliminary/` and `approved/` replace the Phase 1 placeholder folders.
- Dev seed no longer creates knowledge versions; knowledge comes from the importer.

### Database migrations

- `20261218000600` knowledge tiers, tier-aware visibility and publication, bungalow category,
  project hierarchy.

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
