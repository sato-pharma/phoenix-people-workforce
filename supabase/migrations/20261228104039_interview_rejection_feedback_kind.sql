-- interview_rejection_feedback_kind
--
-- WHAT THIS CHANGES: ats_interview_invitations.kind may also hold 'rejection_feedback'. No row is
--   written, changed or removed; the two values it already takes stay valid.
--
-- WHY: the owner, 2026-12-28 — a button on the Interview Calendar sends a rejected candidate their
--   interview feedback by e-mail or WhatsApp. Its history sits beside the invitations of the same
--   interview, so the button can say it already went and nobody is told twice.
--
-- ROLLBACK (only while no 'rejection_feedback' row exists):
--   alter table public.ats_interview_invitations drop constraint ats_interview_invitations_kind_valid;
--   alter table public.ats_interview_invitations add constraint ats_interview_invitations_kind_valid
--     check (kind in ('invitation', 'company_details'));

begin;

alter table public.ats_interview_invitations drop constraint if exists ats_interview_invitations_kind_valid;
alter table public.ats_interview_invitations
  add constraint ats_interview_invitations_kind_valid check (kind in ('invitation', 'company_details', 'rejection_feedback'));

commit;
