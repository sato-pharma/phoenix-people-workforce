-- marketing_sales_lift
--
-- WHAT THIS CHANGES: one read-only function, public.phx_marketing_sales_lift, for the "Extra sales" tab of the
-- Marketing ROI Report. No table, no row and no existing function changes.
--
-- WHY: the ROI figures count every sale the target pharmacies make after the pay date, including the sales they
-- were already making. This one compares: what those pharmacies sold of the promoted products BEFORE and AFTER the
-- pay month, against what similar pharmacies (same product, same area, in no approved request) did over the same
-- months. It decides nothing: no ROI verdict reads it and no request is blocked by it.
--
-- HOW
--   window     up to p_window_months full months each side of the pay month's first day, the same length both
--              sides, never past p_last_period.
--   once       a pharmacy and product counts once, under the FIRST month it was paid for, so the months add up.
--   expected   its own sales before x (similar pharmacies after / before). An area whose similar pharmacies sold
--              fewer than p_min_similar_units packs before is too thin to compare with, so the whole company's
--              pharmacies are used, and with those too thin as well the sales are expected to stay as they were.
--   value      packs x the factory price of p_last_period on BOTH sides, so a price rise is never an extra sale.
--   left out   direct orders, which carry no distributor customer code, and p_exclude_codes.
--
-- ROLLBACK: drop function public.phx_marketing_sales_lift(text, text[], text[], integer, numeric);

begin;

