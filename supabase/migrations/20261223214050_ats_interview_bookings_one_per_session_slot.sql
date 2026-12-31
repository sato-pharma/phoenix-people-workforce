-- ats_interview_bookings_one_per_session_slot
--
-- WHAT THIS CHANGES: one partial unique index on public.ats_interview_bookings (session_id, starts_at),
--   for the bookings that sit in an interview session's slot. No row is changed.
-- WHY: booking a slot reads "is it free?" and then inserts, so two bookings made in the same moment
--   (HR and a Cal.com self-booking, or two people on the calendar) both passed and two candidates held
--   one slot and one meeting link. The database now refuses the second (23505), and the calendar says
--   "That slot is already taken". Measured before applying, 23 Dec 2026: production holds 236 bookings,
--   none of them in a session and no slot held twice; staging holds none in a session either.
-- ROLLBACK: drop index if exists public.ats_interview_bookings_session_slot_key;
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.
-- This one is neither: it adds an index and touches no data.

begin;

create unique index if not exists ats_interview_bookings_session_slot_key
  on public.ats_interview_bookings (session_id, starts_at)
  where session_id is not null;

commit;
