-- ats_mr_screening_comment_optional
--
-- WHAT THIS CHANGES: the comment on a Medical Rep hiring result may be empty at the screening step
--   (step = 'hr_screening'). Every other step still needs one, and every comment stays under 2,000
--   characters. The column stays NOT NULL — an empty screening comment is stored as ''.
-- WHY: the owner, 1 Dec 2026: "in the screening of the medical rep hiring make the screening comment
--   for hr ta only optional". Screening is recorded by HR and Talent Acquisition alone.
-- ROLLBACK: drop the new constraint and re-add the old one —
--   alter table public.ats_mr_hiring_step_results drop constraint ats_mr_hiring_step_results_comment_present;
--   alter table public.ats_mr_hiring_step_results add constraint ats_mr_hiring_step_results_comment_present
--     check (char_length(btrim(comment)) between 1 and 2000);
--   (that re-add fails while any screening row carries an empty comment — fill those first.)
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Not destructive and not bulk: one CHECK constraint is loosened; no row changes.

begin;

alter table public.ats_mr_hiring_step_results
  drop constraint if exists ats_mr_hiring_step_results_comment_present;

alter table public.ats_mr_hiring_step_results
  add constraint ats_mr_hiring_step_results_comment_present
    check (
      char_length(btrim(comment)) <= 2000
      and (step = 'hr_screening' or char_length(btrim(comment)) >= 1)
    );

commit;
