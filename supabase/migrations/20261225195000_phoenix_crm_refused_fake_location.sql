-- phoenix_crm_refused_fake_location
--
-- WHAT THIS CHANGES:
--   phoenix_crm_refused_readings.reason accepts one more value, 'fake_location'. The table gains three nullable
--   columns: fake_signs (which signs refused it), user_agent (the phone and browser that sent it) and reading_marks
--   (altitude, heading, speed as the phone gave them), and a CHECK that pairs the signs with the reason, both ways.
--   One partial index serves the check a save makes. phoenix_crm_visit_capture_provenance gains reading_marks too,
--   for every visit, so that honest phones can be counted before another sign is written.
--   No function, no policy, no grant is changed, and no existing row is touched.
--
-- WHY:
--   Owner, 25 December 2026, asked what a visit with a fake location should do: "REFUSE IT AND SENT ME A
--   NOTIFICATION AND EMAIL AND IN APP ALL DETAILS". A refused visit creates no visit row, so the refusal is kept
--   here, beside the others. The next capture reads these rows (src/lib/phoenix-crm/server/fake-location.ts):
--   without them a person refused for a habit would be forgotten two weeks later. Only the Super Admin reads the
--   reason; the board leaves these rows out for the SFE Manager.
--
-- ROLLBACK:
--   delete from public.phoenix_crm_refused_readings where reason = 'fake_location';
--   drop index if exists public.phoenix_crm_refused_readings_fake_idx;
--   alter table public.phoenix_crm_refused_readings drop constraint phoenix_crm_refused_readings_fake_signs_check;
--   alter table public.phoenix_crm_refused_readings drop constraint phoenix_crm_refused_readings_reason_check;
--   alter table public.phoenix_crm_refused_readings add constraint phoenix_crm_refused_readings_reason_check
--     check (reason = any (array['no_fix'::text, 'rough'::text, 'off_listing'::text, 'blocked'::text,
--       'timetable_unreadable'::text, 'timetable_missing'::text, 'signboard_unreadable'::text,
--       'signboard_no_plate'::text, 'far_from_place'::text, 'impossible_travel'::text, 'readings_apart'::text]));
--   alter table public.phoenix_crm_refused_readings drop column fake_signs, drop column user_agent, drop column reading_marks;
--   alter table public.phoenix_crm_visit_capture_provenance drop column reading_marks;
--   Additive in full. Production has NO point-in-time recovery: 7 daily backups are the whole recovery story.
--   This writes no rows and deletes nothing.

begin;
set local lock_timeout = '5s';

alter table public.phoenix_crm_refused_readings add column if not exists fake_signs text[];
alter table public.phoenix_crm_refused_readings add column if not exists user_agent text;
alter table public.phoenix_crm_refused_readings add column if not exists reading_marks jsonb;
alter table public.phoenix_crm_visit_capture_provenance add column if not exists reading_marks jsonb;

comment on column public.phoenix_crm_refused_readings.fake_signs is
  'For reason fake_location only: which signs said no phone measured this position (FAKE_LOCATION_SIGNS, src/lib/phoenix-crm/fake-location-rules.ts). Read by the Super Admin alone.';
comment on column public.phoenix_crm_refused_readings.user_agent is
  'The phone and browser that sent the refused capture, from the request''s own header. Written for reason fake_location.';

comment on column public.phoenix_crm_refused_readings.reading_marks is
  'For reason fake_location: altitude, heading, speed and the count of readings the phone gave beside the position (src/lib/phoenix-crm/reading-marks.ts).';
comment on column public.phoenix_crm_visit_capture_provenance.reading_marks is
  'Altitude, heading, speed and the count of readings the phone gave beside the position (src/lib/phoenix-crm/reading-marks.ts). Null is not asked: an older page. Evidence only, refused to nobody by itself.';

alter table public.phoenix_crm_refused_readings
  drop constraint if exists phoenix_crm_refused_readings_reason_check;
alter table public.phoenix_crm_refused_readings
  add constraint phoenix_crm_refused_readings_reason_check check (reason = any (array[
    'no_fix'::text, 'rough'::text, 'off_listing'::text, 'blocked'::text, 'timetable_unreadable'::text,
    'timetable_missing'::text, 'signboard_unreadable'::text, 'signboard_no_plate'::text,
    'far_from_place'::text, 'impossible_travel'::text, 'readings_apart'::text, 'fake_location'::text
  ]));

-- A fake location always names its signs, and nothing else ever carries any. `is not null` on both sides, because
-- a CHECK refuses only FALSE and a bare comparison against a null column would let the row in.
alter table public.phoenix_crm_refused_readings
  drop constraint if exists phoenix_crm_refused_readings_fake_signs_check;
alter table public.phoenix_crm_refused_readings
  add constraint phoenix_crm_refused_readings_fake_signs_check check (
    case
      when reason = 'fake_location'::text then fake_signs is not null and coalesce(array_length(fake_signs, 1), 0) > 0
      else fake_signs is null
    end
  );

create index if not exists phoenix_crm_refused_readings_fake_idx
  on public.phoenix_crm_refused_readings (rep_hr_id, visit_date desc)
  where reason = 'fake_location';

notify pgrst, 'reload schema';

commit;
