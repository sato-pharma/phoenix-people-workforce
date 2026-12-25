-- phoenix_crm_potential_sales_rows: the company-wide rows Potential vs sales starts from, in one answer.
--
-- WHY (owner, 25 Dec 2026, "Fix Potential vs sales"). A fresh open took a national sales manager 16 to 20 s. A shop
-- shared by customers of different reps is split between them, so every saved potential and pharmacy link is read,
-- whoever's they are: 14,096 and 21,127 of them, a thousand at a time, each page waiting for the one before, then 7,670
-- customers in 52 requests and the pharmacies' codes in seven more reads. The page was built for a quarter of that.
--
-- WHAT IT RETURNS. One json object of lists of arrays, not a set, so no row cap applies. Every list is in id order and
-- every array's order is the one named in src/lib/phoenix-crm/server/potential-sales.ts: change one, change both.
--   customers     the active, real PM customers with a real saved potential: id, name, seat
--   potentials    their saved potentials: customer, seat, product family, Rx a month
--   links         their pharmacy links still in force
--   crm_links, crm_codes, marketing, venue_codes   the distributor codes of the pharmacies those links name
--   merged, merged_twice   the direct-order venues merged into those venues, and those merged into them
--
-- NOTHING IS DECIDED HERE. These are the rows the app read before, by the same conditions. The split, the shops, the
-- certain codes, the targets and who may see what stay in the app. No viewer's scope is applied: the caller applies it.
--
-- SECURITY DEFINER (search_path 'public'), executable by the service role only, as the reads were.
--
-- ROLLBACK: drop function if exists public.phoenix_crm_potential_sales_rows();

begin;

set local lock_timeout = '5s';

create or replace function public.phoenix_crm_potential_sales_rows()
returns json
language sql
stable
security definer
set search_path to 'public'
as $$
  with customers as materialized (
    select c.id, c.name, c.seat_id
    from public.phoenix_crm_customers c
    where c.list_type = 'PM' and c.status = 'active' and not c.is_test
      and c.id in (select p.customer_id from public.phoenix_crm_customer_potentials p where not p.is_test)
  ),
  links as materialized (
    select l.*
    from public.phoenix_crm_customer_pharmacy_links l
    where not l.is_test and l.removed_at is null and l.customer_id in (select c.id from customers c)
  ),
  merged as materialized (
    select v.id, v.merged_into_pharmacy_id, v.phoenix_pharmacy_code
    from public.direct_order_pharmacies v
    where v.merged_into_pharmacy_id in (select l.direct_order_pharmacy_id from links l)
  ),
  merged_twice as materialized (
    select v.id, v.merged_into_pharmacy_id, v.phoenix_pharmacy_code
    from public.direct_order_pharmacies v
    where v.merged_into_pharmacy_id in (select m.id from merged m)
  )
  select json_build_object(
    'customers', (select coalesce(json_agg(json_build_array(c.id, c.name, c.seat_id) order by c.id), '[]'::json) from customers c),
    'potentials', (
      select coalesce(json_agg(json_build_array(p.customer_id, p.seat_id, p.product_family, p.rx_per_month) order by p.id), '[]'::json)
      from public.phoenix_crm_customer_potentials p
      where not p.is_test and p.customer_id in (select c.id from customers c)
    ),
    'links', (
      select coalesce(
        json_agg(
          json_build_array(
            l.customer_id, l.pharmacy_key, l.pharmacy_name, l.source_kind, l.source_id, l.pharma_overseas_code, l.ibn_sina_code,
            l.other_distributor_codes, l.direct_order, l.direct_order_pharmacy_id, l.sato_code
          )
          order by l.id
        ),
        '[]'::json
      )
      from links l
    ),
    'crm_links', (
      select coalesce(json_agg(json_build_array(d.crm_customer_id, d.distributor_code, d.customer_code) order by d.id), '[]'::json)
      from public.phoenix_crm_pharmacy_distributor_links d
      where d.active and d.crm_customer_id in (select l.source_id from links l where l.source_kind = 'crm_pharmacy')
    ),
    'crm_codes', (
      select coalesce(json_agg(json_build_array(k.crm_customer_id, k.distributor, k.code) order by k.id), '[]'::json)
      from public.phoenix_crm_pharmacy_codes k
      where k.crm_customer_id in (select l.source_id from links l where l.source_kind = 'crm_pharmacy')
    ),
    'marketing', (
      select coalesce(json_agg(json_build_array(k.pharmacy_id, k.mapped_distributor_code, k.mapped_customer_code, k.mapped_brick_id) order by k.id), '[]'::json)
      from public.marketing_pharmacy_distributor_codes k
      where k.active and k.pharmacy_id in (select l.source_id from links l where l.source_kind = 'marketing_pharmacy')
    ),
    'venue_codes', (
      select coalesce(json_agg(json_build_array(k.pharmacy_id, k.distributor_code, k.customer_code, k.mapped_brick_id) order by k.id), '[]'::json)
      from public.direct_order_pharmacy_distributor_codes k
      where k.pharmacy_id in (
        select l.direct_order_pharmacy_id from links l
        union all select m.id from merged m
        union all select t.id from merged_twice t
      )
    ),
    'merged', (select coalesce(json_agg(json_build_array(m.id, m.merged_into_pharmacy_id, m.phoenix_pharmacy_code) order by m.id), '[]'::json) from merged m),
    'merged_twice', (select coalesce(json_agg(json_build_array(t.id, t.merged_into_pharmacy_id, t.phoenix_pharmacy_code) order by t.id), '[]'::json) from merged_twice t)
  );
$$;

comment on function public.phoenix_crm_potential_sales_rows() is
  'Potential vs sales: every active PM customer with a saved potential, their potentials, their pharmacy links and the '
  'distributor codes behind them, company-wide, as one json object of lists. Raw rows only: the app splits, joins and '
  'scopes. The order of each array is named in src/lib/phoenix-crm/server/potential-sales.ts.';

revoke execute on function public.phoenix_crm_potential_sales_rows() from public, anon, authenticated;
grant execute on function public.phoenix_crm_potential_sales_rows() to service_role;

notify pgrst, 'reload schema';

commit;
