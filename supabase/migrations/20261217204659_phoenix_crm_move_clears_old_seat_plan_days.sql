-- phoenix_crm_move_clears_old_seat_plan_days
--
-- WHAT THIS CHANGES: a customer who moves to another rep seat loses every plan day of his AFTER today
-- (Cairo) that sits on a plan of any OTHER seat — the seat he left — whatever its status: draft, sent or
-- approved. One AFTER UPDATE OF seat_id trigger on phoenix_crm_customers, so it covers every route that
-- moves him (phoenix_crm_move_customer, the SFE Manager's move, and any bulk territory move), and
-- phoenix_crm_move_customer itself is NOT touched. Today and the past are never touched: a day that has
-- started is the record of what was planned, and the plan report already counts each day on the seat that
-- held him that day (20261006121846, `held_by`). His plan days on his NEW seat are never touched.
--
-- WHY: owner, 17 Dec 2026 — "clear moved doctors from the old rep's future plan days". An approved week is
-- never rewritten, so a doctor moved mid-week stayed booked on the old rep's board for days that rep can
-- no longer visit him. phoenix_crm_save_plan only accepts a customer whose seat_id is the plan's own seat
-- (`c.seat_id = v_seat`, else phoenix_crm:customer_not_on_list), so a plan day on another seat can only
-- come from a move, and the old rep's open screen cannot put it back. Nothing references a plan item by key.
--
-- Read on production before this was written (17 Dec 2026, ~20:45 Cairo): 4,039 moves recorded, the last
-- on 23 Nov; 62 plan days sit on a seat their customer has since left, ALL of them before today, and NONE
-- after today — so the one-time cleanup below removes 0 rows today. It stays, so the migration means the
-- same thing wherever it is applied.
--
-- ROLLBACK: drop trigger phoenix_crm_customers_move_clears_old_seat_plan_days on public.phoenix_crm_customers;
--   drop function public.phoenix_crm_customers_move_clears_old_seat_plan_days(); — a plan day removed by a
--   later move is not restored by that.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Not bulk: the cleanup deletes no row on production today; each later move removes only his own days.

begin;

create or replace function public.phoenix_crm_customers_move_clears_old_seat_plan_days()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  delete from public.phoenix_crm_plan_items i
  using public.phoenix_crm_plans p
  where p.id = i.plan_id
    and i.customer_id = new.id
    and p.seat_id <> new.seat_id
    and i.plan_date > (now() at time zone 'Africa/Cairo')::date;
  return null;
end;
$$;
revoke execute on function public.phoenix_crm_customers_move_clears_old_seat_plan_days() from public, anon, authenticated;

drop trigger if exists phoenix_crm_customers_move_clears_old_seat_plan_days on public.phoenix_crm_customers;
create trigger phoenix_crm_customers_move_clears_old_seat_plan_days
  after update of seat_id on public.phoenix_crm_customers
  for each row
  when (new.seat_id is distinct from old.seat_id)
  execute function public.phoenix_crm_customers_move_clears_old_seat_plan_days();

-- The plan days a move left behind before this trigger existed (none on production today).
delete from public.phoenix_crm_plan_items i
using public.phoenix_crm_plans p, public.phoenix_crm_customers c
where p.id = i.plan_id
  and c.id = i.customer_id
  and p.seat_id <> c.seat_id
  and i.plan_date > (now() at time zone 'Africa/Cairo')::date;

commit;
