-- =============================================================================
-- 0004: roles, Row Level Security, immutability of published knowledge,
--       atomic publication, audit logging.
-- Security model: docs/security/security-architecture.md, ADR 0003.
--
--   anon              -> no table access at all.
--   authenticated     -> only users with an active admin_profiles row, per role.
--   chatbot_runtime   -> the public chat API's database role: read published knowledge,
--                        write sessions/messages/leads; cannot read leads or admin data.
--   service_role      -> migrations, ingestion and admin server code only (bypasses RLS).
-- =============================================================================

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'chatbot_runtime') then
    -- NOLOGIN here; an operator enables login with a strong password out of band
    -- (docs/deployment/supabase-setup.md). Passwords never live in migrations.
    create role chatbot_runtime nologin noinherit;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Helper functions (SECURITY DEFINER with empty search_path to prevent hijacking)
-- ---------------------------------------------------------------------------
create or replace function public.current_admin_role()
returns public.admin_role
language sql
stable
security definer
set search_path = ''
as $$
  select ap.role
  from public.admin_profiles ap
  where ap.user_id = auth.uid() and ap.is_active
$$;

create or replace function public.has_admin_role(variadic allowed public.admin_role[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.current_admin_role() = any (allowed), false)
$$;

create or replace function public.is_active_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.current_admin_role() is not null
$$;

create or replace function public.is_published_version(version_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.knowledge_versions kv where kv.id = version_id and kv.status = 'published'
  )
$$;

revoke all on function public.current_admin_role() from public, anon;
revoke all on function public.has_admin_role(public.admin_role[]) from public, anon;
revoke all on function public.is_active_admin() from public, anon;
revoke all on function public.is_published_version(uuid) from public, anon;
grant execute on function public.current_admin_role() to authenticated;
grant execute on function public.has_admin_role(public.admin_role[]) to authenticated;
grant execute on function public.is_active_admin() to authenticated;
grant execute on function public.is_published_version(uuid) to authenticated, chatbot_runtime;

-- ---------------------------------------------------------------------------
-- Published and superseded knowledge is immutable. Changes require a new version.
-- ---------------------------------------------------------------------------
create or replace function public.guard_knowledge_row_mutable()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status public.version_status;
  v_version uuid;
begin
  v_version := case when tg_op = 'DELETE' then old.knowledge_version_id else new.knowledge_version_id end;
  select status into v_status from public.knowledge_versions where id = v_version;
  if v_status in ('published', 'superseded') then
    raise exception 'knowledge version % is %; create a new draft version instead', v_version, v_status
      using errcode = 'check_violation';
  end if;
  if tg_op = 'UPDATE' and old.knowledge_version_id is distinct from new.knowledge_version_id then
    raise exception 'rows cannot be moved between knowledge versions' using errcode = 'check_violation';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'company_profile', 'project_profiles', 'project_unit_types', 'project_pricing',
    'project_availability', 'project_amenities', 'project_connectivity', 'project_links',
    'faqs', 'knowledge_documents', 'knowledge_chunks'
  ] loop
    execute format(
      'create trigger %I before insert or update or delete on public.%I
         for each row execute function public.guard_knowledge_row_mutable()',
      t || '_guard_mutable', t);
  end loop;
end;
$$;

create or replace function public.guard_knowledge_version()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status in ('published', 'superseded') then
      raise exception 'published or superseded knowledge versions cannot be deleted'
        using errcode = 'check_violation';
    end if;
    return old;
  end if;
  -- Only the publication function may set published/superseded.
  if new.status in ('published', 'superseded') and new.status is distinct from old.status
     and coalesce(current_setting('app.publishing', true), '') <> 'on' then
    raise exception 'use public.publish_knowledge_version() to publish' using errcode = 'check_violation';
  end if;
  if old.status in ('published', 'superseded')
     and (new.status not in ('published', 'superseded')
          or new.scope_type is distinct from old.scope_type
          or new.project_id is distinct from old.project_id
          or new.version_number is distinct from old.version_number) then
    raise exception 'published or superseded knowledge versions are immutable' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger knowledge_versions_guard before update or delete on public.knowledge_versions
  for each row execute function public.guard_knowledge_version();

-- Atomically publish a reviewed version, superseding the scope's current published version.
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
     and status = 'published';

  update public.knowledge_versions
     set status = 'published', approved_by = auth.uid(), approved_at = now(), published_at = now()
   where id = p_version_id;

  perform set_config('app.publishing', 'off', true);

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, after_data)
  values (auth.uid(), 'knowledge.publish', 'knowledge_version', p_version_id::text,
          jsonb_build_object('scope_type', v.scope_type, 'project_id', v.project_id, 'version', v.version_number));
end;
$$;

