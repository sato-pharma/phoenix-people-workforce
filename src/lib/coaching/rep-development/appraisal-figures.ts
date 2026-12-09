// REP DEVELOPMENT — WHERE THE APPRAISAL'S FIGURES COME FROM (owner, 9 Dec 2026). The paper asks
// the District Manager to type a Target and an Actual for seven KPIs. Here nobody types either: the
// system reads what it already holds, through each source screen's own function, and stores the
// read on the appraisal row (./calculations.ts turns the stored copy into the KPI rows).
//
//   Sales achievement   the PUBLISHED Monthly Closing, through Employee 360's own reader — the only
//                       sales and target truth (AGENTS.md §4). Months with no target, and months
//                       not published yet, are in neither side of the figure.
//   Focus products      the same published sales, product by product: the value of the line's focus
//                       products over the value of everything he sold. The focus products and their
//                       target share are the Settings tab's (./settings.ts) and are stored WITH the
//                       read, so a later change of Settings never moves a signed appraisal.
//   Doctor coverage     the Phoenix CRM KPIs board, one calendar month per read. A whole board is
//                       built per month, so the screen asks for ONE month per button press — never
//                       a year of boards in one request (the 2 GB database box).
//   Call rate           the same board's AM calls, PM calls and working days, with the AM and PM
//                       targets it scored the month on. Two halves, never one rate.
//   A-class frequency   the same board's doctors visited at their planned frequency. Every doctor
//                       on the plan: Phoenix holds no class on a doctor.
//   Pharmacy coverage   the same board's pharmacy visits, against the visits a working day asks for
//                       on the Settings tab. Phoenix itself holds no pharmacy target.
//
// A read that fails is stored as "not readable", never as a zero.

import { normalizeHrId, type AccessContext } from "@/lib/auth/permissions";
import { CRM_DATA_FLOOR_MONTH, getKpisBoard } from "@/lib/crm/kpis-board";
import { getEmployeeSales } from "@/lib/employee-360/deep-service";
import { buildEmployee360TeamSales, loadEmployee360SalesWindow } from "@/lib/employee-360/sales-canonical";
import { hrIdLookupKeys } from "@/lib/hr-id";
import {
  appraisalFigureMonths,
  type StoredCrmMonth,
  type StoredFocus,
  type StoredSales,
} from "@/lib/coaching/rep-development/calculations";
import { crmMonthFromBoardRow, focusSharesByMonth } from "@/lib/coaching/rep-development/focus-share";
import type { RepDevelopmentFocusMeasure } from "@/lib/coaching/rep-development/settings";

export const APPRAISAL_CRM_FLOOR_MONTH = CRM_DATA_FLOOR_MONTH;

/** The months a review year's CRM figures are read for, as of today in Cairo. */
export function appraisalCrmMonths(reviewYear: number, todayIso: string): string[] {
  return appraisalFigureMonths(reviewYear, todayIso, APPRAISAL_CRM_FLOOR_MONTH);
}

/**
 * The rep's own published sales and targets for the review year, month by month, and with them the
 * focus products' share. `focusMeasure` is the measure of the rep's line from Settings, or null when
 * the line has none: the read then stores an empty measure and the KPI reads "Not scored yet".
 */
export async function readAppraisalSales(
  access: AccessContext,
  repHrId: string,
  reviewYear: number,
  focusMeasure: RepDevelopmentFocusMeasure | null,
): Promise<StoredSales> {
  const readAt = new Date().toISOString();
  const noMeasure: StoredFocus = { months: [], productCodes: [], targetSharePct: null };
  const summary = await getEmployeeSales(repHrId, [repHrId], access.role);
  if (summary.teamUnreadable) return { focus: noMeasure, months: [], readAt, readable: false };
  const prefix = `${reviewYear}-`;
  const unpublished = new Set(summary.unpublishedMonths);
  const months = summary.monthly
    .filter((point) => point.month.startsWith(prefix) && point.hasTarget && !unpublished.has(point.month))
    .map((point) => ({ month: point.month, sales: point.sales, target: point.target }));
  if (!focusMeasure || focusMeasure.productCodes.length === 0 || focusMeasure.targetSharePct === null) {
    return { focus: noMeasure, months, readAt, readable: true };
  }
  // The same window Employee 360 just read (memoized per request), kept product by product:
  // published months only, each month credited to whoever held the seat then.
  const team = buildEmployee360TeamSales(
    await loadEmployee360SalesWindow(),
    repHrId,
    Array.from(new Set(hrIdLookupKeys(repHrId))),
    access.role,
  );
  if (team.teamUnreadable) return { focus: noMeasure, months, readAt, readable: false };
  const focus = focusSharesByMonth(
    team.rows.map((row) => ({ month: row.month, productCode: row.productCode, salesValue: row.sales_value, year: row.year })),
    reviewYear,
    focusMeasure,
  );
  return { focus, months, readAt, readable: true };
}

/** One calendar month of the rep's Phoenix CRM KPIs. `found: false` when the board has no row for him. */
export async function readAppraisalCrmMonth(
  access: AccessContext,
  repHrId: string,
  month: string,
  todayIso: string,
  pharmacyCallsPerDay: number | null,
): Promise<StoredCrmMonth> {
  const readAt = new Date().toISOString();
  const board = await getKpisBoard({ access, includeReports: false, month, todayIso });
  const key = normalizeHrId(repHrId);
  const row = key ? board.reps.find((rep) => rep.agentHrId !== null && normalizeHrId(rep.agentHrId) === key) : undefined;
  if (!row) {
    return {
      amAttainmentPct: null,
      amTarget: board.amTarget,
      amVerified: null,
      found: false,
      frequencyPct: null,
      onPlanDoctors: null,
      pharmacyAttainmentPct: null,
      pharmacyTarget: pharmacyCallsPerDay,
      pharmacyVerified: null,
      plannedDoctors: 0,
      pmAttainmentPct: null,
      pmTarget: board.pmTarget,
      pmVerified: null,
      readAt,
      visitedDoctors: 0,
      workingDays: 0,
    };
  }
  return { ...crmMonthFromBoardRow(row, { amTarget: board.amTarget, pharmacyTarget: pharmacyCallsPerDay, pmTarget: board.pmTarget }), readAt };
}
