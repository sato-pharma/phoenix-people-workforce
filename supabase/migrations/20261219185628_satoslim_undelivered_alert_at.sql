-- satoslim_undelivered_alert_at
--
-- WHAT THIS CHANGES: adds one nullable column, satoslim_whatsapp_settings.undelivered_alert_at — when the Super Admin
--   was last told by Telegram that Meta is refusing Satoslim order confirmations (src/lib/satoslim-orders/whatsapp/
--   delivery.ts). Set only once Telegram took the message; the alert comes again at most every six hours.
-- WHY: from 17 Dec 2026 11:01 Cairo Meta refused every confirmation (no payment method on the WhatsApp Business
--   account) and Phoenix kept calling those chats "sent" for three days; the owner asked for the refusal to be flagged
--   and for him to be told (19 Dec 2026, "Fix the refused flag").
-- ROLLBACK: alter table public.satoslim_whatsapp_settings drop column if exists undelivered_alert_at;
--   (loses only the time of the last alert; the next refusals would alert again at once)
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

begin;

alter table public.satoslim_whatsapp_settings
  add column if not exists undelivered_alert_at timestamptz;

comment on column public.satoslim_whatsapp_settings.undelivered_alert_at is
  'When the Super Admin was last told by Telegram that Meta refused Satoslim confirmations (whatsapp/delivery.ts).';

commit;
