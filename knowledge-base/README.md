# Knowledge base (preparation files)

Files used to prepare, review and import company knowledge. **PostgreSQL is the source of truth
once knowledge is imported and published**; these files are never read during conversations.

- `preliminary/`: website-derived knowledge (2026-12-18), unverified, local testing only
- `approved/`: management-approved knowledge (generated from the approved DOCX; empty for now)
- `templates/`: one example of every file type
- `schemas/`: generated JSON Schemas (`pnpm kb:schemas`)
- `documents/`: local-only source documents (git-ignored)
- `extraction-reports/`: what was extracted, from where, gaps and conflicts

Rules: `docs/knowledge-base/file-formats.md` and `docs/knowledge-base/knowledge-tiers.md`.
Validate with `pnpm kb:validate`.
