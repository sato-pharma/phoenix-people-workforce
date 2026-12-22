-- AEGIS inside Phoenix: the one row that says how the link to AEGIS is doing (22 Dec 2026).
--
-- WHY. Every five minutes Phoenix asks AEGIS (the company's separate quality system) for the short
-- messages it prepared for people, and shows them in the bell and on the phone. Two things have to be
-- remembered between one asking and the next: since when AEGIS has not answered and who was told of it,
-- so that a person is told once and told again when it is back; and whom AEGIS said it is open to, so the
-- page /aegis knows whether to offer "choose your password". Nothing else is kept: no message, no record,
-- no document of AEGIS is in this row. The messages themselves are ordinary notification_events.
--
-- SAFE IN BOTH ORDERS. The code treats a missing table as "nothing known yet": messages still go, nobody
-- is told that AEGIS is down, and the page offers no password. Applying this before the code ships
-- creates one empty table that nothing reads.
--
-- Production has NO point-in-time recovery: 7 daily backups are the whole recovery story.
-- This migration creates one new table. It changes no existing data.

begin;
set local lock_timeout = '5s';

create table if not exists public.aegis_link (
  id             smallint primary key default 1 check (id = 1),
  -- When AEGIS last answered in the agreed shape.
  last_answer_at timestamptz,
  -- Since when it has not, and in which way. Null while it answers.
  down_since     timestamptz,
  down_why       text,
  -- The HR ids told that it is down, in the order they were told; they are told when it is back.
  told           jsonb not null default '[]'::jsonb check (jsonb_typeof(told) = 'array'),
  -- Whom AEGIS says it is open to from here: [{ hrId, signsIn, mayChoose }].
  people         jsonb not null default '[]'::jsonb check (jsonb_typeof(people) = 'array'),
  -- The HR ids of the administrators of AEGIS, first the one to tell first.
  admins         jsonb not null default '[]'::jsonb check (jsonb_typeof(admins) = 'array'),
  updated_at     timestamptz not null default now()
);

alter table public.aegis_link enable row level security;

-- Service role only: the drain writes it and the server reads it. Nothing in a browser touches it.
drop policy if exists phx_aegis_link_service_role on public.aegis_link;
create policy phx_aegis_link_service_role
  on public.aegis_link
  for all
  to service_role
  using (true)
  with check (true);

revoke all on public.aegis_link from anon, authenticated;
grant select, insert, update on public.aegis_link to service_role;

comment on table public.aegis_link is
  'One row: how the link to AEGIS (the separate quality system) is doing. Last answer, down since and who was told, whom AEGIS is open to from Phoenix, and its administrators. No message and no record of AEGIS is kept here.';

commit;
