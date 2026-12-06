-- satoslim_whatsapp_question_english
--
-- WHAT THIS CHANGES: adds prompt_en (the question in English) to satoslim_whatsapp_questions. Nullable; NULL means
--   the code default, or the Arabic question when there is none. An answer's English title lives inside the existing
--   options jsonb (titleEn), so no other column is needed; English automatic replies are saved as "<key>.en" rows of
--   satoslim_whatsapp_replies, whose key is already free text.
-- WHY: the owner (6 Dec 2026): "ask the customer, does he want the reply with Arabic or with English? And based on
--   his choice, you answer with the language chosen." The page edits each question in both languages.
-- ROLLBACK: alter table public.satoslim_whatsapp_questions drop column if exists prompt_en;
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Nothing destructive: one nullable column, no rows rewritten.

begin;

alter table public.satoslim_whatsapp_questions add column if not exists prompt_en text;

comment on column public.satoslim_whatsapp_questions.prompt_en is
  'The question in English for a buyer who chose English. NULL = the code default, else the Arabic prompt.';

commit;
