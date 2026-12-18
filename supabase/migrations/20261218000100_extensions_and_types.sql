-- =============================================================================
-- 0001: extensions, shared enums and helper functions
-- Design reference: docs/database/schema.md
-- =============================================================================

create schema if not exists extensions;
create extension if not exists vector with schema extensions;   -- pgvector
create extension if not exists pg_trgm with schema extensions;  -- fuzzy alias matching

-- Publication lifecycle of a knowledge version (scope-level, see knowledge_versions).
create type public.version_status as enum ('draft', 'in_review', 'published', 'superseded', 'rejected');

-- Verification of an individual fact.
create type public.verification_status as enum ('unverified', 'verified', 'expired', 'conflicting');

create type public.project_category as enum ('residential', 'commercial', 'mixed_use');
create type public.project_status as enum ('upcoming', 'ongoing', 'completed', 'unknown');
create type public.amenity_status as enum ('planned', 'under_construction', 'operational', 'completed', 'unverified');
create type public.content_language as enum ('en', 'hi', 'hinglish');

create type public.lead_status as enum (
  'new', 'contacted', 'interested', 'site_visit_requested', 'follow_up_required', 'converted', 'closed'
);

create type public.admin_role as enum ('super_admin', 'knowledge_manager', 'sales', 'analyst');

create type public.job_status as enum ('queued', 'running', 'succeeded', 'failed', 'cancelled');

-- Keeps updated_at current on every UPDATE.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
