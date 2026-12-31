-- vacation_two_halves_of_one_day
--
-- WHAT THIS CHANGES: the unique index v2_vacation_requests_no_duplicate_active now also keys on day_part.
--   No row changes. The new key is wider than the old one, so every row the old index held still fits.
-- WHY: the leave rule (findOwnLeaveOverlap, src/lib/vacation/service.ts) treats a morning and an afternoon
--   request on one date as two halves of one day, not an overlap. The index had no day part, so it refused
--   the second half anyway, on the leave form and when a CRM signal is approved.
-- STILL REFUSED: the same half, or the same full day, twice. A full day beside a half is refused by the
--   leave rule before the write; the index no longer backs that one case up against two writes at once.
-- ROLLBACK: (fails while any date holds both halves; those requests have to be merged first)
--   drop index public.v2_vacation_requests_no_duplicate_active;
--   create unique index v2_vacation_requests_no_duplicate_active on public.v2_vacation_requests
--     using btree (employee_hr_id, start_date, end_date)
--     where (status <> all (array['rejected'::text, 'cancelled'::text]));

begin;

drop index if exists public.v2_vacation_requests_no_duplicate_active;

create unique index v2_vacation_requests_no_duplicate_active on public.v2_vacation_requests
  using btree (employee_hr_id, start_date, end_date, day_part)
  where (status <> all (array['rejected'::text, 'cancelled'::text]));

commit;
