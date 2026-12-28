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
//   approved     HR approved it on the month's list, and the salary it belongs to is not out yet
//   undecided    the module lists the day and HR has not decided: named as undecided, never as a deduction (owner, the same
//                day: "list them for her but tell her the hr hasn't decide yet"). A day HR cleared is not listed.
import type { AccessContext } from "@/lib/auth/permissions";
import { findActiveRun, findPublishedRun, listDraftRows } from "@/lib/automated-payroll/draft-store";
import type { DraftRow } from "@/lib/automated-payroll/types";
import { loadSparedDailyDays, spareKey } from "@/lib/daily-deductions/accepted-dispute-days.ts";
import { readFoundDays } from "@/lib/daily-deductions/found-days.ts";
import { getPortalDailyDeductions } from "@/lib/daily-deductions/portal.ts";
import { listOwnDailyLineDisputes } from "@/lib/dispute-center/daily.ts";
import { hrIdForStorage } from "@/lib/hr-id";
import { normalizePayrollPaymentMode } from "@/lib/payroll/policy";
import { logError } from "@/lib/observability/log";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { salaryRecordsColumnForCategory } from "./calculations.ts";
import { compactDeductionsHrId } from "./candidate-key.ts";
import { cycleWindow, monthKeyOf, OFFICE_CYCLE_FIRST_MONTH_KEY, shiftMonth, type PayrollMonth } from "./cycle.ts";
import { getPortalDeductionLedger } from "./portal.ts";
import type { DeductionsCategory, DeductionsPortalLedgerRow } from "./types.ts";

/** `half`: the dates known to count as half a day. */
export type PublishedDeduction = { category: DeductionsCategory | "medical_insurance"; dates: string[]; half?: string[] };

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
  /** Approved by HR for a salary that is not out yet. */
  approved: PublishedDeduction[];
  /** Listed by the module and not decided by HR. */
  undecided: PublishedDeduction[];
  /** The last day the module's morning checks covered; null when their result could not be read. */
  checkedThrough: string | null;
};

type MineRow = Pick<DeductionsPortalLedgerRow, "category" | "dates" | "monthKey" | "outcome">;

/** The days still open for one person: what the module lists, without what is released, decided, won back or paid. Pure. */
export function openDays(input: {
  /** Taken with the first part already, so it is said there. */
  firstPart: PublishedDeduction[];
  found: PublishedDeduction[];
  /** The month's own list, as the person's Deductions page shows it. */
  ledger: MineRow[];
  paidThrough: string | null;
  released: PublishedDeduction[];
  /** The days of an accepted dispute, by category. */
  won: (category: string) => ReadonlySet<string> | undefined;
}): Pick<PublishedDeductions, "approved" | "undecided"> {
  const { firstPart, found, ledger, paidThrough, released, won } = input;
  const unpaid = (day: string) => !paidThrough || day > paidThrough;
  // A row with no day of its own belongs to its month: it stays while that month is not paid in full.
  const open = ledger.filter((row) => (row.dates.length ? row.dates.some(unpaid) : !paidThrough || row.monthKey > paidThrough.slice(0, 7)));
  const daysOf = (rows: PublishedDeduction[]) => new Set(rows.flatMap((row) => row.dates));
  const approvedRows = open.filter((row) => row.outcome === "on_payslip");
  const taken = new Set([...daysOf(released), ...daysOf(approvedRows)]);
  const cleared = new Set(ledger.filter((row) => row.outcome === "cleared").flatMap((row) => row.dates.map((day) => `${row.category} ${day}`)));
  const approved = approvedRows
    .filter((row) => !firstPart.some((part) => part.category === row.category))
    .map(({ category, dates }) => ({ category, dates: dates.filter(unpaid) }));

  const waiting = [...found, ...open.filter((row) => !["cleared", "on_payslip"].includes(row.outcome))];
  const undecided = new Map<PublishedDeduction["category"], Set<string>>();
  for (const { category, dates } of waiting) {
    const left = dates.filter((day) => unpaid(day) && !taken.has(day) && !cleared.has(`${category} ${day}`) && !won(category)?.has(day));
    if (left.length || !dates.length) undecided.set(category, new Set([...(undecided.get(category) ?? []), ...left]));
  }
  return {
    approved,
    undecided: [...undecided].map(([category, days]) => {
      const dates = [...days].sort();
      const halves = new Set(found.filter((row) => row.category === category).flatMap((row) => row.half ?? []));
      return { category, dates, half: dates.filter((day) => halves.has(day)) };
    }),
  };
}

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
/** `monthKey`: that month's salary alone. Without it, from the last month with something out to this one. */
export async function getPublishedDeductions(access: AccessContext, todayIso: string, monthKey?: string): Promise<PublishedDeductions> {
  const hrId = hrIdForStorage(access.hrId);
  const compact = compactDeductionsHrId(access.hrId ?? "");
  if (!hrId || !compact) throw new Error("This account has no employee record.");
  const newest = monthKey ?? todayIso;
  const today: PayrollMonth = { month: Number(newest.slice(5, 7)), year: Number(newest.slice(0, 4)) };
  const [onePart, ledger, daily, disputes, spared, found] = await Promise.all([
    paidInOnePart(hrId),
    getPortalDeductionLedger({ access }),
    getPortalDailyDeductions({ access }),
    listOwnDailyLineDisputes(access),
    loadSparedDailyDays(),
    // The one read that may be missing: what is published is still said, and the person is told the rest was not read.
    readFoundDays(compact).catch((error: unknown) => {
      logError("The found deduction days could not be read", { error, labels: { event: "deductions_found_days_unreadable" } });
      return null;
    }),
  ]);
  const mine = ledger.rows.filter((row) => row.employeeHrIdCompact === compact && (!monthKey || row.monthKey === monthKey));
  const chargedIn = (monthKey: string) => mine.filter((row) => row.monthKey === monthKey && row.outcome === "on_payslip");
  // Before the Head Office cycle began everybody was on the calendar month (cycle.ts).
  const cycle = onePart && !(monthKey && monthKey < OFFICE_CYCLE_FIRST_MONTH_KEY) ? "office" : "calendar";

  const parts: SalaryPart[] = [];
  let paidThrough: string | null = null;
  for (let back = 0; back < (monthKey ? 1 : MONTHS_BACK) && !paidThrough; back += 1) {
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

  // One month was asked about: a day of another month's salary is not said under its name.
  const asked = monthKey ? cycleWindow(cycle, today) : null;
  const inside = (day: string) => !asked || (day >= asked.start && day <= asked.end);
  const released = daily.lines
    .filter((line) => line.employeeHrIdCompact === compact && disputes.get(line.id)?.status !== "accepted")
    .map((line) => ({ category: line.category, dates: line.dates.filter((day) => inside(day) && (!paidThrough || day > paidThrough)).sort() }))
    .filter((line) => line.dates.length);
  const open = openDays({
    firstPart: parts.filter((part) => part.part === "first").flatMap((part) => part.deductions),
    found: (found?.days ?? []).map((row) => ({ ...row, dates: row.dates.filter(inside) })).filter((row) => row.dates.length),
    ledger: mine,
    paidThrough,
    released,
    won: (category) => spared.get(spareKey(compact, category)),
  });
  // Nothing out in any of these months: this month alone says so.
  return { ...open, checkedThrough: found?.through ?? null, parts: parts.some((part) => part.published) ? parts : parts.slice(-1), released };
}
