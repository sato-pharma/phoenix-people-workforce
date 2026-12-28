-- daily_deductions_found_days
--
-- WHAT THIS CHANGES: one new table, daily_deductions_found: one row for each check of the Daily Deductions module, holding
--   the days that check found, for the whole company, the last time it was worked out. It is written every morning by
--   /api/cron/deductions-found-days and read for one person at a time. Nothing that exists is touched.
--     It charges nothing and decides nothing: a found day becomes a deduction only when the Super Admin releases it.
--     No amount is kept, only whose day, which check, and the date.
-- WHY: the owner, 28 Dec 2026, on the days the module lists and HR has not decided: "list them for her but tell her the hr
--   hasn't decide yet". The checks take up to 41 seconds, too long to run each time somebody asks Fino.
-- ROLLBACK:
--   drop table if exists public.daily_deductions_found;  -- SAFE: holds only what the next morning works out again
--
-- VERIFY:
--   select relname, relrowsecurity from pg_class where relname = 'daily_deductions_found';  -- one row, t
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.

begin;

set local lock_timeout = '5s';

create table if not exists public.daily_deductions_found (
  connector text primary key,
  range_from date not null,
  -- The last day the check covered: a day is judged only once it has ended.
  range_to date not null,
  -- [{ "who": compact HR ID, "category": the deduction's kind, "dates": ["YYYY-MM-DD", ...], "half": [...] }]
  days jsonb not null default '[]'::jsonb,
  computed_at timestamptz not null default now(),
  constraint daily_deductions_found_range check (range_from <= range_to),
  constraint daily_deductions_found_days check (jsonb_typeof(days) = 'array')
);

alter table public.daily_deductions_found enable row level security;

revoke all on table public.daily_deductions_found from public, anon, authenticated, service_role;
grant select, insert, update on table public.daily_deductions_found to service_role;

commit;
