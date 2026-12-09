-- rep_development_forms
--
-- WHAT THIS CHANGES:
--   Three new tables, one per form of the Training Manager's Rep Development set. Nothing existing is
--   changed, and nothing is seeded — the forms' words and rules live in the code
--   (src/lib/coaching/rep-development/vocabulary.ts and calculations.ts).
--   * rep_field_coaching_reports   — the Field Coaching Report: one row per coaching visit. The
--     District Manager rates twenty-five customer-facing skills 1 to 4 (a skill missing from `scores`
--     = not observed, left out of every average), with observations, strengths, priority areas, an
--     action plan, the next visit, the rep's comments and the two acknowledgements.
--   * rep_competency_surveys       — the MR Competency Survey: one row per rep per cycle. The rep's
--     Self ratings and the District Manager's ratings of twenty-one competencies (1 to 4), each handed
--     in on its own, then the agreed development actions, the top three priorities and the two
--     acknowledgements.
--   * rep_performance_appraisals   — the yearly Performance Appraisal: one row per rep per review
--     year. The figures the system read for the KPIs, the twelve competency ratings, the four
--     compliance answers, strengths, development areas, the individual development plan, the three
--     comments and the three acknowledgements.
-- WHY: the owner, 9 Dec 2026, for Salma Labib (Training Manager) — "these are the application's
--   forms". Built as additions; the Team Coaching Skills Survey and its 77 surveys are not touched.
-- ROLLBACK:
--   drop table public.rep_performance_appraisals; drop table public.rep_competency_surveys;
--   drop table public.rep_field_coaching_reports;
--   (additive only — the rollback loses only what was entered in these three forms.)
--
-- VERIFY:
--   select relname, relrowsecurity from pg_class
--    where relname in ('rep_field_coaching_reports','rep_competency_surveys','rep_performance_appraisals');
--   select table_name, grantee, privilege_type from information_schema.role_table_grants
--    where table_name like 'rep\_%' and grantee in ('anon','authenticated');   -- no rows
--   select conname from pg_constraint where conname like 'rep\_%\_phx\_%employee\_fkey';   -- six
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

begin;

set local lock_timeout = '5s';

-- 1. The Field Coaching Report — one row per coaching visit.
create table if not exists public.rep_field_coaching_reports (
  id uuid primary key default gen_random_uuid(),
  rep_hr_id text not null,
  coach_hr_id text not null,
  coach_role text not null,
  visit_date date not null,
  visit_type text not null default 'coaching',
  territory text,
  line_name text,
  calls_observed integer,
  specialties text,
  scores jsonb not null default '{}'::jsonb,
  observations jsonb not null default '{}'::jsonb,
  key_strengths text,
  priority_areas text,
  action_plan jsonb not null default '[]'::jsonb,
  next_visit_date date,
  follow_up_focus text,
  shared_at timestamptz,
  rep_comments text,
  rep_acknowledged_at timestamptz,
  created_at timestamptz not null default now(),
  created_by text,
  updated_at timestamptz not null default now(),
  updated_by text,
  constraint rep_field_coaching_reports_visit_type check (visit_type in ('coaching', 'evaluation')),
  constraint rep_field_coaching_reports_calls check (calls_observed is null or (calls_observed >= 0 and calls_observed <= 60)),
  constraint rep_field_coaching_reports_scores_object check (jsonb_typeof(scores) = 'object'),
  constraint rep_field_coaching_reports_observations_object check (jsonb_typeof(observations) = 'object'),
  constraint rep_field_coaching_reports_action_plan_array check (jsonb_typeof(action_plan) = 'array'),
  constraint rep_field_coaching_reports_phx_rep_employee_fkey
    foreign key (rep_hr_id) references public.employees (hr_id) on update cascade on delete restrict,
  constraint rep_field_coaching_reports_phx_coach_employee_fkey
    foreign key (coach_hr_id) references public.employees (hr_id) on update cascade on delete restrict
);

