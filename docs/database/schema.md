# Database schema

Migrations: `supabase/migrations/` (apply in filename order). Dev seed: `supabase/seed.sql`.
Tested locally by `tests/integration/database.test.ts` (PGlite + pgvector + Supabase role shim).
Final verification must happen on a real Supabase project (Phase 3/9).

## Relationship overview

```mermaid
erDiagram
  projects ||--o{ knowledge_versions : "scope=project"
  projects ||--o{ project_aliases : has
  knowledge_versions ||--o| company_profile : contains
  knowledge_versions ||--o| project_profiles : contains
  knowledge_versions ||--o{ project_unit_types : contains
  knowledge_versions ||--o{ project_pricing : contains
  knowledge_versions ||--o{ project_availability : contains
  knowledge_versions ||--o{ project_amenities : contains
  knowledge_versions ||--o{ project_connectivity : contains
  knowledge_versions ||--o{ project_links : contains
  knowledge_versions ||--o{ faqs : contains
  knowledge_versions ||--o{ knowledge_documents : contains
  knowledge_documents ||--o{ knowledge_chunks : "split into"
  project_unit_types ||--o{ project_pricing : priced
  project_unit_types ||--o{ project_availability : stocked
  knowledge_sources ||--o{ project_profiles : "source of"
  websites ||--o{ chat_sessions : hosts
  chat_sessions ||--o{ chat_messages : contains
  chat_messages ||--o| conversation_feedback : rated
  websites ||--o{ leads : "source of"
  leads ||--o{ lead_notes : has
  leads ||--o{ site_visit_requests : requests
  auth_users ||--o| admin_profiles : "is admin"
```

## Key design decisions

- **Scope-level knowledge versions** (ADR 0005). Each fact row has `knowledge_version_id`. A
  version covers one scope: `company`, one `project`, `faq`, `sales` or `support`. Only
  `publish_knowledge_version()` can publish; it supersedes the scope's current version in the same
  transaction. Rows of published or superseded versions are immutable (trigger-enforced).
  Rollback = copy an old version into a new draft and publish it (history is never rewritten).
- **Project identity vs facts.** `projects` (slug, archived) and `project_aliases` are stable and
  unversioned; descriptive facts live in versioned tables.
- **Measurement types are separate columns** (`plot_area`, `construction_area`, `carpet_area`,
  `built_up_area`, `super_built_up_area`) with a required `area_unit`.
- **Time-sensitive facts carry dates**: pricing `effective_from`/`valid_until`; availability
  `as_of`/`valid_until`. Application code treats expired rows as stale and hands off to sales.
- **Embeddings** are `vector(1536)` with `embedding_model` recorded per chunk. Changing model or
  dimension = migration + full re-index into a new version (ADR 0006). No HNSW index yet.
- **Full-text search** uses the `simple` configuration (no English stemming) so Hindi and
  Hinglish tokens are not mangled. Trigram indexes support misspelled aliases and FAQ matching.
- **Consolidations**: amenities + infrastructure share `project_amenities.kind`; admin roles are a
  Postgres enum; `knowledge_versions` is the publication/approval record.

## Authoritative source per field

| Information                                    | Authoritative record                        | Never from             |
| ---------------------------------------------- | ------------------------------------------- | ---------------------- |
| Project name, category, status, location, RERA | `project_profiles` (published)              | Chunks or model memory |
| Unit configurations and areas                  | `project_unit_types`                        | Brochure text          |
| Prices                                         | `project_pricing` within validity dates     | Any descriptive text   |
| Availability                                   | `project_availability` within validity      | Any descriptive text   |
| Amenity status                                 | `project_amenities.status`                  | Marketing copy         |
| Distances                                      | `project_connectivity` (with method)        | Model estimates        |
| Links (brochure, tour, map)                    | `project_links` (https only)                | Model-generated URLs   |
| Contact details                                | `company_profile`, website `contact` config | Model output           |
| Descriptions, policies, processes              | `knowledge_documents` / `knowledge_chunks`  | n/a                    |

If a structured record conflicts with a document, the structured record wins; unresolved
conflicts are marked `conflicting` and the chatbot hands off instead of guessing.

## Roles and Row Level Security

RLS is enabled on every public table (asserted by tests). See
`docs/security/security-architecture.md` for the matrix. Summary:

| Role                                         | Access                                                                                                                                                                    |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `anon`                                       | none                                                                                                                                                                      |
| `authenticated` without `admin_profiles` row | none                                                                                                                                                                      |
| `analyst`                                    | read knowledge/config, usage, feedback, gaps, moderation; **no** leads or raw conversations                                                                               |
| `sales`                                      | read knowledge; read/update leads, notes, site visits                                                                                                                     |
| `knowledge_manager`                          | write knowledge; publish; read conversations; review gaps/moderation                                                                                                      |
| `super_admin`                                | everything, including admin users, config, audit log                                                                                                                      |
| `chatbot_runtime`                            | read **published** knowledge, active sites/config; insert sessions, messages, leads, visit requests, usage, moderation events; cannot read lead PII, admin data or drafts |
| `service_role`                               | bypasses RLS; server-side admin/ingestion code and migrations only                                                                                                        |

## Backup and restoration

- Supabase daily backups depend on the plan; Point-in-Time Recovery is an add-on. **Verify the
  current plan features on supabase.com before launch** (not verified from this environment).
- Recommended for production: a plan with daily backups plus PITR, and a weekly logical
  `pg_dump` (schema + data, excluding `chat_messages` beyond the retention period) stored
  encrypted outside Supabase.
- Restoration drill (required before launch, then quarterly): restore the latest backup into a
  staging project, run `pnpm test` integration checks against it, and confirm row counts of
  `projects`, published `knowledge_versions`, `leads`.
- Knowledge mistakes are fixed by publishing a new version, not by restoring the database.
