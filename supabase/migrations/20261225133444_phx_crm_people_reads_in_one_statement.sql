-- phx_crm_people_ids / _visits / _checkins / _plans: what a KPIs board reads about a named set of reps, one
-- statement each.
--
-- WHY (owner, 25 Dec 2026, "Fix KPIs"). A national sales manager's KPIs page took 17-23 s to open. His line is more
-- people than one request address can name, so the board read the whole company's month, a day per request:
-- 186 requests and 108,645 rows for 28 reps. The ids are a PARAMETER here, so a whole line is asked for by name,
-- and each kind of row comes back in one request.
--
-- WHAT THEY RETURN. One jsonb array each, not a set, because PostgREST's 1,000-row cap applies to a set-returning
-- function too (phx_crm_contact_roster is the precedent):
--   ids       the CRM ids the people's own visit and plan rows carry in the window, ascending
--   visits    [id, agent_crm_id, agent_hr_id, agent_name, ampm, comment, contact_crm_id, crm_contact_grade,
--              crm_save_date, crm_visit_id, double_crm_id, double_hr_id, source, speciality, visit_date, visit_type,
--              visit_type_description, phoenix_customer_validated], in id order
--   checkins  [id, agent_crm_id, agent_hr_id, contact_crm_id, check_date], iReports360 only, by (check_date, id)
--   plans     [crm_plan_entry_id, agent_crm_id, agent_hr_id, contact_crm_id, contact_grade, contact_name,
--              crm_region_name, plan_date, plan_status, speciality, synced_at], by entry id
--
-- NO FIGURE CHANGES, AND NONE IS DECIDED HERE: these are the CRM doors' own views under the doors' own filters
-- (applyVisitFilter, applyCheckinFilter in src/lib/crm/reads.ts; scanPlanEntries in src/lib/crm/rep-doctor-lists.ts).
-- The caller hands over the departed agents to leave out, and still collapses repeats and counts. Change a filter
-- there, change it here.
--
-- "A person's visits" is agent CRM id OR agent hr id, split on raw_payload exactly as buildVisitAgentCrmOrHrIdOrFilter
-- splits it, so the Phoenix half is asked by hr id and rides phoenix_crm_visits_agent_day_idx.
--
-- MEASURED on production for the Anti Infective line, 1-25 December: visits 0.24 s, plans 0.44 s, ids 0.30 s.
--
-- SECURITY DEFINER (search_path 'public'), executable by the service role only, as the reads were. Until they are
-- applied the app falls back to the page walks (PGRST202).
--
-- ROLLBACK:
--   drop function if exists public.phx_crm_people_ids(date, date, text[], bigint[]);
--   drop function if exists public.phx_crm_people_visits(date, date, bigint[], text[], bigint[], integer[], boolean, boolean);
--   drop function if exists public.phx_crm_people_checkins(timestamptz, timestamptz, bigint[], text[], bigint[]);
--   drop function if exists public.phx_crm_people_plans(date, date, bigint[], text[]);

begin;

set local lock_timeout = '5s';

create or replace function public.phx_crm_people_ids(
  p_from date, p_to date, p_hr_ids text[], p_excluded_crm_ids bigint[]
)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce(jsonb_agg(x.agent_crm_id order by x.agent_crm_id), '[]'::jsonb)
  from (
    select v.agent_crm_id
    from public.crm_visits_unified v
    where v.visit_date between p_from and p_to
      and v.agent_hr_id = any (p_hr_ids)
      and not (v.exclusion_crm_id = any (p_excluded_crm_ids))
      and v.agent_crm_id is not null
    union
    select e.agent_crm_id
    from public.crm_plan_entries_unified e
    where e.plan_date between p_from and p_to
      and e.agent_hr_id = any (p_hr_ids)
      and e.agent_crm_id is not null
  ) x;
$$;

