# Admin panel

URL: `<app>/admin` (local: http://localhost:3000/admin). Sign-in: `/admin/login`.

## First-time setup

1. Apply the new migration: `pnpm db:migrate:hosted` (hosted Supabase) or `pnpm db:reset` (local).
2. Supabase dashboard → **Authentication → Users → Add user** (email + password, tick
   **Auto confirm**).
3. `pnpm admin:grant -- --email you@company.com --role super_admin --name "Your Name"`
4. `pnpm dev`, open `/admin/login`.

## Roles

| Role                | Can use                                                      |
| ------------------- | ------------------------------------------------------------ |
| `super_admin`       | everything, including team management and model prices       |
| `knowledge_manager` | knowledge editing/publishing, conversations, unanswered list |
| `sales`             | leads and site-visit requests                                |
| `analyst`           | dashboard counts, usage/cost, unanswered list (no PII)       |

The database enforces the same rules (RLS), see ADR 0010.

## Entering and publishing knowledge

1. **Knowledge** → open the company or a project → **Edit (open a draft)**. The draft is a copy of
   what the chatbot uses now (approved, or preliminary if nothing is approved yet).
2. Edit the sections: details, unit types, pricing, availability, amenities, nearby places,
   links, FAQs, descriptive content.
   - Prices/availability are shown to customers **only when `verified` and currently valid**.
   - Possession wording is shown only if filled in; otherwise the bot refers customers to sales.
   - FAQs: a customer question that is (almost) the same is answered directly, with no AI cost.
   - Descriptive content is split into searchable passages and embedded when saved.
3. **Publish** — the chatbot switches atomically. Every version is kept; **Restore** opens a
   draft from any older version.
4. Alternative names/spellings help the bot recognise projects; they apply immediately.
5. **Hide from chatbot** removes a sold-out project without deleting history.

Bulk alternative: put approved files in `knowledge-base/approved/` (same format as
`preliminary/`), run `pnpm kb:import:approved`, then publish each imported version in the panel.

## Daily use

- **Unanswered**: questions the bot could not answer (`Said not available`, `No knowledge`,
  `Off-topic`). Add the missing fact or an FAQ, publish, mark resolved.
- **Leads**: call-back and site-visit requests from the chat form (consent stored per lead).
  Site visits are requests; confirm with the customer and set the visit status.
- **Usage & cost**: enter each model's price (USD per million tokens) once; costs, the dashboard
  and the spend limits (`AI_DAILY_SPEND_LIMIT_USD`, `AI_MONTHLY_SPEND_LIMIT_USD`) use it.
