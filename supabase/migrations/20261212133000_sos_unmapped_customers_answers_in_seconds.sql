-- sos_unmapped_customers_answers_in_seconds
--
-- WHAT THIS CHANGES: rewrites the one read-only function behind SoS Magic's "Unmapped customers" tab
-- (sos_unmapped_customers) so it answers in about 5 seconds instead of 14 to 18. Same columns, same
-- caller, the SAME rows: compared on production 2026-12-12 with EXCEPT ALL both ways, 14 rows each, 0
-- different. Three things changed, none of them what is listed:
--   1. A customer with an active mapping is dropped BEFORE the import rows are grouped. The old body
--      grouped all 468,000 rows first (a 62 MB sort to disk) and threw away almost every group after.
--   2. "A switched-off copy whose exact code is active under a sister feed" is read once, as a join over
--      the few switched-off rows (off_twins), instead of one scan of the whole map for each of them
--      (99 scans of 110,000 rows, 6.3 s).
--   3. The function carries work_mem 64MB and enable_mergejoin off, so the anti-joins hash in memory
--      instead of sorting 468,000 rows to disk. They apply only while this function runs.
-- WHY: after the owner placed the last 10 customers (12 Dec 2026, "Place the 10"), the tab answered
-- "Could not list the unmapped customers: AbortError: Supabase request timed out." every time.
-- The direct-order exclusion (20261212050000), the code matching (20261212065126) and the pinned
-- search_path are kept word for word.
-- ROLLBACK: re-run 20261212065126_sos_unmapped_customers_reads_codes_like_the_import.sql.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story. Nothing here
-- writes a row. Callable by service_role only (the app's server), never by a browser role. Idempotent.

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
set work_mem to '64MB'
set enable_mergejoin to 'off'
as $$
  -- code_key: a purely numeric code without its leading zeros, anything else upper-cased — the same
  -- key the import resolves a customer by, always together with its own distributor.
  with map_rows as (
    select m.*, upper(btrim(m.distributor_code)) as dist,
           case when btrim(m.customer_code) ~ '^[0-9]+$' then coalesce(nullif(ltrim(btrim(m.customer_code), '0'), ''), '0')
                else upper(btrim(m.customer_code)) end as code_key
      from public.source_of_sales_customer_map m
  ), active_keys as materialized (
    select distinct dist, code_key from map_rows where active
  ), sales as (
    select k.dist, k.code_key,
           (array_agg(k.distributor_code order by k.id desc))[1] as distributor_code,
           (array_agg(k.client_code order by k.id desc))[1] as customer_code,
           count(*) as sales_rows,
           min(k.invoice_period) as first_period, max(k.invoice_period) as last_period,
           string_agg(distinct k.official_line, ', ' order by k.official_line) as lines,
           (array_agg(k.client_name order by k.id desc))[1] as client_name,
           (array_agg(k.client_address order by k.id desc))[1] as client_address
      from (
        select r.id, r.distributor_code, r.client_code, r.invoice_period, r.official_line, r.client_name, r.client_address,
               upper(btrim(r.distributor_code)) as dist,
               case when btrim(r.client_code) ~ '^[0-9]+$' then coalesce(nullif(ltrim(btrim(r.client_code), '0'), ''), '0')
                    else upper(btrim(r.client_code)) end as code_key
          from public.source_of_sales_import_rows r
         where r.client_code is not null and btrim(r.client_code) <> ''
           -- A direct order is placed by its own venue's brick, stamped on the row; it has no customer-map row.
           and not (coalesce(r.is_direct, false) and coalesce(btrim(r.brick_id), '') <> '')
      ) k
     -- A customer with an active mapping never reaches the list, so it is dropped BEFORE the grouping:
     -- grouping every import row first took about 18 s and timed the SoS Magic tab out (12 Dec 2026).
     where not exists (select 1 from active_keys a where a.dist = k.dist and a.code_key = k.code_key)
     group by 1, 2
  ), off_rows as (
    select distinct on (o.dist, o.code_key)
           o.dist, o.code_key, o.distributor_code, o.customer_code, o.customer_name, o.address, o.brick_id, o.area_code, o.source, o.updated_at
      from map_rows o
     where not o.active
     order by o.dist, o.code_key, o.updated_at desc
  ), off_twins as (
    -- A switched-off row whose code is mapped, and active, under a sister distributor (IS / IS-S / IS-L):
    -- read once as a join over the few switched-off rows, never as a scan of the whole map per row.
    select distinct o.dist, o.code_key
      from off_rows o
      join public.source_of_sales_customer_map t
        on btrim(t.customer_code) = btrim(o.customer_code)
       and t.active
       and upper(btrim(t.distributor_code)) <> o.dist
       and split_part(upper(btrim(t.distributor_code)), '-', 1) = split_part(o.dist, '-', 1)
  )
  select coalesce(o.distributor_code, s.distributor_code) as distributor_code,
         coalesce(o.customer_code, s.customer_code) as customer_code,
         coalesce(nullif(o.customer_name, ''), s.client_name) as customer_name,
         coalesce(nullif(o.address, ''), s.client_address) as address,
         case when o.code_key is not null then 'switched off' else 'never mapped' end as why,
         o.brick_id as last_brick_id, o.area_code as last_area_code, o.source as last_source, o.updated_at as switched_off_at,
         coalesce(s.sales_rows, 0) as sales_rows, s.first_period, s.last_period, s.lines
    from sales s
    full join off_rows o on o.dist = s.dist and o.code_key = s.code_key
   where not exists (
           select 1 from active_keys a
            where a.dist = coalesce(o.dist, s.dist) and a.code_key = coalesce(o.code_key, s.code_key)
         )
     and not (
           s.dist is null
           and exists (select 1 from off_twins w where w.dist = o.dist and w.code_key = o.code_key)
         )
   order by 1, 2
$$;

revoke execute on function public.sos_unmapped_customers() from public, anon, authenticated;
grant execute on function public.sos_unmapped_customers() to service_role;

commit;
