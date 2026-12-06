-- phoenix_support_bot_phase_3
--
-- WHAT THIS CHANGES: the store for Phase 3 of Phoenix Support (the employees' Telegram help desk) — three
-- new tables and one read-only function. No existing table is altered and no row anywhere is changed.
--
-- WHY: owner, 6 Dec 2026 — "Start Phase 3". Phase 3 of the plan (docs/phoenix-support.md) is "reaching out
-- and learning": an outage notice sent on his one tap, a reminder when a request returned for changes sits
-- untouched, three short guides for a new joiner, a weekly report, and a cost meter with one off-switch.
--
--   support_bot_outages          one row each time a screen failed for several different people inside a
--                                short window. It waits for the owner ("proposed"); his tap makes it
--                                "announced" or "dismissed"; it is "ended" when he says it is fixed or it
--                                runs out. At most one open row per screen. Holds counts, never a person.
--   support_bot_outreach         every message the bot STARTED itself (an outage notice, a reminder, a
--                                guide for a new joiner), claimed by a key before it is sent so nobody is
--                                ever told the same thing twice. Also the small note that a returned
--                                request was first seen. This is what the owner reads as "sent by the bot
--                                on its own".
--   support_bot_ai_usage         one row per AI reading the desk paid for: what it was for, which model
--                                answered, and the token counts. No person, no chat, no text.
--   phx_support_bot_ai_usage_summary(from, to)   the meter's sums over a window, so the screen never pulls
--                                thousands of rows to add them up.
--
-- WHO CAN READ THIS: nobody but the service role, exactly like the eleven Phase 1 and Phase 2 tables. RLS on
-- with a service_role policy; public, anon and authenticated hold no privilege, on the tables or the function.
--
-- RETENTION IS NOT IN THIS FILE, ON PURPOSE (.claude/rules/database.md, "Retention"): a table joins
-- `phx_prune_retention()` only on the owner's word for that table.
--
-- ROLLBACK: drop function phx_support_bot_ai_usage_summary(timestamptz, timestamptz); then drop
-- support_bot_outreach (it points at outages), support_bot_outages and support_bot_ai_usage. Nothing else
-- depends on them.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- This migration only CREATES; nothing destructive or bulk runs when it is applied.

begin;

-- ── A screen that failed for several people at once ──

create table if not exists public.support_bot_outages (
  id uuid primary key default gen_random_uuid(),
  -- The error table's own module key and label for the screen (src/lib/error-monitor/service.ts).
  screen_key text not null check (length(btrim(screen_key)) between 1 and 120),
  screen_label text not null check (length(btrim(screen_label)) between 1 and 120),
  status text not null default 'proposed' check (status in ('proposed', 'announced', 'dismissed', 'ended')),
  people_count integer not null check (people_count >= 0),
  error_count integer not null check (error_count >= 0),
  first_seen_at timestamptz not null,
  last_seen_at timestamptz not null,
  decided_by_hr_id text,
  decided_at timestamptz,
  announced_at timestamptz,
  ended_at timestamptz,
  -- owner = he pressed "It is fixed"; expired = nobody decided in time; quiet = announced, then ran out.
  ended_by text check (ended_by is null or ended_by in ('owner', 'expired', 'quiet')),
  told_count integer not null default 0 check (told_count >= 0),
  created_at timestamptz not null default now()
);

comment on table public.support_bot_outages is
  'Phoenix Support: a screen that failed for several different people in a short window. Proposed to the owner; announced only on his tap. Counts only, never a person. Service role only.';

create unique index if not exists support_bot_outages_one_open_per_screen_key
  on public.support_bot_outages (screen_key)
  where status in ('proposed', 'announced');
create index if not exists support_bot_outages_recent_idx
  on public.support_bot_outages (created_at desc);

-- ── Every message the bot started itself ──

create table if not exists public.support_bot_outreach (
  id uuid primary key default gen_random_uuid(),
  -- What makes this message the same message: nobody is sent one key twice.
  dedupe_key text not null check (length(dedupe_key) between 3 and 240),
  kind text not null check (kind in ('outage', 'outage_over', 'returned_seen', 'returned_reminder', 'joiner_guide')),
  hr_id text check (hr_id is null or length(btrim(hr_id)) between 1 and 40),
  chat_id text check (chat_id is null or chat_id ~ '^[0-9]{1,20}$'),
  person_name text check (person_name is null or length(person_name) <= 200),
  -- What it was about, in a line: the request's title, the guide page, the screen.
  detail text check (detail is null or length(detail) <= 400),
  -- claimed = about to be sent · sent · failed (Telegram refused it) · noted (nothing was sent: a marker).
  status text not null check (status in ('claimed', 'sent', 'failed', 'noted')),
  send_error text check (send_error is null or length(send_error) <= 400),
  outage_id uuid references public.support_bot_outages (id) on delete set null,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  constraint support_bot_outreach_dedupe_key_key unique (dedupe_key)
);

comment on table public.support_bot_outreach is
  'Phoenix Support: every message the bot started itself (outage notice, returned-request reminder, new-joiner guide), claimed by key before sending so nobody is told twice. Service role only.';

create index if not exists support_bot_outreach_outage_id_fk_idx
  on public.support_bot_outreach (outage_id);
create index if not exists support_bot_outreach_recent_idx
  on public.support_bot_outreach (created_at desc);
create index if not exists support_bot_outreach_person_kind_idx
  on public.support_bot_outreach (hr_id, kind);

-- ── What the AI readings cost ──

create table if not exists public.support_bot_ai_usage (
  id bigint generated always as identity primary key,
  purpose text not null check (purpose in ('understanding', 'draft', 'picture', 'voice')),
  provider text check (provider is null or length(provider) <= 40),
  model text check (model is null or length(model) <= 80),
  input_tokens integer check (input_tokens is null or input_tokens >= 0),
  output_tokens integer check (output_tokens is null or output_tokens >= 0),
  created_at timestamptz not null default now()
);

comment on table public.support_bot_ai_usage is
  'Phoenix Support: one row per AI reading the desk paid for — purpose, model and token counts. No person, no chat, no text. Service role only.';

create index if not exists support_bot_ai_usage_recent_idx
  on public.support_bot_ai_usage (created_at desc);

-- ── The meter's sums ──

create or replace function public.phx_support_bot_ai_usage_summary(p_from timestamptz, p_to timestamptz)
returns table (purpose text, provider text, model text, calls bigint, input_tokens bigint, output_tokens bigint)
language sql
stable
set search_path to ''
as $$
  select u.purpose,
         u.provider,
         u.model,
         count(*)::bigint as calls,
         coalesce(sum(u.input_tokens), 0)::bigint as input_tokens,
         coalesce(sum(u.output_tokens), 0)::bigint as output_tokens
  from public.support_bot_ai_usage u
  where u.created_at >= p_from and u.created_at < p_to
  group by u.purpose, u.provider, u.model
$$;

comment on function public.phx_support_bot_ai_usage_summary(timestamptz, timestamptz) is
  'Phoenix Support: AI readings between two moments, added up by purpose and model. Service role only.';

revoke execute on function public.phx_support_bot_ai_usage_summary(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.phx_support_bot_ai_usage_summary(timestamptz, timestamptz) to service_role;

-- ── Service role only ──

alter table public.support_bot_outages enable row level security;
alter table public.support_bot_outreach enable row level security;
alter table public.support_bot_ai_usage enable row level security;

drop policy if exists phx_support_bot_outages_service_role on public.support_bot_outages;
create policy phx_support_bot_outages_service_role on public.support_bot_outages
  for all to service_role using (true) with check (true);
drop policy if exists phx_support_bot_outreach_service_role on public.support_bot_outreach;
create policy phx_support_bot_outreach_service_role on public.support_bot_outreach
  for all to service_role using (true) with check (true);
drop policy if exists phx_support_bot_ai_usage_service_role on public.support_bot_ai_usage;
create policy phx_support_bot_ai_usage_service_role on public.support_bot_ai_usage
  for all to service_role using (true) with check (true);

revoke all on table public.support_bot_outages from public, anon, authenticated;
revoke all on table public.support_bot_outreach from public, anon, authenticated;
revoke all on table public.support_bot_ai_usage from public, anon, authenticated;
grant all on table public.support_bot_outages to service_role;
grant all on table public.support_bot_outreach to service_role;
grant all on table public.support_bot_ai_usage to service_role;

commit;
