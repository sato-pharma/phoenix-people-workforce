-- clinical_trials_egypt_confirm_leave_out
--
-- WHAT THIS CHANGES: Clinical Trials (src/lib/clinical-trials/).
--   * public.clinical_trials gains the lead researcher, where that person works, the trial's hospitals in Egypt
--     and the day its results were posted, all as the public registry prints them.
--   * public.clinical_trial_watches gains the words that leave a trial out, and who confirmed a product's names.
--   * Data: tuberculosis and eye words are left out for Dolabactin and Royafloxacin, Satoslim joins the list, and
--     every product is read again from the start (last_checked_at becomes null). No trial is deleted here.
-- WHY: owner, 2026-12-23: "proceed with all ur recommendations"; "exclude lacto basic".
-- ROLLBACK: delete from public.clinical_trial_watches where product_name = 'Satoslim'; then drop the seven columns
--   added below. Only src/lib/clinical-trials/ reads them.

begin;

alter table public.clinical_trials
  add column if not exists lead_researcher  text,
  add column if not exists lead_affiliation text,
  add column if not exists egypt_sites      text[] not null default '{}',
  add column if not exists results_posted   date;

alter table public.clinical_trial_watches
  add column if not exists leave_out_terms    text[] not null default '{}',
  add column if not exists confirmed_at       timestamptz,
  add column if not exists confirmed_by_hr_id text;

comment on column public.clinical_trials.egypt_sites is
  'The trial''s hospitals in Egypt as the registry prints them: facility, then city.';
comment on column public.clinical_trial_watches.leave_out_terms is
  'A trial whose title, diseases or drugs carry one of these words is left out of this product.';
comment on column public.clinical_trial_watches.confirmed_at is
  'When Marketing last said this product''s names are right. Null: nobody has yet.';

update public.clinical_trial_watches
set leave_out_terms = '{tuberculosis,tuberculous,tb,eye,ophthalmic,cataract,keratitis,conjunctivitis,endophthalmitis,corneal,vitrectomy,dacryocystitis}',
    updated_at = now()
where product_name in ('Dolabactin', 'Royafloxacin')
  and leave_out_terms = '{}';

-- Garcinia cambogia, never "garcinia" alone: mangosteen is a garcinia too.
insert into public.clinical_trial_watches
  (product_name, line, product_codes, ingredient_terms, disease_terms, children_only, sort)
values
  ('Satoslim', 'Head Office', '{SS001}', '{garcinia cambogia,hydroxycitric acid,hydroxycitrate}', '{obesity,overweight}', false, 140)
on conflict do nothing;

update public.clinical_trial_watches set last_checked_at = null where last_checked_at is not null;

commit;
