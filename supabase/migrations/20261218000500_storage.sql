-- =============================================================================
-- 0005: private Storage bucket for source documents (Supabase only).
-- Skipped automatically where the storage schema does not exist (local test harness).
-- Objects are accessed through server code with signed URLs; there is no public access.
-- =============================================================================
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage')
     and exists (select 1 from pg_tables where schemaname = 'storage' and tablename = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values (
      'knowledge-documents', 'knowledge-documents', false, 26214400,
      array[
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'text/csv', 'text/markdown', 'text/plain', 'application/json',
        'image/png', 'image/jpeg', 'image/webp'
      ]
    )
    on conflict (id) do nothing;

    execute $p$
      create policy knowledge_documents_admin_read on storage.objects for select to authenticated
        using (bucket_id = 'knowledge-documents' and public.is_active_admin())
    $p$;
    execute $p$
      create policy knowledge_documents_manager_write on storage.objects for insert to authenticated
        with check (bucket_id = 'knowledge-documents' and public.has_admin_role('super_admin', 'knowledge_manager'))
    $p$;
  end if;
end;
$$;
