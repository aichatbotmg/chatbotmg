# Local setup (Windows): real database + real Gemini

Everything runs on your PC: Next.js, Supabase (Postgres + pgvector + Auth + Storage in Docker),
the knowledge importer and the chat. No hosted accounts are needed.

## One-time prerequisites

1. **Node.js 22.12+**: `node -v`
2. **pnpm**: `corepack enable` then `corepack prepare pnpm@12.29.0 --activate`
3. **Docker Desktop** (PowerShell as Administrator):
   `wsl --install`, then `winget install -e --id Docker.DockerDesktop`, restart, open Docker
   Desktop until it shows _Engine running_. Check with `docker --version`.

## First run (from `C:\mahavir-ai-chatbot`)

```powershell
pnpm install
pnpm setup:local
```

`setup:local` runs, in order:

| Step | Command          | What it does                                                                                                         |
| ---- | ---------------- | -------------------------------------------------------------------------------------------------------------------- |
| 1    | `pnpm db:start`  | Starts local Supabase in Docker (first time downloads images: several minutes)                                       |
| 2    | `pnpm db:reset`  | Applies all migrations in `supabase/migrations` and the dev seed                                                     |
| 3    | `pnpm db:env`    | Enables the `chatbot_runtime` login with a random password and writes all database/Supabase values into `.env.local` |
| 4    | `pnpm kb:import` | Imports `knowledge-base/preliminary` (chunks + Gemini embeddings) and publishes it locally                           |

Then start the app and the demo host site in two terminals:

```powershell
pnpm dev          # http://localhost:3000
pnpm demo:site    # http://localhost:4000  <- open this and click "Chat with us"
```

Supabase Studio (database browser): http://localhost:54323

## `.env.local` for live Gemini

`pnpm db:env` fills the database lines. The AI lines must be present (already prepared):

```
APP_ENV=development
APP_MODE=live
KNOWLEDGE_ALLOW_PRELIMINARY=true
AI_PRIMARY_PROVIDER=google
AI_PRIMARY_MODEL=gemini-3.8-flash
EMBEDDING_PROVIDER=google
EMBEDDING_MODEL=gemini-embedding-001
EMBEDDING_DIMENSIONS=1536
GOOGLE_GENERATIVE_AI_API_KEY=<your key>
```

`.env.local` is git-ignored and read only on the server. To work offline without Gemini, set
`APP_MODE=mock` and run `pnpm kb:import` again (it re-embeds with mock vectors automatically;
switch back the same way).

## Everyday commands

| Task                                    | Command                                                                   |
| --------------------------------------- | ------------------------------------------------------------------------- |
| Stop / start Supabase                   | `pnpm db:stop` / `pnpm db:start`                                          |
| Rebuild the database from migrations    | `pnpm db:reset`, then `pnpm db:env` and `pnpm kb:import`                  |
| Re-import after editing knowledge files | `pnpm kb:validate` then `pnpm kb:import` (unchanged projects are skipped) |
| Run all checks                          | `pnpm check`                                                              |
| Browser tests                           | `pnpm exec playwright install` once, then `pnpm test:e2e`                 |

## Troubleshooting

- **`supabase start` fails**: make sure Docker Desktop is running; ports 54321–54327 must be free.
- **Chat says "knowledge database is not running"**: `DATABASE_URL_CHATBOT_RUNTIME` is missing; run `pnpm db:env`, restart `pnpm dev`.
- **Chat answers "not available" for everything**: run `pnpm kb:import`; check `KNOWLEDGE_ALLOW_PRELIMINARY=true`.
- **Gemini errors (401/403/429)**: check the key and quota in Google AI Studio; the server log shows the request id.
- **After `pnpm db:reset`** the runtime password is reset: run `pnpm db:env` again.
