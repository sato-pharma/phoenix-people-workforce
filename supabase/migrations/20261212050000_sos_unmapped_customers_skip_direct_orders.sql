-- sos_unmapped_customers(): a direct order is never listed as "never mapped" when its own row carries a brick.
--
-- WHAT THIS CHANGES: re-creates one read-only function with a single added condition in its `sales` step —
-- a direct-order row (is_direct) that already carries a brick is left out. Everything else is verbatim from
-- 20261013030000_pin_search_path_on_the_last_two_functions.sql (search_path pin and 60s timeout kept).
-- WHY: owner, 2026-12-12 ("how come never mapped … and we have detailed location and brick and area"). The
-- Direct Orders module writes each approved order into the sales under `DirectReq` with the venue's OWN brick
-- and area stamped on the row; it never writes a customer-map row. The list only asked the customer map, so
-- every direct-order pharmacy read "Never mapped": 157 of 157 on production, while 251 of 251 of their rows
-- carry a brick and an area. A direct row with NO brick is still listed, because that one really is unplaced.
-- ROLLBACK: re-apply the function body from 20261013030000_pin_search_path_on_the_last_two_functions.sql.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story. Nothing here writes
-- a row. Callable by service_role only (the app's server), never by a browser role. Idempotent.

begin;

create or replace function public.sos_unmapped_customers()
returns table (
  distributor_code text,
  customer_code text,
  customer_name text,
  address text,
  why text,
  last_brick_id text,
  last_area_code text,
  last_source text,
  switched_off_at timestamptz,
  sales_rows bigint,
  first_period text,
  last_period text,
  lines text
)
language sql
stable
set search_path to 'public'
set statement_timeout to '60s'
as $$
  with sales as (
    select r.distributor_code, r.client_code as customer_code, count(*) as sales_rows,
           min(r.invoice_period) as first_period, max(r.invoice_period) as last_period,
           string_agg(distinct r.official_line, ', ' order by r.official_line) as lines,
           (array_agg(r.client_name order by r.id desc))[1] as client_name,
           (array_agg(r.client_address order by r.id desc))[1] as client_address
      from public.source_of_sales_import_rows r
     where r.client_code is not null and btrim(r.client_code) <> ''
       -- A direct order is placed by its own venue's brick, stamped on the row; it has no customer-map row.
       and not (coalesce(r.is_direct, false) and coalesce(btrim(r.brick_id), '') <> '')
     group by r.distributor_code, r.client_code
  ), off_rows as (
    select distinct on (m.distributor_code, m.customer_code)
           m.distributor_code, m.customer_code, m.customer_name, m.address, m.brick_id, m.area_code, m.source, m.updated_at
      from public.source_of_sales_customer_map m
     where not m.active
     order by m.distributor_code, m.customer_code, m.updated_at desc
  )
  select coalesce(o.distributor_code, s.distributor_code),
         coalesce(o.customer_code, s.customer_code),
         coalesce(nullif(o.customer_name, ''), s.client_name),
         coalesce(nullif(o.address, ''), s.client_address),
         case when o.customer_code is not null then 'switched off' else 'never mapped' end,
         o.brick_id, o.area_code, o.source, o.updated_at,
         coalesce(s.sales_rows, 0), s.first_period, s.last_period, s.lines
    from sales s
    full join off_rows o on o.distributor_code = s.distributor_code and o.customer_code = s.customer_code
   where not exists (
     select 1 from public.source_of_sales_customer_map a
      where a.active
        and a.distributor_code = coalesce(o.distributor_code, s.distributor_code)
        and a.customer_code = coalesce(o.customer_code, s.customer_code)
   )
   order by 1, 2
$$;

revoke execute on function public.sos_unmapped_customers() from public, anon, authenticated;
grant execute on function public.sos_unmapped_customers() to service_role;

commit;