create or replace function public.phx_crm_people_visits(
  p_from date, p_to date, p_crm_ids bigint[], p_hr_ids text[], p_excluded_crm_ids bigint[],
  p_visit_types integer[], p_kpi_only boolean, p_keep_awaiting boolean
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_phoenix_hr_ids text[];
  v_rows jsonb;
begin
  -- The hr ids whose Phoenix rows carry one of these CRM ids: the visits door's own definition of their
  -- agent_crm_id (phoenixAgentHrIdsOfCrmIds).
  select array_agg(distinct spelling.hr_id)
  into v_phoenix_hr_ids
  from public.crm_person_by_hr_key_cache c
  cross join lateral (values (c.hr_key), (lower(c.hr_key)), (c.hr_id)) spelling(hr_id)
  where case when c.crm_id ~ '^[0-9]+$' then c.crm_id::bigint end = any (p_crm_ids)
    and spelling.hr_id is not null;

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
  into v_rows
  from public.crm_visits_unified v
  where v.visit_date between p_from and p_to
    and (
      v.agent_hr_id = any (p_hr_ids)
      or (v.raw_payload is not null and v.agent_crm_id = any (p_crm_ids))
      or (v.raw_payload is null and v.agent_hr_id = any (v_phoenix_hr_ids))
    )
    and not (v.exclusion_crm_id = any (p_excluded_crm_ids))
    and (p_visit_types is null or v.visit_type = any (p_visit_types))
    and (
      not p_kpi_only
      or (v.counts_in_kpi and (p_keep_awaiting or v.phoenix_customer_validated is not false))
    );

  return v_rows;
end;
$$;

create or replace function public.phx_crm_people_checkins(
  p_from timestamptz, p_to timestamptz, p_crm_ids bigint[], p_hr_ids text[], p_excluded_crm_ids bigint[]
)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_array(c.id, c.agent_crm_id, c.agent_hr_id, c.contact_crm_id, c.check_date)
      order by c.check_date, c.id
    ),
    '[]'::jsonb
  )
  from public.crm_checkins_unified c
  where c.source = 'ireports360'
    and c.check_date between p_from and p_to
    and (c.agent_crm_id = any (p_crm_ids) or c.agent_hr_id = any (p_hr_ids))
    and not (c.exclusion_crm_id = any (p_excluded_crm_ids));
$$;

create or replace function public.phx_crm_people_plans(
  p_from date, p_to date, p_crm_ids bigint[], p_hr_ids text[]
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
        e.crm_plan_entry_id, e.agent_crm_id, e.agent_hr_id, e.contact_crm_id, e.contact_grade, e.contact_name,
        e.crm_region_name, e.plan_date, e.plan_status, e.speciality, e.synced_at
      )
      order by e.crm_plan_entry_id, e.plan_date, e.agent_hr_id nulls last
    ),
    '[]'::jsonb
  )
  from public.crm_plan_entries_unified e
  where e.plan_date between p_from and p_to
    and (e.agent_crm_id = any (p_crm_ids) or e.agent_hr_id = any (p_hr_ids));
$$;

comment on function public.phx_crm_people_ids(date, date, text[], bigint[]) is
  'The CRM ids the named people''s own visit and plan rows carry in a window, ascending. Read by readPeopleCrmIds '
  '(src/lib/crm/people-rows.ts). See supabase/migrations/20261225133444_phx_crm_people_reads_in_one_statement.sql.';
comment on function public.phx_crm_people_visits(date, date, bigint[], text[], bigint[], integer[], boolean, boolean) is
  'The named people''s crm_visits_unified rows of a window, one tuple per visit in id order, under the visits door''s '
  'own filters. Read by queryVisits through src/lib/crm/people-rows.ts. '
  'See supabase/migrations/20261225133444_phx_crm_people_reads_in_one_statement.sql.';
comment on function public.phx_crm_people_checkins(timestamptz, timestamptz, bigint[], text[], bigint[]) is
  'The named people''s iReports360 check-ins of a window, one tuple each by (check_date, id). Read by queryCheckins '
  'through src/lib/crm/people-rows.ts. See supabase/migrations/20261225133444_phx_crm_people_reads_in_one_statement.sql.';
comment on function public.phx_crm_people_plans(date, date, bigint[], text[]) is
  'The named people''s crm_plan_entries_unified rows of a window, one tuple per planned call by entry id. Read by '
  'scanPlanEntries through src/lib/crm/people-rows.ts. '
  'See supabase/migrations/20261225133444_phx_crm_people_reads_in_one_statement.sql.';

revoke execute on function public.phx_crm_people_ids(date, date, text[], bigint[]) from public, anon, authenticated;
revoke execute on function public.phx_crm_people_visits(date, date, bigint[], text[], bigint[], integer[], boolean, boolean) from public, anon, authenticated;
revoke execute on function public.phx_crm_people_checkins(timestamptz, timestamptz, bigint[], text[], bigint[]) from public, anon, authenticated;
revoke execute on function public.phx_crm_people_plans(date, date, bigint[], text[]) from public, anon, authenticated;
grant execute on function public.phx_crm_people_ids(date, date, text[], bigint[]) to service_role;
grant execute on function public.phx_crm_people_visits(date, date, bigint[], text[], bigint[], integer[], boolean, boolean) to service_role;
grant execute on function public.phx_crm_people_checkins(timestamptz, timestamptz, bigint[], text[], bigint[]) to service_role;
grant execute on function public.phx_crm_people_plans(date, date, bigint[], text[]) to service_role;

notify pgrst, 'reload schema';

commit;
