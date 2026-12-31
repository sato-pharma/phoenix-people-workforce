-- phx_crm_week_plans(date, date, integer, text[]): one field week's weekly plans, one tuple per plan, in ONE
-- statement.
--
-- WHY (owner, 25 Dec 2026: the Reps Weekly Plans tab was slow). getWeeklyPlansForWeek
-- (src/lib/crm/plan-board.ts) read every planned call from 14 days before the week to 14 days after it, for the
-- whole company, and folded the calls into plans in the app. Measured on production that day for the week of
-- 19 December: 54 requests, 22,144 rows and 5.8 MB, 4.5-7.0 s over five weeks, to print 86 plans that hold
-- 5,693 calls.
--
-- WHAT IT RETURNS. One jsonb array, not a set, because PostgREST's 1,000-row cap applies to a set-returning
-- function too (phx_crm_contact_roster is the precedent). One tuple per plan that STARTS inside the week:
--   [crm_plan_id, agent_crm_id, agent_hr_id, plan_status, plan_month, plan_year, first_date, last_date,
--    entries, contacts, synced_at]
--
-- NO FIGURE CHANGES. It is summarisePlans (plan-board.ts) said in SQL:
--   * the rep, the month and the year are the plan's first row's, in entry-id order (then day, then hr id);
--   * the status is the MOST RECENTLY SYNCED row's, never the first row's (audit, 21 Sep 2026: a week across a
--     month end keeps its old rows at "Pending" after the CRM has verified it);
--   * a plan belongs to the week its first day falls in, so p_margin_days of rows on each side are read and a
--     plan that started earlier is left out whole. The app passes 6: a plan is a week at most (0 of 2,178
--     plans since June run past their own Saturday), so 6 days before the week show any plan already running,
--     and 6 days after it hold the rest of any plan that starts on its last day.
-- The agent list is matched exactly as the page read matched it (agent_hr_id = any), and null means everyone.
--
-- MEASURED on production under a generic plan, whole company: about 400 ms with a 7-day margin, 166 ms with none.
--
-- SECURITY DEFINER (search_path 'public'), executable by the service role only, as the reads were: the scope is
-- applied by the caller, never by this function. Until it is applied the app falls back to its page walk
-- (PGRST202).
--
-- ROLLBACK:
--   drop function if exists public.phx_crm_week_plans(date, date, integer, text[]);

begin;

set local lock_timeout = '5s';

create or replace function public.phx_crm_week_plans(
  p_week_start date,
  p_week_end date,
  p_margin_days integer,
  p_agent_hr_ids text[]
)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
  with plans as (
    select
      e.crm_plan_id,
      (array_agg(e.agent_crm_id order by e.crm_plan_entry_id, e.plan_date, e.agent_hr_id nulls last))[1] as agent_crm_id,
      (array_agg(e.agent_hr_id order by e.crm_plan_entry_id, e.plan_date, e.agent_hr_id nulls last))[1] as agent_hr_id,
      (array_agg(e.plan_status order by e.synced_at desc nulls last, e.crm_plan_entry_id, e.plan_date, e.agent_hr_id nulls last))[1] as plan_status,
      (array_agg(e.plan_month order by e.crm_plan_entry_id, e.plan_date, e.agent_hr_id nulls last))[1] as plan_month,
      (array_agg(e.plan_year order by e.crm_plan_entry_id, e.plan_date, e.agent_hr_id nulls last))[1] as plan_year,
      min(e.plan_date) as first_date,
      max(e.plan_date) as last_date,
      count(*) as entries,
      count(distinct e.contact_crm_id) as contacts,
      max(e.synced_at) as synced_at,
      min(e.crm_plan_entry_id) as first_entry
    from public.crm_plan_entries_unified e
    where e.plan_kind = 'weekly'
      and e.plan_date between p_week_start - p_margin_days and p_week_end + p_margin_days
      and e.crm_plan_id is not null
      and (p_agent_hr_ids is null or e.agent_hr_id = any (p_agent_hr_ids))
    group by e.crm_plan_id
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_array(
        p.crm_plan_id, p.agent_crm_id, p.agent_hr_id, p.plan_status, p.plan_month, p.plan_year,
        p.first_date, p.last_date, p.entries, p.contacts, p.synced_at
      )
      order by p.first_entry, p.crm_plan_id
    ),
    '[]'::jsonb
  )
  from plans p
  where p.first_date between p_week_start and p_week_end;
$$;

comment on function public.phx_crm_week_plans(date, date, integer, text[]) is
  'The weekly plans that START inside one field week, one tuple per plan: [crm_plan_id, agent_crm_id, agent_hr_id, '
  'plan_status, plan_month, plan_year, first_date, last_date, entries, contacts, synced_at]. Read by '
  'getWeeklyPlansForWeek (src/lib/crm/plan-board.ts), which applies the viewer''s scope through p_agent_hr_ids '
  '(null = everyone). See supabase/migrations/20261225023613_phx_crm_week_plans_in_one_statement.sql.';

revoke execute on function public.phx_crm_week_plans(date, date, integer, text[]) from public, anon, authenticated;
grant execute on function public.phx_crm_week_plans(date, date, integer, text[]) to service_role;

notify pgrst, 'reload schema';

commit;
