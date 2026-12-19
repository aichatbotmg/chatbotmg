-- =============================================================================
-- 0009: explicit table privileges for signed-in admins (`authenticated`).
--
-- Migration 0004 relied on Supabase's old default privileges (every new public table granted to
-- `authenticated`). Newer Supabase projects no longer do that, so signed-in admins got
-- "permission denied" before Row Level Security was even consulted. Grant explicitly:
-- table privileges open the door, the RLS policies of 0004 still decide which rows each admin
-- role may read or change. Only tables with RLS enabled are granted.
-- =============================================================================

do $$
declare
  t record;
begin
  for t in
    select c.relname
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
  loop
    execute format('grant select, insert, update, delete on public.%I to authenticated', t.relname);
  end loop;
end;
$$;

-- The audit log is append-only and written only by SECURITY DEFINER triggers.
revoke insert, update, delete, truncate on public.audit_logs from authenticated;

grant usage on schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
