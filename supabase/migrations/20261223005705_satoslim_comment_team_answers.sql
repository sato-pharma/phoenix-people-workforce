-- satoslim_comment_team_answers
--
-- WHAT THIS CHANGES: four columns and two indexes on satoslim_comment_replies, which is still empty (the switch is off).
--   acted_at          when Phoenix last took the comment up: on the insert, and again when a comment Meta refused is
--                     tried once more. The day's limit, the seven days and "stopped in the middle" are counted from it.
--   answered_at       a person of the team pressed "Answered"
--   answered_by_hr_id who pressed it
--   told_at           the team was told of this comment by the Phoenix bell
-- WHY: the owner (23 Dec 2026) named who answers the team's list and chose the Phoenix bell to tell them. And the deep
--   audit of the same day: a comment tried again the next day was counted on the day it was first written down.
-- ROLLBACK: drop index if exists public.satoslim_comment_replies_acted_at_idx, public.satoslim_comment_replies_team_open_idx;
--   alter table public.satoslim_comment_replies drop column acted_at, drop column answered_at, drop column answered_by_hr_id, drop column told_at;
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story. Nothing destructive.

begin;

alter table public.satoslim_comment_replies
  add column if not exists acted_at timestamptz not null default now(),
  add column if not exists answered_at timestamptz,
  add column if not exists answered_by_hr_id text,
  add column if not exists told_at timestamptz;

create index if not exists satoslim_comment_replies_acted_at_idx on public.satoslim_comment_replies (acted_at desc);
create index if not exists satoslim_comment_replies_team_open_idx on public.satoslim_comment_replies (acted_at desc)
  where status = 'team' and answered_at is null;

comment on column public.satoslim_comment_replies.acted_at is
  'When Phoenix last took this comment up: the insert, or the latest try after a refusal. The day''s limit and the seven days are counted from it.';
comment on column public.satoslim_comment_replies.answered_at is
  'When a person of the team pressed "Answered" on /employee-portals/satoslim/comments or /admin/satoslim/comments. Null = still waiting.';
comment on column public.satoslim_comment_replies.answered_by_hr_id is 'Who pressed "Answered".';
comment on column public.satoslim_comment_replies.told_at is
  'When the Phoenix bell told the team that this comment waits. Null = not told yet.';

commit;
