-- rep_development_settings
--
-- WHAT THIS CHANGES:
--   One new table holding ONE row: the rules of Rep Development that the Training Manager and the
--   Super Admin change on its Settings tab. `rules` is one JSON object, read and written whole by
--   src/lib/coaching/rep-development/settings.ts (normalizeRepDevelopmentSettings):
--     coachingOverdueDays   days without a field coaching visit before a Medical Rep is overdue
--     reminders             which channels a reminder travels on (bell, Telegram, email), and
--                           whether the weekly list goes out
--     focusProducts         per line: the focus product codes and their target share of sales value
--     pharmacyCallsPerDay   the pharmacy visits a working day asks for
--   A key that is absent takes the code's default, so the seeded row is an empty object. Nothing
--   existing is changed.
-- WHY: the owner, 9 Dec 2026, asked how many days make a coaching visit overdue: "make a settings
--   tab to control such rules"; asked about the appraisal KPIs with no measure: "setting page for
--   administrator and Salma".
-- ROLLBACK:
--   drop table public.rep_development_settings;
--   (additive only — the rollback loses the saved rules, and the code's defaults apply again.)
--
-- VERIFY:
--   select relname, relrowsecurity from pg_class where relname = 'rep_development_settings';
--   select id, rules from public.rep_development_settings;                       -- one row, id 1
--   select grantee, privilege_type from information_schema.role_table_grants
--    where table_name = 'rep_development_settings' and grantee in ('anon','authenticated');   -- no rows
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

begin;

set local lock_timeout = '5s';

create table if not exists public.rep_development_settings (
  id integer primary key default 1,
  rules jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by text,
  constraint rep_development_settings_one_row check (id = 1),
  constraint rep_development_settings_rules_object check (jsonb_typeof(rules) = 'object')
);

comment on table public.rep_development_settings is
  'Rep Development: the one row of rules its Settings tab holds (overdue days, reminder channels, the focus products and pharmacy measures of the appraisal). Read and written whole by the app.';

insert into public.rep_development_settings (id) values (1) on conflict (id) do nothing;

-- Service role only: every read and write goes through the app, which asks who may change it.
alter table public.rep_development_settings enable row level security;

drop policy if exists rep_development_settings_service_role on public.rep_development_settings;
create policy rep_development_settings_service_role on public.rep_development_settings
  for all to service_role using (true) with check (true);

revoke all on table public.rep_development_settings from public, anon, authenticated;
grant all on table public.rep_development_settings to service_role;

notify pgrst, 'reload schema';

commit;
