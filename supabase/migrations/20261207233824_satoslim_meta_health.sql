-- satoslim_meta_health
--
-- WHAT THIS CHANGES: one new table, public.satoslim_meta_health, holding ONE row (id = 1): the last thing Phoenix
--   read from Meta about Satoslim's three ad accounts (each account's status and disable reason, the ads Meta holds
--   as rejected with Meta's own feedback text) and the follower counts of the Satoslim page and Instagram account.
--   Nothing existing is touched.
-- WHY: the owner (7 Dec 2026) approved a "Meta account health" check after Meta restricted one Satoslim ad account
--   and rejected ads on the other two. An hourly job (/api/cron/satoslim-meta-health) reads Meta with a read-only
--   token and tells him by Telegram only when something CHANGES, so it needs to remember what it saw last:
--     snapshot        the last known reading, per account, with when each part was read and why a newer read failed.
--     connection      never (no reading has answered yet) | ok | refused (Meta turned the token away).
--     pending_alerts  changes Telegram has not taken yet, so a change is never lost to a failed send.
--   The Satoslim dashboard reads this row; it never calls Meta while a page is loading.
--   No token, and nothing about a buyer, is ever stored here.
-- ROLLBACK: drop table public.satoslim_meta_health;   (new; the next hourly run reads everything again)
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Nothing destructive: one new table and its one seed row.

begin;

create table if not exists public.satoslim_meta_health (
  id                smallint primary key default 1 check (id = 1),
  snapshot          jsonb,
  connection        text not null default 'never' check (connection in ('never', 'ok', 'refused')),
  connection_detail text,
  pending_alerts    jsonb not null default '[]'::jsonb,
  last_run_at       timestamptz,
  last_read_at      timestamptz,
  last_change_at    timestamptz,
  last_alert_at     timestamptz
);

comment on table public.satoslim_meta_health is
  'One row: the last reading of Satoslim''s Meta ad accounts, rejected ads and follower counts, kept by the hourly /api/cron/satoslim-meta-health so it can tell what changed. Read by the Satoslim dashboard. Holds no token and no buyer data.';
comment on column public.satoslim_meta_health.snapshot is
  'The last known reading. Null until Meta has been read once. A part whose newest read failed keeps its last value, the time it was read and the reason.';
comment on column public.satoslim_meta_health.connection is
  'never = no reading has answered yet; ok = Meta answers; refused = Meta turned the token away.';
comment on column public.satoslim_meta_health.pending_alerts is
  'Changes not yet delivered to the Super Admin''s Telegram: [{key, at, text}]. Emptied once Telegram takes them.';
comment on column public.satoslim_meta_health.last_read_at is
  'The last time at least one reading was answered by Meta. last_run_at moves on every run, answered or not.';

insert into public.satoslim_meta_health (id) values (1) on conflict (id) do nothing;

alter table public.satoslim_meta_health enable row level security;

revoke all on table public.satoslim_meta_health from anon, authenticated;
grant all on table public.satoslim_meta_health to service_role;

commit;
