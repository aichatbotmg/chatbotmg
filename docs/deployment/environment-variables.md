# Environment variables

The authoritative list with comments is `.env.example`; validation rules live in
`src/lib/env/schema.ts` (tested in `tests/unit/env.test.ts` and `env-example.test.ts`).

| Rule                                                  | Effect                                                                                                                                     |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `APP_MODE=mock` only with `APP_ENV=development\|test` | staging/production refuse to build or start in mock mode                                                                                   |
| `NODE_ENV=production` requires explicit `APP_ENV`     | `next build` / `next start` fail without it                                                                                                |
| Mock + production Node build                          | needs `ALLOW_MOCK_IN_PRODUCTION_BUILD=true` (local e2e only, rejected elsewhere)                                                           |
| `VERCEL_ENV=production`                               | must have `APP_ENV=production`                                                                                                             |
| `APP_MODE=live`                                       | Supabase URL/keys, runtime DB URL, session secret, primary provider/model, embedding model and each configured provider's key are required |
| `APP_ENV=production`                                  | Upstash Redis and daily/monthly AI spend limits are required                                                                               |
| Paired optional services                              | Upstash URL+token, Langfuse keys, Turnstile keys must be set together                                                                      |

Validation runs twice: when Next loads its config (dev, build, start) and in
`src/instrumentation.ts` when a server starts. Errors list variable names only, never values.

Recommended Vercel setup: Development → `APP_ENV=development, APP_MODE=live` (real dev Supabase),
Preview → `APP_ENV=staging, APP_MODE=live`, Production → `APP_ENV=production, APP_MODE=live`.
