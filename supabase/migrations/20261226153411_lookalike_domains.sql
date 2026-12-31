-- lookalike_domains
--
-- WHAT THIS CHANGES:
--   * public.lookalike_domains: one row per registered web address spelled almost like satopharma.com. Seeded
--     with the ten that existed on 26 December 2026, then filled by the weekly check
--     (src/lib/security/lookalike-watch.ts).
-- WHY: owner, 2026-12-26, "BUILD 210": Phoenix tells him when somebody registers a new one, or when one that
--   was already there becomes able to receive email. The check has to remember which ones it has seen.
-- ROLLBACK: drop table public.lookalike_domains;
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Nothing here is destructive or bulk: one new table with ten rows.

begin;

create table if not exists public.lookalike_domains (
  domain        text primary key,
  -- From the registry of .com and .net; null for an ending whose registry was not asked.
  registered_on date,
  -- When Phoenix first saw it able to receive email; null while it is not.
  mail_since    timestamptz,
  first_seen_at timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  -- When the Super Admin was told; null is still to tell.
  told_at       timestamptz,
  constraint lookalike_domains_domain_check check (domain = lower(domain) and domain like '%.%' and domain <> 'satopharma.com')
);

alter table public.lookalike_domains enable row level security;

-- Service role only: the weekly check reads and writes it from the server.
drop policy if exists phx_lookalike_domains_service_role on public.lookalike_domains;
create policy phx_lookalike_domains_service_role
  on public.lookalike_domains for all to service_role using (true) with check (true);

revoke all on public.lookalike_domains from public, anon, authenticated;
grant select, insert, update, delete on public.lookalike_domains to service_role;

comment on table public.lookalike_domains is
  'Registered web addresses spelled almost like satopharma.com, found by the weekly check (src/lib/security/lookalike-watch.ts). A row says an address exists, never that it is a fraud.';

-- Read on 2026-12-26 from DNS and from the .com registry. The Super Admin knows of these, so they are told.
insert into public.lookalike_domains (domain, registered_on, mail_since, told_at)
values
  ('sagopharma.com',   '2011-07-08', now(), now()),
  ('sitopharma.com',   '2014-06-25', now(), now()),
  ('sayopharma.com',   '2018-05-25', now(), now()),
  ('datopharma.com',   '2019-12-03', null,  now()),
  ('saopharma.com',    '2022-07-23', null,  now()),
  ('satpharma.com',    '2024-04-16', null,  now()),
  ('satopharm.com',    '2025-04-28', null,  now()),
  ('sato-pharma.com',  '2026-02-28', now(), now()),
  ('sotopharma.com',   '2026-08-31', now(), now()),
  ('satopharrma.com',  '2026-11-24', null,  now())
on conflict (domain) do nothing;

do $$
begin
  if (select count(*) from public.lookalike_domains) < 10 then
    raise exception 'the starting list of lookalike addresses was not seeded';
  end if;
end $$;

commit;
