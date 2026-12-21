-- admin_telegram_mirror_copies
--
-- WHAT THIS CHANGES:
--   public.admin_telegram_mirror_copies — one row for every email the standing admin's Telegram mirror
--   handles (src/lib/email/admin-telegram-mirror.ts), and one for every email it was told to leave alone:
--     sent         a new Telegram message went to his chat (telegram_message_id is that message)
--     folded       the same email again within ten minutes; the first message was edited instead
--                  (telegram_message_id is the message that was edited, sends how many emails it now stands for)
--     failed       the send never got through (attempts, error)
--     fold_failed  the edit of the first message was refused (error); nothing new was sent
--     skipped      no copy, on purpose: credential (a live code or password), admin_already_on_telegram (a
--                  notice his own Telegram already carried), no_connected_chat (no Telegram connected for him)
--   send_review_id is the email's row in notification_send_reviews, which holds its recipients and text.
--   This table holds no email text at all: the subject, a recipient count, and for a mirrored email a
--   sha256 of its subject and body (the fold key, so repeats group). A credential email gets no digest.
--
-- WHY:
--   Owner, 21 Dec 2026: "Log Telegram copies". Asked what reached his Telegram from the day's targets
--   upload, the only answer was an inference from the email log — the mirror kept no record of what it
--   sent, folded, lost or skipped. This table is that record. About 50-90 emails a day.
--
-- The record can never cost the copy: the app writes it after the Telegram call and swallows a failed insert.
-- No foreign key to notification_send_reviews for the same reason: a log row is never refused.
--
-- ROLLBACK:
--   drop table if exists public.admin_telegram_mirror_copies;  -- SAFE: diagnostic rows only
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Nothing here is destructive or bulk: one new empty table.

begin;

create table if not exists public.admin_telegram_mirror_copies (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  send_review_id uuid,
  subject text not null,
  outcome text not null check (outcome in ('sent', 'folded', 'failed', 'fold_failed', 'skipped')),
  skip_reason text check (skip_reason in ('credential', 'admin_already_on_telegram', 'no_connected_chat')),
  telegram_chat_id text,
  telegram_message_id text,
  sends integer check (sends >= 1),
  attempts integer check (attempts >= 0),
  recipient_count integer not null default 0 check (recipient_count >= 0),
  body_digest text,
  error text,
  -- outcome is NOT NULL and `is not null` is never NULL, so this refuses a skip without a reason and a reason without a skip.
  constraint admin_telegram_mirror_copies_skip_reason_only_on_skip check ((outcome = 'skipped') = (skip_reason is not null))
);

comment on table public.admin_telegram_mirror_copies is
  'One row per email the standing admin''s Telegram mirror handled (sent, folded into an earlier copy, failed, fold_failed) or left alone on purpose (skipped, with skip_reason). send_review_id joins notification_send_reviews for the recipients and text; no email text is kept here. service_role only.';

create index if not exists admin_telegram_mirror_copies_created_at_idx on public.admin_telegram_mirror_copies (created_at desc);
create index if not exists admin_telegram_mirror_copies_send_review_id_idx on public.admin_telegram_mirror_copies (send_review_id);

alter table public.admin_telegram_mirror_copies enable row level security;
revoke all on table public.admin_telegram_mirror_copies from public, anon, authenticated;
grant select, insert on table public.admin_telegram_mirror_copies to service_role;

commit;
