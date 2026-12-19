-- =============================================================================
-- 0008: AI spend guard and admin-panel helpers.
--
-- * ai_spend_since(): estimated AI spend since a point in time. SECURITY DEFINER so the public
--   chat role can enforce the daily/monthly budget without being able to read usage rows.
-- * admin_dashboard_counts(): small aggregate for the admin dashboard (respects roles: it only
--   returns counts, never customer data, and requires an active admin).
-- * Indexes used by the admin lists.
-- =============================================================================

create or replace function public.ai_spend_since(p_since timestamptz)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(estimated_cost_usd), 0)
  from public.ai_usage_logs
  where created_at >= p_since and status = 'success'
$$;

revoke all on function public.ai_spend_since(timestamptz) from public, anon;
grant execute on function public.ai_spend_since(timestamptz) to chatbot_runtime, authenticated;

create or replace function public.admin_dashboard_counts(p_since timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_active_admin() then
    raise exception 'not authorised' using errcode = 'insufficient_privilege';
  end if;
  return jsonb_build_object(
    'sessions', (select count(*) from public.chat_sessions where created_at >= p_since),
    'questions', (select count(*) from public.chat_messages where role = 'user' and created_at >= p_since),
    'ai_calls', (select count(*) from public.ai_usage_logs where purpose like 'chat%' and created_at >= p_since),
    'input_tokens', (select coalesce(sum(input_tokens), 0) from public.ai_usage_logs where created_at >= p_since),
    'output_tokens', (select coalesce(sum(output_tokens), 0) from public.ai_usage_logs where created_at >= p_since),
    'cost_usd', (select coalesce(sum(estimated_cost_usd), 0) from public.ai_usage_logs where created_at >= p_since),
    'unpriced_calls', (select count(*) from public.ai_usage_logs where estimated_cost_usd is null and created_at >= p_since),
    'open_gaps', (select count(*) from public.unanswered_questions where status = 'open'),
    'new_leads', (select count(*) from public.leads where status = 'new'),
    'leads_since', (select count(*) from public.leads where created_at >= p_since),
    'drafts', (select count(*) from public.knowledge_versions where status in ('draft', 'in_review'))
  );
end;
$$;

revoke all on function public.admin_dashboard_counts(timestamptz) from public, anon, chatbot_runtime;
grant execute on function public.admin_dashboard_counts(timestamptz) to authenticated;

-- Fill in cost estimates for calls logged before a model price was entered (super admins).
create or replace function public.admin_backfill_usage_costs()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  if not public.has_admin_role('super_admin') then
    raise exception 'not authorised' using errcode = 'insufficient_privilege';
  end if;
  update public.ai_usage_logs u
     set (estimated_cost_usd, pricing_version_id) = (
       select round((
                (u.input_tokens - least(coalesce(u.cached_input_tokens, 0), u.input_tokens)) * pv.input_usd_per_million
                + least(coalesce(u.cached_input_tokens, 0), u.input_tokens)
                    * coalesce(pv.cached_input_usd_per_million, pv.input_usd_per_million)
                + u.output_tokens * pv.output_usd_per_million) / 1000000.0, 6),
              pv.id
       from public.ai_pricing_versions pv
       where pv.provider = u.provider and pv.model_id = u.model_id
         and pv.effective_from <= (u.created_at at time zone 'Asia/Kolkata')::date
       order by pv.effective_from desc limit 1)
   where u.estimated_cost_usd is null
     and exists (
       select 1 from public.ai_pricing_versions pv
       where pv.provider = u.provider and pv.model_id = u.model_id
         and pv.effective_from <= (u.created_at at time zone 'Asia/Kolkata')::date);
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function public.admin_backfill_usage_costs() from public, anon, chatbot_runtime;
grant execute on function public.admin_backfill_usage_costs() to authenticated;

-- Admins save searchable content (vector casts live in the extensions schema). Supabase already
-- grants this; repeated here so self-hosted/local databases behave the same.
grant usage on schema extensions to authenticated;

-- The admin panel connects with the owner role and switches to `authenticated` per request
-- (ADR 0010). Hosted Supabase normally grants this membership already; make sure of it.
do $$
begin
  if not pg_has_role(current_user, 'authenticated', 'member') then
    begin
      execute format('grant authenticated to %I', current_user);
    exception when others then
      raise notice 'Could not grant authenticated to %: %. Ask the database owner to run it.', current_user, sqlerrm;
    end;
  end if;
end;
$$;

create index if not exists chat_sessions_last_active on public.chat_sessions (last_active_at desc);
create index if not exists unanswered_questions_status on public.unanswered_questions (status, created_at desc);
create index if not exists ai_usage_logs_model_day on public.ai_usage_logs (model_id, created_at);
