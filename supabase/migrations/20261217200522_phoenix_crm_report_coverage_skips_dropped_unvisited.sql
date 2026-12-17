-- phoenix_crm_report_coverage_skips_dropped_unvisited
--
-- WHAT THIS CHANGES: the monthly coverage report (phoenix_crm_report_coverage) stops counting a
-- customer who LEFT the rep's list by the end of the month (dropped, moved out) and was never visited
-- that month. One that was visited still counts, and a customer who left AFTER the month keeps his
-- place in it. Same signature, same output shape, same grants; no data is written.
-- WHY: owner, 17 Dec 2026 — "the drs the rep asked to drop and was approved by managers still appear
-- for example uncovered in kpis". The KPIs board makes the same change in src/lib/crm/phoenix-kpi-rules.ts
-- (droppedBefore), and this report is the one it must match.
-- ROLLBACK: re-run the body from 20261031160000_phoenix_crm_countable_visits_skip_imported_history.sql
-- (the previous definition, identical except the `status` / `status_changed_at` columns of `listed`
-- and the last `where` of `scored`). Nothing to restore: the function only reads.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

begin;

create or replace function public.phoenix_crm_report_coverage(p_seat_ids text[], p_month_start date, p_include_test boolean default false)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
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
revoke execute on function public.phoenix_crm_report_coverage(text[], date, boolean) from public, anon, authenticated;
grant execute on function public.phoenix_crm_report_coverage(text[], date, boolean) to service_role;

commit;
