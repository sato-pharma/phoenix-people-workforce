-- rep_field_coaching_acknowledgements
--
-- WHAT THIS CHANGES:
--   Five new nullable columns on public.rep_field_coaching_reports, and one index. Nothing existing is
--   changed, no row is written.
--   * tm_acknowledged_at, tm_acknowledged_by — the Training Manager's acknowledgement, after the rep's.
--   * second_line_acknowledged_at, second_line_acknowledged_by — the second line's (the District
--     Manager's own manager), after the Training Manager's.
--   * not_held_reason — a with-a-rep day from the District Manager's weekly plan that did not take
--     place: the row records why, carries no scores and needs no acknowledgement.
--   * rep_field_coaching_reports_coach_visit_idx (coach_hr_id, visit_date) — the weekly plan's send
--     asks, per District Manager, which planned rep-days already have a report.
-- WHY: the owner, 13 Dec 2026 (Salma Labib's voice note): the Field Coaching Report is mandatory for
--   every day a District Manager plans with a rep; he submits it, the rep acknowledges, the Training
--   Manager acknowledges, the second line acknowledges; and from the first week of 2027 he cannot send
--   next week's plan until every report of the current plan is submitted.
-- ROLLBACK:
--   drop index if exists public.rep_field_coaching_reports_coach_visit_idx;
--   alter table public.rep_field_coaching_reports
--     drop column if exists not_held_reason,
--     drop column if exists second_line_acknowledged_by, drop column if exists second_line_acknowledged_at,
--     drop column if exists tm_acknowledged_by, drop column if exists tm_acknowledged_at;
--   (additive only — the rollback loses only the acknowledgements and reasons entered after this.)
--
-- VERIFY:
--   select column_name from information_schema.columns
--    where table_name = 'rep_field_coaching_reports'
--      and column_name in ('tm_acknowledged_at','tm_acknowledged_by','second_line_acknowledged_at',
--                          'second_line_acknowledged_by','not_held_reason');   -- five
--   select indexname from pg_indexes where indexname = 'rep_field_coaching_reports_coach_visit_idx';
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

begin;

set local lock_timeout = '5s';

alter table public.rep_field_coaching_reports
  add column if not exists tm_acknowledged_at timestamptz,
  add column if not exists tm_acknowledged_by text,
  add column if not exists second_line_acknowledged_at timestamptz,
  add column if not exists second_line_acknowledged_by text,
  add column if not exists not_held_reason text;

alter table public.rep_field_coaching_reports
  drop constraint if exists rep_field_coaching_reports_not_held_reason_length;
alter table public.rep_field_coaching_reports
  add constraint rep_field_coaching_reports_not_held_reason_length
  check (not_held_reason is null or char_length(not_held_reason) between 1 and 1000);

create index if not exists rep_field_coaching_reports_coach_visit_idx
  on public.rep_field_coaching_reports (coach_hr_id, visit_date);

comment on column public.rep_field_coaching_reports.tm_acknowledged_at is
  'The Training Manager acknowledged the report, after the rep did.';
comment on column public.rep_field_coaching_reports.second_line_acknowledged_at is
  'The second line (the District Manager''s own manager) acknowledged the report, after the Training Manager did.';
comment on column public.rep_field_coaching_reports.not_held_reason is
  'Set when a with-a-rep day of the weekly plan did not take place: why. Such a row has no scores and needs no acknowledgement.';

commit;
