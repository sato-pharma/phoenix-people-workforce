-- phoenix_crm_drop_clears_future_plan_days
--
-- WHAT THIS CHANGES: a customer who becomes 'dropped' loses every plan day of his AFTER today (Cairo),
-- whatever plan holds it — draft, sent or approved. One AFTER UPDATE OF status trigger on
-- phoenix_crm_customers, so it covers every route that drops a customer: the rep's ask approved by the
-- district manager and SFE, SFE's own drop, the Administrator (all through phoenix_crm_decide_request,
-- which is NOT touched). Today and the past are never touched: a day that has started is the record of
-- what was planned, and the KPIs already leave out a dropped doctor nobody visited (#1257).
-- It also removes the plan days already left behind: ONE row on production on 17 Dec 2026, read before
-- this was written —
--   phoenix_crm_plan_items 3f8b26b6-b290-45fe-af5d-316de8afb2af · plan 7867832c-3913-4611-905d-00169886c644
--   (SEAT-AIF-REP-CA6, week of 2026-12-19, approved) · customer 1d556f2b-7cd0-4c5f-87cc-fc41a69698ba
--   (عيادات ابو بكر الصديق, dropped 16 Dec) · place bf986d49-26af-4152-b84c-34e1d71418f9 · 2026-12-22 ·
--   PM · receives true · start_minute 1140 · created 2026-12-16 11:11:59.702427+00.
--
-- WHY: owner, 17 Dec 2026 — "remove dropped doctors from their future plan days". An approved week is
-- never rewritten, so a doctor dropped mid-week stayed booked on the rep's and the managers' boards.
-- Nothing references a plan item by key (no foreign key into phoenix_crm_plan_items; the manager plan
-- deliberately keeps none and flags "no longer on the rep's day" when it reads), and phoenix_crm_save_plan
-- refuses a customer who is not on the list, so a rep's open screen cannot put the day back.
--
-- ROLLBACK: drop trigger phoenix_crm_customers_drop_clears_future_plan_days on public.phoenix_crm_customers;
--   drop function public.phoenix_crm_customers_drop_clears_future_plan_days(); — the removed plan days are
--   not restored by that: the one backfilled row is recorded above, field by field, to re-insert by hand.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Not bulk: the backfill deletes one row on production today.

begin;

create or replace function public.phoenix_crm_customers_drop_clears_future_plan_days()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  delete from public.phoenix_crm_plan_items i
  where i.customer_id = new.id
    and i.plan_date > (now() at time zone 'Africa/Cairo')::date;
  return null;
end;
$$;
revoke execute on function public.phoenix_crm_customers_drop_clears_future_plan_days() from public, anon, authenticated;

drop trigger if exists phoenix_crm_customers_drop_clears_future_plan_days on public.phoenix_crm_customers;
create trigger phoenix_crm_customers_drop_clears_future_plan_days
  after update of status on public.phoenix_crm_customers
  for each row
  when (new.status = 'dropped' and old.status is distinct from 'dropped')
  execute function public.phoenix_crm_customers_drop_clears_future_plan_days();

-- The plan days already left behind by customers dropped before this trigger existed.
delete from public.phoenix_crm_plan_items i
using public.phoenix_crm_customers c
where c.id = i.customer_id
  and c.status = 'dropped'
  and i.plan_date > (now() at time zone 'Africa/Cairo')::date;

commit;
