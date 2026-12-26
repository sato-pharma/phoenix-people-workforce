-- visits_left_out_of_the_kpis
--
-- WHAT THIS CHANGES:
--   1. A new table, public.phoenix_crm_visits_left_out: the visits a person ruled out of the KPIs, with the reason, who
--      ruled it and when, and whether Phoenix Ranks leaves the visit out too. Service role only. IT IS CREATED EMPTY.
--   2. phoenix_crm_countable_visits and phoenix_crm_countable_visits_with_history gain two columns at the end:
--      left_out_of_kpis and left_out_of_ranks. Not one row enters or leaves either view, so attendance, deductions, trip
--      evidence and pay read exactly what they read before.
--      Asked as a hashed `id in (...)`, never a join: the planner sizes this view at a hundredth of its rows, so a join
--      would probe the list once for every visit read (rule: crm-unified-doors.md). visit_id is a key, so no NULL.
--   3. crm_visits_unified: a Phoenix visit answers counts_in_kpi = false once it is on the list. It was always true.
--   4. phoenix_crm_report_coverage and phoenix_crm_report_brick_coverage skip a visit on the list.
--   No row is written, so no figure on any screen changes on the day this is applied.
--
-- WHY:
--   Owner, 26 December 2026, about the visits of seven reps whose phones sent a fake location before Phoenix refused
--   them: "Leave them out". A visit goes on the list only on his word, by name or by batch, and coming off it is one row.
--   Bodies are production's own, read the same day (supabase/schema/production.sql, checked by md5), with only the lines
--   above changed. Readers: src/lib/phoenix-crm/server/reports.ts, src/lib/rep-ranks/server/compute.ts and every read of
--   the unified view that asks kpiOnly. Rule: .claude/rules/crm-kpis.md.
--
-- ROLLBACK:
--   delete from public.phoenix_crm_visits_left_out;  -- alone puts every figure back
--   The two view columns cannot be dropped by CREATE OR REPLACE and are harmless empty. To remove them as well: put back
--   the four bodies in supabase/schema/production.sql as of 3ca8c20742, then drop the table.
--   Production has NO point-in-time recovery: 7 daily backups are the whole recovery story. This writes no rows.

begin;
set local lock_timeout = '5s';

create table if not exists public.phoenix_crm_visits_left_out (
  visit_id uuid primary key references public.phoenix_crm_visits (id) on delete cascade,
  out_of_ranks boolean not null default false,
  reason text not null,
  added_by_hr_id text not null,
  added_at timestamptz not null default now(),
  constraint phoenix_crm_visits_left_out_reason check (char_length(btrim(reason)) between 3 and 500),
  constraint phoenix_crm_visits_left_out_added_by check (added_by_hr_id = upper(btrim(added_by_hr_id)) and char_length(added_by_hr_id) between 1 and 40)
);
comment on table public.phoenix_crm_visits_left_out is
  'Visits the owner ruled out of the KPIs (26 December 2026: visits logged with a fake location before Phoenix refused them). A row takes the visit out of the call rate, coverage, frequency and every figure that asks counts_in_kpi; the visit itself stays, and attendance, deductions, trip evidence and pay do not read this. Written only on his word.';
comment on column public.phoenix_crm_visits_left_out.out_of_ranks is
  'True when Phoenix Ranks leaves the visit out too. Its location flags still cost Field Accuracy.';
alter table public.phoenix_crm_visits_left_out enable row level security;
revoke all on table public.phoenix_crm_visits_left_out from public, anon, authenticated;
grant select, insert, update, delete on table public.phoenix_crm_visits_left_out to service_role;

