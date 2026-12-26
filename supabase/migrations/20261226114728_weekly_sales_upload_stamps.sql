-- WHAT: phx_weekly_sales_upload_stamps() answers, for every uploaded weekly sheet, one short stamp of the rows it
--       holds: how many there are, and one number mixed from each row's id and the transaction that last wrote it.
--       Any insert, update or delete, from any screen, trigger or hand-run SQL, gives that sheet another stamp.
-- WHY:  Weekly Sales read all 89,053 rows (42 MB, 98 requests, 4.5 to 27 s on production, 26 Dec 2026) on every
--       manager's open, because the server kept them for 60 s and the opens are minutes apart. The rows change only
--       when a sheet is uploaded. With the stamps the server keeps the rows and re-reads only the sheets that
--       changed. A read only: it adds no trigger and no lock to any write. About 0.1 s over the whole table.
-- ROLLBACK: drop function public.phx_weekly_sales_upload_stamps(); the server then goes back to its 60 s memory.

create or replace function public.phx_weekly_sales_upload_stamps()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(sheet.batch_id, sheet.stamp), '{}'::jsonb)
  from (
    select
      r.batch_id::text as batch_id,
      count(*)::text || ':' || bit_xor(hashint8extended(r.id, r.xmin::text::bigint))::text as stamp
    from public.weekly_sales_rows r
    where r.batch_id is not null
    group by r.batch_id
  ) sheet
$$;

comment on function public.phx_weekly_sales_upload_stamps() is
  'One stamp per weekly sheet: it changes whenever any of the sheet''s rows is added, changed or removed. Read by src/lib/sales/weekly/row-cache.ts.';

revoke all on function public.phx_weekly_sales_upload_stamps() from public, anon, authenticated;
grant execute on function public.phx_weekly_sales_upload_stamps() to service_role;
