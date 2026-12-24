import { builtInStatutoryConfigOn } from "@/lib/payroll/statutory/defaults";

// The insurance wage the hiring pack prints — «الأجر التأميني».
//
// OWNER RULE, 2026-08-31: the insurance wage is 1.3 from the BASE salary, and it stops at the legal
// ceiling. He gave the factor and asked which way round it went; he confirmed DIVIDE after seeing
// both figures on a real record. Divide, so the insurance wage sits below the base — base 11,000
// declares 8,462, not 14,300.
//
// This is a PRINTING rule, not a payroll one. Nothing here writes to `employees`, and the social
// insurance actually deducted on a payslip still comes from the stored `social_insurance_wage`
// column, which this deliberately does not touch. THE TWO CAN DISAGREE and that is worth knowing
// before anyone reconciles a contract against a payslip: on 2026-12-24 the stored column followed
// this rule for 101 of the 117 active people who have one, sat below it for 6 and above it for 10.
// Reconciling the column to the rule is a payroll change and a data migration.

/**
 * The divisor the owner's rule names. Base ÷ this = the declared insurance wage.
 *
 * Not derived from anything and not a payroll formula — it is the company's own declaration rule,
 * which is why it is a plain number here and not in `payroll/policy.ts`.
 */
export const INSURANCE_WAGE_DIVISOR = 1.3;

/**
 * The maximum insurance wage the Authority accepts on a date, in EGP per month.
 *
 * It rises every 1 January, so it is read from payroll's own dated figures and never written here:
 * 16,700 for 2026, 19,300 from 1 January 2027. Without the cap a base of 90,000 would print 69,231
 * as an insurance wage, which the insurance office will not accept.
 *
 * The date is the one the PAPER takes effect on, never the day it is printed: a contract that began
 * in December 2026 and is printed again in January still states what was signed. No date yet means
 * today.
 */
export function insuranceWageCeilingOn(effectiveDate: string | null): number {
  return builtInStatutoryConfigOn(effectiveDate).siMaxMonthlyWage;
}

/**
 * «الأجر الأساسي» as Form 1 asks for it, in EGP per month — the SAME figure for every employee.
 *
 * OWNER, 2026-08-31, giving the three Form 1 columns and what each one carries: «الاجر الشامل ---
 * base salary / اجر الاشتراك 1.3 base capped 16700 / الاجر الاساسي 2450». So this column is not
 * derived from anybody's salary at all — it is the flat statutory basic wage, and it is 2,450.
 *
 * MUST BE UPDATED WHEN THE LAW CHANGES, like the ceiling above. It is deliberately a constant here
 * rather than a per-employee column: there is nothing on the employee record it could be read from,
 * and inventing a derivation for it is how the three columns collapsed into one figure before.
 */
export const STATUTORY_BASIC_WAGE = 2_450;

/**
 * The insurance wage to print for someone on this base salary, on a paper that takes effect on
 * `effectiveDate`.
 *
 * Returns null for a missing or unusable base, so the contract prints its dotted rule and the fill
 * screen's missing-field warning stands — a figure invented from a null base would be worse than a
 * blank one on a document the insurance office reads.
 *
 * Rounded to whole pounds. A declared insurance wage is a whole number; 8,461.54 is not a figure
 * anyone files, and `formatMoney` would print those piastres on the contract.
 */
export function insuranceWageFromBase(
  baseSalary: number | null,
  effectiveDate: string | null,
): number | null {
  if (baseSalary === null || !Number.isFinite(baseSalary) || baseSalary <= 0) return null;
  return Math.min(
    Math.round(baseSalary / INSURANCE_WAGE_DIVISOR),
    insuranceWageCeilingOn(effectiveDate),
  );
}
