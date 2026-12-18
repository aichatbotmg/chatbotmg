# Knowledge file formats

Files live in `knowledge-base/preliminary/` (website-derived) and `knowledge-base/approved/` (management-approved); see `knowledge-tiers.md`. They and are validated by `pnpm kb:validate`
(`src/features/knowledge/file-schemas.ts`). JSON files reference generated JSON Schemas
(`knowledge-base/schemas/`, regenerate with `pnpm kb:schemas`) so editors such as VS Code
validate while typing.

| File                                                                                                            | Format                         | Purpose                               |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------ | ------------------------------------- |
| `<tier>/company/company-details.json`                                                                           | JSON                           | Company identity facts                |
| `company/contact-information.json`, `sales/sales-contacts.json`                                                 | JSON                           | Verified contact points               |
| `company/company-faqs.json`, `projects/*/faqs.json`                                                             | JSON                           | Approved FAQ answers (Level 1)        |
| `company/company-profile.md`, `projects/*/description.md`, `policies.md`, `sales/*.md`, `customer-support/*.md` | Markdown                       | Descriptive knowledge → chunks        |
| `projects/*/project.json`                                                                                       | JSON                           | Basic, legal and location facts       |
| `projects/*/unit-types.json`                                                                                    | JSON                           | Configurations and measured areas     |
| `projects/*/amenities.json`, `infrastructure.json`                                                              | JSON                           | Items with status                     |
| `projects/*/connectivity.json`                                                                                  | JSON                           | Places, distances, measurement method |
| `projects/*/links.json`                                                                                         | JSON                           | https links only                      |
| `projects/*/pricing.csv`, `availability.csv`                                                                    | CSV                            | Dated, time-sensitive tables          |
| Excel (`.xlsx`)                                                                                                 | Admin bulk import (Phase 3/7)  | Converted to the same row schemas     |
| PDF / DOCX                                                                                                      | Supporting documents (Phase 3) | Extracted to Markdown, reviewed       |

## Rules

1. Unknown → `null`. Never guess, never copy marketing claims as guarantees.
2. Every fact has a `verificationStatus` (`unverified` until an administrator checks it).
3. Every file has `meta`: source type and URLs, extraction and verification dates, version,
   `publicationStatus` (`draft` → `in_review` → `published`) and `approvalStatus`.
   `published` requires `approved` and `approvedBy` (schema-enforced).
4. A `verified` RERA status requires a registration number; a verified distance requires a
   measurement method; any area requires `areaUnit`.
5. Prices and availability always carry dates; CSV dates are ISO (`2026-01-31`,
   `2026-01-31T10:00:00+05:30`).
6. Markdown: one topic per heading; do not put prices/availability in Markdown.
7. Never commit confidential documents or customer data (see `knowledge-base/documents/README.md`).
