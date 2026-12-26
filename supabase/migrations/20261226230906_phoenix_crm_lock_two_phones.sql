-- phoenix_crm_lock_two_phones
--
-- WHAT THIS CHANGES:
--   1. phoenix_crm_lock_keys gains slot (1 or 2). Every key on file is slot 1, which is also the default.
--   2. The rule "one live key a person" becomes "one live key a person in each place", so a person can hold at most two.
--      Only the app fills place 2, and only for somebody on the new list below; everybody else keeps one key.
--   3. phoenix_crm_settings gains lock_two_phones_hr_ids: whom the administrator allowed a fingerprint on two phones. Empty.
--   No key, phone or setting on file changes, and the release running now goes on exactly as before.
--
-- WHY:
--   Owner, 26 December 2026, about one rep who works with two iPhones: "make [them] 2 fingerprints", then, asked, "Allow both
--   iPhones". His "only one fingerprint is approved" of the same day stands for everybody else.
--
-- ROLLBACK:
--   Put the release before this one back first: a running release reads both columns on every opening.
--   update public.phoenix_crm_lock_keys set revoked_at = now(), revoked_reason = 'one_phone_again' where slot = 2 and revoked_at is null;
--   create unique index phoenix_crm_lock_keys_one_live_idx on public.phoenix_crm_lock_keys (hr_id) where revoked_at is null;
--   drop index public.phoenix_crm_lock_keys_one_live_per_slot_idx;
--   alter table public.phoenix_crm_lock_keys drop column slot;
--   alter table public.phoenix_crm_settings drop column lock_two_phones_hr_ids;
--   This writes no rows and deletes nothing. Production has NO point-in-time recovery: 7 daily backups are the whole story.

begin;
set local lock_timeout = '5s';

alter table public.phoenix_crm_lock_keys add column if not exists slot smallint not null default 1;
alter table public.phoenix_crm_lock_keys drop constraint if exists phoenix_crm_lock_keys_slot_check;
alter table public.phoenix_crm_lock_keys add constraint phoenix_crm_lock_keys_slot_check check (slot in (1, 2));
comment on column public.phoenix_crm_lock_keys.slot is
  'Place 1, or place 2 for a person allowed a fingerprint on two phones (phoenix_crm_settings.lock_two_phones_hr_ids).';

-- The new rule first, then the old one goes, so there is never a moment without one.
create unique index if not exists phoenix_crm_lock_keys_one_live_per_slot_idx on public.phoenix_crm_lock_keys (hr_id, slot) where revoked_at is null;
drop index if exists public.phoenix_crm_lock_keys_one_live_idx;

alter table public.phoenix_crm_settings add column if not exists lock_two_phones_hr_ids text[] not null default '{}';
comment on column public.phoenix_crm_settings.lock_two_phones_hr_ids is
  'Who may hold a fingerprint on each of two phones, each named by the administrator. Everybody else holds one.';

notify pgrst, 'reload schema';

commit;
