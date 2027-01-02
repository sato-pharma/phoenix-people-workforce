-- satoslim_earlier_buyers
--
-- WHAT THIS CHANGES: one column on the bot's one-row settings table and one on the reorder reminders' table.
--   satoslim_whatsapp_settings + earlier_enabled (boolean, default false): the switch of the message to earlier buyers.
--   satoslim_reorder_reminders + kind ('reminder' or 'earlier', default 'reminder'): which of the two paid messages an order
--                                brought. The key stays the order, so one order never brings both.
-- WHY: the owner (1 Jan 2027) asked that people who bought months ago be written to again. The reorder reminder reaches only a
--   buyer whose boxes end within five days. The new message ships switched off.
-- ROLLBACK:
--   alter table public.satoslim_reorder_reminders drop column if exists kind;
--   alter table public.satoslim_whatsapp_settings drop column if exists earlier_enabled;
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story. Nothing destructive.

begin;

alter table public.satoslim_whatsapp_settings
  add column if not exists earlier_enabled boolean not null default false;

comment on column public.satoslim_whatsapp_settings.earlier_enabled is
  'True = one paid WhatsApp to a buyer of months ago, inside the same daily limit as the reorder reminder. Off by default.';

alter table public.satoslim_reorder_reminders
  add column if not exists kind text not null default 'reminder' check (kind in ('reminder', 'earlier'));

comment on column public.satoslim_reorder_reminders.kind is
  'reminder = sent shortly before the boxes run out. earlier = sent to a buyer of months ago.';

commit;
