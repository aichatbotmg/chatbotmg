# 0005: Scope-level knowledge versions with atomic publication

**Decision:** Facts belong to a `knowledge_version` (scope = company, project, faq, sales or
support). `publish_knowledge_version()` (role-checked) moves `in_review` → `published` and the
previous version → `superseded` in one transaction. Published/superseded rows are immutable
(triggers). Rollback = re-publish a copy of an earlier version. The runtime reads only published.
**Alternatives:** per-row `publication_status` (partial-update risk, complex rollback).
**Consequences:** small edits (e.g. one price) need a new version; acceptable at this data size,
and the admin UI will copy the current version automatically.