comment on table public.rep_field_coaching_reports is
  'Rep Development: the Field Coaching Report. One row per coaching visit; scores holds 1-4 per skill key, a missing key = not observed. Read and written only through the app (service role).';

create index if not exists rep_field_coaching_reports_rep_hr_id_fk_idx
  on public.rep_field_coaching_reports (rep_hr_id);
create index if not exists rep_field_coaching_reports_coach_hr_id_fk_idx
  on public.rep_field_coaching_reports (coach_hr_id);
create index if not exists rep_field_coaching_reports_visit_date_idx
  on public.rep_field_coaching_reports (visit_date);

-- 2. The MR Competency Survey — one row per rep per cycle.
create table if not exists public.rep_competency_surveys (
  id uuid primary key default gen_random_uuid(),
  rep_hr_id text not null,
  manager_hr_id text,
  cycle_key text not null,
  assessment_date date,
  self_ratings jsonb not null default '{}'::jsonb,
  self_evidence jsonb not null default '{}'::jsonb,
  self_submitted_at timestamptz,
  manager_ratings jsonb not null default '{}'::jsonb,
  manager_evidence jsonb not null default '{}'::jsonb,
  manager_submitted_at timestamptz,
  development_actions jsonb not null default '{}'::jsonb,
  top_priorities jsonb not null default '[]'::jsonb,
  rep_acknowledged_at timestamptz,
  manager_acknowledged_at timestamptz,
  created_at timestamptz not null default now(),
  created_by text,
  updated_at timestamptz not null default now(),
  updated_by text,
  constraint rep_competency_surveys_cycle_shape check (cycle_key ~ '^[0-9]{4}(-H[12])?$'),
  constraint rep_competency_surveys_self_object check (jsonb_typeof(self_ratings) = 'object'),
  constraint rep_competency_surveys_self_evidence_object check (jsonb_typeof(self_evidence) = 'object'),
  constraint rep_competency_surveys_manager_object check (jsonb_typeof(manager_ratings) = 'object'),
  constraint rep_competency_surveys_manager_evidence_object check (jsonb_typeof(manager_evidence) = 'object'),
  constraint rep_competency_surveys_actions_object check (jsonb_typeof(development_actions) = 'object'),
  constraint rep_competency_surveys_priorities_array check (jsonb_typeof(top_priorities) = 'array'),
  constraint rep_competency_surveys_one_per_cycle unique (rep_hr_id, cycle_key),
  constraint rep_competency_surveys_phx_rep_employee_fkey
    foreign key (rep_hr_id) references public.employees (hr_id) on update cascade on delete restrict,
  constraint rep_competency_surveys_phx_manager_employee_fkey
    foreign key (manager_hr_id) references public.employees (hr_id) on update cascade on delete restrict
);

comment on table public.rep_competency_surveys is
  'Rep Development: the MR Competency Survey (Training Needs Analysis). One row per rep per cycle; the Self and the District Manager ratings are handed in apart and the app shows neither side the other until both are in.';

create index if not exists rep_competency_surveys_manager_hr_id_fk_idx
  on public.rep_competency_surveys (manager_hr_id);
create index if not exists rep_competency_surveys_cycle_idx
  on public.rep_competency_surveys (cycle_key);

