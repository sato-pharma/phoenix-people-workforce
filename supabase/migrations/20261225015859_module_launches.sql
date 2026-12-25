-- module_launches
--
-- WHAT THIS CHANGES: one new table, public.module_launches: every page the sidebars offer, once, and
--   the moment a page that was not there before went live. No existing table, row or function changes.
-- WHY: the owner, 25 Dec 2026: when a new module is built the bell says it is live and links to it, and
--   the sidebar marks it "New" for 72 hours. The 72 hours start when the page is first served in
--   production, which no file in the repository can know: a merge can wait for days.
--   live_at IS NULL means the page was already there when Phoenix started counting (or moved address),
--   so it is never announced. src/lib/navigation/module-launch-store.ts writes it; nothing else does.
-- ROLLBACK: drop table public.module_launches;  (nothing refers to it; the sidebar then marks nothing)

begin;

create table if not exists public.module_launches (
  nav_key text primary key check (nav_key like '/%'),
  label text not null,
  live_at timestamptz,
  recorded_at timestamptz not null default now()
);

comment on table public.module_launches is
  'Every page the sidebars offer. live_at = when a new page was first served in production (the bell notice and the New sign read it); null = it was already there.';

create index if not exists module_launches_live_at_idx on public.module_launches (live_at) where live_at is not null;

alter table public.module_launches enable row level security;
revoke all on table public.module_launches from public, anon, authenticated;
grant select, insert, update, delete on table public.module_launches to service_role;

commit;
