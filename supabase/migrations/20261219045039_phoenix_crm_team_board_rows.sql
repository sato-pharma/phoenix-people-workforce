-- phoenix_crm_team_board_rows
--
-- WHAT THIS CHANGES: adds phoenix_crm_team_board_rows(...). One call answers the rows the Team tab's
-- first wave read in 19 separate requests for the Super Admin (each read once per 40 or 100 territories):
--   requests     — the waiting list requests (status pending)                       list.ts REQUEST_COLUMNS
--   unplanned    — the waiting off-plan visits, with their customer and visit         unplanned.ts UNPLANNED_COLUMNS
--   plan_edits   — the waiting asks to edit a week whose week is still live           plan-edits.ts REQUEST_COLUMNS
--   day_starts   — when each rep said he started the visit day
--   plans        — the week's plans that can hold a sent day                         PLAN_DAY_COLUMNS
--   visits       — the visit day's visits, with the two halves of "does it count"     team.ts TEAM_TODAY_VISIT_COLUMNS
--   far_holds    — the visit day's far-visit holds that are not approved (every territory, as before)
--   reversible   — only when p_reversible_seat_ids is given: the Administrator's decisions of the last
--                  fortnight he can still take back, in the columns their counts read
-- Every section has the same filters, columns and nested shapes the PostgREST reads had, so the app
-- works each one out exactly as before. It is read-only and callable by service_role only.
-- WHY: owner, 19 Dec 2026: "Fold the reads". Measured on production over the previous 24 hours: every big
-- plan-review call ran inside a 3-second burst of about 68 database requests, the database did about
-- 0.17 s of its work and the rest of its ~1 s was waiting for one of about 12 connections.
-- ROLLBACK: drop function if exists public.phoenix_crm_team_board_rows(text[], boolean, date, date, text[], text[], text[], date, text[], timestamptz);
--   The app falls back to the separate reads on PGRST202, so the drop is safe at any time.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

begin;
set local lock_timeout = '5s';

