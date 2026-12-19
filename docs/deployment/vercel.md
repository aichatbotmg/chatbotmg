# Deploying to Vercel

1. On your computer: `pnpm vercel:env` (options: `--app-url`, `--daily`, `--monthly`,
   `--pooler`). It reads `.env.local`, finds the Supabase **transaction pooler** (Vercel cannot
   reach the IPv6-only direct host), tests both database logins through it, generates a new
   `SESSION_SIGNING_SECRET`, validates everything with the same rules as the build, and writes
   `.env.vercel` (git-ignored, secret).
2. Vercel → New Project → import `aichatbotmg/chatbotmg` (Next.js defaults).
3. Environment Variables → paste the whole `.env.vercel` into the Key field → Production.
4. Storage → Upstash for Redis → connect to the project (adds `KV_REST_API_URL/TOKEN`; required
   when `APP_ENV=production`; used for rate limits shared across serverless instances).
5. Settings → Functions → region = the database's region (Mumbai `ap-south-1` → `bom1`).
6. Deploy; check `/api/health`, `/admin/login`, and the widget on an allowed origin.

Production serves **approved** knowledge only (`KNOWLEDGE_ALLOW_PRELIMINARY` is rejected):
publish each project from the admin panel first. Allowed embedding origins for each site are in
`src/config/websites.dev.ts` (`mahavir-main`: mahavirgroupindia.com). Vercel's Hobby plan is for
non-commercial use; use a Pro/team plan for the live company site.
