# Knowledge tiers: preliminary vs approved

|                              | Preliminary                                                                    | Approved                                             |
| ---------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------- |
| Source                       | Official website, extracted 2026-12-18                                         | Management-approved DOCX (and later admin edits)     |
| Folder                       | `knowledge-base/preliminary/`                                                  | `knowledge-base/approved/` (generated from the DOCX) |
| `meta.knowledgeTier`         | `preliminary` (can never be `approved`)                                        | `approved`                                           |
| DB `knowledge_versions.tier` | `preliminary`                                                                  | `approved`                                           |
| Served to customers          | Only if `KNOWLEDGE_ALLOW_PRELIMINARY=true` **and** APP_ENV is development/test | Always, once published                               |
| Precedence                   | Fallback only                                                                  | Wins on any overlap                                  |

Enforcement: Zod schemas and the validator (tier must match folder), env validation (flag rejected
in staging/production), database (`is_published_version()` hides preliminary versions unless the
session sets `app.allow_preliminary_knowledge = 'on'`; separate publish history per tier).

## Importing the approved DOCX (Phase 3 design)

1. Admin uploads the DOCX in the dashboard (or `pnpm kb:import-docx <file>` locally).
2. Convert to structured HTML/Markdown (mammoth), keeping headings and tables.
3. Parse by an agreed heading layout (template to be shared with management):
   `Company` → profile, contacts; `Project: <name>` → Overview, Location, Configurations (table),
   Pricing (table, with effective date), Availability (table, with as-of date), Amenities (table
   with status), Connectivity (table with distance + method), Links, Policies, FAQs.
4. Map tables to the same JSON/CSV schemas; free text to Markdown documents.
5. Validate; show the administrator a diff against the current approved version.
6. On approval: create an `approved` version per scope, chunk + embed, publish atomically.
   Unparseable sections are reported for manual entry rather than guessed.
