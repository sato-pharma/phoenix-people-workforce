-- whatsapp_number_health
--
-- WHAT THIS CHANGES: one new table, public.whatsapp_number_health, with one row for each of the company's WhatsApp
--   numbers: what the Super Admin was last TOLD about that number (its message quality, whether Meta lets it send, how many
--   people it may start a chat with in 24 hours, and how near that limit it came). Nothing existing is touched.
-- WHY: the owner (24 Dec 2026: "Build the warning") wants to hear when Meta lowers a number's quality or limit. The
--   ten-minute intake job reads Meta and compares it with this row, so the same news is told once and not every ten minutes.
--     told     the last facts he was told, or that were already normal. Written only after Telegram took the message.
--     read_at  when Meta last answered for this number.
--     told_at  when he was last told something about it. Null when there has been nothing to tell.
--   No token, no message and nobody's phone number but the company's own ids is ever stored here.
-- ROLLBACK: drop table public.whatsapp_number_health;   (new; the next run tells again whatever is wrong at that moment)
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Nothing destructive: one new, empty table.

begin;

create table if not exists public.whatsapp_number_health (
  phone_number_id text primary key check (length(phone_number_id) between 1 and 64),
  told            jsonb not null,
  read_at         timestamptz not null,
  told_at         timestamptz
);

comment on table public.whatsapp_number_health is
  'One row per company WhatsApp number: what the Super Admin was last told about its quality, sending and daily limit, so the ten-minute check tells each change once. Holds no token and no message.';
comment on column public.whatsapp_number_health.phone_number_id is
  'Meta''s id of the number (src/lib/whatsapp-inbox/lines.ts), not the phone number itself.';
comment on column public.whatsapp_number_health.told is
  '{quality, sending, reason, limit, accountId, near}. Moves only after Telegram took the news, so a failed send is told again.';

alter table public.whatsapp_number_health enable row level security;

revoke all on table public.whatsapp_number_health from anon, authenticated;
grant all on table public.whatsapp_number_health to service_role;

commit;
