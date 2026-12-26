-- phoenix_crm_fake_location_attempts
--
-- WHAT THIS CHANGES:
--   phoenix_crm_refused_readings gains three nullable columns, written only for reason fake_location: fake_attempt
--   (which try of that person's this is), fake_told_hr_ids (the managers told about it) and fake_details (every detail
--   the notice said, as label and value), a CHECK that keeps them off every other reason, and one partial index that
--   serves a manager's Suspicious report. user_error_screens gains refused_reading_id: the refusal a picture of the
--   person's screen belongs to. No function, policy or grant is changed and no existing row is touched.
--
-- WHY:
--   Owner, 26 December 2026: a fake location is blocked and the rep is told so in Arabic with the app's name. The first
--   try goes to HR alone, the second to the direct manager too, the third to the National Sales Manager too, and a
--   report named Suspicious shows each visit with all its details to HR, the district manager and the national one.
--   The count and who was told are kept on the row, so a manager who changes seat never gains or loses a case.
--   He asked the same night for a screenshot of the screen to be taken and saved in the admin account: the page already
--   photographs itself on a refusal (20261023203000), so the picture only needs to know which refusal it shows. A picture
--   filed with a refusal is left out of the nightly 90-day removal (src/lib/system-audit/user-screens.ts).
--   Code: src/lib/phoenix-crm/server/fake-location-attempts.ts. A refusal from before this day has no number and is never
--   counted, because the person was never warned (production held none on the day this was written).
--
-- ROLLBACK:
--   drop index if exists public.user_error_screens_refused_reading_idx;
--   alter table public.user_error_screens drop column refused_reading_id;
--   drop index if exists public.phoenix_crm_refused_readings_told_idx;
--   alter table public.phoenix_crm_refused_readings drop constraint phoenix_crm_refused_readings_fake_attempt_check;
--   alter table public.phoenix_crm_refused_readings drop column fake_attempt, drop column fake_told_hr_ids, drop column fake_details;
--   Additive in full. Production has NO point-in-time recovery: 7 daily backups are the whole recovery story.
--   This writes no rows and deletes nothing.

begin;
set local lock_timeout = '5s';

alter table public.phoenix_crm_refused_readings add column if not exists fake_attempt integer;
alter table public.phoenix_crm_refused_readings add column if not exists fake_told_hr_ids text[];
alter table public.phoenix_crm_refused_readings add column if not exists fake_details jsonb;

comment on column public.phoenix_crm_refused_readings.fake_attempt is
  'For reason fake_location: which try of this person this is, counted since 26 December 2026 and never started again. Null when it could not be counted, or from before the warning.';
comment on column public.phoenix_crm_refused_readings.fake_told_hr_ids is
  'For reason fake_location: the managers told about this try (upper-case HR ids). HR is told about every one and is not listed. The Suspicious report shows a manager only the rows that name them.';
comment on column public.phoenix_crm_refused_readings.fake_details is
  'For reason fake_location: every detail the notice said, as [{label, value}], written after the reply has gone.';

alter table public.phoenix_crm_refused_readings
  drop constraint if exists phoenix_crm_refused_readings_fake_attempt_check;
alter table public.phoenix_crm_refused_readings
  add constraint phoenix_crm_refused_readings_fake_attempt_check check (
    case
      when reason = 'fake_location'::text then fake_attempt is null or fake_attempt >= 1
      else fake_attempt is null and fake_told_hr_ids is null and fake_details is null
    end
  );

create index if not exists phoenix_crm_refused_readings_told_idx
  on public.phoenix_crm_refused_readings using gin (fake_told_hr_ids)
  where reason = 'fake_location';

alter table public.user_error_screens add column if not exists refused_reading_id uuid
  references public.phoenix_crm_refused_readings (id) on delete set null;
comment on column public.user_error_screens.refused_reading_id is
  'The blocked fake location this picture shows, when it is one (owner, 26 December 2026). Such a picture is evidence: the nightly 90-day removal leaves it.';
create index if not exists user_error_screens_refused_reading_idx
  on public.user_error_screens (refused_reading_id)
  where refused_reading_id is not null;

notify pgrst, 'reload schema';

commit;
