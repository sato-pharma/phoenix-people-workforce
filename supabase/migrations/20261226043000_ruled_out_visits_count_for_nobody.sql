-- A visit the owner ruled out counts for nobody (owner, 26 December 2026).
--
-- He had the visits logged with a fake location left out of the KPIs (phoenix_crm_visits_left_out). Three reports still counted
-- one: the plan against what was done (which Phoenix Ranks' plan pillar and the manager assessment read too), the visits
-- by day, and a manager's double visits. Asked about the managers named on such visits, he chose "Count for nobody".
--
-- Each function is production's own live text of the same day (read back by digest) with that one condition added, and
-- nothing else. The list is empty when this is applied, so no figure moves. Arguments, answer, grants and settings
-- are unchanged. The visit itself stays on every screen that lists what was recorded.

create or replace function public.phoenix_crm_report_plan_vs_actual(p_seat_ids text[], p_from date, p_to date, p_include_test boolean DEFAULT false) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  with plan_days as (
    select distinct pl.id as plan_id, i.plan_date
    from public.phoenix_crm_plans pl
    join public.phoenix_crm_plan_items i on i.plan_id = pl.id
    where pl.seat_id = any (p_seat_ids)
      and pl.week_start between p_from - 6 and p_to
      and i.plan_date between p_from and p_to
      and (p_include_test or not pl.is_test)
  ),
  -- WAS THIS DAY ON A SENT PLAN? The plan's latest event by the end of that Cairo day — the same
  -- "before the next Cairo midnight" boundary as before, and the same test phoenix_crm_save_visit
  -- applies at the door (v_on_sent_plan) and plan-rules.ts applies on every screen (isPlanDaySent).
  --
  -- A draft is the rep's own to edit, so it is never authority; a week returned WHOLE is back with
  -- him too, so it is not authority either — which is what the old `in (..., 'returned')` got wrong.
  -- The one exception is a ONE-DAY return (owner, 2026-10-02, "Still planned"): that week still
  -- stands on every OTHER day exactly as it stood when the day was returned, until an acknowledged
  -- edit request opens the whole week to him, because a day he can change is never authority.
  --
  -- `cross join lateral … limit 1` rather than a scalar subquery because the branch needs THREE
  -- fields of that one latest event — its status, its details and its own time — and asking for them
  -- in three subqueries would let the three read different events on a tie.
  sent_days as (
    select d.plan_id, d.plan_date
    from plan_days d
    cross join lateral (
      select e.to_status, e.details, e.created_at
      from public.phoenix_crm_plan_events e
      where e.plan_id = d.plan_id
        and e.to_status is not null
        and e.created_at < ((d.plan_date + 1)::timestamp at time zone 'Africa/Cairo')
      order by e.created_at desc, e.id desc
      limit 1
    ) latest
    where latest.to_status in ('submitted', 'approved')
       or (
         latest.to_status = 'returned'
         and nullif(latest.details ->> 'returned_day', '') is not null
         and nullif(latest.details ->> 'returned_day', '')::date <> d.plan_date
         and not exists (
           select 1
           from public.phoenix_crm_plan_edit_requests r
           where r.plan_id = d.plan_id
             and r.hr_acknowledged_at > latest.created_at
             and r.hr_acknowledged_at < ((d.plan_date + 1)::timestamp at time zone 'Africa/Cairo')
         )
       )
  ),
  planned as (
    select pl.seat_id, pl.is_test, i.plan_date, i.customer_id, i.list_type
    from sent_days s
    join public.phoenix_crm_plans pl on pl.id = s.plan_id
    join public.phoenix_crm_plan_items i on i.plan_id = s.plan_id and i.plan_date = s.plan_date
    -- The DENOMINATOR: planning a customer who is not validated yet is never held against the rep.
    join public.phoenix_crm_customers c on c.id = i.customer_id and c.validated_at is not null
    -- 🔴 WHICH SEAT HELD HIM AT THE END OF THAT CAIRO DAY. The newest move at or before the day
    -- decides, so a customer who moved away and later moved back is counted on each seat exactly for
    -- the days he was there — a `max(moved_at)` would have excluded the days after his return. No move
    -- row at all means he never left, which is every customer until one is moved.
    left join lateral (
      select m.to_seat_id
      from public.phoenix_crm_customer_moves m
      where m.customer_id = i.customer_id
        and (m.moved_at at time zone 'Africa/Cairo')::date <= i.plan_date
      order by m.moved_at desc, m.id desc
      limit 1
    ) held_by on true
    -- 🔴 AND NEITHER IS A CUSTOMER WHO HAS LEFT THE LIST. phoenix_crm_save_visit raises
    -- `phoenix_crm:customer_dropped` for him, so a day planned after the drop is a visit the rep is
    -- REFUSED and was then counted as having missed. The day of the drop itself stays in — he was on
    -- the list for part of it — and the Cairo day is read from the instant, because
    -- `status_changed_at::date` would be the UTC one and would move every drop made in the first two
    -- or three hours of a Cairo day into the day before.
    where (
      c.status <> 'dropped'
      or i.plan_date <= ((c.status_changed_at at time zone 'Africa/Cairo')::date)
    )
      -- A day after he was handed to another rep is the same refusal in the other shape: this rep
      -- cannot visit him, so the day is out of HIS denominator and sits in the new rep's.
      and (held_by.to_seat_id is null or held_by.to_seat_id = pl.seat_id)
  ),
  -- The base table on purpose, not the countable view: this report's job is to SHOW the manager the
  -- off-plan work, and a visit that has vanished from it cannot be approved by anyone. What the
  -- decision changes is the two columns beside it.
  visited as (
    select v.seat_id, v.is_test, v.visit_date, v.customer_id, v.list_type, v.is_unplanned, u.status as unplanned_status,
      r.review_status as recording_status
    from public.phoenix_crm_visits v
    -- The NUMERATOR: the same filter, so both sides move together.
    join public.phoenix_crm_customers c on c.id = v.customer_id and c.validated_at is not null
    left join public.phoenix_crm_unplanned_visits u on u.visit_id = v.id
    -- A recorded visit waits for the Administrator (owner, 2026-10-16).
    left join public.phoenix_crm_visit_recordings r on r.visit_id = v.id
    where v.seat_id = any (p_seat_ids)
      and v.visit_date between p_from and p_to
      and (p_include_test or not v.is_test)
      -- A visit the owner ruled out keeps no plan (26 Dec 2026): the planned day reads as not visited.
      and not exists (select 1 from public.phoenix_crm_visits_left_out lo where lo.visit_id = v.id)
  ),
  joined as (
    select
      coalesce(pd.seat_id, vd.seat_id) as seat_id,
      coalesce(pd.plan_date, vd.visit_date) as day,
      coalesce(pd.list_type, vd.list_type) as list_type,
      pd.customer_id is not null as is_planned,
      vd.customer_id is not null as is_visited,
      coalesce(vd.is_unplanned, false) as is_unplanned,
      vd.unplanned_status,
      vd.recording_status
    from planned pd
    full join visited vd
      on vd.seat_id = pd.seat_id
     and vd.is_test = pd.is_test
     and vd.visit_date = pd.plan_date
     and vd.customer_id = pd.customer_id
  )
  select coalesce(jsonb_agg(to_jsonb(t) order by t.seat_id, t.day, t.list_type), '[]'::jsonb)
  from (
    select
      j.seat_id,
      j.day,
      j.list_type,
      (count(*) filter (where j.is_planned))::integer as planned,
      -- A visit the rep did not plan is not a plan he kept, however the plan was edited afterwards.
      (count(*) filter (where j.is_planned and j.is_visited and not j.is_unplanned and coalesce(j.recording_status, 'approved') = 'approved'))::integer as visited_planned,
      -- Beside it, never silently a miss: he was there, and it is waiting on somebody.
      (count(*) filter (where j.is_planned and j.is_visited and (
        (j.is_unplanned and j.unplanned_status in ('admin_pending', 'manager_pending', 'sfe_pending'))
        or (not j.is_unplanned and j.recording_status = 'pending')
      )))::integer as planned_waiting,
      (count(*) filter (where j.is_planned and not j.is_visited))::integer as missed,
      (count(*) filter (where j.is_visited and not j.is_planned))::integer as unplanned,
      (count(*) filter (where j.is_visited and not j.is_planned and (
        j.unplanned_status in ('admin_pending', 'manager_pending', 'sfe_pending')
        or (j.unplanned_status is null and j.recording_status = 'pending')
      )))::integer as unplanned_waiting,
      (count(*) filter (where j.is_visited and not j.is_planned and (j.unplanned_status = 'refused' or j.recording_status = 'refused')))::integer as unplanned_refused
    from joined j
    group by j.seat_id, j.day, j.list_type
  ) t;
$$;

create or replace function public.phoenix_crm_report_visits_by_day(p_seat_ids text[], p_from date, p_to date, p_include_test boolean DEFAULT false) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  with counted as (
    select
      v.seat_id,
      v.rep_hr_id,
      (case when v.rep_hr_id is null then v.manager_hr_id end) as manager_hr_id,
      v.visit_date,
      v.list_type,
      count(*)::integer as visits,
      (count(*) filter (where v.kind = 'double'))::integer as double_visits,
      (count(*) filter (where v.kind = 'chain'))::integer as chain_visits,
      (count(*) filter (where v.location_flag = 'far'))::integer as far_visits,
      (count(*) filter (where v.is_test))::integer as test_visits
    from public.phoenix_crm_countable_visits_with_history v
    join public.phoenix_crm_customers c on c.id = v.customer_id and c.validated_at is not null
    where v.seat_id = any (p_seat_ids)
      and v.visit_date between p_from and p_to
      and (p_include_test or not v.is_test)
      and not v.left_out_of_kpis
    group by v.seat_id, v.rep_hr_id, (case when v.rep_hr_id is null then v.manager_hr_id end), v.visit_date, v.list_type
  ),
  waiting as (
    select
      v.seat_id,
      v.rep_hr_id,
      (case when v.rep_hr_id is null then v.manager_hr_id end) as manager_hr_id,
      v.visit_date,
      v.list_type,
      count(*)::integer as unplanned_waiting
    from public.phoenix_crm_visits v
    join public.phoenix_crm_customers c on c.id = v.customer_id and c.validated_at is not null
    left join public.phoenix_crm_unplanned_visits u on u.visit_id = v.id
    left join public.phoenix_crm_visit_recordings r on r.visit_id = v.id
    where v.seat_id = any (p_seat_ids)
      and v.visit_date between p_from and p_to
      and (p_include_test or not v.is_test)
      and (
        u.status in ('admin_pending', 'manager_pending', 'sfe_pending')
        or (r.review_status = 'pending' and (u.status is null or u.status <> 'refused'))
      )
    group by v.seat_id, v.rep_hr_id, (case when v.rep_hr_id is null then v.manager_hr_id end), v.visit_date, v.list_type
  )
  select coalesce(jsonb_agg(to_jsonb(t) order by t.seat_id, t.visit_date, t.list_type, t.rep_hr_id, t.manager_hr_id), '[]'::jsonb)
  from (
    select
      coalesce(c.seat_id, w.seat_id) as seat_id,
      coalesce(c.rep_hr_id, w.rep_hr_id) as rep_hr_id,
      coalesce(c.manager_hr_id, w.manager_hr_id) as manager_hr_id,
      coalesce(c.visit_date, w.visit_date) as visit_date,
      coalesce(c.list_type, w.list_type) as list_type,
      coalesce(c.visits, 0) as visits,
      coalesce(c.double_visits, 0) as double_visits,
      coalesce(c.chain_visits, 0) as chain_visits,
      coalesce(c.far_visits, 0) as far_visits,
      coalesce(c.test_visits, 0) as test_visits,
      coalesce(w.unplanned_waiting, 0) as unplanned_waiting
    from counted c
    full join waiting w
      on w.seat_id = c.seat_id
     and w.visit_date = c.visit_date
     and w.list_type = c.list_type
     and w.rep_hr_id is not distinct from c.rep_hr_id
     and w.manager_hr_id is not distinct from c.manager_hr_id
  ) t;
$$;

create or replace function public.phoenix_crm_report_manager_visits(p_hr_ids text[], p_from date, p_to date, p_include_test boolean DEFAULT false) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  with people as (
    select distinct upper(trim(x.hr_id)) as hr_id
    from unnest(p_hr_ids) as x (hr_id)
    where nullif(trim(x.hr_id), '') is not null
  ),
  joined as (
    select pe.hr_id, 'manager'::text as role_on_visit, v.visit_date, v.seat_id, v.rep_hr_id, v.kind, v.list_type
    from people pe
    join public.phoenix_crm_countable_visits_with_history v on v.manager_hr_id = pe.hr_id
    join public.phoenix_crm_customers c on c.id = v.customer_id and c.validated_at is not null
    where v.visit_date between p_from and p_to
      and v.kind in ('double', 'chain')
      and (p_include_test or not v.is_test)
      and not v.left_out_of_kpis
    union all
    select pe.hr_id, 'senior'::text, v.visit_date, v.seat_id, v.rep_hr_id, v.kind, v.list_type
    from people pe
    join public.phoenix_crm_countable_visits_with_history v on v.senior_hr_id = pe.hr_id
    join public.phoenix_crm_customers c on c.id = v.customer_id and c.validated_at is not null
    where v.visit_date between p_from and p_to
      and (p_include_test or not v.is_test)
      and not v.left_out_of_kpis
    union all
    -- The product manager, in his own column. Both kinds he can be on: 'product_manager' (the rep
    -- ticked one person under "Double visit" and it was him) and 'chain' (he was the second person on
    -- a chain). No `kind` filter is needed — product_manager_hr_id is set on those two kinds alone,
    -- and the constraint phoenix_crm_visits_participants is what guarantees it.
    select pe.hr_id, 'product_manager'::text, v.visit_date, v.seat_id, v.rep_hr_id, v.kind, v.list_type
    from people pe
    join public.phoenix_crm_countable_visits_with_history v on v.product_manager_hr_id = pe.hr_id
    join public.phoenix_crm_customers c on c.id = v.customer_id and c.validated_at is not null
    where v.visit_date between p_from and p_to
      and (p_include_test or not v.is_test)
      and not v.left_out_of_kpis
    union all
    -- Everyone else who went (2026-11-19). phoenix_crm_visit_companions holds the fixed places too, so a
    -- person already in one of them is skipped — the arms above count him once, in his own place. Past
    -- the fixed places a product-side person is a product manager on the visit, and a manager-side person
    -- stands above the visit's manager, which is where a senior is counted. Someone past the fixed places
    -- is only ever on a chain or a product_manager visit (phoenix_crm_set_visit_companions refuses any
    -- other list), so no `kind` filter either; the double-visit figure (kind = 'double') cannot inflate.
    select pe.hr_id,
      (case when vc.side = 'product' then 'product_manager' else 'senior' end)::text,
      v.visit_date, v.seat_id, v.rep_hr_id, v.kind, v.list_type
    from people pe
    join public.phoenix_crm_visit_companions vc on vc.hr_id = pe.hr_id and vc.visit_id is not null
    join public.phoenix_crm_countable_visits_with_history v on v.id = vc.visit_id
    join public.phoenix_crm_customers c on c.id = v.customer_id and c.validated_at is not null
    where v.visit_date between p_from and p_to
      and (p_include_test or not v.is_test)
      and not v.left_out_of_kpis
      and vc.hr_id is distinct from upper(btrim(v.manager_hr_id))
      and vc.hr_id is distinct from upper(btrim(v.senior_hr_id))
      and vc.hr_id is distinct from upper(btrim(v.product_manager_hr_id))
  )
  select coalesce(jsonb_agg(to_jsonb(t) order by t.hr_id, t.visit_date, t.seat_id), '[]'::jsonb)
  from (
    select
      j.hr_id,
      j.role_on_visit,
      j.visit_date,
      j.seat_id,
      j.rep_hr_id,
      (count(*) filter (where j.kind = 'double'))::integer as double_visits,
      (count(*) filter (where j.kind = 'chain'))::integer as chain_visits,
      -- Never added into double_visits: that figure is kind = 'double' on every board and district
      -- managers are judged on it.
      (count(*) filter (where j.kind = 'product_manager'))::integer as product_manager_visits,
      (count(*) filter (where j.list_type = 'AM'))::integer as am_visits,
      (count(*) filter (where j.list_type = 'PM'))::integer as pm_visits
    from joined j
    group by j.hr_id, j.role_on_visit, j.visit_date, j.seat_id, j.rep_hr_id
  ) t;
$$;

revoke execute on function public.phoenix_crm_report_plan_vs_actual(text[], date, date, boolean) from public, anon, authenticated;
grant execute on function public.phoenix_crm_report_plan_vs_actual(text[], date, date, boolean) to service_role;
revoke execute on function public.phoenix_crm_report_visits_by_day(text[], date, date, boolean) from public, anon, authenticated;
grant execute on function public.phoenix_crm_report_visits_by_day(text[], date, date, boolean) to service_role;
revoke execute on function public.phoenix_crm_report_manager_visits(text[], date, date, boolean) from public, anon, authenticated;
grant execute on function public.phoenix_crm_report_manager_visits(text[], date, date, boolean) to service_role;
