-- training_passes_and_badges
--
-- WHAT THIS CHANGES:
--   1. One new table, public.employee_training_passes: one row per employee HR records as having
--      passed a training (its title and the day it was passed). Each row earns that employee the
--      Open Badge "Training passed".
--   2. public.employee_open_badges accepts two more achievements: 'training-passed' (from a row
--      above) and 'pv-training-completed' (from a signed pharmacovigilance training sheet, PV-FM-008).
--      The check constraint is replaced; no existing row is touched.
-- WHY: the owner, 15 Dec 2026 — "Training passed" badge, earned by BOTH an HR-recorded pass and the
--   signed PV training sheets.
-- ROLLBACK:
--   drop table if exists public.employee_training_passes;  -- SAFE: loses only the passes recorded after this
--   delete from public.employee_open_badges where achievement in ('training-passed', 'pv-training-completed');
--   alter table public.employee_open_badges drop constraint if exists employee_open_badges_achievement_check;
--   alter table public.employee_open_badges add constraint employee_open_badges_achievement_check
--     check (achievement in ('coaching-completed'));
--
-- VERIFY:
--   select relname, relrowsecurity from pg_class where relname = 'employee_training_passes';  -- one row, t
--   select pg_get_constraintdef(oid) from pg_constraint where conname = 'employee_open_badges_achievement_check';
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

begin;

set local lock_timeout = '5s';

create table if not exists public.employee_training_passes (
  id uuid primary key default gen_random_uuid(),
  hr_id text not null,
  -- The training as HR names it, e.g. "Cardiology product training".
  training_title text not null,
  passed_on date not null,
  recorded_by_hr_id text,
  created_at timestamptz not null default now(),
  constraint employee_training_passes_title_length check (char_length(btrim(training_title)) between 3 and 120),
  constraint employee_training_passes_once unique (hr_id, training_title, passed_on)
);

create index if not exists employee_training_passes_recent_idx on public.employee_training_passes (passed_on desc, created_at desc);

alter table public.employee_training_passes enable row level security;
revoke all on table public.employee_training_passes from public, anon, authenticated;
grant select, insert, update, delete on table public.employee_training_passes to service_role;

alter table public.employee_open_badges drop constraint if exists employee_open_badges_achievement_check;
alter table public.employee_open_badges add constraint employee_open_badges_achievement_check
  check (achievement in ('coaching-completed', 'training-passed', 'pv-training-completed'));

commit;
