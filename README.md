# Mahavir Group AI Chatbot Platform

An independent, embeddable, knowledge-driven real estate assistant for Mahavir Group
(Chhattisgarh, India). Host websites add one `<script>` tag; the chatbot runs in an isolated
iframe served by this app. Knowledge comes from reviewed and published database records, never
from the model's memory or live scraping.

> **Status:** working local build: local Supabase database, knowledge import, hybrid RAG and
> streaming chat with Google Gemini. Knowledge is preliminary (from the public website), not
> management-approved. Admin dashboard is next. Setup: `docs/deployment/local-setup.md`.

## Stack

Next.js 16 (App Router) · React 19 · TypeScript 6 (strict) · Tailwind CSS 4 · Zod 4 ·
Supabase (Postgres + pgvector + RLS, Auth, Storage) · Vercel · Vitest · Playwright · pnpm.
Details and version rationale: `docs/architecture/overview.md`.

## Requirements

- Node.js **22.12 or newer** (`node -v`)
- pnpm 12: `corepack enable` then `corepack prepare pnpm@12.29.0 --activate`
  (or `npm i -g pnpm@12`)

> **Windows + OneDrive:** this folder is inside OneDrive. `node_modules` contains tens of
> thousands of files and syncing it is slow and can corrupt installs. Move the project to a
> non-synced folder (for example `C:\dev\mahavir-ai-chatbot`) or exclude `node_modules` and
> `.next` from OneDrive before running `pnpm install`.

## Local development

Full guide: **`docs/deployment/local-setup.md`** (Docker + local Supabase + Gemini).

```bash
pnpm install
pnpm setup:local                  # Supabase in Docker, migrations, .env.local, knowledge import
pnpm dev                          # http://localhost:3000
pnpm demo:site                    # http://localhost:4000  independent demo host website
```

Open http://localhost:4000 to see the widget on a separate "external" site.

## Commands

| Command            | What it does                                                                                      |
| ------------------ | ------------------------------------------------------------------------------------------------- |
| `pnpm check`       | typecheck + lint + format check + unit/integration tests                                          |
| `pnpm test`        | Vitest: unit tests and database integration tests (in-memory Postgres)                            |
| `pnpm test:e2e`    | Playwright browser tests (first run: `pnpm exec playwright install`)                              |
| `pnpm kb:validate` | Validate all knowledge-base files                                                                 |
| `pnpm kb:schemas`  | Regenerate JSON Schemas for knowledge files                                                       |
| `pnpm build`       | Production build (needs `APP_ENV`; refuses mock mode unless explicitly allowed for local testing) |

Local production build in mock mode (testing only): add `APP_ENV=development`,
`APP_MODE=mock` and `ALLOW_MOCK_IN_PRODUCTION_BUILD=true` to `.env.local`, then
`pnpm build && pnpm start`.

## Environment

All variables are documented in `.env.example` and `docs/deployment/environment-variables.md`.
Production can never start in mock mode.

## Deployment

Not deployed. Accounts (GitHub, Supabase, Vercel, AI provider) will be created later; see
`docs/deployment/external-services.md`. No production resources are created without approval.

## Documentation map

`PROJECT_CONTEXT.md` (start here) · `DEVELOPMENT_PLAN.md` · `TASKS.md` · `CHANGELOG.md` ·
`AGENTS.md` (rules for coding agents) · `docs/` (architecture, database, knowledge base, AI,
security, integration, deployment, decisions).
