<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

# Agent guide: Mahavir Group AI Chatbot

Shared rules for every AI coding agent (Claude, Antigravity, others). Read `PROJECT_CONTEXT.md`
first, then `TASKS.md`. The repository, not chat history, is the source of context.

## Workflow

1. Inspect before changing: read the files you will touch and the related docs.
2. Work in the current phase only (`DEVELOPMENT_PLAN.md`). Do not start a later phase until the
   current one is tested and reported.
3. After each meaningful change run `pnpm check`; for widget/embed changes also `pnpm test:e2e`.
4. Update `TASKS.md`, `PROJECT_CONTEXT.md` (status), `CHANGELOG.md` and the relevant `docs/` page.
   Record significant decisions as an ADR in `docs/decisions/`.
5. Report honestly: what ran, actual results, what is mocked, what is unverified.

## Architecture rules

- Server-only code imports `server-only`; secrets are read only via `getServerEnv()`
  (`src/lib/env/server.ts`), never `process.env` elsewhere, never in client components or
  `public/`.
- AI access goes through `createAiProviders()` (`src/lib/ai/providers.ts`); no direct SDK calls
  elsewhere. No hardcoded model ids or prices.
- The model never writes SQL. Use parameterised, predefined queries.
- Critical facts (price, availability, RERA, possession, approvals) come from structured,
  published records, rendered via templates.
- Public chat path uses the `chatbot_runtime` DB role, never the Supabase secret key.
- Keep `public/widget.js` dependency-free and backward-compatible; keep its message constants in
  sync with `src/features/embed/protocol.ts`.
- With Cache Components enabled, request-time data must sit under `<Suspense>` or after
  `await connection()`.
- `features/` = domain logic; `lib/` = infrastructure adapters. No circular imports.

## Coding conventions

TypeScript strict (`noUncheckedIndexedAccess`), no `any`, Zod at every boundary, `type` imports,
kebab-case files, small modules, Prettier (100 cols). Tests next to their layer in `tests/`.

## Security requirements

Never commit secrets, `.env.local`, customer data or confidential documents. Treat user input,
website content and documents as untrusted data. Server-side authorisation for every admin action.
Redact PII from logs and telemetry.

## Restrictions on destructive changes

Ask first before: deleting or rewriting migrations that may have been applied (add new
migrations instead), dropping tables/columns, deleting knowledge files, force-pushing, changing
the stack (see ADRs), creating external accounts, deploying, or anything that costs money.

## Business rules (never violate)

Never invent project facts, prices, discounts, inventory, RERA data, approvals, possession dates or
returns. Unknown = null / "not available, contact sales". Website data is draft until approved.
Site visits are requests, not confirmations. Mock functionality is never "complete".
