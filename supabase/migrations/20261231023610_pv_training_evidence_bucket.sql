-- pv_training_evidence_bucket
--
-- WHAT THIS CHANGES: adds one private storage bucket, pv-training-evidence, for the scans of the signed
--   pharmacovigilance training sheets (JPEG) and the list of who signed each one (attendees.json), and the policy
--   that lets the server read and write it. No table changes and no existing file is touched.
-- WHY: the sheets carry names and signatures, so they are kept in storage and not in the code (owner, 31 Dec 2026).
--   Read by src/lib/pv-training/server.ts for the one page that shows them.
-- ROLLBACK: drop policy pv_training_evidence_service_role on storage.objects; then empty and delete the bucket
--   through the Storage API. Keep a copy of its files first: they are the only ones the app has.
--
-- VERIFY: select id, public from storage.buckets where id = 'pv-training-evidence';  -- one row, false
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.

begin;

do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('pv-training-evidence', 'pv-training-evidence', false, 5242880, array['image/jpeg', 'application/json'])
    on conflict (id) do update
      set public = false,
          file_size_limit = excluded.file_size_limit,
          allowed_mime_types = excluded.allowed_mime_types;
  end if;

  if to_regclass('storage.objects') is not null
     and not exists (
       select 1
       from pg_policies
       where schemaname = 'storage'
         and tablename = 'objects'
         and policyname = 'pv_training_evidence_service_role'
     ) then
    execute $policy$
      create policy pv_training_evidence_service_role
        on storage.objects
        for all
        to service_role
        using (bucket_id = 'pv-training-evidence')
        with check (bucket_id = 'pv-training-evidence')
    $policy$;
  end if;
end $$;

commit;
