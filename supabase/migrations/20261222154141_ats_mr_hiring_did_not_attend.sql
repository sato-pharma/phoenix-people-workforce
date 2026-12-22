-- ats_mr_hiring_did_not_attend
--
-- WHAT THIS CHANGES: a Medical Rep hiring result may be 'did_not_attend' at an interview step, and that
--   answer may carry an empty comment ('' — the column stays NOT NULL). It is refused at the screening
--   and at the final decision, and it never carries a rating.
-- WHY: the owner, 22 Dec 2026: a candidate who apologised or never came is not rated, so the
--   interviewer was reminded for a result that could not be given. He asked for "didn't attend" beside
--   Pass, Keep as backup and Do not pass.
-- ROLLBACK: drop the three constraints and re-add the two old ones —
--   check (result in ('pass', 'backup', 'not_pass'));
--   check (char_length(btrim(comment)) <= 2000 and (step = 'hr_screening' or char_length(btrim(comment)) >= 1));
--   (the re-add fails while any row says 'did_not_attend' — the table is append-only, so those stay.)
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Not destructive and not bulk: two CHECK constraints are loosened and one added; no row changes.

begin;

alter table public.ats_mr_hiring_step_results
  drop constraint if exists ats_mr_hiring_step_results_result_known;
alter table public.ats_mr_hiring_step_results
  add constraint ats_mr_hiring_step_results_result_known
    check (result in ('pass', 'backup', 'not_pass', 'did_not_attend'));

alter table public.ats_mr_hiring_step_results
  drop constraint if exists ats_mr_hiring_step_results_comment_present;
alter table public.ats_mr_hiring_step_results
  add constraint ats_mr_hiring_step_results_comment_present
    check (
      char_length(btrim(comment)) <= 2000
      and (step = 'hr_screening' or result = 'did_not_attend' or char_length(btrim(comment)) >= 1)
    );

alter table public.ats_mr_hiring_step_results
  drop constraint if exists ats_mr_hiring_step_results_absent_only_interview;
alter table public.ats_mr_hiring_step_results
  add constraint ats_mr_hiring_step_results_absent_only_interview
    check (result <> 'did_not_attend' or (step not in ('hr_screening', 'final_decision') and rating is null));

commit;
