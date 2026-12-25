-- phx_crm_visit_rows(date, date): every CRM visit of a stretch of days, for the whole company, in ONE statement.
--
-- WHY (owner, 25 Dec 2026, "Fix Business Review"). The Business Review counts each month's visits, so it read
-- crm_visits_unified through the CRM read door one day per request, four at a time. Measured on production that
-- day for its window, July to November 2026: 155 requests, 81,985 rows and 34 MB, 11-13 s of the page's 14-18 s;
-- the rest of the review takes under 2 s. One month is one request here.
--
-- WHAT IT RETURNS. One jsonb array, not a set, because PostgREST's 1,000-row cap applies to a set-returning
-- function too (phx_crm_contact_roster is the precedent). One tuple per row of the view, in id order, as the door
-- returned them:
--   [agent_crm_id, agent_hr_id, agent_name, ampm, contact_crm_id, crm_save_date, crm_visit_id, double_crm_id,
--    double_hr_id, double_name, double2_hr_id, double2_name, is_unplanned, speciality, visit_date, visit_type,
--    comment of an unlabelled field visit (type -30), else null]
--
-- NO FIGURE CHANGES, AND NONE IS DECIDED HERE: these are the view's own rows, unfiltered. The caller still collapses
-- repeat submissions, splits AM · PM · Pharmacies and counts. Departed agents are IN, as the review asks for them
-- (rule 1 of src/lib/business-review/sources/visits.ts), so a reader that must not see them never asks this function.
--
-- MEASURED on production: November (17,075 rows) 0.9 s, about 3 MB.
--
-- SECURITY DEFINER (search_path 'public'), executable by the service role only, as the reads were. Until it is
-- applied the app falls back to the door's day-by-day read (PGRST202).
--
-- ROLLBACK:
--   drop function if exists public.phx_crm_visit_rows(date, date);

begin;

set local lock_timeout = '5s';

create or replace function public.phx_crm_visit_rows(p_from date, p_to date)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_array(
        v.agent_crm_id, v.agent_hr_id, v.agent_name, v.ampm, v.contact_crm_id, v.crm_save_date, v.crm_visit_id,
        v.double_crm_id, v.double_hr_id, v.double_name, v.double2_hr_id, v.double2_name, v.is_unplanned,
        v.speciality, v.visit_date, v.visit_type, case when v.visit_type = -30 then v.comment end
      )
      order by v.id
    ),
    '[]'::jsonb
  )
  from public.crm_visits_unified v
  where v.visit_date between p_from and p_to;
$$;

comment on function public.phx_crm_visit_rows(date, date) is
  'Every crm_visits_unified row of a stretch of days, departed agents included, one tuple per visit in id order: '
  '[agent_crm_id, agent_hr_id, agent_name, ampm, contact_crm_id, crm_save_date, crm_visit_id, double_crm_id, '
  'double_hr_id, double_name, double2_hr_id, double2_name, is_unplanned, speciality, visit_date, visit_type, '
  'comment of a type -30 visit]. Read by readCompanyVisitRows (src/lib/crm/company-visit-rows.ts) for the Business '
  'Review. See supabase/migrations/20261225131119_phx_crm_visit_rows_in_one_statement.sql.';

revoke execute on function public.phx_crm_visit_rows(date, date) from public, anon, authenticated;
grant execute on function public.phx_crm_visit_rows(date, date) to service_role;

notify pgrst, 'reload schema';

commit;
