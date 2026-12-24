import { todayInCairo } from "@/lib/date-only";

import type { StatutoryConfig, TaxBracket } from "./types.ts";

/**
 * The confirmed Egyptian parameters, one entry for each date they changed.
 *
 * Used wherever the payroll_statutory_config table cannot be asked: as the fallback when it has no
 * matching row or cannot be read, and in the browser. The table (same values) is the editable
 * source of truth for payroll once present. The insurance limits and rates change every 1 January:
 * the new year needs a new entry HERE and a new row THERE, in one change
 * (tests/statutory-figures-by-year.test.ts compares the two).
 *
 * This lives in its own module, separate from config.ts, because config.ts reaches for the Supabase
 * admin client at import time, which cannot be pulled into a client component. The Employee
 * Master's salary auto-fill and the hiring papers run in the browser and need these numbers
 * synchronously, so they import from here.
 */

/** Law 7 of 2024. The income tax did not change on 1 January 2027. */
const TAX_BRACKETS_LAW_7_2024: TaxBracket[] = [
  { upTo: 40000, rate: 0.0 },
  { upTo: 55000, rate: 0.1 },
  { upTo: 70000, rate: 0.15 },
  { upTo: 200000, rate: 0.2 },
  { upTo: 400000, rate: 0.225 },
  { upTo: 1200000, rate: 0.25 },
  { upTo: null, rate: 0.275 },
];

/** Social Insurance Law 148/2019: 11% and 18.75%, on an insurance wage of 2,700 to 16,700. */
export const STATUTORY_CONFIG_2026: StatutoryConfig = {
  effectiveFrom: "2026-01-01",
  personalExemptionAnnual: 20000,
  disabledExemptionAnnual: 30000,
  taxBrackets: TAX_BRACKETS_LAW_7_2024,
  taxableRoundingStep: 10,
  siEmployeeRate: 0.11,
  siEmployerRate: 0.1875,
  siMinMonthlyWage: 2700,
  siMaxMonthlyWage: 16700,
};

/**
 * From 1 January 2027: 11.5% and 19.25%, on an insurance wage of 3,200 to 19,300.
 *
 * Source: the National Organization for Social Insurance's own message 26/97962 of 29 November
 * 2026, read on the signed scan. It raises the pension branch by half a point for each side.
 */
export const STATUTORY_CONFIG_2027: StatutoryConfig = {
  ...STATUTORY_CONFIG_2026,
  effectiveFrom: "2027-01-01",
  siEmployeeRate: 0.115,
  siEmployerRate: 0.1925,
  siMinMonthlyWage: 3200,
  siMaxMonthlyWage: 19300,
};

/** Oldest first. */
export const STATUTORY_CONFIGS: readonly StatutoryConfig[] = [
  STATUTORY_CONFIG_2026,
  STATUTORY_CONFIG_2027,
];

const ISO_DATE = /^\d{4}-\d{2}-\d{2}/;

/**
 * The parameters in force on a date (YYYY-MM-DD). No date, or one that is not a date, means today
 * in Cairo. A date before the first entry gets the first entry: Phoenix never ran a payroll on
 * older figures.
 */
export function builtInStatutoryConfigOn(date: string | null | undefined): StatutoryConfig {
  const day = date && ISO_DATE.test(date) ? date.slice(0, 10) : todayInCairo();
  let inForce = STATUTORY_CONFIGS[0];
  for (const config of STATUTORY_CONFIGS) {
    if (config.effectiveFrom <= day) inForce = config;
  }
  return inForce;
}