-- 3. The Performance Appraisal — one row per rep per review year.
create table if not exists public.rep_performance_appraisals (
  id uuid primary key default gen_random_uuid(),
  rep_hr_id text not null,
  manager_hr_id text not null,
  review_year integer not null,
  review_date date,
  potential text,
  kpi_figures jsonb not null default '{}'::jsonb,
  kpi_comments jsonb not null default '{}'::jsonb,
  self_ratings jsonb not null default '{}'::jsonb,
  manager_ratings jsonb not null default '{}'::jsonb,
  evidence jsonb not null default '{}'::jsonb,
  compliance jsonb not null default '{}'::jsonb,
  strengths jsonb not null default '[]'::jsonb,
  development_areas jsonb not null default '[]'::jsonb,
  idp jsonb not null default '[]'::jsonb,
  manager_comments text,
  employee_comments text,
  hr_comments text,
  shared_at timestamptz,
  manager_acknowledged_at timestamptz,
  employee_acknowledged_at timestamptz,
  hr_acknowledged_at timestamptz,
  hr_acknowledged_by text,
  created_at timestamptz not null default now(),
  created_by text,
  updated_at timestamptz not null default now(),
  updated_by text,
  constraint rep_performance_appraisals_year check (review_year between 2026 and 2100),
  constraint rep_performance_appraisals_potential check (potential is null or potential in ('high', 'medium', 'low')),
  constraint rep_performance_appraisals_figures_object check (jsonb_typeof(kpi_figures) = 'object'),
  constraint rep_performance_appraisals_kpi_comments_object check (jsonb_typeof(kpi_comments) = 'object'),
  constraint rep_performance_appraisals_self_object check (jsonb_typeof(self_ratings) = 'object'),
  constraint rep_performance_appraisals_manager_object check (jsonb_typeof(manager_ratings) = 'object'),
  constraint rep_performance_appraisals_evidence_object check (jsonb_typeof(evidence) = 'object'),
  constraint rep_performance_appraisals_compliance_object check (jsonb_typeof(compliance) = 'object'),
  constraint rep_performance_appraisals_strengths_array check (jsonb_typeof(strengths) = 'array'),
  constraint rep_performance_appraisals_areas_array check (jsonb_typeof(development_areas) = 'array'),
  constraint rep_performance_appraisals_idp_array check (jsonb_typeof(idp) = 'array'),
  constraint rep_performance_appraisals_one_per_year unique (rep_hr_id, review_year),
  constraint rep_performance_appraisals_phx_rep_employee_fkey
    foreign key (rep_hr_id) references public.employees (hr_id) on update cascade on delete restrict,
  constraint rep_performance_appraisals_phx_manager_employee_fkey
    foreign key (manager_hr_id) references public.employees (hr_id) on update cascade on delete restrict
);

comment on table public.rep_performance_appraisals is
  'Rep Development: the Medical Representative Performance Appraisal. One row per rep per review year; kpi_figures holds what the system read (published closing, Phoenix CRM KPIs), never a typed target or actual.';

create index if not exists rep_performance_appraisals_manager_hr_id_fk_idx
  on public.rep_performance_appraisals (manager_hr_id);
create index if not exists rep_performance_appraisals_year_idx
  on public.rep_performance_appraisals (review_year);

-- Service role only: every read and write goes through the app, which scopes it per viewer.
alter table public.rep_field_coaching_reports enable row level security;
alter table public.rep_competency_surveys enable row level security;
alter table public.rep_performance_appraisals enable row level security;

drop policy if exists rep_field_coaching_reports_service_role on public.rep_field_coaching_reports;
create policy rep_field_coaching_reports_service_role on public.rep_field_coaching_reports
  for all to service_role using (true) with check (true);
drop policy if exists rep_competency_surveys_service_role on public.rep_competency_surveys;
create policy rep_competency_surveys_service_role on public.rep_competency_surveys
  for all to service_role using (true) with check (true);
drop policy if exists rep_performance_appraisals_service_role on public.rep_performance_appraisals;
create policy rep_performance_appraisals_service_role on public.rep_performance_appraisals
  for all to service_role using (true) with check (true);

revoke all on table public.rep_field_coaching_reports from public, anon, authenticated;
revoke all on table public.rep_competency_surveys from public, anon, authenticated;
revoke all on table public.rep_performance_appraisals from public, anon, authenticated;
grant all on table public.rep_field_coaching_reports to service_role;
grant all on table public.rep_competency_surveys to service_role;
grant all on table public.rep_performance_appraisals to service_role;

notify pgrst, 'reload schema';

commit;
