-- leave_approval_counts_every_spent_day
--
-- WHAT THIS CHANGES: two functions, no table and no row.
--   * phx_apply_vacation_paid_approval - the final approval of an annual or emergency leave request -
--     now counts every day the request page counts when it prices the same request
--     (calculatePaymentForRequest, src/lib/vacation/service.ts). It used to count one HR ID's approved
--     requests and leave-balance charges only. Added:
--       1. days payroll settled from the balance (payroll_copilot_vacation_settlements, live rows);
--       2. all three pools under the person's earlier HR record (p_earlier_hr_ids);
--       3. the debt carried from an earlier leave year (p_carried_debt_days).
--   * phx_apply_vacation_paid_approval_with_step - passes the four new values through. Its step
--     writes are unchanged.
-- WHY: a request was priced against one balance and approved against a larger one. Someone who owes 2
--   days, has used 17 of 21 and asks for 4 is priced 2 paid and 2 unpaid, but was approved as 4 paid.
--   Measured on production on 31 Dec 2026, read only: 744 approvals replayed, none paid wrongly.
-- THE DEBT IS PASSED IN, AND CHECKED: how one leave year hands a debt (or up to three unused days, which
--   sit inside p_entitlement_days) to the next is worked out in one place only, carriedVacationDays in
--   src/lib/vacation/calculations.ts, so it is not copied here. What this function checks, under the
--   lock, is the days that sum was made from: p_seen_past_days since p_past_from must still be what the
--   tables hold. If they moved, the approval is refused (40001) and priced again on the next press.
-- THE LOCK: the same per-employee key as before, taken for each of the person's HR IDs in one fixed order.
-- THE APP ALREADY RUNNING: the wrapper's new arguments have defaults, so a server that does not send
--   them yet keeps working until the next deploy. The inner function has none: a caller that forgets
--   them is an error. The old signatures are dropped in this same transaction, because PostgREST cannot
--   choose between two functions that both accept the old call.
-- ROLLBACK, IN THIS ORDER: first revert the service and wait until that build is serving (its shorter call
--   works on these functions, through the defaults); only then drop both functions below by their new
--   signatures and run section 7 of 20260915210000_weekly_digest_release_and_balance_choice.sql and
--   section 2 of 20261113161725_vacation_step_and_request_atomic.sql. The SQL first would leave the new
--   server calling a function that does not take its arguments, and every final approval would fail.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.
-- Nothing here is destructive or bulk: it replaces two functions and touches no row.

begin;

drop function if exists public.phx_apply_vacation_paid_approval_with_step(uuid, text, uuid, text, text, text, text, text, timestamptz, numeric, date, date, numeric, text);
drop function if exists public.phx_apply_vacation_paid_approval(uuid, text, text, text, text, text, timestamptz, numeric, date, date, numeric, text);

-- ---------------------------------------------------------------------------
-- 1. The paid-balance approval
-- ---------------------------------------------------------------------------
create or replace function public.phx_apply_vacation_paid_approval(
  p_request_id uuid,
  p_expected_status text,
  p_next_status text,
  p_step text,
  p_decision_by_hr_id text,
  p_decision_comment text,
  p_now timestamptz,
  p_entitlement_days numeric,
  p_period_start date,
  p_period_end date,
  p_duration_days numeric,
  p_vacation_type text,
  p_earlier_hr_ids text[],
  p_carried_debt_days numeric,
  p_seen_past_days numeric,
  p_past_from date
)
returns public.v2_vacation_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_annual_pool constant boolean := p_vacation_type in ('annual', 'emergency');
  v_hr_ids text[];
  v_compact_hr_ids text[];
  v_lock_hr_id text;
  v_used numeric;
  v_past_days numeric;
  v_balance_before numeric;
  v_paid numeric;
  v_unpaid numeric;
  v_balance_after numeric;
  v_payment_status text;
  v_unpaid_reason text;
  v_row public.v2_vacation_requests;
