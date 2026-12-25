-- phx_crm_visit_person_days: how many real Phoenix CRM visits name each person on each day of a window.
--
-- WHY (owner, 25 Dec 2026, "Fix Field Absence"). The Field Absence Calendar took 5 to 8 s to open. The one read every
-- deduction, calendar and absence screen shares (loadPhoenixWorkEvidenceDays) walked every visit the company made in
-- the month, 14,027 in December, a thousand a request and one request after another, to learn 1,711 person-days. The
-- days are counted here instead, in one request.
--
-- WHAT IT RETURNS. One jsonb array of [hr_id, visit_date, visits], not a set, because PostgREST's 1,000-row cap applies
-- to a set-returning function too. The hr id is as stored; the caller folds spellings with its own key.
--
-- NO FIGURE CHANGES, AND NONE IS DECIDED HERE. It is foldPhoenixWorkEvidence's visits half (src/lib/crm/
-- phoenix-work-evidence.ts) in SQL: test rows and rows copied from iReports360 are left out, everyone named on a visit
-- (the rep, the manager, the senior, the product manager, every companion) is credited once per visit whatever the
-- case of the letters, under the first spelling in that order. Change the rule there, change it here.
--
-- MEASURED on production for 1-25 December: 0.25 s.
--
-- SECURITY DEFINER (search_path 'public'), executable by the service role only, as the read was. Until it is applied
-- the app walks the pages as before (PGRST202); any other failure throws, because a short list charges a worked day.
--
-- ROLLBACK: drop function if exists public.phx_crm_visit_person_days(date, date);

begin;

set local lock_timeout = '5s';

create or replace function public.phx_crm_visit_person_days(p_from date, p_to date)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
  with visits as materialized (
    select v.id, v.visit_date, v.rep_hr_id, v.manager_hr_id, v.senior_hr_id, v.product_manager_hr_id
    from public.phoenix_crm_visits v
    where not v.is_test
      and v.imported_from_ireports360_at is null
      and v.visit_date between p_from and p_to
  ),
  named as (
    select v.id, v.visit_date, btrim(p.hr_id) as hr_id, p.place
    from visits v
    cross join lateral (
      values (1, v.rep_hr_id), (2, v.manager_hr_id), (3, v.senior_hr_id), (4, v.product_manager_hr_id)
    ) p(place, hr_id)
    union all
    select v.id, v.visit_date, btrim(c.hr_id), 5
    from visits v
    join public.phoenix_crm_visit_companions c on c.visit_id = v.id
  ),
  once as (
    select distinct on (n.id, upper(n.hr_id)) n.hr_id, n.visit_date
    from named n
    where n.hr_id <> ''
    order by n.id, upper(n.hr_id), n.place, n.hr_id
  ),
  days as (
    select o.hr_id, o.visit_date, count(*)::integer as visits
    from once o
    group by o.hr_id, o.visit_date
  )
  select coalesce(
    jsonb_agg(jsonb_build_array(d.hr_id, d.visit_date, d.visits) order by d.visit_date, d.hr_id),
    '[]'::jsonb
  )
  from days d;
$$;

revoke execute on function public.phx_crm_visit_person_days(date, date) from public, anon, authenticated;
grant execute on function public.phx_crm_visit_person_days(date, date) to service_role;

commit;
