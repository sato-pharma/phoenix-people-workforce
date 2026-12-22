-- satoslim_comment_pending_alert
--
-- WHAT THIS CHANGES: one nullable column on satoslim_comment_settings (made earlier the same day, one row, switch off).
-- WHY: when Meta refuses the private replies, Phoenix turns the switch off by itself and tells the Super Admin by
--   Telegram. The message waits here until Telegram takes it, so a Telegram failure never leaves the switch off in
--   silence.
-- ROLLBACK: alter table public.satoslim_comment_settings drop column pending_alert;
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story. Nothing destructive.

alter table public.satoslim_comment_settings add column if not exists pending_alert text;

comment on column public.satoslim_comment_settings.pending_alert is
  'A Telegram the Super Admin has not received yet. Every run tries it again, with the switch off too; null once Telegram took it.';
