-- interview_outcome_selected
--
-- WHAT THIS CHANGES: ats_interview_bookings.outcome may also hold 'selected'. No row is written,
--   changed or removed; the nine values it already takes stay valid.
--
-- WHY: the owner, 2026-12-28 — beside the other interview outcomes he wants "Selected": the one who is
--   sent the offer and hired.
--
-- ROLLBACK (only while no row holds 'selected'):
--   alter table public.ats_interview_bookings drop constraint ats_interview_bookings_outcome_valid;
--   alter table public.ats_interview_bookings add constraint ats_interview_bookings_outcome_valid check (
--     outcome is null or outcome in ('attended', 'shortlisted', 'backup', 'rejected', 'prioritized',
--       'did_not_come', 'will_reschedule', 'no_answer', 'withdrew'));

begin;

alter table public.ats_interview_bookings drop constraint if exists ats_interview_bookings_outcome_valid;
alter table public.ats_interview_bookings
  add constraint ats_interview_bookings_outcome_valid check (
    outcome is null
    or outcome in (
      'attended', 'shortlisted', 'backup', 'rejected', 'prioritized', 'selected',
      'did_not_come', 'will_reschedule', 'no_answer', 'withdrew'
    )
  );

commit;
