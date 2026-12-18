-- =============================================================================
-- 0002: company, project and knowledge tables
--
-- Versioning model (ADR 0005): every fact row belongs to a knowledge_version. A version
-- covers one scope (the company, one project, FAQs, sales or support content). Publishing a
-- version supersedes the previous published version of the same scope inside one
-- transaction, so the chatbot never reads a half-updated set of facts, and rollback is
-- "re-publish an earlier version".
-- =============================================================================

create table public.knowledge_sources (
  id uuid primary key default gen_random_uuid(),
  source_type text not null check (source_type in ('website_page', 'document', 'admin_entry', 'import_file')),
  url text check (url is null or url ~ '^https?://'),
  title text,
  storage_path text,                               -- Supabase Storage object path (private bucket)
  mime_type text,
  content_sha256 text check (content_sha256 is null or content_sha256 ~ '^[0-9a-f]{64}$'),
  fetched_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index knowledge_sources_type_hash_uniq
  on public.knowledge_sources (source_type, content_sha256) where content_sha256 is not null;

-- Stable project identity. Descriptive facts live in versioned project_profiles.
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.knowledge_versions (
  id uuid primary key default gen_random_uuid(),
  scope_type text not null check (scope_type in ('company', 'project', 'faq', 'sales', 'support')),
  project_id uuid references public.projects (id) on delete restrict,
  version_number integer not null check (version_number > 0),
  status public.version_status not null default 'draft',
  notes text,
  created_by uuid references auth.users (id) on delete set null,
  approved_by uuid references auth.users (id) on delete set null,
  approved_at timestamptz,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  constraint knowledge_versions_scope_project check ((scope_type = 'project') = (project_id is not null)),
  constraint knowledge_versions_published_has_approval check (
    status not in ('published', 'superseded') or (approved_by is not null and published_at is not null)
  )
);
create unique index knowledge_versions_number_uniq
  on public.knowledge_versions (scope_type, coalesce(project_id, '00000000-0000-0000-0000-000000000000'::uuid), version_number);
-- At most one published version per scope.
create unique index knowledge_versions_one_published
  on public.knowledge_versions (scope_type, coalesce(project_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where status = 'published';

create table public.company_profile (
  id uuid primary key default gen_random_uuid(),
  knowledge_version_id uuid not null unique references public.knowledge_versions (id) on delete cascade,
  display_name text not null,
  legal_name text,
  summary_md text,
  founded_year smallint check (founded_year between 1900 and 2100),
  headquarters_address text,
  website_url text check (website_url is null or website_url ~ '^https://'),
  phone text,
  email text,
  source_id uuid references public.knowledge_sources (id) on delete set null,
  verification_status public.verification_status not null default 'unverified',
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.project_profiles (
  id uuid primary key default gen_random_uuid(),
  knowledge_version_id uuid not null unique references public.knowledge_versions (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  official_name text not null,
  category public.project_category,
  property_types text[] not null default '{}',
  status public.project_status not null default 'unknown',
  summary_md text,
  location_text text,
  address text,
  city text,
  district text,
  state text,
  latitude numeric(9, 6) check (latitude between -90 and 90),
  longitude numeric(9, 6) check (longitude between -180 and 180),
  total_area numeric check (total_area > 0),
  total_area_unit text check (total_area_unit in ('sqft', 'sqm', 'sqyd', 'acre', 'hectare')),
  total_units integer check (total_units > 0),
  rera_registration_number text,
  rera_source_url text check (rera_source_url is null or rera_source_url ~ '^https://'),
  rera_verification_status public.verification_status not null default 'unverified',
  construction_status_text text,
  possession_info text,                            -- only approved wording; never a promise
  approvals jsonb not null default '[]'::jsonb,
  source_id uuid references public.knowledge_sources (id) on delete set null,
  verification_status public.verification_status not null default 'unverified',
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint project_profiles_area_unit check ((total_area is null) = (total_area_unit is null))
);

-- Aliases are identity-level (not versioned) so misspellings resolve across versions.
create table public.project_aliases (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  alias text not null,
  alias_normalized text not null,
  kind text not null default 'alias' check (kind in ('alias', 'misspelling', 'abbreviation', 'transliteration')),
  language public.content_language,
  created_at timestamptz not null default now(),
  unique (project_id, alias_normalized)
);
create index project_aliases_trgm on public.project_aliases using gin (alias_normalized extensions.gin_trgm_ops);

create table public.project_unit_types (
  id uuid primary key default gen_random_uuid(),
  knowledge_version_id uuid not null references public.knowledge_versions (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  unit_category text not null check (unit_category in ('plot', 'villa', 'row_house', 'apartment', 'shop', 'office', 'showroom', 'other')),
  label text not null,
  bedrooms smallint check (bedrooms between 0 and 20),
  -- Measurement types are kept separate on purpose; never infer one from another.
  plot_area numeric check (plot_area > 0),
  construction_area numeric check (construction_area > 0),
  carpet_area numeric check (carpet_area > 0),
  built_up_area numeric check (built_up_area > 0),
  super_built_up_area numeric check (super_built_up_area > 0),
  area_unit text check (area_unit in ('sqft', 'sqm', 'sqyd', 'acre')),
  orientation text,
  notes text,
  source_id uuid references public.knowledge_sources (id) on delete set null,
  verification_status public.verification_status not null default 'unverified',
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  constraint unit_types_area_unit check (
    area_unit is not null
    or coalesce(plot_area, construction_area, carpet_area, built_up_area, super_built_up_area) is null
  )
);
create index project_unit_types_version on public.project_unit_types (knowledge_version_id);

-- Time-sensitive. Expired or unverified pricing must never be presented as current.
create table public.project_pricing (
  id uuid primary key default gen_random_uuid(),
  knowledge_version_id uuid not null references public.knowledge_versions (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  unit_type_id uuid references public.project_unit_types (id) on delete cascade,
  price_min_inr numeric(14, 2) check (price_min_inr > 0),
  price_max_inr numeric(14, 2) check (price_max_inr > 0),
  price_basis text not null check (price_basis in ('total', 'per_sqft', 'per_sqm', 'per_sqyd')),
  inclusions_note text,
  effective_from date not null,
  valid_until date,
  source_id uuid references public.knowledge_sources (id) on delete set null,
  verification_status public.verification_status not null default 'unverified',
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  constraint pricing_range check (price_max_inr is null or price_min_inr is null or price_max_inr >= price_min_inr),
  constraint pricing_has_value check (coalesce(price_min_inr, price_max_inr) is not null),
  constraint pricing_validity check (valid_until is null or valid_until >= effective_from)
);
create index project_pricing_version on public.project_pricing (knowledge_version_id);

create table public.project_availability (
  id uuid primary key default gen_random_uuid(),
  knowledge_version_id uuid not null references public.knowledge_versions (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  unit_type_id uuid references public.project_unit_types (id) on delete cascade,
  availability text not null check (availability in ('available', 'limited', 'sold_out', 'not_released', 'unknown')),
  units_available integer check (units_available >= 0),
  as_of timestamptz not null,
  valid_until timestamptz,
  source_id uuid references public.knowledge_sources (id) on delete set null,
  verification_status public.verification_status not null default 'unverified',
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  constraint availability_validity check (valid_until is null or valid_until > as_of)
);
create index project_availability_version on public.project_availability (knowledge_version_id);

-- Amenities and infrastructure share one table (kind column) instead of two near-identical tables.
create table public.project_amenities (
  id uuid primary key default gen_random_uuid(),
  knowledge_version_id uuid not null references public.knowledge_versions (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  kind text not null check (kind in ('amenity', 'infrastructure')),
  name text not null,
  category text,
  status public.amenity_status not null default 'unverified',
  description text,
  source_id uuid references public.knowledge_sources (id) on delete set null,
  verification_status public.verification_status not null default 'unverified',
  verified_at timestamptz,
  created_at timestamptz not null default now()
);
create index project_amenities_version on public.project_amenities (knowledge_version_id);

create table public.project_connectivity (
  id uuid primary key default gen_random_uuid(),
  knowledge_version_id uuid not null references public.knowledge_versions (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  place_name text not null,
  place_type text not null check (place_type in (
    'hospital', 'school', 'college', 'shopping', 'railway_station', 'bus_stand', 'airport', 'major_road', 'city', 'other'
  )),
  distance_km numeric(7, 2) check (distance_km >= 0),
  travel_time_minutes integer check (travel_time_minutes >= 0),
  measurement_method text not null default 'unknown' check (measurement_method in ('road', 'straight_line', 'unknown')),
  source_id uuid references public.knowledge_sources (id) on delete set null,
  verification_status public.verification_status not null default 'unverified',
  verified_at timestamptz,
  created_at timestamptz not null default now()
);
create index project_connectivity_version on public.project_connectivity (knowledge_version_id);

create table public.project_links (
  id uuid primary key default gen_random_uuid(),
  knowledge_version_id uuid not null references public.knowledge_versions (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  link_type text not null check (link_type in (
    'brochure', 'interactive_map', 'virtual_tour', 'google_maps', 'website', 'rera', 'image', 'video', 'other'
  )),
  label text not null,
  url text not null check (url ~ '^https://'),
  created_at timestamptz not null default now()
);
create index project_links_version on public.project_links (knowledge_version_id);

create table public.faqs (
  id uuid primary key default gen_random_uuid(),
  knowledge_version_id uuid not null references public.knowledge_versions (id) on delete cascade,
  project_id uuid references public.projects (id) on delete cascade,
  language public.content_language not null default 'en',
  question text not null,
  question_normalized text not null,
  answer_md text not null,
  tags text[] not null default '{}',
  created_at timestamptz not null default now()
);
create index faqs_version on public.faqs (knowledge_version_id);
create index faqs_question_trgm on public.faqs using gin (question_normalized extensions.gin_trgm_ops);

-- Descriptive knowledge (Markdown) and its retrieval chunks.
create table public.knowledge_documents (
  id uuid primary key default gen_random_uuid(),
  knowledge_version_id uuid not null references public.knowledge_versions (id) on delete cascade,
  project_id uuid references public.projects (id) on delete cascade,
  source_id uuid references public.knowledge_sources (id) on delete set null,
  doc_type text not null check (doc_type in (
    'description', 'policy', 'sales_process', 'support', 'brochure', 'rera', 'master_plan', 'other'
  )),
  title text not null,
  language public.content_language not null default 'en',
  content_md text not null,
  content_sha256 text not null check (content_sha256 ~ '^[0-9a-f]{64}$'),
  requires_human_review boolean not null default false,  -- e.g. OCR output
  created_at timestamptz not null default now(),
  unique (knowledge_version_id, content_sha256)
);

-- Embedding dimension is fixed by the column type. A new embedding model with a different
-- dimension requires a migration plus a full controlled re-index (ADR 0006).
create table public.knowledge_chunks (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.knowledge_documents (id) on delete cascade,
  knowledge_version_id uuid not null references public.knowledge_versions (id) on delete cascade,
  project_id uuid references public.projects (id) on delete cascade,
  chunk_index integer not null check (chunk_index >= 0),
  heading_path text[] not null default '{}',
  content text not null,
  token_count integer not null check (token_count > 0),
  language public.content_language not null default 'en',
  embedding extensions.vector(1536),
  embedding_model text,
  -- 'simple' config: no English stemming, so Hindi/Hinglish tokens are not mangled.
  fts tsvector generated always as (to_tsvector('simple'::regconfig, content)) stored,
  created_at timestamptz not null default now(),
  unique (document_id, chunk_index),
  constraint chunks_embedding_model check ((embedding is null) = (embedding_model is null))
);
create index knowledge_chunks_fts on public.knowledge_chunks using gin (fts);
create index knowledge_chunks_version on public.knowledge_chunks (knowledge_version_id);
-- No HNSW index yet: at the expected size (hundreds to low thousands of chunks) an exact scan
-- is fast and has perfect recall. Add HNSW only when measurements justify it (ADR 0006).

create table public.ingestion_jobs (
  id uuid primary key default gen_random_uuid(),
  job_type text not null check (job_type in ('website_import', 'document_ingest', 'structured_import', 'reindex')),
  status public.job_status not null default 'queued',
  idempotency_key text not null unique,
  source_id uuid references public.knowledge_sources (id) on delete set null,
  target_version_id uuid references public.knowledge_versions (id) on delete set null,
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 3 check (max_attempts > 0),
  progress jsonb not null default '{}'::jsonb,
  error_message text,
  created_by uuid references auth.users (id) on delete set null,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now()
);

create trigger projects_updated_at before update on public.projects
  for each row execute function public.set_updated_at();
create trigger company_profile_updated_at before update on public.company_profile
  for each row execute function public.set_updated_at();
create trigger project_profiles_updated_at before update on public.project_profiles
  for each row execute function public.set_updated_at();
