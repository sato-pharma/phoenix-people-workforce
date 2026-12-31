-- whatsapp_number_health_account_rows
--
-- WHAT THIS CHANGES: the comments of public.whatsapp_number_health only. The table holds a second kind of row: one per
--   company account, keyed 'account:<id>', beside one per number.
-- WHY: Meta's daily limit belongs to the company account, not to a number. Kept on a number's row it was tied to that
--   number answering; on a row of its own it is told once, whichever number answers.
-- ROLLBACK: the two comments of 20261224020524_whatsapp_number_health.sql.
--
-- Nothing destructive: no row and no column changes.

begin;

comment on table public.whatsapp_number_health is
  'What the Super Admin was last told about the company''s WhatsApp numbers, so the ten-minute check tells each change once. One row per number (quality, sending) and one per company account (the daily limit its numbers share). Holds no token and no message.';
comment on column public.whatsapp_number_health.phone_number_id is
  'Meta''s id of the number (src/lib/whatsapp-inbox/lines.ts), not the phone number itself; or account:<id> for a company account.';
comment on column public.whatsapp_number_health.told is
  'A number: {quality, sending, reason, accountId}. An account: {limit, near}. Moves only after Telegram took the news, so a failed send is told again.';

commit;
