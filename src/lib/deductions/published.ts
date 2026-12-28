// What HR has PUBLISHED about one person's deductions, salary part by salary part, and nothing else. Self-only.
//
// Owner, 28 Dec 2026, after Fino told a rep "no deduction in December" while only the first part of the salary was out:
// "always answer what is already published … I may find a deduction while working and you told her no". So a part that is
// not out yet is returned as not published, and the caller never turns it into a "no".
//
//   first part   out once Part 1 of the month's payroll run is confirmed; what it took is on the run's own Part 1 columns
//   whole month  out once the run is published; what it took is on the person's PAYSLIP, never on the draft
//                (.claude/rules/payroll-disputes.md, the frozen-step gap), and the ledger gives the days
//   one part     somebody paid in one part gets it all with Part 1, for the days up to the 21st (cycle.ts)
//   released     a daily deduction the Super Admin released is told to the person at once, before any payroll
import type { AccessContext } from "@/lib/auth/permissions";
import { findActiveRun, findPublishedRun, listDraftRows } from "@/lib/automated-payroll/draft-store";
import type { DraftRow } from "@/lib/automated-payroll/types";
import { getPortalDailyDeductions } from "@/lib/daily-deductions/portal.ts";
import { listOwnDailyLineDisputes } from "@/lib/dispute-center/daily.ts";
import { hrIdForStorage } from "@/lib/hr-id";
import { normalizePayrollPaymentMode } from "@/lib/payroll/policy";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { salaryRecordsColumnForCategory } from "./calculations.ts";
import { compactDeductionsHrId } from "./candidate-key.ts";
import { cycleWindow, monthKeyOf, shiftMonth, type PayrollMonth } from "./cycle.ts";
import { getPortalDeductionLedger } from "./portal.ts";
import type { DeductionsCategory, DeductionsPortalLedgerRow } from "./types.ts";

export type PublishedDeduction = { category: DeductionsCategory | "medical_insurance"; dates: string[] };

export type SalaryPart = {
  /** Empty and not published means "not known yet", never "none". */
  deductions: PublishedDeduction[];
  monthKey: string;
  part: "first" | "second" | "whole";
  published: boolean;
  /** Somebody paid in one part: the last day this salary covers, while the month is still being paid. */
  until?: string;
};

export type PublishedDeductions = {
  /** From the last month with something out, to this one; the oldest first. */
  parts: SalaryPart[];
  /** Released to the person already, for days no published salary covers. */
  released: PublishedDeduction[];
};

const MONTHS_BACK = 3;

/** What Part 1 of the run took off, in the run's own columns. */
export function firstPartDeductions(draft: DraftRow): PublishedDeduction[] {
  const taken: Array<[PublishedDeduction["category"], number | null]> = [
    ["fingerprint", draft.fingerprintValue],
    ["crm", draft.p1odCrmValue],
    ["unpaid_vacation", draft.p1odVacationValue],
    ["no_records_activity", draft.p1odNoRecordValue],
    ["loan", draft.p1odLoanValue],
    ["other", (draft.p1odOtherValue ?? 0) + (draft.specialSituationPart === "first" ? (draft.specialDeductionValue ?? 0) : 0)],
  ];
  return taken.filter(([, value]) => (value ?? 0) > 0).map(([category]) => ({ category, dates: [] }));
}

const PAYSLIP_COLUMNS = { crm: "crm", finger_print: "fingerprint", loans: "loan", medical_insurance: "medical_insurance", other_deductions: "other", unpaid_vacations: "unpaid_vacation" } as const;
type Payslip = Record<keyof typeof PAYSLIP_COLUMNS, number | string | null>;

/** What the payslip took, with the days where the Deductions page knows them. */
export function payslipDeductions(payslip: Payslip, charged: Array<Pick<DeductionsPortalLedgerRow, "category" | "dates">>): PublishedDeduction[] {
  return (Object.keys(PAYSLIP_COLUMNS) as Array<keyof typeof PAYSLIP_COLUMNS>).flatMap((column): PublishedDeduction[] => {
    if (!(Number(payslip[column] ?? 0) > 0)) return [];
    const rows = charged.filter((row) => salaryRecordsColumnForCategory(row.category) === column);
    return rows.length ? rows.map(({ category, dates }) => ({ category, dates })) : [{ category: PAYSLIP_COLUMNS[column], dates: [] }];
  });
}

