-- service_key_fingerprints
--
-- WHAT THIS CHANGES:
--   public.service_key_fingerprints — two rows, one for the website and one for the background worker: when that
--     process started, a short fingerprint of each key it started with, and the fingerprints the owner was last
--     told about.
--
-- WHY:
--   "Tell me when a saved key is in use" (owner, 25 Dec 2026). A key saved on Railway reaches the two services one
--   by one, minutes later, and a restart can fail while the old copy keeps answering. Each process writes its own
--   row when it starts; the worker compares the two and sends one Telegram.
--
-- NO KEY IS STORED HERE. A fingerprint is eight characters of an HMAC under PHOENIX_AUTH_SECRET, which is only on
--   the servers: enough to see that a key changed, and useless to anybody who holds this table. Service role only.
--
-- ROLLBACK
--   drop table if exists public.service_key_fingerprints;  -- SAFE: rebuilt by the next start of each service
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Nothing here is destructive or bulk: one new empty table.

begin;

create table if not exists public.service_key_fingerprints (
  service text primary key check (service in ('website', 'worker')),
  started_at timestamptz not null,
  fingerprints jsonb not null check (jsonb_typeof(fingerprints) = 'object'),
  -- Null until the worker has learnt this service once. From then on, what the owner was last told about.
  announced jsonb check (announced is null or jsonb_typeof(announced) = 'object'),
  recorded_at timestamptz not null default now()
);

comment on table public.service_key_fingerprints is
  'One row per service (website, worker): when its process started, a short HMAC fingerprint of each key it started with, and the fingerprints the owner was last told about. Never a key. Read by src/lib/observability/saved-key-notice.ts; service_role only.';

alter table public.service_key_fingerprints enable row level security;
revoke all on table public.service_key_fingerprints from public, anon, authenticated;
grant select, insert, update on table public.service_key_fingerprints to service_role;

commit;
