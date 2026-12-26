-- phoenix_crm_lock_opened_in
--
-- WHAT THIS CHANGES:
--   phoenix_crm_lock_keys gains opened_sid: the sign-in (app_sessions.id) that last opened Phoenix CRM with this key.
--   The table is empty and the lock is off, so nothing behaves differently.
--
-- WHY:
--   Owner, 26 December 2026: "only one fingerprint is approved". When he answers "Not their phone", the key stops at once,
--   but the sign-in that had opened Phoenix CRM on that phone could have gone on saving for the rest of the day. The answer
--   ends that sign-in too, so it has to be known which one it was.
--
-- ROLLBACK:
--   alter table public.phoenix_crm_lock_keys drop column opened_sid;  -- only once no release that names it is running
--   This writes no rows and deletes nothing.

begin;
set local lock_timeout = '5s';

alter table public.phoenix_crm_lock_keys add column if not exists opened_sid text;

comment on column public.phoenix_crm_lock_keys.opened_sid is
  'The sign-in that last opened Phoenix CRM with this key. It ends with the key when the administrator says the phone is not theirs.';

notify pgrst, 'reload schema';

commit;
