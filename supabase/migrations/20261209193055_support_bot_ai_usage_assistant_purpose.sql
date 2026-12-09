-- support_bot_ai_usage_assistant_purpose
--
-- WHAT THIS CHANGES: the purpose check on public.support_bot_ai_usage also allows 'assistant'.
-- WHY: Phoenix Support's assistant (owner, 9 Dec 2026) writes step-by-step replies to a rep validating a
--      customer and to a manager asking about the published closing. Each reply is one paid AI reading, and the
--      meter (src/lib/support-bot/cost.ts, SUPPORT_AI_PURPOSES) records it under its own purpose. Without this
--      the row is refused and the reading goes unmetered.
-- ROLLBACK: delete from public.support_bot_ai_usage where purpose = 'assistant'; then put the check back to
--      ('understanding', 'draft', 'picture', 'voice'). No row is changed by this migration.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

begin;

alter table public.support_bot_ai_usage drop constraint if exists support_bot_ai_usage_purpose_check;
alter table public.support_bot_ai_usage
  add constraint support_bot_ai_usage_purpose_check
  check (purpose in ('understanding', 'draft', 'picture', 'voice', 'assistant'));

commit;
