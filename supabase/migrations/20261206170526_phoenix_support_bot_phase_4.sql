-- phoenix_support_bot_phase_4
--
-- WHAT THIS CHANGES: the store for Phase 4 of Phoenix Support (the employees' Telegram help desk) — two new
-- tables. No existing table is altered and no row anywhere is changed.
--
-- WHY: owner, 6 Dec 2026 — "CONTINUE", after the list of what was still missing named Phase 4 as the only
-- phase left; and his answer the same day to "which details on a person's record may the bot change after
-- your Approve": "Mobile and home address". Phase 4 of the plan (docs/phoenix-support.md) is "Claude fixes":
-- wrong data shown old beside new with Approve or Reject and Undo for 24 hours, and a real bug handed to a
-- Claude session that opens a pull request.
--
--   support_bot_fixes            one row each time a person asked the bot to correct a detail on their OWN
--                                record. It waits for the owner ("proposed"); his tap makes it "approved"
--                                (the record is changed by the app's own employee save) or "rejected"; an
--                                approved one can be "undone" until `undo_until`. `old_value` and
--                                `new_value` hold the detail itself and are WIPED (set to null) as soon as
--                                the change can no longer be undone — a rejected or undone change at once,
--                                an approved one when its 24 hours have passed. What stays is which detail,
--                                whose, who decided and when. At most one waiting row per person and detail.
--   support_bot_fix_sessions     one row each time the owner asked Claude to look at a ticket or at a
--                                failing screen: claimed before the session is started, so one ticket never
--                                starts two, then the session's own address. Holds no employee's words.
--
-- WHO CAN READ THIS: nobody but the service role, exactly like the fourteen tables before them. RLS on with a
-- service_role policy; public, anon and authenticated hold no privilege.
--
-- RETENTION IS NOT IN THIS FILE, ON PURPOSE (.claude/rules/database.md, "Retention"): a table joins
-- `phx_prune_retention()` only on the owner's word for that table. The values in `support_bot_fixes` are
-- wiped by the bot's own watch job, which is a rule of this module and not the retention prune.
--
-- ROLLBACK: drop table support_bot_fix_sessions; drop table support_bot_fixes. Nothing else depends on them.
-- A change already approved stays on the employee's record: dropping the table does not reverse it.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- This migration only CREATES; nothing destructive or bulk runs when it is applied.

begin;

-- ── A detail on somebody's own record, asked to be corrected ──

create table if not exists public.support_bot_fixes (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid references public.support_bot_conversations (id) on delete set null,
  hr_id text not null check (length(btrim(hr_id)) between 1 and 40),
  chat_id text check (chat_id is null or chat_id ~ '^[0-9]{1,20}$'),
  person_name text check (person_name is null or length(person_name) <= 200),
  -- The language the person was writing in, so the answer reaches them in it.
  language text not null default 'en' check (language in ('en', 'ar')),
  -- Which detail. A new one is the owner's decision, then a new value here.
  field text not null check (field in ('mobile_number', 'home_address')),
  -- The detail as the record held it, and as the person asked for it. Wiped once it cannot be undone.
  old_value jsonb,
  new_value jsonb,
  status text not null default 'proposed' check (status in ('proposed', 'approved', 'rejected', 'undone')),
  decided_by_hr_id text check (decided_by_hr_id is null or length(btrim(decided_by_hr_id)) between 1 and 40),
  decided_at timestamptz,
  -- Set when approved: the last moment the change can be reversed.
  undo_until timestamptz,
  undone_at timestamptz,
  undone_by_hr_id text check (undone_by_hr_id is null or length(btrim(undone_by_hr_id)) between 1 and 40),
  values_wiped_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint support_bot_fixes_values_fit check (
    (old_value is null or pg_column_size(old_value) <= 4000) and (new_value is null or pg_column_size(new_value) <= 4000)
  )
);

comment on table public.support_bot_fixes is
  'Phoenix Support: a correction a person asked for on their own record (mobile number or home address). Changed only on the owner''s Approve, reversible for 24 hours; the values are wiped once it cannot be undone. Service role only.';

create unique index if not exists support_bot_fixes_one_waiting_per_detail_key
  on public.support_bot_fixes (hr_id, field)
  where status = 'proposed';
create index if not exists support_bot_fixes_conversation_id_fk_idx
  on public.support_bot_fixes (conversation_id);
create index if not exists support_bot_fixes_recent_idx
  on public.support_bot_fixes (created_at desc);
create index if not exists support_bot_fixes_to_wipe_idx
  on public.support_bot_fixes (undo_until)
  where values_wiped_at is null;

-- ── A Claude session the owner started from a ticket or a failing screen ──

create table if not exists public.support_bot_fix_sessions (
  id uuid primary key default gen_random_uuid(),
  -- What it was started from: exactly one of the two when the row is written.
  conversation_id uuid references public.support_bot_conversations (id) on delete set null,
  outage_id uuid references public.support_bot_outages (id) on delete set null,
  -- claimed = about to be started · started = Claude answered with a session · failed = it did not start.
  status text not null check (status in ('claimed', 'started', 'failed')),
  session_id text check (session_id is null or length(session_id) <= 200),
  session_url text check (session_url is null or (length(session_url) <= 400 and session_url ~ '^https://claude\.ai/')),
  -- Why it did not start, as a short code. Never the answer's body.
  fail_code text check (fail_code is null or length(fail_code) <= 80),
  started_by_hr_id text check (started_by_hr_id is null or length(btrim(started_by_hr_id)) between 1 and 40),
  created_at timestamptz not null default now(),
  started_at timestamptz
);

comment on table public.support_bot_fix_sessions is
  'Phoenix Support: a Claude session the owner started from a ticket or a failing screen, claimed before it is started so one ticket never starts two. Holds the session''s address, never an employee''s words. Service role only.';

create unique index if not exists support_bot_fix_sessions_one_per_ticket_key
  on public.support_bot_fix_sessions (conversation_id)
  where conversation_id is not null and status in ('claimed', 'started');
create unique index if not exists support_bot_fix_sessions_one_per_outage_key
  on public.support_bot_fix_sessions (outage_id)
  where outage_id is not null and status in ('claimed', 'started');
create index if not exists support_bot_fix_sessions_outage_id_fk_idx
  on public.support_bot_fix_sessions (outage_id);
create index if not exists support_bot_fix_sessions_conversation_id_fk_idx
  on public.support_bot_fix_sessions (conversation_id);
create index if not exists support_bot_fix_sessions_recent_idx
  on public.support_bot_fix_sessions (created_at desc);

-- ── Service role only ──

alter table public.support_bot_fixes enable row level security;
alter table public.support_bot_fix_sessions enable row level security;

drop policy if exists phx_support_bot_fixes_service_role on public.support_bot_fixes;
create policy phx_support_bot_fixes_service_role on public.support_bot_fixes
  for all to service_role using (true) with check (true);
drop policy if exists phx_support_bot_fix_sessions_service_role on public.support_bot_fix_sessions;
create policy phx_support_bot_fix_sessions_service_role on public.support_bot_fix_sessions
  for all to service_role using (true) with check (true);

revoke all on table public.support_bot_fixes from public, anon, authenticated;
revoke all on table public.support_bot_fix_sessions from public, anon, authenticated;
grant all on table public.support_bot_fixes to service_role;
grant all on table public.support_bot_fix_sessions to service_role;

commit;
