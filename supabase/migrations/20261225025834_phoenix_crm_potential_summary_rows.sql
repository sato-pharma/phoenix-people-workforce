-- phoenix_crm_potential_summary_rows(text[]): what the Customer potential summary counts, one tuple per customer, in
-- ONE statement.
--
-- WHY (owner, 25 Dec 2026: "Find why it's slow", then "Fix Customer Potential"). The summary read every PM customer,
-- every potential and every pharmacy link of the territories and counted them in the app. Measured on production that
-- day for the whole company: 60 requests and 11 MB (8,174 customers, 14,096 potentials, 21,127 links), about 3 s, and
-- then 4.4 s to work out each row's Cairo day, for about 84 kB of totals. The links had more than doubled in five days.
--
-- WHAT IT RETURNS. One jsonb array, not a set, because PostgREST's 1,000-row cap applies to a set-returning function
-- too (phx_crm_contact_roster is the precedent). One tuple per active, real PM customer of the territories named:
--   [customer_id, seat_id, potentials, links]
--     potentials: [Cairo day, product family, prescriptions a month] per day and family;
--     links:      [Cairo day, direct order, has a Sato code, origin, how many] per day and kind.
--
-- IT GROUPS, IT DECIDES NOTHING. What "linked", "by hand", "filled" and "ready" mean stays in the app
-- (isPharmacyLinked, isAddedByHand, potentialStage, one of which knows one customer by name), in the one fold the
-- Excel file and the detailed list use too (customerStates). The filters are readPotentialRows' own: active PM
-- customers, real entries, links not removed, each table by its own territory.
--
-- SECURITY DEFINER (search_path 'public'), executable by the service role only, as the reads were: who may read which
-- territories is decided by the caller (potentialBoardAudience, boardSeats) and named here. Until it is applied the app
-- falls back to the three reads (PGRST202).
--
-- ROLLBACK:
--   drop function if exists public.phoenix_crm_potential_summary_rows(text[]);

begin;

set local lock_timeout = '5s';

create or replace function public.phoenix_crm_potential_summary_rows(p_seat_ids text[])
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
  with potential_days as (
    select p.customer_id, (p.entered_at at time zone 'Africa/Cairo')::date as day, p.product_family, sum(p.rx_per_month) as rx
    from public.phoenix_crm_customer_potentials p
    where p.seat_id = any (p_seat_ids)
      and p.is_test = false
    group by 1, 2, 3
  ),
  potentials as (
    select d.customer_id, jsonb_agg(jsonb_build_array(d.day, d.product_family, d.rx) order by d.day, d.product_family) as facts
    from potential_days d
    group by d.customer_id
  ),
  link_days as (
    select
      l.customer_id,
      (l.linked_at at time zone 'Africa/Cairo')::date as day,
      l.direct_order,
      coalesce(l.sato_code ~ '\S', false) as has_sato_code,
      l.origin,
      count(*) as links
    from public.phoenix_crm_customer_pharmacy_links l
    where l.seat_id = any (p_seat_ids)
      and l.is_test = false
      and l.removed_at is null
    group by 1, 2, 3, 4, 5
  ),
  links as (
    select
      d.customer_id,
      jsonb_agg(jsonb_build_array(d.day, d.direct_order, d.has_sato_code, d.origin, d.links) order by d.day, d.direct_order, d.has_sato_code, d.origin) as facts
    from link_days d
    group by d.customer_id
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_array(c.id, c.seat_id, coalesce(p.facts, '[]'::jsonb), coalesce(l.facts, '[]'::jsonb))
      order by c.id
    ),
    '[]'::jsonb
  )
  from public.phoenix_crm_customers c
  left join potentials p on p.customer_id = c.id
  left join links l on l.customer_id = c.id
  where c.seat_id = any (p_seat_ids)
    and c.list_type = 'PM'
    and c.status = 'active'
    and c.is_test = false;
$$;

comment on function public.phoenix_crm_potential_summary_rows(text[]) is
  'What the Customer potential summary counts, one tuple per active PM customer of the named territories: [customer_id, '
  'seat_id, [[Cairo day, family, rx]], [[Cairo day, direct order, has a Sato code, origin, count]]]. It groups and '
  'decides nothing. Read by loadPotentialStates (src/lib/phoenix-crm/server/customer-potential-board.ts). See '
  'supabase/migrations/20261225025834_phoenix_crm_potential_summary_rows.sql.';

revoke execute on function public.phoenix_crm_potential_summary_rows(text[]) from public, anon, authenticated;
grant execute on function public.phoenix_crm_potential_summary_rows(text[]) to service_role;

notify pgrst, 'reload schema';

commit;
