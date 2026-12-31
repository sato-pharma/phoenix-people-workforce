-- phoenix_crm_lock
--
-- WHAT THIS CHANGES:
--   1. One new table, phoenix_crm_lock_keys: the one fingerprint or face key that opens Phoenix CRM for each rep.
--   2. phoenix_crm_settings gains three columns: lock_mode ('off' until it is switched on), lock_named_hr_ids (who it is
--      on for while the mode is 'named') and lock_exempt_hr_ids (who opens without it, by the administrator's word).
--   3. phoenix_crm_account_phones gains lock_asked_at, the moment a phone asked to be let in, and its source may be 'lock'.
--   4. app_auth_webauthn_challenges accepts two more purposes, crm_lock_setup and crm_lock_open.
--   No existing row is changed. With lock_mode 'off', which is the default, nothing anywhere behaves differently.
--
-- WHY:
--   Owner, 26 December 2026, after nine visits of five accounts were saved from other people's phones, every one signed in
--   with the account's own password: the sign-in stays as it is, "but Phoenix CRM opens with the fingerprint or the face",
--   every 3 hours, and "only one fingerprint is approved". A password can be told to a colleague; this key cannot be used
--   on another phone without the administrator's word.
--   The table holds no fingerprint and no face: the phone keeps the private half of the key and Phoenix the public half.
--
-- ROLLBACK:
--   update public.phoenix_crm_settings set lock_mode = 'off' where id = 1;  -- enough by itself to open the CRM to all
--   Before anything below, put the release before this one back: a running release reads these columns on every CRM page.
--   drop table if exists public.phoenix_crm_lock_keys;
--   alter table public.phoenix_crm_settings drop column lock_mode, drop column lock_named_hr_ids, drop column lock_exempt_hr_ids;
--   alter table public.phoenix_crm_account_phones drop column lock_asked_at;
--   The two widened checks may stay. Production has NO point-in-time recovery: 7 daily backups are the whole recovery story.
--   This writes no rows and deletes nothing.

begin;
set local lock_timeout = '5s';

create table if not exists public.phoenix_crm_lock_keys (
  id uuid primary key default gen_random_uuid(),
  login_id text not null,
  hr_id text not null,
  -- base64url of the key's own id. Unique: it is how an answer from a phone finds its row.
  credential_id text not null unique,
  -- base64url of the public half. Public by definition: reading it opens nothing.
  public_key text not null,
  sign_count bigint not null default 0,
  -- True when the phone said the key can never leave it. An iPhone's key can be copied to another iPhone, so there the
  -- phone's own number is asked as well.
  device_bound boolean not null,
  -- The browser install it was made on (phoenix_crm_account_phones.install_id).
  install_id text not null,
  user_agent text,
  phone_model text,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  times_used integer not null default 0,
  revoked_at timestamptz,
  revoked_reason text,
  constraint phoenix_crm_lock_keys_hr_id_check check (hr_id = upper(hr_id) and hr_id <> ''),
  constraint phoenix_crm_lock_keys_sign_count_check check (sign_count >= 0)
);

comment on table public.phoenix_crm_lock_keys is
  'The one fingerprint or face key that opens Phoenix CRM for each rep (owner, 26 December 2026). Holds no fingerprint and no face: the phone keeps the private half. An old key is revoked, never deleted.';

-- One key a person at a time: "only one fingerprint is approved".
create unique index if not exists phoenix_crm_lock_keys_one_live_idx on public.phoenix_crm_lock_keys (hr_id) where revoked_at is null;

alter table public.phoenix_crm_lock_keys enable row level security;
create policy phoenix_crm_lock_keys_service_role
  on public.phoenix_crm_lock_keys for all to service_role using (true) with check (true);
revoke all on table public.phoenix_crm_lock_keys from public, anon, authenticated;
grant all on table public.phoenix_crm_lock_keys to service_role;

alter table public.phoenix_crm_settings add column if not exists lock_mode text not null default 'off';
alter table public.phoenix_crm_settings add column if not exists lock_named_hr_ids text[] not null default '{}';
alter table public.phoenix_crm_settings add column if not exists lock_exempt_hr_ids text[] not null default '{}';
alter table public.phoenix_crm_settings drop constraint if exists phoenix_crm_settings_lock_mode_check;
alter table public.phoenix_crm_settings add constraint phoenix_crm_settings_lock_mode_check check (lock_mode in ('off', 'named', 'everyone'));

comment on column public.phoenix_crm_settings.lock_mode is
  'Whether Phoenix CRM opens with a fingerprint or a face: off, named (only lock_named_hr_ids) or everyone who holds a territory.';
comment on column public.phoenix_crm_settings.lock_exempt_hr_ids is
  'Who opens Phoenix CRM without a fingerprint, each let in by the administrator by name.';

alter table public.phoenix_crm_account_phones add column if not exists lock_asked_at timestamptz;
comment on column public.phoenix_crm_account_phones.lock_asked_at is
  'When this phone last asked to open Phoenix CRM for this person. It waits for the administrator until decided_at is later.';
alter table public.phoenix_crm_account_phones drop constraint if exists phoenix_crm_account_phones_source_check;
alter table public.phoenix_crm_account_phones add constraint phoenix_crm_account_phones_source_check
  check (source in ('history', 'first_phone', 'visit', 'administrator', 'lock'));

alter table public.app_auth_webauthn_challenges drop constraint if exists app_auth_webauthn_challenges_purpose_check;
alter table public.app_auth_webauthn_challenges add constraint app_auth_webauthn_challenges_purpose_check
  check (purpose in ('registration', 'authentication', 'crm_lock_setup', 'crm_lock_open'));

notify pgrst, 'reload schema';

commit;
