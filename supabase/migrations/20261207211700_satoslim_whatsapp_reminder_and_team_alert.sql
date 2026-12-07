-- satoslim_whatsapp_reminder_and_team_alert
--
-- WHAT THIS CHANGES:
--   satoslim_whatsapp_settings  + reminder_enabled (boolean, default false) and team_alerts (boolean, default true).
--   satoslim_whatsapp_conversations + reminder_sent_at (timestamptz, null = no reminder sent).
-- WHY: the owner (7 Dec 2026) picked two more things for the Satoslim order bot. (1) ONE reminder to a buyer who never
--   answered the first message: its own switch, OFF until he turns it on, and reminder_sent_at is both the record and
--   the claim that keeps a buyer from being reminded twice. (2) When a buyer needs a person, the bot alerts the
--   Satoslim team's line by WhatsApp: team_alerts is that alert's switch, on by default — it starts by itself once
--   Meta approves the alert's template.
-- ROLLBACK:
--   alter table public.satoslim_whatsapp_settings drop column if exists reminder_enabled, drop column if exists team_alerts;
--   alter table public.satoslim_whatsapp_conversations drop column if exists reminder_sent_at;
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Nothing destructive: three new columns, no existing row rewritten by hand.

begin;

alter table public.satoslim_whatsapp_settings
  add column if not exists reminder_enabled boolean not null default false,
  add column if not exists team_alerts boolean not null default true;

comment on column public.satoslim_whatsapp_settings.reminder_enabled is
  'True = a buyer who never answered the first message gets ONE reminder (3 to 20 hours later, 10:00-21:00 Cairo). Off by default.';
comment on column public.satoslim_whatsapp_settings.team_alerts is
  'True = when a buyer needs a person, the bot sends one WhatsApp to the Satoslim team''s line with the order number and the buyer''s words.';

alter table public.satoslim_whatsapp_conversations add column if not exists reminder_sent_at timestamptz;

comment on column public.satoslim_whatsapp_conversations.reminder_sent_at is
  'When the one reminder went to a buyer who never answered. Stamped BEFORE the send: it is the claim that keeps a buyer from being reminded twice.';

commit;
