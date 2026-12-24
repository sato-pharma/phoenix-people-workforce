import { todayInCairo } from "@/lib/date-only";
import { resolveStandardSalaryAllowances, STANDARD_FUEL_ALLOWANCE } from "@/lib/payroll/allowance-policy";
import { roundCurrency } from "@/lib/payroll/money";
import { calculateBaseSalary, calculateBasicSalary } from "@/lib/payroll/policy";
import { computeIncomeTax, computeSocialInsurance } from "@/lib/payroll/statutory/calculator";
import { declaredInsuranceWage } from "@/lib/payroll/statutory/declared-wage";
import { builtInStatutoryConfigOn } from "@/lib/payroll/statutory/defaults";
import type { StatutoryConfig } from "@/lib/payroll/statutory/types";

/**
 * Employee Master salary auto-fill: you type the NET, everything else follows.
 *
 * The chain, and which half of it the law can touch:
 *
 *   net (typed)  -> cost of living + fuel (by job title)
 *                -> BASE  = net - cost of living - fuel      <- policy.ts, frozen
 *                -> BASIC = base x 70%                       <- policy.ts, frozen
 *                -> insurance wage / social insurance / tax  <- statutory
 *                -> GROSS = base + social insurance + tax    <- policy.ts identity
 *
 * Base, basic and net are pure arithmetic on what the owner typed. No statutory
 * input reaches them, so a change in the law cannot move them. Neither can the
 * TAX: the taxable amount is (gross - employee SI) x 12 - exemption, and
 * gross - SI is identically base + tax, so the taxable base depends on the BASE
 * alone and the insurance wage cancels out of it entirely.
 *
 * The insurance wage is the owner's own rule, the one Form 1 and the contract
 * print: base / 1.3, up to the ceiling (declared-wage.ts). It decides the
 * employee's share, and therefore the gross, and nothing else.
 *
 * Deliberately NOT done here: cost of living and fuel are left OUTSIDE the
 * insured and taxable wage, matching how this payroll has always been run. That
 * is the owner's standing instruction, not an oversight.
 *
 * Pure and I/O-free, because it runs in the browser as the form is typed: it
 * takes its parameters as an argument rather than reading payroll_statutory_config. The caller
 * always names them: the insurance limits and rates change every 1 January, and a default would go
 * on answering with last year's.
 */

/**
 * The parameters for a salary being typed now: today's, or those of the first working day when that
 * is still ahead. Someone added in December to start in January is insured on January's figures.
 */
export function statutoryConfigForSalary(
  hireDate: string | null | undefined,
  today: string = todayInCairo(),
): StatutoryConfig {
  const startsLater = Boolean(hireDate && /^\d{4}-\d{2}-\d{2}$/.test(hireDate) && hireDate > today);
  return builtInStatutoryConfigOn(startsLater ? hireDate : today);
}

/**
 * The fuel allowance every role carries: payroll's own standard, so the form and
 * payroll cannot disagree on it. An employee with a fuel allowance the owner
 * approved personally gets that figure instead (resolveTitleAllowances).
 */
export const DEFAULT_FUEL_ALLOWANCE = STANDARD_FUEL_ALLOWANCE;

/** Roles with no explicit entry below - office staff, all on the same figure. */
export const DEFAULT_EXTRA_COST_OF_LIVING = 1500;

/**
 * Extra cost of living by job title. Derived from the live employee master, where
 * every one of these titles carries exactly one distinct value - this is what the
 * company already pays, not a new scheme. Titles absent here (Admin Assistant,
 * CEO, the HR and Finance roles, QPPV, R&D, SFE, Buffet) all sit on the 1,500
 * default, so the fallback is measured rather than assumed.
 */
export const EXTRA_COST_OF_LIVING_BY_TITLE: Readonly<Record<string, number>> = {
  "medical representative": 2000,
  // The SAME rep allowance under a seniority grade (B-7, 2026-09-29) — not a raise, the identical
  // 2,000 she already gets. This map is an exact-key lookup: an absent title silently fills the 1,500
  // office default into the form, so leaving it off would have cut her allowance over a label.
  "senior medical representative": 2000,
  "district sales manager": 3000,
  // The same district allowance under a seniority grade (B-94, promoted 2026-09-29). It is listed
  // rather than derived because this map is an exact-key lookup: an absent title silently fills
  // the 1,500 office default into the form, and the form is the base payroll then pays on.
  "senior district manager": 3000,
  "product manager": 3000,
  "group product manager": 3000,
  "marketing manager": 3000,
  "regional sales manager": 3000,
  "training manager": 3000,
  "national sales manager": 5000,
};

