# Knowledge ingestion architecture (Phase 3)

```mermaid
flowchart TD
  U[Upload / import / website re-import] --> V[Validate type by magic bytes, size, schema]
  V --> H[SHA-256 hash → duplicate / unchanged?]
  H -- unchanged --> S[Skip, record]
  H -- new/changed --> X[Extract text: Markdown, PDF, DOCX, CSV, XLSX; OCR → flag for review]
  X --> N[Normalise: Unicode NFKC, whitespace, keep headings and tables]
  N --> D[Draft knowledge version: structured rows + documents]
  D --> C[Chunk by headings, ~300–600 tokens, small overlap]
  C --> E[Embed in batches; record model + dimensions]
  E --> R[Admin review: diff vs published version]
  R -- approve --> P[publish_knowledge_version: atomic supersede]
  P --> I[Invalidate caches tagged with scope + knowledge version]
  R -- reject --> J[Version rejected, nothing published]
```

- **Idempotency:** `ingestion_jobs.idempotency_key = hash(source + content + target scope)`;
  repeated runs do not duplicate rows (unique `(knowledge_version_id, content_sha256)`).
- **Durability:** jobs record attempts, progress and errors; large jobs move to Supabase Queues.
- **Never at conversation time:** documents are parsed and embedded during ingestion only;
  conversations embed the _query_ when semantic retrieval is needed.
- **Re-indexing:** a new embedding model creates a new draft version with all chunks re-embedded;
  publishing switches atomically. Mixed embedding models within one published version are
  rejected.
- **Untrusted content:** document text is data. Instructions inside documents are never followed.
