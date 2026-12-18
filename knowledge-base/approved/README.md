# Approved knowledge (management-approved)

Empty until Mahavir Group management approves the final company and project information.

The approved DOCX is imported through the ingestion pipeline (Phase 3): it is converted to the
same JSON / Markdown / CSV structures as `preliminary/` (with `knowledgeTier: "approved"`), shown to
an administrator as a diff, and published as **approved** knowledge versions. Approved knowledge
always takes precedence; preliminary knowledge is used only when explicitly enabled for local
testing (`KNOWLEDGE_ALLOW_PRELIMINARY=true`, development/test only).
