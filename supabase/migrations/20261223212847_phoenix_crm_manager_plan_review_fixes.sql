-- phoenix_crm_manager_plan_review_fixes
--
-- WHAT THIS CHANGES (two function bodies replaced, one index added; no table, column or row is touched):
--   1. phoenix_crm_manager_plan_transition — a week whose Thursday has passed refuses EVERY step, approve
--      included. One line changed: "if v_action <> 'approve' and v_plan.week_start + 5 < v_today" loses its
--      approve exemption. Every other line is the live body's, unchanged.
--   2. phoenix_crm_manager_plan_conflicts — a partial unique index, one OPEN Conflict Request per sender and
--      half-day, keyed by the half-day's own plan, date and half (never slot_id, which the week's save rewrites).
--   3. phoenix_crm_raise_manager_single_visit_day — the week's count of asked days ("two more a week at most")
--      no longer counts an ask nobody decided before its day passed. One line changed in the count; the
--      same-date check above it and every other line are the live body's, unchanged.
--
-- WHY (code review of the managers' plans, 23 Dec 2026):
--   1. The owner ruled on 2026-11-08 that a sent week nobody finished deciding before its Thursday passed has
--      ENDED, undecided: it waits on nobody and the database refuses every step on it. The Hub and the queue
--      hide it, but the function still let "approve" through, so a page left open or a direct call approved an
--      ended week, sent its notices and stamped HR's acknowledgement. Production held 9 such weeks (submitted
--      or first_approved, real world) when this was written; none is changed here, they simply stay ended.
--   2. raiseManagerPlanConflict reads for an open request and then inserts, so two posts at once both passed
--      the read and both inserted. The index refuses the second; the application answers it as already asked.
--      The table held 0 rows on production and 0 duplicate open requests on staging when this was written.
--   3. A pending ask whose date passed is closed by the daily expiry only on the next pass; until then it held
--      one of the week's two extra dates and a real ask was refused as single_visit_days_full. Every reader
--      already treats such an ask as closed (isSingleVisitDayAskLive). Production held 0 lapsed asks.
--
--   Live bodies, read from production (ozucdzovmcqvepbozvqf) and staging (cifwmndunmlxjhyjugxa) on
--   23 Dec 2026 before this was written — md5(pg_proc.prosrc), identical on both and md5-equal to the files
--   named: phoenix_crm_manager_plan_transition 6c5b73437cf504fac699e00954a45c8a
--   (20261018234000_phoenix_crm_manager_plan_ask_closes_with_its_week.sql, its last definer) and
--   phoenix_crm_raise_manager_single_visit_day e50de77e0a4e0b22103d92a1272c00bd
--   (20261020213000_phoenix_crm_manager_single_visit_day_reason_optional.sql, its last definer).
--
-- ROLLBACK:
--   re-apply phoenix_crm_manager_plan_transition from 20261018234000 and
--   phoenix_crm_raise_manager_single_visit_day from 20261020213000 (their digests are above), and
--   drop index if exists public.phoenix_crm_manager_plan_conflicts_one_open_uniq;
--   DATA COST: none — no row is written, changed or removed by this migration or by its rollback.
--
-- Verification after apply:
--   select proname, prosecdef, md5(prosrc) from pg_proc
--    where proname in ('phoenix_crm_manager_plan_transition', 'phoenix_crm_raise_manager_single_visit_day');
--     -- 2 rows, both t: 25c2a8e794b7bc7604e881a0eaa9ca03 and 7e763b0153880e333ac476317bee407d
--   select indexdef from pg_indexes where indexname = 'phoenix_crm_manager_plan_conflicts_one_open_uniq';  -- 1 row
--   select has_function_privilege('anon', 'public.phoenix_crm_manager_plan_transition(jsonb)', 'execute');          -- f
--   select has_function_privilege('authenticated', 'public.phoenix_crm_raise_manager_single_visit_day(jsonb)', 'execute'); -- f
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- This migration replaces two function bodies and adds one index on an empty table; it changes no row.

begin;
set local lock_timeout = '5s';

-- ── 1. Send, approve, return — an ended week refuses every step, approve included ───────────────