revoke all on function public.publish_knowledge_version(uuid) from public, anon, chatbot_runtime;
grant execute on function public.publish_knowledge_version(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Audit logging for administrative configuration changes
-- ---------------------------------------------------------------------------
create or replace function public.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data)
  values (
    auth.uid(),
    lower(tg_op),
    tg_table_name,
    coalesce((case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end) ->> 'id',
             (case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end) ->> 'user_id'),
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return null;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'websites', 'admin_profiles', 'ai_model_configs', 'ai_prompt_versions',
    'ai_pricing_versions', 'moderation_rules', 'projects'
  ] loop
    execute format(
      'create trigger %I after insert or update or delete on public.%I
         for each row execute function public.audit_row_change()',
      t || '_audit', t);
  end loop;
end;
$$;

-- Leads: record status/assignment changes only, never the customer's personal data.
create or replace function public.audit_lead_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and (old.status is distinct from new.status or old.assigned_to is distinct from new.assigned_to) then
    insert into public.audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data)
    values (auth.uid(), 'lead.update', 'leads', new.id::text,
            jsonb_build_object('status', old.status, 'assigned_to', old.assigned_to),
            jsonb_build_object('status', new.status, 'assigned_to', new.assigned_to));
  elsif tg_op = 'DELETE' then
    insert into public.audit_logs (actor_id, action, entity_type, entity_id)
    values (auth.uid(), 'lead.delete', 'leads', old.id::text);
  end if;
  return null;
end;
$$;

create trigger leads_audit after update or delete on public.leads
  for each row execute function public.audit_lead_change();

-- ---------------------------------------------------------------------------
-- Row Level Security: enable everywhere, deny by default
-- ---------------------------------------------------------------------------
do $$
declare
  t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
    execute format('revoke all on public.%I from anon', t.tablename);
  end loop;
end;
$$;

-- Knowledge tables: any active admin reads; knowledge managers and super admins write.
do $$
declare
  t text;
