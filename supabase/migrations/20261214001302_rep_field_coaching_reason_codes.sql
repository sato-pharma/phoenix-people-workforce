-- rep_field_coaching_reason_codes
--
-- WHAT THIS CHANGES:
--   Three new nullable columns on public.rep_field_coaching_reports and three checks. Nothing existing is
--   changed, no row is written.
--   * not_held_reason_code — the reason he PICKED for a planned day with a rep that the rep did not
--     confirm (no double visit recorded with him); not_held_reason keeps the words shown (the label, or
--     the text he typed for Other).
--   * off_plan_reason_code, off_plan_reason — a day the rep confirmed with him that was NOT in his plan:
--     the reason he picked for changing the plan, and its words.
--   The codes are the owner's short list: rep_on_leave, manager_leave_or_sick, meeting_or_training,
--   changed_with_approval, other (src/lib/coaching/rep-development/plan-gate.ts FIELD_COACHING_REASONS).
-- WHY: the owner, 14 Dec 2026: a day with a rep is done only when the rep records a double visit with the
--   manager; he writes the report for the reps he went out with, picks a reason for each planned rep he
--   did not go out with, and says why when he went with a rep he had not planned ("short + other but
--   remove rep sick"; "Same short list + Other").
-- ROLLBACK:
--   alter table public.rep_field_coaching_reports
--     drop constraint if exists rep_field_coaching_reports_off_plan_reason_length,
--     drop constraint if exists rep_field_coaching_reports_off_plan_reason_code_check,
--     drop constraint if exists rep_field_coaching_reports_not_held_reason_code_check,
--     drop column if exists off_plan_reason,
--     drop column if exists off_plan_reason_code,
--     drop column if exists not_held_reason_code;
--   (additive only — the rollback loses only the reasons picked after this.)
--
-- VERIFY:
--   select column_name from information_schema.columns
--    where table_name = 'rep_field_coaching_reports'
--      and column_name in ('not_held_reason_code','off_plan_reason_code','off_plan_reason');   -- three
--   select conname from pg_constraint
--    where conname like 'rep_field_coaching_reports_%reason%';                                -- four
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

begin;

set local lock_timeout = '5s';

alter table public.rep_field_coaching_reports
  add column if not exists not_held_reason_code text,
  add column if not exists off_plan_reason_code text,
  add column if not exists off_plan_reason text;

alter table public.rep_field_coaching_reports
  drop constraint if exists rep_field_coaching_reports_not_held_reason_code_check;
alter table public.rep_field_coaching_reports
  add constraint rep_field_coaching_reports_not_held_reason_code_check
  check (not_held_reason_code is null or not_held_reason_code in
    ('rep_on_leave', 'manager_leave_or_sick', 'meeting_or_training', 'changed_with_approval', 'other'));

alter table public.rep_field_coaching_reports
  drop constraint if exists rep_field_coaching_reports_off_plan_reason_code_check;
alter table public.rep_field_coaching_reports
  add constraint rep_field_coaching_reports_off_plan_reason_code_check
  check (off_plan_reason_code is null or off_plan_reason_code in
    ('rep_on_leave', 'manager_leave_or_sick', 'meeting_or_training', 'changed_with_approval', 'other'));

alter table public.rep_field_coaching_reports
  drop constraint if exists rep_field_coaching_reports_off_plan_reason_length;
alter table public.rep_field_coaching_reports
  add constraint rep_field_coaching_reports_off_plan_reason_length
  check (off_plan_reason is null or char_length(off_plan_reason) between 1 and 1000);

comment on column public.rep_field_coaching_reports.not_held_reason_code is
  'The reason picked for a planned day with a rep that the rep did not confirm: rep_on_leave, manager_leave_or_sick, meeting_or_training, changed_with_approval or other.';
comment on column public.rep_field_coaching_reports.off_plan_reason_code is
  'Set when the rep confirmed a day with the manager that was not in his plan: the reason picked for the change, from the same list.';
comment on column public.rep_field_coaching_reports.off_plan_reason is
  'The words of off_plan_reason_code: its label, or the text typed for Other.';

commit;
