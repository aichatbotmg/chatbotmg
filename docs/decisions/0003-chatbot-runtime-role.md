# 0003: Least-privilege database role for the public chat API

**Context:** Using the Supabase secret key in the public chat path would give an exploited
endpoint full database access.
**Decision:** The chat API connects as `chatbot_runtime`: read published knowledge and active
configuration; insert sessions, messages, leads, visit requests, usage and moderation events;
cannot read lead PII, drafts or admin data. Admin and ingestion code use user JWTs + RLS or the
secret key server-side only.
**Consequences:** an extra connection string; RLS policies tested per role.
