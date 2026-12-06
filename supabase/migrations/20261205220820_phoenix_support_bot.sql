-- phoenix_support_bot
--
-- WHAT THIS CHANGES: adds the store of Phoenix Support, the employees' Telegram support desk — seven new
-- tables and one sequence. Nothing existing is altered or read.
--
-- WHY: owner, 5 Dec 2026 — "I want a separate Telegram channel rather than the notification channel…
-- a separate one to be the Phoenix support", where anyone with a problem in Phoenix writes, the bot
-- confirms who they are, keeps asking until it knows the problem, solves it if it can and otherwise
-- "loop it to me, the HR manager Omar Gawish". Phase 1 is the validation helper: that day 47% of the
-- validation reviews decided in the previous 30 days were refusals (745 of 1,570). The account and the
-- four phases: docs/phoenix-support.md.
--
-- A SECOND BOT, DELIBERATELY SEPARATE. Nothing here touches `telegram_connections` or any table of the
-- notification bot; that table is only READ, to recognise a Telegram the person already connected.
--
--   support_bot_identities      which Phoenix person a private Telegram chat belongs to, as the support
--                               desk learned it: from a one-tap link minted inside their own signed-in
--                               Phoenix session, or from the notification bot's connection. One row per
--                               chat. The account is checked again as active on every message.
--   support_bot_help_links      the one-time tokens behind "Get help" in Phoenix. Only the token's hash
--                               is stored; it works once and for fifteen minutes. `context` says which
--                               customer and which step the person was on when they pressed it.
--   support_bot_conversations   one row per ticket. `ticket_number` comes from the sequence and is what
--                               a person quotes ("PS-1001"). `status` is open (the bot is helping),
--                               handed_over (it is the owner's) or closed. At most one OPEN ticket per
--                               chat (partial unique index), so two quick messages cannot open two.
--   support_bot_messages        every message, either way: the person's, the bot's and the owner's.
--                               A voice note's `body` is its transcript. `wording_key` names the fixed
--                               text the bot sent, so a wrong answer can be traced to its wording.
--   support_bot_updates         Telegram's own update number, written before an update is acted on. A
--                               delivery Telegram retries is recognised by it and never answered twice.
--   support_bot_wording         the owner's edits to what the bot says, per key and language. A missing
--                               row means the code's own default — a reset deletes the row.
--   support_bot_settings        the desk's own switches, one row per switch. The first is who is shown
--                               the "Get help" button (nobody, one district manager's team, every rep);
--                               a missing row means nobody, so the button never appears by accident.
--
-- WHO CAN READ THIS: nobody but the service role. RLS on with a service_role policy; public, anon and
-- authenticated hold no privilege on any table or on the sequence. The webhook in front of it refuses
-- every update without its secret; every admin route admits the Super Admin alone, by role.
--
-- RETENTION IS NOT IN THIS FILE, ON PURPOSE. The plan's default is that chats are kept 12 months, but
-- `phx_prune_retention()` is the owner's function and a table joins it only on his word for that table
-- (.claude/rules/database.md, "Retention"). No row here can be 12 months old before December 2027, so
-- nothing is lost by asking him first; the index on last_message_at is what that prune will read.
--
-- ROLLBACK: drop the seven tables (messages before conversations) and the sequence. Nothing else depends
-- on them.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- This migration only CREATES; nothing destructive or bulk runs when it is applied.

begin;

-- ── Who a chat belongs to ──

create table if not exists public.support_bot_identities (
  -- A private chat's number IS the person's Telegram number, the same in every bot.
  chat_id text primary key check (chat_id ~ '^[0-9]{1,20}$'),
  hr_id text not null check (length(btrim(hr_id)) between 1 and 40),
  login_id text,
  linked_via text not null check (linked_via in ('help_link', 'notification_connection')),
  language text check (language in ('en', 'ar')),
  linked_at timestamptz not null default now(),
  last_seen_at timestamptz,
  updated_at timestamptz not null default now()
);

comment on table public.support_bot_identities is
  'Phoenix Support: which Phoenix person a private Telegram chat belongs to. Service role only. The account is re-checked as active on every message.';

create index if not exists support_bot_identities_hr_id_idx
  on public.support_bot_identities (hr_id);

-- ── The one-time tokens behind "Get help" ──

create table if not exists public.support_bot_help_links (
  id uuid primary key default gen_random_uuid(),
  -- sha256 of the token, hex. The token itself is never stored.
  token_hash text not null check (token_hash ~ '^[0-9a-f]{64}$'),
  hr_id text not null check (length(btrim(hr_id)) between 1 and 40),
  login_id text,
  -- Which customer and step the person was on. Only what their own screen showed them.
  context jsonb not null default '{}'::jsonb,
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by_chat_id text,
  created_at timestamptz not null default now(),
  constraint support_bot_help_links_token_hash_key unique (token_hash)
);

comment on table public.support_bot_help_links is
  'Phoenix Support: one-time, fifteen-minute tokens minted in a signed-in Phoenix session, opened in Telegram to connect the person and say what they were doing. Hash only.';

create index if not exists support_bot_help_links_expires_idx
  on public.support_bot_help_links (expires_at);

-- ── Tickets ──

create sequence if not exists public.support_bot_ticket_seq as bigint start with 1001 minvalue 1001;

create table if not exists public.support_bot_conversations (
  id uuid primary key default gen_random_uuid(),
  ticket_number bigint not null default nextval('public.support_bot_ticket_seq'),
  chat_id text not null check (chat_id ~ '^[0-9]{1,20}$'),
  hr_id text not null check (length(btrim(hr_id)) between 1 and 40),
  -- The person's name when the ticket opened, so the list still names them after they leave.
  person_name text,
  status text not null default 'open' check (status in ('open', 'handed_over', 'closed')),
  topic text check (topic in ('validation', 'other')),
  language text not null default 'en' check (language in ('en', 'ar')),
  -- Where the coach is, and the customer, step and reason it was told about.
  context jsonb not null default '{}'::jsonb,
  -- The one line the owner reads in his list.
  summary text,
  handover_reason text,
  handed_over_at timestamptz,
  closed_at timestamptz,
  closed_by text check (closed_by in ('person', 'owner', 'idle')),
  solved boolean,
  unread_for_owner integer not null default 0 check (unread_for_owner >= 0),
  last_message_at timestamptz not null default now(),
  last_message_preview text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint support_bot_conversations_ticket_number_key unique (ticket_number)
);

alter sequence public.support_bot_ticket_seq owned by public.support_bot_conversations.ticket_number;

comment on table public.support_bot_conversations is
  'Phoenix Support: one row per ticket. open = the bot is helping, handed_over = it is the owner''s, closed. Service role only; the Super Admin alone reads it, through the app.';

-- Two quick messages must not open two tickets.
create unique index if not exists support_bot_conversations_one_open_per_chat_idx
  on public.support_bot_conversations (chat_id)
  where status = 'open';
create index if not exists support_bot_conversations_chat_recent_idx
  on public.support_bot_conversations (chat_id, last_message_at desc);
create index if not exists support_bot_conversations_status_recent_idx
  on public.support_bot_conversations (status, last_message_at desc);
create index if not exists support_bot_conversations_hr_id_idx
  on public.support_bot_conversations (hr_id);

-- ── Every message, either way ──

create table if not exists public.support_bot_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.support_bot_conversations (id) on delete cascade,
  direction text not null check (direction in ('in', 'out')),
  author text not null check (author in ('person', 'bot', 'owner')),
  kind text not null check (kind in ('text', 'voice', 'photo', 'tap', 'command')),
  -- What was said. A voice note's transcript; a tap's own label; a picture's caption.
  body text,
  -- What the bot read in a picture the person sent (what it shows, then the words in it). For the owner's
  -- screen and the label step only: it is never sent back to the person.
  picture_text text,
  -- Which fixed wording the bot sent. Null for a person's message and for the owner's own reply.
  wording_key text,
  telegram_message_id text,
  -- For a photo or a voice note, so the owner's screen can fetch it.
  telegram_file_id text,
  send_error text,
  sent_by_hr_id text,
  created_at timestamptz not null default now()
);

-- Staging was given this table before the column existed; production gets it from the statement above.
alter table public.support_bot_messages add column if not exists picture_text text;

comment on table public.support_bot_messages is
  'Phoenix Support: every message of a ticket — the person''s, the bot''s (with the wording key it sent) and the owner''s. Service role only.';

create index if not exists support_bot_messages_thread_idx
  on public.support_bot_messages (conversation_id, created_at);

-- ── Telegram's update numbers, so a retried delivery is answered once ──

create table if not exists public.support_bot_updates (
  update_id bigint primary key,
  received_at timestamptz not null default now()
);

comment on table public.support_bot_updates is
  'Phoenix Support: Telegram update numbers already taken in. A retried delivery is recognised here and dropped.';

create index if not exists support_bot_updates_received_idx
  on public.support_bot_updates (received_at);

-- ── The owner's edits to what the bot says ──

create table if not exists public.support_bot_wording (
  wording_key text not null check (wording_key ~ '^[a-z][a-z0-9_]{1,60}$'),
  language text not null check (language in ('en', 'ar')),
  body_text text not null check (length(btrim(body_text)) between 1 and 3500),
  updated_by_hr_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (wording_key, language)
);

comment on table public.support_bot_wording is
  'Phoenix Support: the owner''s edits to the bot''s fixed wording, per key and language. No row = the code''s default; a reset deletes the row.';

-- ── The desk's own switches ──

create table if not exists public.support_bot_settings (
  setting_key text primary key check (setting_key ~ '^[a-z][a-z0-9_]{1,60}$'),
  value jsonb not null default '{}'::jsonb check (jsonb_typeof(value) = 'object'),
  updated_by_hr_id text,
  updated_at timestamptz not null default now()
);

comment on table public.support_bot_settings is
  'Phoenix Support: the desk''s own switches, one row per switch (help_audience = who is shown the Get help button). No row = the code''s safe default.';

-- ── Service role only ──

alter table public.support_bot_identities enable row level security;
alter table public.support_bot_help_links enable row level security;
alter table public.support_bot_conversations enable row level security;
alter table public.support_bot_messages enable row level security;
alter table public.support_bot_updates enable row level security;
alter table public.support_bot_wording enable row level security;
alter table public.support_bot_settings enable row level security;

drop policy if exists phx_support_bot_identities_service_role on public.support_bot_identities;
create policy phx_support_bot_identities_service_role on public.support_bot_identities
  for all to service_role using (true) with check (true);
drop policy if exists phx_support_bot_help_links_service_role on public.support_bot_help_links;
create policy phx_support_bot_help_links_service_role on public.support_bot_help_links
  for all to service_role using (true) with check (true);
drop policy if exists phx_support_bot_conversations_service_role on public.support_bot_conversations;
create policy phx_support_bot_conversations_service_role on public.support_bot_conversations
  for all to service_role using (true) with check (true);
drop policy if exists phx_support_bot_messages_service_role on public.support_bot_messages;
create policy phx_support_bot_messages_service_role on public.support_bot_messages
  for all to service_role using (true) with check (true);
drop policy if exists phx_support_bot_updates_service_role on public.support_bot_updates;
create policy phx_support_bot_updates_service_role on public.support_bot_updates
  for all to service_role using (true) with check (true);
drop policy if exists phx_support_bot_wording_service_role on public.support_bot_wording;
create policy phx_support_bot_wording_service_role on public.support_bot_wording
  for all to service_role using (true) with check (true);
drop policy if exists phx_support_bot_settings_service_role on public.support_bot_settings;
create policy phx_support_bot_settings_service_role on public.support_bot_settings
  for all to service_role using (true) with check (true);

revoke all on table public.support_bot_identities from public, anon, authenticated;
revoke all on table public.support_bot_help_links from public, anon, authenticated;
revoke all on table public.support_bot_conversations from public, anon, authenticated;
revoke all on table public.support_bot_messages from public, anon, authenticated;
revoke all on table public.support_bot_updates from public, anon, authenticated;
revoke all on table public.support_bot_wording from public, anon, authenticated;
revoke all on table public.support_bot_settings from public, anon, authenticated;
grant all on table public.support_bot_identities to service_role;
grant all on table public.support_bot_help_links to service_role;
grant all on table public.support_bot_conversations to service_role;
grant all on table public.support_bot_messages to service_role;
grant all on table public.support_bot_updates to service_role;
grant all on table public.support_bot_wording to service_role;
grant all on table public.support_bot_settings to service_role;

revoke all on sequence public.support_bot_ticket_seq from public, anon, authenticated;
grant usage, select on sequence public.support_bot_ticket_seq to service_role;

commit;
