-- satoslim_chat_answered_by_team
--
-- WHAT THIS CHANGES: public.satoslim_whatsapp_conversations gains three nullable columns:
--   team_answered_through, team_answered_at, team_answered_by_hr_id.
-- WHY: Ahmed Amin answers the buyers the bot hands over from the team's own phone (01050277042), which is not
--   connected to Phoenix, so a question he had answered stayed on the chats page as waiting for ever (15 Dec 2026).
--   He now presses "Answered" on the page and these columns keep it. They are columns and not a key inside `answers`
--   because the bot rewrites `answers` whole on every message of the buyer.
-- ROLLBACK:
--   alter table public.satoslim_whatsapp_conversations
--     drop column if exists team_answered_through, drop column if exists team_answered_at, drop column if exists team_answered_by_hr_id;
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Nothing destructive: three new empty columns, no existing row rewritten.

begin;

alter table public.satoslim_whatsapp_conversations
  add column if not exists team_answered_through timestamptz,
  add column if not exists team_answered_at timestamptz,
  add column if not exists team_answered_by_hr_id text;

comment on column public.satoslim_whatsapp_conversations.team_answered_through is
  'The buyer''s last message on screen when the team pressed Answered. A question asked after it waits again; null = not marked answered.';
comment on column public.satoslim_whatsapp_conversations.team_answered_at is
  'When the team pressed Answered on the Satoslim WhatsApp chats page.';
comment on column public.satoslim_whatsapp_conversations.team_answered_by_hr_id is
  'Who pressed Answered, by HR ID.';

commit;
