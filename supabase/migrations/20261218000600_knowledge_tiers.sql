-- =============================================================================
-- 0006: knowledge tiers (preliminary vs approved), bungalow unit category.
--
-- preliminary = website-derived development knowledge; approved = management-approved.
-- Each tier has its own version history per scope, so approved knowledge can be published
-- without touching preliminary data. The chatbot runtime sees preliminary versions only when
-- the session setting app.allow_preliminary_knowledge = 'on', which the application sets only
-- when KNOWLEDGE_ALLOW_PRELIMINARY=true in development/test (enforced in src/lib/env/schema.ts).
-- =============================================================================

alter table public.knowledge_versions
  add column tier text not null default 'preliminary' check (tier in ('preliminary', 'approved'));

comment on column public.knowledge_versions.tier is
  'preliminary = website-derived, development only; approved = management-approved production knowledge';

drop index public.knowledge_versions_number_uniq;
create unique index knowledge_versions_number_uniq
  on public.knowledge_versions (
    scope_type, coalesce(project_id, '00000000-0000-0000-0000-000000000000'::uuid), tier, version_number
  );

drop index public.knowledge_versions_one_published;
create unique index knowledge_versions_one_published
  on public.knowledge_versions (
    scope_type, coalesce(project_id, '00000000-0000-0000-0000-000000000000'::uuid), tier
  )
  where status = 'published';

-- Tier is fixed once a version leaves draft.
create or replace function public.guard_knowledge_version_tier()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.tier is distinct from new.tier and old.status <> 'draft' then
    raise exception 'the tier of a non-draft knowledge version cannot change' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger knowledge_versions_tier_guard before update on public.knowledge_versions
  for each row execute function public.guard_knowledge_version_tier();

-- Published-and-visible check now honours the tier.
create or replace function public.is_published_version(version_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.knowledge_versions kv
    where kv.id = version_id
      and kv.status = 'published'
      and (kv.tier = 'approved'
           or coalesce(current_setting('app.allow_preliminary_knowledge', true), '') = 'on')
  )
$$;

-- Supersede only within the same tier.
create or replace function public.publish_knowledge_version(p_version_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.knowledge_versions%rowtype;
begin
  if not public.has_admin_role('super_admin', 'knowledge_manager') then
    raise exception 'not authorised to publish knowledge' using errcode = 'insufficient_privilege';
  end if;

  select * into v from public.knowledge_versions where id = p_version_id for update;
  if not found then
    raise exception 'knowledge version % not found', p_version_id using errcode = 'no_data_found';
  end if;
  if v.status <> 'in_review' then
    raise exception 'only versions in review can be published (current status: %)', v.status
      using errcode = 'check_violation';
  end if;

  perform set_config('app.publishing', 'on', true);

  update public.knowledge_versions
     set status = 'superseded'
   where scope_type = v.scope_type
     and project_id is not distinct from v.project_id
     and tier = v.tier
     and status = 'published';

  update public.knowledge_versions
     set status = 'published', approved_by = auth.uid(), approved_at = now(), published_at = now()
   where id = p_version_id;

  perform set_config('app.publishing', 'off', true);

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, after_data)
  values (auth.uid(), 'knowledge.publish', 'knowledge_version', p_version_id::text,
          jsonb_build_object('scope_type', v.scope_type, 'project_id', v.project_id,
                             'tier', v.tier, 'version', v.version_number));
end;
$$;

revoke all on function public.publish_knowledge_version(uuid) from public, anon, chatbot_runtime;
grant execute on function public.publish_knowledge_version(uuid) to authenticated;

grant select (tier) on public.knowledge_versions to chatbot_runtime;

-- Project hierarchy (e.g. Suncity Extension belongs to Mahavir Suncity).
alter table public.projects add column parent_project_id uuid references public.projects (id) on delete set null;

-- Bungalows are listed separately from villas on the official website.
alter table public.project_unit_types drop constraint project_unit_types_unit_category_check;
alter table public.project_unit_types add constraint project_unit_types_unit_category_check
  check (unit_category in ('plot', 'villa', 'bungalow', 'row_house', 'apartment', 'shop', 'office', 'showroom', 'other'));
