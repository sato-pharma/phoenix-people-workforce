-- satoslim_whatsapp_smart_replies
--
-- WHAT THIS CHANGES: adds smart_replies (boolean, default true) to satoslim_whatsapp_settings, the one row that holds
--   the Satoslim order-confirmation bot's switch and template wording.
-- WHY: the owner (7 Dec 2026): "enhance the bot ... super intelligent and super supportive". Where the bot's own rules
--   cannot read what a buyer wrote, an AI reading now works out what they mean and the bot answers every message. This
--   column is that layer's own switch on /admin/satoslim/whatsapp, so it can be turned off without stopping the bot.
-- ROLLBACK: alter table public.satoslim_whatsapp_settings drop column if exists smart_replies;
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Nothing destructive: one column with a default, no rows rewritten by hand.

begin;

alter table public.satoslim_whatsapp_settings add column if not exists smart_replies boolean not null default true;

comment on column public.satoslim_whatsapp_settings.smart_replies is
  'True = where the bot''s rules cannot read a buyer''s message, an AI reading works out what they mean and the bot answers it. False = rules only.';

commit;