create or replace view public.phoenix_crm_countable_visits
with (security_invoker = true) as
  select
    v.id, v.seat_id, v.line_code, v.customer_id, v.list_type, v.visit_date, v.captured_at, v.kind,
    v.rep_hr_id, v.manager_hr_id, v.senior_hr_id, v.entered_by_hr_id, v.products, v.comment,
    v.photo_path, v.lat, v.lon, v.accuracy_meters, v.place_id, v.distance_meters, v.location_flag,
    v.device_skew_minutes, v.is_test, v.created_at, v.pharmacy_name, v.product_availability,
    v.voice_note_path, v.voice_note_seconds, v.voice_note_bytes, v.is_unplanned, v.next_step,
    v.next_step_on, v.objection, v.objection_note, v.samples_given, v.dwell_seconds,
    v.form_open_seconds, v.capture_source, v.time_anchor_id, v.offline_seconds, v.synced_at,
    v.photo_lat, v.photo_lon, v.photo_accuracy_meters, v.photo_captured_at, v.unplanned_kind,
    coalesce(c.validated_at is not null or c.list_type = 'Pharmacy', false) as customer_validated,
    v.product_manager_hr_id,
    v.imported_from_ireports360_at,
    v.ireports360_checkin_id,
    v.ireports360_kpi_counted,
    v.archived_at,
    -- Ruled out by the owner (phoenix_crm_visits_left_out): the row stays, and only a KPI reader leaves it out.
    v.id in (select lo.visit_id from public.phoenix_crm_visits_left_out lo) as left_out_of_kpis,
    v.id in (select lo.visit_id from public.phoenix_crm_visits_left_out lo where lo.out_of_ranks) as left_out_of_ranks
  from public.phoenix_crm_visits v
  left join public.phoenix_crm_customers c on c.id = v.customer_id
  where (
      not v.is_unplanned
      or v.id in (
        select uv.visit_id from public.phoenix_crm_unplanned_visits uv where uv.status = 'approved'
      )
      or v.unplanned_kind = 'out_of_list'
    )
    and not exists (
      select 1 from public.phoenix_crm_visit_recordings r
      where r.visit_id = v.id and r.review_status <> 'approved'
    )
    -- 🔴 A VISIT HELD FOR THE SFE COUNTS ONCE THE SFE APPROVES IT (owner, 10 Nov 2026). Beside the recording
    -- review, its twin; before the import filter, which stays the view's last words.
    and v.id not in (
      select h.visit_id from public.phoenix_crm_far_visit_holds h where h.status <> 'approved'
    )
    and (v.imported_from_ireports360_at is null or v.ireports360_kpi_counted)
    and v.archived_at is null;

revoke all on table public.phoenix_crm_countable_visits from public, anon, authenticated;
grant select on table public.phoenix_crm_countable_visits to service_role;

create or replace view public.phoenix_crm_countable_visits_with_history
with (security_invoker = true) as
  select
    v.id, v.seat_id, v.line_code, v.customer_id, v.list_type, v.visit_date, v.captured_at, v.kind,
    v.rep_hr_id, v.manager_hr_id, v.senior_hr_id, v.entered_by_hr_id, v.products, v.comment,
    v.photo_path, v.lat, v.lon, v.accuracy_meters, v.place_id, v.distance_meters, v.location_flag,
    v.device_skew_minutes, v.is_test, v.created_at, v.pharmacy_name, v.product_availability,
    v.voice_note_path, v.voice_note_seconds, v.voice_note_bytes, v.is_unplanned, v.next_step,
    v.next_step_on, v.objection, v.objection_note, v.samples_given, v.dwell_seconds,
    v.form_open_seconds, v.capture_source, v.time_anchor_id, v.offline_seconds, v.synced_at,
    v.photo_lat, v.photo_lon, v.photo_accuracy_meters, v.photo_captured_at, v.unplanned_kind,
    coalesce(c.validated_at is not null or c.list_type = 'Pharmacy', false) as customer_validated,
    v.product_manager_hr_id,
    v.imported_from_ireports360_at,
    v.ireports360_checkin_id,
    v.ireports360_kpi_counted,
    v.archived_at,
    -- Ruled out by the owner (phoenix_crm_visits_left_out): the row stays, and only a KPI reader leaves it out.
    v.id in (select lo.visit_id from public.phoenix_crm_visits_left_out lo) as left_out_of_kpis,
    v.id in (select lo.visit_id from public.phoenix_crm_visits_left_out lo where lo.out_of_ranks) as left_out_of_ranks
  from public.phoenix_crm_visits v
  left join public.phoenix_crm_customers c on c.id = v.customer_id
  where (
      not v.is_unplanned
      or v.id in (
        select uv.visit_id from public.phoenix_crm_unplanned_visits uv where uv.status = 'approved'
      )
      or v.unplanned_kind = 'out_of_list'
    )
    and not exists (
      select 1 from public.phoenix_crm_visit_recordings r
      where r.visit_id = v.id and r.review_status <> 'approved'
    )
    and v.id not in (
      select h.visit_id from public.phoenix_crm_far_visit_holds h where h.status <> 'approved'
    )
    and v.archived_at is null;

