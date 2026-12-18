-- =============================================================================
-- 0003: websites, chat interactions, leads, AI configuration, moderation, admin, audit
-- =============================================================================

create table public.websites (
  id uuid primary key default gen_random_uuid(),
  site_key text not null unique check (site_key ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  default_project_id uuid references public.projects (id) on delete set null,
  display_name text not null,
  branding jsonb not null default '{}'::jsonb,
  launcher jsonb not null default '{}'::jsonb,
  welcome_message text not null,
  suggested_questions text[] not null default '{}',
  contact jsonb not null default '{}'::jsonb,
  features jsonb not null default '{}'::jsonb,
  -- Exact origins allowed to frame the chat (no wildcards, no paths).
  allowed_origins text[] not null default '{}'
    check (array_position(allowed_origins, null) is null),
  is_active boolean not null default false,
  dev_only boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.chat_sessions (
  id uuid primary key default gen_random_uuid(),
  website_id uuid not null references public.websites (id) on delete restrict,
  -- Only a hash of the session token is stored.
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  preferred_language public.content_language,
  current_project_id uuid references public.projects (id) on delete set null,
  context_summary jsonb not null default '{}'::jsonb,   -- compact conversation state, no raw PII
  message_count integer not null default 0 check (message_count >= 0),
  ip_hash text,                                       -- salted hash for abuse limits only
  blocked_until timestamptz,
  created_at timestamptz not null default now(),
  last_active_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index chat_sessions_expires on public.chat_sessions (expires_at);

create table public.chat_messages (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.chat_sessions (id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'system_notice')),
  content text not null,
  is_redacted boolean not null default false,
  language public.content_language,
  intent text,
  route_level smallint check (route_level between 0 and 3),
  provider text,
  model_id text,
  input_tokens integer check (input_tokens >= 0),
  output_tokens integer check (output_tokens >= 0),
  latency_ms integer check (latency_ms >= 0),
  request_id text,
  created_at timestamptz not null default now()
);
create index chat_messages_session on public.chat_messages (session_id, created_at);

create table public.conversation_feedback (
  id uuid primary key default gen_random_uuid(),
  message_id bigint not null unique references public.chat_messages (id) on delete cascade,
  session_id uuid not null references public.chat_sessions (id) on delete cascade,
  rating smallint not null check (rating in (-1, 1)),
  comment text check (char_length(comment) <= 1000),
  created_at timestamptz not null default now()
);

create table public.unanswered_questions (
  id uuid primary key default gen_random_uuid(),
  website_id uuid references public.websites (id) on delete set null,
  session_id uuid references public.chat_sessions (id) on delete set null,
  message_id bigint references public.chat_messages (id) on delete set null,
  question text not null,
  reason text not null check (reason in ('no_knowledge', 'stale_knowledge', 'conflicting_knowledge', 'low_confidence', 'out_of_scope', 'negative_feedback')),
  status text not null default 'open' check (status in ('open', 'resolved', 'ignored')),
  resolution_note text,
  created_at timestamptz not null default now()
);

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  website_id uuid not null references public.websites (id) on delete restrict,
  session_id uuid references public.chat_sessions (id) on delete set null,
  idempotency_key text not null unique,               -- duplicate submission protection
  name text not null check (char_length(name) between 1 and 120),
  mobile_e164 text not null check (mobile_e164 ~ '^\+91[6-9][0-9]{9}$'),
  email text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  preferred_project_id uuid references public.projects (id) on delete set null,
  property_category text check (property_category in ('residential', 'commercial', 'either')),
  budget_min_inr numeric(14, 2) check (budget_min_inr > 0),
  budget_max_inr numeric(14, 2) check (budget_max_inr > 0),
  preferred_size text,
  location_preference text,
  requirements text check (char_length(requirements) <= 2000),
  consent_to_contact boolean not null check (consent_to_contact),
  consent_text_version text not null,
  consent_at timestamptz not null default now(),
  status public.lead_status not null default 'new',
  assigned_to uuid references auth.users (id) on delete set null,
  source_page_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint leads_budget_range check (budget_max_inr is null or budget_min_inr is null or budget_max_inr >= budget_min_inr)
);
create index leads_status on public.leads (status, created_at desc);
create index leads_mobile on public.leads (mobile_e164);

create table public.lead_notes (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads (id) on delete cascade,
  author_id uuid references auth.users (id) on delete set null,
  note text not null check (char_length(note) between 1 and 4000),
  created_at timestamptz not null default now()
);

-- A request only. 'scheduled' may be set by staff, never by the chatbot (ADR 0007).
create table public.site_visit_requests (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads (id) on delete cascade,
  project_id uuid references public.projects (id) on delete set null,
  preferred_date date,
  preferred_time_slot text check (preferred_time_slot in ('morning', 'afternoon', 'evening', 'flexible')),
  status text not null default 'requested' check (status in ('requested', 'contacted', 'scheduled', 'completed', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.ai_model_configs (
  id uuid primary key default gen_random_uuid(),
  purpose text not null check (purpose in ('chat_standard', 'chat_complex', 'classification', 'embedding')),
  provider text not null check (provider in ('openai', 'google', 'anthropic', 'mock')),
  model_id text not null,
  is_fallback boolean not null default false,
  priority smallint not null default 0,
  max_output_tokens integer check (max_output_tokens > 0),
  temperature numeric(3, 2) check (temperature between 0 and 2),
  timeout_ms integer check (timeout_ms between 1000 and 120000),
  is_active boolean not null default false,
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Prices are date-versioned configuration, never hardcoded. Estimates only, not invoices.
create table public.ai_pricing_versions (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  model_id text not null,
  input_usd_per_million numeric(12, 6) not null check (input_usd_per_million >= 0),
  output_usd_per_million numeric(12, 6) not null check (output_usd_per_million >= 0),
  cached_input_usd_per_million numeric(12, 6) check (cached_input_usd_per_million >= 0),
  effective_from date not null,
  source_url text,
  created_at timestamptz not null default now(),
  unique (provider, model_id, effective_from)
);

create table public.ai_usage_logs (
  id bigint generated always as identity primary key,
  request_id text not null,
  session_id uuid references public.chat_sessions (id) on delete set null,
  website_id uuid references public.websites (id) on delete set null,
  purpose text not null,
  provider text not null,
  model_id text not null,
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  cached_input_tokens integer check (cached_input_tokens >= 0),
  reasoning_tokens integer check (reasoning_tokens >= 0),
  latency_ms integer check (latency_ms >= 0),
  estimated_cost_usd numeric(12, 6),
  pricing_version_id uuid references public.ai_pricing_versions (id) on delete set null,
  status text not null check (status in ('success', 'error', 'timeout', 'rate_limited', 'budget_blocked')),
  error_code text,
  created_at timestamptz not null default now()
);
create index ai_usage_logs_created on public.ai_usage_logs (created_at);

create table public.ai_prompt_versions (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  version integer not null check (version > 0),
  content text not null,
  is_active boolean not null default false,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (name, version)
);
create unique index ai_prompt_versions_one_active on public.ai_prompt_versions (name) where is_active;

create table public.moderation_rules (
  id uuid primary key default gen_random_uuid(),
  rule_type text not null check (rule_type in ('term', 'pattern', 'threshold')),
  language public.content_language,
  pattern text not null,
  category text not null check (category in ('profanity', 'insult', 'harassment', 'sexual', 'threat', 'hate', 'spam', 'injection', 'other')),
  severity smallint not null check (severity between 1 and 5),
  is_active boolean not null default true,
  version integer not null default 1,
  created_at timestamptz not null default now()
);

create table public.moderation_events (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references public.chat_sessions (id) on delete set null,
  website_id uuid references public.websites (id) on delete set null,
  category text not null,
  severity smallint not null check (severity between 1 and 5),
  action text not null check (action in ('allowed', 'answered_valid_part', 'redirected', 'blocked', 'rate_limited', 'escalated')),
  excerpt_redacted text check (char_length(excerpt_redacted) <= 300),
  rule_id uuid references public.moderation_rules (id) on delete set null,
  is_false_positive boolean,
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

-- Supabase Auth is the identity source; this table only grants an admin role.
create table public.admin_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null,
  role public.admin_role not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid,
  action text not null,
  entity_type text not null,
  entity_id text,
  before_data jsonb,
  after_data jsonb,
  request_id text,
  created_at timestamptz not null default now()
);
create index audit_logs_entity on public.audit_logs (entity_type, entity_id);

create trigger websites_updated_at before update on public.websites
  for each row execute function public.set_updated_at();
create trigger leads_updated_at before update on public.leads
  for each row execute function public.set_updated_at();
create trigger site_visit_requests_updated_at before update on public.site_visit_requests
  for each row execute function public.set_updated_at();
create trigger ai_model_configs_updated_at before update on public.ai_model_configs
  for each row execute function public.set_updated_at();
create trigger admin_profiles_updated_at before update on public.admin_profiles
  for each row execute function public.set_updated_at();
