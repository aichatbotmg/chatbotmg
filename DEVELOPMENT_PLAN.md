# Development plan

Each phase ends with tests, a status report and updates to TASKS.md / PROJECT_CONTEXT.md.

| Phase                 | Scope                                                                                                                                   | Depends on                     | Acceptance criteria                                                                                                        | Status           |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| 1 Foundation          | Scaffold, env + mock mode, docs, tests; plus schema/migrations, KB structure, widget + demo (pulled forward by client choice)           | none                           | `pnpm check` green; build green; prod refuses mock; e2e widget tests green                                                 | **Done**         |
| 2 Company knowledge   | Controlled crawler, extraction report, draft JSON/MD/CSV per project, gaps/conflicts list                                               | Internet access to the website | Report lists every page, hash, mapping, gap and conflict; all files validate; nothing marked verified without staff review | Next             |
| 3 DB & ingestion      | Apply migrations to Supabase (staging), importers for JSON/CSV/XLSX/MD/PDF/DOCX, chunking, embeddings, versioning, publish/rollback     | Supabase account               | Idempotent imports; atomic publish verified on Supabase; RLS verified with real roles                                      |                  |
| 4 AI & retrieval      | AI SDK providers, routing 0–3, hybrid retrieval + RRF, grounding templates, moderation, streaming, eval harness                         | OpenAI key (mock until then)   | Eval set ≥150 cases drafted; mock and real runs reported separately                                                        |                  |
| 5 Customer UI         | Chat UI, cards, comparisons, links, lead + site visit forms, feedback, a11y, error states                                               | 4                              | Keyboard/screen-reader checks, mobile tests, lead saved only after DB commit                                               |                  |
| 6 Integration         | Multi-site configs from DB, host CSP guide, SPA/strict-CSP host tests                                                                   | 3, 5                           | Works on demo hosts incl. restrictive CSP and storage-partitioned browsers                                                 | Partly done in 1 |
| 7 Admin               | Auth + MFA, projects, knowledge review/publish/rollback, conversations, leads, AI config, moderation, widget settings, analytics, audit | 3                              | Server-side permission tests per role                                                                                      |                  |
| 8 Hardening           | Redis rate limits, spend reservation, caching, Turnstile (if needed), Sentry/Langfuse with redaction, load tests, failure tests         | 4–7                            | k6 at 10/25/50 users; failure scenarios pass                                                                               |                  |
| 9 Evaluation & launch | Real accounts, model comparison, verified knowledge, security review, staging → production, domain, host integration                    | all                            | Launch criteria in the brief §33 all met; business sign-off                                                                |                  |

## Production launch requirements

The full checklist is the brief §33. Notably: real AI and DB integration tested; knowledge
approved; ≥95% factual accuracy on the approved eval set with zero critical-fact errors;
rate limiting and spend controls live; backups restored in a drill; privacy review done;
management approval.