begin
  -- Lock the target request row and enforce the status compare-and-swap. Different
  -- requests never contend on this row lock; it only guards this request's transition.
  select * into v_row from public.v2_vacation_requests where id = p_request_id for update;
  if not found then
    raise exception 'Vacation request was not found.' using errcode = 'P0002';
  end if;
  if v_row.status is distinct from p_expected_status then
    raise exception 'Vacation request was updated by another user. Refresh and try again.'
      using errcode = '40001';
  end if;

  -- The person's own HR ID and any earlier record's (src/lib/employees/continuous-service.ts).
  select array_agg(distinct lower(ids.hr_id) order by lower(ids.hr_id)) into v_hr_ids
  from unnest(array_append(coalesce(p_earlier_hr_ids, '{}'::text[]), v_row.employee_hr_id)) as ids(hr_id)
  where coalesce(ids.hr_id, '') <> '';
  select array_agg(distinct regexp_replace(ids.hr_id, '[^a-z0-9]+', '', 'g')) into v_compact_hr_ids
  from unnest(v_hr_ids) as ids(hr_id);

  -- Serialize ALL paid-balance decisions for this person for the rest of the transaction, so two
  -- concurrent approvals in the same period cannot both consume the same remaining entitlement.
  -- One lock per HR ID, always in the same order. Released automatically at commit/rollback.
  foreach v_lock_hr_id in array v_hr_ids loop
    perform pg_advisory_xact_lock(hashtext(v_lock_hr_id));
  end loop;

  -- Every paid day the balance has already been spent on. Mirrors approvedPaidDaysInPeriod: annual
  -- and emergency are one pool, which leave-balance charges and payroll settlements also draw on;
  -- any other type counts its own requests alone.
  with spent as (
    select r.start_date as spent_on, r.paid_duration_days as days
    from public.v2_vacation_requests r
    where lower(r.employee_hr_id) = any (v_hr_ids)
      and r.status = 'approved'
      and r.id <> p_request_id
      and case when v_annual_pool then r.vacation_type in ('annual', 'emergency')
               else r.vacation_type = p_vacation_type end
    union all
    select c.work_date, c.days
    from public.attendance_annual_balance_charges c
    where v_annual_pool
      and lower(c.employee_hr_id) = any (v_hr_ids)
    union all
    select s.start_date, s.balance_days_consumed
    from public.payroll_copilot_vacation_settlements s
    where v_annual_pool
      and s.employee_hr_id_compact = any (v_compact_hr_ids)
      and s.settlement_method in ('balance', 'partial_balance', 'defer_to_balance')
      and s.superseded_at is null
  )
  select
    coalesce(sum(days) filter (where spent_on >= p_period_start and spent_on < p_period_end), 0),
    coalesce(sum(days) filter (where spent_on >= p_past_from and spent_on < p_period_start), 0)
  into v_used, v_past_days
  from spent;

  if v_annual_pool then
    -- The carried debt, and the unused days inside p_entitlement_days, were worked out from the days
    -- of the leave years before this one. If those moved since, this price is no longer true.
    -- Compared at 3 decimals, the ledger's own: the service adds in floating point, and at 2 a total
    -- such as 0.785 rounds one way there and the other way here, refusing the person every time.
    if p_seen_past_days is not null and round(v_past_days, 3) <> round(p_seen_past_days, 3) then
      raise exception 'The leave balance changed while this request was being approved. Refresh and try again.'
        using errcode = '40001';
    end if;
    v_used := v_used + greatest(0, coalesce(p_carried_debt_days, 0));
  end if;

  -- Paid/unpaid split (mirrors splitVacationPayment; roundDays = round to 2 decimals).
  v_used := round(v_used, 2);
  v_balance_before := round(greatest(0, p_entitlement_days - v_used), 2);
  v_paid := round(least(p_duration_days, greatest(0, v_balance_before)), 2);
  v_unpaid := round(greatest(0, p_duration_days - v_paid), 2);
  v_balance_after := round(greatest(0, v_balance_before - v_paid), 2);
  if v_unpaid > 0 and v_paid > 0 then
    v_payment_status := 'partial';
  elsif v_unpaid > 0 then
    v_payment_status := 'unpaid';
  else
    v_payment_status := 'paid';
  end if;
  v_unpaid_reason := case when v_unpaid > 0 then 'insufficient_balance' else null end;

  update public.v2_vacation_requests set
    status = p_next_status,
    updated_at = p_now,
    payment_status = v_payment_status,
    paid_duration_days = v_paid,
    unpaid_duration_days = v_unpaid,
    unpaid_reason = v_unpaid_reason,
    entitlement_days = round(p_entitlement_days, 2),
    used_paid_days = v_used,
    balance_before_days = v_balance_before,
    balance_after_days = v_balance_after,
    period_start = p_period_start,
    period_end = p_period_end,
    hr_decision = case when p_step = 'hr' then 'approved' else hr_decision end,
    hr_decision_by_hr_id = case when p_step = 'hr' then p_decision_by_hr_id else hr_decision_by_hr_id end,
    hr_decision_at = case when p_step = 'hr' then p_now else hr_decision_at end,
    hr_decision_comment = case when p_step = 'hr' then p_decision_comment else hr_decision_comment end,
    manager_decision = case when p_step <> 'hr' then 'approved' else manager_decision end,
    manager_decision_by_hr_id = case when p_step <> 'hr' then p_decision_by_hr_id else manager_decision_by_hr_id end,
    manager_decision_at = case when p_step <> 'hr' then p_now else manager_decision_at end,
    manager_decision_comment = case when p_step <> 'hr' then p_decision_comment else manager_decision_comment end
  where id = p_request_id
  returning * into v_row;

  return v_row;
