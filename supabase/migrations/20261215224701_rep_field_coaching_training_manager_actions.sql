-- rep_field_coaching_training_manager_actions
--
-- WHAT THIS CHANGES: three columns on public.rep_field_coaching_reports. Every existing row reads as
-- before, and no row is written.
--   tm_actions     jsonb        the Training Manager's action for the next visit, one short text per
--                               skill key. Empty ({}) when none is written.
--   tm_actions_at  timestamptz  when they were last sent
--   tm_actions_by  text         who sent them
-- WHY: Salma Labib (Training Manager), 15 Dec 2026: the report is read only for the Training Manager,
--      who may only acknowledge it. A comment is needed under each skill, saying what to do with it at
--      the next visit, so the rep and the District Manager are sent something to work on.
-- ROLLBACK: alter table public.rep_field_coaching_reports drop column tm_actions,
--           drop column tm_actions_at, drop column tm_actions_by;
--           (loses only the actions written after this)
--
-- VERIFY: select column_name from information_schema.columns where table_schema = 'public'
--          and table_name = 'rep_field_coaching_reports' and column_name like 'tm\_actions%';  -- three
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Additive only: no row is changed, nothing is dropped.

begin;

set local lock_timeout = '5s';

alter table public.rep_field_coaching_reports
  add column if not exists tm_actions jsonb not null default '{}'::jsonb,
  add column if not exists tm_actions_at timestamptz,
  add column if not exists tm_actions_by text;

comment on column public.rep_field_coaching_reports.tm_actions is
  'The Training Manager''s action for the next visit, one text per skill key; closed by the Training Manager''s acknowledgement.';

commit;
