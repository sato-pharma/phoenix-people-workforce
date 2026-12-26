-- phoenix_crm_small_photos_bucket
--
-- WHAT THIS CHANGES: adds one private storage bucket, phoenix-crm-photos-small, for a light copy (640 px, about
--   17 to 30 KB) of each clinic photo, and the policy that lets the server read and write it. No table changes and
--   no existing file is touched.
-- WHY: a list drew every photo at full size, 337 KB on average, behind a tile a few centimetres wide (owner,
--   26 Dec 2026, item 277 of the integrations list). A bucket of its own keeps the copies out of the hourly
--   off-site copy, which never deletes. Code: src/lib/phoenix-crm/server/small-photos.ts.
-- ROLLBACK: drop policy phoenix_crm_photos_small_service_role on storage.objects; then empty and delete the bucket
--   through the Storage API. The screens fall back to the photo itself, so nothing else depends on it.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

begin;

do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('phoenix-crm-photos-small', 'phoenix-crm-photos-small', false, 1048576, array['image/jpeg'])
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
         and policyname = 'phoenix_crm_photos_small_service_role'
     ) then
    execute $policy$
      create policy phoenix_crm_photos_small_service_role
        on storage.objects
        for all
        to service_role
        using (bucket_id = 'phoenix-crm-photos-small')
        with check (bucket_id = 'phoenix-crm-photos-small')
    $policy$;
  end if;
end $$;

commit;
