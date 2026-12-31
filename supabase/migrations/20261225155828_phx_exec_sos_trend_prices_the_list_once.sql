-- phx_exec_sos_trend works out its price list ONCE per call. SPEED ONLY: the answer is unchanged.
--
-- WHY. The price list, the period_price CTE, is read in one place, so Postgres folds it into the join. For a manager it
-- expects one row of sales, picks a nested loop, and works the whole list out again for every row it really finds: 403
-- rows by 37 product-months, 14,839 calls of phx_factory_price for a district manager with 8 areas. "as materialized"
-- keeps the list and reads it. Not enable_nestloop off: the loop is fine once what it repeats is a finished list.
--
-- MEASURED ON PRODUCTION, 25 Dec 2026, best of two calls, before and after: CNS Upper Egypt with its 8 areas 2,173 ms
-- and 177 ms, Pedia with 17 areas 425 and 24, Anti Infective Giza 48 and 18; one whole line and the whole company
-- unchanged (123 and 122, 160 and 161). phx_exec_distributor_product has the same shape and did not move (122 and 118),
-- so it is left alone.
--
-- PROVEN IDENTICAL ON PRODUCTION, 25 Dec 2026: 63 combinations of line, region, areas, distributors, products, months
-- and hidden products, 388 rows, compared as text through EXCEPT ALL in both directions: 0 different either way.
--
-- ROLLBACK: re-apply supabase/migrations/20261023170300_phx_exec_sos_trend_prices_each_product_once.sql, which holds the
-- previous body. It replaces one read-only function body: no row is touched and the grants stay as they are.

begin;

create or replace function public.phx_exec_sos_trend(p_periods text[] default '{}'::text[], p_lines text[] default '{}'::text[], p_distributors text[] default '{}'::text[], p_regions text[] default '{}'::text[], p_areas text[] default '{}'::text[], p_products text[] default '{}'::text[], p_exclude_codes text[] default array['LA003'::text, 'LA004'::text, 'SS001'::text])
 returns table(period text, units numeric, value numeric)
 language plpgsql
 stable security definer
 set search_path to 'public'
 set statement_timeout to '45s'
as $function$
#variable_conflict use_column
declare
  -- Normalised ONCE, exactly as the old per-row sub-selects normalised them.
  v_lines         text[] := array(select lower(btrim(x)) from unnest(p_lines) as x);
  v_distributors  text[] := array(select upper(btrim(x)) from unnest(p_distributors) as x);
  v_regions       text[] := array(select upper(btrim(x)) from unnest(p_regions) as x);
  v_areas         text[] := array(select upper(btrim(x)) from unnest(p_areas) as x);
  v_products      text[] := array(select upper(btrim(x)) from unnest(p_products) as x);
  v_exclude_codes text[] := array(select upper(btrim(x)) from unnest(p_exclude_codes) as x);
