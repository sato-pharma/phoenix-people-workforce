-- phoenix_crm_potential_range_rows(text[], text): the customers of the Potential summary, each with what is saved on him, in
-- ONE statement and nothing more; and when the caller already holds them and nothing has changed, only that.
--
-- WHY (owner, 27 Dec 2026: "make the page faster its too slow", then "make it more faster"). The table and the list of
-- customers behind a figure both read phoenix_crm_potential_summary_rows, the Customer potential dashboard's read: every
-- customer with every figure and every pharmacy link by Cairo day. Measured on production that evening for the whole
-- company: 279 ms in the database and 1,480 kB sent, again for each page opened. The Potential summary reads no pharmacy
-- and no day, and the figures change a few times a day.
--
-- WHAT IT RETURNS. One jsonb object, not a set, because PostgREST's 1,000-row cap applies to a set-returning function too:
--   stamp:     a digest of every customer and every figure in the answer;
--   customers: one tuple per active, real PM customer of the territories named, filled or not:
--              [customer_id, seat_id, {product family: prescriptions a month}];
--              null when p_known is that very stamp: what the caller holds is still the answer.
--
-- IT DECIDES NOTHING. Which range a figure is in stays in the app (rangeOf). The filters are
-- phoenix_crm_potential_summary_rows' own: active PM customers, real entries, each table by its own territory. One customer
-- has at most one figure a product (phoenix_crm_customer_potentials_one_per_family).
--
-- SECURITY DEFINER (search_path 'public'), executable by the service role only. The app asks for the whole company, keeps
-- the answer in the server's memory, and gives each reader his own territories (potentialRangesAudience, boardSeats).
--
-- It takes the place of a one-argument draft, applied the same evening and never read by a released version.
--
-- ROLLBACK:
--   drop function if exists public.phoenix_crm_potential_range_rows(text[], text);

begin;

set local lock_timeout = '5s';

drop function if exists public.phoenix_crm_potential_range_rows(text[]);

create or replace function public.phoenix_crm_potential_range_rows(p_seat_ids text[], p_known text)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
  with listed as materialized (
    select c.id, c.seat_id
    from public.phoenix_crm_customers c
    where c.seat_id = any (p_seat_ids)
      and c.list_type = 'PM'
      and c.status = 'active'
      and c.is_test = false
  ),
  figures as materialized (
    select p.customer_id, p.product_family, p.rx_per_month
    from public.phoenix_crm_customer_potentials p
    where p.seat_id = any (p_seat_ids)
      and p.is_test = false
  ),
  stamped as materialized (
    select md5(
      concat_ws(
        '|',
        (select count(*) from listed),
        (select sum(hashtextextended(l.id::text || ' ' || l.seat_id, 0)) from listed l),
        (select count(*) from figures),
        (select sum(hashtextextended(f.customer_id::text || ' ' || f.rx_per_month::text || ' ' || f.product_family, 0)) from figures f)
      )
    ) as stamp
  )
  select jsonb_build_object(
    'stamp', s.stamp,
    'customers',
    case
      when s.stamp is distinct from p_known then coalesce(
        (
          select jsonb_agg(jsonb_build_array(l.id, l.seat_id, coalesce(o.potential, '{}'::jsonb)) order by l.id)
          from listed l
          left join (
            select f.customer_id, jsonb_object_agg(f.product_family, f.rx_per_month) as potential
            from figures f
            group by f.customer_id
          ) o on o.customer_id = l.id
        ),
        '[]'::jsonb
      )
    end
  )
  from stamped s;
$$;

comment on function public.phoenix_crm_potential_range_rows(text[], text) is
  'The customers of the Potential summary: {stamp, customers}, customers one tuple per active PM customer of the named '
  'territories: [customer_id, seat_id, {product family: prescriptions a month}]. Given the stamp of the answer the caller '
  'holds, customers is null while nothing has changed. It decides nothing. Read by heldRangeCustomers '
  '(src/lib/phoenix-crm/server/potential-ranges.ts). See '
  'supabase/migrations/20261227204637_phoenix_crm_potential_range_rows.sql.';

revoke execute on function public.phoenix_crm_potential_range_rows(text[], text) from public, anon, authenticated;
grant execute on function public.phoenix_crm_potential_range_rows(text[], text) to service_role;

notify pgrst, 'reload schema';

commit;
