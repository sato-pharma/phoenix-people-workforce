-- phx_closing_counting_rows: one closing month's sales rows of one line, with only what counting who bought reads.
--
-- WHY (owner, 25 Dec 2026, "Fix Customer Count"). The managers' Customer Count took 8 to 16 s to open. It reads five
-- published months, and each month asked for every distributor file apart, a page at a time: 95 requests for a Pedia
-- view's 10,167 rows, 63 of them empty because most files carry nothing of that line. The month comes in one now.
--
-- WHAT IT RETURNS. One json array of arrays in id order, not a set, so no row cap applies. The columns and their order
-- are COUNTING_ROW_SELECT's in src/lib/sales/monthly-closing-details.ts: change one, change both.
--
-- NO FIGURE CHANGES, AND NONE IS DECIDED HERE. The caller names the validated batches and a line pattern that admits at
-- least that line's rows, and still tests each row's line itself, exactly as it does on the rows it pages through. No
-- viewer's scope is applied here either: the caller applies it, as it always has.
--
-- MEASURED on production: Pedia October 0.23 s, CNS November (21,562 rows) 0.70 s.
--
-- SECURITY DEFINER (search_path 'public'), executable by the service role only, as the read was. Until it is applied
-- the app pages through the files as before (PGRST202); any other failure throws, never a short month.
--
-- ROLLBACK: drop function if exists public.phx_closing_counting_rows(uuid[], text);

begin;

set local lock_timeout = '5s';

create or replace function public.phx_closing_counting_rows(p_batch_ids uuid[], p_line_pattern text)
returns json
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce(
    json_agg(
      json_build_array(
        r.id, r.row_number, r.distributor_code, r.invoice_period, r.official_line, r.region_code, r.area_code, r.brick_id,
        r.client_code, r.product_code, r.qty, r.discount, r.value, r.is_direct,
        r.client_name, r.area_name, r.region_name, r.product_name
      )
      order by r.id
    ),
    '[]'::json
  )
  from public.source_of_sales_import_rows r
  where r.batch_id = any (p_batch_ids)
    and (p_line_pattern is null or r.official_line ilike p_line_pattern);
$$;

revoke execute on function public.phx_closing_counting_rows(uuid[], text) from public, anon, authenticated;
grant execute on function public.phx_closing_counting_rows(uuid[], text) to service_role;

commit;
