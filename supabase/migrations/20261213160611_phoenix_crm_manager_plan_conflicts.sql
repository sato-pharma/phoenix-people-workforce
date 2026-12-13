-- phoenix_crm_manager_plan_conflicts
--
-- WHAT THIS CHANGES:
--   One new table, phoenix_crm_manager_plan_conflicts: a Conflict Request one senior manager sends another
--   about a half-day of the other's APPROVED week — "I have a plan the same day with the same person". The
--   other answers it (he changes his plan, they go together, or his plan stays) or the sender withdraws it.
--
-- WHY (owner, 2026-12-13, "implement this", on Hossam Reda's email "Plan alignment" of the same day):
--   "a tab or a button in the calendar plan that shows other team plans, so whoever submit a plan on the
--   system and got approved it shows to others managers … so they can either plan or send a Conflict Request,
--   which means he/she have a plan in the same day with the same person … the sales manager plan and view
--   would have an upper hand."
--
--   The request names the other's half-day by value (date, half, what it is) as well as by its slot id: a
--   week's own save rewrites its slot rows, so slot_id is a pointer that can go stale and is never a key.
--   Which answers a recipient may give (the sales manager's plan comes first) is decided by the application
--   (manager-plan-sharing-rules.ts, conflictAnswerChoices) and the routes write through the service role only.
--
-- ROLLBACK:
--   drop table if exists public.phoenix_crm_manager_plan_conflicts;  -- SAFE only while it holds no request
--   DATA COST: every Conflict Request and its answer. Nothing else reads this table.
--
-- Verification after apply:
--   select relname, relrowsecurity from pg_class where relname = 'phoenix_crm_manager_plan_conflicts';  -- 1 row, t
--   select grantee, privilege_type from information_schema.role_table_grants
--     where table_name = 'phoenix_crm_manager_plan_conflicts' and grantee in ('anon', 'authenticated');  -- 0 rows
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- This migration creates one empty table; no existing row is touched.

begin;
set local lock_timeout = '5s';

create table if not exists public.phoenix_crm_manager_plan_conflicts (
  id uuid primary key default gen_random_uuid(),
  from_hr_id text not null,
  from_planner_kind text not null,
  to_hr_id text not null,
  to_planner_kind text not null,
  plan_id uuid not null references public.phoenix_crm_manager_plans (id) on delete cascade,
  slot_id uuid,
  week_start date not null,
  plan_date date not null,
  half text not null,
  subject text not null,
  subject_seat_id text,
  message text,
  status text not null default 'open',
  answer text,
  answer_note text,
  answered_at timestamptz,
  answered_by_hr_id text,
  is_test boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint phoenix_crm_manager_plan_conflicts_status check (status in ('open', 'answered', 'withdrawn')),
  constraint phoenix_crm_manager_plan_conflicts_half check (half in ('AM', 'PM')),
  constraint phoenix_crm_manager_plan_conflicts_kinds check (
    from_planner_kind in ('rsm', 'nsm', 'pm', 'tm') and to_planner_kind in ('rsm', 'nsm', 'pm', 'tm')
  ),
  constraint phoenix_crm_manager_plan_conflicts_answer check (
    (status = 'answered') = (answer is not null)
    and (answer is null or answer in ('i_change', 'together', 'mine_stays'))
  ),
  constraint phoenix_crm_manager_plan_conflicts_not_self check (upper(from_hr_id) <> upper(to_hr_id)),
  constraint phoenix_crm_manager_plan_conflicts_texts check (
    char_length(subject) between 1 and 300
    and (message is null or char_length(message) <= 500)
    and (answer_note is null or char_length(answer_note) <= 500)
  )
);

comment on table public.phoenix_crm_manager_plan_conflicts is
  'A Conflict Request between two senior managers about one half-day of an approved Phoenix CRM manager week (owner, 2026-12-13). Written by the service role only.';

create index if not exists phoenix_crm_manager_plan_conflicts_plan_idx
  on public.phoenix_crm_manager_plan_conflicts (plan_id);
create index if not exists phoenix_crm_manager_plan_conflicts_to_idx
  on public.phoenix_crm_manager_plan_conflicts (to_hr_id, week_start);
create index if not exists phoenix_crm_manager_plan_conflicts_from_idx
  on public.phoenix_crm_manager_plan_conflicts (from_hr_id, week_start);

alter table public.phoenix_crm_manager_plan_conflicts enable row level security;
revoke all on public.phoenix_crm_manager_plan_conflicts from anon, authenticated;

commit;
