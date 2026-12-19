# 0010: Admin panel sign-in and database access

**Context:** Staff need a web admin panel (knowledge editing and publishing, conversations,
unanswered questions, leads, usage/cost) today, without adding new libraries or services. The
database already has per-role Row Level Security for `authenticated` admins (migration 0004).

**Decision:**

- **Identity:** Supabase Auth email + password, verified server-side by calling the GoTrue token
  endpoint with the publishable key (`src/features/admin/auth.ts`). Public sign-up stays disabled;
  owners create users in the Supabase dashboard and grant a role with `pnpm admin:grant`.
- **Session:** our own HMAC-signed, httpOnly, SameSite=Lax cookie (`mg_admin`, 8 h), keyed from
  `SESSION_SIGNING_SECRET` with domain separation. The cookie only proves identity; the role and
  `is_active` flag are re-read from `admin_profiles` on every request, so deactivation is instant.
  Supabase access/refresh tokens are not stored.
- **Authorisation:** every page and server action calls `requireAdmin(area)`; every query then
  runs through `runAsAuthUser()`: `set local role authenticated` + the user's id in
  `request.jwt.claims`, exactly as Supabase's API does. RLS and the knowledge immutability
  triggers therefore enforce the same rules a second time, and `publish_knowledge_version()`
  records the real approver.
- **Connection:** `DATABASE_URL_ADMIN` (owner credentials, server-only). It is never used by the
  public chat API, which keeps using `chatbot_runtime`.

**Consequences:** No new dependencies; RLS bugs and UI bugs cannot combine into a data leak.
Follow-ups for production (Phase 7/8): MFA, a dedicated low-privilege login role that can only
`set role authenticated` instead of the owner credentials, and Redis-backed login rate limits
(the current limiter is per process).
