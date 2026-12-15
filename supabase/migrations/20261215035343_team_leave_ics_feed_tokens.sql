-- team_leave_ics_feed_tokens
--
-- WHAT THIS CHANGES: one NEW table, vacation_team_leave_ics_feed_tokens — a private, per-person token
--   that lets a manager subscribe, from their own calendar app (Outlook, Google, the phone), to the
--   APPROVED leave of the people under them, read-only, over an .ics feed. One row per hr id.
--
-- WHY: the owner, 15 Dec 2026 (free integration #3, "Approved-leave calendar feed"). A manager sees
--   who is off in the calendar they already live in. The token is a bearer secret, because a calendar
--   app cannot sign in to Phoenix; it is a different token from the interview feed's
--   (ats_interview_ics_feed_tokens) on purpose, so sharing one link never exposes the other feed.
--   The feed carries names and dates only, never the leave type (src/lib/vacation/team-leave-ics.ts).
--
-- Service-role only: RLS on, no policy, nothing granted to anon or authenticated — the same shape as
-- 20260926151000_ats_interview_ics_feed_tokens.sql.
--
-- ROLLBACK:
--   drop table public.vacation_team_leave_ics_feed_tokens;
--   Nothing below deletes or rewrites an existing row — it only adds a new, empty table.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story. This is
-- additive and non-destructive: a new empty table only.

begin;

create table if not exists public.vacation_team_leave_ics_feed_tokens (
  hr_id text primary key,
  token text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.vacation_team_leave_ics_feed_tokens enable row level security;

revoke all on table public.vacation_team_leave_ics_feed_tokens from anon, authenticated;

commit;
