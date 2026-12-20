-- rep_field_coaching_next_visit_actions
--
-- WHAT THIS CHANGES: one column on public.rep_field_coaching_reports. Every existing row reads as
-- before, and no row is written.
--   next_visit_actions  jsonb  the coach's "Action / support for the next visit", one short text per
--                              skill key: what the coach will work on with the rep at the next visit,
--                              or the support the rep needs from the coach or the marketing team.
--                              Optional; empty ({}) when none is written.
-- WHY: the owner, 20 Dec 2026, reading Dina Hamdy's report on Ahmed Farag: after every item, a box
--      for the action or support for the next visit, left empty when it is not needed.
-- ROLLBACK: alter table public.rep_field_coaching_reports drop column next_visit_actions;
--           (loses only the actions written after this)
--
-- VERIFY: select column_name from information_schema.columns where table_schema = 'public'
--          and table_name = 'rep_field_coaching_reports' and column_name = 'next_visit_actions';  -- one
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Additive only: no row is changed, nothing is dropped.

begin;

set local lock_timeout = '5s';

alter table public.rep_field_coaching_reports
  add column if not exists next_visit_actions jsonb not null default '{}'::jsonb;

comment on column public.rep_field_coaching_reports.next_visit_actions is
  'The coach''s optional action or support for the next visit, one text per skill key.';

commit;