revoke all on table public.phoenix_crm_countable_visits_with_history from public, anon, authenticated;
grant select on table public.phoenix_crm_countable_visits_with_history to service_role;

-- The unified visits view: one word changes, on its own live definition, and the file stops if that text is not there
-- exactly once (the way 20261119151229 changed it; the last file that spells the view out is older than the view).
do $$
declare
  v_def text := pg_get_viewdef('public.crm_visits_unified'::regclass);
  v_old text := E'    true AS counts_in_kpi\n   FROM (((((phoenix_crm_countable_visits p';
  v_new text := E'    (NOT p.left_out_of_kpis) AS counts_in_kpi\n   FROM (((((phoenix_crm_countable_visits p';
begin
  if position(v_new in v_def) > 0 then
    return;
  end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'crm_visits_unified does not hold the expected counts_in_kpi text exactly once';
  end if;
  execute format('create or replace view public.%I with (security_invoker = true) as %s', 'crm_visits_unified', replace(v_def, v_old, v_new));
end
$$;

create or replace function public.phoenix_crm_report_coverage(p_seat_ids text[], p_month_start date, p_include_test boolean DEFAULT false) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  with bounds as (
    select
      date_trunc('month', p_month_start::timestamp)::date as month_start,
      (date_trunc('month', p_month_start::timestamp) + interval '1 month')::date as next_month
  ),
  targets as (
    select s.grade_targets from public.phoenix_crm_settings s where s.id = 1
  ),
  listed as (
    select
      c.id,
      c.seat_id,
      c.list_type,
      c.grade,
      -- Off the list by the month's end: a dropped (or moved-out) customer whose change landed before
      -- the next month began. One who left later was still on the list all month.
      (c.status <> 'active' and c.status_changed_at < (b.next_month::timestamp at time zone 'Africa/Cairo')) as left_list
    from public.phoenix_crm_customers c
    cross join bounds b
    where c.seat_id = any (p_seat_ids)
      and (p_include_test or not c.is_test)
      and c.validated_at is not null
      and (c.status = 'active' or c.status_changed_at >= (b.month_start::timestamp at time zone 'Africa/Cairo'))
  ),
  month_visits as (
    select v.customer_id, count(*)::integer as visits
    from public.phoenix_crm_countable_visits_with_history v
    cross join bounds b
    join public.phoenix_crm_customers c on c.id = v.customer_id and c.validated_at is not null
    where v.seat_id = any (p_seat_ids)
      and v.visit_date >= b.month_start
      and v.visit_date < b.next_month
      and (p_include_test or not v.is_test)
      and not v.left_out_of_kpis
    group by v.customer_id
  ),
  scored as (
    select
      l.seat_id,
      l.list_type,
      coalesce(mv.visits, 0) as visits,
      case when l.grade is null then null else nullif(t.grade_targets -> l.list_type ->> l.grade, '')::integer end as target
    from listed l
    left join targets t on true
    left join month_visits mv on mv.customer_id = l.id
    -- A customer who left the list and was never visited that month is not one the rep failed to
    -- cover (owner, 17 Dec 2026); one he did visit still counts (owner, 25 Nov 2026).
    where not l.left_list or coalesce(mv.visits, 0) > 0
  )
  select coalesce(jsonb_agg(to_jsonb(r) order by r.seat_id, r.list_type), '[]'::jsonb)
  from (
    select
      s.seat_id,
      s.list_type,
      count(*)::integer as customers,
      (count(*) filter (where s.visits > 0))::integer as covered,
      (count(*) filter (where s.target is not null))::integer as with_target,
      (count(*) filter (where s.target is not null and s.visits = s.target))::integer as on_target,
      (count(*) filter (where s.target is not null and s.visits < s.target))::integer as under,
      (count(*) filter (where s.target is not null and s.visits > s.target))::integer as over,
      coalesce(sum(s.visits), 0)::integer as visits
    from scored s
    group by s.seat_id, s.list_type
  ) r;
