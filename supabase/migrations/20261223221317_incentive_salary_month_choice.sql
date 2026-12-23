-- incentive_salary_month_choice
--
-- WHAT THIS CHANGES: adds one column, public.automated_payroll_settings.incentive_salary_months, a JSON
--   object naming the salary month each finished semester's incentive is worked out on, for everyone at
--   once: {"2026-S2": "2026-12"}. It starts empty. Nothing existing changes and no money moves.
-- WHY: a finished semester stays on the Incentive tab until the month it is paid in, so a raise or a line
--   move after it ended changed its figure. The owner (23 Dec 2026): "Leave it open for me to choose or add
--   from the system." Empty means not chosen: the tab uses today's salary and says so.
-- ACCESS: unchanged. The table is server-only (service role); RLS is on with no policy.
-- ROLLBACK: alter table public.automated_payroll_settings drop column if exists incentive_salary_months;
--   (after the matching code revert has deployed.)

begin;

alter table public.automated_payroll_settings
  add column if not exists incentive_salary_months jsonb not null default '{}'::jsonb;

alter table public.automated_payroll_settings
  drop constraint if exists automated_payroll_settings_incentive_salary_months_object;
alter table public.automated_payroll_settings
  add constraint automated_payroll_settings_incentive_salary_months_object
  check (jsonb_typeof(incentive_salary_months) = 'object');

comment on column public.automated_payroll_settings.incentive_salary_months is
  'The salary month each finished semester''s incentive is worked out on, for everyone: {"2026-S2": "2026-12"}. A semester not named here is worked out on today''s salary. Set by the Super Admin on /workspace/incentive.';

commit;