async function readPayslip(hrId: string, { month, year }: PayrollMonth): Promise<Payslip | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("salary_records")
    .select("crm,finger_print,unpaid_vacations,loans,other_deductions,medical_insurance,salary_batches!inner(status,month,year)")
    .eq("hr_id", hrId)
    .eq("salary_batches.month", month)
    .eq("salary_batches.year", year)
    .in("salary_batches.status", ["approved", "locked"])
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data as Payslip | null;
}

async function paidInOnePart(hrId: string): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin().from("employees").select("payment_mode").eq("hr_id", hrId).maybeSingle();
  if (error) throw error;
  return normalizePayrollPaymentMode((data as { payment_mode?: string | null } | null)?.payment_mode) === "one_part";
}

/** Every read throws when it fails: a part that could not be read must never look like a part with no deduction. */
export async function getPublishedDeductions(access: AccessContext, todayIso: string): Promise<PublishedDeductions> {
  const hrId = hrIdForStorage(access.hrId);
  const compact = compactDeductionsHrId(access.hrId ?? "");
  if (!hrId || !compact) throw new Error("This account has no employee record.");
  const today: PayrollMonth = { month: Number(todayIso.slice(5, 7)), year: Number(todayIso.slice(0, 4)) };
  const [onePart, ledger, daily, disputes] = await Promise.all([paidInOnePart(hrId), getPortalDeductionLedger({ access }), getPortalDailyDeductions({ access }), listOwnDailyLineDisputes(access)]);
  const chargedIn = (monthKey: string) => ledger.rows.filter((row) => row.employeeHrIdCompact === compact && row.monthKey === monthKey && row.outcome === "on_payslip");
  const cycle = onePart ? "office" : "calendar";

  const parts: SalaryPart[] = [];
  let paidThrough: string | null = null;
  for (let back = 0; back < MONTHS_BACK && !paidThrough; back += 1) {
    const period = shiftMonth(today, -back);
    const monthKey = monthKeyOf(period);
    const whole = (published: boolean, deductions: PublishedDeduction[] = [], until?: string): SalaryPart => ({ deductions, monthKey, part: "whole", published, ...(until ? { until } : {}) });
    if (await findPublishedRun(period.month, period.year)) {
      const payslip = await readPayslip(hrId, period);
      parts.unshift(payslip ? whole(true, payslipDeductions(payslip, chargedIn(monthKey))) : whole(false));
      if (payslip) paidThrough = cycleWindow(cycle, period).end;
      continue;
    }
    const run = await findActiveRun(period.month, period.year);
    const draft = run?.part1ConfirmedAt ? (await listDraftRows(run.id)).find((row) => row.employeeHrIdCompact === compact && !row.excluded) : undefined;
    if (!draft) {
      parts.unshift(whole(false));
      continue;
    }
    const first = firstPartDeductions(draft);
    const window = cycleWindow(cycle, period);
    if (onePart) {
      const dated = first.map((taken) => ({ ...taken, dates: chargedIn(monthKey).filter((row) => row.category === taken.category).flatMap((row) => row.dates) }));
      parts.unshift(whole(true, dated, window.end));
      paidThrough = window.end;
    } else {
      parts.unshift({ deductions: first, monthKey, part: "first", published: true }, { deductions: [], monthKey, part: "second", published: false });
      paidThrough = cycleWindow(cycle, shiftMonth(period, -1)).end;
    }
  }

  const released = daily.lines
    .filter((line) => line.employeeHrIdCompact === compact && disputes.get(line.id)?.status !== "accepted")
    .map((line) => ({ category: line.category, dates: line.dates.filter((day) => !paidThrough || day > paidThrough).sort() }))
    .filter((line) => line.dates.length);
  // Nothing out in any of these months: this month alone says so.
  return { parts: parts.some((part) => part.published) ? parts : parts.slice(-1), released };
}
