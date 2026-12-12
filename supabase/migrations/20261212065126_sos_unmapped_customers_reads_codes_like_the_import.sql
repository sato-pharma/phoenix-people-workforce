-- sos_unmapped_customers_reads_codes_like_the_import
--
-- WHAT THIS CHANGES: rewrites the one read-only function behind SoS Magic's "Unmapped customers" tab
-- (sos_unmapped_customers). Same columns, same caller. Two things stop being listed:
--   1. A customer whose code is mapped under the same distributor with or without leading zeros.
--      Overseas sends 0001500267; many of its mappings are stored as 1500267. The import already treats
--      the two as one customer (numericCanonicalKey in src/lib/sales/normalizer/resolvers.ts, scoped to
--      the distributor), so their sales land on their bricks — but this list compared the text exactly
--      and called 281 of them "never mapped". Measured on production 2026-12-12: 444 rows listed, 64 real.
--   2. A switched-off copy that never had a sale under its own distributor while the SAME code (exact
--      text, never zero-stripped across distributors) is active under a sister feed of the same
--      distributor (EP / EP-PHS / EP-BK, IS / IS-S, …). The 95 plain-EPDA rows of the 27 Oct 2026
--      archive work were this: every one is active under EPDA-Pharmacies, where its sales arrive.
-- The direct-order exclusion of 20261212050000 (PR 1082) and the pinned search_path are kept.
-- WHY: owner, 2026-12-12: "fix the Unmapped list".
-- ROLLBACK: re-run the function body from 20261010040000_sos_unmapped_customers_list.sql with the
-- is_direct filter and `set search_path to 'public'` from 20261212050000 (PR 1082).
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
as $$
  -- code_key: a purely numeric code without its leading zeros, anything else upper-cased — the same
  -- key the import resolves a customer by, always together with its own distributor.
  with sales as (
    select upper(btrim(r.distributor_code)) as dist,
           case when btrim(r.client_code) ~ '^[0-9]+$' then coalesce(nullif(ltrim(btrim(r.client_code), '0'), ''), '0')
                else upper(btrim(r.client_code)) end as code_key,
           (array_agg(r.distributor_code order by r.id desc))[1] as distributor_code,
           (array_agg(r.client_code order by r.id desc))[1] as customer_code,
           count(*) as sales_rows,
           min(r.invoice_period) as first_period, max(r.invoice_period) as last_period,
           string_agg(distinct r.official_line, ', ' order by r.official_line) as lines,
           (array_agg(r.client_name order by r.id desc))[1] as client_name,
           (array_agg(r.client_address order by r.id desc))[1] as client_address
      from public.source_of_sales_import_rows r
     where r.client_code is not null and btrim(r.client_code) <> ''
       -- A direct order is placed by its own venue's brick, stamped on the row; it has no customer-map row.
       and not (coalesce(r.is_direct, false) and coalesce(btrim(r.brick_id), '') <> '')
     group by 1, 2
  ), map_rows as (
    select m.*, upper(btrim(m.distributor_code)) as dist,
           case when btrim(m.customer_code) ~ '^[0-9]+$' then coalesce(nullif(ltrim(btrim(m.customer_code), '0'), ''), '0')
                else upper(btrim(m.customer_code)) end as code_key
      from public.source_of_sales_customer_map m
  ), active_keys as (
    select distinct dist, code_key from map_rows where active
  ), off_rows as (
    select distinct on (o.dist, o.code_key)
           o.dist, o.code_key, o.distributor_code, o.customer_code, o.customer_name, o.address, o.brick_id, o.area_code, o.source, o.updated_at
      from map_rows o
     where not o.active
     order by o.dist, o.code_key, o.updated_at desc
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
           and exists (
             select 1 from public.source_of_sales_customer_map t
              where t.active
                and upper(btrim(t.distributor_code)) <> o.dist
                and split_part(upper(btrim(t.distributor_code)), '-', 1) = split_part(o.dist, '-', 1)
                and btrim(t.customer_code) = btrim(o.customer_code)
           )
         )
   order by 1, 2
$$;

revoke execute on function public.sos_unmapped_customers() from public, anon, authenticated;
grant execute on function public.sos_unmapped_customers() to service_role;

commit;
