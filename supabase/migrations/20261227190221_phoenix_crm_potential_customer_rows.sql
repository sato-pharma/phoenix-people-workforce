-- phoenix_crm_potential_customer_rows(uuid[], date[]): the customers behind one figure of the Potential summary, each
-- with his brick, his grade and how often he was visited, in ONE statement.
--
-- WHY (the CEO, 27 Dec 2026, through the owner). The Potential summary counts, for each rep, the customers at each range
-- of prescriptions of one product. Pressing a figure opens those customers: name, brick, speciality, grade, last visit,
-- how many times he was visited, and how many times since the rep joined. The visits are 91,000 rows; read in the app to
-- count them, one figure of a whole line (838 customers) would send about 20,000 rows for 838 numbers.
--
-- WHAT IT RETURNS. One jsonb array, one tuple per customer asked about:
--   [customer_id, name, customer type, speciality, grade, brick name, visits, visits since the date given, last visit day,
--    visits left out of the KPIs, those since the date given, the left out ones a manager was on, those since the date given]
-- The two arrays are read side by side: p_since[n] is the day customer p_customer_ids[n] is counted from; null counts all.
--
-- WHICH VISITS. phoenix_crm_countable_visits_with_history, the view every visit figure reads, less the visits the owner
-- left out of the KPIs. Never phoenix_crm_visits raw: an off-plan visit waiting for approval, a held one and an archived
-- one are no visit yet. The visits a manager made himself are not here: they join no rep's figure (owner, 20 and 23 Oct
-- 2026), so the app reads them through the managers' own reader and shows them apart.
-- The ones left out are counted APART, in the last four figures and in no other (owner, 27 Dec 2026: shown in red, counted
-- nowhere). The ones a manager was on are told from the rest because fewer people are told those are fake; the app hands
-- each figure to the readers he named and to nobody else (leftOutSight). Who was on a visit is its companions' list and,
-- for a visit from before that list, its three fixed places.
-- The brick is the first active place that names one, the rule of Potential vs sales (readBricks).
--
-- SECURITY DEFINER (search_path 'public'), executable by the service role only: who may read which customers is decided
-- by the caller (potentialRangesAudience, boardSeats), which names them here.
--
-- ROLLBACK:
--   drop function if exists public.phoenix_crm_potential_customer_rows(uuid[], date[]);

begin;

set local lock_timeout = '5s';

create or replace function public.phoenix_crm_potential_customer_rows(p_customer_ids uuid[], p_since date[])
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
  with asked as (
    select a.customer_id, a.since
    from unnest(p_customer_ids, p_since) as a (customer_id, since)
  ),
  seen as (
    select
      a.customer_id, a.since, v.visit_date, v.left_out_of_kpis as left_out,
      case when v.left_out_of_kpis then exists (
        select 1
        from (
          select v.manager_hr_id
          union all select v.senior_hr_id
          union all select v.product_manager_hr_id
          union all select c.hr_id from public.phoenix_crm_visit_companions c where c.visit_id = v.id
        ) as went (hr_id)
        where upper(btrim(went.hr_id)) <> upper(btrim(coalesce(v.rep_hr_id, '')))
      ) else false end as with_manager
    from asked a
    join public.phoenix_crm_countable_visits_with_history v on v.customer_id = a.customer_id
    where v.is_test = false
  ),
  visited as (
    select
      s.customer_id,
      count(*) filter (where not s.left_out) as visits,
      count(*) filter (where not s.left_out and (s.since is null or s.visit_date >= s.since)) as visits_since,
      max(s.visit_date) filter (where not s.left_out) as last_visit,
      count(*) filter (where s.left_out) as left_out,
      count(*) filter (where s.left_out and (s.since is null or s.visit_date >= s.since)) as left_out_since,
      count(*) filter (where s.with_manager) as with_manager,
      count(*) filter (where s.with_manager and (s.since is null or s.visit_date >= s.since)) as with_manager_since
    from seen s
    group by s.customer_id
  ),
  bricks as (
    select distinct on (p.customer_id) p.customer_id, p.brick_name
    from asked a
    join public.phoenix_crm_places p on p.customer_id = a.customer_id
    where p.status = 'active'
      and p.is_test = false
      and p.brick_name ~ '\S'
    order by p.customer_id, p.created_at, p.id
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_array(
        c.id, c.name, c.customer_type, c.speciality, c.grade, b.brick_name,
        coalesce(v.visits, 0), coalesce(v.visits_since, 0), v.last_visit, coalesce(v.left_out, 0), coalesce(v.left_out_since, 0),
        coalesce(v.with_manager, 0), coalesce(v.with_manager_since, 0)
      )
      order by c.id
    ),
    '[]'::jsonb
  )
  from asked a
  join public.phoenix_crm_customers c on c.id = a.customer_id
  left join visited v on v.customer_id = c.id
  left join bricks b on b.customer_id = c.id
  where c.is_test = false;
$$;

comment on function public.phoenix_crm_potential_customer_rows(uuid[], date[]) is
  'The customers behind one figure of the Potential summary: [customer_id, name, customer type, speciality, grade, brick, '
  'visits, visits since the date given, last visit day, visits left out, left out since the date, left out with a manager '
  'on them, those since the date], one tuple per customer '
  'asked about. Visits are the countable ones; the ones left out of the KPIs are counted apart. '
  'Read by loadPotentialRangeCustomers '
  '(src/lib/phoenix-crm/server/potential-ranges.ts). See supabase/migrations/20261227190221_phoenix_crm_potential_customer_rows.sql.';

revoke execute on function public.phoenix_crm_potential_customer_rows(uuid[], date[]) from public, anon, authenticated;
grant execute on function public.phoenix_crm_potential_customer_rows(uuid[], date[]) to service_role;

notify pgrst, 'reload schema';

commit;
