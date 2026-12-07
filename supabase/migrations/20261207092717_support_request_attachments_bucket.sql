-- support_request_attachments_bucket
--
-- WHAT THIS CHANGES:
--   * a new PRIVATE storage bucket, 'support-request-attachments': the files an employee attaches to a
--     Request Support ticket (/employee-portals/contact-hr-support). 10 MB a file (10485760 bytes) and
--     PDF, PNG or JPEG only, the limits the form has always shown ("Max 10 MB each · PDF, PNG, JPG");
--   * one storage.objects policy, support_request_attachments_service_role, for service_role on that
--     bucket alone, the same shape as dispute-attachments (20261009120000_dispute_center.sql).
--   No table changes: employee_support_requests.attachments (jsonb) already holds the list; each entry
--   now carries the file's id and storage path beside its name, size and type.
-- WHY: until 7 Dec 2026 the form kept the chosen files in the browser and sent only their names, so HR
--   received a list of file names and never a file. The browser now uploads each file straight to this
--   bucket through a one-time signed slot in the employee's own folder (<hr id>/<file id>/<name>), the
--   request stores where it landed, and only the requester and HR (support_requests:read) can open it,
--   through /api/support/requests/<id>/attachments/<fileId>, which signs a five-minute link. No browser
--   role gets a storage policy: every read and every slot goes through the app's service role after
--   its own access check (src/lib/support-requests/attachments.ts).
-- ROLLBACK:
--   drop policy if exists support_request_attachments_service_role on storage.objects;
--   delete from storage.buckets where id = 'support-request-attachments';  (only once the bucket is
--   empty — empty it through the Storage API, never `delete from storage.objects`, which is refused)
--   (ship the code revert FIRST: the Request Support form uploads to this bucket.)
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Nothing here is destructive or bulk: one new empty bucket and one policy scoped to it.

begin;

do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values (
      'support-request-attachments',
      'support-request-attachments',
      false,
      10485760,
      array['application/pdf', 'image/png', 'image/jpeg']
    )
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
         and policyname = 'support_request_attachments_service_role'
     ) then
    execute $policy$
      create policy support_request_attachments_service_role
        on storage.objects
        for all
        to service_role
        using (bucket_id = 'support-request-attachments')
        with check (bucket_id = 'support-request-attachments')
    $policy$;
  end if;
end $$;

commit;
