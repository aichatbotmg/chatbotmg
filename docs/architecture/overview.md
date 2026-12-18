# Architecture overview

Status: **approved for Phase 1**; revisit at the end of each phase. Sections map to the
planning items in the project brief (section 35).

## 1. Proposed final architecture

One Next.js application on Vercel serves three surfaces, backed by one Supabase project:

| Surface                | Path                                     | Who uses it                           |
| ---------------------- | ---------------------------------------- | ------------------------------------- |
| Loader script          | `/widget.js`                             | Any host website (one `<script>` tag) |
| Chat iframe + chat API | `/embed/[site]`, `/api/chat/*` (Phase 4) | Website visitors                      |
| Admin dashboard        | `/admin/*` (Phase 7)                     | Authorised Mahavir Group staff        |

```mermaid
flowchart LR
  subgraph Host["Host website (any stack, any hosting)"]
    L["widget.js launcher<br/>(shadow DOM)"]
  end
  subgraph Vercel["Vercel: Next.js app"]
    E["/embed/[site]<br/>chat UI (iframe)"]
    P["proxy.ts<br/>per-site frame-ancestors"]
    API["/api/chat<br/>validate → moderate → route → retrieve → generate → validate"]
    ADM["/admin<br/>Supabase Auth + RBAC"]
  end
  subgraph Supabase
    PG[("PostgreSQL<br/>pgvector · FTS · pg_trgm · RLS")]
    ST[("Storage<br/>private documents")]
    AU["Auth (admins)"]
  end
  AI["AI providers<br/>OpenAI / Gemini / Anthropic"]
  R[("Upstash Redis<br/>rate limits · cache")]
  L -- "lazy iframe + postMessage (origin-checked)" --> E
  E --> API
  P -.-> E
  API -- "chatbot_runtime role (least privilege)" --> PG
  API --> AI
  API --> R
  ADM -- "user JWT + RLS" --> PG
  ADM --> ST
  ADM --> AU
```

Request path for one customer message (Phase 4 target):

1. **Validate** session token, size, rate limits (Redis) → reject early, no AI cost.
2. **Moderate** with deterministic multilingual rules; provider moderation only when needed.
3. **Route** (Level 0–3, see `docs/ai/retrieval-and-routing.md`). Greetings, contact info, links
   and clear abuse are answered without any AI call.
4. **Retrieve** in parallel: structured SQL facts (authoritative) + hybrid chunks (vector + FTS
   fused with Reciprocal Rank Fusion), filtered to _published_ versions and the site's project.
5. **Generate** with one model call, retrieved knowledge passed as untrusted data.
6. **Validate output**: critical facts (price, availability, RERA, possession) are rendered from
   structured records through templates, not free model text.
7. **Stream** to the iframe; log usage, latency and cost estimates.

## 2. Technology stack and justification

Versions verified on 2026-12-18 against the npm registry and the documentation bundled with the
installed Next.js (`node_modules/next/dist/docs`). Exact versions are pinned by `pnpm-lock.yaml`.

| Package                                  | Version           | Why                                                          | Notes                                                                                                                                    |
| ---------------------------------------- | ----------------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Next.js (App Router)                     | 16.5.3            | Required stack; Route Handlers, `proxy.ts`, Cache Components | `middleware` is now `proxy` in Next 16                                                                                                   |
| React                                    | 19.3.1            | Required by Next                                             |                                                                                                                                          |
| TypeScript                               | 6.0.3             | Strict typing                                                | **TS 7.1 exists but typescript-eslint supports <6.1**, so 6.0 is pinned                                                                  |
| ESLint                                   | 9.39.x            | Linting via `eslint-config-next`                             | ESLint 10 is not yet supported by `eslint-plugin-react/import/jsx-a11y`; 9.x is flagged deprecated by npm, upgrade when plugins catch up |
| Tailwind CSS                             | 4.3               | Required                                                     | via `@tailwindcss/turbopack`                                                                                                             |
| shadcn/ui                                | to be initialised | Required                                                     | Registry unreachable from the build sandbox; run `pnpm dlx shadcn@latest init` (see TASKS.md)                                            |
| Zod                                      | 4.6.7             | Runtime validation, JSON Schema generation                   |                                                                                                                                          |
| Vitest                                   | 5.1.2             | Unit/integration tests                                       |                                                                                                                                          |
| Playwright                               | 1.66.1            | E2E/browser tests                                            |                                                                                                                                          |
| PGlite + pgvector                        | 0.6.3 / 0.1.3     | Test migrations and RLS without Docker                       | Dev-only; not a Supabase replacement                                                                                                     |
| tsx                                      | 4.23              | Run TypeScript scripts                                       | Dev-only                                                                                                                                 |
| Vercel AI SDK (`ai`)                     | 7.x               | Phase 4                                                      | Not installed yet (no unused dependencies)                                                                                               |
| `@supabase/supabase-js`, `@supabase/ssr` | 2.120 / 0.12      | Phase 3/7                                                    | Not installed yet                                                                                                                        |

