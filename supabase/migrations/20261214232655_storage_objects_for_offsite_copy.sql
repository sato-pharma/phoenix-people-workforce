-- storage_objects_for_offsite_copy
--
-- WHAT THIS CHANGES: adds one read-only function, public.phx_storage_objects_for_offsite_copy, that lists the
--   files in the named storage buckets (bucket, path, size, type, when stored), a page at a time in
--   (bucket, path) order. It reads storage.objects and writes nothing. Only service_role may call it.
-- WHY: the evidence photos get an off-site copy in Cloudflare R2 (owner, 14 Dec 2026: "an off-site copy of
--   the evidence photos. The Drive backup covers only the database and the code"). The hourly copy job
--   (src/lib/offsite-copy/evidence-offsite-copy.ts) compares this list with what R2 already holds and copies the
--   rest. storage.objects is not exposed through the API, so the job needs this one door to read it.
-- ROLLBACK: drop function if exists public.phx_storage_objects_for_offsite_copy(text[], text, text, integer);
--   Nothing else depends on it; the copy job then fails loudly and copies nothing.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

begin;

create or replace function public.phx_storage_objects_for_offsite_copy(
  p_buckets text[],
  p_after_bucket text default null,
  p_after_name text default null,
  p_limit integer default 5000
)
returns table (bucket_id text, name text, size bigint, mimetype text, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
set statement_timeout = '60s'
as $$
  select o.bucket_id,
         o.name,
         coalesce((o.metadata ->> 'size')::bigint, 0) as size,
         o.metadata ->> 'mimetype' as mimetype,
         o.created_at
    from storage.objects o
   where o.bucket_id = any (p_buckets)
     and o.name is not null
     and (p_after_bucket is null or (o.bucket_id, o.name) > (p_after_bucket, p_after_name))
   order by o.bucket_id, o.name
   limit least(greatest(coalesce(p_limit, 5000), 1), 10000);
$$;

comment on function public.phx_storage_objects_for_offsite_copy(text[], text, text, integer) is
  'The evidence files to copy off-site to Cloudflare R2, a page at a time in (bucket, path) order. Read-only. service_role only. src/lib/offsite-copy/evidence-offsite-copy.ts';

revoke execute on function public.phx_storage_objects_for_offsite_copy(text[], text, text, integer) from public, anon, authenticated;
grant execute on function public.phx_storage_objects_for_offsite_copy(text[], text, text, integer) to service_role;

commit;
