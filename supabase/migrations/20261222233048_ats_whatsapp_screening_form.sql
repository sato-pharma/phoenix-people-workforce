-- ats_whatsapp_screening_form
--
-- WHAT THIS CHANGES: three columns on the WhatsApp screening conversations —
--   form_sent_at      when the one-page form was sent in this conversation (kept, for counting)
--   form_waiting      the form is the last thing put to them; what they TYPE is not an answer to a
--                     question they were never asked. False again once a chat question is sent or the
--                     form comes back.
--   form_answered_at  when the filled form came back; a second submission of it is ignored
-- WHY: all screening questions on one form inside WhatsApp (owner, 22 Dec 2026).
-- ROLLBACK: alter table public.ats_whatsapp_classification_sessions
--             drop column form_sent_at, drop column form_waiting, drop column form_answered_at;
--
-- Additive: every existing conversation reads as "no form", which is what happened. The words of the
-- form and its on/off switch are rows in ats_recruitment_settings and need no schema.

begin;

alter table public.ats_whatsapp_classification_sessions
  add column if not exists form_sent_at timestamptz,
  add column if not exists form_waiting boolean not null default false,
  add column if not exists form_answered_at timestamptz;

comment on column public.ats_whatsapp_classification_sessions.form_waiting is
  'The one-page screening form was the last thing sent; typed text is not an answer to the parked question.';

commit;
