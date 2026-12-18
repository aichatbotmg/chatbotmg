# Security architecture

## Trust boundaries

| Zone                          | Trust               | Controls                                                                                    |
| ----------------------------- | ------------------- | ------------------------------------------------------------------------------------------- |
| Host website                  | Untrusted           | Loader has no secrets; postMessage origin + source checks                                   |
| Chat iframe (`/embed/[site]`) | Our code, public    | Per-site `frame-ancestors`, no secrets, validated host origin                               |
| Public API                    | Untrusted input     | Zod validation, rate limits, session tokens, spend caps, moderation                         |
| Admin dashboard               | Authenticated staff | Supabase Auth, MFA for privileged roles, server-side role checks + RLS                      |
| Database                      | Trusted store       | RLS everywhere, least-privilege `chatbot_runtime`, immutable published knowledge, audit log |
| AI providers                  | External processor  | Minimal context, no customer PII unless required, keys server-only                          |

## Implemented in Phase 1 (tested)

- Environment validation: production cannot run in mock mode; missing credentials stop startup;
  error messages never contain values (`tests/unit/env.test.ts`).
- Security headers on all routes; `X-Frame-Options: DENY` and `frame-ancestors 'none'` except
  `/embed/*`, which gets the site's exact allowed origins; unknown/inactive sites → 404.
- `widget.js`: no secrets (tested), duplicate-init guard, origin- and source-checked messages,
  iframe isolation, shadow-DOM style isolation.
- Widget config endpoint: public-safe fields only; CORS only for the site's origins.
- Database: RLS on every table, role matrix tested, published knowledge immutable, publication
  only via a role-checked function, audit triggers (lead audit excludes personal data).

## Planned (before public launch)

- Short-lived signed chat session tokens kept in iframe memory (no third-party cookies), bound to
  site; hashed at rest.
- Upstash rate limiting per IP and per session; Turnstile when abuse is observed.
- Concurrency-safe spend reservation (reserve → call → reconcile) with daily/monthly caps.
- Nonce-based CSP `script-src` for the app; sanitised Markdown rendering; no model HTML.
- File upload validation by magic bytes; size limits; malicious document handling; OCR review.
- SSRF-safe crawler (allow-listed hosts, private-IP blocking, redirect checks).
- PII redaction before Sentry/Langfuse; data retention jobs; deletion requests.
- Dependency audit in CI (`pnpm audit`), secret scanning.
- Legal/privacy review against applicable Indian law (DPDP Act 2023 and rules) before launch.

## Secret rotation

1. Create the new secret in the provider (OpenAI/Supabase/Upstash…).
2. Update the Vercel environment variable for each environment; redeploy.
3. Verify `/api/health` and a test conversation; revoke the old secret.
4. `SESSION_SIGNING_SECRET` rotation invalidates live chat sessions (customers start a new chat).

## Incident response (outline)

Detect (Sentry alert / spend alert / report) → contain (disable site in `websites.is_active`,
lower spend caps, rotate keys) → investigate (audit_logs, usage logs) → fix → post-mortem in
`docs/operations/`.

## One-time configuration for the host website developer

- Add one `<script>` tag (see `docs/integration/widget-integration.md`).
- If the host site sends a Content-Security-Policy, allow the chat origin in `script-src`,
  `frame-src` and `connect-src`.
- Tell the Mahavir admin which exact origins (with and without `www`) host the widget.
