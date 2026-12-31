import { calculateNetSalary } from "@/lib/payroll/policy";

/**
 * A BASE SALARY EDITED ON THE HIRING PAPERS IS A CHANGE OF PAY, AND IT IS SAID BEFORE IT IS SAVED.
 *
 * The salary on the contract is `employees.base_salary` — the figure payroll reads, with the cost of
 * living and fuel allowances added on top. The clause around it reads "a total monthly wage of", so a
 * base of 20,000 looks wrong beside an offer of 23,500 all in, and typing 23,500 over it looks like a
 * correction to the paper. It was a raise: payroll then paid 23,500 PLUS the 3,500 already inside it.
 * That happened to four joiners between 25 Nov and 21 Dec 2026, each within a minute or two of a
 * print, and the screen answered only "Base salary saved".
 *
 * So the save is refused until the caller sends back the monthly pay it will produce. The figure, not
 * a yes: a page left open since before a correction confirms a number that no longer matches, and is
 * asked again instead of putting the old pay back.
 *
 * Pure and client-safe: the server decides, the two screens only show what it says.
 */
export type HiringPackPayChange = {
  fullName: string;
  allowances: number;
  fromBase: number | null;
  /** Base plus allowances today, or null when no base is on record yet. */
  fromMonthly: number | null;
  toBase: number;
  toMonthly: number;
};

type PayOnRecord = {
  fullName: string;
  baseSalary: number | null;
  extraCostOfLiving: number | null;
  fuelAllowance: number | null;
};

const monthlyPay = (record: PayOnRecord, baseSalary: number) =>
  calculateNetSalary({
    baseSalary,
    extraCostOfLiving: record.extraCostOfLiving,
    fuelAllowance: record.fuelAllowance,
  });

/** What saving this base would do to the person's pay, or null when it changes nothing. */
export function payChangeFromBaseEdit(
  record: PayOnRecord,
  typedBase: number | null,
): HiringPackPayChange | null {
  // A blank box keeps the salary on record (`resolveFactsCompensationFields`), so it changes no pay.
  if (typedBase === null) return null;
  if (record.baseSalary !== null && Math.abs(record.baseSalary - typedBase) < 0.005) return null;
  return {
    allowances: monthlyPay(record, 0),
    fromBase: record.baseSalary,
    fromMonthly: record.baseSalary === null ? null : monthlyPay(record, record.baseSalary),
    fullName: record.fullName,
    toBase: typedBase,
    toMonthly: monthlyPay(record, typedBase),
  };
}

const pounds = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 2 });

/** The question the two screens ask, and the refusal's own words. */
export function payChangeQuestion(change: HiringPackPayChange): string {
  const allowances = change.allowances > 0 ? ` + ${pounds(change.allowances)} allowances` : "";
  const lines = [
    change.fromMonthly === null
      ? `${change.fullName} will be paid EGP ${pounds(change.toMonthly)} a month.`
      : `${change.fullName}'s monthly pay changes from EGP ${pounds(change.fromMonthly)} to EGP ${pounds(change.toMonthly)}.`,
    `Base ${pounds(change.toBase)}${allowances}. Payroll pays this figure; it is not only a word on the paper.`,
  ];
  if (change.fromBase !== null && change.allowances > 0 && change.fromMonthly === change.toBase) {
    lines.push(
      `EGP ${pounds(change.toBase)} is already the full monthly pay, allowances included. To keep it, leave the base at ${pounds(change.fromBase)}.`,
    );
  }
  return lines.join("\n\n");
}

export class HiringPackPayChangeUnconfirmedError extends Error {
  readonly change: HiringPackPayChange;

  constructor(change: HiringPackPayChange) {
    super(payChangeQuestion(change));
    this.change = change;
    this.name = "HiringPackPayChangeUnconfirmedError";
  }
}

/** Refuses a save that would change pay unless the caller confirmed the exact pay it produces. */
export function assertPayChangeConfirmed(
  record: PayOnRecord,
  typedBase: number | null,
  confirmedMonthlyPay: unknown,
): void {
  const change = payChangeFromBaseEdit(record, typedBase);
  if (change && confirmedMonthlyPay !== change.toMonthly) {
    throw new HiringPackPayChangeUnconfirmedError(change);
  }
}
