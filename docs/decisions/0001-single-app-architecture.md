# 0001: Single Next.js application on Vercel with Supabase

**Context:** The brief requires an independent, maintainable platform with low ops overhead.
**Decision:** One Next.js App Router app (UI, Route Handlers, admin) on Vercel; Supabase for
Postgres, Auth and Storage; pgvector instead of a vector DB.
**Alternatives:** separate API server (Render), dedicated vector DB, microservices. Rejected:
more moving parts, no measured need.
**Consequences:** one deploy, one codebase; heavy ingestion may later need a queue worker.