$$;

create or replace function public.phoenix_crm_report_brick_coverage(p_seat_ids text[], p_from date, p_to date, p_include_test boolean DEFAULT false) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  with listed as (
    select c.id, c.seat_id, c.list_type, place.brick_id, place.brick_name, place.area_code, place.area_name
    from public.phoenix_crm_customers c
    left join lateral (
      select p.brick_id, p.brick_name, p.area_code, p.area_name
      from public.phoenix_crm_places p
      where p.customer_id = c.id
        and p.status = 'active'
        and (p_include_test or not p.is_test)
      order by p.captured_at asc, p.id asc
      limit 1
    ) place on true
    where c.seat_id = any (p_seat_ids)
      and (p_include_test or not c.is_test)
      and c.validated_at is not null
      and c.status = 'active'
  ),
  window_visits as (
    select v.customer_id, count(*)::integer as visits
    from public.phoenix_crm_countable_visits_with_history v
    where v.seat_id = any (p_seat_ids)
      and v.visit_date >= p_from
      and v.visit_date <= p_to
      and (p_include_test or not v.is_test)
      and not v.left_out_of_kpis
    group by v.customer_id
  ),
  scored as (
    select l.seat_id, l.brick_id, l.brick_name, l.area_code, l.area_name, l.list_type,
           coalesce(wv.visits, 0) as visits
    from listed l
    left join window_visits wv on wv.customer_id = l.id
  )
  select coalesce(jsonb_agg(to_jsonb(r) order by r.seat_id, r.area_code nulls last, r.brick_name nulls last), '[]'::jsonb)
  from (
    select
      s.seat_id,
      s.brick_id,
      s.brick_name,
      s.area_code,
      s.area_name,
      count(*)::integer as customers,
      (count(*) filter (where s.list_type = 'AM'))::integer as am,
      (count(*) filter (where s.list_type = 'PM'))::integer as pm,
      (count(*) filter (where s.visits > 0))::integer as visited,
      (count(*) filter (where s.list_type = 'AM' and s.visits > 0))::integer as am_visited,
      (count(*) filter (where s.list_type = 'PM' and s.visits > 0))::integer as pm_visited,
      coalesce(sum(s.visits), 0)::integer as visits
    from scored s
    group by s.seat_id, s.brick_id, s.brick_name, s.area_code, s.area_name
  ) r;
$$;

revoke execute on function public.phoenix_crm_report_coverage(text[], date, boolean) from public, anon, authenticated;
grant execute on function public.phoenix_crm_report_coverage(text[], date, boolean) to service_role;
revoke execute on function public.phoenix_crm_report_brick_coverage(text[], date, date, boolean) from public, anon, authenticated;
grant execute on function public.phoenix_crm_report_brick_coverage(text[], date, date, boolean) to service_role;

notify pgrst, 'reload schema';

commit;