function normalizeTitle(jobTitle: string | null | undefined): string {
  return String(jobTitle ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export type TitleAllowances = {
  extraCostOfLiving: number;
  fuelAllowance: number;
};

/**
 * The allowances a job title carries. Unknown titles get the office default.
 *
 * The HR id brings in what payroll's own rule decides for one named employee:
 * someone who draws no allowances at all, or a fuel allowance the owner approved
 * personally. The form has to fill the figure payroll pays, because payroll reads
 * the base this form derives and adds its OWN allowances on top: fill 500 for an
 * employee payroll pays 2,000, and her base, and so her pay, rise by 1,500.
 */
export function resolveTitleAllowances(
  jobTitle: string | null | undefined,
  employeeHrId?: string | null,
): TitleAllowances {
  const payroll = resolveStandardSalaryAllowances({ employeeHrId, jobTitle });
  if (payroll.extraCostOfLiving === 0 && payroll.fuelAllowance === 0) {
    return { extraCostOfLiving: 0, fuelAllowance: 0 };
  }

  const key = normalizeTitle(jobTitle);
  return {
    extraCostOfLiving: EXTRA_COST_OF_LIVING_BY_TITLE[key] ?? DEFAULT_EXTRA_COST_OF_LIVING,
    fuelAllowance: payroll.fuelAllowance,
  };
}

export type StatutoryBreakdown = {
  /** Wage the contributions are levied on: base / 1.3 up to the ceiling, or the registered one. */
  insuranceWage: number;
  /** Employee's share, a deduction from the gross. */
  socialInsurance: number;
  /** Employer's share, a company cost that is never part of net pay. */
  employerSocialInsurance: number;
  /** Monthly income tax. */
  taxes: number;
  /** base + socialInsurance + taxes, exactly as policy.ts defines it. */
  grossSalary: number;
};

/** A zero wage is somebody the company does not insure: no contribution at all, never the floor's. */
const NOT_INSURED = { employee: 0, employer: 0, subjectWage: 0 };

/**
 * Invert the deductions: find the gross whose net-of-insurance-and-tax equals
 * `baseSalary`. Bisection rather than algebra because the tax ladder is a step
 * function (the taxable amount is floored to `taxableRoundingStep`), and because
 * bisecting over the real calculator guarantees the form can never drift from the
 * payroll engine's own arithmetic.
 *
 * `insuranceWage` is the wage already registered for this person, or 0 for somebody
 * the company does not insure. null means neither: the declaration rule decides.
 */
export function grossUpFromBase(
  baseSalary: number,
  config: StatutoryConfig,
  insuranceWage: number | null = null,
): StatutoryBreakdown {
  const base = Number.isFinite(baseSalary) && baseSalary > 0 ? baseSalary : 0;
  if (base <= 0) {
    return {
      insuranceWage: 0,
      socialInsurance: 0,
      employerSocialInsurance: 0,
      taxes: 0,
      grossSalary: 0,
    };
  }

  const wage = insuranceWage ?? declaredInsuranceWage(base, config);
  const insurance = wage > 0 ? computeSocialInsurance(wage, config) : NOT_INSURED;
  const taxOn = (gross: number) => computeIncomeTax(gross, insurance.employee, config);
  const netFromGross = (gross: number) => gross - insurance.employee - taxOn(gross);

  let low = base;
  let high = base * 2;
  // Grow the bracket rather than assuming one: a future rate change must not
  // silently push the answer outside a hardcoded ceiling.
  for (let i = 0; i < 60 && netFromGross(high) < base; i += 1) {
    low = high;
    high *= 2;
  }

  for (let i = 0; i < 200; i += 1) {
    const mid = (low + high) / 2;
    if (netFromGross(mid) < base) low = mid;
    else high = mid;
  }

  const taxes = taxOn((low + high) / 2);

  return {
    insuranceWage: insurance.subjectWage,
    socialInsurance: insurance.employee,
    employerSocialInsurance: insurance.employer,
    taxes,
    // Built forward from the base, never read back off the solver, so that
    // gross - insurance - tax returns the typed base to the cent.
    grossSalary: roundCurrency(base + insurance.employee + taxes),
  };
}

export type SalaryAutofillInput = {
  netSalary: number;
  jobTitle?: string | null;
  /** For the allowances payroll sets for one named employee. */
  employeeHrId?: string | null;
  /**
   * Supplied only when the owner has overridden the title's default. null or
   * absent means the box was left to auto-fill.
   */
  extraCostOfLiving?: number | null;
  fuelAllowance?: number | null;
  /**
   * The wage registered with the insurance office for somebody already insured. A change of net or
   * title leaves it alone and works the shares and the gross out from it. null or absent means a
   * person not registered yet, or a box HR has cleared: base / 1.3 decides.
   */
  registeredInsuranceWage?: number | null;
  /** false for somebody the company does not insure, on a government assignment for one: no wage. */
  insuredByCompany?: boolean;
};

export type SalaryAutofillResult = StatutoryBreakdown & {
  extraCostOfLiving: number;
  fuelAllowance: number;
  baseSalary: number;
  basicSalary: number;
  netSalary: number;
};

/**
 * A typed amount, or null when the box was left to auto-fill. The form sends
 * null for a box nobody typed in, and Number(null) is 0, so null has to be caught
 * before the conversion: read as a typed zero, it emptied both allowances on every
 * edit of the net or the title, and the base swallowed them.
 */
function typedAmount(value: number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : null;
}

/** The whole chain, from the one number the owner types. */
export function deriveSalaryFromNet(
  input: SalaryAutofillInput,
  config: StatutoryConfig,
): SalaryAutofillResult | null {
  const netSalary = Number(input.netSalary);
  if (!Number.isFinite(netSalary) || netSalary <= 0) return null;

  const defaults = resolveTitleAllowances(input.jobTitle, input.employeeHrId);
  const extraCostOfLiving = typedAmount(input.extraCostOfLiving) ?? defaults.extraCostOfLiving;
  const fuelAllowance = typedAmount(input.fuelAllowance) ?? defaults.fuelAllowance;

  // policy.ts owns base and basic - this file must never restate those formulas.
  const baseSalary = calculateBaseSalary({ extraCostOfLiving, fuelAllowance, netSalary });
  const basicSalary = calculateBasicSalary({ baseSalary });

  return {
    ...grossUpFromBase(
      baseSalary,
      config,
      input.insuredByCompany === false ? 0 : typedAmount(input.registeredInsuranceWage) || null,
    ),
    baseSalary,
    basicSalary,
    extraCostOfLiving: roundCurrency(extraCostOfLiving),
    fuelAllowance: roundCurrency(fuelAllowance),
    netSalary: roundCurrency(netSalary),
  };
}
