-- phoenix_crm_manager_visit_companions_answered
--
-- WHAT THIS CHANGES: one column on phoenix_crm_manager_visits —
--   companions_answered   true when the save carried an answer to "Who went with you", even the answer "nobody"
-- It is false on every visit already logged, and nothing is backfilled, so each of them reads exactly as it did.
--
-- WHY (code review of the managers' plans, 23 Dec 2026): who went with a manager on his own visit is kept in
-- phoenix_crm_visit_companions, one row a person. A visit he made ALONE on a With my manager half-day — he unticked
-- everyone — stores no row there, which is also what a visit saved before companions were recorded (27 Oct 2026)
-- looks like. The reader could not tell the two apart, so it fell back to the people the half-day planned, and his
-- day table, calendar and visit report read "Visit with a manager" with two managers who were not there. This mark
-- says the question was answered; the reader falls back to the plan only where it is false.
--
-- ROLLBACK:
--   alter table public.phoenix_crm_manager_visits drop column if exists companions_answered;
-- The application names the column in its insert and its read, so the code is reverted FIRST. The drop loses the
-- mark on every visit logged in the meantime: those logged alone on a With my manager half-day read as visits
-- with the planned managers again.
--
-- Verification after apply:
--   select column_name, data_type, is_nullable, column_default from information_schema.columns
--    where table_schema = 'public' and table_name = 'phoenix_crm_manager_visits' and column_name = 'companions_answered';
--     -- 1 row: boolean, NO, false
--   select count(*) filter (where companions_answered) from public.phoenix_crm_manager_visits;   -- 0
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- This migration adds one column with a constant default; no existing row's other columns are touched.

begin;
set local lock_timeout = '5s';

alter table public.phoenix_crm_manager_visits
  add column if not exists companions_answered boolean not null default false;

comment on column public.phoenix_crm_manager_visits.companions_answered is
  'True when the save carried an answer to "Who went with you", even nobody. False on visits logged before 23 Dec 2026, which fall back to the people the half-day planned.';

commit;
