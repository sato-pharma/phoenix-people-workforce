-- phoenix_crm_refused_day_start
--
-- WHAT THIS CHANGES:
--   phoenix_crm_refused_readings.subject_kind takes a third value, day_start: a press of "I started working" refused for
--   a fake location. The CHECK is widened, so every row on record already passes it. No row, function, grant or policy is
--   touched.
--
-- WHY:
--   Owner, 26 December 2026: "refuse a fake location on 'I started working' too and also send telegram to me and show him
--   the app name he uses". A refused try is filed here with its number (server/fake-location.ts), and the table named only
--   the two captures it knew, a visit and a place. Filed as a visit it would read on the Suspicious report as a visit to
--   nobody.
--
-- ROLLBACK (only once no row says day_start):
--   alter table public.phoenix_crm_refused_readings drop constraint phoenix_crm_refused_readings_subject_kind_check;
--   alter table public.phoenix_crm_refused_readings add constraint phoenix_crm_refused_readings_subject_kind_check
--     check (subject_kind = any (array['visit'::text, 'place'::text]));
--   Production has NO point-in-time recovery: 7 daily backups are the whole recovery story. This writes no row.

begin;
set local lock_timeout = '5s';

alter table public.phoenix_crm_refused_readings
  drop constraint if exists phoenix_crm_refused_readings_subject_kind_check;
alter table public.phoenix_crm_refused_readings
  add constraint phoenix_crm_refused_readings_subject_kind_check
  check (subject_kind = any (array['visit'::text, 'place'::text, 'day_start'::text]));

commit;
