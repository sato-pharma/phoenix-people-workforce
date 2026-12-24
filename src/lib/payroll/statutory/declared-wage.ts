import type { StatutoryConfig } from "./types.ts";

/**
 * THE COMPANY'S DECLARATION RULE, in the owner's words: «الاجر الشامل هو البيز، والاجر التاميني البيز
 * ديفايدد 1.3» (31 August 2026, and again 24 December 2026). The comprehensive wage is the base
 * salary; the insurance wage is the base divided by 1.3, up to the legal ceiling.
 *
 * One rule for everything that names an insurance wage: Form 1, the contract, the renewal annex, the
 * Employee Master's salary form and the offer's joining form. Until 24 December 2026 the two forms
 * saved the whole gross instead, so a joiner's record and that person's own Form 1 disagreed.
 */
export const INSURANCE_WAGE_DIVISOR = 1.3;

/** Whole pounds: a declared wage of 8,461.54 is not a figure anyone files. */
export function declaredInsuranceWage(baseSalary: number, config: StatutoryConfig): number {
  if (!Number.isFinite(baseSalary) || baseSalary <= 0) return 0;
  return Math.min(Math.round(baseSalary / INSURANCE_WAGE_DIVISOR), config.siMaxMonthlyWage);
}
