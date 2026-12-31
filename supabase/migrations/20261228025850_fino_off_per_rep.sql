-- fino_off_per_rep
--
-- WHAT THIS CHANGES: two new columns on fino_people. `off_since` is set while the Super Admin has Fino switched off for
--   that medical rep, and null while he is on; `off_by` is the HR ID of whoever switched him off. No row changes, so he
--   stays on for everybody.
-- WHY: the owner, 28 Dec 2026: "make in the admin page an option of a toggle per rep to be able to turn off fino for a
--   rep and back turn it on anytime".
-- ROLLBACK:
--   alter table public.fino_people drop column if exists off_since, drop column if exists off_by;
--   -- turns him back on for every rep; take the release that reads the columns back first
--
-- VERIFY:
--   select column_name from information_schema.columns where table_name = 'fino_people' and column_name like 'off\_%';
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.

begin;

set local lock_timeout = '5s';

alter table public.fino_people
  add column if not exists off_since timestamptz,
  add column if not exists off_by text;

commit;
