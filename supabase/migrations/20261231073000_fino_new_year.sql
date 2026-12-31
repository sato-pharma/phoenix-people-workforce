-- fino: the day his New Year wish was shown
--
-- WHAT THIS CHANGES: one new, empty column on public.fino_people. No row and no other column is touched.
-- WHY: the owner, 31 Dec 2026: Fino wishes everybody a happy new year, once, the first time they open Phoenix from
--   31 December to 3 January. Without the day it was shown, a second computer would tell it again.
-- ROLLBACK:
--   alter table public.fino_people drop column if exists new_year_seen_on;  -- SAFE: loses only who saw the wish
--
-- VERIFY:
--   select data_type from information_schema.columns where table_name = 'fino_people' and column_name = 'new_year_seen_on';  -- date
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.

begin;

set local lock_timeout = '5s';

alter table public.fino_people add column if not exists new_year_seen_on date;

commit;
