-- market_watch_letter_month
--
-- WHAT THIS CHANGES: public.drug_authority_notices, made an hour ago by 20261224014606_market_watch.sql.
--   * gains issued_month, the month printed on the letter ("2026-12"): the Authority moved its older files in
--     September 2025, so a file's own date is not always the notice's.
--   * loses ingredients, never written: a letter prints no active ingredient.
-- WHY: owner, 2026-12-24: "Drug Authority recall notices ... It is a website only, so Phoenix reads the page."
-- ROLLBACK: alter table public.drug_authority_notices drop column issued_month, add column ingredients text[] not null default '{}';
-- SAFE: the dropped column is empty on every row and nothing deployed reads this table.

begin;

alter table public.drug_authority_notices
  add column if not exists issued_month text,
  drop column if exists ingredients;

alter table public.drug_authority_notices drop constraint if exists drug_authority_notices_issued_month_check;
alter table public.drug_authority_notices
  add constraint drug_authority_notices_issued_month_check check (issued_month is null or issued_month ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$');

comment on column public.drug_authority_notices.issued_month is
  'The month printed on the notice''s letter, as YYYY-MM.';

commit;
