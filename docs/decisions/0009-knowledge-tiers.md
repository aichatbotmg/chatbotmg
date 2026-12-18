# 0009: Preliminary and approved knowledge tiers

**Context:** Development needs real-looking data now (from the website), but only
management-approved information may reach customers, and the approved DOCX will arrive later.
**Decision:** A `tier` on knowledge versions and files (`preliminary` | `approved`) with separate
publish histories. Preliminary is served only with `KNOWLEDGE_ALLOW_PRELIMINARY=true` in
development/test; approved always wins. The DOCX importer produces approved-tier data in the same
structures, so no application changes are needed when it arrives.
**Consequences:** retrieval queries must prefer approved over preliminary per project and field.
