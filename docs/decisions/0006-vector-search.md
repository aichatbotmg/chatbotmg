# 0006: pgvector, exact search first, explicit re-indexing

**Decision:** `vector(1536)` column, model recorded per chunk, no HNSW index until measurements
justify it. Changing embedding model/dimension = migration + new version with all chunks
re-embedded, published atomically. `text-embedding-3-small` is a candidate pending multilingual
evaluation.
