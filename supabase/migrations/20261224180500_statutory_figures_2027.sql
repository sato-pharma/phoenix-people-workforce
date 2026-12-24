-- Social insurance from 1 January 2027: 11.5% and 19.25%, on an insurance wage of 3,200 to 19,300.
--
-- Source: message 26/97962 of the National Organization for Social Insurance, 29 November 2026. It
-- raises the pension branch by half a point for each side (12.5% + 9.5%) and moves both limits.
-- The income tax did not change, so its figures are copied from the 2026 row.
--
-- getStatutoryConfigForPeriod reads the newest row on or before a payroll month's first day, so
-- December 2026 and every month before it keep the 2026 figures. No employee's insurance wage is
-- touched here. The same figures sit in src/lib/payroll/statutory/defaults.ts.

insert into public.payroll_statutory_config (
  effective_from,
  label,
  personal_exemption_annual,
  disabled_exemption_annual,
  tax_brackets,
  taxable_rounding_step,
  si_employee_rate,
  si_employer_rate,
  si_min_monthly_wage,
  si_max_monthly_wage,
  created_by
)
select
  date '2027-01-01',
  'Egypt 2027 (income tax as 2026; SI message 26/97962: 11.5% + 19.25%, limits 3,200 to 19,300)',
  personal_exemption_annual,
  disabled_exemption_annual,
  tax_brackets,
  taxable_rounding_step,
  0.115,
  0.1925,
  3200,
  19300,
  'system'
from public.payroll_statutory_config
where effective_from = date '2026-01-01'
on conflict (effective_from) do nothing;

do $$
begin
  if not exists (
    select 1
    from public.payroll_statutory_config
    where effective_from = date '2027-01-01'
      and si_employee_rate = 0.115
      and si_employer_rate = 0.1925
      and si_min_monthly_wage = 3200
      and si_max_monthly_wage = 19300
  ) then
    raise exception 'The 2027 social insurance figures are missing from payroll_statutory_config';
  end if;
end
$$;