end;
$$;

revoke execute on function public.phx_apply_vacation_paid_approval(uuid, text, text, text, text, text, timestamptz, numeric, date, date, numeric, text, text[], numeric, numeric, date) from public, anon, authenticated;
grant execute on function public.phx_apply_vacation_paid_approval(uuid, text, text, text, text, text, timestamptz, numeric, date, date, numeric, text, text[], numeric, numeric, date) to service_role;

-- ---------------------------------------------------------------------------
-- 2. The same approval, with its step written in the same transaction
--
-- The step part is phx_apply_vacation_step_decision with a NULL patch, as before (lock the request,
-- check the status, decide the step, close the HR siblings). An exception in either part rolls back
-- both.
-- ---------------------------------------------------------------------------
create or replace function public.phx_apply_vacation_paid_approval_with_step(
  p_request_id uuid,
  p_expected_status text,
  p_step_id uuid,
  p_overridden_by_hr_id text,
  p_next_status text,
  p_step text,
  p_decision_by_hr_id text,
  p_decision_comment text,
  p_now timestamptz,
  p_entitlement_days numeric,
  p_period_start date,
  p_period_end date,
  p_duration_days numeric,
  p_vacation_type text,
  p_earlier_hr_ids text[] default '{}'::text[],
  p_carried_debt_days numeric default 0,
  p_seen_past_days numeric default null,
  p_past_from date default null
)
returns public.v2_vacation_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.v2_vacation_requests;
begin
  perform public.phx_apply_vacation_step_decision(
    p_request_id,
    p_expected_status,
    p_step_id,
    'approved',
    p_decision_comment,
    p_overridden_by_hr_id,
    p_decision_by_hr_id,
    p_now,
    null
  );

  select * into v_row
  from public.phx_apply_vacation_paid_approval(
    p_request_id,
    p_expected_status,
    p_next_status,
    p_step,
    p_decision_by_hr_id,
    p_decision_comment,
    p_now,
    p_entitlement_days,
    p_period_start,
    p_period_end,
    p_duration_days,
    p_vacation_type,
    p_earlier_hr_ids,
    p_carried_debt_days,
    p_seen_past_days,
    p_past_from
  );
  if v_row.id is null then
    raise exception 'Vacation request was updated by another user. Refresh and try again.'
      using errcode = '40001';
  end if;

  return v_row;
end;
$$;

revoke execute on function public.phx_apply_vacation_paid_approval_with_step(uuid, text, uuid, text, text, text, text, text, timestamptz, numeric, date, date, numeric, text, text[], numeric, numeric, date) from public, anon, authenticated;
grant execute on function public.phx_apply_vacation_paid_approval_with_step(uuid, text, uuid, text, text, text, text, text, timestamptz, numeric, date, date, numeric, text, text[], numeric, numeric, date) to service_role;

notify pgrst, 'reload schema';

commit;
