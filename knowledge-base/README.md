# Knowledge base (preparation files)

Draft and template files used to prepare, review and import company knowledge. **PostgreSQL is
the source of truth once knowledge is imported and published**; these files are not read during
customer conversations. Format rules: docs/knowledge-base/file-formats.md.

- `company/`, `sales/`, `customer-support/`: company-level knowledge
- `projects/<slug>/`: per-project files (see `templates/project/` for the full set)
- `documents/`: local-only source documents (git-ignored)
- `schemas/`: generated JSON Schemas (`pnpm kb:schemas`)
- `extraction-reports/`: website import reports (Phase 2)

Everything currently here is **draft**: only names, identifiers, the official website address and
the state named in the project brief are filled in. Validate with `pnpm kb:validate`.
