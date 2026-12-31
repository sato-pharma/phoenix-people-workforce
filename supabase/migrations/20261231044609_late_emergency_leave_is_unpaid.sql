-- late_emergency_leave_is_unpaid
--
-- WHAT THIS CHANGES: one CHECK on v2_vacation_requests. unpaid_reason may also say 'late_emergency':
--   same-day leave (a full day or a morning) sent from 11:00 Cairo time. No row changes.
-- WHY: owner, 31 Dec 2026: "IF AFTER 11 AM UNPAID". Such a request was marked unpaid with NO reason, so
--   the final approval priced it again as paid, and Deductions, which finds unpaid leave by its reason,
--   would never have seen it. The reason is what carries the rule from sending to the salary.
-- ORDER: this before the deploy. The new server writes the value; the server running today never does.
-- ROLLBACK, IN THIS ORDER: revert the service and wait until that build is serving; decide by hand what each
--   row holding 'late_emergency' becomes (each is a day someone was told is unpaid); then put the CHECK
--   back with the three older values. Until those rows are decided, approve none of them and collect no
--   Deductions month: the older service reads the value as no reason, so it would approve the day as paid,
--   and would retire a late-leave deduction already collected, together with its decision.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.
-- Nothing here is destructive or bulk: the new list holds every value the old one did.

begin;

alter table public.v2_vacation_requests
  drop constraint if exists v2_vacation_requests_unpaid_reason_check;

alter table public.v2_vacation_requests
  add constraint v2_vacation_requests_unpaid_reason_check
  check (unpaid_reason is null or unpaid_reason in ('first_six_months', 'insufficient_balance', 'late_emergency', 'missing_hire_date'));

commit;
