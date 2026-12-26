-- project_badges
--
-- WHAT THIS CHANGES:
--   1. One new table, public.employee_project_awards: one row per employee the Super Admin awards for a
--      finished project (its name and the day it was finished). Each row earns that employee the Open Badge
--      "Project completed".
--   2. public.employee_open_badges accepts one more achievement, 'project-completed'. The check constraint is
--      replaced by a wider one; no existing row is touched.
-- WHY: the owner, 26 Dec 2026 — "Badges for projects": a badge he awards for a finished project.
-- ROLLBACK:
--   drop table if exists public.employee_project_awards;  -- SAFE: loses only the awards made after this
--   delete from public.employee_open_badges where achievement = 'project-completed';
--   alter table public.employee_open_badges drop constraint if exists employee_open_badges_achievement_check;
--   alter table public.employee_open_badges add constraint employee_open_badges_achievement_check
--     check (achievement in ('coaching-completed', 'training-passed', 'pv-training-completed'));
--
-- VERIFY:
--   select relname, relrowsecurity from pg_class where relname = 'employee_project_awards';  -- one row, t
--   select pg_get_constraintdef(oid) from pg_constraint where conname = 'employee_open_badges_achievement_check';
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

begin;

set local lock_timeout = '5s';

create table if not exists public.employee_project_awards (
  id uuid primary key default gen_random_uuid(),
  hr_id text not null,
  -- The project as the Super Admin names it, e.g. "Phoenix CRM launch".
  project_name text not null,
  completed_on date not null,
  awarded_by_hr_id text,
  created_at timestamptz not null default now(),
  constraint employee_project_awards_name_length check (char_length(btrim(project_name)) between 3 and 120),
  constraint employee_project_awards_once unique (hr_id, project_name, completed_on)
);

create index if not exists employee_project_awards_recent_idx on public.employee_project_awards (completed_on desc, created_at desc);

alter table public.employee_project_awards enable row level security;
revoke all on table public.employee_project_awards from public, anon, authenticated;
grant select, insert, update, delete on table public.employee_project_awards to service_role;

alter table public.employee_open_badges drop constraint if exists employee_open_badges_achievement_check;
alter table public.employee_open_badges add constraint employee_open_badges_achievement_check
  check (achievement in ('coaching-completed', 'training-passed', 'pv-training-completed', 'project-completed'));

commit;
