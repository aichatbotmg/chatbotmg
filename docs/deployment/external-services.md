# External services

Nothing has been created or purchased. Pricing, free-tier limits and commercial-use terms were
**not verified** from the build environment (no internet access to vendor sites); confirm them on
each vendor's official pages when creating accounts. Use one dedicated company email for all
accounts, with MFA, and add a second owner/admin to each.

| Service                      | Mandatory?               | Needed from             | Environment variables                                                                                                     | Failure behaviour                            |
| ---------------------------- | ------------------------ | ----------------------- | ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Git (local)                  | Yes                      | Now                     | none                                                                                                                      | none; no account required                    |
| GitHub                       | Yes (for CI/CD + Vercel) | Before first deploy     | none in app                                                                                                               | Local development unaffected                 |
| Supabase (DB, Auth, Storage) | Yes                      | Phase 3 (real DB tests) | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `DATABASE_URL_CHATBOT_RUNTIME` | Live mode refuses to start without them      |
| Vercel                       | Yes                      | Staging deploy          | set in Vercel UI                                                                                                          | n/a                                          |
| OpenAI API                   | Yes (initial provider)   | Phase 4 real AI tests   | `OPENAI_API_KEY`, `AI_PRIMARY_*`, `EMBEDDING_*`                                                                           | Fallback provider or "contact sales" message |
| Upstash Redis                | Yes before public launch | Phase 8                 | `UPSTASH_REDIS_REST_URL/TOKEN`                                                                                            | Production refuses to start without it       |
| Google Gemini API            | Optional                 | Model comparison        | `GOOGLE_GENERATIVE_AI_API_KEY`                                                                                            | Not used if unset                            |
| Anthropic API                | Optional                 | Model comparison        | `ANTHROPIC_API_KEY`                                                                                                       | Not used if unset                            |
| Sentry                       | Recommended              | Phase 8                 | `SENTRY_DSN`                                                                                                              | Errors logged locally only                   |
| Langfuse                     | Optional                 | Phase 4–8               | `LANGFUSE_*`                                                                                                              | No AI traces                                 |
| Cloudflare Turnstile         | Optional (on abuse)      | Phase 8                 | `TURNSTILE_SECRET_KEY`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY`                                                                  | Rate limits only                             |
| Transactional email          | Optional                 | Lead notifications      | (Phase 5)                                                                                                                 | Leads still saved; dashboard shows them      |

Plan guidance for a commercial production app: Vercel's hobby tier is for non-commercial use, so
plan for a paid team plan; Supabase production should be on a paid plan with backups (and PITR if
budget allows) in a region near India; measure latency from India before choosing regions.
Verify all of this on the vendors' current pages.

Per-service setup steps, verification and security notes: `docs/deployment/supabase-setup.md`
(Supabase) and the Phase 9 deployment guide (to be written when accounts exist).
