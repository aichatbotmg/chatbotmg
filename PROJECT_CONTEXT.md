# Project context

_Last updated: 2026-12-19 (admin panel + chatbot quality fixes)._

## Business objectives

An intelligent, domain-restricted virtual real estate consultant for Mahavir Group that answers
accurately from approved company knowledge, recommends and compares projects, captures leads and
site visit requests, and hands off to sales. Priorities, in order: factual accuracy;
intelligent conversation; speed; security and privacy; premium experience; low running cost;
independent website integration; easy administration; scalability; maintainability.

## Approved architecture (summary)

Single Next.js 16 app on Vercel + Supabase (Postgres/pgvector/RLS, Auth, Storage). Host sites
embed `widget.js` → lazy iframe `/embed/[site]`. Hybrid retrieval: structured SQL facts +
vector/FTS chunks (RRF) from published knowledge versions only; routing levels 0–3; one model
call per message at most. Full detail: `docs/architecture/overview.md`; decisions: `docs/decisions/`.

## Current implementation status

| Area                                                              | Status                                                             |
| ----------------------------------------------------------------- | ------------------------------------------------------------------ |
| Project scaffold, strict TS, lint, format, tests                  | ✅ Done, tested                                                    |
| Environment validation + guarded mock mode                        | ✅ Done, tested (prod refuses mock)                                |
| Mock AI providers (chat + embeddings)                             | ✅ Done, **mock only**, clearly labelled                           |
| Website config registry (dev seed), widget-config API, health API | ✅ Done, tested                                                    |
| `widget.js` loader, embed page shell, demo host site              | ✅ Done, e2e tested in Chrome desktop + mobile emulation           |
| Chat conversation engine                                          | ✅ Working (Gemini/mock), FAQ + lead routing, spend limits         |
| Supabase migrations (schema, RLS, roles, publication, audit)      | ✅ Written, tested on PGlite; **not yet applied to real Supabase** |
| Knowledge-base folders, schemas, templates, validator             | ✅ Done, tested. Data = placeholders only                          |
| Website extraction (Phase 2)                                      | ⏳ Next                                                            |
| Admin panel (`/admin`), leads, in-chat call-back form             | ✅ Built 2026-12-19; tested on PGlite + mock; MFA pending          |
| shadcn/ui init                                                    | ⏳ Pending (registry unreachable from the build sandbox)           |
| Git repository                                                    | Local repo initialised; no remote (no GitHub account yet)          |

## External service dependencies

None connected. GitHub, Supabase, Vercel and an AI API account will be created later with a
dedicated company email. See `docs/deployment/external-services.md`.

## Important business rules

See AGENTS.md → Business rules, and the brief §19. Summary: never invent; structured records are
authoritative; stale/conflicting → hand off; site visits are requests; no payments/bookings.

## Plan agreed with the client (2026-12-18)

Test locally first using knowledge extracted from https://mahavirgroupindia.com/ (draft,
verified by Mahavir staff), then connect real services and go live.

## Client decisions (2026-12-18, Phase 2)

- Build and test everything locally first: local Next.js, local Supabase via Docker + Supabase CLI
  (Postgres, pgvector, Auth, Storage), local Git. No hosted Supabase/Vercel/GitHub yet.
- Real AI for demos: Google Gemini (a "Flash" model) with the client's personal key, configured in
  `.env.local` only. Mock AI stays for offline work and automated tests.
- Website data is preliminary; management will provide an approved DOCX later, imported as the
  `approved` tier (ADR 0009).

## Known limitations

- Shell access from the development sandbox to mahavirgroupindia.com was blocked by its network
  allow-list; Phase 2 extraction must run on a machine with internet access or use fetched pages.
- WebKit/Safari and Firefox e2e runs were not executed (browsers unavailable in the sandbox);
  Chrome desktop and mobile emulation passed.
- The developer's own Windows machine has not been verified (Node/pnpm versions). The build
  ran on Linux with Node 22.24.
- No real Supabase, AI provider, Redis or Vercel testing yet.

## Assumptions requiring business verification

1. Official brand colours, logo and fonts (currently neutral placeholders).
2. Exact origins of every website that will embed the chatbot (project site domains unknown).
3. Project list and canonical names/spellings (taken from the brief).
4. Which information may be published: pricing, availability, RERA, possession wording.
5. Lead consent wording, retention period and who receives lead notifications.
6. Supported languages for written answers (English, Hindi in Devanagari, Hinglish).
7. Sales hand-off channels (phone, WhatsApp numbers) and working hours.
8. Budget for AI usage (daily/monthly caps) and hosting plans.
9. Data protection review under applicable Indian law before launch.
