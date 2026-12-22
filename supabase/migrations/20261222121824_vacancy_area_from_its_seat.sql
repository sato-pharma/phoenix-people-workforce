-- vacancy_area_from_its_seat
--
-- WHAT THIS CHANGES: an OPEN position_vacancies row that sits on an organogram seat can no longer
--   be left with a blank area. A new BEFORE INSERT/UPDATE row trigger fills a NULL area_id from the
--   seat's own area_code, and the backfill at the end repairs the rows that are blank today.
--   It only ever fills a NULL: a stored area is never changed. A District Manager seat owns a
--   region and carries no area_code, so it answers nothing. Filled and cancelled rows are untouched.
--
-- WHY: the Job Offers "Vacant seat" list showed Anti Infective Behira 1 as "Unknown Area"
--   (owner, 2026-12-22). Vacancy 262 is on SEAT-AIF-REP-AB4, which the organogram places in
--   Behira 1, but its area_id was NULL. phx_ensure_terminal_employee_vacancy copies the LEAVER's
--   area over the vacancy whenever the leaver's record is saved, and phx_decline_offer_and_open_vacancy
--   copies it on opening; a leaver whose own area is blank therefore blanks the vacancy. It was
--   relinked by hand in July 2026 and wiped again. Guarding the row covers both writers and any new one.
--
-- ROLLBACK:
--   drop trigger trg_position_vacancies_sync_area_from_seat on public.position_vacancies;
--   drop function public.phx_vacancy_area_from_seat();
--   The areas written stay; they are what the organogram says.
--
-- Production has NO point-in-time recovery - 7 daily backups are the whole recovery story.
-- Not destructive and not bulk: the backfill fills two blanks on production (262 -> Behira 1,
-- 405 -> Sharkia 1).

begin;

create or replace function public.phx_vacancy_area_from_seat()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if lower(coalesce(new.status, 'open')) <> 'open'
     or new.seat_id is null
     or new.area_id is not null then
    return new;
  end if;

  -- areas.code holds the organogram's own code ("AB4") on exactly one row; the retired line-scoped
  -- rows carry slug codes ("behira_1") and never match.
  select a.id into new.area_id
    from au.seats s
    join public.areas a on a.code = s.area_code
   where s.seat_id = new.seat_id
     and a.is_active;

  return new;
end;
$$;

revoke execute on function public.phx_vacancy_area_from_seat() from public, anon, authenticated;
grant execute on function public.phx_vacancy_area_from_seat() to service_role;

-- BEFORE triggers fire in name order: this one sorts after trg_position_vacancies_stamp_seat, so an
-- inserted vacancy already has its seat.
drop trigger if exists trg_position_vacancies_sync_area_from_seat on public.position_vacancies;
create trigger trg_position_vacancies_sync_area_from_seat
  before insert or update on public.position_vacancies
  for each row execute function public.phx_vacancy_area_from_seat();

-- Backfill: the trigger does the work, so the rows are repaired by the rule itself.
update public.position_vacancies
   set updated_at = now()
 where lower(coalesce(status, 'open')) = 'open'
   and seat_id is not null
   and area_id is null;

commit;
