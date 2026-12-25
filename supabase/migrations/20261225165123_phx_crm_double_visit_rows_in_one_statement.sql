-- phx_crm_double_visit_rows: the company's double visits of a stretch of days, in one statement.
--
-- WHY (owner, 25 Dec 2026, "Fix Training Manager"). The double-visit panel counts whole days since January, for the
-- person looking and up to eight reps on probation. For the Training Manager those days fall in about 24 weeks, each
-- week was a request of its own, four at a time, and the page waited for all of them: 2.4 of its 3.1 s.
--
-- WHAT IT RETURNS. One json array, not a set, so no row cap applies. One tuple per row of the view, in id order:
--   [id, crm_visit_id, visit_date, agent_crm_id, agent_hr_id, agent_name, contact_crm_id, contact_name, customer_name,
--    crm_save_date, double_crm_id, double_hr_id, double_name, double2_crm_id, double2_hr_id, double2_name,
--    companion_hr_ids, ampm, visit_type, visit_type_description, speciality]
--
-- NO FIGURE CHANGES, AND NONE IS DECIDED HERE: these are the visits door's own rows under its own filters
-- (applyVisitFilter in src/lib/crm/reads.ts: doubleOnly, visitTypes, kpiOnly, the departed agents the caller hands
-- over). The caller still collapses repeat saves and credits the visits. Change a filter there, change it here.
--
-- MEASURED on production: 11,491 double visits since January in 0.8 to 1.4 s, a quarter of them in 0.1 s.
--
-- SECURITY DEFINER (search_path 'public'), executable by the service role only, as the reads were. Until it is
-- applied the app falls back to a week per request (PGRST202).
--
-- ROLLBACK: drop function if exists public.phx_crm_double_visit_rows(date, date, bigint[], integer[], boolean);

begin;

set local lock_timeout = '5s';

create or replace function public.phx_crm_double_visit_rows(
  p_from date, p_to date, p_excluded_crm_ids bigint[], p_visit_types integer[], p_kpi_only boolean
)
returns json
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce(
    json_agg(
      json_build_array(
        v.id, v.crm_visit_id, v.visit_date, v.agent_crm_id, v.agent_hr_id, v.agent_name, v.contact_crm_id, v.contact_name,
        v.customer_name, v.crm_save_date, v.double_crm_id, v.double_hr_id, v.double_name, v.double2_crm_id, v.double2_hr_id,
        v.double2_name, v.companion_hr_ids, v.ampm, v.visit_type, v.visit_type_description, v.speciality
      )
      order by v.id
    ),
    '[]'::json
  )
  from public.crm_visits_unified v
  where v.visit_date between p_from and p_to
    and v.visit_type = any (p_visit_types)
    and not (v.exclusion_crm_id = any (p_excluded_crm_ids))
    and (not p_kpi_only or (v.counts_in_kpi and v.phoenix_customer_validated is not false))
    and (
      (v.source = 'phoenix' and v.double_hr_id is not null)
      or (v.source <> 'phoenix' and v.double_crm_id is not null and v.double_crm_id <> 0)
    );
$$;

comment on function public.phx_crm_double_visit_rows(date, date, bigint[], integer[], boolean) is
  'The company''s double visits of a stretch of days, one tuple per crm_visits_unified row in id order, under the visits '
  'door''s own filters. Read by queryVisits through src/lib/crm/people-rows.ts, where the tuple''s order is named.';

revoke execute on function public.phx_crm_double_visit_rows(date, date, bigint[], integer[], boolean) from public, anon, authenticated;
grant execute on function public.phx_crm_double_visit_rows(date, date, bigint[], integer[], boolean) to service_role;

notify pgrst, 'reload schema';

commit;
