-- phoenix_support_bot_phase_2
--
-- WHAT THIS CHANGES: the store for Phase 2 of Phoenix Support (the employees' Telegram help desk) — four
-- new tables, and one more allowed value on an existing column. No row anywhere is changed or deleted.
--
-- WHY: owner, 6 Dec 2026 — "I want you to continue our plan. We didn't finish yet." Phase 2 of the plan
-- (docs/phoenix-support.md) is "everything else employees ask": a person who cannot open Phoenix proves
-- who they are with a six-digit code emailed to their own work address; the bot answers leave, request,
-- sign-in and payslip questions itself; guide pages the owner approves; one-tap replies for him from his
-- own Telegram; an answer he approves is kept so the same question does not reach him twice.
--
--   support_bot_identities          `linked_via` may now also be 'email_code': the chat was tied to its
--                                   person by a code this desk emailed to that person's work address.
--   support_bot_identity_codes      one row per code sent. Only the code's keyed hash is stored, bound to
--                                   the chat that asked and the account it was sent for; it works once,
--                                   for fifteen minutes, and dies after five wrong tries. A row exists
--                                   only when a real account's mailbox was written to.
--   support_bot_guide_approvals     which guide pages the owner approved, by the digest of the exact text
--                                   he approved, and his own edit of a page when he made one. A page with
--                                   no row, or whose text changed since, is sent to nobody.
--   support_bot_answers             the owner's saved answers: a question in a line and the reply he sent.
--                                   The bot sends one only when the label step is sure it is that question.
--   support_bot_console_messages    which of the bot's messages in the OWNER's own chat stand for which
--                                   ticket, so his "Send", "Edit" and typed reply land on the right one.
--
-- WHO CAN READ THIS: nobody but the service role, exactly like the seven Phase 1 tables. RLS on with a
-- service_role policy; public, anon and authenticated hold no privilege.
--
-- RETENTION IS NOT IN THIS FILE, ON PURPOSE (.claude/rules/database.md, "Retention"): a table joins
-- `phx_prune_retention()` only on the owner's word for that table.
--
-- ROLLBACK: drop the four new tables (console messages and answers before nothing — they only point at
-- conversations), then put the two-value check back on support_bot_identities.linked_via after moving any
-- 'email_code' row to 'help_link'. Nothing else depends on them.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- This migration only CREATES and WIDENS a check; nothing destructive or bulk runs when it is applied.

begin;

-- ── A third way a chat is tied to its person ──

alter table public.support_bot_identities
  drop constraint if exists support_bot_identities_linked_via_check;
alter table public.support_bot_identities
  add constraint support_bot_identities_linked_via_check
  check (linked_via in ('help_link', 'notification_connection', 'email_code'));

-- ── The emailed six-digit code ──

create table if not exists public.support_bot_identity_codes (
  id uuid primary key default gen_random_uuid(),
  chat_id text not null check (chat_id ~ '^[0-9]{1,20}$'),
  hr_id text not null check (length(btrim(hr_id)) between 1 and 40),
  login_id text,
  -- HMAC of the code under the app's own secret, bound to this chat and this account. Never the code.
  code_hash text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 5 check (max_attempts between 1 and 10),
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

comment on table public.support_bot_identity_codes is
  'Phoenix Support: six-digit identity codes emailed to a person''s own work address. Only a keyed hash is stored; one use, fifteen minutes, five tries. Service role only.';

create index if not exists support_bot_identity_codes_chat_recent_idx
  on public.support_bot_identity_codes (chat_id, created_at desc);
create index if not exists support_bot_identity_codes_hr_recent_idx
  on public.support_bot_identity_codes (hr_id, created_at desc);

-- ── The guide pages the owner approved ──

create table if not exists public.support_bot_guide_approvals (
  guide_key text primary key check (guide_key ~ '^[a-z][a-z0-9_]{1,30}$'),
  -- sha256 of the exact titles and bodies he read (src/lib/support-bot/guides.ts, supportGuideFingerprint).
  approved_fingerprint text not null check (approved_fingerprint ~ '^[0-9a-f]{64}$'),
  body_en text check (body_en is null or length(body_en) between 1 and 2800),
  body_ar text check (body_ar is null or length(body_ar) between 1 and 2800),
  approved_by_hr_id text,
  approved_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.support_bot_guide_approvals is
  'Phoenix Support: guide pages the owner approved, by the digest of the text he approved, with his own edit when he made one. No row, or a changed digest, means the page is sent to nobody.';

-- ── The owner's saved answers ──

create table if not exists public.support_bot_answers (
  id uuid primary key default gen_random_uuid(),
  question text not null check (length(btrim(question)) between 3 and 500),
  answer_text text not null check (length(btrim(answer_text)) between 1 and 3000),
  language text not null check (language in ('en', 'ar')),
  source_conversation_id uuid references public.support_bot_conversations (id) on delete set null,
  is_active boolean not null default true,
  times_sent integer not null default 0 check (times_sent >= 0),
  created_by_hr_id text,
  updated_by_hr_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.support_bot_answers is
  'Phoenix Support: answers the owner saved from his own replies. The bot sends one only when the label step is sure a new message asks that question. Service role only.';

create index if not exists support_bot_answers_source_conversation_id_fk_idx
  on public.support_bot_answers (source_conversation_id);
create index if not exists support_bot_answers_active_recent_idx
  on public.support_bot_answers (is_active, updated_at desc);

-- ── The bot's messages in the owner's own chat ──

create table if not exists public.support_bot_console_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.support_bot_conversations (id) on delete cascade,
  chat_id text not null check (chat_id ~ '^[0-9]{1,20}$'),
  telegram_message_id text not null check (telegram_message_id ~ '^[0-9]{1,20}$'),
  -- ticket = a hand-over with its buttons; reply_prompt = "type your reply to this message".
  kind text not null check (kind in ('ticket', 'reply_prompt')),
  created_at timestamptz not null default now(),
  constraint support_bot_console_messages_chat_message_key unique (chat_id, telegram_message_id)
);

comment on table public.support_bot_console_messages is
  'Phoenix Support: which of the bot''s messages in the owner''s (or stand-in''s) own chat stand for which ticket, so a tap or a typed reply lands on the right one. Service role only.';

create index if not exists support_bot_console_messages_conversation_id_fk_idx
  on public.support_bot_console_messages (conversation_id);

-- ── Service role only ──

alter table public.support_bot_identity_codes enable row level security;
alter table public.support_bot_guide_approvals enable row level security;
alter table public.support_bot_answers enable row level security;
alter table public.support_bot_console_messages enable row level security;

drop policy if exists phx_support_bot_identity_codes_service_role on public.support_bot_identity_codes;
create policy phx_support_bot_identity_codes_service_role on public.support_bot_identity_codes
  for all to service_role using (true) with check (true);
drop policy if exists phx_support_bot_guide_approvals_service_role on public.support_bot_guide_approvals;
create policy phx_support_bot_guide_approvals_service_role on public.support_bot_guide_approvals
  for all to service_role using (true) with check (true);
drop policy if exists phx_support_bot_answers_service_role on public.support_bot_answers;
create policy phx_support_bot_answers_service_role on public.support_bot_answers
  for all to service_role using (true) with check (true);
drop policy if exists phx_support_bot_console_messages_service_role on public.support_bot_console_messages;
create policy phx_support_bot_console_messages_service_role on public.support_bot_console_messages
  for all to service_role using (true) with check (true);

revoke all on table public.support_bot_identity_codes from public, anon, authenticated;
revoke all on table public.support_bot_guide_approvals from public, anon, authenticated;
revoke all on table public.support_bot_answers from public, anon, authenticated;
revoke all on table public.support_bot_console_messages from public, anon, authenticated;
grant all on table public.support_bot_identity_codes to service_role;
grant all on table public.support_bot_guide_approvals to service_role;
grant all on table public.support_bot_answers to service_role;
grant all on table public.support_bot_console_messages to service_role;

commit;