create or replace function public.phoenix_crm_manager_plan_transition(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_plan_id uuid := nullif(p ->> 'plan_id', '')::uuid;
  v_action text := coalesce(p ->> 'action', '');
  v_actor text := upper(nullif(trim(coalesce(p ->> 'actor_hr_id', '')), ''));
  v_role text := nullif(trim(coalesce(p ->> 'actor_role', '')), '');
  v_stage text := nullif(trim(coalesce(p ->> 'stage', '')), '');
  v_first text := upper(nullif(trim(coalesce(p ->> 'first_approver_hr_id', '')), ''));
  v_second text := upper(nullif(trim(coalesce(p ->> 'second_approver_hr_id', '')), ''));
  v_is_test boolean := coalesce((p ->> 'is_test')::boolean, false);
  v_expected integer := nullif(p ->> 'expected_version', '')::integer;
  v_note text := nullif(regexp_replace(trim(coalesce(p ->> 'note', '')), '\s+', ' ', 'g'), '');
  v_day date := nullif(p ->> 'day', '')::date;
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_hr_ack constant text := 'SYSTEM-AUTO-HR-ACK';
  v_manager text;
  v_week date;
  v_plan public.phoenix_crm_manager_plans%rowtype;
  v_from text;
  v_event text;
  v_details jsonb := '{}'::jsonb;
begin
  if v_plan_id is null or v_actor is null or v_action not in ('submit', 'approve', 'return') then
    raise exception 'phoenix_crm:bad_input';
  end if;
  if v_note is not null and char_length(v_note) > 500 then
    raise exception 'phoenix_crm:bad_input';
  end if;
  if v_day is not null and v_action <> 'return' then
    raise exception 'phoenix_crm:bad_input';
  end if;
  if v_action = 'submit' and (v_role is null or v_role not in ('manager', 'administrator')) then
    raise exception 'phoenix_crm:bad_input';
  end if;
  if v_action <> 'submit' and (v_stage is null or v_stage not in ('first', 'second')
     or v_role is null or v_role not in ('first', 'second', 'administrator')) then
    raise exception 'phoenix_crm:bad_input';
  end if;
  -- An approver decides only his own stage; the Administrator may decide either.
  if v_action <> 'submit' and v_role <> 'administrator' and v_role <> v_stage then
    raise exception 'phoenix_crm:bad_input';
  end if;

  select pl.manager_hr_id, pl.week_start into v_manager, v_week
  from public.phoenix_crm_manager_plans pl where pl.id = v_plan_id;
  if not found then
    raise exception 'phoenix_crm:manager_plan_not_found';
  end if;

  perform pg_advisory_xact_lock(
    hashtext('phoenix_crm:manager_plan:' || v_manager || ':' || v_week::text || ':' || v_is_test::text)
  );

  select pl.* into v_plan from public.phoenix_crm_manager_plans pl where pl.id = v_plan_id for update;
  if v_plan.is_test <> v_is_test then
    raise exception 'phoenix_crm:manager_plan_not_found';
  end if;
  if v_expected is distinct from v_plan.version then
    raise exception 'phoenix_crm:version_conflict';
  end if;
  v_from := v_plan.status;
  if v_plan.week_start + 5 < v_today then
    raise exception 'phoenix_crm:week_passed';
  end if;

  if v_action = 'submit' then
    if v_from not in ('draft', 'returned') then
      raise exception 'phoenix_crm:bad_transition';
    end if;
    if not exists (select 1 from public.phoenix_crm_manager_plan_slots s where s.plan_id = v_plan.id) then
      raise exception 'phoenix_crm:empty_plan';
    end if;
    -- Office is never a district manager's (a post that changed under an open week leaves one behind).
    if v_plan.planner_kind = 'dm' and exists (
      select 1 from public.phoenix_crm_manager_plan_slots s where s.plan_id = v_plan.id and s.activity_type = 'office'
    ) then
      raise exception 'phoenix_crm:manager_plan_bad_kind';
    end if;
    if v_first is null then
      raise exception 'phoenix_crm:manager_plan_no_approver';
    end if;
    if v_first = v_plan.manager_hr_id or v_second = v_plan.manager_hr_id or v_second = v_first then
      raise exception 'phoenix_crm:bad_input';
    end if;
    -- Judged against its own deadline, 23:55 Cairo on its due date, from the server's clock, and
    -- accepted whenever it arrives. A week sent again after his approver reopened it keeps the verdict
    -- its first send earned: the change was agreed above him and must not read as lateness.
    update public.phoenix_crm_manager_plans pl
    set status = 'submitted',
        submitted_at = now(),
        submitted_by_hr_id = v_actor,
        due_on = public.phoenix_crm_week_due_on(pl.week_start),
        submitted_late = case
          when pl.submitted_late is not null and exists (
            select 1 from public.phoenix_crm_manager_plan_edit_requests r where r.plan_id = pl.id and r.status = 'reopened'
          ) then pl.submitted_late
          else now() > public.phoenix_crm_week_deadline_at(pl.week_start)
        end,
        first_approver_hr_id = v_first,
        second_approver_hr_id = v_second,
        first_decided_at = null,
        first_decided_by_hr_id = null,
        first_decided_role = null,
        first_decision_note = null,
        decided_at = null,
        decided_by_hr_id = null,
        decided_by_role = null,
        decision_note = null,
        returned_day = null,
        returned_stage = null,
        hr_acknowledged_at = null,
        hr_acknowledged_by_hr_id = null,
        version = pl.version + 1,
        updated_at = now()
    where pl.id = v_plan.id
    returning pl.* into v_plan;
    v_event := 'submitted';
    -- WHAT WAS SENT, kept on the send's own event: every half-day with its customers' names as they stood.
    v_details := jsonb_build_object(
      'slots', coalesce((
        select jsonb_agg(
                 jsonb_build_object(
                   'plan_date', s.plan_date, 'half', s.half, 'kind', s.kind,
                   'rep_seat_id', s.rep_seat_id, 'rep_hr_id', s.rep_hr_id,
                   'activity_type', s.activity_type, 'area_code', s.area_code, 'area_name', s.area_name,
                   'scope_dm_seat_id', s.scope_dm_seat_id, 'scope_line_code', s.scope_line_code,
                   'customers', coalesce((
                     select jsonb_agg(jsonb_build_object(
                              'customer_id', pc.customer_id,
                              'manager_customer_id', pc.manager_customer_id,
                              'name', coalesce(c.name, m.name))
                            order by coalesce(c.name, m.name), pc.id)
                     from public.phoenix_crm_manager_plan_customers pc
                     left join public.phoenix_crm_customers c on c.id = pc.customer_id
                     left join public.phoenix_crm_manager_customers m on m.id = pc.manager_customer_id
                     where pc.slot_id = s.id
                   ), '[]'::jsonb))
                 order by s.plan_date, s.half)
        from public.phoenix_crm_manager_plan_slots s
        where s.plan_id = v_plan.id
      ), '[]'::jsonb)
    );

  elsif v_action = 'approve' then
    if v_stage = 'first' then
      if v_from <> 'submitted' then
        raise exception 'phoenix_crm:bad_transition';
      end if;
      update public.phoenix_crm_manager_plans pl
      set status = case when pl.second_approver_hr_id is null then 'approved' else 'first_approved' end,
          first_decided_at = now(),
          first_decided_by_hr_id = v_actor,
          first_decided_role = v_role,
          first_decision_note = v_note,
          decided_at = case when pl.second_approver_hr_id is null then now() end,
          decided_by_hr_id = case when pl.second_approver_hr_id is null then v_actor end,
          decided_by_role = case when pl.second_approver_hr_id is null then v_role end,
          decision_note = case when pl.second_approver_hr_id is null then v_note end,
          version = pl.version + 1,
          updated_at = now()
      where pl.id = v_plan.id
      returning pl.* into v_plan;
    else
      if v_from <> 'first_approved' or v_plan.second_approver_hr_id is null then
        raise exception 'phoenix_crm:bad_transition';
      end if;
      update public.phoenix_crm_manager_plans pl
      set status = 'approved',
          decided_at = now(),
          decided_by_hr_id = v_actor,
          decided_by_role = v_role,
          decision_note = v_note,
          version = pl.version + 1,
          updated_at = now()
      where pl.id = v_plan.id
      returning pl.* into v_plan;
    end if;
    v_event := case when v_plan.status = 'first_approved' then 'first_approved' else 'approved' end;

  else
    -- The first approver returns a week waiting on him (or one he closed alone); the second returns one
    -- waiting on him or one he approved.
    if v_stage = 'first' and not (v_from = 'submitted' or (v_from = 'approved' and v_plan.second_approver_hr_id is null)) then
      raise exception 'phoenix_crm:bad_transition';
    end if;
    if v_stage = 'second' and not (v_from in ('first_approved', 'approved') and v_plan.second_approver_hr_id is not null) then
      raise exception 'phoenix_crm:bad_transition';
    end if;
    if v_note is null then
      raise exception 'phoenix_crm:note_required';
    end if;
    -- ONE DAY: a working day of this week that has not passed — he must still be able to change it.
    if v_day is not null and (v_day < v_plan.week_start or v_day > v_plan.week_start + 5 or v_day < v_today) then
      raise exception 'phoenix_crm:day_not_returnable';
    end if;
    update public.phoenix_crm_manager_plans pl
    set status = 'returned',
        returned_day = v_day,
        returned_stage = v_stage,
        decided_at = now(),
        decided_by_hr_id = v_actor,
        decided_by_role = v_role,
        decision_note = v_note,
        hr_acknowledged_at = null,
        hr_acknowledged_by_hr_id = null,
        version = pl.version + 1,
        updated_at = now()
    where pl.id = v_plan.id
    returning pl.* into v_plan;
    v_event := 'returned';
    v_details := jsonb_build_object('stage', v_stage)
      || case when v_day is not null then jsonb_build_object('returned_day', v_day) else '{}'::jsonb end;
  end if;

  insert into public.phoenix_crm_manager_plan_events (plan_id, event_type, actor_hr_id, actor_role, from_status, to_status, version, note, details)
  values (v_plan.id, v_event, v_actor, v_role, v_from, v_plan.status, v_plan.version, v_note, v_details);

  -- 🔴 AN ASK TO EDIT NEVER OUTLIVES THE SENT WEEK IT WAS RAISED ON. A week returned to its manager, or sent
  -- again, is no longer a week an approver can reopen — so any ask still open on it is closed in this same
  -- transaction, exactly as the daily expiry closes one (status 'expired', decided by 'system', one
  -- 'edit_expired' event). Left open, it would sit in the Hub, fail its Reopen with bad_transition, then
  -- come alive when the manager sent the week again and reopen the FRESHLY SENT week with one click (and
  -- refuse his next ask as already open). No notice goes with it: the manager is told the week came back, and
  -- the approver's "ask waiting" notice clears itself once the ask is no longer in his queue.
  if v_action in ('submit', 'return') then
    with closed as (
      update public.phoenix_crm_manager_plan_edit_requests r
      set status = 'expired',
          decided_at = now(),
          decided_by_hr_id = null,
          decided_role = 'system',
          version = r.version + 1,
          updated_at = now()
      where r.plan_id = v_plan.id
        and r.status in ('pending', 'first_approved')
      returning r.id
    )
    insert into public.phoenix_crm_manager_plan_events (plan_id, event_type, actor_hr_id, actor_role, from_status, to_status, version, details)
    select v_plan.id, 'edit_expired', 'SYSTEM', 'system', v_plan.status, v_plan.status, v_plan.version,
           jsonb_build_object('request_id', c.id, 'reason', case when v_action = 'return' then 'week_returned' else 'week_sent_again' end)
    from closed c;
  end if;

  -- "As today, HR auto acknowledge" (owner, 2026-10-17): the approval that closes a regional, national or
  -- product manager's week is acknowledged by HR at once, signed by the system, exactly as the legacy
  -- weekly plan's. Never on a district manager's week — his ruling for them is no HR step at all.
  if v_action = 'approve' and v_plan.status = 'approved' and v_plan.planner_kind <> 'dm' then
    update public.phoenix_crm_manager_plans pl
    set hr_acknowledged_at = now(),
        hr_acknowledged_by_hr_id = v_hr_ack,
        updated_at = now()
    where pl.id = v_plan.id
    returning pl.* into v_plan;
    insert into public.phoenix_crm_manager_plan_events (plan_id, event_type, actor_hr_id, actor_role, from_status, to_status, version)
    values (v_plan.id, 'hr_acknowledged', v_hr_ack, 'system', v_plan.status, v_plan.status, v_plan.version);
  end if;

  return jsonb_build_object(
    'plan_id', v_plan.id,
    'manager_hr_id', v_plan.manager_hr_id,
    'manager_seat_id', v_plan.manager_seat_id,
    'planner_kind', v_plan.planner_kind,
    'week_start', v_plan.week_start,
    'status', v_plan.status,
    'from_status', v_from,
    'version', v_plan.version,
    'due_on', v_plan.due_on,
    'submitted_late', v_plan.submitted_late,
    'first_approver_hr_id', v_plan.first_approver_hr_id,
    'second_approver_hr_id', v_plan.second_approver_hr_id,
    'returned_day', v_plan.returned_day,
    'hr_acknowledged', v_plan.hr_acknowledged_at is not null,
    'is_test', v_plan.is_test
  );
end;
$$;

-- ── 2. One open Conflict Request per sender and half-day, by the half-day's own plan, date and half ──

create unique index if not exists phoenix_crm_manager_plan_conflicts_one_open_uniq
  on public.phoenix_crm_manager_plan_conflicts (plan_id, plan_date, half, from_hr_id)
  where status = 'open';

-- ── 3. Ask for a day of single visits — an ask whose day passed undecided holds no date ──────────

create or replace function public.phoenix_crm_raise_manager_single_visit_day(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_manager text := upper(nullif(trim(coalesce(p ->> 'manager_hr_id', '')), ''));
  v_seat text := nullif(trim(coalesce(p ->> 'manager_seat_id', '')), '');
  v_actor text := upper(nullif(trim(coalesce(p ->> 'actor_hr_id', '')), ''));
  v_date date := nullif(p ->> 'visit_date', '')::date;
  v_approver text := upper(nullif(trim(coalesce(p ->> 'approver_hr_id', '')), ''));
  v_second text := upper(nullif(trim(coalesce(p ->> 'second_approver_hr_id', '')), ''));
  v_reason text := nullif(regexp_replace(trim(coalesce(p ->> 'reason', '')), '\s+', ' ', 'g'), '');
  v_is_test boolean := coalesce((p ->> 'is_test')::boolean, false);
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_week date;
  v_row public.phoenix_crm_manager_single_visit_days%rowtype;
begin
  if v_manager is null or v_actor is null or v_date is null then
    raise exception 'phoenix_crm:bad_input';
  end if;
  -- The reason is optional (owner, 2026-10-20: "make writing why optional"); only its length is held.
  if v_reason is not null and char_length(v_reason) > 500 then
    raise exception 'phoenix_crm:bad_input';
  end if;
  if v_approver is null then
    raise exception 'phoenix_crm:manager_plan_no_approver';
  end if;
  if v_approver = v_manager or v_second = v_manager or (v_second is not null and v_second = v_approver) then
    raise exception 'phoenix_crm:bad_input';
  end if;
  if extract(isodow from v_date) = 5 then
    raise exception 'phoenix_crm:single_visit_day_not_field';
  end if;
  if v_date < v_today then
    raise exception 'phoenix_crm:single_visit_day_passed';
  end if;
  -- This week or the coming one: the application names the exact weeks; this is the outer fence.
  if v_date > v_today + 13 then
    raise exception 'phoenix_crm:single_visit_day_too_far';
  end if;

  -- Saturday is isodow 6, so (isodow + 1) % 7 days back is the week's Saturday.
  v_week := v_date - ((extract(isodow from v_date)::integer + 1) % 7);

  -- The week's own lock, the one every half-day save of his week takes.
  perform pg_advisory_xact_lock(
    hashtext('phoenix_crm:manager_plan:' || v_manager || ':' || v_week::text || ':' || v_is_test::text)
  );

  if exists (
    select 1 from public.phoenix_crm_manager_single_visit_days d
    where d.manager_hr_id = v_manager and d.visit_date = v_date and d.is_test = v_is_test
      and d.status in ('pending', 'first_approved', 'approved')
  ) then
    raise exception 'phoenix_crm:single_visit_day_already_asked';
  end if;
  -- The second and the third day: two asked or approved a week at most.
  if (
    select count(*) from public.phoenix_crm_manager_single_visit_days d
    where d.manager_hr_id = v_manager and d.week_start = v_week and d.is_test = v_is_test
      and (d.status = 'approved' or (d.status in ('pending', 'first_approved') and d.visit_date >= v_today))
  ) >= 2 then
    raise exception 'phoenix_crm:single_visit_days_full';
  end if;

  insert into public.phoenix_crm_manager_single_visit_days
    (manager_hr_id, manager_seat_id, week_start, visit_date, reason, status, approver_hr_id, second_approver_hr_id, is_test)
  values
    (v_manager, v_seat, v_week, v_date, v_reason, 'pending', v_approver, v_second, v_is_test)
  returning * into v_row;

  return jsonb_build_object(
    'request_id', v_row.id,
    'manager_hr_id', v_row.manager_hr_id,
    'week_start', v_row.week_start,
    'visit_date', v_row.visit_date,
    'approver_hr_id', v_row.approver_hr_id,
    'second_approver_hr_id', v_row.second_approver_hr_id,
    'status', v_row.status,
    'version', v_row.version,
    'is_test', v_row.is_test
  );
end;
$$;

-- check:migrations refuses a file whose SECURITY DEFINER functions carry no revoke from PUBLIC.
revoke execute on function public.phoenix_crm_manager_plan_transition(jsonb) from public, anon, authenticated;
grant execute on function public.phoenix_crm_manager_plan_transition(jsonb) to service_role;
revoke execute on function public.phoenix_crm_raise_manager_single_visit_day(jsonb) from public, anon, authenticated;
grant execute on function public.phoenix_crm_raise_manager_single_visit_day(jsonb) to service_role;

notify pgrst, 'reload schema';

commit;
