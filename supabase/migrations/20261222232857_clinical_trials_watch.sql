-- clinical_trials_watch
--
-- WHAT THIS CHANGES: three new tables for Clinical Trials (src/lib/clinical-trials/), the Marketing screen
-- that follows other sponsors' trials on ClinicalTrials.gov.
--   * public.clinical_trial_watches: one row per Phoenix product: the words of its active ingredient and of
--     the diseases it is sold for. Seeded below; edited on the screen by the Group Product Manager, the
--     Marketing Manager and the Super Admin.
--   * public.clinical_trials: one row per trial read from the public registry, with the status it had
--     before the last change.
--   * public.clinical_trial_matches: which product a trial was found for, and why: the same active
--     ingredient, or another drug for the same disease.
-- WHY: owner, 2026-12-22: "ClinicalTrials.gov (marketing): competitor trials in our fields. Free. build it".
-- ROLLBACK: drop table public.clinical_trial_matches; drop table public.clinical_trials;
--   drop table public.clinical_trial_watches; — all three are new and only src/lib/clinical-trials/ reads them.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Nothing here is destructive or bulk: three new tables and thirteen seed rows.

begin;

create table if not exists public.clinical_trial_watches (
  id                  uuid primary key default gen_random_uuid(),
  product_name        text not null,
  line                text,
  -- source_of_sales_products.product_code values, so a Product Manager opens on his own products.
  product_codes       text[] not null default '{}',
  ingredient_terms    text[] not null default '{}',
  disease_terms       text[] not null default '{}',
  children_only       boolean not null default false,
  active              boolean not null default true,
  sort                integer not null default 0,
  last_checked_at     timestamptz,
  last_error          text,
  updated_by_hr_id    text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint clinical_trial_watches_name_check check (length(btrim(product_name)) between 2 and 80),
  constraint clinical_trial_watches_terms_check check (cardinality(ingredient_terms) + cardinality(disease_terms) > 0)
);

create unique index if not exists clinical_trial_watches_product_name_key
  on public.clinical_trial_watches (lower(product_name));

create table if not exists public.clinical_trials (
  nct_id              text primary key,
  title               text not null,
  status              text not null,
  previous_status     text,
  status_changed_at   timestamptz,
  study_type          text,
  phases              text[] not null default '{}',
  sponsor             text,
  sponsor_class       text,
  conditions          text[] not null default '{}',
  interventions       text[] not null default '{}',
  countries           text[] not null default '{}',
  -- The registry gives some of these as a year and month only, so they stay as it wrote them.
  start_date          text,
  completion_date     text,
  enrollment          integer,
  first_posted        date,
  last_update_posted  date,
  has_results         boolean not null default false,
  stop_reason         text,
  first_seen_at       timestamptz not null default now(),
  last_read_at        timestamptz not null default now(),
  constraint clinical_trials_nct_id_check check (nct_id ~ '^NCT[0-9]{8}$')
);

create table if not exists public.clinical_trial_matches (
  watch_id      uuid not null references public.clinical_trial_watches (id) on delete cascade,
  nct_id        text not null references public.clinical_trials (nct_id) on delete cascade,
  -- ingredient: the trial uses the product's own active ingredient; disease: another drug, same disease.
  kind          text not null,
  first_seen_at timestamptz not null default now(),
  primary key (watch_id, nct_id),
  constraint clinical_trial_matches_kind_check check (kind in ('ingredient', 'disease'))
);

create index if not exists clinical_trial_matches_nct_id_idx on public.clinical_trial_matches (nct_id);

alter table public.clinical_trial_watches enable row level security;
alter table public.clinical_trials enable row level security;
alter table public.clinical_trial_matches enable row level security;

-- Service role only: every read and write goes through the app's server code, which checks the seat.
drop policy if exists phx_clinical_trial_watches_service_role on public.clinical_trial_watches;
create policy phx_clinical_trial_watches_service_role
  on public.clinical_trial_watches for all to service_role using (true) with check (true);
drop policy if exists phx_clinical_trials_service_role on public.clinical_trials;
create policy phx_clinical_trials_service_role
  on public.clinical_trials for all to service_role using (true) with check (true);