create or replace function public.phoenix_crm_team_board_rows(
  p_seat_ids text[],
  p_is_test boolean,
  p_visit_day date,
  p_week_start date,
  p_plan_statuses text[],
  p_unplanned_statuses text[],
  p_plan_edit_statuses text[],
  p_last_live_week date,
  p_reversible_seat_ids text[],
  p_reversible_since timestamptz
)
returns json
language sql
stable
security definer
set search_path to 'public'
as $$
  select json_build_object(
    'requests', (
      select coalesce(json_agg(to_json(r)), '[]'::json)
      from (
        select lr.id, lr.seat_id, lr.kind, lr.status, lr.stage, lr.customer_id, lr.reference_contact_crm_id, lr.customer_name,
               lr.list_type, lr.current_grade, lr.proposed_grade, lr.approved_grade, lr.potential_grade, lr.drop_reason, lr.note,
               lr.requested_by_hr_id, lr.requested_at, lr.manager_decided_by_hr_id, lr.manager_decided_at, lr.manager_note,
               lr.decided_by_hr_id, lr.decided_at, lr.decision_note, lr.is_test, lr.return_note, lr.returned_by_hr_id, lr.returned_at,
               lr.returned_from_stage, lr.rep_reply, lr.replied_at
        from public.phoenix_crm_list_requests lr
        where lr.seat_id = any(p_seat_ids) and lr.is_test = p_is_test and lr.status = 'pending'
      ) r
    ),
    'unplanned', (
      select coalesce(json_agg(to_json(u)), '[]'::json)
      from (
        select uv.visit_id, uv.seat_id, uv.rep_hr_id, uv.entered_by_hr_id, uv.customer_id, uv.visit_date, uv.clarification,
               uv.status, uv.version, uv.created_at, uv.manager_decided_by_hr_id, uv.manager_decided_at, uv.manager_note,
               uv.sfe_decided_by_hr_id, uv.sfe_decided_at, uv.sfe_note,
               (select to_json(c) from (
                  select cu.name, cu.list_type, cu.speciality, cu.customer_type
                  from public.phoenix_crm_customers cu where cu.id = uv.customer_id
                ) c) as customer,
               (select to_json(v) from (
                  select vi.photo_path, vi.location_flag, vi.distance_meters, vi.products, vi.comment, vi.captured_at,
                         vi.manager_hr_id, vi.senior_hr_id, vi.product_manager_hr_id,
                         (select coalesce(json_agg(to_json(k)), '[]'::json) from (
                            select co.hr_id, co.position from public.phoenix_crm_visit_companions co where co.visit_id = vi.id
                          ) k) as companions
                  from public.phoenix_crm_visits vi where vi.id = uv.visit_id
                ) v) as visit
        from public.phoenix_crm_unplanned_visits uv
        where uv.seat_id = any(p_seat_ids) and uv.is_test = p_is_test and uv.status = any(p_unplanned_statuses)
      ) u
    ),
    'plan_edits', (
      select coalesce(json_agg(to_json(e)), '[]'::json)
      from (
        select pe.id, pe.plan_id, pe.seat_id, pe.week_start, pe.rep_hr_id, pe.status, pe.version, pe.created_at, pe.decided_at,
               pe.manager_decided_by_hr_id, pe.manager_decided_at, pe.manager_note, pe.sfe_decided_by_hr_id, pe.sfe_decided_at,
               pe.sfe_note, pe.hr_acknowledged_by_hr_id, pe.hr_acknowledged_at, pe.admin_decided_by_hr_id, pe.admin_decided_at,
               pe.admin_note, pe.is_test,
               (select to_json(p) from (
                  select pl.status, pl.version from public.phoenix_crm_plans pl where pl.id = pe.plan_id
                ) p) as plan
        from public.phoenix_crm_plan_edit_requests pe
        where pe.seat_id = any(p_seat_ids) and pe.is_test = p_is_test and pe.status = any(p_plan_edit_statuses)
          and pe.week_start >= p_last_live_week
      ) e
    ),
    'day_starts', (
      select coalesce(json_agg(to_json(d)), '[]'::json)
      from (
        select ds.seat_id, ds.started_at from public.phoenix_crm_day_starts ds
        where ds.seat_id = any(p_seat_ids) and ds.is_test = p_is_test and ds.started_on = p_visit_day
      ) d
    ),
    'plans', (
      select coalesce(json_agg(to_json(pp)), '[]'::json)
      from (
        select pl.id, pl.seat_id, pl.status, pl.returned_day, pl.decided_at from public.phoenix_crm_plans pl
        where pl.seat_id = any(p_seat_ids) and pl.is_test = p_is_test and pl.week_start = p_week_start
          and pl.status = any(p_plan_statuses)
      ) pp
    ),
    'visits', (
      select coalesce(json_agg(to_json(dv)), '[]'::json)
      from (
        select vi.id, vi.seat_id, vi.customer_id, vi.list_type, vi.captured_at, vi.is_unplanned, vi.unplanned_kind,
               vi.imported_from_ireports360_at, vi.ireports360_kpi_counted,
               (select to_json(c) from (select cu.validated_at from public.phoenix_crm_customers cu where cu.id = vi.customer_id) c) as customer,
               (select to_json(x) from (select uv.status from public.phoenix_crm_unplanned_visits uv where uv.visit_id = vi.id) x) as unplanned
        from public.phoenix_crm_visits vi
        where vi.seat_id = any(p_seat_ids) and vi.is_test = p_is_test and vi.visit_date = p_visit_day and vi.archived_at is null
      ) dv
    ),
    'far_holds', (
      select coalesce(json_agg(to_json(fh)), '[]'::json)
      from (
        select h.visit_id, h.status from public.phoenix_crm_far_visit_holds h
        where h.status <> 'approved' and h.visit_date >= p_visit_day and h.visit_date <= p_visit_day
      ) fh
    ),
    'reversible', case when p_reversible_seat_ids is null then null else json_build_object(
      'requests', (
        select coalesce(json_agg(to_json(r)), '[]'::json)
        from (
          select lr.id, lr.seat_id from public.phoenix_crm_list_requests lr
          where lr.seat_id = any(p_reversible_seat_ids) and lr.is_test = false and lr.status = 'approved'
            and lr.customer_id is not null and lr.decided_at >= p_reversible_since
        ) r
      ),
      'visits', (
        select coalesce(json_agg(to_json(v)), '[]'::json)
        from (
          select uv.visit_id, uv.seat_id, uv.rep_hr_id from public.phoenix_crm_unplanned_visits uv
          where uv.seat_id = any(p_reversible_seat_ids) and uv.is_test = false and uv.status = 'approved'
            and uv.decided_at >= p_reversible_since
        ) v
      ),
      'edits', (
        select coalesce(json_agg(to_json(e)), '[]'::json)
        from (
          select pe.id, pe.seat_id, pe.rep_hr_id, pe.reopened_plan_version,
                 (select to_json(p) from (select pl.status, pl.version from public.phoenix_crm_plans pl where pl.id = pe.plan_id) p) as plan
          from public.phoenix_crm_plan_edit_requests pe
          where pe.seat_id = any(p_reversible_seat_ids) and pe.is_test = false and pe.status = 'reopened'
            and pe.week_start >= p_last_live_week and pe.decided_at >= p_reversible_since
        ) e
      )
    ) end
  );
$$;

revoke execute on function public.phoenix_crm_team_board_rows(text[], boolean, date, date, text[], text[], text[], date, text[], timestamptz) from public, anon, authenticated;
grant execute on function public.phoenix_crm_team_board_rows(text[], boolean, date, date, text[], text[], text[], date, text[], timestamptz) to service_role;

notify pgrst, 'reload schema';

commit;
