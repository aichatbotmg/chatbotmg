-- =============================================================================
-- 0007: system publication of PRELIMINARY knowledge by the local importer.
--
-- The importer connects as the database owner (local `postgres` superuser) and publishes
-- website-derived preliminary versions so they can be tested locally. Approved-tier versions
-- still require a signed-in super_admin / knowledge_manager, and record who approved them.
-- =============================================================================

alter table public.knowledge_versions drop constraint knowledge_versions_published_has_approval;
alter table public.knowledge_versions add constraint knowledge_versions_published_has_approval check (
  status not in ('published', 'superseded')
  or (published_at is not null and (tier = 'preliminary' or approved_by is not null))
);

create or replace function public.publish_knowledge_version(p_version_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.knowledge_versions%rowtype;
  v_is_admin boolean := public.has_admin_role('super_admin', 'knowledge_manager');
  -- session_user is the role that opened the connection (not the definer).
  v_is_system boolean := session_user in ('postgres', 'supabase_admin');
begin
  select * into v from public.knowledge_versions where id = p_version_id for update;
  if not found then
    raise exception 'knowledge version % not found', p_version_id using errcode = 'no_data_found';
  end if;

  if not (v_is_admin or (v_is_system and v.tier = 'preliminary')) then
    raise exception 'not authorised to publish % knowledge', v.tier using errcode = 'insufficient_privilege';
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
     set status = 'published',
         approved_by = case when v_is_admin then auth.uid() end,
         approved_at = case when v_is_admin then now() end,
         published_at = now()
   where id = p_version_id;

  perform set_config('app.publishing', 'off', true);

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, after_data)
  values (auth.uid(), 'knowledge.publish', 'knowledge_version', p_version_id::text,
          jsonb_build_object('scope_type', v.scope_type, 'project_id', v.project_id, 'tier', v.tier,
                             'version', v.version_number, 'by_system', not v_is_admin));
end;
$$;

revoke all on function public.publish_knowledge_version(uuid) from public, anon, chatbot_runtime;
grant execute on function public.publish_knowledge_version(uuid) to authenticated;

-- Content fingerprint of a version, used by the importer to skip unchanged imports.
alter table public.knowledge_versions add column content_sha256 text
  check (content_sha256 is null or content_sha256 ~ '^[0-9a-f]{64}$');

-- Company-level links (office maps, social pages) share the links table with project links.
alter table public.project_links alter column project_id drop not null;
