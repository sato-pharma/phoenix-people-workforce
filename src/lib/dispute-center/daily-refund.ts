import { daysForTickedDates, scaleDeductionAmountToKeptDates } from "@/lib/deductions/calculations.ts";
import { roundCurrency } from "@/lib/payroll/money";

import { payrollCharge, type ChargeCandidateRow, type ChargeDecisionRow } from "./charge.ts";
import type { PayrollMonthState } from "./payroll-month.ts";

// WHAT AN ACCEPTED DAILY-LINE DISPUTE GIVES BACK WHEN ITS MONTH IS ALREADY PAID (owner, 2026-12-06:
// "when i approve a dispute for a historical already paid deduction … it is to be added in the second
// part of the upcoming payroll"; asked about the daily lines, he chose "Refund in next Part 2").
//
// A released daily line is never itself on a payslip: payroll charges the MONTH deduction
// (`deductions_candidates`) that holds the same days. So the money owed back is what payroll charged
// for the disputed days on that month deduction — its DECISION, never its line (charge.ts) — and only
// when that month is final (published, or Part 2 confirmed). A month still open needs no refund: the
// reviewer clears the month deduction and the normal resync moves the money.
//
// The share of a candidate that the disputed days carry is priced exactly the way a reviewer's
// unticking is priced (`scaleDeductionAmountToKeptDates`, `daysForTickedDates`), but scaled from what
// the decision CHARGES rather than from the detected estimate, because the charge is what was paid.
// A share this file cannot price honestly — an amount-unit candidate partly disputed, or no basis to
// scale — is never guessed: it is returned as `byHand` and the reviewer is told the figure to settle.
//
// Pure, so tests/daily-dispute-refund.test.ts exercises it directly; daily.ts does the I/O.

export type HeldMonthCandidate = ChargeCandidateRow & {
  id: string;
  month_key: string;
  decision: ChargeDecisionRow | null;
};

export type DailyDisputeRefundPlan = {
  /** Total owed back, summed over every paid month deduction holding the disputed days. */
  owed: number;
  /** The month those charges were paid in; null when nothing is owed or they span several months. */
  sourceMonthKey: string | null;
  /** The candidate behind the refund when exactly one carries it, for the refund row's own link. */
  candidateId: string | null;
  /** Charges that could not be priced and must be settled by hand — each a full sentence. */
  byHand: string[];
  /** Month keys of the PAID month deductions that hold the days, whether or not they charged money. */
  paidMonths: string[];
};

function dayKeys(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set((value as unknown[]).map((entry) => String(entry).slice(0, 10)))] : [];
}

/** What the disputed days cost on ONE candidate, or null when that cannot be priced honestly. */
export function disputedDaysCharge(
  candidate: HeldMonthCandidate,
  disputedDates: readonly string[],
): { owed: number } | { owed: null; charged: number; noDayListed?: boolean } {
  const charge = payrollCharge(candidate, candidate.decision);
  if (!(charge.amount > 0)) return { owed: 0 };
  const detected = dayKeys(candidate.dates);
  // `applied_dates` NULL means never narrowed; [] means the reviewer cleared every day. An emptiness
  // test reads the second as the first (calculations.ts, `resolveAppliedDeductionDates`) and priced a
  // share of the charge on days the decision no longer lists.
  const applied = candidate.decision?.applied_dates;
  const chargedDates = applied == null ? detected : dayKeys(applied);
  const disputed = new Set(disputedDates.map((date) => date.slice(0, 10)));
  // Money charged with no day listed has no share that can be worked out: by hand, never a guess.
  if (chargedDates.length === 0) {
    return detected.some((date) => disputed.has(date)) ? { charged: charge.amount, noDayListed: true, owed: null } : { owed: 0 };
  }
  const overlap = chargedDates.filter((date) => disputed.has(date));
  if (overlap.length === 0) return { owed: 0 };
  if (overlap.length === chargedDates.length) return { owed: charge.amount };
  if (candidate.unit === "amount" || !(charge.value > 0)) return { charged: charge.amount, owed: null };

  const kept = chargedDates.filter((date) => !disputed.has(date));
  const remaining = scaleDeductionAmountToKeptDates({
    appliedDays: daysForTickedDates({ detectedDates: chargedDates.length, rawValue: charge.value, tickedDates: kept.length }),
    category: String(candidate.category ?? ""),
    detectedDates: chargedDates,
    estimatedAmount: charge.amount,
    keptDates: kept,
    rawValue: charge.value,
  });
  if (remaining == null || !Number.isFinite(remaining)) return { charged: charge.amount, owed: null };
  return { owed: Math.min(charge.amount, Math.max(0, roundCurrency(charge.amount - remaining))) };
}

/**
 * The refund an ACCEPTED daily dispute owes, from the live month deductions holding its days and each
 * one's month state. Only `paid` months count; one source month at most, because a refund row names
 * one month — charges spread over several paid months are handed back by hand rather than labelled
 * with the wrong month.
 */
export function planDailyDisputeRefund(input: {
  disputedDates: readonly string[];
  candidates: readonly HeldMonthCandidate[];
  monthStates: ReadonlyMap<string, PayrollMonthState>;
  monthLabel: (monthKey: string) => string;
}): DailyDisputeRefundPlan {
  const byHand: string[] = [];
  const contributions: Array<{ candidateId: string; monthKey: string; owed: number }> = [];
  const paidMonths = new Set<string>();
  for (const candidate of input.candidates) {
    if (input.monthStates.get(candidate.month_key) !== "paid") continue;
    paidMonths.add(candidate.month_key);
    const priced = disputedDaysCharge(candidate, input.disputedDates);
    if (priced.owed == null) {
      byHand.push(
        `${input.monthLabel(candidate.month_key)} payroll is already paid and charged ${priced.charged.toFixed(2)} EGP on a ` +
          (priced.noDayListed
            ? "month deduction whose decision lists no day, so what the disputed days cost cannot be worked out. "
            : "month deduction that holds these days with others, and the disputed days' share of it cannot be worked out " +
              "safely. ") +
          "Add what they cost to the next payroll's Part 2 → Other additions by hand.",
      );
      continue;
    }
    if (priced.owed > 0) contributions.push({ candidateId: candidate.id, monthKey: candidate.month_key, owed: priced.owed });
  }
  const owed = roundCurrency(contributions.reduce((sum, entry) => sum + entry.owed, 0));
  const months = [...new Set(contributions.map((entry) => entry.monthKey))];
  if (months.length > 1) {
    byHand.push(
      `These days were paid across ${months.map(input.monthLabel).join(" and ")} payrolls (${owed.toFixed(2)} EGP in all). ` +
        "A refund names one month, so add it to the next payroll's Part 2 → Other additions by hand.",
    );
    return { byHand, candidateId: null, owed: 0, paidMonths: [...paidMonths], sourceMonthKey: null };
  }
  return {
    byHand,
    candidateId: contributions.length === 1 ? contributions[0]!.candidateId : null,
    owed,
    paidMonths: [...paidMonths],
    sourceMonthKey: owed > 0 ? (months[0] ?? null) : null,
  };
}