Deliberately **not** used: separate backend, dedicated vector DB, MongoDB/Firebase, Kubernetes,
multi-agent frameworks, WebSockets, heavy orchestration libraries (brief §3.6).

## 3. System diagram

See section 1. Database relationships: `docs/database/schema.md`.

## 4–11. Detailed designs

| Topic                            | Document                                    |
| -------------------------------- | ------------------------------------------- |
| Database relationship design     | `docs/database/schema.md`                   |
| Knowledge-base structure         | `docs/knowledge-base/file-formats.md`       |
| Website extraction strategy      | `docs/knowledge-base/website-extraction.md` |
| Ingestion architecture           | `docs/knowledge-base/ingestion.md`          |
| Hybrid retrieval + query routing | `docs/ai/retrieval-and-routing.md`          |
| Moderation + domain restriction  | `docs/ai/moderation-and-guardrails.md`      |
| Security architecture            | `docs/security/security-architecture.md`    |

## 12. Folder structure

```text
src/
  app/            routes: embed/[site], api/health, api/widget-config/[site]; later api/chat, admin
  components/     chatbot/ (UI), admin/ (Phase 7), ui/ (shadcn)
  features/       domain modules: websites, embed, knowledge (later projects, leads, moderation…)
  lib/            env, ai, security, utils (later retrieval, embeddings, ingestion, supabase, cache, monitoring)
  config/         development seed configuration
  instrumentation.ts, proxy.ts
public/widget.js  stable embeddable loader (plain JS)
supabase/         migrations/, seed.sql
knowledge-base/   preparation files, schemas, templates
scripts/          ingest/, crawl/ (Phase 2), maintenance/
tests/            unit/, integration/, e2e/, support/
examples/         independent demo host website
docs/             this documentation
```

Refinement versus the brief's suggested tree: folders are created when they get their first real
file, not up front, to avoid empty scaffolding. `features/` holds domain logic shared by API and
admin; `lib/` holds infrastructure adapters.

## 13–18

| Item                                      | Where                                  |
| ----------------------------------------- | -------------------------------------- |
| Phase plan                                | `DEVELOPMENT_PLAN.md`                  |
| External services                         | `docs/deployment/external-services.md` |
| Performance strategy                      | `docs/operations/performance.md`       |
| AI evaluation strategy                    | `docs/ai/evaluation-strategy.md`       |
| Technical risks                           | section "Risks" below                  |
| Assumptions needing business verification | `PROJECT_CONTEXT.md` → Assumptions     |

## Recommended simplifications to the brief

These keep every core objective while removing complexity that is not yet justified:

1. **Merge logical tables.** `project_infrastructure` → `project_amenities.kind`; `admin_roles` →
   a Postgres enum on `admin_profiles`; `knowledge_versions` doubles as the publication record.
2. **Scope-level versioning instead of per-row publication flags.** One `publish_knowledge_version()`
   transaction supersedes the previous version, giving atomic publish and one-step rollback (ADR 0005).
3. **No HNSW index initially.** Exact vector search is fast and exact at the expected size
   (hundreds–low thousands of chunks); add HNSW when measured latency requires it.
4. **No reranker until evaluation shows a gain**, and no separate classification model call for
   messages the deterministic router already handles.
5. **Supabase Queues only for large ingestion jobs.** Small imports run inline in admin actions with
   idempotency keys; the `ingestion_jobs` table is ready for a queue later.
6. **Embedding model choice is the riskiest assumption** (Hindi/Hinglish quality). Evaluate
   `text-embedding-3-small` against a multilingual alternative on the eval set before indexing.
7. **150–200 eval questions need real, approved answers.** Generate question drafts early (Phase 2)
   but have the sales team approve expected answers; the dataset is a business artefact.

## Risks

| Risk                                        | Impact                  | Mitigation                                                                                      |
| ------------------------------------------- | ----------------------- | ----------------------------------------------------------------------------------------------- |
| Website content incomplete or outdated      | Wrong answers           | Draft-only import, admin verification, null over guess, "contact sales" fallback                |
| Hindi/Hinglish retrieval quality            | Missed answers          | Multilingual eval, alias/transliteration table, trigram matching, `simple` FTS config           |
| Price/availability staleness                | Legal/commercial harm   | Effective/expiry dates, templated rendering, stale → hand off to sales                          |
| Prompt injection via documents              | Data leak, false claims | Retrieved text treated as data, runtime DB role cannot read leads/admin data, output validation |
| AI cost spikes / abuse                      | Budget                  | Redis rate limits, per-session/daily/monthly caps, Level 0 answers without AI                   |
| Third-party storage restrictions in iframes | Lost sessions           | Token in memory/postMessage, not third-party cookies (Phase 4)                                  |
| Host site CSP blocks the widget             | Widget fails to load    | Documented one-time CSP additions for the host developer                                        |
| Next.js 16 / TS / ESLint version churn      | Build breaks            | Lockfile pins, AGENTS.md rule to read bundled Next docs                                         |
