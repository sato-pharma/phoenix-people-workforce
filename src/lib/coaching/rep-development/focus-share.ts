// REP DEVELOPMENT — TWO SMALL PURE RULES THE APPRAISAL'S READERS USE (owner, 9 Dec 2026). They live
// apart from ./appraisal-figures.ts because that file reads the database and the KPI board, and a
// test cannot load it; these two can be asked directly.
//
//   focusSharesByMonth    the focus products' sales value and the whole sales value, per published
//                         month of the review year
//   crmMonthFromBoardRow  one rep's row of a month's Phoenix CRM KPIs board, as the counts the
//                         appraisal's halves are summed from
//
// PURE. Pinned by tests/rep-development-settings.test.ts.

import type { StoredCrmMonth, StoredFocus } from "@/lib/coaching/rep-development/calculations";
import type { RepDevelopmentFocusMeasure } from "@/lib/coaching/rep-development/settings";

/** One published product row of a rep's sales. */
export type AppraisalFocusRow = { year: number | null; month: number | null; productCode: string; salesValue: number | null };

function cents(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * The focus products' value and the whole value, per month of the review year. A month's rows are
 * ALL of that month, focus or not: the share is taken over everything the rep sold. The measure is
 * returned with the months, so it is stored with the read.
 */
export function focusSharesByMonth(
  rows: readonly AppraisalFocusRow[],
  reviewYear: number,
  measure: RepDevelopmentFocusMeasure,
): StoredFocus {
  const focusCodes = new Set(measure.productCodes.map((code) => code.trim().toUpperCase()).filter(Boolean));
  const byMonth = new Map<string, { focusValue: number; totalValue: number }>();
  for (const row of rows) {
    if (row.year !== reviewYear || !row.month || row.month < 1 || row.month > 12) continue;
    const value = typeof row.salesValue === "number" && Number.isFinite(row.salesValue) ? row.salesValue : 0;
    const month = `${reviewYear}-${String(row.month).padStart(2, "0")}`;
    const entry = byMonth.get(month) ?? { focusValue: 0, totalValue: 0 };
    entry.totalValue += value;
    if (focusCodes.has(row.productCode.trim().toUpperCase())) entry.focusValue += value;
    byMonth.set(month, entry);
  }
  return {
    months: [...byMonth.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([month, entry]) => ({ focusValue: cents(entry.focusValue), month, totalValue: cents(entry.totalValue) })),
    productCodes: [...focusCodes],
    targetSharePct: measure.targetSharePct,
  };
}

/** The slice of a KPI board row the appraisal reads. */
export type AppraisalBoardRow = {
  hasCallRate: boolean;
  /** Contracted for afternoons only: the AM half is left unscored, never scored 0 (owner, 2026-12-17). */
  amNotAsked?: boolean;
  workingDays: number;
  amVerified: number;
  pmVerified: number;
  pharmacyVerified: number;
  amAttainmentPct: number | null;
  pmAttainmentPct: number | null;
  pharmacyAttainmentPct: number | null;
  plannedDoctors: number;
  visitedDoctors: number;
  onPlanDoctors: number;
  frequencyPct: number;
};

/**
 * One month of a rep's board row as stored on the appraisal. A rep who logged nothing at all in the
 * month has no call rate and is in neither half — which is not the same as a rep who worked the
 * month and made no AM call, whose zero counts. `workingDays` is the rep's own: the board has
 * already taken out the days before he joined.
 */
export function crmMonthFromBoardRow(
  row: AppraisalBoardRow,
  targets: { amTarget: number; pmTarget: number; pharmacyTarget: number | null },
): Omit<StoredCrmMonth, "readAt"> {
  const called = row.hasCallRate;
  const planned = row.plannedDoctors > 0;
  return {
    amAttainmentPct: row.amAttainmentPct,
    amTarget: targets.amTarget,
    amVerified: called && !row.amNotAsked ? row.amVerified : null,
    found: true,
    frequencyPct: planned ? row.frequencyPct : null,
    onPlanDoctors: planned ? row.onPlanDoctors : null,
    pharmacyAttainmentPct: row.pharmacyAttainmentPct,
    pharmacyTarget: targets.pharmacyTarget,
    pharmacyVerified: called ? row.pharmacyVerified : null,
    plannedDoctors: row.plannedDoctors,
    pmAttainmentPct: row.pmAttainmentPct,
    pmTarget: targets.pmTarget,
    pmVerified: called ? row.pmVerified : null,
    visitedDoctors: row.visitedDoctors,
    workingDays: row.workingDays,
  };
}
