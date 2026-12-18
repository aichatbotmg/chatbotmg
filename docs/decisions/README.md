# Architecture Decision Records

| #    | Decision                                                            | Status             |
| ---- | ------------------------------------------------------------------- | ------------------ |
| 0001 | Single Next.js app on Vercel + Supabase; no separate backend        | Accepted           |
| 0002 | iframe + vanilla loader for website integration                     | Accepted           |
| 0003 | Least-privilege `chatbot_runtime` database role for the public API  | Accepted           |
| 0004 | Mock mode guarded by environment validation at build and startup    | Accepted           |
| 0005 | Scope-level knowledge versions with atomic publication              | Accepted           |
| 0006 | pgvector without HNSW initially; embedding changes require re-index | Accepted           |
| 0007 | Site visits are requests, never confirmations                       | Accepted           |
| 0008 | Toolchain pins: TypeScript 6.0, ESLint 9                            | Accepted (revisit) |
| 0009 | Preliminary vs approved knowledge tiers                             | Accepted           |
