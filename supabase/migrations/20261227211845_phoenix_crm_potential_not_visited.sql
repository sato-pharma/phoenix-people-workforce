-- phoenix_crm_potential_not_visited(uuid[], date): of the customers named, the ones no rep's visit has counted for since a
-- day, in ONE statement.
--
-- WHY (owner, 27 Dec 2026: "build 1 and 2", the second being the customers above 15 prescriptions a month who were not
-- visited in the last 30 days). The Potential summary shows how many there are beside every product, region and rep. For
-- the whole company that is about 1,400 customers and their 90,000 visits, read for a few hundred names.
--
-- WHAT IT RETURNS. One jsonb array of customer ids: the ones with no visit on or after p_since, never visited included.
--
-- WHICH VISITS. The rep's own that make a customer's "Last visit" on the list behind the figure:
-- phoenix_crm_countable_visits_with_history less the visits left out of the KPIs (a fake visit is no visit). A manager's
-- own visit is one too, because somebody did see the customer, but no function names those: the app reads them through
-- the managers' own reader (loadManagerVisitDaysOn), as the list does, and takes those customers out.
--
-- IT DECIDES NOTHING. Which customers are above 15, and how many days count, stay in the app (rangeOf, NOT_VISITED_DAYS).
--
-- SECURITY DEFINER (search_path 'public'), executable by the service role only. The app asks for the whole company, holds
-- the answer for a minute, and gives each reader his own territories (potentialRangesAudience, boardSeats).
--
-- ROLLBACK:
--   drop function if exists public.phoenix_crm_potential_not_visited(uuid[], date);

begin;

set local lock_timeout = '5s';

create or replace function public.phoenix_crm_potential_not_visited(p_customer_ids uuid[], p_since date)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
  with asked as materialized (
    select distinct a.customer_id
    from unnest(p_customer_ids) as a (customer_id)
  ),
  seen as materialized (
    select distinct v.customer_id
    from public.phoenix_crm_countable_visits_with_history v
    join asked a on a.customer_id = v.customer_id
    where v.visit_date >= p_since
      and v.is_test = false
      and v.left_out_of_kpis = false
  )
  select coalesce(jsonb_agg(a.customer_id order by a.customer_id), '[]'::jsonb)
  from asked a
  where not exists (select 1 from seen s where s.customer_id = a.customer_id);
$$;

comment on function public.phoenix_crm_potential_not_visited(uuid[], date) is
  'Of the customers named, the ones with no countable visit of a rep on or after the day given, as one jsonb array of ids. '
  'A visit left out of the KPIs is no visit. Read by loadPotentialRangeNotVisited '
  '(src/lib/phoenix-crm/server/potential-ranges.ts). See '
  'supabase/migrations/20261227211845_phoenix_crm_potential_not_visited.sql.';

revoke execute on function public.phoenix_crm_potential_not_visited(uuid[], date) from public, anon, authenticated;
grant execute on function public.phoenix_crm_potential_not_visited(uuid[], date) to service_role;

notify pgrst, 'reload schema';

commit;