begin
  if cardinality(p_lines) > 0 and not coalesce('' = any(v_lines), false) then
    -- Line-scoped and no blank line asked for: read only those lines' rows, on the line index.
    return query
    with g as (
      select
        f.period,
        f.official_line,
        case when cardinality(p_distributors) = 0 then null else f.distributor_code end as distributor_code,
        case when cardinality(p_regions) = 0 then null else f.region_code end as region_code,
        case when cardinality(p_areas) = 0 then null else f.area_code end as area_code,
        f.product_code,
        f.is_direct,
        sum(f.total_qty) as q,
        sum(f.effective_units) as eu,
        sum(f.direct_value) as dv
      from public.source_of_sales_fact_rollup f
      where lower(btrim(f.official_line)) = any (v_lines)
        and (cardinality(p_periods) = 0 or f.period = any (p_periods))
      group by 1, 2, 3, 4, 5, 6, 7
      offset 0 -- keeps the per-group predicates below from being pushed back down onto every row
    ),
    period_price as materialized (
      select d.product_code, d.period,
             public.phx_factory_price(d.product_code, d.period) as period_price
      from (select distinct g.product_code, g.period from g) d
    )
    select
      g.period,
      sum(g.q) as units,
      sum(case when g.is_direct
               then g.dv
               else g.eu * coalesce(pp.period_price, 0) end) as value
    from g
    left join public.source_of_sales_products p
      on upper(btrim(p.product_code)) = upper(btrim(g.product_code))
    left join period_price pp
      on pp.product_code = g.product_code and pp.period = g.period
    where (
        cardinality(p_lines) = 0
        or lower(btrim(coalesce(g.official_line, ''))) = any (v_lines)
      )
      and (
        cardinality(p_distributors) = 0
        or upper(btrim(coalesce(g.distributor_code, ''))) = any (v_distributors)
      )
      and (
        cardinality(p_regions) = 0
        or upper(btrim(coalesce(g.region_code, ''))) = any (v_regions)
      )
      and (
        cardinality(p_areas) = 0
        or upper(btrim(coalesce(nullif(g.area_code, ''), 'DIRECT'))) = any (v_areas)
      )
      and (
        cardinality(p_products) = 0
        or upper(btrim(coalesce(g.product_code, ''))) = any (v_products)
      )
      and (
        cardinality(p_exclude_codes) = 0
        or upper(btrim(coalesce(g.product_code, ''))) <> all (v_exclude_codes)
      )
    group by g.period;
  else
    return query
    with g as (
      select
        f.period,
        case when cardinality(p_lines) = 0 then null else f.official_line end as official_line,
        case when cardinality(p_distributors) = 0 then null else f.distributor_code end as distributor_code,
        case when cardinality(p_regions) = 0 then null else f.region_code end as region_code,
        case when cardinality(p_areas) = 0 then null else f.area_code end as area_code,
        f.product_code,
        f.is_direct,
        sum(f.total_qty) as q,
        sum(f.effective_units) as eu,
        sum(f.direct_value) as dv
      from public.source_of_sales_fact_rollup f
      where (cardinality(p_periods) = 0 or f.period = any (p_periods))
      group by 1, 2, 3, 4, 5, 6, 7
      offset 0 -- keeps the per-group predicates below from being pushed back down onto every row
    ),
    period_price as materialized (
      select d.product_code, d.period,
             public.phx_factory_price(d.product_code, d.period) as period_price
      from (select distinct g.product_code, g.period from g) d
    )
    select
      g.period,
      sum(g.q) as units,
      sum(case when g.is_direct
               then g.dv
               else g.eu * coalesce(pp.period_price, 0) end) as value
    from g
    left join public.source_of_sales_products p
      on upper(btrim(p.product_code)) = upper(btrim(g.product_code))
    left join period_price pp
      on pp.product_code = g.product_code and pp.period = g.period
    where (
        cardinality(p_lines) = 0
        or lower(btrim(coalesce(g.official_line, ''))) = any (v_lines)
      )
      and (
        cardinality(p_distributors) = 0
        or upper(btrim(coalesce(g.distributor_code, ''))) = any (v_distributors)
      )
      and (
        cardinality(p_regions) = 0
        or upper(btrim(coalesce(g.region_code, ''))) = any (v_regions)
      )
      and (
        cardinality(p_areas) = 0
        or upper(btrim(coalesce(nullif(g.area_code, ''), 'DIRECT'))) = any (v_areas)
      )
      and (
        cardinality(p_products) = 0
        or upper(btrim(coalesce(g.product_code, ''))) = any (v_products)
      )
      and (
        cardinality(p_exclude_codes) = 0
        or upper(btrim(coalesce(g.product_code, ''))) <> all (v_exclude_codes)
      )
    group by g.period;
  end if;
end;
$function$;

revoke execute on function public.phx_exec_sos_trend(text[], text[], text[], text[], text[], text[], text[]) from public, anon, authenticated;
grant execute on function public.phx_exec_sos_trend(text[], text[], text[], text[], text[], text[], text[]) to service_role;

commit;
