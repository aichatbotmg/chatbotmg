# Performance strategy

- **Loader:** ~10 KB plain JS, `defer`, no framework, config fetched at idle; iframe loads on first open.
- **Per message:** reject early (validation, rate limits), Level 0/1 answers without generation,
  parallel retrieval, small context (3–6 chunks, compact conversation summary), one model call,
  streaming, timeouts and cancellation, retries with backoff only on retryable errors.
- **Database:** pooled connections, indexes on version filters, GIN FTS and trigram, exact vector
  scan until HNSW is justified by measurement.
- **Caching:** approved FAQ answers and structured lookups keyed by site/project/language/version;
  invalidated on publication. Never cache personalised replies or stale prices.
- **Metrics:** widget load, validation, moderation, classification, embedding, retrieval,
  DB time, TTFT, total time, p50/p95, cache hit rate, tokens, cost per conversation.
- **Targets (engineering, not guarantees):** FAQ 100–500 ms; direct DB 200–1000 ms;
  standard TTFT 0.8–2.5 s; complex TTFT 2–7 s. Load tests with k6 at 10/25/50 concurrent users.
- **Regions:** choose Vercel function region and Supabase region together; measure from India.
