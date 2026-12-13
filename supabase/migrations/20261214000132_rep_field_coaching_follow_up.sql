-- rep_field_coaching_follow_up
--
-- WHAT THIS CHANGES: two columns on rep_field_coaching_reports, both with a default, so every existing
-- row reads as before.
--   not_observed             text[]  the skills the District Manager marked "N/O — Not observed during
--                                    this visit" on purpose. Until now N/O was only a skill with no
--                                    score, so a skill he forgot looked the same as one he chose to skip.
--   previous_actions_review  jsonb   the follow-up of the actions agreed at the rep's previous coaching
--                                    visit: each action as it was agreed, and whether it was done
--                                    (done / partly / notYet) with an optional note.
-- WHY: Salma Labib (Training Manager) — the report must be filled in properly before it is shared,
--      and every visit opens by following up what was agreed at the last one (owner, 13 Dec 2026,
--      parts A and C of the Field Coaching Report polish).
-- ROLLBACK: alter table public.rep_field_coaching_reports drop column not_observed,
--           drop column previous_actions_review;  (loses only what was typed into the two columns)
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Additive only: no row is changed, nothing is dropped.

begin;

alter table public.rep_field_coaching_reports
  add column if not exists not_observed text[] not null default '{}',
  add column if not exists previous_actions_review jsonb not null default '[]'::jsonb;

comment on column public.rep_field_coaching_reports.not_observed is
  'Skill keys the District Manager marked N/O (not observed during this visit) on purpose; a skill with a score is never in it.';
comment on column public.rep_field_coaching_reports.previous_actions_review is
  'The previous visit''s agreed actions as agreed, each with outcome done | partly | notYet and an optional note.';

commit;