create or replace function public.phx_marketing_sales_lift(
  p_last_period text,
  p_statuses text[],
  p_exclude_codes text[] default '{}'::text[],
  p_window_months integer default 3,
  p_min_similar_units numeric default 100
)
returns jsonb
language sql
stable
set search_path to 'public', 'pg_temp'
set statement_timeout to '30s'
as $function$
  with bounds as (
    select to_date(p_last_period || '-01', 'YYYY-MM-DD') as last_month
  ),
  req as materialized (
    select mr.id,
      date_trunc('month', mr.pay_date)::date as pay_month,
      coalesce(mr.estimated_cost, 0)::numeric as cost,
      least(
        p_window_months,
        ((extract(year from b.last_month) - extract(year from mr.pay_date)) * 12
          + extract(month from b.last_month) - extract(month from mr.pay_date) + 1)::integer
      ) as months
    from marketing_requests mr
    cross join bounds b
    where mr.pay_date is not null
      and mr.status = any (p_statuses)
      and mr.pay_date < (b.last_month + interval '1 month')
  ),
  dist as materialized (
    select distinct ru.marketing_normalized_name, ru.parent_distributor_code from marketing_roi_distributor_rollup ru
  ),
  feeds as materialized (
    select distinct ru.sos_distributor_code, ru.parent_distributor_code from marketing_roi_distributor_rollup ru
  ),
  claims as materialized (
    select distinct on (d.parent_distributor_code, c.normalized_pharmacy_code, upper(btrim(sp.product_code)))
      req.pay_month, req.months,
      d.parent_distributor_code as distributor_code,
      c.normalized_pharmacy_code as customer_code,
      upper(btrim(sp.product_code)) as product_code
    from req
    join marketing_request_pharmacies ph on ph.request_id = req.id
    join marketing_pharmacy_distributor_codes c on c.id = ph.distributor_code_id
    join marketing_distributors md on md.id = c.distributor_id
    join dist d on d.marketing_normalized_name = md.normalized_name
    join marketing_request_products pr on pr.request_id = req.id
    join marketing_products mp on mp.id = pr.product_id
    join source_of_sales_products sp on lower(btrim(sp.normalized_product_name)) = lower(btrim(mp.normalized_name))
    where coalesce(btrim(c.normalized_pharmacy_code), '') <> ''
      and coalesce(c.active, true)
      and not (upper(btrim(sp.product_code)) = any (p_exclude_codes))
    order by d.parent_distributor_code, c.normalized_pharmacy_code, upper(btrim(sp.product_code)), req.pay_month, req.months desc
  ),
  span as (
    select to_char(min(pay_month - make_interval(months => months)), 'YYYY-MM') as first_period from claims
  ),
  sales as materialized (
    select f.parent_distributor_code as distributor_code,
      lower(btrim(regexp_replace(coalesce(r.client_code, ''), '\s+', ' ', 'g'))) as customer_code,
      upper(btrim(r.product_code)) as product_code,
      nullif(btrim(r.area_code), '') as area_code,
      r.invoice_period,
      sum(coalesce(r.qty, 0))::numeric as units
    from source_of_sales_import_rows r
    join source_of_sales_import_batches b on b.id = r.batch_id and b.status = 'validated'
    join feeds f on f.sos_distributor_code = r.distributor_code
    where r.validation_state = 'valid'
      and not coalesce(r.is_direct, false)
      and coalesce(btrim(r.client_code), '') <> ''
      and r.invoice_period >= (select first_period from span)
      and r.invoice_period <= p_last_period
      and upper(btrim(r.product_code)) in (select product_code from claims)
    group by 1, 2, 3, 4, 5
  ),
  mine as materialized (
    select cl.pay_month, cl.months, cl.distributor_code, cl.customer_code, cl.product_code,
      min(s.area_code) as area_code,
      coalesce(sum(s.units) filter (where s.invoice_period < to_char(cl.pay_month, 'YYYY-MM')), 0) as before_units,
      coalesce(sum(s.units) filter (where s.invoice_period >= to_char(cl.pay_month, 'YYYY-MM')), 0) as after_units
    from claims cl
    left join sales s
      on s.distributor_code = cl.distributor_code
     and s.customer_code = cl.customer_code
     and s.product_code = cl.product_code
     and s.invoice_period >= to_char(cl.pay_month - make_interval(months => cl.months), 'YYYY-MM')
     and s.invoice_period < to_char(cl.pay_month + make_interval(months => cl.months), 'YYYY-MM')
    group by 1, 2, 3, 4, 5
  ),
  similar_pharmacies as materialized (
    select w.pay_month, w.months, s.product_code, s.area_code,
      sum(s.units) filter (where s.invoice_period < to_char(w.pay_month, 'YYYY-MM')) as before_units,
      sum(s.units) filter (where s.invoice_period >= to_char(w.pay_month, 'YYYY-MM')) as after_units
    from (select distinct pay_month, months, product_code from claims) w
    join sales s
      on s.product_code = w.product_code
     and s.invoice_period >= to_char(w.pay_month - make_interval(months => w.months), 'YYYY-MM')
     and s.invoice_period < to_char(w.pay_month + make_interval(months => w.months), 'YYYY-MM')
    where not exists (
      select 1 from claims t where t.distributor_code = s.distributor_code and t.customer_code = s.customer_code
    )
    group by 1, 2, 3, 4
  ),
  company as materialized (
    select pay_month, months, product_code, sum(before_units) as before_units, sum(after_units) as after_units
    from similar_pharmacies group by 1, 2, 3
  ),
  compared as (
    select m.pay_month, m.months, m.product_code, m.before_units, m.after_units,
      m.before_units * case
        when coalesce(a.before_units, 0) >= p_min_similar_units then coalesce(a.after_units, 0) / a.before_units
        when coalesce(c.before_units, 0) >= p_min_similar_units then coalesce(c.after_units, 0) / c.before_units
        else 1
      end as expected_units
    from mine m
    left join similar_pharmacies a
      on a.pay_month = m.pay_month and a.months = m.months and a.product_code = m.product_code and a.area_code = m.area_code
    left join company c
      on c.pay_month = m.pay_month and c.months = m.months and c.product_code = m.product_code
  ),
  prices as (
    select product_code, coalesce(public.phx_factory_price(product_code, p_last_period), 0)::numeric as price
    from (select distinct product_code from claims) p
  )
  select jsonb_build_object(
    'spend', coalesce((
      select jsonb_agg(jsonb_build_object('payMonth', to_char(pay_month, 'YYYY-MM'), 'months', months, 'requests', n, 'cost', cost) order by pay_month)
      from (select pay_month, max(months) as months, count(*) as n, sum(cost) as cost from req group by pay_month) x
    ), '[]'::jsonb),
    'pairs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'payMonth', to_char(cp.pay_month, 'YYYY-MM'),
        'before', round(cp.before_units * pr.price, 2),
        'after', round(cp.after_units * pr.price, 2),
        'expected', round(cp.expected_units * pr.price, 2)
      ) order by cp.pay_month, cp.product_code)
      from compared cp join prices pr using (product_code)
    ), '[]'::jsonb)
  );
$function$;

comment on function public.phx_marketing_sales_lift(text, text[], text[], integer, numeric) is
  'Marketing ROI Report, Extra sales tab: target pharmacies before and after the pay month against similar pharmacies. Read-only; no ROI verdict uses it.';

revoke all on function public.phx_marketing_sales_lift(text, text[], text[], integer, numeric) from public, anon, authenticated;
grant execute on function public.phx_marketing_sales_lift(text, text[], text[], integer, numeric) to service_role;

commit;