drop policy if exists phx_clinical_trial_matches_service_role on public.clinical_trial_matches;
create policy phx_clinical_trial_matches_service_role
  on public.clinical_trial_matches for all to service_role using (true) with check (true);

revoke all on public.clinical_trial_watches from public, anon, authenticated;
revoke all on public.clinical_trials from public, anon, authenticated;
revoke all on public.clinical_trial_matches from public, anon, authenticated;
grant select, insert, update, delete on public.clinical_trial_watches to service_role;
grant select, insert, update, delete on public.clinical_trials to service_role;
grant select, insert, update, delete on public.clinical_trial_matches to service_role;

comment on table public.clinical_trial_watches is
  'Clinical Trials (src/lib/clinical-trials/): per product, the ingredient and disease words looked up weekly on ClinicalTrials.gov.';
comment on table public.clinical_trials is
  'One trial read from the public ClinicalTrials.gov registry, with the status it held before the last change Phoenix saw.';
comment on table public.clinical_trial_matches is
  'Which watched product a trial was found for: ingredient (same active ingredient) or disease (another drug, same disease).';

-- Ingredients: Production Planner formulas (Guamusin, Ivyronc, Royafloxacin, Saginko, Royanoxicam), the CNS
-- identity (Conviban, Tebofortin), the satopharma.com product pages (Osteosat, Tigogrow, Satoslim) and the
-- Egyptian drug listings for the Marcyrl products (Dopaminect, Rispadex, Dolabactin), read 2026-12-22.
insert into public.clinical_trial_watches
  (product_name, line, product_codes, ingredient_terms, disease_terms, children_only, sort)
values
  ('Conviban', 'CNS', '{CO001,CO002,CO003,CO004}', '{topiramate}', '{epilepsy,seizures,migraine,status epilepticus,epileptic encephalopathy,dravet syndrome,lennox gastaut syndrome}', false, 10),
  ('Dopaminect', 'CNS', '{DO001,DO002}', '{rasagiline}', '{parkinson disease}', false, 20),
  ('Rispadex', 'CNS', '{RI001,RI002,RI003}', '{risperidone}', '{schizophrenia,bipolar disorder}', false, 30),
  ('Tebofortin', 'CNS', '{TE001,TE002,TE003,TE004,TE005,TE006,TE007}', '{ginkgo}', '{dementia,alzheimer disease,cognitive impairment}', false, 40),
  ('Dolabactin', 'CNS', '{DO003}', '{moxifloxacin}', '{community acquired pneumonia,bacterial pneumonia,sinusitis,rhinosinusitis}', false, 50),
  ('Royafloxacin', 'Anti Infective', '{RO001}', '{levofloxacin}', '{community acquired pneumonia,sinusitis,rhinosinusitis,urinary tract infection}', false, 60),
  ('Saginko', 'Anti Infective', '{SA001}', '{ginkgo}', '{tinnitus,vertigo}', false, 70),
  ('Osteosat', 'Anti Infective', '{OS001}', '{vitamin k2,menaquinone}', '{osteoporosis}', false, 80),
  ('Ivyronc', 'Pedia', '{IV001}', '{ivy leaf,hedera helix}', '{cough,bronchitis}', false, 90),
  ('Guamusin', 'Pedia', '{GU001}', '{guaifenesin}', '{common cold}', false, 100),
  ('Lacto Advanced', 'Pedia', '{LA001,LA002}', '{infant formula}', '{cow milk allergy,milk hypersensitivity}', false, 110),
  ('Tigogrow', 'Pedia', '{TG001}', '{docosahexaenoic acid,omega-3}', '{child malnutrition,growth failure,stunting}', true, 120),
  ('Royanoxicam', 'Head Office', '{RY001}', '{lornoxicam}', '{osteoarthritis}', false, 130)
on conflict do nothing;

do $$
begin
  if to_regclass('public.clinical_trial_watches') is null
     or to_regclass('public.clinical_trials') is null
     or to_regclass('public.clinical_trial_matches') is null then
    raise exception 'clinical trials tables were not created';
  end if;
end $$;

commit;
