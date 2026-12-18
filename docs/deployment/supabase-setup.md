# Supabase setup (when the account exists)

1. Create separate projects for staging and production (region near India; measure latency).
2. Install the Supabase CLI (`pnpm add -D supabase` or the official installer) and link:
   `supabase link --project-ref <ref>`; apply migrations: `supabase db push`.
   Do **not** run `seed.sql` on production.
3. Enable login for the runtime role with a strong generated password (SQL editor, run once):
   `alter role chatbot_runtime with login password '<generated>';`
   Build `DATABASE_URL_CHATBOT_RUNTIME` from the transaction pooler connection string with this
   user. Store it only in Vercel environment variables.
4. Auth: disable public sign-ups; invite admins by email; enforce MFA for `super_admin` and
   `knowledge_manager`; then insert their `admin_profiles` rows.
5. Storage: migration 0005 creates the private `knowledge-documents` bucket; confirm it is private.
6. Run the database advisors (security + performance) in the dashboard and resolve findings.
7. Verify: as the runtime role, `select * from leads` must fail; `/api/health` must report `live`.
