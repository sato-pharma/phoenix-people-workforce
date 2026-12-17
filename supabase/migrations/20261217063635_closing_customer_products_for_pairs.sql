-- closing_customer_products_for_pairs
--
-- WHAT THIS CHANGES (Potential against sales, owner 2026-12-17):
--   One new read function, phx_closing_customer_products_for_pairs(line, periods, pairs): the Monthly Closing's own
--   customer sales for several months, narrowed to the distributor code pairs of the pharmacies linked to a customer,
--   WITH THE PRODUCT KEPT.
--
-- WHY:
--   His words: "I WANT THIS PAGE TO CONSIDER THE 5RX SAGINKGO AS A TARGET OF 5 BOXES SAGINKGO … SHOW EACH DR % PER
--   PRODUCT PER MONTH … HIGHLIGHT THE PHARMACIES ACTUALLY PAID FROM THE PHS DIDNOT". Its sibling
--   phx_closing_customers_for_pairs adds a pharmacy's products together, so it cannot answer per product.
--
--   🔒 THE MONTHLY CLOSING IS THE ONE SOURCE OF SALES TRUTH. The body is phx_closing_customers' own, product kept:
--   validated batches only; the same three Head Office codes left out; a direct order at its own value; every other
--   row at effective_units × the product's price in that month, resolved once per product and month in a CTE (never
--   phx_factory_price per row); the row's own area and brick, else the customer map's. Added up over the products it
--   returns that function's figures for the same pairs — proven on production before this merged.
--
--   A code is matched without its leading zeros and in lower case, as pharmacyCodeKey (src/lib/phoenix-crm/
--   pharmacy-details-rules.ts) files it: a rep types "66905" for the distributor's "0000066905". code_key is that form.
--   A pair may carry a brick_id: a distributor whose code is not proof of a shop (EP-PHS) is matched on its brick too.
--   Two pairs naming one row never double it (EXISTS, not a join).
--
-- SECURITY DEFINER (search_path public), executable by service_role only, exactly like its sibling. The caller passes
-- published months only; this function does not decide that.
--
-- ROLLBACK:
--   drop function if exists public.phx_closing_customer_products_for_pairs(text, text[], jsonb);
--
-- Nothing here is destructive or bulk: one new function, no table and no row touched.

begin;

set local lock_timeout = '5s';

create or replace function public.phx_closing_customer_products_for_pairs(
  p_line text,
  p_periods text[],
  p_pairs jsonb
)
returns table (
  period text,
  distributor_code text,
  code_key text,
  area_code text,
  brick_id text,
  product_code text,
  units numeric,
  value numeric
)
language sql
stable
security definer
set search_path to 'public'
set statement_timeout to '60s'
as $$
  with wanted as materialized (
    select distinct
      upper(btrim(x.distributor_code)) as distributor_code,
      regexp_replace(lower(regexp_replace(x.client_code, '\s+', '', 'g')), '^0+(?=.)', '') as code_key,
      nullif(btrim(coalesce(x.brick_id, '')), '') as brick_id
    from jsonb_to_recordset(coalesce(p_pairs, '[]'::jsonb)) as x(distributor_code text, client_code text, brick_id text)
    where coalesce(btrim(x.distributor_code), '') <> ''
      and coalesce(btrim(x.client_code), '') <> ''
  ),
  months as (
    select distinct btrim(m) as period
    from unnest(coalesce(p_periods, array[]::text[])) as m
    where btrim(m) ~ '^[0-9]{4}-[0-9]{2}$'
  ),
  price as materialized (
    select c.code, mo.period,
           coalesce(
             (select h.factory_price from public.source_of_sales_product_price_history h
               where upper(btrim(h.product_code)) = c.code and h.effective_period <= mo.period
               order by h.effective_period desc limit 1),
             (select pr.factory_price from public.source_of_sales_products pr
               where upper(btrim(pr.product_code)) = c.code limit 1)
           ) as factory_price
    from (
      select upper(btrim(pm.product_code)) as code from public.source_of_sales_products pm
      union
      select upper(btrim(ph.product_code)) as code from public.source_of_sales_product_price_history ph
    ) c
    cross join months mo
  ),
  rows_in as (
    select f.period,
           upper(btrim(f.distributor_code)) as distributor_code,
           regexp_replace(lower(regexp_replace(f.client_code, '\s+', '', 'g')), '^0+(?=.)', '') as code_key,
           coalesce(nullif(f.area_code, ''), cm.area_code) as area_code,
           coalesce(nullif(f.brick_id, ''), cm.brick_id) as brick_id,
           upper(btrim(f.product_code)) as product_code,
           f.total_qty as units,
           case when coalesce(f.is_direct, false) then coalesce(f.direct_value, 0)
                else f.effective_units * coalesce(pp.factory_price, 0) end as value
    from public.source_of_sales_fact_rollup f
    join months mo on mo.period = f.period
    join public.source_of_sales_import_batches b on b.id = f.batch_id and b.status = 'validated'
    left join price pp on pp.code = upper(btrim(f.product_code)) and pp.period = f.period
    left join public.source_of_sales_customer_map cm
      on cm.distributor_code = f.distributor_code and cm.customer_code = f.client_code and cm.active
    where lower(btrim(f.official_line)) = lower(btrim(p_line))
      and f.client_code is not null
      and upper(btrim(coalesce(f.product_code, ''))) not in ('LA003', 'LA004', 'SS001')
      and upper(btrim(f.distributor_code)) in (select w.distributor_code from wanted w)
      and regexp_replace(lower(regexp_replace(f.client_code, '\s+', '', 'g')), '^0+(?=.)', '') in (select w.code_key from wanted w)
  )
  select r.period, r.distributor_code, r.code_key, r.area_code, r.brick_id, r.product_code, sum(r.units), sum(r.value)
  from rows_in r
  where exists (
    select 1 from wanted w
    where w.distributor_code = r.distributor_code
      and w.code_key = r.code_key
      and (w.brick_id is null or w.brick_id = r.brick_id)
  )
  group by r.period, r.distributor_code, r.code_key, r.area_code, r.brick_id, r.product_code;
$$;

comment on function public.phx_closing_customer_products_for_pairs(text, text[], jsonb) is
  'Potential against sales: the Monthly Closing''s own customer rows (phx_closing_customers'' rules) with the product '
  'kept, for each month in p_periods, narrowed to the distributor code pairs in p_pairs ([{distributor_code, '
  'client_code, brick_id?}]). A code matches without its leading zeros. Pass the line as the closing names it '
  '(''anti infective'', never ''anti_infective''). See '
  'supabase/migrations/20261217063635_closing_customer_products_for_pairs.sql.';

revoke execute on function public.phx_closing_customer_products_for_pairs(text, text[], jsonb) from public, anon, authenticated;
grant execute on function public.phx_closing_customer_products_for_pairs(text, text[], jsonb) to service_role;

notify pgrst, 'reload schema';

commit;
