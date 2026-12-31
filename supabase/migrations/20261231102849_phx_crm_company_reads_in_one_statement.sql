-- phx_crm_company_visits / _plans: a company window of the CRM's visits and planned calls, one statement each.
--
-- WHY (owner, 31 Dec 2026, "fix the slow team visit frequency answer in Fino"). The Marketing Manager asked Fino which
-- customers are short of visits and waited 13.3 s. A viewer of every line has no list of people to name, so the KPIs
-- board behind the answer read the company's month a day per request: 175 requests and 34 MB for 85 reps, its two
-- halves one after the other. A national sales manager's line was cured of the same thing on 25 Dec 2026
-- (20261225133444_phx_crm_people_reads_in_one_statement.sql); these are its two siblings for everybody.
--
-- WHAT THEY RETURN. One jsonb array each, not a set, because PostgREST's 1,000-row cap applies to a set-returning
-- function too. The SAME tuples as phx_crm_people_visits and phx_crm_people_plans, column for column:
--   visits  [id, agent_crm_id, agent_hr_id, agent_name, ampm, comment, contact_crm_id, crm_contact_grade,
--            crm_save_date, crm_visit_id, double_crm_id, double_hr_id, source, speciality, visit_date, visit_type,
--            visit_type_description, phoenix_customer_validated], in id order
--   plans   [crm_plan_entry_id, agent_crm_id, agent_hr_id, contact_crm_id, contact_grade, contact_name,
--            crm_region_name, plan_date, plan_status, speciality, synced_at], by entry id, day and hr id
--
-- NO FIGURE CHANGES, AND NONE IS DECIDED HERE: these are the CRM doors' own views under the doors' own filters
-- (applyVisitFilter in src/lib/crm/reads.ts; scanPlanEntries in src/lib/crm/rep-doctor-lists.ts). The caller hands
-- over the departed agents to leave out, applies the viewer's own reach to the rows, and still collapses repeats and
-- counts. Change a filter there, change it here.
--
-- MEASURED on production for 1-31 December: 17,519 visits in 0.75 s, 25,103 planned calls in 1.3 s.
--
-- The check-ins need no sibling: the company window of the retired iReports360 feed is one short page already.
--
-- SECURITY DEFINER (search_path 'public'), executable by the service role only, as the reads were. Until they are
-- applied the app falls back to the day walks (PGRST202).
--
-- ROLLBACK:
--   drop function if exists public.phx_crm_company_visits(date, date, bigint[], integer[], boolean, boolean);
--   drop function if exists public.phx_crm_company_plans(date, date);

begin;

set local lock_timeout = '5s';

create or replace function public.phx_crm_company_visits(
  p_from date, p_to date, p_excluded_crm_ids bigint[], p_visit_types integer[], p_kpi_only boolean, p_keep_awaiting boolean
)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_array(
        v.id, v.agent_crm_id, v.agent_hr_id, v.agent_name, v.ampm, v.comment, v.contact_crm_id, v.crm_contact_grade,
        v.crm_save_date, v.crm_visit_id, v.double_crm_id, v.double_hr_id, v.source, v.speciality, v.visit_date,
        v.visit_type, v.visit_type_description, v.phoenix_customer_validated
      )
      order by v.id
    ),
    '[]'::jsonb
  )
  from public.crm_visits_unified v
  where v.visit_date between p_from and p_to
    and not (v.exclusion_crm_id = any (p_excluded_crm_ids))
    and (p_visit_types is null or v.visit_type = any (p_visit_types))
    and (
      not p_kpi_only
      or (v.counts_in_kpi and (p_keep_awaiting or v.phoenix_customer_validated is not false))
    );
$$;

create or replace function public.phx_crm_company_plans(p_from date, p_to date)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_array(
        e.crm_plan_entry_id, e.agent_crm_id, e.agent_hr_id, e.contact_crm_id, e.contact_grade, e.contact_name,
        e.crm_region_name, e.plan_date, e.plan_status, e.speciality, e.synced_at
      )
      order by e.crm_plan_entry_id, e.plan_date, e.agent_hr_id nulls last
    ),
    '[]'::jsonb
  )
  from public.crm_plan_entries_unified e
  where e.plan_date between p_from and p_to;
$$;

comment on function public.phx_crm_company_visits(date, date, bigint[], integer[], boolean, boolean) is
  'The company''s crm_visits_unified rows of a window, one tuple per visit in id order, under the visits door''s own '
  'filters. Read by queryVisits through src/lib/crm/people-rows.ts. '
  'See supabase/migrations/20261231102849_phx_crm_company_reads_in_one_statement.sql.';
comment on function public.phx_crm_company_plans(date, date) is
  'The company''s crm_plan_entries_unified rows of a window, one tuple per planned call by entry id. Read by '
  'scanPlanEntries through src/lib/crm/people-rows.ts. '
  'See supabase/migrations/20261231102849_phx_crm_company_reads_in_one_statement.sql.';

revoke execute on function public.phx_crm_company_visits(date, date, bigint[], integer[], boolean, boolean) from public, anon, authenticated;
revoke execute on function public.phx_crm_company_plans(date, date) from public, anon, authenticated;
grant execute on function public.phx_crm_company_visits(date, date, bigint[], integer[], boolean, boolean) to service_role;
grant execute on function public.phx_crm_company_plans(date, date) to service_role;

notify pgrst, 'reload schema';

commit;
