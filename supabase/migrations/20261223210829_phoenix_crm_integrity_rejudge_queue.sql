-- phoenix_crm_integrity_rejudge_queue
--
-- WHAT THIS CHANGES:
--   One new table, phoenix_crm_integrity_rejudge: a capture (a visit or a place) the silent location
--   detectors could not judge in full, because a read of its history failed. It holds what the judgement
--   needs to run again — the capture's own reading, never a verdict — and how many times it has been tried.
--
-- WHY (owner, 23 Dec 2026: "prepare the stored queue version"):
--   A history read that failed is an empty history to the detectors, so the capture passed clean without
--   having been checked. The judgement already asks three times within a few seconds; a capture still short
--   after that was only logged. It is now queued here, and the hourly Phoenix CRM pass judges it again and
--   removes the row once every read answers.
--
--   Nothing shows this table to anybody. It is housekeeping behind the Super Admin's Location Integrity
--   board: a row is not a flag, not a case and not a count.
--
-- ROLLBACK:
--   drop table if exists public.phoenix_crm_integrity_rejudge;  -- SAFE: it holds only captures waiting to be judged again
--   DATA COST: the captures still waiting; each was already judged once on the history that could be read.
--
-- Verification after apply:
--   select relname, relrowsecurity from pg_class where relname = 'phoenix_crm_integrity_rejudge';  -- 1 row, t
--   select grantee, privilege_type from information_schema.role_table_grants
--     where table_name = 'phoenix_crm_integrity_rejudge' and grantee in ('anon', 'authenticated');  -- 0 rows
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- This migration creates one empty table; no existing row is touched.

begin;

set local lock_timeout = '5s';

create table if not exists public.phoenix_crm_integrity_rejudge (
  subject_kind text not null,
  subject_id uuid not null,
  capture jsonb not null,
  attempts integer not null default 0,
  is_test boolean not null default false,
  created_at timestamptz not null default now(),
  last_tried_at timestamptz,
  constraint phoenix_crm_integrity_rejudge_pkey primary key (subject_kind, subject_id),
  constraint phoenix_crm_integrity_rejudge_kind check (subject_kind in ('visit', 'place')),
  constraint phoenix_crm_integrity_rejudge_attempts check (attempts >= 0)
);

comment on table public.phoenix_crm_integrity_rejudge is
  'A Phoenix CRM capture whose location-integrity judgement ran on a history that could not be read in full (owner, 23 Dec 2026). The hourly pass judges it again and deletes the row. Written by the service role only; never shown.';

create index if not exists phoenix_crm_integrity_rejudge_waiting_idx
  on public.phoenix_crm_integrity_rejudge (attempts, created_at);

alter table public.phoenix_crm_integrity_rejudge enable row level security;
create policy phoenix_crm_integrity_rejudge_service_role
  on public.phoenix_crm_integrity_rejudge for all to service_role using (true) with check (true);

revoke all on table public.phoenix_crm_integrity_rejudge from public, anon, authenticated;
grant all on table public.phoenix_crm_integrity_rejudge to service_role;

notify pgrst, 'reload schema';

commit;