begin
  foreach t in array array[
    'knowledge_sources', 'projects', 'knowledge_versions', 'company_profile', 'project_profiles',
    'project_aliases', 'project_unit_types', 'project_pricing', 'project_availability',
    'project_amenities', 'project_connectivity', 'project_links', 'faqs',
    'knowledge_documents', 'knowledge_chunks', 'ingestion_jobs'
  ] loop
    execute format('create policy admin_read on public.%I for select to authenticated using (public.is_active_admin())', t);
    execute format(
      'create policy knowledge_write on public.%I for all to authenticated
         using (public.has_admin_role(''super_admin'', ''knowledge_manager''))
         with check (public.has_admin_role(''super_admin'', ''knowledge_manager''))', t);
  end loop;
end;
$$;

-- Configuration tables: any active admin reads; super admins write.
do $$
declare
  t text;
begin
  foreach t in array array['websites', 'ai_model_configs', 'ai_pricing_versions', 'ai_prompt_versions', 'moderation_rules'] loop
    execute format('create policy admin_read on public.%I for select to authenticated using (public.is_active_admin())', t);
    execute format(
      'create policy super_admin_write on public.%I for all to authenticated
         using (public.has_admin_role(''super_admin''))
         with check (public.has_admin_role(''super_admin''))', t);
  end loop;
end;
$$;

-- Conversations contain customer text: super admins and knowledge managers only.
create policy conversation_read on public.chat_sessions for select to authenticated
  using (public.has_admin_role('super_admin', 'knowledge_manager'));
create policy conversation_read on public.chat_messages for select to authenticated
  using (public.has_admin_role('super_admin', 'knowledge_manager'));
create policy conversation_redact on public.chat_messages for update to authenticated
  using (public.has_admin_role('super_admin')) with check (public.has_admin_role('super_admin'));
create policy conversation_delete on public.chat_sessions for delete to authenticated
  using (public.has_admin_role('super_admin'));

create policy feedback_read on public.conversation_feedback for select to authenticated
  using (public.has_admin_role('super_admin', 'knowledge_manager', 'analyst'));

create policy gaps_read on public.unanswered_questions for select to authenticated
  using (public.has_admin_role('super_admin', 'knowledge_manager', 'analyst'));
create policy gaps_review on public.unanswered_questions for update to authenticated
  using (public.has_admin_role('super_admin', 'knowledge_manager'))
  with check (public.has_admin_role('super_admin', 'knowledge_manager'));

create policy moderation_read on public.moderation_events for select to authenticated
  using (public.has_admin_role('super_admin', 'knowledge_manager', 'analyst'));
create policy moderation_review on public.moderation_events for update to authenticated
  using (public.has_admin_role('super_admin', 'knowledge_manager'))
  with check (public.has_admin_role('super_admin', 'knowledge_manager'));

-- Leads: sales team and super admins only. Analysts see no personal data.
create policy leads_read on public.leads for select to authenticated
  using (public.has_admin_role('super_admin', 'sales'));
create policy leads_update on public.leads for update to authenticated
  using (public.has_admin_role('super_admin', 'sales'))
  with check (public.has_admin_role('super_admin', 'sales'));
create policy leads_delete on public.leads for delete to authenticated
  using (public.has_admin_role('super_admin'));

create policy lead_notes_read on public.lead_notes for select to authenticated
  using (public.has_admin_role('super_admin', 'sales'));
create policy lead_notes_insert on public.lead_notes for insert to authenticated
  with check (public.has_admin_role('super_admin', 'sales') and author_id = auth.uid());

create policy visits_read on public.site_visit_requests for select to authenticated
  using (public.has_admin_role('super_admin', 'sales'));
create policy visits_update on public.site_visit_requests for update to authenticated
  using (public.has_admin_role('super_admin', 'sales'))
  with check (public.has_admin_role('super_admin', 'sales'));

create policy usage_read on public.ai_usage_logs for select to authenticated
  using (public.has_admin_role('super_admin', 'analyst'));

create policy admin_profiles_read on public.admin_profiles for select to authenticated
  using (user_id = auth.uid() or public.has_admin_role('super_admin'));
create policy admin_profiles_write on public.admin_profiles for all to authenticated
  using (public.has_admin_role('super_admin'))
  with check (public.has_admin_role('super_admin'));

create policy audit_read on public.audit_logs for select to authenticated
  using (public.has_admin_role('super_admin'));
revoke insert, update, delete, truncate on public.audit_logs from authenticated;

-- ---------------------------------------------------------------------------
-- chatbot_runtime: least privilege for the public chat API
-- ---------------------------------------------------------------------------
grant usage on schema public to chatbot_runtime;
grant usage on schema extensions to chatbot_runtime;

do $$
declare
  t text;
begin
  foreach t in array array[
    'company_profile', 'project_profiles', 'project_unit_types', 'project_pricing',
    'project_availability', 'project_amenities', 'project_connectivity', 'project_links',
    'faqs', 'knowledge_documents', 'knowledge_chunks'
  ] loop
    execute format('grant select on public.%I to chatbot_runtime', t);
    execute format(
      'create policy runtime_published on public.%I for select to chatbot_runtime
         using (public.is_published_version(knowledge_version_id))', t);
  end loop;
end;
$$;

grant select on public.projects, public.project_aliases, public.websites to chatbot_runtime;
create policy runtime_read on public.projects for select to chatbot_runtime using (not is_archived);
create policy runtime_read on public.project_aliases for select to chatbot_runtime using (true);
create policy runtime_read on public.websites for select to chatbot_runtime using (is_active);

grant select (id, status, scope_type, project_id) on public.knowledge_versions to chatbot_runtime;
create policy runtime_read on public.knowledge_versions for select to chatbot_runtime using (status = 'published');

grant select on public.ai_model_configs, public.ai_prompt_versions, public.moderation_rules, public.ai_pricing_versions
  to chatbot_runtime;
create policy runtime_read on public.ai_model_configs for select to chatbot_runtime using (is_active);
create policy runtime_read on public.ai_prompt_versions for select to chatbot_runtime using (is_active);
create policy runtime_read on public.moderation_rules for select to chatbot_runtime using (is_active);
create policy runtime_read on public.ai_pricing_versions for select to chatbot_runtime using (true);

-- Sessions: the API scopes every query by the hashed session token it was given.
grant select, insert, update on public.chat_sessions to chatbot_runtime;
create policy runtime_sessions on public.chat_sessions for all to chatbot_runtime using (true) with check (true);
revoke delete on public.chat_sessions from chatbot_runtime;

grant select, insert on public.chat_messages to chatbot_runtime;
create policy runtime_messages_read on public.chat_messages for select to chatbot_runtime using (true);
create policy runtime_messages_insert on public.chat_messages for insert to chatbot_runtime with check (true);

grant insert on public.conversation_feedback, public.unanswered_questions, public.moderation_events, public.ai_usage_logs
  to chatbot_runtime;
create policy runtime_insert on public.conversation_feedback for insert to chatbot_runtime with check (true);
create policy runtime_insert on public.unanswered_questions for insert to chatbot_runtime with check (status = 'open');
create policy runtime_insert on public.moderation_events for insert to chatbot_runtime
  with check (is_false_positive is null and reviewed_by is null);
create policy runtime_insert on public.ai_usage_logs for insert to chatbot_runtime with check (true);

-- Leads: insert only. The runtime can confirm its own insert (id) but cannot read lead data.
grant insert on public.leads to chatbot_runtime;
grant select (id, idempotency_key) on public.leads to chatbot_runtime;
create policy runtime_insert on public.leads for insert to chatbot_runtime
  with check (status = 'new' and assigned_to is null);
create policy runtime_confirm on public.leads for select to chatbot_runtime using (true);

grant insert on public.site_visit_requests to chatbot_runtime;
grant select (id) on public.site_visit_requests to chatbot_runtime;
create policy runtime_insert on public.site_visit_requests for insert to chatbot_runtime
  with check (status = 'requested');
create policy runtime_confirm on public.site_visit_requests for select to chatbot_runtime using (true);

grant usage on all sequences in schema public to chatbot_runtime;
