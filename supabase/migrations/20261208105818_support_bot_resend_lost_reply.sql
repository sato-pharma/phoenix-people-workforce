-- support_bot_resend_lost_reply
--
-- WHAT THIS CHANGES: five columns and one index on public.support_bot_messages, so a reply Telegram did not
--   take can be offered again later by the Phoenix Support watch:
--     resend_payload     the exact text and buttons that were offered to Telegram, and what kind of message
--                        it is. Kept ONLY while the message is still owed, and emptied the moment it is
--                        delivered or given up.
--     resend_until       the last moment a new try may start (one hour after the message was first offered).
--                        NOT NULL is the whole meaning of "still owed".
--     resend_tries       how many later tries were started. A fire takes a message by moving this from the
--                        value it read, so two fires that overlap never both send it.
--     resend_claimed_at  when the last later try was started, so a fire that reads the row while another is
--                        still sending leaves it alone.
--     resent_at          when a later try reached the person. Kept for good: the thread says it arrived late.
--   The index covers the rows still owed, which is what every fire of the watch asks for.
--
-- WHY: owner, 8 Dec 2026: "make Phoenix Support send a lost reply again later". The sender tries a message
--   three times inside about 18 seconds (PR 1008, PR 1011); a Telegram that is unwell for longer than that
--   still lost the reply for good, and the ticket only showed it as not delivered. He chose one hour of later
--   tries, for the bot's replies and for the ones he or his stand-in type.
--
-- ROLLBACK: nothing is rewritten and no existing row changes, so the columns can simply be dropped:
--     drop index if exists public.support_bot_messages_resend_owed_idx;
--     alter table public.support_bot_messages
--       drop column if exists resend_payload, drop column if exists resend_until,
--       drop column if exists resend_tries, drop column if exists resend_claimed_at,
--       drop column if exists resent_at;
--   Dropping them loses only the messages still owed at that moment (at most an hour's worth).
--
-- Additive only: no row is updated, and the default is a constant, so the table is not rewritten.
-- The table stays service role only (row level security on, no grant to anon or authenticated), as it was.

begin;

alter table public.support_bot_messages
  add column if not exists resend_payload jsonb,
  add column if not exists resend_until timestamptz,
  add column if not exists resend_tries integer not null default 0,
  add column if not exists resend_claimed_at timestamptz,
  add column if not exists resent_at timestamptz;

comment on column public.support_bot_messages.resend_payload is
  'The exact text and buttons offered to Telegram, kept only while the message is still owed (resend_until is set). Emptied when it is delivered or given up.';
comment on column public.support_bot_messages.resend_until is
  'Set while a message Telegram did not take is still to be offered again; the last moment a new try may start. Null: delivered, given up, or never owed.';
comment on column public.support_bot_messages.resend_tries is
  'How many later tries the watch started for this message.';
comment on column public.support_bot_messages.resend_claimed_at is
  'When the watch last started a later try for this message.';
comment on column public.support_bot_messages.resent_at is
  'When a later try reached the person. Null for a message that arrived on its first sending, or never did.';

create index if not exists support_bot_messages_resend_owed_idx
  on public.support_bot_messages (created_at)
  where resend_until is not null;

commit;
